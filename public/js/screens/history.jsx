/* Histórico de orçamentos — busca, filtros, status, edição e envio */

function HistoryScreen({ onNavigate, flash }) {
  const store = useStore();
  const { toast, confirm } = useToast();
  const t = store.t;
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const fmtDate = (ts) => ts
    ? new Date(ts).toLocaleString(store.settings.lang === 'pt' ? 'pt-BR' : 'en-US', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—';

  const filtered = store.history.filter(q => {
    const st = q.status || 'approved';
    if (statusFilter !== 'all' && st !== statusFilter) return false;
    if (search.trim()) {
      const cli = q.clientId ? (store.clients || []).find(c => c.id === q.clientId)?.name || '' : '';
      const hay = `${q.name || ''} ${q.materialName || ''} ${q.printerName || ''} ${cli}`.toLowerCase();
      if (!hay.includes(search.trim().toLowerCase())) return false;
    }
    return true;
  });

  const cycleStatus = (e, q) => {
    e.stopPropagation();
    const order = ['draft', 'sent', 'approved', 'rejected'];
    const cur = q.status || 'approved';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    store.updateQuote(q.id, { status: next, ...(next === 'approved' ? { approvedAt: Date.now() } : {}) });
    toast.info(`${q.name}: ${t('st_quote_' + next)}`);
  };

  return (
    <div className="page" style={{ maxWidth: 1120 }}>
      {flash && (
        <div className="card card-pad" style={{ marginBottom: 16, borderColor: 'var(--good)', background: 'var(--good-wash)', color: 'var(--ink)', display: 'flex', gap: 10, alignItems: 'center' }}>
          <Icon name="check" style={{ width: 18, height: 18, color: 'var(--good)' }} /> {t('saved_ok')}
        </div>
      )}

      <div className="flex between flex-wrap" style={{ gap: 12, marginBottom: 16 }}>
        <SectionLabel>{filtered.length} {t('nav_history').toLowerCase()}</SectionLabel>
        <div className="flex flex-wrap" style={{ gap: 8 }}>
          <div style={{ width: 220 }}>
            <TextInput value={search} onChange={setSearch} placeholder="Buscar peça, cliente..." />
          </div>
          <Select value={statusFilter} onChange={setStatusFilter}>
            <option value="all">Todos ({store.history.length})</option>
            <option value="draft">{t('st_quote_draft')}</option>
            <option value="sent">{t('st_quote_sent')}</option>
            <option value="approved">{t('st_quote_approved')}</option>
            <option value="rejected">{t('st_quote_rejected')}</option>
          </Select>
        </div>
      </div>

      {store.history.length === 0 ? (
        <div className="empty">
          <Icon name="history" />
          <p>{t('history_empty')}</p>
          <Button variant="primary" icon="plus" style={{ marginTop: 12 }} onClick={() => onNavigate('calc', { loadInput: null, fresh: Date.now(), loadKey: Date.now() })}>
            {t('new_quote')}
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty"><Icon name="search" /><p>Nenhum orçamento corresponde ao filtro.</p></div>
      ) : (
        <div className="receipts">
          {filtered.map(q => {
            const cur = (v) => I18N.money(v, { currency: q.currency || store.settings.currency });
            const r = q.result || {};
            const jobs = store.schedule.filter(j => j.quoteId === q.id);
            const scheduled = jobs.length > 0;
            const client = q.clientId ? (store.clients || []).find(c => c.id === q.clientId) : null;
            const qStatus = q.status || 'approved';
            const qNum = String(q.id || '').slice(-8).toUpperCase() || '000000';
            const qty = r.qty || q.input?.quantity || 1;
            const costDisplay = r.totalCost != null ? r.totalCost : (r.unitCost != null ? r.unitCost * qty : (r.totalPrice || 0) - (r.totalProfit || 0));

            return (
              <div className="receipt" key={q.id}>
                <div className="rcp-actions">
                  <button
                    type="button"
                    onClick={() => onNavigate('calc', {
                      loadInput: { ...(q.input || {}), name: q.name, clientId: q.clientId || '', status: qStatus, consumables: q.input?.consumables || [], _editingQuoteId: q.id },
                      loadKey: Date.now(),
                    })}
                    title={t('hist_load')}
                  >
                    <Icon name="edit" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (await confirm({ title: t('remove'), message: t('confirm_del'), danger: true })) store.removeQuote(q.id);
                    }}
                    title={t('remove')}
                    className="danger"
                  >
                    <Icon name="trash" />
                  </button>
                </div>
                <div className="rcp-paper" role="button" tabIndex={0} onClick={() => onNavigate('quote', { quote: q, from: 'history' })}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNavigate('quote', { quote: q, from: 'history' }); } }}>
                  <div className="rcp-head">
                    <span>★ {t('quote_for').toUpperCase()}</span>
                    <span>{fmtDate(q.savedAt)}</span>
                  </div>
                  <div className="rcp-title">{q.name}{qty > 1 ? ` ×${qty}` : ''}</div>
                  <div className="rcp-status-row">
                    {client && <span className="rcp-client">{client.name}</span>}
                    <button type="button" className={'rcp-st st-' + qStatus} onClick={(e) => cycleStatus(e, q)} title="Clique para alternar status">
                      {t('st_quote_' + qStatus)}
                    </button>
                  </div>
                  <div className="rcp-rows">
                    <div><span>{t('material')}</span><b>{q.materialName || '—'}</b></div>
                    <div><span>{t('printer')}</span><b>{q.printerName || '—'}</b></div>
                    {r.weight != null && <div><span>{t('weight')} / {t('print_time')}</span><b>{Number(r.weight || 0).toFixed(0)}g · {Number(r.hours || 0).toFixed(1)}h</b></div>}
                  </div>
                  <div className="rcp-dash" />
                  <div className="rcp-row2"><span>{t('cost')}</span><span>{cur(costDisplay)}</span></div>
                  <div className="rcp-row2"><span>{t('margin')}</span><span>{r.margin ?? 0}%</span></div>
                  <div className="rcp-row2"><span>{t('profit')}</span><span>{cur(r.totalProfit || 0)}</span></div>
                  <div className="rcp-dash" />
                  <div className="rcp-total"><span>TOTAL</span><span>{cur(r.totalPrice || 0)}</span></div>
                  <div className="rcp-barcode" />
                  <div className="rcp-id">N° {qNum} · {t('quote_thanks')}</div>
                </div>
                {scheduled
                  ? <button type="button" className="rcp-stamp linked" onClick={() => onNavigate('schedule')} title={t('go_schedule')}>
                      <Icon name="calendar" />{t('scheduled_tag')}{jobs.length > 1 ? ` ×${jobs.length}` : ''}
                    </button>
                  : <button type="button" className="rcp-stamp" onClick={() => onNavigate('schedule', { newJobQuoteId: q.id })} title={t('add_job')}>
                      <Icon name="plus" />{t('schedule_this')}
                    </button>}
                <div className="rcp-tear" />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

window.HistoryScreen = HistoryScreen;
