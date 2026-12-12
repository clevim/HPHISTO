/* App shell — ErrorBoundary, hash routing, OrbitLauncher (desktop) + Bottom Dock (mobile) */

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, message: (error && error.message) || 'Erro inesperado' };
  }
  componentDidCatch(err) {
    console.error('[HΦSTO]', err);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="page page-narrow">
          <div className="empty">
            <Icon name="alert" />
            <p style={{ fontWeight: 600, color: 'var(--ink)' }}>Ops, algo falhou nesta tela</p>
            <p className="muted mono" style={{ fontSize: 12 }}>{this.state.message}</p>
            <Button variant="primary" style={{ marginTop: 12 }} onClick={() => { this.setState({ hasError: false, message: '' }); this.props.onRecover && this.props.onRecover(); }}>
              Voltar ao Painel
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function OrbitLauncher({ navigate, active, t, onNewQuote, unreadOrders }) {
  const store = useStore();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open]);

  const nav = [
    { id: 'dash', icon: 'grid', label: t('nav_dash') },
    { id: 'orders', icon: 'inbox', label: t('nav_orders'), badge: unreadOrders },
    { id: 'calc', icon: 'calc', label: t('nav_calc') },
    { id: 'catalog', icon: 'box', label: t('nav_catalog') },
    { id: 'clients', icon: 'user', label: t('nav_clients') },
    { id: 'schedule', icon: 'calendar', label: t('nav_schedule') },
    { id: 'history', icon: 'history', label: t('nav_history') },
    { id: 'finance', icon: 'coins', label: t('nav_finance') },
    { id: 'printers', icon: 'printer', label: t('nav_printers') },
    { id: 'materials', icon: 'layers', label: t('nav_materials') },
    { id: 'settings', icon: 'settings', label: t('nav_settings') },
  ].filter(n => store.canAccess(n.id));
  const A0 = 180, A1 = 258, Rnav = 228;
  const rad = (d) => d * Math.PI / 180;
  const pos = (deg, r) => ({ dx: Math.cos(rad(deg)) * r, dy: Math.sin(rad(deg)) * r });
  const prim = pos(267, 268);

  const go = (id) => { setOpen(false); if (id === 'newquote') onNewQuote(); else navigate(id); };

  return (
    <>
      {open && <div className="orbit-scrim" onClick={() => setOpen(false)} />}
      <div className={'orbit-launcher no-print' + (open ? ' open' : '')}>
        <div className="orbit-nodes">
          {nav.map((n, i) => {
            const { dx, dy } = pos(A0 + (i / (nav.length - 1)) * (A1 - A0), Rnav);
            return (
              <button type="button" key={n.id} className={'orbit-node' + (active === n.id ? ' on' : '')}
                style={{ transform: open ? `translate(${dx}px, ${dy}px)` : 'translate(0,0)', transitionDelay: (open ? i * 22 : 0) + 'ms' }}
                onClick={() => go(n.id)} title={n.label}>
                <Icon name={n.icon} />
                {n.badge > 0 && <span className="on-badge mono">{n.badge}</span>}
                <span className="on-label">{n.label}</span>
              </button>
            );
          })}
          <button type="button" className="orbit-node primary"
            style={{ transform: open ? `translate(${prim.dx}px, ${prim.dy}px)` : 'translate(0,0)', transitionDelay: (open ? nav.length * 22 + 30 : 0) + 'ms' }}
            onClick={() => go('newquote')} title={t('new_quote')}>
            <Icon name="plus" />
            <span className="on-label top">{t('new_quote')}</span>
          </button>
        </div>
        <button type="button" className="orbit-btn" aria-expanded={open} aria-label="Menu de navegação" onClick={() => setOpen(o => !o)} title="Menu">
          <span className="orbit-spool">
            <span className="os-ring" /><span className="os-ring os-ring2" /><span className="os-hub">
              <Icon name={open ? 'x' : 'cube'} />
            </span>
          </span>
          {unreadOrders > 0 && !open && <span className="ob-badge mono">{unreadOrders}</span>}
        </button>
      </div>
    </>
  );
}

function MobileDock({ navigate, active, t, unreadOrders }) {
  const store = useStore();
  const [moreOpen, setMoreOpen] = useState(false);
  const primary = [
    { id: 'dash', icon: 'grid', label: t('nav_dash') },
    { id: 'orders', icon: 'inbox', label: t('nav_orders'), badge: unreadOrders },
    { id: 'calc', icon: 'calc', label: t('nav_calc') },
    { id: 'schedule', icon: 'calendar', label: t('nav_schedule') },
  ];
  const secondary = [
    { id: 'catalog', icon: 'box', label: t('nav_catalog') },
    { id: 'clients', icon: 'user', label: t('nav_clients') },
    { id: 'finance', icon: 'coins', label: t('nav_finance') },
    { id: 'history', icon: 'history', label: t('nav_history') },
    { id: 'printers', icon: 'printer', label: t('nav_printers') },
    { id: 'materials', icon: 'layers', label: t('nav_materials') },
    { id: 'settings', icon: 'settings', label: t('nav_settings') },
  ].filter(n => store.canAccess(n.id));
  const isMoreActive = secondary.some(x => x.id === active);

  return (
    <>
      {moreOpen && (
        <div className="mobile-drawer-scrim no-print" onClick={() => setMoreOpen(false)}>
          <div className="mobile-drawer" onClick={e => e.stopPropagation()}>
            {secondary.map(item => (
              <button
                type="button"
                key={item.id}
                className={'md-item' + (active === item.id ? ' on' : '')}
                onClick={() => { setMoreOpen(false); navigate(item.id); }}
              >
                <Icon name={item.icon} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <nav className="mobile-dock no-print" aria-label="Navegação mobile">
        {primary.map(item => (
          <button
            type="button"
            key={item.id}
            className={'mdk-btn' + (active === item.id ? ' on' : '')}
            onClick={() => { setMoreOpen(false); navigate(item.id); }}
          >
            <span className="mdk-ico">
              <Icon name={item.icon} />
              {item.badge > 0 && <span className="mdk-badge mono">{item.badge}</span>}
            </span>
            <span>{item.label}</span>
          </button>
        ))}
        <button
          type="button"
          className={'mdk-btn' + (moreOpen || isMoreActive ? ' on' : '')}
          onClick={() => setMoreOpen(o => !o)}
        >
          <span className="mdk-ico"><Icon name={moreOpen ? 'x' : 'menu'} /></span>
          <span>{t('more')}</span>
        </button>
      </nav>
    </>
  );
}

const VALID_SCREENS = new Set(['dash', 'orders', 'calc', 'catalog', 'clients', 'schedule', 'history', 'finance', 'printers', 'materials', 'settings', 'quote']);

function App() {
  const store = useStore();
  const t = store.t;

  const readHash = () => {
    const h = (window.location.hash || '').replace(/^#\/?/, '').split('?')[0];
    return VALID_SCREENS.has(h) && h !== 'quote' ? h : 'dash';
  };

  const [screen, setScreen] = useState(readHash);
  const [params, setParams] = useState({});

  useEffect(() => {
    if (window.applyAppTheme) window.applyAppTheme(store.settings);
  }, [store.settings.accent, store.settings.theme]);

  useEffect(() => {
    const onHash = () => {
      const next = readHash();
      setScreen(next);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = useCallback((s, p = {}) => {
    const target = VALID_SCREENS.has(s) ? s : 'dash';
    setParams(p);
    setScreen(target);
    if (target !== 'quote') {
      const nextHash = '#' + target;
      if (window.location.hash !== nextHash) {
        try { window.history.pushState(null, '', nextHash); } catch { window.location.hash = nextHash; }
      }
    }
    document.querySelector('.main')?.scrollTo(0, 0);
  }, []);

  const unreadOrders = (store.orders || []).filter(o => !o.seen && o.status !== 'entregue' && o.status !== 'cancelado').length;

  const titles = {
    dash: [t('dash_title'), t('dash_sub')],
    orders: [t('orders_title'), t('orders_sub')],
    calc: [t('calc_title'), t('calc_sub')],
    catalog: [t('catalog_title'), t('catalog_sub')],
    clients: [t('nav_clients'), 'crm'],
    schedule: [t('schedule_title'), t('schedule_sub')],
    history: [t('history_title'), 'log'],
    finance: [t('finance_title'), t('finance_sub')],
    printers: [t('nav_printers'), 'hardware'],
    materials: [t('nav_materials'), 'filament'],
    settings: [t('settings_title'), 'config'],
    quote: [t('export_pdf'), 'pdf'],
  };
  const active = screen === 'quote' ? 'history' : screen;

  let content;
  if (screen === 'dash') content = <DashboardScreen onNavigate={navigate} />;
  else if (screen === 'orders') content = <OrdersScreen onNavigate={navigate} />;
  else if (screen === 'calc') content = <CalculatorScreen key={params.loadKey || params.fresh || 'main'} initial={params.loadInput} onNavigate={navigate} />;
  else if (screen === 'history') content = <HistoryScreen onNavigate={navigate} flash={params.flash} />;
  else if (screen === 'finance') content = store.canAccess('finance')
    ? <FinanceScreen onNavigate={navigate} />
    : <div className="page"><div className="empty"><Icon name="coins" /><p>Sem acesso ao Financeiro. Peça a um administrador do estúdio para ver despesas e DRE.</p></div></div>;
  else if (screen === 'catalog') content = <CatalogScreen onNavigate={navigate} flash={params.flash} />;
  else if (screen === 'clients') content = <ClientsScreen onNavigate={navigate} />;
  else if (screen === 'schedule') content = (
    <ScheduleScreen
      newJobQuoteId={params.newJobQuoteId}
      newJobOrder={params.newJobOrder}
      onClearPreset={() => setParams(p => ({ ...p, newJobQuoteId: undefined, newJobOrder: undefined }))}
      onNavigate={navigate}
    />
  );
  else if (screen === 'quote') content = <QuoteScreen quote={params.quote} fromScreen={params.from} onNavigate={navigate} />;
  else if (screen === 'printers') content = <PrintersScreen />;
  else if (screen === 'materials') content = <MaterialsScreen />;
  else if (screen === 'settings') content = <SettingsScreen />;

  return (
    <div className={'app' + (store.isDemo ? ' has-demo-bar' : '')}>
      <main className={'main' + (screen === 'dash' ? ' dash-mode' : '')}>
        {screen !== 'dash' && (
          <div className="screen-head no-print">
            <button type="button" className="screen-home" onClick={() => navigate('dash')} title={t('nav_dash')}>
              <span className="sh-mark"><img src="assets/logo-mark.png" alt="HΦSTO" /></span>
              <Icon name="chevL" style={{ width: 14, height: 14, opacity: .6 }} />
            </button>
            <div>
              <h1>{titles[screen]?.[0]}</h1>
              {titles[screen]?.[1] && <div className="sub">[ {titles[screen][1]} ]</div>}
            </div>
            <div className="topbar-spacer" />
            <div className="topbar-pills">
              <button type="button" className="tb-pill" onClick={() => navigate('orders')} title={t('nav_orders')}>
                <Icon name="inbox" />
                <span className="tb-pill-lbl">{t('nav_orders')}</span>
                {unreadOrders > 0 && <span className="tb-badge mono">{unreadOrders}</span>}
              </button>
              <button type="button" className="tb-pill accent" onClick={() => navigate('calc', { loadInput: null, fresh: Date.now(), loadKey: Date.now() })}>
                <Icon name="plus" />
                <span className="tb-pill-lbl">{t('new_quote')}</span>
              </button>
            </div>
          </div>
        )}
        <ErrorBoundary onRecover={() => navigate('dash')}>
          {content}
        </ErrorBoundary>
      </main>

      {screen !== 'dash' && (
        <OrbitLauncher
          navigate={navigate}
          active={active}
          t={t}
          unreadOrders={unreadOrders}
          onNewQuote={() => navigate('calc', { loadInput: null, fresh: Date.now(), loadKey: Date.now() })}
        />
      )}
      <MobileDock navigate={navigate} active={active} t={t} unreadOrders={unreadOrders} />
      <CommandPalette store={store} navigate={navigate} />

      {store.isDemo && (
        <div className="demo-bar no-print">
          <span className="demo-bar-dot" />
          <span className="demo-bar-label">MODO DEMONSTRAÇÃO</span>
          <span className="demo-bar-hint">Nenhuma alteração é salva</span>
          <span className="demo-bar-sep" />
          <a href="Cadastro.html" className="demo-bar-btn accent">Criar conta</a>
          <a href="Login.html" className="demo-bar-btn">Entrar</a>
        </div>
      )}
    </div>
  );
}

window.App = App;
