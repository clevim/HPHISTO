/* Seção de custos detalhados — mão de obra, setup, modelagem, mesa, desperdício, overhead, consumíveis, embalagem, frete, descontos */

function DetailedSection({ store, input, set }) {
  const t = store.t;
  const cur = store.curSymbol();
  const consumables = Array.isArray(input.consumables) ? input.consumables : [];
  const excluded = Array.isArray(input.exclude) ? input.exclude : [];

  const addConsumable = (preset) => {
    const c = preset || { label: '', cost: '' };
    set({ consumables: [...consumables, { id: APP_DATA.uid('c_'), label: c.label, cost: c.cost, qty: 1 }] });
  };
  const updateConsumable = (id, patch) =>
    set({ consumables: consumables.map(c => c.id === id ? { ...c, ...patch } : c) });
  const removeConsumable = (id) =>
    set({ consumables: consumables.filter(c => c.id !== id) });

  const toggleExclude = (key) => {
    const next = excluded.includes(key) ? excluded.filter(k => k !== key) : [...excluded, key];
    set({ exclude: next });
  };

  const excludables = [
    { key: 'flush', label: t('flush') },
    { key: 'energy', label: t('energy') },
    { key: 'machine', label: t('depreciation') },
    { key: 'labor', label: t('labor') },
    { key: 'failure', label: t('failure') },
    { key: 'packaging', label: t('packaging') },
  ];

  return (
    <div className="card">
      <div className="card-head">
        <Icon name="coins" className="ico" />
        <h3>{t('addons')}</h3>
      </div>
      <div className="card-pad stack">
        <div className="grid grid-2" style={{ gap: 14 }}>
          <Field label={t('per_plate')} hint="divide G-code por N peças">
            <NumberInput value={input.perPlate ?? 1} min={1} max={500} step={1} onChange={v => set({ perPlate: v })} affix="un" />
          </Field>
          <Field label="Perda / suportes %" hint="sobre filamento">
            <NumberInput value={input.wastePct} min={0} max={200} step={1} onChange={v => set({ wastePct: v })} affix="%" />
          </Field>
          <Field label={t('labor')} hint={`${cur}${store.settings.laborRate || 0}/h`}>
            <NumberInput value={input.laborHours} min={0} step={0.25} onChange={v => set({ laborHours: v })} affix={t('hours')} />
          </Field>
          <Field label={t('modeling')} hint={t('per_order')}>
            <NumberInput value={input.modelingFee} min={0} step={5} onChange={v => set({ modelingFee: v })} affixLeft={cur} />
          </Field>
          <Field label={t('packaging')} hint={t('per_piece')}>
            <NumberInput value={input.packaging} min={0} step={0.5} onChange={v => set({ packaging: v })} affixLeft={cur} />
          </Field>
          <Field label={t('shipping')} hint={t('per_order')}>
            <NumberInput value={input.shipping} min={0} step={1} onChange={v => set({ shipping: v })} affixLeft={cur} />
          </Field>
        </div>

        <div className="flex flex-wrap" style={{ gap: 12, alignItems: 'center' }}>
          {store.settings.monthlyOverhead > 0 && (
            <Switch
              on={input.useOverhead !== false}
              onChange={v => set({ useOverhead: v })}
              label={`${t('overhead')} (${store.money(store.settings.monthlyOverhead)}/mês)`}
            />
          )}
          <Switch
            on={!!input.urgent}
            onChange={v => set({ urgent: v })}
            label={`${t('urgency_opt')} (+${store.settings.urgencyPct ?? 30}%)`}
          />
        </div>

        {/* Descontos, cupom e preço fechado */}
        <div className="divider" style={{ margin: '2px 0' }} />
        <div className="grid grid-3" style={{ gap: 12 }}>
          <Field label={t('coupon')}>
            <TextInput value={input.couponCode} onChange={v => set({ couponCode: String(v).toUpperCase() })} placeholder="BEMVINDO10" mono />
          </Field>
          <Field label="Desconto %">
            <NumberInput value={input.discountPct} min={0} max={100} step={1} onChange={v => set({ discountPct: v })} affix="%" />
          </Field>
          <Field label={t('total_override')} hint="opcional">
            <NumberInput value={input.totalOverride} min={0} step={1} onChange={v => set({ totalOverride: v })} affixLeft={cur} />
          </Field>
        </div>

        {/* Itens excluíveis neste orçamento */}
        <div className="stack" style={{ gap: 6 }}>
          <span className="card-title-mono">Isentar neste orçamento (opcional)</span>
          <div className="flex flex-wrap" style={{ gap: 6 }}>
            {excludables.map(ex => {
              const off = excluded.includes(ex.key);
              return (
                <button
                  type="button"
                  key={ex.key}
                  className={'tag' + (off ? ' accent' : '')}
                  style={{ cursor: 'pointer', textDecoration: off ? 'line-through' : 'none' }}
                  onClick={() => toggleExclude(ex.key)}
                >
                  {ex.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Consumíveis / ferragens (BOM) */}
        <div className="divider" style={{ margin: '2px 0' }} />
        <div className="flex between">
          <span className="card-title-mono">{t('consumables')}</span>
          <span className="muted mono" style={{ fontSize: 11 }}>
            {store.money(consumables.reduce((a, c) => a + (Number(c.cost) || 0) * Math.max(1, Number(c.qty) || 1), 0))}
          </span>
        </div>

        {consumables.length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            {consumables.map(c => (
              <div className="flex" key={c.id} style={{ gap: 8 }}>
                <div className="control grow">
                  <input value={c.label} placeholder="Consumível / ferragem" onChange={e => updateConsumable(c.id, { label: e.target.value })} />
                </div>
                <div style={{ width: 82 }}>
                  <NumberInput value={c.qty ?? 1} min={1} step={1} onChange={v => updateConsumable(c.id, { qty: v })} affix="×" />
                </div>
                <div style={{ width: 120 }}>
                  <NumberInput value={c.cost} min={0} step={0.1} onChange={v => updateConsumable(c.id, { cost: v })} affixLeft={cur} />
                </div>
                <Button variant="danger" className="btn btn-danger btn-icon" aria-label={t('remove')} onClick={() => removeConsumable(c.id)}><Icon name="x" /></Button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap" style={{ gap: 6 }}>
          {APP_DATA.CONSUMABLE_PRESETS.map(p => (
            <button type="button" key={p.label} className="tag" onClick={() => addConsumable(p)} style={{ cursor: 'pointer' }}>
              <Icon name="plus" style={{ width: 12, height: 12 }} /> {p.label}
            </button>
          ))}
          <button type="button" className="tag accent" onClick={() => addConsumable()} style={{ cursor: 'pointer' }}>
            <Icon name="plus" style={{ width: 12, height: 12 }} /> {t('add_consumable')}
          </button>
        </div>
      </div>
    </div>
  );
}

window.DetailedSection = DetailedSection;
