/* Modal de geração de NFC/RFID para um filamento — multi-formato */

function NfcModal({ store, material, onClose }) {
  const t = store.t;
  const [data, setData] = useState(() => NFC.fromMaterial(material, store.settings));
  const set = (p) => setData(s => ({ ...s, ...p }));
  const [fmtId, setFmtId] = useState(store.settings.nfcFormat || 'ace');
  const [writeState, setWriteState] = useState('idle');
  const [writeMsg, setWriteMsg] = useState('');
  const msgTimer = useRef(null);

  useEffect(() => () => { if (msgTimer.current) clearTimeout(msgTimer.current); }, []);

  const formats = NFC.allFormats(store.settings.nfcFormats);
  const fmt = NFC.findFormat(fmtId, store.settings.nfcFormats);
  const out = NFC.buildOutput(fmt, data, material.name);
  const supported = NFC.nfcSupported();
  const isBinary = out.kind === 'binary';
  const hasError = !!out.error;
  const colorHex = '#' + NFC.colorHex(data);

  const flashMsg = (msg) => {
    setWriteMsg(msg);
    if (msgTimer.current) clearTimeout(msgTimer.current);
    msgTimer.current = setTimeout(() => setWriteMsg(''), 2000);
  };

  const dl = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (window.FX) FX.cling(store.settings.soundOn);
  };
  const downloadFile = () => {
    if (hasError) return;
    if (isBinary) dl(new Blob([out.bytes], { type: 'application/octet-stream' }), `${data.sku || material.name}.bin`);
    else dl(new Blob([out.text], { type: 'application/json' }), `${material.name}.json`);
  };
  const copyOut = async () => {
    if (hasError) return;
    try {
      await navigator.clipboard.writeText(isBinary ? out.dump : out.text);
      flashMsg(t('copied'));
    } catch {
      flashMsg('Clipboard bloqueado neste contexto (HTTPS necessário)');
    }
  };
  const writeNfc = async () => {
    if (!supported || hasError || writeState === 'scanning') return;
    setWriteState('scanning');
    setWriteMsg(t('nfc_approach'));
    try {
      const writer = new NDEFReader();
      if (isBinary) await writer.write({ records: [{ recordType: 'mime', mediaType: 'application/octet-stream', data: out.bytes }] });
      else await writer.write({ records: [{ recordType: 'mime', mediaType: 'application/json', data: new TextEncoder().encode(out.text) }] });
      setWriteState('ok');
      setWriteMsg(t('nfc_written'));
      if (window.FX) FX.cling(store.settings.soundOn);
    } catch (e) {
      setWriteState('err');
      setWriteMsg((e && e.message) ? e.message : t('nfc_error'));
    }
  };
  const regenSku = () => {
    const sku = NFC.generateSKU(data.material, data.colorCode);
    set({ sku });
    if (material.id) store.updateMaterial(material.id, { sku });
  };
  const tempsFor = (k) => {
    const td = NFC.TEMP_DEFAULTS[k] || NFC.TEMP_DEFAULTS.PLA;
    return { extruder: { min: td.ext[0], max: td.ext[1] }, bed: { min: td.bed[0], max: td.bed[1] } };
  };

  return (
    <Modal title={t('nfc_title') + ' — ' + material.name} onClose={onClose}
      footer={<>
        <Button variant="subtle" onClick={onClose}>{t('cancel')}</Button>
        <Button variant="ghost" icon="copy" onClick={copyOut} disabled={hasError}>{isBinary ? t('copy_hex') : 'JSON'}</Button>
        <Button variant="ghost" icon="download2" onClick={downloadFile} disabled={hasError}>{isBinary ? '.bin' : '.json'}</Button>
        <Button variant="primary" icon="nfc" onClick={writeNfc} disabled={!supported || hasError || writeState === 'scanning'}>{t('nfc_write')}</Button>
      </>}>

      <Field label={t('nfc_format')} hint={fmt.builtin ? null : t('nfc_custom')}>
        <Select value={fmtId} onChange={setFmtId}>
          {formats.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
        </Select>
      </Field>

      {hasError && (
        <div className="flash-err" style={{ marginBottom: 0 }}>
          <Icon name="alert" /> {out.error}
        </div>
      )}

      <div className="nfc-card">
        <div className="nfc-chip"><Icon name="nfc" /></div>
        <div className="nfc-card-main">
          <div className="nfc-sku mono">{data.sku}<button type="button" onClick={regenSku} title={t('nfc_regen')}><Icon name="history" /></button></div>
          <div className="nfc-card-meta mono">{data.brand} · {data.material} · ⌀{(data.diameter / 100).toFixed(2)}mm</div>
        </div>
        <span className="nfc-swatch" style={{ background: colorHex }} />
      </div>

      <div className="nfc-fields">
        <Field label={t('brand')} hint={t('nfc_brand_hint')}><TextInput value={data.brand} onChange={v => set({ brand: String(v).toUpperCase().slice(0, 4) })} /></Field>
        <Field label={t('mat_type')}>
          <Select value={data.material} onChange={v => set({ material: v, ...tempsFor(v) })}>
            {Object.keys(NFC.MAT_SKU).map(k => <option key={k} value={k}>{k}</option>)}
          </Select>
        </Field>
        <Field label={t('nfc_ext_temp')}>
          <div className="flex" style={{ gap: 8 }}>
            <NumberInput value={data.extruder.min} min={0} max={400} step={5} onChange={v => set({ extruder: { ...data.extruder, min: v === '' ? 0 : v } })} affix="°C" />
            <NumberInput value={data.extruder.max} min={0} max={400} step={5} onChange={v => set({ extruder: { ...data.extruder, max: v === '' ? 0 : v } })} affix="°C" />
          </div>
        </Field>
        <Field label={t('nfc_bed_temp')}>
          <div className="flex" style={{ gap: 8 }}>
            <NumberInput value={data.bed.min} min={0} max={200} step={5} onChange={v => set({ bed: { ...data.bed, min: v === '' ? 0 : v } })} affix="°C" />
            <NumberInput value={data.bed.max} min={0} max={200} step={5} onChange={v => set({ bed: { ...data.bed, max: v === '' ? 0 : v } })} affix="°C" />
          </div>
        </Field>
        <Field label={t('spool') + ' (g)'}><NumberInput value={data.weight} min={1} step={50} onChange={v => set({ weight: v === '' ? 1000 : v })} affix="g" /></Field>
        <Field label={t('nfc_length')}><NumberInput value={data.totalLength} min={1} step={10} onChange={v => { const val = v === '' ? 1 : v; set({ totalLength: val, remainingLength: val }); }} affix="m" /></Field>
      </div>

      {fmt.id === 'ace' && <div className="nfc-note mono"><Icon name="alert" /><span>{t('nfc_note')}</span></div>}

      <details className="nfc-dump">
        <summary>{isBinary ? t('nfc_dump') + ' · NTAG · ACE v2' : t('nfc_payload') + ' · NDEF JSON'}</summary>
        {isBinary ? (
          <div className="nfc-pages">
            {out.rows.map(r => (
              <div className="nfc-pg" key={r.page}>
                <span className="pg-n mono">P{String(r.page).padStart(2, '0')}</span>
                <span className="pg-hex mono">{r.hex}</span>
                <span className="pg-ascii mono">{r.ascii}</span>
              </div>
            ))}
          </div>
        ) : (
          <pre className="nfc-json mono">{out.error ? '⚠ ' + out.error + '\n' + out.text : out.text}</pre>
        )}
      </details>

      <div className={'nfc-status s-' + writeState}>
        {!supported && <span className="muted mono" style={{ fontSize: 11 }}><Icon name="alert" style={{ width: 13, height: 13 }} /> {t('nfc_unsupported')}</span>}
        {supported && writeState === 'idle' && <span className="muted mono" style={{ fontSize: 11 }}>{t('nfc_ready', { fmt: fmt.name })}</span>}
        {writeMsg && writeState !== 'idle' && <span className="mono" style={{ fontSize: 11 }}>{writeMsg}</span>}
        {writeMsg && writeState === 'idle' && <span className="mono" style={{ fontSize: 11, color: 'var(--good)' }}>{writeMsg}</span>}
      </div>
    </Modal>
  );
}

window.NfcModal = NfcModal;
