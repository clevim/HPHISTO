/* Tela Calculadora — modo simples + detalhado, multicor/AMS, canais 2-faixas, impostos e MoonKobra */

function ReadoutPanel({ result, store, input, onSave, onExport, onSaveProduct, onApplyMargin, hoverKey, onHoverKey, isEditing, kitItems, kitName, onKitNameChange, onAddToKit, onRemoveKitItem, onClearKit }) {
  const t = store.t;
  const s = store.settings;
  const lineLabel = (key) => key === 'material_cost' ? t('material_cost') : t(key);
  const material = store.materials.find(m => m.id === input.materialId);

  const priceFrom = (marginVal) => {
    const simpleMode = (input._mode || 'simple') === 'simple';
    const tierInput = {
      ...input,
      margin: marginVal,
      totalOverride: '',
      ...(simpleMode ? {
        perPlate: 1,
        urgent: false,
        couponCode: '',
        exclude: [],
        laborHours: 0,
        modelingFee: 0,
        packaging: 0,
        shipping: 0,
        consumables: [],
        wastePct: 0,
        discountPct: 0,
        discountValue: 0,
      } : {}),
    };
    const tmp = CALC.compute(
      tierInput,
      store.printers.find(p => p.id === input.printerId),
      material,
      { ...s, monthlyOverhead: (!simpleMode && input.useOverhead === false) ? 0 : s.monthlyOverhead },
      store.materials
    );
    return tmp.unitPrice;
  };

  const tiers = [
    { key: 'tier_retail', m: s.tierRetail ?? 80 },
    { key: 'tier_wholesale', m: s.tierWholesale ?? 45 },
    { key: 'tier_reseller', m: s.tierReseller ?? 20 },
  ];
  const heat = Math.max(0, Math.min(1, (result.margin || 0) / 250));
  const maxLine = Math.max(...(result.lines || []).map(x => x.value), 0.0001);

  return (
    <div className="stack readout-col">
      <BuildChamber result={result} store={store} input={input} material={material} hoverKey={hoverKey} onHoverKey={onHoverKey} />

      {s.forgeBar && result.unitCost > 0 && (
        <div className="forge-bar" title={t('forge_temp')}>
          <div className="forge-track">
            <div className="forge-fill" style={{ width: (10 + heat * 90) + '%' }} />
            <div className="forge-tip" style={{ left: (10 + heat * 90) + '%' }}><Icon name="flame" /></div>
          </div>
          <div className="forge-meta mono">
            <span>{t('margin')} {result.margin}% · {t('real_margin')} {result.realMarginPct}%</span>
            <span>{t('profit')} {store.money(result.unitProfit)}</span>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <Icon name="coins" className="ico" />
          <h3>{t('breakdown')}</h3>
          <div className="spacer" />
          <span className="card-title-mono">
            {(result.weight + (result.flushG || 0)).toFixed(1)}g · {result.hours.toFixed(2)}h
          </span>
        </div>
        <div className="card-pad">
          {result.lines.length === 0 && <div className="muted" style={{ fontSize: 13 }}>{t('empty_calc')}</div>}
          <div className="brk">
            {result.lines.map(l => (
              <div
                className={'brk-row' + (hoverKey === l.key ? ' is-hot' : '')}
                key={l.key}
                onMouseEnter={() => onHoverKey && onHoverKey(l.key)}
                onMouseLeave={() => onHoverKey && onHoverKey(null)}
              >
                <span className="bk-label" style={{ minWidth: 120 }}>
                  <span className="bk-dot" style={{ background: l.color }} />
                  {lineLabel(l.key)}
                </span>
                <span className="bk-bar-wrap">
                  <span className="bk-bar" style={{ width: (l.value / maxLine * 100) + '%', background: l.color }} />
                </span>
                <span className="bk-val">{store.money(l.value)}</span>
              </div>
            ))}
          </div>

          <div className="brk-total">
            <span className="t-label">{t('total_cost')}{result.qty > 1 ? ' (1×)' : ''}</span>
            <span className="t-val">{store.money(result.unitCost)}</span>
          </div>
          {(result.feesChannel > 0 || result.feesTax > 0) && (
            <div className="brk-total" style={{ borderTop: 'none', paddingTop: 2, fontSize: 12 }}>
              <span className="t-label muted">{t('fees_taxes')}</span>
              <span className="mono muted">{store.money(result.feesChannel + result.feesTax)}</span>
            </div>
          )}
          {Array.isArray(result.discounts) && result.discounts.map((d, i) => (
            <div key={i} className="brk-total" style={{ borderTop: 'none', paddingTop: 2, fontSize: 12 }}>
              <span className="t-label" style={{ color: 'var(--good)' }}>− Desconto {d.label || ''}</span>
              <span className="mono" style={{ color: 'var(--good)' }}>−{store.money(d.value)}</span>
            </div>
          ))}
          {result.qty > 1 && (
            <div className="brk-total" style={{ borderTop: 'none', paddingTop: 4 }}>
              <span className="t-label" style={{ color: 'var(--accent)' }}>{t('total_for')} {result.qty}×</span>
              <span className="t-val" style={{ color: 'var(--accent)' }}>{store.money(result.totalPrice)}</span>
            </div>
          )}
        </div>
      </div>

      {result.unitCost > 0 && (
        <div className="card">
          <div className="card-head">
            <Icon name="tag" className="ico" />
            <h3>{t('tiers_title')}</h3>
            <span className="card-title-mono" style={{ marginLeft: 'auto' }}>clique p/ aplicar</span>
          </div>
          <div className="tiers">
            {tiers.map(tr => (
              <button
                type="button"
                className={'tier-row tier-btn' + (Number(input.margin) === Number(tr.m) ? ' on' : '')}
                key={tr.key}
                onClick={() => onApplyMargin && onApplyMargin(tr.m)}
              >
                <span className="tier-name">{t(tr.key)}</span>
                <span className="tier-margin mono">{tr.m}%</span>
                <span className="tier-price mono">{store.money(priceFrom(tr.m))}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {Array.isArray(kitItems) && kitItems.length > 0 && (
        <div className="card">
          <div className="card-head">
            <Icon name="layers" className="ico" />
            <h3>Kit ({kitItems.length} {kitItems.length === 1 ? 'peça' : 'peças'})</h3>
            <div className="spacer" />
            <button type="button" className="btn btn-ghost" style={{ padding: '3px 8px', fontSize: 11 }} onClick={onClearKit}>Limpar</button>
          </div>
          <div className="card-pad stack" style={{ gap: 8 }}>
            <TextInput value={kitName} onChange={onKitNameChange} placeholder="Nome do kit (opcional)" />
            <div className="stack" style={{ gap: 6 }}>
              {kitItems.map(it => (
                <div key={it.id} className="flex between" style={{ gap: 8, fontSize: 12, padding: '6px 8px', background: 'var(--paper)', border: '1px solid var(--line)', borderRadius: 6 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <b style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.qty}× {it.name}</b>
                    <span className="muted mono" style={{ fontSize: 10 }}>{it.materialName} · {(it.weight || 0).toFixed(0)}g</span>
                  </div>
                  <span className="mono">{store.money(it.totalPrice)}</span>
                  <button type="button" className="btn btn-ghost" style={{ padding: '2px 6px', fontSize: 11 }} onClick={() => onRemoveKitItem(it.id)} aria-label="Remover peça">×</button>
                </div>
              ))}
            </div>
            <div className="flex between" style={{ borderTop: '1px solid var(--line)', paddingTop: 8, fontWeight: 700 }}>
              <span>Total do kit</span>
              <span className="mono" style={{ color: 'var(--accent)' }}>
                {store.money(kitItems.reduce((a, b) => a + (Number(b.totalPrice) || 0), 0))}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="flex" style={{ gap: 8 }}>
        <Button variant="ghost" icon="history" onClick={onSave} style={{ flex: 1 }}>
          {kitItems && kitItems.length > 0 ? 'Salvar kit' : (isEditing ? t('update_quote') : t('save_quote'))}
        </Button>
        <Button variant="primary" icon="doc" onClick={onExport} style={{ flex: 1 }}>
          {kitItems && kitItems.length > 0 ? 'PDF / Link do kit' : t('export_pdf')}
        </Button>
      </div>
      <div className="flex" style={{ gap: 8 }}>
        <Button variant="subtle" icon="plus" onClick={onAddToKit} style={{ flex: 1, justifyContent: 'center' }}>
          + Peça ao kit
        </Button>
        <Button variant="subtle" icon="box" onClick={onSaveProduct} style={{ flex: 1, justifyContent: 'center' }}>
          {t('save_to_catalog')}
        </Button>
      </div>
    </div>
  );
}

function GcodeDrop({ store, onParsed, fileName, onClear, onOpenMoon }) {
  const t = store.t;
  const [drag, setDrag] = useState(false);
  const inputRef = useRef();
  const mkEnabled = !store.isDemo && !!(store.settings.moonkobra?.enabled && store.settings.moonkobra?.baseUrl);

  const handle = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target.result;
      const parsed = GCODE.parseGcode(text);
      let geo = null;
      try { geo = GCODE.parseGcodeGeo(text); } catch { geo = null; }
      onParsed(parsed, file.name, geo);
    };
    reader.readAsText(file);
  };

  if (fileName) {
    return (
      <div className="dropzone" style={{ borderStyle: 'solid', borderColor: 'var(--good)' }}>
        <div className="dz-ico" style={{ color: 'var(--good)' }}><Icon name="check" /></div>
        <div className="grow">
          <div style={{ fontWeight: 600, fontSize: 14 }}>{t('gcode_loaded')}</div>
          <div className="muted mono" style={{ fontSize: 11.5 }}>{fileName}</div>
        </div>
        <Button variant="subtle" size="sm" onClick={onClear}>{t('gcode_clear')}</Button>
      </div>
    );
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div
        className={'dropzone' + (drag ? ' drag' : '')}
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current.click()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current.click(); } }}
        onDragOver={e => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={e => { e.preventDefault(); setDrag(false); handle(e.dataTransfer.files[0]); }}
      >
        <div className="dz-ico"><Icon name="upload" /></div>
        <div className="grow">
          <div style={{ fontWeight: 600, fontSize: 14 }}>{t('gcode_drop')}</div>
          <div className="muted" style={{ fontSize: 12 }}>{t('gcode_hint')}</div>
        </div>
        <input ref={inputRef} type="file" accept=".gcode,.gco,.g,.nc,text/plain" style={{ display: 'none' }}
          onChange={e => handle(e.target.files[0])} />
      </div>
      {mkEnabled && (
        <Button variant="ghost" size="sm" icon="printer" onClick={onOpenMoon} style={{ alignSelf: 'flex-start' }}>
          {t('moonkobra_import')}
        </Button>
      )}
    </div>
  );
}

function MoonGcodeModal({ store, printerId, onImport, onClose }) {
  const { toast } = useToast();
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [importingId, setImportingId] = useState(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    const ctrl = new AbortController();
    const qs = printerId ? `?printerId=${encodeURIComponent(printerId)}` : '';
    fetch('/api/moonkobra/files' + qs, { signal: ctrl.signal })
      .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'Erro'); return d; })
      .then(list => setFiles(Array.isArray(list) ? list : []))
      .catch(err => { if (err.name !== 'AbortError') toast.err(err.message); })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [printerId]);

  const pick = async (f) => {
    const id = f.id || f.file_id;
    setImportingId(id);
    try {
      const qs = printerId ? `?printerId=${encodeURIComponent(printerId)}` : '';
      const r = await fetch(`/api/moonkobra/files/${encodeURIComponent(id)}/import${qs}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Falha ao importar');
      onImport(d.parsed, d.filename || f.filename || f.name, d.geo, id);
      toast.ok('G-code importado do MoonKobra!');
      onClose();
    } catch (err) {
      toast.err(err.message);
    } finally {
      setImportingId(null);
    }
  };

  const fmtSec = (sec) => {
    const s = Math.round(Number(sec) || 0);
    if (!s) return '';
    const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
    return h > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${m}min`;
  };

  const filtered = files.filter(f => !q.trim() || String(f.filename || f.name || '').toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <Modal title="G-codes no MoonKobra" onClose={onClose}>
      <Field label="Buscar arquivo">
        <TextInput value={q} onChange={setQ} placeholder="Filtrar por nome..." />
      </Field>
      {loading ? <div className="muted mono" style={{ fontSize: 12 }}>Consultando MoonKobra...</div> : (
        <div className="stack" style={{ gap: 8, maxHeight: 340, overflowY: 'auto' }}>
          {filtered.length === 0 && <div className="muted" style={{ fontSize: 13 }}>Nenhum arquivo encontrado.</div>}
          {filtered.map(f => {
            const id = f.id || f.file_id;
            const name = f.filename || f.name || id;
            const stLabel = f.last_print_status || f.last_status || f.status || 'gcode';
            const est = fmtSec(f.est_print_time_sec);
            return (
              <div key={id} className="row-card" style={{ padding: '10px 12px' }}>
                {f.thumbnail_b64 && (
                  <img
                    src={String(f.thumbnail_b64).startsWith('data:') ? f.thumbnail_b64 : `data:image/png;base64,${f.thumbnail_b64}`}
                    alt=""
                    style={{ width: 38, height: 38, objectFit: 'contain', borderRadius: 4, background: 'var(--readout-bg)', flex: 'none' }}
                  />
                )}
                <div className="rc-main">
                  <div className="rc-title" style={{ fontSize: 13 }}>{name}</div>
                  <div className="rc-meta mono">{stLabel}{est ? ` · ${est}` : ''}</div>
                </div>
                <Button variant="primary" size="sm" disabled={importingId === id} onClick={() => pick(f)}>
                  {importingId === id ? '...' : 'Importar'}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

function CalculatorScreen({ initial, onNavigate }) {
  const store = useStore();
  const { toast } = useToast();
  const t = store.t;
  const [mode, setMode] = useState(() => (initial && initial._mode) || 'simple');
  const [hoverKey, setHoverKey] = useState(null);
  const [moonModal, setMoonModal] = useState(false);
  const [kitItems, setKitItems] = useState([]);
  const [kitName, setKitName] = useState('');

  const defaultInput = useCallback(() => ({
    name: '', quantity: 1, perPlate: 1,
    printerId: store.printers[0]?.id || '', materialId: store.materials[0]?.id || '',
    inputMode: 'weight', weightG: '', lengthM: '',
    timeHours: '', timeMinutes: '',
    gcodeName: null, gcodeGeo: null, moonkobraFileId: null,
    tools: null, flushG: 0, wastePct: '',
    laborHours: '', modelingFee: '', packaging: '', shipping: '',
    useOverhead: true, consumables: [], exclude: [],
    margin: store.settings.defaultMargin ?? 80,
    cardFeePct: store.settings.cardFeePct ?? 0,
    channelId: store.settings.defaultChannel ?? 'pix',
    taxId: store.settings.defaultTax ?? 'mei',
    urgent: false, couponCode: '', discountPct: '', discountValue: '', totalOverride: '',
    notes: '', client: '', clientId: '', status: 'draft', orderId: null,
  }), [store.printers, store.materials, store.settings]);

  const hydrateInitial = (init) => {
    const base = defaultInput();
    if (!init) return base;
    return {
      ...base,
      ...init,
      consumables: Array.isArray(init.consumables) ? init.consumables : [],
      exclude: Array.isArray(init.exclude) ? init.exclude : [],
    };
  };

  const [input, setInput] = useState(() => hydrateInitial(initial));

  useEffect(() => {
    if (initial) {
      setInput(hydrateInitial(initial));
      setMode(initial._mode || 'detailed');
    }
  }, [initial]);

  // Garante fallback automático caso impressora/material carregue assincronamente ou tenha sido excluído
  useEffect(() => {
    setInput(cur => {
      const pOk = store.printers.some(p => p.id === cur.printerId);
      const mOk = store.materials.some(m => m.id === cur.materialId);
      if ((pOk || store.printers.length === 0) && (mOk || store.materials.length === 0)) return cur;
      return {
        ...cur,
        printerId: pOk ? cur.printerId : (store.printers[0]?.id || ''),
        materialId: mOk ? cur.materialId : (store.materials[0]?.id || ''),
      };
    });
  }, [store.printers, store.materials]);

  const set = (patch) => setInput(s => ({ ...s, ...patch }));

  const printer = store.printers.find(p => p.id === input.printerId);
  const material = store.materials.find(m => m.id === input.materialId);

  const effSettings = {
    ...store.settings,
    monthlyOverhead: (mode === 'detailed' && input.useOverhead === false) ? 0 : store.settings.monthlyOverhead,
  };
  const calcInput = {
    ...input,
    _mode: mode,
    quantity: Number(input.quantity) || 1,
    perPlate: mode === 'detailed' ? (Number(input.perPlate) || 1) : 1,
    weightG: Number(input.weightG) || 0,
    lengthM: Number(input.lengthM) || 0,
    timeHours: Number(input.timeHours) || 0,
    timeMinutes: Number(input.timeMinutes) || 0,
    urgent: mode === 'detailed' ? !!input.urgent : false,
    couponCode: mode === 'detailed' ? (input.couponCode || '') : '',
    exclude: mode === 'detailed' ? (input.exclude || []) : [],
    laborHours: mode === 'detailed' ? (Number(input.laborHours) || 0) : 0,
    modelingFee: mode === 'detailed' ? (Number(input.modelingFee) || 0) : 0,
    packaging: mode === 'detailed' ? (Number(input.packaging) || 0) : 0,
    shipping: mode === 'detailed' ? (Number(input.shipping) || 0) : 0,
    consumables: mode === 'detailed' ? (input.consumables || []) : [],
    wastePct: mode === 'detailed' ? (Number(input.wastePct) || 0) : 0,
    discountPct: mode === 'detailed' ? (Number(input.discountPct) || 0) : 0,
    discountValue: mode === 'detailed' ? (Number(input.discountValue) || 0) : 0,
    totalOverride: mode === 'detailed' ? (Number(input.totalOverride) || 0) : 0,
    margin: input.margin !== '' && input.margin != null ? Number(input.margin) : (store.settings.defaultMargin || 0),
    cardFeePct: input.cardFeePct !== '' && input.cardFeePct != null ? Number(input.cardFeePct) : 0,
  };

  const result = CALC.compute(calcInput, printer, material, effSettings, store.materials);

  const estWeight = input.inputMode === 'length' && material
    ? CALC.weightFromLength(Number(input.lengthM) || 0, material) : null;

  // checagem de estoque (considera estoque disponível descontando reservas da agenda)
  const neededG = ((result.weight || 0) + (result.flushG || 0)) * (Number(input.quantity) || 1);
  const matStock = material ? APP_DATA.materialStock(material, store.schedule) : { available: 0 };
  const stockShort = material && neededG > 0 && neededG > matStock.available;

  const matchMaterialForTool = (type, colorHex) => {
    if (!store.materials.length) return material?.id || '';
    const tUp = String(type || '').toUpperCase();
    const byType = store.materials.filter(m => String(m.type || '').toUpperCase() === tUp);
    if (byType.length === 1) return byType[0].id;
    if (byType.length > 1 && colorHex) {
      const hex = colorHex.toLowerCase();
      const exact = byType.find(m => String(m.color || '').toLowerCase() === hex);
      if (exact) return exact.id;
      return byType[0].id;
    }
    return material?.id || store.materials[0]?.id || '';
  };

  const applyParsedGcode = (parsed, name, geo, moonFileId) => {
    const patch = {
      inputMode: 'gcode',
      gcodeName: name,
      gcodeGeo: geo || null,
      moonkobraFileId: moonFileId || null,
    };
    if (!input.name && name) patch.name = name.replace(/\.(gcode|gco|g)$/i, '');
    if (parsed.weightG != null) patch.weightG = +parsed.weightG.toFixed(2);
    else if (parsed.lengthM != null && material) patch.weightG = +CALC.weightFromLength(parsed.lengthM, material).toFixed(2);

    if (parsed.timeHours != null) patch.timeHours = parsed.timeHours;
    if (parsed.timeMinutes != null) patch.timeMinutes = parsed.timeMinutes;

    // Multi-ferramenta / purga ACE
    const gramsArr = Array.isArray(parsed.grams) ? parsed.grams : [];
    const flushArr = Array.isArray(parsed.flushG) ? parsed.flushG : [];
    const activeTools = gramsArr
      .map((g, i) => {
        const matchedMat = matchMaterialForTool(parsed.types && parsed.types[i], parsed.colours && parsed.colours[i]);
        return {
          tool: i,
          weightG: +Number(g || 0).toFixed(2),
          flushG: +Number(flushArr[i] || 0).toFixed(2),
          type: (parsed.types && parsed.types[i]) || 'PLA',
          color: (parsed.colours && parsed.colours[i]) || '',
          pricePerKg: matchedMat ? '' : ((parsed.costPerKg && parsed.costPerKg[i]) || ''),
          materialId: matchedMat,
        };
      })
      .filter(tl => tl.weightG > 0 || tl.flushG > 0);

    if (activeTools.length > 1 || activeTools.some(tl => tl.flushG > 0)) {
      patch.tools = activeTools;
      patch.flushG = +activeTools.reduce((a, b) => a + b.flushG, 0).toFixed(2);
    } else {
      patch.tools = null;
      patch.flushG = 0;
    }

    set(patch);
  };

  const cleanInputForSave = () => {
    const { gcodeGeo, _editingQuoteId, ...rest } = input;
    return { ...rest, _mode: mode };
  };

  const linkedOrder = input.orderId ? (store.orders || []).find(o => o.id === input.orderId) : null;

  const addToKit = () => {
    if (!printer || !material || (result.totalPrice || 0) <= 0) {
      toast.info('Informe peso e tempo válidos antes de adicionar ao kit.');
      return;
    }
    const matLabel = result.tools.length > 1 ? result.tools.map(tl => tl.name).join(' + ') : material.name;
    setKitItems(arr => [...arr, {
      id: APP_DATA.uid('kit_'),
      name: (input.name || '').trim() || `Peça ${arr.length + 1}`,
      qty: result.qty || 1,
      materialName: matLabel,
      unitPrice: result.unitPrice,
      totalPrice: result.totalPrice,
      unitCost: result.unitCost,
      feesChannel: result.feesChannel || 0,
      feesTax: result.feesTax || 0,
      weight: result.weight || 0,
      hours: result.hours || 0,
      input: cleanInputForSave(),
    }]);
    set({ name: '', gcodeName: null, gcodeGeo: null });
    toast.ok('Peça adicionada ao kit!');
  };

  const buildPayloadFromState = () => {
    if (kitItems.length > 0) {
      const totalQty = kitItems.reduce((a, b) => a + (Number(b.qty) || 1), 0);
      const sumTotal = +kitItems.reduce((a, b) => a + (Number(b.totalPrice) || 0), 0).toFixed(2);
      const sumWeight = +kitItems.reduce((a, b) => a + (Number(b.weight) || 0), 0).toFixed(1);
      const sumHours = +kitItems.reduce((a, b) => a + (Number(b.hours) || 0), 0).toFixed(2);
      const sumCost = +kitItems.reduce((a, b) => a + ((Number(b.unitCost) || 0) * (Number(b.qty) || 1)), 0).toFixed(2);
      const sumCh = +kitItems.reduce((a, b) => a + (Number(b.feesChannel) || 0), 0).toFixed(2);
      const sumTx = +kitItems.reduce((a, b) => a + (Number(b.feesTax) || 0), 0).toFixed(2);
      return {
        input: cleanInputForSave(),
        items: kitItems,
        result: {
          ...result,
          qty: totalQty,
          unitPrice: totalQty > 0 ? +(sumTotal / totalQty).toFixed(2) : sumTotal,
          totalPrice: sumTotal,
          unitCost: totalQty > 0 ? +(sumCost / totalQty).toFixed(2) : sumCost,
          weight: sumWeight,
          hours: sumHours,
          feesChannel: sumCh,
          feesTax: sumTx,
          shippingTotal: 0,
          discounts: [],
        },
        printerName: printer.name,
        materialName: kitItems.map(it => it.materialName).filter((v, i, a) => a.indexOf(v) === i).join(' + '),
        currency: store.settings.currency,
        name: kitName.trim() || `Kit (${kitItems.length} peças)`,
        clientId: input.clientId || null,
        status: input.status || 'draft',
        orderId: input.orderId || null,
      };
    }
    return {
      input: cleanInputForSave(),
      result,
      printerName: printer.name,
      materialName: result.tools.length > 1 ? result.tools.map(tl => tl.name).join(' + ') : material.name,
      currency: store.settings.currency,
      name: input.name || t('piece'),
      clientId: input.clientId || null,
      status: input.status || 'draft',
      orderId: input.orderId || null,
    };
  };

  const save = () => {
    if (!printer || !material) return;
    const editingId = input._editingQuoteId;
    const payload = buildPayloadFromState();
    if (editingId) {
      store.updateQuote(editingId, payload);
      if (window.FX) FX.cling(store.settings.soundOn);
      toast.ok(t('updated_ok'));
      setKitItems([]); setKitName('');
      onNavigate && onNavigate('history', { flash: true });
    } else {
      store.saveQuote(payload);
      if (window.FX) FX.cling(store.settings.soundOn);
      toast.ok(t('saved_ok'));
      setKitItems([]); setKitName('');
      onNavigate && onNavigate('history', { flash: true });
    }
  };

  const saveProduct = () => {
    if (!printer || !material) return;
    store.addProduct({
      name: input.name || t('piece'),
      color: material.color || 'var(--accent)',
      input: cleanInputForSave(),
      materialId: material.id,
      printerId: printer.id,
      weightG: result.weight,
      marginPct: Number(input.margin) || store.settings.defaultMargin || 80,
      dynamicPrice: true,
      isPublic: false,
      unitCost: result.unitCost,
      unitPrice: result.unitPrice,
      weight: result.weight,
      hours: result.hours,
      materialName: material.name,
      printerName: printer.name,
    });
    if (window.FX) FX.cling(store.settings.soundOn);
    toast.ok(t('product_saved'));
    onNavigate && onNavigate('catalog', { flash: true });
  };

  const exportPdf = () => {
    if (!printer || !material) return;
    const baseQuote = buildPayloadFromState();
    let qObj;
    if (input._editingQuoteId) {
      store.updateQuote(input._editingQuoteId, baseQuote);
      const existing = store.history.find(x => x.id === input._editingQuoteId);
      qObj = { ...(existing || {}), ...baseQuote, id: input._editingQuoteId, savedAt: existing?.savedAt || Date.now() };
    } else if (input.orderId) {
      // Orçamento de OS precisa ser persistido para gerar link público /orcamento/:token válido
      qObj = store.saveQuote({ ...baseQuote, status: input.status || 'sent' });
      set({ _editingQuoteId: qObj.id });
    } else {
      qObj = { ...baseQuote, id: APP_DATA.uid('q_'), savedAt: Date.now() };
    }
    setKitItems([]); setKitName('');
    onNavigate && onNavigate('quote', { from: 'calc', quote: qObj });
  };

  if (store.printers.length === 0 || store.materials.length === 0) {
    const missPrn = store.printers.length === 0;
    return (
      <div className="page">
        <div className="empty">
          <Icon name={missPrn ? 'printer' : 'layers'} />
          <p style={{ fontWeight: 600, color: 'var(--ink)' }}>{missPrn ? t('no_printer') : t('no_material')}</p>
          <Button variant="primary" icon="plus" style={{ marginTop: 12 }} onClick={() => onNavigate(missPrn ? 'printers' : 'materials')}>
            {missPrn ? t('add_printer') : t('add_material')}
          </Button>
        </div>
      </div>
    );
  }

  const channels = Array.isArray(store.settings.channels) ? store.settings.channels : [];
  const taxes = Array.isArray(store.settings.taxes) ? store.settings.taxes : [];

  return (
    <div className="page">
      {linkedOrder && (
        <div className="order-ctx-banner">
          <Icon name="inbox" />
          <div className="grow">
            <b>{linkedOrder.os}</b> · {linkedOrder.name}
            {linkedOrder.deadline && <span> · prazo {linkedOrder.deadline}</span>}
            {linkedOrder.materialPref && <span> · {linkedOrder.materialPref}</span>}
          </div>
          {linkedOrder.model?.hasFile && (
            <a className="btn btn-subtle btn-sm" href={linkedOrder.model.fileUrl} download={linkedOrder.model.value}>
              <Icon name="download" /> {linkedOrder.model.value}
            </a>
          )}
        </div>
      )}

      <div className="grid grid-calc">
        <div className="stack" style={{ gap: 18 }}>
          {/* PEÇA */}
          <div className="card">
            <div className="card-head">
              <Icon name="cube" className="ico" />
              <h3>{t('piece')}</h3>
              <div className="spacer" />
              <Segmented value={mode} onChange={setMode} options={[
                { value: 'simple', label: t('mode_simple') },
                { value: 'detailed', label: t('mode_detailed') },
              ]} />
            </div>
            <div className="card-pad stack">
              <div className="grid grid-2" style={{ gap: 14 }}>
                <Field label={t('piece_name')}>
                  <TextInput value={input.name} onChange={v => set({ name: v })} placeholder="Ex: Vaso geométrico" />
                </Field>
                <Field label={t('quantity')}>
                  <NumberInput value={input.quantity} min={1} step={1} onChange={v => set({ quantity: v })} affix="un" />
                </Field>
              </div>
              <div className="grid grid-2" style={{ gap: 14 }}>
                <Field label={t('printer')}>
                  <Select value={input.printerId} onChange={v => set({ printerId: v })}>
                    {store.printers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                </Field>
                <Field label={t('material')}>
                  <Select value={input.materialId} onChange={v => set({ materialId: v })}>
                    {store.materials.map(m => <option key={m.id} value={m.id}>{m.name} — {store.money(m.pricePerKg)}/kg</option>)}
                  </Select>
                </Field>
              </div>
              <div className="grid grid-2" style={{ gap: 14 }}>
                <Field label={t('client')}>
                  <Select value={input.clientId || ''} onChange={v => set({ clientId: v })}>
                    <option value="">{t('no_client')}</option>
                    {(store.clients || []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                </Field>
                <Field label={t('quote_status')}>
                  <Segmented value={input.status || 'draft'} onChange={v => set({ status: v })} options={[
                    { value: 'draft', label: t('st_quote_draft') },
                    { value: 'sent', label: t('st_quote_sent') },
                    { value: 'approved', label: t('st_quote_approved') },
                  ]} />
                </Field>
              </div>
              <Field label={t('notes')}>
                <TextInput value={input.notes} onChange={v => set({ notes: v })} placeholder="Observações visíveis no PDF do cliente..." />
              </Field>
            </div>
          </div>

          {/* FILAMENTO + TEMPO */}
          <div className="card">
            <div className="card-head">
              <Icon name="spool" className="ico" />
              <h3>{t('filament')} · {t('print_time')}</h3>
            </div>
            <div className="card-pad stack">
              <Segmented
                value={input.inputMode}
                onChange={v => set({ inputMode: v, ...(v !== 'gcode' ? { gcodeName: null, gcodeGeo: null, tools: null, flushG: 0 } : {}) })}
                options={[
                  { value: 'weight', label: t('by_weight') },
                  { value: 'length', label: t('by_length') },
                  { value: 'gcode', label: t('by_gcode') },
                ]}
              />

              {input.inputMode === 'gcode' && (
                <GcodeDrop
                  store={store}
                  fileName={input.gcodeName}
                  onParsed={(parsed, name, geo) => applyParsedGcode(parsed, name, geo, null)}
                  onClear={() => set({ gcodeName: null, gcodeGeo: null, tools: null, flushG: 0, weightG: '', timeHours: '', timeMinutes: '' })}
                  onOpenMoon={() => setMoonModal(true)}
                />
              )}

              <div className="grid grid-2" style={{ gap: 14 }}>
                {input.inputMode === 'length' ? (
                  <Field label={t('length')} hint={estWeight ? `≈ ${estWeight.toFixed(1)} g` : null}>
                    <NumberInput value={input.lengthM} min={0} step={0.1} onChange={v => set({ lengthM: v })} affix="m" />
                  </Field>
                ) : (
                  <Field label={t('weight')} hint={result.flushG > 0 ? `+ ${result.flushG.toFixed(1)}g purga ACE` : null}>
                    <NumberInput value={input.weightG} min={0} step={0.1} onChange={v => set({ weightG: v, tools: null })} affix="g" />
                  </Field>
                )}
                <Field label={t('print_time')}>
                  <div className="flex" style={{ gap: 8 }}>
                    <NumberInput value={input.timeHours} min={0} step={1} onChange={v => set({ timeHours: v })} affix={t('hours')} />
                    <NumberInput value={input.timeMinutes} min={0} max={59} step={1} onChange={v => set({ timeMinutes: v })} affix={t('minutes')} />
                  </div>
                </Field>
              </div>

              {/* Ferramentas multicor detectadas do G-code */}
              {Array.isArray(input.tools) && input.tools.length > 0 && (
                <div className="stack" style={{ gap: 8, paddingTop: 4 }}>
                  <div className="card-title-mono">Slots / Multicor detectados ({input.tools.length})</div>
                  {input.tools.map((tl, idx) => (
                    <div key={idx} className="flex" style={{ gap: 8, alignItems: 'center' }}>
                      <span className="cal-dot" style={{ background: tl.color || 'var(--accent)', width: 12, height: 12, flex: 'none' }} />
                      <span className="mono" style={{ fontSize: 11, minWidth: 58 }}>
                        T{tl.tool} · {tl.weightG}g{tl.flushG > 0 ? `+${tl.flushG}g` : ''}
                      </span>
                      <div className="grow">
                        <Select
                          value={tl.materialId || input.materialId}
                          onChange={v => {
                            const next = input.tools.map((x, j) => j === idx ? { ...x, materialId: v, pricePerKg: '' } : x);
                            set({ tools: next });
                          }}
                        >
                          {store.materials.map(m => <option key={m.id} value={m.id}>{m.name} ({store.money(m.pricePerKg)}/kg)</option>)}
                        </Select>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {stockShort && (
                <div className="stock-alert">
                  <span className="sa-bar"><span className="sa-fill" style={{ width: Math.min(100, (matStock.available / neededG) * 100) + '%' }} /></span>
                  <Icon name="bolt" />
                  <span><b>{t('stock_warn')}</b> · {material.name} {t('stock_need')} {neededG.toFixed(0)}g · {t('stock_have')} {matStock.available.toFixed(0)}g</span>
                </div>
              )}
            </div>
          </div>

          {mode === 'detailed' && <DetailedSection store={store} input={input} set={set} />}

          {/* PREÇO */}
          <div className="card">
            <div className="card-head">
              <Icon name="tag" className="ico" />
              <h3>{t('price_block')}</h3>
              <div className="spacer" />
              <span className="card-title-mono">{t('real_margin')}: {result.realMarginPct}%</span>
            </div>
            <div className="card-pad stack">
              <div className="calc-knob-row">
                <Knob
                  value={Math.min(store.settings.pricingMode === 'margin' ? 90 : 300, Number(input.margin) || 0)}
                  min={0}
                  max={store.settings.pricingMode === 'margin' ? 90 : 300}
                  step={5}
                  unit=""
                  onChange={v => set({ margin: v })}
                  format={(x) => x + '%'}
                  size={130}
                  label={store.settings.pricingMode === 'margin' ? 'Margem' : t('margin')}
                />
                <div className="ck-fields">
                  <div className="sell-eq">
                    <div className="se-row"><span>{t('cost')}</span><b className="mono">{store.money(result.unitCost)}</b></div>
                    {(result.feesChannel > 0 || result.feesTax > 0) && (
                      <>
                        <div className="se-op">+</div>
                        <div className="se-row">
                          <span>{t('fees_taxes')}</span>
                          <b className="mono">{store.money((result.feesChannel + result.feesTax) / (result.qty || 1))}</b>
                        </div>
                      </>
                    )}
                    {result.shippingTotal > 0 && (
                      <>
                        <div className="se-op">+</div>
                        <div className="se-row">
                          <span>{t('shipping')}</span>
                          <b className="mono">{store.money(result.shippingTotal / (result.qty || 1))}</b>
                        </div>
                      </>
                    )}
                    <div className="se-op">+</div>
                    <div className="se-row">
                      <span>{t('profit')} · {result.realMarginPct}%</span>
                      <b className="mono" style={{ color: 'var(--good)' }}>{store.money(result.unitProfit)}</b>
                    </div>
                    <div className="se-rule" />
                    <div className="se-row se-total"><span>{t('unit_price')}</span><b className="mono">{store.money(result.unitPrice)}</b></div>
                  </div>
                  <div className="price-insights">
                    {result.breakEvenUnit > 0 && (
                      <span className="pi-item" title="Menor preço por peça que ainda paga custo, taxas e imposto">
                        <span className="pi-k">Equilíbrio</span>
                        <b className="mono">{store.money(result.breakEvenUnit)}</b>
                      </span>
                    )}
                    {result.profitPerMachineHour != null && (
                      <span className="pi-item" title="Lucro do pedido dividido pelas horas de impressora que ele ocupa">
                        <span className="pi-k">Lucro / h máquina</span>
                        <b className="mono" style={{ color: result.profitPerMachineHour >= 0 ? 'var(--good)' : 'var(--danger)' }}>{store.money(result.profitPerMachineHour)}</b>
                      </span>
                    )}
                    {result.minOrderApplied && (
                      <span className="pi-item pi-warn" title="Ajuste o valor em Ajustes → Precificação">
                        <span className="pi-k">Pedido mínimo aplicado</span>
                        <b className="mono">{store.money(result.minOrderTotal)}</b>
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap" style={{ gap: 6 }}>
                    {(store.settings.pricingMode === 'margin' ? [20, 35, 50, 65, 80] : [50, 80, 100, 150, 200]).map(p => (
                      <button type="button" key={p} className={'tag' + (Number(input.margin) === p ? ' accent' : '')} style={{ cursor: 'pointer' }} onClick={() => set({ margin: p })}>{p}%</button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-2" style={{ gap: 14 }}>
                {channels.length > 0 ? (
                  <Field label={t('sales_channel')}>
                    <Select value={input.channelId || ''} onChange={v => set({ channelId: v, cardFeePct: '' })}>
                      {channels.map((ch, idx) => (
                        <option key={ch.id || idx} value={ch.id || String(idx)}>
                          {ch.name} ({ch.pct}%{ch.fixed ? ` + ${store.money(ch.fixed)}` : ''})
                        </option>
                      ))}
                    </Select>
                  </Field>
                ) : (
                  <Field label={t('card_fee')} hint={t('per_piece')}>
                    <NumberInput value={input.cardFeePct} min={0} max={99} step={0.5} onChange={v => set({ cardFeePct: v })} affix="%" />
                  </Field>
                )}
                {taxes.length > 0 && (
                  <Field label={t('tax_regime')}>
                    <Select value={input.taxId || ''} onChange={v => set({ taxId: v })}>
                      {taxes.map((tx, idx) => (
                        <option key={tx.id || idx} value={tx.id || String(idx)}>
                          {tx.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </div>
            </div>
          </div>

          <CompareInline store={store} base={calcInput} effSettings={effSettings} />
        </div>

        <ReadoutPanel
          result={result}
          store={store}
          input={calcInput}
          onSave={save}
          onExport={exportPdf}
          onSaveProduct={saveProduct}
          onApplyMargin={mVal => set({ margin: mVal })}
          hoverKey={hoverKey}
          onHoverKey={setHoverKey}
          isEditing={!!input._editingQuoteId}
          kitItems={kitItems}
          kitName={kitName}
          onKitNameChange={setKitName}
          onAddToKit={addToKit}
          onRemoveKitItem={(id) => setKitItems(arr => arr.filter(x => x.id !== id))}
          onClearKit={() => { setKitItems([]); setKitName(''); }}
        />
      </div>

      {moonModal && (
        <MoonGcodeModal
          store={store}
          printerId={input.printerId}
          onImport={(parsed, filename, geo, fileId) => applyParsedGcode(parsed, filename, geo, fileId)}
          onClose={() => setMoonModal(false)}
        />
      )}
    </div>
  );
}

window.CalculatorScreen = CalculatorScreen;
