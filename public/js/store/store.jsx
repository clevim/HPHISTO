/* Store — estado global persistido em localStorage + SQLite (via /api/state e /api/orders) */
const { useState, useEffect, useCallback, useRef, useMemo, createContext, useContext } = React;

const STORE_KEY = 'calc3d_v1';
const API = '/api/state';
const IS_DEMO = new URLSearchParams(location.search).get('demo') === '1';
const ADMIN_ONLY_SCREENS = new Set(['finance']);

function normMaterial(m) {
  const src = m || {};
  const spoolWeight = (src.spoolWeight != null && src.spoolWeight !== '' && Number(src.spoolWeight) > 0)
    ? Number(src.spoolWeight) : 1000;
  const spools = (src.spools != null && src.spools !== '' && Number.isFinite(Number(src.spools)))
    ? Math.max(0, Number(src.spools)) : 1;
  const remainingG = (src.remainingG !== '' && src.remainingG != null && Number.isFinite(Number(src.remainingG)))
    ? Math.max(0, Number(src.remainingG)) : spoolWeight * spools;
  const color = src.color || src.colorHex || '#E8A33B';
  return {
    brand: '', colorName: '', notes: '', lowStockG: 200,
    ...src,
    color,
    spoolWeight,
    spools,
    remainingG,
  };
}

function normPrinter(p) {
  const src = p || {};
  return {
    paybackMonths: 24, hoursPerDay: 8, daysPerMonth: 22,
    maintenancePct: 10, failurePct: 15, lifespanYears: 3, dutyCycle: 0.65,
    ...src,
  };
}

function parseState(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const rawSettings = (p.settings && typeof p.settings === 'object' && !Array.isArray(p.settings)) ? p.settings : {};
  return {
    printers: (Array.isArray(p.printers) ? p.printers : APP_DATA.PRINTERS).map(normPrinter),
    materials: (Array.isArray(p.materials) ? p.materials : APP_DATA.MATERIALS).map(normMaterial),
    history: Array.isArray(p.history) ? p.history : [],
    schedule: Array.isArray(p.schedule) ? p.schedule.map(j => ({
      ...j,
      title: j.title || j.name || '',
      hours: j.hours != null ? Number(j.hours) : 1,
    })) : [],
    catalog: Array.isArray(p.catalog) ? p.catalog : [],
    clients: Array.isArray(p.clients) ? p.clients : [],
    expenses: Array.isArray(p.expenses) ? p.expenses : [],
    settings: {
      ...APP_DATA.SETTINGS,
      ...rawSettings,
      moonkobra: { ...APP_DATA.SETTINGS.moonkobra, ...(rawSettings.moonkobra || {}) },
    },
  };
}

function makeDefault() {
  return {
    printers: APP_DATA.PRINTERS,
    materials: APP_DATA.MATERIALS,
    history: [], schedule: [], catalog: [], clients: [], expenses: [],
    settings: { ...APP_DATA.SETTINGS },
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return parseState(JSON.parse(raw)) || makeDefault();
  } catch { /* ignore */ }
  return makeDefault();
}

const StoreCtx = createContext(null);

function StoreProvider({ children }) {
  const toastApi = typeof useToast === 'function' ? useToast() : null;
  const toast = toastApi ? toastApi.toast : null;

  const [state, setState] = useState(() => IS_DEMO ? (parseState(APP_DATA.DEMO_DATA) || makeDefault()) : loadState());
  const [orders, setOrders] = useState(() => IS_DEMO ? (APP_DATA.DEMO_DATA.orders || []) : []);
  const [loading, setLoading] = useState(!IS_DEMO);
  // Conta logada e papel (admin | operador). Enquanto não se sabe o papel, o app
  // esconde o que é só de admin (quem barra de verdade é o servidor).
  const [me, setMe] = useState(() => IS_DEMO ? { id: 0, name: 'Demo', role: 'admin', mode: 'demo' } : null);
  useEffect(() => {
    if (IS_DEMO || me) return;
    let alive = true;
    let tries = 0;
    let timer = null;
    const load = () => {
      fetch('/api/auth/me')
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (!alive) return;
          if (d) setMe(d);
          else if (++tries < 5) timer = setTimeout(load, 1500 * tries);
        })
        .catch(() => { if (alive && ++tries < 5) timer = setTimeout(load, 1500 * tries); });
    };
    load();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [me]);
  const synced = useRef(false);
  const dirtySinceHydrate = useRef(false);
  const pendingSaveRef = useRef(false);
  const skipNextSaveRef = useRef(false);
  const forceQuoteStatusRef = useRef(false);
  const deletedClientIds = useRef([]);
  const saveTimer = useRef(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const fetchOrders = useCallback(() => {
    if (IS_DEMO) return;
    fetch('/api/orders')
      .then(r => (r.ok ? r.json() : null))
      .then(list => {
        if (!Array.isArray(list)) return;
        setOrders(list);
        // Se algum pedido veio com um novo cliente criado no servidor que ainda não está local, puxa /api/clients
        const knownIds = new Set((stateRef.current.clients || []).map(c => c.id));
        const hasUnknownClient = list.some(o => o.clientId && !knownIds.has(o.clientId));
        if (hasUnknownClient) {
          fetch('/api/clients')
            .then(cr => (cr.ok ? cr.json() : null))
            .then(remoteClients => {
              if (!Array.isArray(remoteClients)) return;
              setState(s => {
                const curIds = new Set((s.clients || []).map(c => c.id));
                const missing = remoteClients.filter(c => c && c.id && !curIds.has(c.id));
                if (missing.length === 0) return s;
                return { ...s, clients: [...missing, ...(s.clients || [])] };
              });
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  const hydrateState = useCallback(() => {
    if (IS_DEMO || pendingSaveRef.current || saveTimer.current) return;
    fetch(API)
      .then(r => (r.ok ? r.json() : null))
      .then(remote => {
        if (!remote || pendingSaveRef.current) return;
        const parsed = parseState(remote);
        if (parsed) {
          skipNextSaveRef.current = true;
          setState(parsed);
          synced.current = true;
          dirtySinceHydrate.current = false;
        }
      })
      .catch(() => {});
  }, []);

  const ignoredWarned = useRef(false);
  const flushSave = useCallback((keepalive = false) => {
    if (IS_DEMO || !synced.current || !pendingSaveRef.current) return;
    pendingSaveRef.current = false;
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const delBatch = deletedClientIds.current.splice(0);
    const payload = { ...stateRef.current };
    if (delBatch.length > 0) payload._deletedClientIds = delBatch;
    if (forceQuoteStatusRef.current) {
      payload._forceQuoteStatus = true;
      forceQuoteStatusRef.current = false;
    }
    return fetch(API, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive,
    })
      .then(r => {
        if (!r.ok && delBatch.length > 0) deletedClientIds.current.push(...delBatch);
        if (r.status === 401 && toast) toast.err('Sessão expirada — faça login novamente.');
        else if (!r.ok && toast) toast.err('Erro ao salvar alterações no servidor.');
        else if (r.ok) {
          // O servidor descarta mudanças fora do papel (ex.: operador mexendo em ajustes)
          r.json().then(d => {
            if (d && Array.isArray(d.ignored) && d.ignored.length && toast && !ignoredWarned.current) {
              ignoredWarned.current = true;
              toast.err('Alterações em ajustes/financeiro não foram salvas: só administradores podem mudar isso.');
            }
          }).catch(() => {});
        }
      })
      .catch(() => {
        if (delBatch.length > 0) deletedClientIds.current.push(...delBatch);
        if (!keepalive && toast) toast.err('Sem conexão ao salvar estado.');
      });
  }, [toast]);

  // Hidrata estado do servidor apenas se GET /api/state for bem-sucedido
  useEffect(() => {
    if (IS_DEMO) return;
    let alive = true;
    fetch(API)
      .then(r => (r.ok ? r.json() : null))
      .then(remote => {
        if (!alive || !remote) return;
        const parsed = parseState(remote);
        if (parsed) {
          skipNextSaveRef.current = true;
          setState(parsed);
          synced.current = true;
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    fetchOrders();
    return () => { alive = false; };
  }, [fetchOrders]);

  // Sincroniza pedidos e estado ao voltar para a aba e evita eco entre abas
  useEffect(() => {
    if (IS_DEMO) return;
    const onFocus = () => { fetchOrders(); hydrateState(); };
    const onVis = () => { if (!document.hidden) { fetchOrders(); hydrateState(); } };
    const onPageHide = () => { if (pendingSaveRef.current) flushSave(true); };
    const onStorage = (e) => {
      if (e.key === STORE_KEY && e.newValue) {
        try {
          const parsed = parseState(JSON.parse(e.newValue));
          if (parsed) {
            skipNextSaveRef.current = true;
            setState(parsed);
          }
        } catch { /* ignore */ }
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('storage', onStorage);
    };
  }, [fetchOrders, hydrateState, flushSave]);

  // Atualiza lang no <html> quando idioma muda
  useEffect(() => {
    document.documentElement.lang = state.settings.lang === 'en' ? 'en' : 'pt-BR';
  }, [state.settings.lang]);

  // Persiste estado principal (sem orders) com debounce de 450ms
  useEffect(() => {
    if (IS_DEMO) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* ignore */ }
    if (!synced.current) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    dirtySinceHydrate.current = true;
    pendingSaveRef.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      flushSave(false);
    }, 450);
    return () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
    };
  }, [state, flushSave]);

  const patchOrderServer = useCallback((id, patch, prevOrder) => {
    if (IS_DEMO) return;
    fetch(`/api/orders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
      .then(r => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(res => {
        if (res && res.order) {
          setOrders(arr => arr.map(o => o.id === id ? res.order : o));
        }
      })
      .catch(() => {
        if (prevOrder) setOrders(arr => arr.map(o => o.id === id ? prevOrder : o));
        if (toast) toast.err('Falha ao atualizar pedido no servidor.');
      });
  }, [toast]);

  const api = useMemo(() => ({
    ...state,
    orders,
    loading,
    isDemo: IS_DEMO,
    me,
    isAdmin: !!me && me.role === 'admin',
    // Telas que o operador não acessa (o servidor também bloqueia os dados)
    canAccess: (screenId) => !ADMIN_ONLY_SCREENS.has(screenId) || (!!me && me.role === 'admin'),
    refreshOrders: fetchOrders,
    t: (key, params) => I18N.t(state.settings.lang, key, params),
    money: (v) => I18N.money(v, state.settings),
    curSymbol: () => I18N.curSymbol(state.settings),

    updateSettings: (patch) => setState(s => ({ ...s, settings: { ...s.settings, ...patch } })),

    addNfcFormat: (f) => setState(s => ({
      ...s,
      settings: { ...s.settings, nfcFormats: [...(s.settings.nfcFormats || []), { ...f, id: APP_DATA.uid('fmt_') }] },
    })),
    updateNfcFormat: (id, patch) => setState(s => ({
      ...s,
      settings: { ...s.settings, nfcFormats: (s.settings.nfcFormats || []).map(f => f.id === id ? { ...f, ...patch } : f) },
    })),
    removeNfcFormat: (id) => setState(s => ({
      ...s,
      settings: {
        ...s.settings,
        nfcFormats: (s.settings.nfcFormats || []).filter(f => f.id !== id),
        nfcFormat: s.settings.nfcFormat === id ? 'ace' : s.settings.nfcFormat,
      },
    })),

    addPrinter: (p) => setState(s => ({ ...s, printers: [...s.printers, normPrinter({ ...p, id: APP_DATA.uid('prn_') })] })),
    updatePrinter: (id, patch) => setState(s => ({ ...s, printers: s.printers.map(p => p.id === id ? normPrinter({ ...p, ...patch }) : p) })),
    removePrinter: (id) => setState(s => ({ ...s, printers: s.printers.filter(p => p.id !== id) })),
    duplicatePrinter: (id) => setState(s => {
      const o = s.printers.find(p => p.id === id);
      if (!o) return s;
      const copyLabel = s.settings.lang === 'en' ? ' (copy)' : ' (cópia)';
      return { ...s, printers: [...s.printers, { ...o, id: APP_DATA.uid('prn_'), name: (o.name || 'Printer') + copyLabel }] };
    }),

    addMaterial: (m) => setState(s => ({ ...s, materials: [...s.materials, normMaterial({ ...m, id: APP_DATA.uid('mat_') })] })),
    updateMaterial: (id, patch) => setState(s => ({ ...s, materials: s.materials.map(m => m.id === id ? normMaterial({ ...m, ...patch }) : m) })),
    removeMaterial: (id) => setState(s => ({ ...s, materials: s.materials.filter(m => m.id !== id) })),
    duplicateMaterial: (id) => setState(s => {
      const o = s.materials.find(m => m.id === id);
      if (!o) return s;
      const copyLabel = s.settings.lang === 'en' ? ' (copy)' : ' (cópia)';
      return { ...s, materials: [...s.materials, { ...o, id: APP_DATA.uid('mat_'), name: (o.name || 'Material') + copyLabel }] };
    }),

    saveQuote: (q) => {
      const id = q.id || APP_DATA.uid('q_');
      const publicToken = q.publicToken || APP_DATA.uid('tok_');
      const nowTs = Date.now();
      const saved = {
        ...q,
        id,
        publicToken,
        savedAt: q.savedAt || nowTs,
        updatedAt: nowTs,
        approvedAt: q.status === 'approved' ? (q.approvedAt || nowTs) : (q.approvedAt || null),
        expiresAt: q.expiresAt || (nowTs + 15 * 86400000),
      };
      setState(s => ({ ...s, history: [saved, ...s.history] }));

      if (q.orderId) {
        const linked = orders.find(o => o.id === q.orderId);
        const nextStatus = (!linked || linked.status === 'novo' || linked.status === 'em_analise')
          ? (q.status === 'approved' ? 'aprovado' : q.status === 'sent' ? 'aguardando_aprovacao' : 'orcado')
          : linked.status;
        setOrders(arr => arr.map(o => o.id === q.orderId ? { ...o, quoteId: id, status: nextStatus } : o));
        patchOrderServer(q.orderId, { quoteId: id, status: nextStatus }, linked);
      }
      return saved;
    },

    updateQuote: (id, patch) => {
      const nowTs = Date.now();
      if (patch && Object.prototype.hasOwnProperty.call(patch, 'status')) {
        forceQuoteStatusRef.current = true;
      }
      setState(s => ({
        ...s,
        history: s.history.map(q => {
          if (q.id !== id) return q;
          const next = { ...q, ...patch, updatedAt: nowTs };
          if (patch && patch.status === 'approved' && !next.approvedAt) next.approvedAt = nowTs;
          return next;
        }),
      }));
    },

    removeQuote: (id) => setState(s => ({ ...s, history: s.history.filter(q => q.id !== id) })),

    addJob: (j) => {
      const job = { ...j, id: APP_DATA.uid('job_') };
      setState(s => {
        let materials = s.materials;
        if (job.status === 'done' && job.deductStock && !job.stockDeducted && job.materialId) {
          const grams = (Number(job.weightG) || 0) * Math.max(1, Number(job.qty) || 1);
          if (grams > 0) {
            materials = materials.map(m => {
              if (m.id !== job.materialId) return m;
              const st = APP_DATA.materialStock(m);
              return { ...m, remainingG: Math.max(0, st.remaining - grams) };
            });
            job.stockDeducted = true;
          }
          job.doneAt = job.doneAt || Date.now();
        }
        return { ...s, schedule: [...s.schedule, job], materials };
      });
      return job.id;
    },

    updateJob: (id, patch) => {
      const prevJob = (stateRef.current.schedule || []).find(j => j.id === id);
      const updPatch = { ...patch, updatedAt: Date.now() };
      const nextJob = prevJob ? { ...prevJob, ...updPatch } : null;

      setState(s => {
        let materials = s.materials;
        const schedule = s.schedule.map(j => {
          if (j.id !== id) return j;
          const merged = { ...j, ...updPatch };
          if (merged.status === 'done' && merged.deductStock && !merged.stockDeducted && merged.materialId) {
            const grams = Number(merged.actualGrams) > 0
              ? Number(merged.actualGrams)
              : (Number(merged.weightG) || 0) * Math.max(1, Number(merged.qty) || 1);
            if (grams > 0) {
              materials = materials.map(m => {
                if (m.id !== merged.materialId) return m;
                const st = APP_DATA.materialStock(m);
                return { ...m, remainingG: Math.max(0, st.remaining - grams) };
              });
              merged.stockDeducted = true;
            }
          }
          if (merged.status === 'done' && !merged.doneAt) merged.doneAt = Date.now();
          return merged;
        });
        return { ...s, schedule, materials };
      });

      // Atualiza pedido vinculado sem pular pós-processamento
      if (nextJob && (nextJob.orderId || nextJob.quoteId)) {
        const linked = orders.find(o =>
          (nextJob.orderId && o.id === nextJob.orderId) || (nextJob.quoteId && o.quoteId === nextJob.quoteId)
        );
        if (linked) {
          if (patch.status === 'printing' && ['novo', 'em_analise', 'orcado', 'aguardando_aprovacao', 'aprovado'].includes(linked.status)) {
            setOrders(arr => arr.map(o => o.id === linked.id ? { ...o, status: 'em_producao' } : o));
            patchOrderServer(linked.id, { status: 'em_producao' }, linked);
          } else if (patch.status === 'done' && !['entregue', 'cancelado', 'pronto', 'pos_processamento'].includes(linked.status)) {
            const related = (stateRef.current.schedule || []).map(j => j.id === id ? nextJob : j)
              .filter(j => (nextJob.orderId && j.orderId === nextJob.orderId) || (nextJob.quoteId && j.quoteId === nextJob.quoteId));
            if (related.length === 0 || related.every(j => j.status === 'done')) {
              setOrders(arr => arr.map(o => o.id === linked.id ? { ...o, status: 'pos_processamento' } : o));
              patchOrderServer(linked.id, { status: 'pos_processamento' }, linked);
            }
          }
        }
      }
    },

    removeJob: (id) => setState(s => ({ ...s, schedule: s.schedule.filter(j => j.id !== id) })),

    addExpense: (ex) => {
      const id = APP_DATA.uid('exp_');
      setState(s => ({ ...s, expenses: [{ ...ex, id, createdAt: Date.now() }, ...(s.expenses || [])] }));
      return id;
    },
    removeExpense: (id) => setState(s => ({ ...s, expenses: (s.expenses || []).filter(e => e.id !== id) })),

    addProduct: (pr) => setState(s => ({ ...s, catalog: [{ ...pr, id: APP_DATA.uid('prod_'), createdAt: Date.now() }, ...s.catalog] })),
    updateProduct: (id, patch) => setState(s => ({ ...s, catalog: s.catalog.map(p => p.id === id ? { ...p, ...patch } : p) })),
    removeProduct: (id) => setState(s => ({ ...s, catalog: s.catalog.filter(p => p.id !== id) })),

    addClient: (c) => {
      const id = APP_DATA.uid('cli_');
      setState(s => ({ ...s, clients: [{ ...c, id, createdAt: Date.now() }, ...(s.clients || [])] }));
      return id;
    },
    updateClient: (id, patch) => setState(s => ({ ...s, clients: (s.clients || []).map(c => c.id === id ? { ...c, ...patch } : c) })),
    removeClient: (id) => {
      deletedClientIds.current.push(id);
      setState(s => ({
        ...s,
        clients: (s.clients || []).filter(c => c.id !== id),
        history: s.history.map(q => q.clientId === id ? { ...q, clientId: null } : q),
        schedule: s.schedule.map(j => j.clientId === id ? { ...j, clientId: null } : j),
      }));
      setOrders(arr => arr.map(o => o.clientId === id ? { ...o, clientId: null } : o));
      if (!IS_DEMO) {
        fetch(`/api/clients/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
      }
    },

    // ── pedidos do balcão ──
    markClientOrdersSeen: (clientId) => {
      const unseen = orders.filter(o => o.clientId === clientId && !o.seen);
      if (unseen.length === 0) return;
      setOrders(arr => arr.map(o => (o.clientId === clientId && !o.seen ? { ...o, seen: true } : o)));
      if (!IS_DEMO) {
        unseen.forEach(o => patchOrderServer(o.id, { seen: true }));
      }
    },
    updateOrder: (id, patch) => {
      const prevOrder = orders.find(o => o.id === id);
      setOrders(arr => arr.map(o => o.id === id ? { ...o, ...patch } : o));
      patchOrderServer(id, patch, prevOrder);
    },
    updateOrderPayment: (id, paymentStatus, depositAmount) => {
      const prevOrder = orders.find(o => o.id === id);
      const patch = depositAmount !== undefined ? { paymentStatus, depositAmount } : { paymentStatus };
      setOrders(arr => arr.map(o => o.id === id ? { ...o, ...patch } : o));
      patchOrderServer(id, patch, prevOrder);
    },
    refreshOrders: fetchOrders,
    addDemoOrder: (ord) => setOrders(arr => [ord, ...arr]),
    setOrderStatus: (id, status) => {
      const prevOrder = orders.find(o => o.id === id);
      setOrders(arr => arr.map(o => o.id === id ? { ...o, status } : o));
      patchOrderServer(id, { status }, prevOrder);
    },
    removeOrder: (id) => {
      const prevOrders = orders;
      setOrders(arr => arr.filter(o => o.id !== id));
      if (!IS_DEMO) {
        fetch(`/api/orders/${encodeURIComponent(id)}`, { method: 'DELETE' })
          .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); })
          .catch(() => {
            setOrders(prevOrders);
            if (toast) toast.err('Falha ao excluir pedido.');
          });
      }
    },

    // backup / restauração / apagar tudo
    exportData: () => JSON.stringify({
      __app: 'HFSTO', __v: 2, exportedAt: Date.now(),
      data: {
        printers: state.printers, materials: state.materials, history: state.history,
        schedule: state.schedule, catalog: state.catalog, clients: state.clients || [],
        orders, settings: state.settings,
      },
    }, null, 2),

    importData: async (json, mode) => {
      let obj;
      try { obj = typeof json === 'string' ? JSON.parse(json) : json; } catch { return { ok: false, error: 'parse' }; }
      const d = obj && obj.data ? obj.data : obj;
      if (!d || typeof d !== 'object' || (!Array.isArray(d.materials) && !Array.isArray(d.printers) && !Array.isArray(d.history) && !Array.isArray(d.clients))) {
        return { ok: false, error: 'shape' };
      }
      if (!IS_DEMO) {
        try {
          if (saveTimer.current) {
            clearTimeout(saveTimer.current);
            saveTimer.current = null;
          }
          pendingSaveRef.current = false;
          const qs = mode === 'merge' ? '?mode=merge' : '';
          const r = await fetch(`/api/import${qs}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: d }),
          });
          if (!r.ok) return { ok: false, error: 'server' };
          const stRes = await fetch(API);
          if (stRes.ok) {
            const remote = await stRes.json();
            const parsed = parseState(remote);
            if (parsed) {
              skipNextSaveRef.current = true;
              setState(parsed);
            }
          }
          fetchOrders();
          return { ok: true };
        } catch {
          return { ok: false, error: 'network' };
        }
      }
      setState(s => {
        if (mode === 'merge') {
          const byId = (arrName, normFn) => {
            const cur = s[arrName] || [];
            const inc = Array.isArray(d[arrName]) ? d[arrName] : [];
            const seen = new Set(cur.map(x => x && x.id));
            const merged = [...cur, ...inc.filter(x => x && !seen.has(x.id))];
            return normFn ? merged.map(normFn) : merged;
          };
          return {
            ...s,
            printers: byId('printers', normPrinter),
            materials: byId('materials', normMaterial),
            history: byId('history'),
            schedule: byId('schedule'),
            catalog: byId('catalog'),
            clients: byId('clients'),
            expenses: byId('expenses'),
            settings: { ...s.settings, ...(d.settings && typeof d.settings === 'object' ? d.settings : {}) },
          };
        }
        return {
          ...s,
          printers: (Array.isArray(d.printers) ? d.printers : s.printers).map(normPrinter),
          materials: (Array.isArray(d.materials) ? d.materials : s.materials).map(normMaterial),
          history: Array.isArray(d.history) ? d.history : [],
          schedule: Array.isArray(d.schedule) ? d.schedule : [],
          catalog: Array.isArray(d.catalog) ? d.catalog : [],
          clients: Array.isArray(d.clients) ? d.clients : [],
          expenses: Array.isArray(d.expenses) ? d.expenses : [],
          settings: { ...APP_DATA.SETTINGS, ...(d.settings && typeof d.settings === 'object' ? d.settings : {}) },
        };
      });
      if (IS_DEMO && Array.isArray(d.orders)) {
        setOrders(cur => {
          if (mode === 'merge') {
            const seen = new Set(cur.map(x => x && x.id));
            return [...cur, ...d.orders.filter(x => x && !seen.has(x.id))];
          }
          return d.orders;
        });
      }
      return { ok: true };
    },

    wipeAll: async () => {
      if (IS_DEMO) return;
      const blank = makeDefault();
      pendingSaveRef.current = false;
      synced.current = false;
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      try { localStorage.removeItem(STORE_KEY); } catch { /* ignore */ }
      try {
        await fetch(API, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...blank, _wipeAll: true }),
        });
      } catch { /* ignore */ }
      location.reload();
    },

    consumeMaterial: (id, grams) => {
      const g = Number(grams);
      if (!Number.isFinite(g) || g <= 0) return;
      setState(s => ({
        ...s,
        materials: s.materials.map(m => {
          if (m.id !== id) return m;
          const st = APP_DATA.materialStock(m);
          return { ...m, remainingG: Math.max(0, st.remaining - g) };
        }),
      }));
    },
  }), [state, orders, loading, me, fetchOrders, patchOrderServer, toast]);

  return React.createElement(StoreCtx.Provider, { value: api }, children);
}

function useStore() { return useContext(StoreCtx); }

window.StoreProvider = StoreProvider;
window.useStore = useStore;
