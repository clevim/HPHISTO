/* Tela Pedidos e Atendimento — Kanban + Lista do balcão à entrega */

const ORDER_PIPELINE = [
  { id: 'novo',                label: 'Novo',               cls: 'st-open', icon: 'inbox' },
  { id: 'em_analise',          label: 'Em análise',         cls: 'st-open', icon: 'search' },
  { id: 'orcado',              label: 'Orçado',             cls: 'st-wait', icon: 'calc' },
  { id: 'aguardando_aprovacao',label: 'Aguardando aprov.',  cls: 'st-wait', icon: 'clock' },
  { id: 'aprovado',            label: 'Aprovado',           cls: 'st-ok',   icon: 'check' },
  { id: 'em_producao',         label: 'Em produção',        cls: 'st-prod', icon: 'flame' },
  { id: 'pos_processamento',   label: 'Acabamento',         cls: 'st-prod', icon: 'layers' },
  { id: 'pronto',              label: 'Pronto',             cls: 'st-ok',   icon: 'box' },
  { id: 'entregue',            label: 'Entregue',           cls: 'st-done', icon: 'truck' },
  { id: 'cancelado',           label: 'Cancelado',          cls: 'st-fail', icon: 'x' },
];

const ORDER_META_MAP = Object.fromEntries(ORDER_PIPELINE.map(s => [s.id, s]));

const PAYMENT_LABELS = {
  pendente: 'Pag. pendente',
  sinal_pago: 'Sinal pago',
  pago: 'Pago',
  reembolsado: 'Reembolsado',
};

function orderMeta(status) {
  return ORDER_META_MAP[status] || ORDER_META_MAP.novo;
}

function orderDaysLeft(d) {
  if (!d) return null;
  const now = new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const due0 = new Date(d + 'T00:00:00').getTime();
  if (!Number.isFinite(due0)) return null;
  return Math.round((due0 - today0) / 86400000);
}

function whatsappUrlFor(contact, message) {
  let digits = String(contact || '').replace(/\D/g, '');
  if (!digits || digits.length < 8) return null;
  if (digits.length <= 11 && !digits.startsWith('55')) digits = '55' + digits;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

const FOLLOWUP_MS = 3 * 86400000;
function isOrderFollowup(o) {
  if (!o || (o.status !== 'orcado' && o.status !== 'aguardando_aprovacao')) return false;
  const ts = Number(o.updatedAt || o.createdAt || 0);
  return ts > 0 && (Date.now() - ts) > FOLLOWUP_MS;
}

function nextPipelineStatus(status) {
  const linear = ['novo', 'em_analise', 'orcado', 'aguardando_aprovacao', 'aprovado', 'em_producao', 'pos_processamento', 'pronto', 'entregue'];
  const idx = linear.indexOf(status);
  return idx >= 0 && idx + 1 < linear.length ? linear[idx + 1] : null;
}

function matchMaterialForPref(materials, pref) {
  const list = Array.isArray(materials) ? materials : [];
  if (!pref || !list.length) return list[0]?.id || '';
  const needle = String(pref).toLowerCase().trim();
  const exact = list.find(m => [m.type, m.colorName || m.name].filter(Boolean).join(' · ').toLowerCase() === needle);
  if (exact) return exact.id;
  const tokens = needle.split(/[·\s,/+-]+/).filter(t => t.length >= 2);
  let best = null, bestScore = 0;
  for (const m of list) {
    const hay = `${m.type || ''} ${m.name || ''} ${m.colorName || ''}`.toLowerCase();
    const score = tokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best ? best.id : (list[0]?.id || '');
}

function ManualOrderModal({ store, onClose }) {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [item, setItem] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [materialPref, setMaterialPref] = useState('');
  const [deadline, setDeadline] = useState('');
  const [deliveryMode, setDeliveryMode] = useState('retirada');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (name.trim().length < 2) { toast.err('Informe o nome do cliente.'); return; }
    if (contact.trim().length < 5) { toast.err('Informe telefone/WhatsApp ou e-mail.'); return; }
    if (!item.trim()) { toast.err('Descreva a peça ou arquivo.'); return; }

    if (store.isDemo) {
      const n = (store.orders || []).length + 1;
      store.addDemoOrder({
        id: APP_DATA.uid('ord_'),
        os: `OS-${String(n).padStart(4, '0')}`,
        name: name.trim(),
        contact: contact.trim(),
        quantity: Math.max(1, Number(quantity) || 1),
        materialPref: materialPref.trim(),
        deadline: deadline || '',
        deliveryMode,
        focus: 'function',
        color: 'mono',
        notes: notes.trim(),
        status: 'novo',
        paymentStatus: 'pendente',
        seen: true,
        source: 'manual',
        model: { mode: 'link', value: item.trim(), size: 0 },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      toast.ok('Pedido manual criado (demo)!');
      onClose();
      return;
    }

    setSaving(true);
    try {
      const r = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          contact: contact.trim(),
          quantity: Math.max(1, Number(quantity) || 1),
          materialPref: materialPref.trim(),
          deadline: deadline || '',
          deliveryMode,
          focus: 'function',
          color: 'mono',
          notes: notes.trim(),
          model: { mode: 'link', value: item.trim(), size: 0 },
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Falha ao criar pedido');
      if (store.refreshOrders) await store.refreshOrders();
      toast.ok(`Pedido ${d.os || ''} criado!`);
      onClose();
    } catch (err) {
      toast.err(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Novo pedido manual (WhatsApp / Balcão)" onClose={onClose}>
      <form className="stack" style={{ gap: 12 }} onSubmit={submit}>
        <div className="grid grid-2" style={{ gap: 10 }}>
          <Field label="Cliente"><TextInput value={name} onChange={setName} placeholder="Nome completo" /></Field>
          <Field label="WhatsApp / E-mail"><TextInput value={contact} onChange={setContact} placeholder="(11) 99999-9999" /></Field>
        </div>
        <Field label="Peça / Referência"><TextInput value={item} onChange={setItem} placeholder="Ex: Suporte fone, Miniatura 10cm..." /></Field>
        <div className="grid grid-3" style={{ gap: 10 }}>
          <Field label="Quantidade"><NumberInput value={quantity} min={1} max={9999} step={1} onChange={setQuantity} /></Field>
          <Field label="Material preferido">
            <Select value={materialPref} onChange={setMaterialPref}>
              <option value="">Indiferente</option>
              {(store.materials || []).map(m => {
                const lbl = [m.type, m.colorName || m.name].filter(Boolean).join(' · ');
                return <option key={m.id} value={lbl}>{lbl}</option>;
              })}
            </Select>
          </Field>
          <Field label="Prazo"><TextInput type="date" value={deadline} onChange={setDeadline} /></Field>
        </div>
        <div className="grid grid-2" style={{ gap: 10 }}>
          <Field label="Entrega">
            <Select value={deliveryMode} onChange={setDeliveryMode}>
              <option value="retirada">Retirada na oficina</option>
              <option value="entrega">Entrega / Envio</option>
            </Select>
          </Field>
          <Field label="Observações"><TextInput value={notes} onChange={setNotes} placeholder="Detalhes do pedido..." /></Field>
        </div>
        <div className="flex between" style={{ marginTop: 6 }}>
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" icon="plus" disabled={saving}>{saving ? 'Salvando...' : 'Criar pedido'}</Button>
        </div>
      </form>
    </Modal>
  );
}

// Link de rastreio com a chave de acesso (public_token) — sem ela o portal mostra só o status
function trackUrlFor(origin, o) {
  const base = `${origin}/acompanhar/${encodeURIComponent(o.os)}`;
  return o.publicToken ? `${base}?k=${encodeURIComponent(o.publicToken)}` : base;
}

function buildOrderWhatsMsg(o, quote, store) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const trackLink = trackUrlFor(origin, o);
  const quoteLink = o.publicToken && quote ? `${origin}/orcamento/${encodeURIComponent(o.publicToken)}` : '';
  const first = (o.name || '').trim().split(/\s+/)[0] || 'Olá';
  const totalTxt = quote ? store.money(quote.result?.totalPrice || 0) : '';

  if ((o.status === 'orcado' || o.status === 'aguardando_aprovacao') && quote) {
    return `Olá ${first}! Seu orçamento do pedido *${o.os}* (${quote.name}) ficou pronto: *${totalTxt}*.\n`
      + (quoteLink ? `Aprove com 1 clique aqui: ${quoteLink}\n` : '')
      + `Acompanhe o pedido: ${trackLink}`;
  }
  if (o.status === 'aprovado') {
    return `Olá ${first}! Confirmamos a aprovação do pedido *${o.os}*. `
      + (store.settings.pixKey ? `Chave Pix para o sinal: ${store.settings.pixKey}\n` : '')
      + `Acompanhe aqui: ${trackLink}`;
  }
  if (o.status === 'em_producao') {
    return `Olá ${first}! Seu pedido *${o.os}* já está na impressora 3D!\nAcompanhe ao vivo: ${trackLink}`;
  }
  if (o.status === 'pronto' || o.status === 'entregue') {
    return `Olá ${first}! Seu pedido *${o.os}* está pronto`
      + (o.trackingCode ? ` — código de rastreio: *${o.trackingCode}*` : ' para retirada/entrega')
      + `!\nDetalhes: ${trackLink}`;
  }
  return `Olá ${first}! Recebemos seu pedido *${o.os}* e já estamos analisando.\nAcompanhe o andamento: ${trackLink}`;
}

function OrderDetailModal({ store, order, onClose, onNavigate }) {
  const { toast, confirm } = useToast();
  const [notes, setNotes] = useState(order.notes || '');
  const [tracking, setTracking] = useState(order.trackingCode || '');
  const [deposit, setDeposit] = useState(order.depositAmount || '');
  const [payStatus, setPayStatus] = useState(order.paymentStatus || 'pendente');
  const [payMethod, setPayMethod] = useState(order.paymentMethod || '');
  const [status, setStatus] = useState(order.status || 'novo');

  useEffect(() => {
    if (!order.seen && !store.isDemo) {
      store.updateOrder(order.id, { seen: true });
    }
  }, [order.id]);

  const quote = order.quoteId ? store.history.find(q => q.id === order.quoteId) : null;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const trackUrl = trackUrlFor(origin, order);
  const quoteUrl = order.publicToken ? `${origin}/orcamento/${encodeURIComponent(order.publicToken)}` : '';
  const waHref = whatsappUrlFor(order.contact, buildOrderWhatsMsg({ ...order, status, trackingCode: tracking }, quote, store));

  const saveChanges = () => {
    store.updateOrder(order.id, {
      status,
      notes,
      trackingCode: tracking,
      paymentStatus: payStatus,
      paymentMethod: payMethod,
      depositAmount: Number(deposit) || 0,
    });
    toast.ok('Pedido atualizado!');
    onClose();
  };

  const openCalculator = async () => {
    const matchedMat = matchMaterialForPref(store.materials, order.materialPref);
    const loadInput = {
      name: (order.model?.value || order.os || 'Peça').replace(/\.[a-z0-9]+$/i, ''),
      quantity: Number(order.quantity) || 1,
      printerId: store.printers[0]?.id || '',
      materialId: matchedMat,
      inputMode: 'weight',
      weightG: '', lengthM: '', timeHours: '', timeMinutes: '',
      notes: [
        order.os && `Pedido ${order.os}`,
        order.deadline && `Prazo ${order.deadline}`,
        order.materialPref,
        order.notes,
      ].filter(Boolean).join(' · '),
      clientId: order.clientId || '',
      status: 'sent',
      orderId: order.id,
    };

    if (order.model?.hasFile && order.model?.fileUrl && /\.gcode$/i.test(order.model.value || '') && window.GCODE) {
      try {
        const res = await fetch(order.model.fileUrl);
        if (res.ok) {
          const text = await res.text();
          const parsed = GCODE.parseGcode(text);
          let geo = null;
          try { geo = GCODE.parseGcodeGeo(text); } catch {}
          if (parsed) {
            loadInput.inputMode = 'gcode';
            loadInput.gcodeName = order.model.value;
            loadInput.gcodeGeo = geo;
            if (parsed.weightG != null) loadInput.weightG = +Number(parsed.weightG).toFixed(2);
            if (parsed.timeHours != null) loadInput.timeHours = parsed.timeHours;
            if (parsed.timeMinutes != null) loadInput.timeMinutes = parsed.timeMinutes;
            if (Array.isArray(parsed.grams) && parsed.grams.some(x => x > 0)) {
              const tools = parsed.grams
                .map((g, i) => ({
                  tool: i,
                  weightG: +Number(g || 0).toFixed(2),
                  flushG: +Number((parsed.flushG && parsed.flushG[i]) || 0).toFixed(2),
                  type: (parsed.types && parsed.types[i]) || 'PLA',
                  color: (parsed.colours && parsed.colours[i]) || '',
                  materialId: matchMaterialForPref(store.materials, parsed.types?.[i] || ''),
                }))
                .filter(tl => tl.weightG > 0 || tl.flushG > 0);
              if (tools.length > 1 || tools.some(tl => tl.flushG > 0)) {
                loadInput.tools = tools;
                loadInput.flushG = +tools.reduce((a, b) => a + b.flushG, 0).toFixed(2);
              }
            }
          }
        }
      } catch { /* fallback to empty input */ }
    }

    onClose();
    onNavigate('calc', {
      loadInput,
      fresh: Date.now(),
    });
  };

  const schedulePrint = () => {
    onClose();
    onNavigate('schedule', {
      newJobQuoteId: quote ? quote.id : undefined,
      newJobOrder: order,
    });
  };

  const copyText = async (txt, msg) => {
    try {
      await navigator.clipboard.writeText(txt);
      toast.ok(msg);
    } catch {
      toast.info(txt);
    }
  };

  const remove = async () => {
    const ok = await confirm({ title: 'Excluir pedido', message: `Excluir ${order.os} (${order.name})?`, danger: true });
    if (!ok) return;
    store.removeOrder(order.id);
    onClose();
  };

  return (
    <Modal
      title={`${order.os} · ${order.name}`}
      wide
      onClose={onClose}
      footer={<>
        <Button variant="danger" icon="trash" onClick={remove}>Excluir</Button>
        <span style={{ flex: 1 }} />
        <Button variant="subtle" onClick={onClose}>Fechar</Button>
        <Button variant="primary" icon="check" onClick={saveChanges}>Salvar</Button>
      </>}
    >
      <div className="stack" style={{ gap: 14 }}>
        <div className="flex flex-wrap between" style={{ gap: 8 }}>
          <div className="stack" style={{ gap: 3 }}>
            <div className="mono" style={{ fontSize: 12, color: 'var(--ink-2)' }}>{order.contact}</div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--ink-3)' }}>
              Qtd: <b>{order.quantity || 1}</b> · {order.deliveryMode === 'entrega' ? 'Entrega' : 'Retirada'}
              {order.deadline ? ` · Prazo ${order.deadline}` : ' · Prazo a combinar'}
              {order.materialPref ? ` · ${order.materialPref}` : ''}
            </div>
            {order.address && <div className="mono" style={{ fontSize: 11, color: 'var(--ink-3)' }}>End.: {order.address}</div>}
          </div>
          <div className="flex flex-wrap" style={{ gap: 6 }}>
            {order.model?.hasFile && order.model?.fileUrl && (
              <a className="btn btn-ghost btn-sm" href={order.model.fileUrl} download={order.model.value || 'modelo.stl'}>
                <Icon name="download" /> {order.model.value || 'Baixar arquivo'}
              </a>
            )}
            <Button variant="primary" size="sm" icon="calc" onClick={openCalculator}>Orçar</Button>
            {quote && <Button variant="ghost" size="sm" icon="doc" onClick={() => { onClose(); onNavigate('quote', { quote, from: 'orders' }); }}>PDF</Button>}
            <Button variant="ghost" size="sm" icon="calendar" onClick={schedulePrint}>Agendar</Button>
          </div>
        </div>

        <div className="grid grid-2" style={{ gap: 12 }}>
          <Field label="Etapa do pedido">
            <Select value={status} onChange={setStatus}>
              {ORDER_PIPELINE.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </Select>
          </Field>
          <Field label="Pagamento">
            <Select value={payStatus} onChange={setPayStatus}>
              {Object.entries(PAYMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Forma de pagamento">
            <TextInput value={payMethod} onChange={setPayMethod} placeholder="Pix, Cartão, Dinheiro..." />
          </Field>
          <Field label="Sinal / valor pago">
            <NumberInput value={deposit} min={0} step={5} onChange={setDeposit} affixLeft={store.curSymbol()} />
          </Field>
          <Field label="Código de rastreio">
            <TextInput value={tracking} onChange={setTracking} placeholder="Correios / transportadora" mono />
          </Field>
          <Field label="Observações">
            <TextInput value={notes} onChange={setNotes} placeholder="Anotações do atendimento..." />
          </Field>
        </div>

        <div className="flex flex-wrap" style={{ gap: 8, paddingTop: 4 }}>
          <Button variant="ghost" size="sm" icon="link" onClick={() => copyText(trackUrl, 'Link de rastreio copiado!')}>
            Copiar rastreio ({order.os})
          </Button>
          {quoteUrl && quote && (
            <Button variant="ghost" size="sm" icon="doc" onClick={() => copyText(quoteUrl, 'Link público do orçamento copiado!')}>
              Copiar link de aprovação
            </Button>
          )}
          {waHref && (
            <a className="btn btn-primary btn-sm" href={waHref} target="_blank" rel="noopener noreferrer">
              <Icon name="send" /> Enviar WhatsApp
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}

function OrdersScreen({ onNavigate }) {
  const store = useStore();
  const { toast } = useToast();
  const [view, setView] = useState('kanban'); // 'kanban' | 'list'
  const [filter, setFilter] = useState('active'); // 'active' | 'followup' | 'all' | statusId
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState(null);
  const [newOpen, setNewOpen] = useState(false);

  const orders = store.orders || [];
  const followupCount = orders.filter(isOrderFollowup).length;
  const filtered = orders.filter(o => {
    if (filter === 'active') {
      if (o.status === 'entregue' || o.status === 'cancelado') return false;
    } else if (filter === 'followup') {
      if (!isOrderFollowup(o)) return false;
    } else if (filter !== 'all') {
      if (o.status !== filter) return false;
    }
    if (q.trim()) {
      const s = q.trim().toLowerCase();
      return String(o.os + ' ' + o.name + ' ' + o.contact + ' ' + (o.model?.value || '')).toLowerCase().includes(s);
    }
    return true;
  });

  const lanes = [
    { id: 'intake', title: 'Entrada / Análise', statuses: ['novo', 'em_analise'] },
    { id: 'quote', title: 'Orçamento', statuses: ['orcado', 'aguardando_aprovacao', 'aprovado'] },
    { id: 'prod', title: 'Produção', statuses: ['em_producao', 'pos_processamento'] },
    { id: 'done', title: 'Pronto / Entrega', statuses: ['pronto', 'entregue'] },
  ];
  if (filtered.some(o => o.status === 'cancelado')) {
    lanes.push({ id: 'cancel', title: 'Cancelado', statuses: ['cancelado'] });
  }

  const renderCard = (o) => {
    const meta = orderMeta(o.status);
    const dl = orderDaysLeft(o.deadline);
    const quote = o.quoteId ? store.history.find(x => x.id === o.quoteId) : null;
    const isClosed = o.status === 'entregue' || o.status === 'cancelado';
    const nextSt = nextPipelineStatus(o.status);
    const follow = isOrderFollowup(o);
    return (
      <div
        role="button"
        tabIndex={0}
        key={o.id}
        className={'ord-kanban-card' + (!o.seen && !isClosed ? ' fresh' : '')}
        style={{ textAlign: 'left', cursor: 'pointer' }}
        onClick={() => setSelected(o)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelected(o); } }}
      >
        <div className="flex between" style={{ gap: 6 }}>
          <span className="ord-os mono">{o.os}</span>
          <span className={'ord-status ' + meta.cls}><Icon name={meta.icon} />{meta.label}</span>
        </div>
        <div className="okc-name">{o.name}</div>
        <div className="okc-sub mono">
          {o.model?.value || 'Sem arquivo'} · ×{o.quantity || 1}
          {o.materialPref ? ` · ${o.materialPref}` : ''}
        </div>
        {follow && (
          <div className="mono" style={{ fontSize: 10, color: 'var(--warn, #e5a93b)', marginTop: 2 }}>
            ⏱ Follow-up &gt;3d
          </div>
        )}
        <div className="flex between" style={{ gap: 6, marginTop: 4, alignItems: 'center' }}>
          <span className="mono" style={{ fontSize: 10.5, color: dl != null && dl <= 1 && !isClosed ? 'var(--danger)' : 'var(--ink-3)' }}>
            {o.deadline ? (dl === 0 ? 'Hoje' : dl < 0 ? 'Atrasado' : `${dl}d`) : 'Sem prazo'}
          </span>
          <span className="mono" style={{ fontSize: 11, fontWeight: 600, color: quote ? 'var(--accent)' : 'var(--ink-3)' }}>
            {quote ? store.money(quote.result?.totalPrice || 0) : PAYMENT_LABELS[o.paymentStatus || 'pendente']}
          </span>
        </div>
        {nextSt && (
          <div style={{ marginTop: 6, display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn btn-subtle btn-sm"
              style={{ padding: '2px 8px', fontSize: 10 }}
              onClick={e => {
                e.stopPropagation();
                store.setOrderStatus(o.id, nextSt);
                toast.ok(`${o.os} → ${orderMeta(nextSt).label}`);
              }}
            >
              Avançar ▸
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="page" style={{ maxWidth: 1260 }}>
      <div className="flex between flex-wrap" style={{ gap: 12, marginBottom: 16 }}>
        <div className="flex flex-wrap" style={{ gap: 8, alignItems: 'center' }}>
          <div style={{ width: 240 }}>
            <TextInput value={q} onChange={setQ} placeholder="Buscar OS, cliente, arquivo..." />
          </div>
          <Select value={filter} onChange={setFilter}>
            <option value="active">Ativos ({orders.filter(o => o.status !== 'entregue' && o.status !== 'cancelado').length})</option>
            <option value="followup">Follow-up &gt;3d ({followupCount})</option>
            <option value="all">Todos ({orders.length})</option>
            {ORDER_PIPELINE.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </div>
        <div className="flex flex-wrap" style={{ gap: 8 }}>
          <Segmented value={view} onChange={setView} options={[
            { value: 'kanban', label: 'Kanban' },
            { value: 'list', label: 'Lista' },
          ]} />
          <a className="btn btn-ghost btn-sm" href="/pedido" target="_blank" rel="noopener noreferrer">
            <Icon name="link" /> Abrir balcão
          </a>
          <Button variant="primary" size="sm" icon="plus" onClick={() => setNewOpen(true)}>Novo pedido</Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty">
          <Icon name="inbox" />
          <p style={{ fontWeight: 600, color: 'var(--ink)' }}>Nenhum pedido encontrado</p>
          <p style={{ fontSize: 13 }}>Compartilhe o link do balcão público (<code className="mono">/pedido</code>) com seus clientes.</p>
        </div>
      ) : view === 'kanban' ? (
        <div className="ord-kanban">
          {lanes.map(lane => {
            const laneOrders = filtered.filter(o => lane.statuses.includes(o.status));
            return (
              <div className="ord-lane" key={lane.id}>
                <div className="ord-lane-head">
                  <span>{lane.title}</span>
                  <span className="tag mono">{laneOrders.length}</span>
                </div>
                <div className="ord-lane-body">
                  {laneOrders.length === 0
                    ? <div className="muted mono" style={{ fontSize: 11, padding: '12px 6px', textAlign: 'center' }}>Vazio</div>
                    : laneOrders.map(renderCard)}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {filtered.map(o => {
            const meta = orderMeta(o.status);
            const quote = o.quoteId ? store.history.find(x => x.id === o.quoteId) : null;
            return (
              <button type="button" key={o.id} className="row-card" style={{ cursor: 'pointer', width: '100%', textAlign: 'left' }} onClick={() => setSelected(o)}>
                <span className="ord-os mono">{o.os}</span>
                <div className="rc-main">
                  <div className="rc-title">{o.name} <span className="muted mono" style={{ fontSize: 11 }}>· {o.contact}</span></div>
                  <div className="rc-meta mono">{o.model?.value || '—'} · ×{o.quantity || 1}{o.deadline ? ` · prazo ${o.deadline}` : ''}</div>
                </div>
                <span className={'ord-status ' + meta.cls}><Icon name={meta.icon} />{meta.label}</span>
                <div className="rc-price mono">{quote ? store.money(quote.result?.totalPrice || 0) : '—'}</div>
              </button>
            );
          })}
        </div>
      )}

      {selected && (
        <OrderDetailModal
          store={store}
          order={orders.find(o => o.id === selected.id) || selected}
          onClose={() => setSelected(null)}
          onNavigate={onNavigate}
        />
      )}
      {newOpen && (
        <ManualOrderModal store={store} onClose={() => setNewOpen(false)} />
      )}
    </div>
  );
}

window.OrdersScreen = OrdersScreen;
window.orderMeta = orderMeta;
window.whatsappUrlFor = whatsappUrlFor;
window.buildOrderWhatsMsg = buildOrderWhatsMsg;
