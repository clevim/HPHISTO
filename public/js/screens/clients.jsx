/* Mini-CRM — Clientes: MURAL DE CHAVEIROS IMPRESSOS */

function ClientModal({ store, editing, onClose, onSaved }) {
  const t = store.t;
  const [f, setF] = useState(editing || { name: '', contact: '', notes: '' });
  const set = (p) => setF(s => ({ ...s, ...p }));
  const save = () => {
    const clean = { ...f, name: (f.name || '').trim(), contact: (f.contact || '').trim() };
    if (!clean.name) return;
    if (editing) { store.updateClient(editing.id, clean); onSaved && onSaved(editing.id); }
    else { const id = store.addClient(clean); onSaved && onSaved(id); }
    onClose();
  };
  return (
    <Modal title={editing ? t('edit') : t('add_client')} onClose={onClose}
      footer={<><Button variant="subtle" onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="check" onClick={save} disabled={!(f.name || '').trim()}>{t('save')}</Button></>}>
      <Field label={t('client_name')}><TextInput value={f.name} onChange={v => set({ name: v })} placeholder="Ex: João Silva / Loja XYZ" /></Field>
      <Field label={t('client_contact')}><TextInput value={f.contact} onChange={v => set({ contact: v })} placeholder="WhatsApp, e-mail, @..." /></Field>
      <Field label={t('notes')}>
        <div className="control"><input value={f.notes} onChange={e => set({ notes: e.target.value })} placeholder="Preferências, observações..." /></div>
      </Field>
    </Modal>
  );
}

const FOCUS_LABEL = (o) => o.focus === 'detail' ? 'Detalhe · 0.08mm' : o.focus === 'function' ? 'Função · 0.28mm' : '—';
const COLOR_IS_RAINBOW = (o) => o.color === 'color';
const COLOR_LABEL = (o) => o.color === 'color' ? 'Colorido (a combinar)' : 'Cor única';
const fmtDate = (ts, lang) => ts ? new Date(ts).toLocaleDateString(lang === 'en' ? 'en-US' : 'pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
const fmtDeadline = (d, lang) => d ? new Date(d + 'T00:00:00').toLocaleDateString(lang === 'en' ? 'en-US' : 'pt-BR', { day: '2-digit', month: '2-digit' }) : (lang === 'en' ? 'tbd' : 'a combinar');
const daysLeft = (d) => {
  if (!d) return null;
  const now = new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const due0 = new Date(d + 'T00:00:00').getTime();
  if (!Number.isFinite(due0)) return null;
  return Math.round((due0 - today0) / 86400000);
};
const isLink = (s) => /^https?:\/\//i.test(s || '');

const LEGACY_MAP = { producao: 'em_producao', feito: 'entregue', em_andamento: 'em_producao', aguardando: 'aguardando_aprovacao', concluido: 'entregue' };
const statusOf = (o) => LEGACY_MAP[o.status] || o.status || 'novo';
const ORDER_STATUS = {
  novo:                 { label: 'Novo',               cls: 'st-open', icon: 'clock' },
  em_analise:           { label: 'Em análise',         cls: 'st-open', icon: 'search' },
  orcado:               { label: 'Orçado',             cls: 'st-wait', icon: 'calc' },
  aguardando_aprovacao: { label: 'Aguardando aprov.',  cls: 'st-wait', icon: 'clock' },
  aprovado:             { label: 'Aprovado',           cls: 'st-ok',   icon: 'check' },
  em_producao:          { label: 'Em produção',        cls: 'st-prod', icon: 'flame' },
  pos_processamento:    { label: 'Acabamento',         cls: 'st-prod', icon: 'layers' },
  pronto:               { label: 'Pronto',             cls: 'st-ok',   icon: 'box' },
  entregue:             { label: 'Entregue',           cls: 'st-done', icon: 'check' },
  cancelado:            { label: 'Cancelado',          cls: 'st-fail', icon: 'x' },
};
const isActive = (o) => {
  const st = statusOf(o);
  return st !== 'entregue' && st !== 'cancelado';
};

function isSafeDownloadUrl(url) {
  if (typeof url !== 'string') return false;
  return url.startsWith('/api/orders/') || /^data:(application\/octet-stream|model\/stl|application\/sla|text\/plain|application\/zip);base64,/i.test(url);
}

function OrderCard({ store, o, onQuote, onOpenQuote }) {
  const { confirm } = useToast();
  const lang = store.settings.lang;
  const st = statusOf(o);
  const meta = ORDER_STATUS[st] || ORDER_STATUS.novo;
  const dl = daysLeft(o.deadline);
  const urgent = isActive(o) && dl != null && dl <= 2;
  const dlUrl = o.model?.fileUrl || (isSafeDownloadUrl(o.model?.data) ? o.model.data : null);
  const hasFile = o.model?.mode === 'file' && !!dlUrl;
  const quote = o.quoteId ? store.history.find(q => q.id === o.quoteId) : null;
  const waHref = window.whatsappUrlFor ? window.whatsappUrlFor(o.contact, window.buildOrderWhatsMsg(o, quote, store)) : null;

  return (
    <div className={'ord-card stt-' + st + (!o.seen && isActive(o) ? ' fresh' : '') + (st === 'entregue' ? ' done' : '')}>
      <div className="ord-top">
        <span className="ord-os mono">{o.os || 'OS'}</span>
        {!o.seen && isActive(o) && <span className="ord-new mono">novo</span>}
        <span className="ord-spacer" />
        <span className={'ord-status ' + meta.cls}><Icon name={meta.icon} />{meta.label}</span>
      </div>

      <div className="ord-model">
        <Icon name={o.model?.mode === 'link' ? 'tag' : 'file'} />
        {isLink(o.model?.value)
          ? <a href={o.model.value} target="_blank" rel="noopener noreferrer" title={o.model.value}>{o.model.value}</a>
          : <span title={o.model?.value}>{o.model?.value || '—'}</span>}
      </div>

      <div className="ord-meta">
        <span className={'ord-chip' + (urgent ? ' urg' : '')}>
          <Icon name="calendar" />{fmtDeadline(o.deadline, lang)}
          {dl != null && isActive(o) && <em>{dl === 0 ? 'hoje' : dl < 0 ? 'venceu' : dl + 'd'}</em>}
        </span>
        <span className="ord-chip"><Icon name="search" />{FOCUS_LABEL(o)}</span>
        <span className="ord-chip">{COLOR_IS_RAINBOW(o) ? <span className="ord-rainbow" /> : <span className="ord-dot" />}{COLOR_LABEL(o)}</span>
      </div>

      {quote && (
        <button type="button" className="ord-quote-link" onClick={() => onOpenQuote(quote)} title="Ver orçamento">
          <Icon name="doc" /><span className="grow">{quote.name}</span>
          <span className="mono">{store.money(quote.result?.totalPrice || 0)}</span>
        </button>
      )}

      <div className="ord-foot">
        <span className="ord-when mono">{fmtDate(o.createdAt, lang)}</span>
        <span className="ord-spacer" />
        {hasFile && <a className="ord-act ico" href={dlUrl} download={o.model.value || 'modelo.stl'} title="Baixar arquivo"><Icon name="download" /></a>}
        {waHref && <a className="ord-act ico" href={waHref} target="_blank" rel="noopener noreferrer" title="WhatsApp"><Icon name="send" /></a>}
        {(st === 'novo' || st === 'em_analise') && (
          <button type="button" className="ord-act primary" onClick={() => onQuote(o)}><Icon name="calc" />Orçar</button>
        )}
        {['orcado', 'aguardando_aprovacao', 'aprovado', 'em_producao', 'pos_processamento', 'pronto'].includes(st) && (
          <button type="button" className="ord-act primary ok" onClick={() => store.setOrderStatus(o.id, 'entregue')}><Icon name="check" />Entregar</button>
        )}
        {st === 'entregue' && (
          <button type="button" className="ord-act ico" onClick={() => store.setOrderStatus(o.id, o.quoteId ? 'em_producao' : 'novo')} title="Reabrir pedido"><Icon name="history" /></button>
        )}
        <button type="button" className="ord-act ico danger" onClick={async () => {
          if (await confirm({ title: 'Excluir pedido', message: `Excluir ${o.os}?`, danger: true })) store.removeOrder(o.id);
        }} title="Excluir"><Icon name="trash" /></button>
      </div>
    </div>
  );
}

function ClientDetailModal({ store, client, onClose, onNavigate, onEdit }) {
  const lang = store.settings.lang;
  useEffect(() => { store.markClientOrdersSeen(client.id); }, [client.id]);

  const orders = (store.orders || []).filter(o => o.clientId === client.id).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const novo = orders.filter(o => statusOf(o) === 'novo' || statusOf(o) === 'em_analise');
  const prod = orders.filter(o => ['em_producao', 'pos_processamento', 'aprovado'].includes(statusOf(o)));
  const closed = orders.filter(o => !isActive(o));
  const entregueCount = orders.filter(o => statusOf(o) === 'entregue').length;
  const active = orders.filter(isActive);
  const quotes = store.history.filter(q => q.clientId === client.id);
  const billed = quotes.filter(q => q.status === 'approved' || !q.status).reduce((a, q) => a + (q.result?.totalPrice || 0), 0);
  const color = tagColor(client.id + (client.name || ''));
  const initials = ((client.name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('') || '?').toUpperCase();

  const quoteInput = (o) => ({
    name: (o.model?.value || o.os || 'Peça').replace(/\.[a-z0-9]+$/i, ''),
    quantity: Number(o.quantity) || 1,
    printerId: store.printers[0]?.id || '', materialId: store.materials[0]?.id || '',
    inputMode: 'weight', weightG: '', lengthM: '', timeHours: '', timeMinutes: '',
    gcodeName: null, gcodeGeo: null,
    laborHours: '', modelingFee: '', packaging: '', shipping: '',
    useOverhead: true, consumables: [],
    margin: store.settings.defaultMargin, cardFeePct: store.settings.cardFeePct,
    notes: [o.os && ('Pedido ' + o.os), o.deadline && ('prazo ' + o.deadline),
      o.focus === 'detail' ? 'Detalhe 0.08mm' : o.focus === 'function' ? 'Função 0.28mm' : null,
      o.color === 'color' ? 'Colorido (a combinar)' : 'Cor única', o.notes].filter(Boolean).join(' · '),
    client: '', clientId: client.id, status: 'sent',
    orderId: o.id,
  });

  const onQuote = (o) => {
    onClose();
    onNavigate('calc', { loadInput: quoteInput(o), fresh: Date.now() });
  };
  const onOpenQuote = (q) => { onClose(); onNavigate('quote', { quote: q, from: 'clients' }); };

  return (
    <Modal title="Dossiê do cliente" onClose={onClose}
      footer={<><Button variant="subtle" icon="edit" onClick={() => onEdit(client)}>Editar cadastro</Button>
        <span style={{ flex: 1 }} />
        <Button variant="primary" onClick={onClose}>Fechar</Button></>}>
      <div className="cd">
        <div className="cd-head">
          <span className="cd-emblem" style={{ '--mat': color }}>{initials}</span>
          <div className="cd-id">
            <h3>{client.name}</h3>
            {client.contact && <div className="cd-contact mono">{client.contact}</div>}
            {client.fromOrder && <span className="cd-origin mono">▸ cadastrado pelo balcão</span>}
          </div>
        </div>

        <div className="cd-stats">
          <div className="cd-stat"><b>{novo.length}</b><span>pendentes</span></div>
          <div className="cd-stat"><b className={prod.length ? 'hot' : ''}>{prod.length}</b><span>em produção</span></div>
          <div className="cd-stat"><b>{entregueCount}</b><span>entregues</span></div>
          <div className="cd-stat"><b className="mono">{store.money(billed)}</b><span>faturado</span></div>
        </div>

        {client.notes && <div className="cd-notes">{client.notes}</div>}

        <div className="cd-sec">
          <SectionLabel>pedidos no balcão · {active.length}</SectionLabel>
          {active.length === 0
            ? <div className="cd-empty mono">Nenhum pedido ativo no balcão.</div>
            : <div className="ord-grid">{active.map(o => <OrderCard key={o.id} store={store} o={o} onQuote={onQuote} onOpenQuote={onOpenQuote} />)}</div>}
          {closed.length > 0 && <>
            <div className="cd-subhead mono">Histórico (entregues / cancelados)</div>
            <div className="ord-grid">{closed.map(o => <OrderCard key={o.id} store={store} o={o} onQuote={onQuote} onOpenQuote={onOpenQuote} />)}</div>
          </>}
        </div>

        <div className="cd-sec">
          <SectionLabel>orçamentos · {quotes.length}</SectionLabel>
          {quotes.length === 0
            ? <div className="cd-empty mono">Nenhum orçamento salvo para este cliente.</div>
            : <div className="cd-quotes">
                {quotes.map(q => (
                  <button type="button" key={q.id} className="cd-quote" onClick={() => onOpenQuote(q)}>
                    <Icon name="doc" /><span className="grow">{q.name}</span>
                    <span className="mono cd-q-date">{fmtDate(q.savedAt, lang)}</span>
                    <span className="mono cd-q-val">{store.money(q.result?.totalPrice || 0)}</span>
                  </button>
                ))}
              </div>}
        </div>
      </div>
    </Modal>
  );
}

function tagColor(seed) {
  let h = 0; const s = seed || '?';
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return `oklch(0.74 0.145 ${h % 360})`;
}

function ClientCard({ store, c, orders, onOpen, onEdit, maxBilled }) {
  const { confirm } = useToast();
  const t = store.t;
  const qs = store.history.filter(q => q.clientId === c.id);
  const total = qs.filter(q => q.status === 'approved' || !q.status).reduce((a, q) => a + (q.result?.totalPrice || 0), 0);
  const initials = ((c.name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('') || '?').toUpperCase();
  const pct = maxBilled > 0 ? Math.max(total > 0 ? 7 : 0, Math.round(total / maxBilled * 100)) : 0;
  const isTop = total > 0 && total >= maxBilled;
  const color = tagColor(c.id + (c.name || ''));

  const myOrders = orders.filter(o => o.clientId === c.id);
  const unseen = myOrders.filter(o => !o.seen && isActive(o)).length;
  const novoCount = myOrders.filter(o => statusOf(o) === 'novo' || statusOf(o) === 'em_analise').length;
  const prodCount = myOrders.filter(o => ['em_producao', 'pos_processamento', 'aprovado'].includes(statusOf(o))).length;
  const waHref = window.whatsappUrlFor ? window.whatsappUrlFor(c.contact, `Olá ${c.name?.split(/\s+/)[0] || ''}!`) : null;

  return (
    <div
      className={'client-card' + (isTop ? ' is-top' : '') + (unseen > 0 ? ' has-new' : '')}
      style={{ '--mat': color }}
      onClick={() => onOpen(c)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(c); } }}
      title="Abrir dossiê"
    >
      <span className="cc-bar" />

      <div className="cc-head">
        <div className="cc-avatar">{initials}</div>
        <div className="cc-id">
          <div className="cc-name-row">
            <span className="cc-name">{c.name}</span>
            {isTop && <span className="cc-top mono">TOP</span>}
          </div>
          {c.contact && <div className="cc-contact mono">{c.contact}</div>}
        </div>
        <div className="cc-actions">
          <button type="button" onClick={(e) => { e.stopPropagation(); onEdit(c); }} title={t('edit')}><Icon name="edit" /></button>
          <button type="button" className="danger" onClick={async (e) => {
            e.stopPropagation();
            if (await confirm({ title: t('remove'), message: t('confirm_del'), danger: true })) store.removeClient(c.id);
          }} title={t('remove')}><Icon name="trash" /></button>
        </div>
      </div>

      {myOrders.length > 0 && (
        <div className="cc-status-row">
          {unseen > 0 && (
            <span className="cc-pill new mono"><i className="cc-dot" />{unseen} novo{unseen > 1 ? 's' : ''}</span>
          )}
          {novoCount > 0 && (
            <span className="cc-pill warn mono"><Icon name="cart" />{novoCount} pendente{novoCount > 1 ? 's' : ''}</span>
          )}
          {prodCount > 0 && (
            <span className="cc-pill prod mono"><Icon name="flame" />{prodCount} em produção</span>
          )}
          {unseen === 0 && novoCount === 0 && prodCount === 0 && (
            <span className="cc-pill mono">{myOrders.length} pedido{myOrders.length > 1 ? 's' : ''}</span>
          )}
        </div>
      )}

      <div className="cc-metrics">
        <div className="cc-billed-row">
          <div>
            <span className="cc-billed-lbl">{t('total_billed')}</span>
            <div className="cc-billed-val mono">{store.money(total)}</div>
          </div>
          <div className="cc-chips mono">
            <span><Icon name="doc" />{qs.length}</span>
            {myOrders.length > 0 && <span><Icon name="inbox" />{myOrders.length}</span>}
          </div>
        </div>
        <span className="cc-gauge"><span style={{ width: pct + '%' }} /></span>
      </div>

      <div className="cc-body">
        {c.notes && <div className="cc-notes">{c.notes}</div>}
        {qs.length > 0 && (
          <div className="cc-quotes">
            {qs.slice(0, 2).map(q => (
              <div key={q.id} className="cc-quote">
                <Icon name="tag" /><span className="grow">{q.name}</span>
                <span className="mono">{store.money(q.result?.totalPrice || 0)}</span>
              </div>
            ))}
            {qs.length > 2 && <span className="cc-more mono">+{qs.length - 2} orçamento(s)</span>}
          </div>
        )}
      </div>

      <div className="cc-foot">
        <span className="cc-open mono">Abrir dossiê ▸</span>
        {waHref && (
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="cc-wa mono"
            onClick={e => e.stopPropagation()}
          >
            <Icon name="send" />WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}

function ClientsScreen({ onNavigate }) {
  const store = useStore();
  const t = store.t;
  const [modal, setModal] = useState(null);
  const [detail, setDetail] = useState(null);
  const clients = store.clients || [];
  const orders = store.orders || [];

  const billedOf = (id) => store.history
    .filter(q => q.clientId === id && (q.status === 'approved' || !q.status))
    .reduce((a, q) => a + (q.result?.totalPrice || 0), 0);
  const maxBilled = Math.max(1, ...clients.map(c => billedOf(c.id)));
  const totalNew = orders.filter(o => !o.seen && isActive(o)).length;

  const sorted = clients.slice().sort((a, b) => {
    const na = orders.filter(o => o.clientId === a.id && !o.seen && isActive(o)).length;
    const nb = orders.filter(o => o.clientId === b.id && !o.seen && isActive(o)).length;
    if (!!nb !== !!na) return nb - na;
    return billedOf(b.id) - billedOf(a.id);
  });

  return (
    <div className="page" style={{ maxWidth: 1180 }}>
      <div className="flex between flex-wrap" style={{ marginBottom: 18, alignItems: 'center', gap: 12 }}>
        <SectionLabel>{clients.length} {t('nav_clients').toLowerCase()}</SectionLabel>
        <div className="flex flex-wrap" style={{ gap: 10, alignItems: 'center' }}>
          {totalNew > 0 && (
            <button type="button" className="new-orders-pill mono" onClick={() => onNavigate('orders')} title="Abrir fila de pedidos">
              <span className="nop-radar"><span /><span /><span /></span>
              <Icon name="cart" />
              <span className="nop-txt">{totalNew} pedido{totalNew > 1 ? 's' : ''} novo{totalNew > 1 ? 's' : ''} no balcão</span>
              <span className="nop-feed" />
            </button>
          )}
          <Button variant="primary" size="sm" icon="plus" onClick={() => setModal('new')}>{t('add_client')}</Button>
        </div>
      </div>

      {clients.length === 0 && (
        <p className="screen-hint" style={{ marginBottom: 16 }}>{t('clients_empty')}</p>
      )}
      <div className="client-grid">
        {sorted.map((c) => (
          <ClientCard key={c.id} store={store} c={c} orders={orders} onOpen={(cl) => setDetail(cl)}
            onEdit={(cl) => setModal(cl)} maxBilled={maxBilled} />
        ))}
        <button type="button" className="client-card cc-add" onClick={() => setModal('new')}>
          <span className="cc-add-plus"><Icon name="plus" /></span>
          <div className="cc-add-lbl">{t('add_client')}</div>
          <div className="cc-add-sub mono">{t('crm')}</div>
        </button>
      </div>

      {detail && <ClientDetailModal store={store} client={clients.find(c => c.id === detail.id) || detail}
        onClose={() => setDetail(null)} onNavigate={onNavigate}
        onEdit={(cl) => { setDetail(null); setModal(cl); }} />}
      {modal && <ClientModal store={store} editing={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </div>
  );
}

window.ClientModal = ClientModal;
window.ClientsScreen = ClientsScreen;
