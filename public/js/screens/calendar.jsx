/* Tela Agenda / Calendário de impressão — baixa idempotente, excluir, prazo, reimpressão e MoonKobra */

const STATUS_META = {
  queued:   { color: 'var(--ink-3)',  bg: 'var(--paper-2)',     icon: 'clock' },
  printing: { color: 'var(--accent)', bg: 'var(--accent-wash)', icon: 'play' },
  done:     { color: 'var(--good)',   bg: 'var(--good-wash)',   icon: 'check' },
  failed:   { color: 'var(--danger)', bg: 'var(--danger-wash)', icon: 'x' },
};
const STATUS_ORDER = ['queued', 'printing', 'done', 'failed'];

function StatusBadge({ status, lang }) {
  const meta = STATUS_META[status] || STATUS_META.queued;
  const label = I18N.t(lang || 'pt', 'st_' + status);
  return (
    <span className={'status-badge ' + status} style={{ background: meta.bg, color: meta.color }}>
      <span className="sb-dot" />{label}
    </span>
  );
}

function localDate(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function JobModal({ store, editing, preset, onClose }) {
  const { toast, confirm } = useToast();
  const t = store.t;
  const presetQuote = preset?.quoteId ? store.history.find(q => q.id === preset.quoteId) : null;
  const presetOrder = preset?.order || (presetQuote ? (store.orders || []).find(o => o.quoteId === presetQuote.id) : null);

  const blank = {
    title: presetQuote?.name || (presetOrder ? (presetOrder.model?.value || presetOrder.os) : ''),
    printerId: (presetQuote?.input?.printerId && store.printers.some(p => p.id === presetQuote.input.printerId) ? presetQuote.input.printerId : null) || preset?.printerId || store.printers[0]?.id || '',
    materialId: (presetQuote?.input?.materialId && store.materials.some(m => m.id === presetQuote.input.materialId) ? presetQuote.input.materialId : null) || store.materials[0]?.id || '',
    date: preset?.date || localDate(new Date()),
    dueDate: preset?.dueDate || presetOrder?.deadline || '',
    hours: presetQuote?.result?.hours != null ? +Number(presetQuote.result.hours).toFixed(2) : 4,
    qty: presetQuote?.input?.quantity || presetOrder?.quantity || 1,
    weightG: presetQuote?.result?.weight != null ? +Number(presetQuote.result.weight).toFixed(1) : '',
    status: 'queued',
    notes: presetOrder ? `Pedido ${presetOrder.os}` : '',
    deductStock: true,
    quoteId: preset?.quoteId || '',
    orderId: presetOrder?.id || '',
    moonkobraFileId: presetQuote?.input?.moonkobraFileId || '',
    moonkobraFileName: presetQuote?.input?.gcodeName || '',
  };
  const [f, setF] = useState(editing || blank);
  const [sendingMoon, setSendingMoon] = useState(false);
  const set = (p) => setF(s => ({ ...s, ...p }));

  const mkEnabled = !store.isDemo && !!(store.settings.moonkobra?.enabled && store.settings.moonkobra?.baseUrl);

  const linkQuote = (qid) => {
    if (!qid) { set({ quoteId: '' }); return; }
    const q = store.history.find(x => x.id === qid);
    if (!q) { set({ quoteId: '' }); return; }
    const inp = q.input || {};
    const patch = {
      quoteId: qid,
      title: q.name || f.title,
      moonkobraFileId: inp.moonkobraFileId || f.moonkobraFileId || '',
      moonkobraFileName: inp.gcodeName || f.moonkobraFileName || '',
    };
    if (inp.printerId && store.printers.some(p => p.id === inp.printerId)) patch.printerId = inp.printerId;
    if (inp.materialId && store.materials.some(m => m.id === inp.materialId)) patch.materialId = inp.materialId;
    if (inp.quantity) patch.qty = inp.quantity;
    if (q.result) {
      if (q.result.weight != null) patch.weightG = +Number(q.result.weight).toFixed(1);
      if (q.result.hours != null) patch.hours = +Number(q.result.hours).toFixed(2);
    }
    const linkedOrder = (store.orders || []).find(o => o.quoteId === qid);
    if (linkedOrder) {
      patch.orderId = linkedOrder.id;
      if (linkedOrder.deadline) patch.dueDate = linkedOrder.deadline;
    }
    set(patch);
  };

  const save = () => {
    if (!(f.title || '').trim()) return;
    const clean = {
      ...f,
      title: f.title.trim(),
      hours: Math.max(0.1, Number(f.hours) || 1),
      qty: Math.max(1, Math.round(Number(f.qty) || 1)),
      weightG: f.weightG !== '' && f.weightG != null ? Math.max(0, Number(f.weightG) || 0) : '',
    };
    if (editing) store.updateJob(editing.id, clean);
    else store.addJob(clean);
    onClose();
  };

  const remove = async () => {
    if (!editing) return;
    const ok = await confirm({ title: t('remove'), message: t('confirm_del'), danger: true });
    if (!ok) return;
    store.removeJob(editing.id);
    onClose();
  };

  const reprint = () => {
    if (!editing) return;
    store.addJob({
      ...f,
      id: undefined,
      status: 'queued',
      stockDeducted: false,
      doneAt: null,
      date: localDate(new Date()),
      title: f.title.includes('(reimp.)') ? f.title : `${f.title} (reimp.)`,
    });
    toast.ok('Reimpressão agendada para hoje!');
    onClose();
  };

  const sendToMoon = async () => {
    if (!f.moonkobraFileId) return;
    setSendingMoon(true);
    try {
      let targetJobId = editing?.id;
      const clean = {
        ...f,
        title: (f.title || 'Impressão MoonKobra').trim(),
        hours: Math.max(0.1, Number(f.hours) || 1),
        qty: Math.max(1, Math.round(Number(f.qty) || 1)),
        weightG: f.weightG !== '' && f.weightG != null ? Math.max(0, Number(f.weightG) || 0) : '',
      };
      if (!targetJobId) {
        targetJobId = store.addJob({ ...clean, status: 'printing' });
      }
      const r = await fetch('/api/moonkobra/print', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_id: f.moonkobraFileId, printerId: f.printerId, jobId: targetJobId }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Falha ao iniciar impressão');
      store.updateJob(targetJobId, {
        ...(editing ? clean : {}),
        status: 'printing',
        moonkobraFileId: f.moonkobraFileId,
        ...(d.filename ? { moonkobraFileName: d.filename } : {}),
      });
      toast.ok('Impressão iniciada no MoonKobra!');
      onClose();
    } catch (err) {
      if (!editing && targetJobId) store.removeJob(targetJobId);
      toast.err(err.message);
    } finally {
      setSendingMoon(false);
    }
  };

  return (
    <Modal title={editing ? t('edit') : t('add_job')} onClose={onClose}
      footer={<>
        {editing && <Button variant="danger" icon="trash" onClick={remove}>{t('remove')}</Button>}
        {editing && f.status === 'failed' && <Button variant="ghost" icon="refresh" onClick={reprint}>Reimprimir</Button>}
        {mkEnabled && f.moonkobraFileId && (
          <Button variant="ghost" icon="play" disabled={sendingMoon} onClick={sendToMoon}>
            {sendingMoon ? '...' : t('moonkobra_print')}
          </Button>
        )}
        <span style={{ flex: 1 }} />
        <Button variant="subtle" onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="check" onClick={save} disabled={!(f.title || '').trim()}>{t('save')}</Button>
      </>}>

      <Field label={t('link_part')} hint={store.history.length ? null : t('no_quotes_hint')}>
        <Select value={f.quoteId || ''} onChange={linkQuote}>
          <option value="">{t('link_manual')}</option>
          {store.history.map(q => (
            <option key={q.id} value={q.id}>{q.name} · {q.materialName} · {(q.result?.weight || 0).toFixed(0)}g</option>
          ))}
        </Select>
      </Field>
      {f.quoteId && (() => {
        const q = store.history.find(x => x.id === f.quoteId);
        return q ? <div className="quote-link-chip"><Icon name="doc" /><span>{t('from_quote')}: <b>{q.name}</b> · {store.money(q.result?.unitPrice || 0)}/un</span><button type="button" onClick={() => linkQuote('')} title={t('link_manual')}><Icon name="x" /></button></div> : null;
      })()}

      <Field label={t('job_title')}><TextInput value={f.title} onChange={v => set({ title: v })} placeholder="Ex: 12 chaveiros — cliente João" /></Field>
      <div className="grid grid-2" style={{ gap: 14 }}>
        <Field label={t('printer')}>
          <Select value={f.printerId} onChange={v => set({ printerId: v })}>
            {store.printers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field label={t('material')}>
          <Select value={f.materialId} onChange={v => set({ materialId: v })}>
            {store.materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </Field>
        <Field label={t('job_date')}>
          <div className="control"><input type="date" value={f.date} onChange={e => set({ date: e.target.value })} /></div>
        </Field>
        <Field label="Entrega (prazo)" hint="Prazo do pedido do cliente">
          <div className="control"><input type="date" value={f.dueDate || ''} onChange={e => set({ dueDate: e.target.value })} /></div>
        </Field>
        <Field label={t('est_hours')} hint="por unidade"><NumberInput value={f.hours} min={0.1} step={0.5} onChange={v => set({ hours: v })} affix={t('hours')} /></Field>
        <Field label={t('quantity')}><NumberInput value={f.qty} step={1} min={1} onChange={v => set({ qty: v })} affix="un" /></Field>
        <Field label={t('weight') + ' (' + t('stock').toLowerCase() + ')'}><NumberInput value={f.weightG} min={0} step={1} onChange={v => set({ weightG: v })} affix="g" /></Field>
      </div>
      <Field label={t('status')}>
        <Segmented value={f.status} onChange={v => set({ status: v })} options={STATUS_ORDER.map(s => ({ value: s, label: t('st_' + s) }))} />
      </Field>
      <Switch on={f.deductStock} onChange={v => set({ deductStock: v })} label={t('deduct_stock') + (editing?.stockDeducted ? ' (já baixado)' : '')} />
      <Field label={t('notes')}>
        <div className="control"><input value={f.notes || ''} onChange={e => set({ notes: e.target.value })} /></div>
      </Field>
    </Modal>
  );
}

function ScheduleScreen({ newJobQuoteId, newJobOrder, onClearPreset, onNavigate }) {
  const store = useStore();
  const t = store.t;
  const [start, setStart] = useState(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; });
  const [modal, setModal] = useState(null);
  const [preset, setPreset] = useState(null);
  const [moonLive, setMoonLive] = useState(null);
  const [showCam, setShowCam] = useState(false);

  const WIN = 7;
  const lang = store.settings.lang;
  const todayStr = localDate(new Date());

  useEffect(() => {
    if ((newJobQuoteId && store.history.some(q => q.id === newJobQuoteId)) || newJobOrder) {
      setPreset({ date: todayStr, quoteId: newJobQuoteId, order: newJobOrder });
      setModal('new');
      onClearPreset && onClearPreset();
    }
  }, [newJobQuoteId, newJobOrder]);

  const mkEnabled = !store.isDemo && !!(store.settings.moonkobra?.enabled && store.settings.moonkobra?.baseUrl);
  const mkPrinterId = (store.printers.find(p => p.moonkobraUrl) || store.printers[0])?.id || '';

  useEffect(() => {
    if (!mkEnabled) {
      setMoonLive(null);
      return;
    }
    let alive = true;
    const pull = () => {
      const qs = mkPrinterId ? `?printerId=${encodeURIComponent(mkPrinterId)}` : '';
      fetch('/api/moonkobra/status' + qs)
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (alive && d && d.configured) setMoonLive(d); })
        .catch(() => {});
    };
    pull();
    const iv = setInterval(pull, 15000);
    return () => { alive = false; clearInterval(iv); };
  }, [mkEnabled, mkPrinterId]);

  const days = [];
  for (let i = 0; i < WIN; i++) { const d = new Date(start); d.setDate(start.getDate() + i); days.push(localDate(d)); }

  const cell = {};
  const orphanedJobs = [];
  const printerIdSet = new Set(store.printers.map(p => p.id));
  store.schedule.forEach(j => {
    if (!printerIdSet.has(j.printerId)) {
      orphanedJobs.push(j);
      return;
    }
    const k = j.printerId + '|' + j.date;
    (cell[k] = cell[k] || []).push(j);
  });

  const cellJobs = (pid, ds) => cell[pid + '|' + ds] || [];
  const jobTotalHours = (j) => (Number(j.hours) || 0) * Math.max(1, Number(j.qty) || 1);
  const cellHours = (pid, ds) => cellJobs(pid, ds).reduce((a, j) => a + jobTotalHours(j), 0);

  const counts = STATUS_ORDER.map(s => ({ s, n: store.schedule.filter(j => j.status === s).length }));
  const shift = (n) => { const d = new Date(start); d.setDate(start.getDate() + n); setStart(d); };
  const openNew = (date, printerId) => { setPreset({ date, printerId }); setModal('new'); };
  const wd = (ds) => new Date(ds + 'T00:00').toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en-US', { weekday: 'short' }).replace('.', '');
  const rangeLabel = () => {
    const a = new Date(days[0] + 'T00:00'), b = new Date(days[WIN - 1] + 'T00:00');
    const f = (d) => d.toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en-US', { day: '2-digit', month: 'short' });
    return f(a) + ' — ' + f(b);
  };

  if (store.printers.length === 0) {
    return (
      <div className="page">
        <div className="empty">
          <Icon name="printer" />
          <p style={{ fontWeight: 600, color: 'var(--ink)' }}>{t('no_printer')}</p>
          {onNavigate && (
            <Button variant="primary" icon="plus" style={{ marginTop: 12 }} onClick={() => onNavigate('printers')}>
              {t('add_printer')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="page" style={{ maxWidth: 1180 }}>
      {moonLive && (
        <div className="card card-pad flex between flex-wrap" style={{ marginBottom: 14, gap: 12 }}>
          <div className="flex" style={{ gap: 10, alignItems: 'center' }}>
            <span className={'dp-live ' + (moonLive.online ? 'on' : 'off')} />
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>
                MoonKobra · {moonLive.online
                  ? (moonLive.state?.printerConnected === false ? 'Impressora desconectada' : (moonLive.state?.print_status || moonLive.state?.print_state || moonLive.state?.state || 'Online'))
                  : 'Offline'}
              </div>
              {moonLive.online && moonLive.state && (
                <div className="mono muted" style={{ fontSize: 11 }}>
                  {moonLive.state.filename ? `${moonLive.state.filename} · ` : ''}
                  {(() => {
                    const p = moonLive.state.progressPct ?? moonLive.state.progress;
                    if (p == null) return '';
                    const pct = Number(p) <= 1 && Number(p) > 0 ? Math.round(Number(p) * 100) : Math.round(Number(p));
                    return `${pct}% · `;
                  })()}
                  Bico {Math.round(moonLive.state.nozzle_temp || 0)}°C · Mesa {Math.round(moonLive.state.bed_temp || 0)}°C
                </div>
              )}
            </div>
          </div>
          {moonLive.online && (
            <Button variant="subtle" size="sm" icon="camera" onClick={() => setShowCam(c => !c)}>
              {showCam ? 'Ocultar câmera' : 'Câmera'}
            </Button>
          )}
          {showCam && moonLive.online && (
            <div style={{ width: '100%' }}>
              <img src={'/api/moonkobra/camera/snapshot?ts=' + Math.floor(Date.now() / 5000)} alt="Câmera MoonKobra" style={{ maxHeight: 240, borderRadius: 4, border: '1px solid var(--line)' }} />
            </div>
          )}
        </div>
      )}

      <div className="flex between flex-wrap" style={{ marginBottom: 16, gap: 12 }}>
        <div className="flex" style={{ gap: 10, flexWrap: 'wrap' }}>
          {counts.map(c => (
            <span key={c.s} className="conv-count">
              <span className="cc-dot" style={{ background: (STATUS_META[c.s] || {}).color }} />
              <b>{c.n}</b> {t('st_' + c.s)}
            </span>
          ))}
        </div>
        <div className="flex" style={{ gap: 6 }}>
          <span className="farm-range mono">{rangeLabel()}</span>
          <Button variant="ghost" className="btn btn-ghost btn-icon" onClick={() => shift(-7)} aria-label="Semana anterior"><Icon name="chevL" /></Button>
          <Button variant="ghost" size="sm" onClick={() => { const d = new Date(); d.setHours(0, 0, 0, 0); setStart(d); }}>{t('today')}</Button>
          <Button variant="ghost" className="btn btn-ghost btn-icon" onClick={() => shift(7)} aria-label="Próxima semana"><Icon name="chevR" /></Button>
        </div>
      </div>

      <div className="farm">
        <div className="farm-grid" style={{ '--days': WIN }}>
          <div className="farm-corner">
            <Icon name="layers" />
            <span>{t('farm_lanes')}</span>
          </div>
          {days.map(ds => {
            const isToday = ds === todayStr;
            return (
              <div className={'farm-dayhead' + (isToday ? ' today' : '')} key={ds}>
                <span className="fd-wd">{wd(ds)}</span>
                <span className="fd-num">{String(parseInt(ds.slice(-2), 10)).padStart(2, '0')}</span>
                {isToday && <span className="fd-now">NOW</span>}
              </div>
            );
          })}

          {store.printers.map(p => {
            const dayCap = Math.max(1, Math.min(24, Number(p.hoursPerDay) || 24));
            const load = days.reduce((s, ds) => s + cellHours(p.id, ds), 0);
            const cap = WIN * dayCap;
            const active = store.schedule.some(j => j.printerId === p.id && j.status === 'printing');
            return (
              <React.Fragment key={p.id}>
                <div className={'farm-lane' + (active ? ' on' : '')}>
                  <div className="fl-icon"><Icon name="printer" />{active && <span className="fl-live" />}</div>
                  <div className="fl-main">
                    <div className="fl-name">{p.name}</div>
                    <div className="fl-load">
                      <span className="fl-bar"><span style={{ width: Math.min(100, load / cap * 100) + '%' }} /></span>
                      <span className="fl-h mono">{load.toFixed(0)}h</span>
                    </div>
                  </div>
                </div>
                {days.map(ds => {
                  const jobs = cellJobs(p.id, ds);
                  const used = cellHours(p.id, ds);
                  const over = used > dayCap;
                  const isToday = ds === todayStr;
                  return (
                    <div className={'farm-cell' + (isToday ? ' today' : '') + (jobs.length ? '' : ' is-empty')}
                      key={ds} onClick={() => jobs.length === 0 && openNew(ds, p.id)}>
                      {jobs.map(j => {
                        const mat = store.materials.find(m => m.id === j.materialId);
                        const meta = STATUS_META[j.status] || STATUS_META.queued;
                        const late = j.dueDate && j.date && j.date > j.dueDate && j.status !== 'done';
                        return (
                          <button type="button" key={j.id} className={'farm-job s-' + j.status} style={{ '--pc': meta.color }}
                            onClick={(e) => { e.stopPropagation(); setModal(j); }} title={j.title}>
                            <span className="fj-bar" />
                            <span className="fj-body">
                              <span className="fj-title">
                                {j.title}
                                {j.quoteId && store.history.some(q => q.id === j.quoteId) && <Icon name="doc" className="fj-quote" />}
                              </span>
                              <span className="fj-meta">
                                {jobTotalHours(j).toFixed(1)}h{j.qty > 1 ? ' ·×' + j.qty : ''}
                                {mat ? ' · ' + mat.name.split(' ')[0] : ''}
                                {j.dueDate ? (late ? ' · ATRASADO' : ' · até ' + j.dueDate.slice(8) + '/' + j.dueDate.slice(5, 7)) : ''}
                              </span>
                            </span>
                            <span className="fj-dot" style={{ background: meta.color }} />
                          </button>
                        );
                      })}
                      {jobs.length > 0 ? (
                        <span className={'fc-cap' + (over ? ' over' : '')} title={used.toFixed(1) + 'h / ' + dayCap + 'h'}>
                          <span style={{ width: Math.min(100, used / dayCap * 100) + '%' }} />
                          {over && <em>{t('overbook')}</em>}
                          <button type="button" className="fc-more" onClick={(e) => { e.stopPropagation(); openNew(ds, p.id); }} aria-label={t('add_job')}><Icon name="plus" /></button>
                        </span>
                      ) : (
                        <span className="fc-add"><Icon name="plus" /></span>
                      )}
                    </div>
                  );
                })}
              </React.Fragment>
            );
          })}
        </div>
        <div className="farm-hint mono">{t('sched_hint')}</div>
      </div>

      {orphanedJobs.length > 0 && (
        <div className="card card-pad stack" style={{ marginTop: 14, gap: 8 }}>
          <div className="card-title-mono">Trabalhos sem impressora vinculada ({orphanedJobs.length})</div>
          <div className="flex flex-wrap" style={{ gap: 8 }}>
            {orphanedJobs.map(j => (
              <Button key={j.id} variant="ghost" size="sm" onClick={() => setModal(j)}>
                {j.title} ({j.date})
              </Button>
            ))}
          </div>
        </div>
      )}

      {modal && <JobModal store={store} editing={modal === 'new' ? null : modal} preset={modal === 'new' ? preset : null} onClose={() => setModal(null)} />}
    </div>
  );
}

window.ScheduleScreen = ScheduleScreen;
window.STATUS_META = STATUS_META;
window.StatusBadge = StatusBadge;
