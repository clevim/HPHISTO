/* Comparador inline — compara setup atual com alternativas (por volume cm³ igual e inclui modo detalhado) */

function CompareInline({ store, base, effSettings }) {
  const t = store.t;
  const money = (v) => I18N.money(v, store.settings);
  const [open, setOpen] = useState(false);

  const [alts, setAlts] = useState([]);
  const addAlt = () => setAlts(arr => arr.length >= 2 ? arr : [...arr, {
    id: APP_DATA.uid('alt_'),
    printerId: store.printers.find(p => p.id !== base.printerId)?.id || base.printerId,
    materialId: store.materials.find(m => m.id !== base.materialId)?.id || base.materialId,
  }]);
  const setAlt = (id, patch) => setAlts(arr => arr.map(s => s.id === id ? { ...s, ...patch } : s));
  const rmAlt = (id) => setAlts(arr => arr.filter(s => s.id !== id));

  const baseMaterial = store.materials.find(m => m.id === base.materialId);
  const baseDens = Number(baseMaterial?.density) || 1.24;

  const calcFor = (printerId, materialId, isCurrent) => {
    const printer = store.printers.find(p => p.id === printerId);
    const material = store.materials.find(m => m.id === materialId);
    const baseW = base.inputMode === 'length'
      ? CALC.weightFromLength(Number(base.lengthM) || 0, baseMaterial)
      : (Number(base.weightG) || 0);
    // Compara materiais em igual volume (cm³): ajusta peso proporcionalmente à densidade
    const altDens = Number(material?.density) || baseDens;
    const eqWeight = isCurrent ? baseW : (baseW * (altDens / baseDens));
    // Se a impressora tiver speedFactor configurado (ex: 1.5x mais rápida), ajusta tempo
    const basePrn = store.printers.find(p => p.id === base.printerId);
    const baseSpd = Number(basePrn?.speedFactor) || 1;
    const altSpd = Number(printer?.speedFactor) || 1;
    const totalBaseMin = (Number(base.timeHours) || 0) * 60 + (Number(base.timeMinutes) || 0);
    const adjMin = isCurrent ? totalBaseMin : totalBaseMin * (baseSpd / altSpd);

    return CALC.compute({
      ...base,
      inputMode: 'weight',
      tools: isCurrent ? base.tools : undefined,
      flushG: isCurrent ? base.flushG : 0,
      weightG: +eqWeight.toFixed(2),
      timeHours: Math.floor(adjMin / 60),
      timeMinutes: Math.round(adjMin % 60),
    }, printer, material, effSettings || store.settings, store.materials);
  };

  const rows = [
    { id: 'base', current: true, printerId: base.printerId, materialId: base.materialId },
    ...alts,
  ].map(s => ({ ...s, r: calcFor(s.printerId, s.materialId, s.current) }));

  const valid = rows.filter(x => x.r.unitCost > 0);
  const cheapest = valid.length > 1 ? valid.reduce((a, b) => b.r.unitCost < a.r.unitCost ? b : a).id : null;
  const distinctTimes = new Set(valid.map(x => Math.round(x.r.hours * 100))).size > 1;
  const fastest = (valid.length > 1 && distinctTimes)
    ? valid.reduce((a, b) => b.r.hours < a.r.hours ? b : a).id : null;
  const maxPrice = Math.max(...rows.map(x => x.r.unitPrice), 0.01);
  const baseReady = (base.inputMode === 'length' ? (Number(base.lengthM) || 0) : (Number(base.weightG) || 0)) > 0;

  return (
    <div className="card card-pad stack">
      <button type="button" className="cmp-toggle" onClick={() => setOpen(o => !o)}>
        <Icon name="columns" />
        <span className="grow" style={{ textAlign: 'left' }}>{t('compare_inline')}</span>
        {alts.length > 0 && <span className="tag accent">{alts.length + 1}</span>}
        <Icon name="chevron" className={'cmp-chev' + (open ? ' up' : '')} />
      </button>

      {open && (
        <div className="stack" style={{ gap: 12 }}>
          {!baseReady && <div className="muted" style={{ fontSize: 12.5 }}>{t('compare_hint')}</div>}
          <div className="cmp-rows">
            {rows.map((row, i) => {
              const isCheap = row.id === cheapest, isFast = row.id === fastest;
              const printer = store.printers.find(p => p.id === row.printerId);
              return (
                <div className={'cmp-line' + (isCheap ? ' win' : '') + (row.current ? ' current' : '')} key={row.id}>
                  <div className="cl-head">
                    {row.current
                      ? <span className="cl-tag">{t('current_setup')}</span>
                      : <span className="cl-tag alt">{t('setup_n')} {i + 1}</span>}
                    {!row.current && <button type="button" className="cl-rm" aria-label={t('remove')} onClick={() => rmAlt(row.id)}><Icon name="x" /></button>}
                  </div>
                  <div className="cl-selects">
                    {row.current ? (
                      <span className="cl-fixed mono">{printer?.name} · {store.materials.find(m => m.id === row.materialId)?.name}</span>
                    ) : (
                      <>
                        <Select value={row.printerId} onChange={v => setAlt(row.id, { printerId: v })}>
                          {store.printers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </Select>
                        <Select value={row.materialId} onChange={v => setAlt(row.id, { materialId: v })}>
                          {store.materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </Select>
                      </>
                    )}
                  </div>
                  <div className="cl-metrics">
                    <div className="cl-price mono">
                      {money(row.r.unitPrice)}
                      <span className="cl-bar"><span style={{ width: Math.min(100, (row.r.unitPrice / maxPrice) * 100) + '%' }} /></span>
                    </div>
                    <div className="cl-sub mono">{t('cost')} {money(row.r.unitCost)} · {row.r.weight.toFixed(0)}g · {row.r.hours.toFixed(1)}h</div>
                    <div className="cl-badges">
                      {isCheap && <span className="cmp-badge cheap"><Icon name="coins" />{t('cheapest')}</span>}
                      {isFast && <span className="cmp-badge fast"><Icon name="bolt" />{t('fastest')}</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {alts.length < 2 && (
            <button type="button" className="cmp-add-line" onClick={addAlt}><Icon name="plus" />{t('add_setup')}</button>
          )}
        </div>
      )}
    </div>
  );
}

window.CompareInline = CompareInline;
