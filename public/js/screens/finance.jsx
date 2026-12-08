/* FinanceScreen — Contas a Receber, DRE Mensal & Orçado × Real */

const EXPENSE_CATEGORIES = ['Filamento', 'Manutenção', 'Energia', 'Embalagem', 'Marketing', 'Outros'];

function ymdMonth(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function tsMonth(ms) {
  if (!ms) return '';
  const d = new Date(Number(ms));
  if (Number.isNaN(d.getTime())) return '';
  return ymdMonth(d);
}

function FinanceExpenseModal({ onSave, onClose }) {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState('Filamento');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');

  const submit = (e) => {
    e.preventDefault();
    const val = Number(amount);
    if (!Number.isFinite(val) || val <= 0) return;
    onSave({
      date: date || today,
      category,
      description: description.trim() || category,
      amount: +val.toFixed(2),
    });
  };

  return (
    <Modal title="Nova despesa operacional" onClose={onClose}>
      <form className="stack" style={{ gap: 12 }} onSubmit={submit}>
        <div className="grid grid-2" style={{ gap: 10 }}>
          <Field label="Data">
            <TextInput value={date} onChange={setDate} type="date" />
          </Field>
          <Field label="Categoria">
            <Select value={category} onChange={setCategory}>
              {EXPENSE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Descrição">
          <TextInput value={description} onChange={setDescription} placeholder="Ex: 2kg PLA Preto, Bico CHT..." />
        </Field>
        <Field label="Valor (R$)">
          <NumberInput value={amount} min={0.01} step={5} onChange={setAmount} />
        </Field>
        <div className="flex between" style={{ marginTop: 6 }}>
          <Button type="button" variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" icon="check">Lançar despesa</Button>
        </div>
      </form>
    </Modal>
  );
}

function FinanceActualModal({ job, store, onSave, onClose }) {
  const [hours, setHours] = useState(job.actualHours ?? job.hours ?? '');
  const [grams, setGrams] = useState(job.actualGrams ?? job.grams ?? '');

  return (
    <Modal title={`Registrar consumo real · ${job.title || 'Job'}`} onClose={onClose}>
      <div className="stack" style={{ gap: 12 }}>
        <div className="muted mono" style={{ fontSize: 11 }}>
          Orçado: {(Number(job.hours) || 0).toFixed(2)}h · {(Number(job.grams) || 0).toFixed(1)}g
        </div>
        <div className="grid grid-2" style={{ gap: 10 }}>
          <Field label="Tempo real (h)">
            <NumberInput value={hours} min={0} step={0.1} onChange={setHours} affix="h" />
          </Field>
          <Field label="Material real (g)">
            <NumberInput value={grams} min={0} step={1} onChange={setGrams} affix="g" />
          </Field>
        </div>
        <div className="flex between" style={{ marginTop: 6 }}>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="primary" icon="check" onClick={() => onSave({
            actualHours: hours !== '' ? Number(hours) : null,
            actualGrams: grams !== '' ? Number(grams) : null,
          })}>Salvar real</Button>
        </div>
      </div>
    </Modal>
  );
}

function FinanceScreen({ onNavigate }) {
  const store = useStore();
  const { toast, confirm } = useToast();
  const money = (v) => store.money(v || 0);

  const [tab, setTab] = useState('dre'); // 'receivable' | 'dre' | 'variance'
  const [payFilter, setPayFilter] = useState('todos');
  const [month, setMonth] = useState(() => ymdMonth());
  const [expModal, setExpModal] = useState(false);
  const [jobModal, setJobModal] = useState(null);

  const orders = store.orders || [];
  const history = store.history || [];
  const expenses = store.expenses || [];
  const schedule = store.schedule || [];

  // Contas a Receber
  const receivables = orders
    .filter(o => o.status !== 'cancelado')
    .map(o => {
      const quote = o.quoteId ? history.find(q => q.id === o.quoteId) : null;
      const total = Number(quote?.result?.totalPrice || 0);
      const deposit = Number(o.depositAmount || 0);
      const st = o.paymentStatus || 'pendente';
      const paid = st === 'pago' ? total : st === 'sinal_pago' ? deposit : 0;
      const open = Math.max(0, total - paid);
      return { order: o, quote, total, deposit, paid, open, payStatus: st };
    });

  const filteredRecv = receivables.filter(r => payFilter === 'todos' ? true : r.payStatus === payFilter);
  const totalAReceber = receivables.filter(r => r.payStatus !== 'pago').reduce((a, b) => a + b.open, 0);
  const totalSinais = receivables.filter(r => r.payStatus === 'sinal_pago').reduce((a, b) => a + (b.deposit || 0), 0);
  const totalRecebido = receivables.filter(r => r.payStatus === 'pago').reduce((a, b) => a + b.total, 0);

  // DRE Mensal
  const monthQuotes = history.filter(q => {
    const m = tsMonth(q.approvedAt || q.savedAt);
    return m === month && (q.status === 'approved' || q.status === 'sent' || orders.some(o => o.quoteId === q.id && (o.paymentStatus === 'pago' || o.paymentStatus === 'sinal_pago')));
  });
  const approvedMonthQuotes = monthQuotes.filter(q => q.status === 'approved' || orders.some(o => o.quoteId === q.id && (o.paymentStatus === 'pago' || o.paymentStatus === 'sinal_pago')));

  const grossRev = approvedMonthQuotes.reduce((a, q) => a + (Number(q.result?.totalPrice) || 0), 0);
  const varCosts = approvedMonthQuotes.reduce((a, q) => {
    const r = q.result || {};
    const qty = Number(r.qty || 1);
    return a + ((Number(r.unitCost) || 0) * qty) + (Number(r.feesChannel) || 0) + (Number(r.feesTax) || 0);
  }, 0);

  const monthExpenses = expenses.filter(e => String(e.date || '').slice(0, 7) === month);
  const opExTotal = monthExpenses.reduce((a, e) => a + (Number(e.amount) || 0), 0);
  const netProfit = grossRev - varCosts - opExTotal;
  const realMargin = grossRev > 0 ? Math.round((netProfit / grossRev) * 100) : 0;

  const byCat = EXPENSE_CATEGORIES.map(cat => ({
    cat,
    total: monthExpenses.filter(e => e.category === cat).reduce((a, e) => a + (Number(e.amount) || 0), 0),
  })).filter(x => x.total > 0);

  // Orçado x Real
  const jobsWithEstimate = schedule.filter(j => (Number(j.hours) || 0) > 0 || (Number(j.grams) || 0) > 0);

  return (
    <div className="page" style={{ maxWidth: 1180 }}>
      <div className="flex between flex-wrap" style={{ gap: 12, marginBottom: 18 }}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'dre', label: 'DRE & Fluxo de Caixa' },
            { value: 'receivable', label: `Contas a Receber (${receivables.filter(r => r.payStatus !== 'pago' && r.total > 0).length})` },
            { value: 'variance', label: `Orçado × Real (${jobsWithEstimate.length})` },
          ]}
        />
        <div className="flex flex-wrap" style={{ gap: 8 }}>
          {tab === 'dre' && (
            <input
              type="month"
              value={month}
              onChange={e => setMonth(e.target.value || ymdMonth())}
              className="btn btn-subtle"
              style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}
            />
          )}
          <Button variant="primary" icon="plus" onClick={() => setExpModal(true)}>Nova despesa</Button>
        </div>
      </div>

      {tab === 'dre' && (
        <div className="stack" style={{ gap: 16 }}>
          <div className="kpi-row">
            <div className="kpi">
              <span className="kpi-label">Receita Bruta ({month})</span>
              <span className="kpi-val">{money(grossRev)}</span>
              <span className="kpi-sub mono">{approvedMonthQuotes.length} pedido(s)/orçamento(s)</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Custos Variáveis + Taxas</span>
              <span className="kpi-val">{money(varCosts)}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Despesas Operacionais</span>
              <span className="kpi-val" style={{ color: 'var(--danger)' }}>{money(opExTotal)}</span>
              <span className="kpi-sub mono">{monthExpenses.length} lançamento(s)</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Lucro Líquido Real</span>
              <span className="kpi-val" style={{ color: netProfit >= 0 ? 'var(--good)' : 'var(--danger)' }}>{money(netProfit)}</span>
              <span className="kpi-sub mono">Margem: {realMargin}%</span>
            </div>
          </div>

          <div className="grid grid-2" style={{ gap: 16 }}>
            <div className="card">
              <div className="card-head">
                <Icon name="trend" className="ico" /><h3>Estrutura do DRE · {month}</h3>
              </div>
              <div className="card-pad stack" style={{ gap: 10 }}>
                {grossRev > 0 && (
                  <div style={{ height: 14, borderRadius: 6, overflow: 'hidden', display: 'flex', background: 'var(--paper)', border: '1px solid var(--line)' }}>
                    <div style={{ width: `${Math.min(100, (varCosts / grossRev) * 100)}%`, background: '#3B82C4' }} title="Custos variáveis" />
                    <div style={{ width: `${Math.min(100, (opExTotal / grossRev) * 100)}%`, background: '#E5533B' }} title="Despesas operacionais" />
                    {netProfit > 0 && <div style={{ width: `${Math.min(100, (netProfit / grossRev) * 100)}%`, background: '#5BD16B' }} title="Lucro líquido" />}
                  </div>
                )}
                <div className="flex between"><span>Receita Bruta</span><b className="mono">{money(grossRev)}</b></div>
                <div className="flex between"><span className="muted">(−) Custos diretos + canais/impostos</span><span className="mono">− {money(varCosts)}</span></div>
                <div className="flex between"><span className="muted">(−) Despesas operacionais</span><span className="mono" style={{ color: 'var(--danger)' }}>− {money(opExTotal)}</span></div>
                <div className="flex between" style={{ borderTop: '1px solid var(--line)', paddingTop: 8, fontWeight: 700 }}>
                  <span>(=) Lucro Líquido</span>
                  <span className="mono" style={{ color: netProfit >= 0 ? 'var(--good)' : 'var(--danger)' }}>{money(netProfit)}</span>
                </div>
                {byCat.length > 0 && (
                  <div className="stack" style={{ gap: 5, marginTop: 6, paddingTop: 8, borderTop: '1px dashed var(--line)' }}>
                    <span className="muted mono" style={{ fontSize: 10, textTransform: 'uppercase' }}>Por categoria</span>
                    {byCat.map(c => (
                      <div key={c.cat} className="flex between" style={{ fontSize: 12 }}>
                        <span>{c.cat}</span>
                        <span className="mono">{money(c.total)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <Icon name="coins" className="ico" /><h3>Despesas do mês ({monthExpenses.length})</h3>
              </div>
              <div className="card-pad stack" style={{ gap: 8 }}>
                {monthExpenses.length === 0 ? (
                  <div className="muted" style={{ fontSize: 13 }}>Nenhuma despesa lançada neste mês.</div>
                ) : monthExpenses.map(ex => (
                  <div key={ex.id} className="flex between" style={{ gap: 8, padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 6, background: 'var(--paper)' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{ex.description || ex.category}</div>
                      <div className="muted mono" style={{ fontSize: 10 }}>{ex.date} · {ex.category}</div>
                    </div>
                    <b className="mono" style={{ color: 'var(--danger)' }}>− {money(ex.amount)}</b>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={async () => {
                        if (await confirm({ title: 'Remover despesa?', message: ex.description || ex.category, danger: true })) {
                          store.removeExpense(ex.id);
                        }
                      }}
                      aria-label="Excluir"
                    >×</button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'receivable' && (
        <div className="stack" style={{ gap: 16 }}>
          <div className="kpi-row">
            <div className="kpi">
              <span className="kpi-label">A receber (em aberto)</span>
              <span className="kpi-val" style={{ color: 'var(--accent)' }}>{money(totalAReceber)}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Sinais recebidos</span>
              <span className="kpi-val">{money(totalSinais)}</span>
            </div>
            <div className="kpi">
              <span className="kpi-label">Total quitado</span>
              <span className="kpi-val" style={{ color: 'var(--good)' }}>{money(totalRecebido)}</span>
            </div>
          </div>

          <div className="flex flex-wrap" style={{ gap: 6 }}>
            {[
              { id: 'todos', label: 'Todos' },
              { id: 'pendente', label: 'Pendentes' },
              { id: 'sinal_pago', label: 'Sinal pago' },
              { id: 'pago', label: 'Pagos' },
            ].map(f => (
              <button key={f.id} type="button" className={'tag' + (payFilter === f.id ? ' accent' : '')} style={{ cursor: 'pointer' }} onClick={() => setPayFilter(f.id)}>
                {f.label}
              </button>
            ))}
          </div>

          <div className="stack" style={{ gap: 8 }}>
            {filteredRecv.length === 0 ? (
              <div className="empty"><Icon name="coins" /><p>Nenhum pedido neste filtro.</p></div>
            ) : filteredRecv.map(({ order: o, total, paid, open, payStatus }) => (
              <div key={o.id} className="row-card flex between flex-wrap" style={{ gap: 10 }}>
                <div style={{ minWidth: 180, flex: 1 }}>
                  <div className="flex" style={{ gap: 8, alignItems: 'center' }}>
                    <span className="ord-os mono">{o.os}</span>
                    <b>{o.name}</b>
                  </div>
                  <div className="muted mono" style={{ fontSize: 11, marginTop: 2 }}>
                    {o.model?.value || 'Pedido'} · Total: {money(total)} · Pago: {money(paid)} · Saldo: {money(open)}
                  </div>
                </div>
                <div className="flex flex-wrap" style={{ gap: 6, alignItems: 'center' }}>
                  {payStatus !== 'sinal_pago' && payStatus !== 'pago' && (
                    <Button variant="subtle" size="sm" onClick={() => {
                      const pct = Number(store.settings.pixDepositPct) || 50;
                      const dep = total > 0 ? +(total * pct / 100).toFixed(2) : (o.depositAmount || 0);
                      store.updateOrderPayment(o.id, 'sinal_pago', dep);
                      toast.ok(`${o.os} marcado como sinal pago!`);
                    }}>Registrar sinal</Button>
                  )}
                  {payStatus !== 'pago' && (
                    <Button variant="primary" size="sm" icon="check" onClick={() => {
                      store.updateOrderPayment(o.id, 'pago');
                      toast.ok(`${o.os} marcado como pago!`);
                    }}>Marcar pago</Button>
                  )}
                  {payStatus === 'pago' && <span className="tag" style={{ color: 'var(--good)', borderColor: 'var(--good)' }}>Pago ✓</span>}
                  <Button variant="ghost" size="sm" onClick={() => onNavigate('orders')}>Ver OS</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'variance' && (
        <div className="stack" style={{ gap: 8 }}>
          {jobsWithEstimate.length === 0 ? (
            <div className="empty"><Icon name="clock" /><p>Nenhum job agendado com estimativa ainda.</p></div>
          ) : jobsWithEstimate.map(j => {
            const estH = Number(j.hours) || 0;
            const actH = j.actualHours != null ? Number(j.actualHours) : null;
            const estG = Number(j.grams) || 0;
            const actG = j.actualGrams != null ? Number(j.actualGrams) : null;
            const diffG = actG != null && estG > 0 ? Math.round(((actG - estG) / estG) * 100) : null;
            const diffH = actH != null && estH > 0 ? Math.round(((actH - estH) / estH) * 100) : null;
            return (
              <div key={j.id} className="row-card flex between flex-wrap" style={{ gap: 10 }}>
                <div style={{ minWidth: 200, flex: 1 }}>
                  <b>{j.title}</b>
                  <div className="muted mono" style={{ fontSize: 11, marginTop: 2 }}>
                    Orçado: {estH.toFixed(1)}h · {estG.toFixed(0)}g
                    {' | '}
                    Real: {actH != null ? `${actH.toFixed(1)}h` : '—'} · {actG != null ? `${actG.toFixed(0)}g` : '—'}
                    {diffG != null && <span style={{ color: diffG > 10 ? 'var(--danger)' : 'var(--good)', marginLeft: 8 }}>({diffG > 0 ? '+' : ''}{diffG}% g)</span>}
                    {diffH != null && <span style={{ color: diffH > 10 ? 'var(--danger)' : 'var(--good)', marginLeft: 8 }}>({diffH > 0 ? '+' : ''}{diffH}% h)</span>}
                  </div>
                </div>
                <Button variant="subtle" size="sm" icon="edit" onClick={() => setJobModal(j)}>Lançar real</Button>
              </div>
            );
          })}
        </div>
      )}

      {expModal && (
        <FinanceExpenseModal
          onClose={() => setExpModal(false)}
          onSave={(ex) => { store.addExpense(ex); setExpModal(false); toast.ok('Despesa lançada!'); }}
        />
      )}

      {jobModal && (
        <FinanceActualModal
          job={jobModal}
          store={store}
          onClose={() => setJobModal(null)}
          onSave={(patch) => { store.updateJob(jobModal.id, patch); setJobModal(null); toast.ok('Consumo real registrado!'); }}
        />
      )}
    </div>
  );
}

window.FinanceScreen = FinanceScreen;
