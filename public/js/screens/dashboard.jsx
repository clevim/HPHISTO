/* Painel — HUB CARRETEL 3D (Three.js + Shaders) + Bento estruturado */

function SpoolHub({ store, onNavigate }) {
  const t = store.t;
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const now = new Date();
  const monthKey = (ts) => { const d = new Date(ts); return d.getFullYear() + '-' + d.getMonth(); };
  const curMonth = now.getFullYear() + '-' + now.getMonth();
  const sum = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);

  const monthQuotes = store.history.filter(q => monthKey(q.savedAt) === curMonth);
  const confirmedQuotes = monthQuotes.filter(q => q.status === 'approved' || !q.status);
  const revenue = sum(confirmedQuotes, q => q.result?.totalPrice || 0);
  const profit = sum(confirmedQuotes, q => q.result?.totalProfit || 0);
  const activeJobs = store.schedule.filter(j => j.status === 'queued' || j.status === 'printing').length;
  const unreadOrders = (store.orders || []).filter(o => !o.seen && o.status !== 'entregue' && o.status !== 'cancelado').length;

  const stocks = store.materials.map(m => APP_DATA.materialStock(m, store.schedule));
  const stockTotal = sum(stocks, st => st.total);
  const stockRem = sum(stocks, st => st.remaining);
  const stockPct = stockTotal > 0 ? Math.round((stockRem / stockTotal) * 100) : 0;

  const nodes = [
    { id: 'calc', icon: 'calc', label: t('nav_calc'), featured: true },
    { id: 'orders', icon: 'inbox', label: t('nav_orders'), badge: unreadOrders },
    { id: 'catalog', icon: 'box', label: t('nav_catalog') },
    { id: 'clients', icon: 'user', label: t('nav_clients') },
    { id: 'schedule', icon: 'calendar', label: t('nav_schedule'), badge: activeJobs || 0, badgeMuted: true },
    { id: 'history', icon: 'history', label: t('nav_history') },
    { id: 'finance', icon: 'coins', label: t('nav_finance') },
    { id: 'printers', icon: 'printer', label: t('nav_printers') },
    { id: 'materials', icon: 'layers', label: t('nav_materials') },
    { id: 'settings', icon: 'settings', label: t('nav_settings') },
  ].filter(n => store.canAccess(n.id));
  const N = nodes.length;
  const polar = (r, i) => {
    const a = (-90 + i * (360 / N)) * Math.PI / 180;
    return { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) };
  };

  return (
    <div className="spool-stage">
      {window.SpoolHub3D && (
        <SpoolHub3D
          nodes={nodes}
          polar={polar}
          stockPct={stockPct}
          hoveredIdx={hoveredIdx}
          theme={store.settings.theme}
          accent={store.settings.accent}
        />
      )}

      {/* núcleo OLED central */}
      <button type="button" className="spool-core" onClick={() => onNavigate('calc')} title={t('new_quote')}>
        <span className="sc-label">{t('kpi_revenue')}</span>
        <span className="sc-value">{store.money(revenue)}</span>
        <div className="sc-stats">
          <div><b>{store.money(profit)}</b><span>{store.settings.lang === 'pt' ? 'Lucro' : 'Profit'}</span></div>
          <div><b>{activeJobs}</b><span>{store.settings.lang === 'pt' ? 'Fila' : 'Queue'}</span></div>
          <div><b>{stockPct}%</b><span>{store.settings.lang === 'pt' ? 'Estoque' : 'Stock'}</span></div>
        </div>
      </button>

      {/* nós orbitais centrados exatamente no disco do ícone */}
      <div className="spool-nodes">
        {nodes.map((n, i) => {
          const p = polar(41, i);
          return (
            <button
              type="button"
              key={n.id}
              className={'spool-node' + (n.featured ? ' featured' : '') + (hoveredIdx === i ? ' is-hot' : '')}
              style={{ left: p.x + '%', top: p.y + '%' }}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              onFocus={() => setHoveredIdx(i)}
              onBlur={() => setHoveredIdx(null)}
              onClick={() => onNavigate(n.id)}
            >
              <span className="sn-disc">
                <Icon name={n.icon} />
                {n.badge > 0 && (
                  <span className={'sn-badge mono' + (n.badgeMuted ? ' muted' : '')}>{n.badge}</span>
                )}
              </span>
              <span className="sn-label">{n.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DashboardScreen({ onNavigate }) {
  const store = useStore();
  const t = store.t;
  const detailsRef = useRef(null);
  const [moonLive, setMoonLive] = useState(null);

  const now = new Date();
  const sum = (arr, f) => arr.reduce((a, x) => a + (f(x) || 0), 0);
  const mk = (ts) => { const d = new Date(ts); return d.getFullYear() + '-' + d.getMonth(); };
  const curMonth = now.getFullYear() + '-' + now.getMonth();
  const monthQuotes = store.history.filter(q => mk(q.savedAt) === curMonth);
  const confirmedQuotes = monthQuotes.filter(q => q.status === 'approved' || !q.status);
  const pipelineQuotes = monthQuotes.filter(q => q.status === 'draft' || q.status === 'sent');

  const revenue = sum(confirmedQuotes, q => q.result?.totalPrice || 0);
  const pipelineVal = sum(pipelineQuotes, q => q.result?.totalPrice || 0);
  const profit = sum(confirmedQuotes, q => q.result?.totalProfit || 0);
  const avgMargin = confirmedQuotes.length
    ? Math.round(sum(confirmedQuotes, q => (q.result?.realMarginPct != null ? q.result.realMarginPct : q.result?.margin) || 0) / confirmedQuotes.length)
    : 0;

  const activeOrders = (store.orders || []).filter(o => o.status !== 'entregue' && o.status !== 'cancelado');
  const unreadOrders = activeOrders.filter(o => !o.seen).length;

  useEffect(() => {
    const mkCfg = store.settings.moonkobra;
    if (store.isDemo || !mkCfg || !mkCfg.enabled || !mkCfg.baseUrl) {
      setMoonLive(null);
      return;
    }
    let alive = true;
    fetch('/api/moonkobra/status')
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive && d && d.configured) setMoonLive(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, [store.isDemo, store.settings.moonkobra?.enabled, store.settings.moonkobra?.baseUrl]);

  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = d.getFullYear() + '-' + d.getMonth();
    const qs = store.history.filter(q => mk(q.savedAt) === key && (q.status === 'approved' || !q.status));
    months.push({
      label: d.toLocaleDateString(store.settings.lang === 'pt' ? 'pt-BR' : 'en-US', { month: 'short' }).replace('.', ''),
      rev: sum(qs, q => q.result?.totalPrice || 0),
      prof: sum(qs, q => q.result?.totalProfit || 0),
    });
  }
  const hasAnyRev = months.some(m => m.rev > 0);
  const maxRev = Math.max(...months.map(m => m.rev), 1);

  const topParts = [...store.history]
    .sort((a, b) => (b.result?.totalProfit || 0) - (a.result?.totalProfit || 0))
    .slice(0, 4);

  const matCount = {};
  store.history.forEach(q => { if (q.materialName) matCount[q.materialName] = (matCount[q.materialName] || 0) + 1; });
  const topMat = Object.entries(matCount).sort((a, b) => b[1] - a[1])[0];

  const stocks = store.materials.map(m => ({ m, st: APP_DATA.materialStock(m, store.schedule) }));
  const stockTotal = sum(stocks, x => x.st.total);
  const stockRem = sum(stocks, x => x.st.remaining);
  const stockPct = stockTotal > 0 ? Math.round((stockRem / stockTotal) * 100) : 0;
  const lowStock = stocks.filter(x => x.st.low);

  const upcoming = [...store.schedule]
    .filter(j => j.status !== 'done' && j.status !== 'failed')
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    .slice(0, 4);
  const recent = store.history.slice(0, 4);

  const monthTitle = now.toLocaleDateString(store.settings.lang === 'pt' ? 'pt-BR' : 'en-US', { month: 'long', year: 'numeric' });

  if (store.loading) {
    return (
      <div className="page stack" style={{ gap: 16 }}>
        <div className="skel-card" style={{ height: 320 }} />
        <div className="kpi-row">
          {[1, 2, 3, 4].map(i => <div key={i} className="skel-card" style={{ height: 84 }} />)}
        </div>
      </div>
    );
  }

  return (
    <div className="dash-hub">
      <div className="dash-hero">
        <div className="dash-brand">
          <div className="brand-mark">
            <img src="assets/logo-mark.png" alt="HΦSTO" />
          </div>
          <div className="brand-name">HΦSTO<small>{t('app_sub')}</small></div>
        </div>

        <div className="dash-top-actions no-print">
          {activeOrders.length > 0 && (
            <button type="button" className="dash-pill" onClick={() => onNavigate('orders')}>
              <Icon name="inbox" />
              <span>{activeOrders.length} {store.settings.lang === 'pt' ? 'pedidos' : 'orders'}</span>
              {unreadOrders > 0 && <span className="dp-dot">{unreadOrders}</span>}
            </button>
          )}
          {moonLive && (
            <button type="button" className="dash-pill" onClick={() => onNavigate('schedule')}>
              <span className={'dp-live ' + (moonLive.online ? 'on' : 'off')} />
              <span>MoonKobra · {moonLive.online
                ? (moonLive.state?.printerConnected === false ? 'Impressora off' : (moonLive.state?.print_status || moonLive.state?.print_state || 'Online'))
                : 'Offline'}</span>
            </button>
          )}
        </div>

        <SpoolHub store={store} onNavigate={onNavigate} />

        <button
          type="button"
          className="dash-scroll-hint"
          aria-label="Ver resumo"
          onClick={() => detailsRef.current?.scrollIntoView({ behavior: 'smooth' })}
        >
          <span>Resumo da oficina</span>
          <Icon name="chevron" />
        </button>
      </div>

      <div className="dash-details" ref={detailsRef}>
        <div className="dash-sec-head">
          <div>
            <SectionLabel>{monthTitle}</SectionLabel>
          </div>
          <div className="flex flex-wrap" style={{ gap: 8 }}>
            {store.canAccess('finance') && <Button variant="subtle" size="sm" icon="coins" onClick={() => onNavigate('finance')}>{t('nav_finance')}</Button>}
            <Button variant="primary" size="sm" icon="plus" onClick={() => onNavigate('calc')}>{t('new_quote')}</Button>
          </div>
        </div>

        {/* KPIs financeiros do mês */}
        <div className="kpi-row">
          <div className="kpi">
            <div>
              <span className="kpi-label">{t('kpi_revenue')}</span>
              <span className="kpi-val">{store.money(revenue)}</span>
            </div>
            <span className="kpi-sub mono">
              {pipelineVal > 0 ? `${t('kpi_pipeline')}: ${store.money(pipelineVal)}` : `${confirmedQuotes.length} confirmado(s)`}
            </span>
          </div>

          <button type="button" className={'kpi' + (store.canAccess('finance') ? ' kpi-click' : '')} disabled={!store.canAccess('finance')} onClick={() => onNavigate('finance')}>
            <div>
              <span className="kpi-label">{t('kpi_profit')}</span>
              <span className="kpi-val" style={{ color: 'var(--good)' }}>{store.money(profit)}</span>
            </div>
            {store.canAccess('finance') && <span className="kpi-sub mono">{t('nav_finance')} & DRE ▸</span>}
          </button>

          <div className="kpi">
            <div>
              <span className="kpi-label">{t('avg_margin')}</span>
              <span className="kpi-val">{avgMargin}%</span>
            </div>
            <span className="kpi-sub mono">Padrão: {store.settings.defaultMargin ?? 80}%</span>
          </div>

          <button type="button" className="kpi kpi-click" onClick={() => onNavigate('orders')}>
            <div>
              <span className="kpi-label">{t('nav_orders')}</span>
              <span className="kpi-val">{activeOrders.length}{unreadOrders > 0 && <small className="kpi-new"> +{unreadOrders}</small>}</span>
            </div>
            <span className="kpi-sub mono">Abrir Kanban ▸</span>
          </button>
        </div>

        <div className="dash-bento-top">
          {/* gráfico 6 meses */}
          <div className="card dash-chart-card">
            <div className="card-head">
              <Icon name="trend" className="ico" /><h3>{t('revenue_6m')}</h3>
              <div className="spacer" />{topMat && <span className="card-title-mono">★ {topMat[0]}</span>}
            </div>
            <div className="card-pad" style={{ position: 'relative' }}>
              <div className="chart6">
                {months.map((m, i) => {
                  const revH = m.rev > 0 ? Math.max(4, Math.min(100, (m.rev / maxRev) * 100)) : 0;
                  const profH = m.rev > 0 ? Math.max(0, Math.min(100, (m.prof / m.rev) * 100)) : 0;
                  return (
                    <div className="ch-col" key={i} title={`${m.label}: ${store.money(m.rev)} (${t('profit')}: ${store.money(m.prof)})`}>
                      <div className="ch-val mono">{m.rev > 0 ? store.money(m.rev) : ''}</div>
                      <div className="ch-bars">
                        <div className={'ch-bar rev' + (m.rev <= 0 ? ' is-zero' : '')} style={{ height: revH + '%' }}>
                          <span className="ch-prof" style={{ height: profH + '%' }} />
                        </div>
                      </div>
                      <span className="ch-lbl">{m.label}</span>
                    </div>
                  );
                })}
              </div>
              {!hasAnyRev && (
                <div className="chart-empty-note mono">
                  Sem faturamento aprovado nos últimos 6 meses
                </div>
              )}
              <div className="chart-legend">
                <span><i className="lg rev" />{t('kpi_revenue')}</span>
                <span><i className="lg prof" />{t('kpi_profit')}</span>
              </div>
            </div>
          </div>

          {/* peças mais lucrativas */}
          <div className="card dash-flex-card">
            <div className="card-head"><Icon name="coins" className="ico" /><h3>{t('top_parts')}</h3></div>
            <div className="card-pad stack" style={{ gap: 7, flex: 1 }}>
              {topParts.length === 0 ? (
                <div className="dash-empty-box">
                  <span className="muted" style={{ fontSize: 12.5 }}>{t('history_empty')}</span>
                  <Button variant="subtle" size="sm" icon="plus" onClick={() => onNavigate('calc')}>{t('new_quote')}</Button>
                </div>
              ) : topParts.map((q, i) => (
                <button type="button" key={q.id} className="flex between rank-row" onClick={() => onNavigate('quote', { quote: q, from: 'dash' })}>
                  <span className="flex" style={{ gap: 9, minWidth: 0 }}>
                    <span className="rank-n mono">{i + 1}</span>
                    <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{q.name}</span>
                  </span>
                  <span className="mono" style={{ fontWeight: 600, fontSize: 12, color: 'var(--good)', flex: 'none' }}>{store.money(q.result?.totalProfit || 0)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* fila operacional inferior simétrica (3 colunas) */}
        <div className="dash-bento-bottom">
          <div className="card dash-flex-card" style={lowStock.length > 0 ? { borderColor: 'oklch(from var(--accent) l c h / 0.4)' } : undefined}>
            <div className="card-head">
              <Icon name={lowStock.length > 0 ? 'cart' : 'alert'} className="ico" />
              <h3>{lowStock.length > 0 ? t('restock_title') : t('stock_alerts')}</h3>
              <div className="spacer" />
              {lowStock.length > 0
                ? <span className="tag accent">{lowStock.length}</span>
                : <Button variant="subtle" size="sm" onClick={() => onNavigate('materials')}>→</Button>}
            </div>
            <div className="card-pad stack" style={{ gap: 8, flex: 1 }}>
              {lowStock.length === 0 ? (
                <div className="dash-stock-ok">
                  <div className="flex" style={{ gap: 8, color: 'var(--good)', fontSize: 13, fontWeight: 600 }}>
                    <Icon name="check" style={{ width: 16, height: 16 }} />{t('all_ok')}
                  </div>
                  <div className="gauge-track" style={{ borderRadius: 4 }}>
                    <div className="gauge-fill" style={{ width: `${Math.min(100, stockPct)}%`, background: 'var(--good)' }} />
                  </div>
                  <div className="muted mono" style={{ fontSize: 10.5 }}>
                    {stockPct}% livre · {(stockRem / 1000).toFixed(2)} kg em {store.materials.length} material(is)
                  </div>
                </div>
              ) : lowStock.map(({ m, st }) => (
                <div className="restock-item" key={m.id}>
                  <span className="cal-dot" style={{ background: m.color, width: 10, height: 10 }} />
                  <span className="ri-name" style={{ cursor: 'pointer' }} onClick={() => onNavigate('materials')}>{m.name}</span>
                  <span className="ri-rem mono">{st.remaining.toFixed(0)}g</span>
                  <button
                    type="button"
                    className="ri-buy"
                    onClick={() => {
                      store.updateMaterial(m.id, { spools: st.spools + 1, remainingG: st.remaining + st.spoolWeight });
                      if (window.FX) FX.cling(store.settings.soundOn);
                    }}
                  >
                    <Icon name="plus" />{t('buy_n')}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="card dash-flex-card">
            <div className="card-head">
              <Icon name="calendar" className="ico" /><h3>{t('upcoming')}</h3>
              <div className="spacer" /><Button variant="subtle" size="sm" onClick={() => onNavigate('schedule')}>→</Button>
            </div>
            <div className="card-pad stack" style={{ gap: 6, flex: 1 }}>
              {upcoming.length === 0 ? (
                <div className="dash-empty-box">
                  <span className="muted" style={{ fontSize: 12.5 }}>{t('no_jobs')}</span>
                  <Button variant="subtle" size="sm" icon="calendar" onClick={() => onNavigate('schedule')}>{t('nav_schedule')}</Button>
                </div>
              ) : upcoming.map(j => {
                const ds = j.date || '';
                const dtFmt = ds.length >= 10
                  ? (store.settings.lang === 'pt' ? ds.slice(8, 10) + '/' + ds.slice(5, 7) : ds.slice(5, 7) + '/' + ds.slice(8, 10))
                  : '—';
                return (
                  <button type="button" key={j.id} className="dash-list-row" onClick={() => onNavigate('schedule')}>
                    <span className="flex" style={{ gap: 8, minWidth: 0 }}>
                      <span className="mono muted" style={{ fontSize: 10, flex: 'none' }}>{dtFmt}</span>
                      <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.title || '—'}</span>
                    </span>
                    <StatusBadge status={j.status} lang={store.settings.lang} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="card dash-flex-card">
            <div className="card-head">
              <Icon name="history" className="ico" /><h3>{t('recent_quotes')}</h3>
              <div className="spacer" /><Button variant="subtle" size="sm" onClick={() => onNavigate('history')}>→</Button>
            </div>
            <div className="card-pad stack" style={{ gap: 6, flex: 1 }}>
              {recent.length === 0 ? (
                <div className="dash-empty-box">
                  <span className="muted" style={{ fontSize: 12.5 }}>{t('history_empty')}</span>
                  <Button variant="subtle" size="sm" icon="calc" onClick={() => onNavigate('calc')}>{t('nav_calc')}</Button>
                </div>
              ) : recent.map(q => (
                <button type="button" key={q.id} className="dash-list-row" onClick={() => onNavigate('quote', { quote: q, from: 'dash' })}>
                  <span style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{q.name}</span>
                  <span className="mono" style={{ fontWeight: 600, fontSize: 12.5, flex: 'none' }}>{store.money(q.result?.totalPrice || 0)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

window.DashboardScreen = DashboardScreen;
