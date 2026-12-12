/* Ajustes do aplicativo — aparência, precificação v2, canais/impostos, Pix, MoonKobra, backup, NFC */

function DeckPanel({ icon, title, code, children }) {
  return (
    <div className="deck">
      <span className="screw tl" /><span className="screw tr" /><span className="screw bl" /><span className="screw br" />
      <div className="deck-head"><Icon name={icon} className="ico" /><h3>{title}</h3>{code && <span className="code">{code}</span>}</div>
      <div className="deck-body">{children}</div>
    </div>
  );
}

function ReadoutField({ label, hint, wide, children }) {
  return (
    <div className={'readout-field' + (wide ? ' rf-wide' : '')}>
      <label>{label}{hint && <span className="rf-hint">{hint}</span>}</label>
      <div className="rf-control">{children}</div>
    </div>
  );
}

function OperatorCard({ store }) {
  const { confirm, toast } = useToast();
  const s = store.settings;
  const en = s.lang === 'en';
  const me = store.isDemo ? null : store.me;
  const [pwModal, setPwModal] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');

  const name = (me?.name || s.contactName || '').trim() || (en ? 'Operator' : 'Operador');
  const initials = (name.split(/\s+/).slice(0, 2).map(w => w[0]).join('') || 'OP').toUpperCase();
  const handle = me?.email || (s.contactWhats ? ('@' + String(s.contactWhats).replace(/[^0-9]/g, '').slice(-6)) : '@hosto-forja');
  const since = me?.created_at ? new Date(me.created_at * 1000).getFullYear() : (s.createdYear || new Date().getFullYear());
  const opId = me?.id ? String(me.id).padStart(4, '0') : 'DEMO';

  const logout = async () => {
    const ok = await confirm({
      title: en ? 'Log out' : 'Sair',
      message: en ? 'End session and return to login?' : 'Encerrar sessão e voltar ao login?',
    });
    if (!ok) return;
    if (window.FX) FX.cling(s.soundOn);
    try { localStorage.removeItem('calc3d_v1'); } catch { /* ignore */ }
    if (navigator.serviceWorker?.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHE' });
    }
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    window.location.replace('Login.html');
  };

  const changePassword = async () => {
    try {
      const r = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: curPw, newPassword: newPw }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Erro ao alterar senha');
      toast.ok('Senha atualizada!');
      setPwModal(false);
      setCurPw(''); setNewPw('');
    } catch (err) {
      toast.err(err.message);
    }
  };

  return (
    <div className="op-card">
      <span className="op-mag" />
      <div className="op-avatar"><span>{initials}</span></div>
      <div className="op-id">
        <div className="op-name">{name}</div>
        <div className="op-handle mono">{handle}</div>
        <div className="op-tags">
          <span className="op-role">{store.isDemo ? 'DEMO' : (store.isAdmin ? (en ? 'ADMIN' : 'ADMINISTRADOR') : (en ? 'OPERATOR' : 'OPERADOR'))}</span>
          <span className="op-session"><i />{store.isDemo ? 'PREVIEW' : (en ? 'ACTIVE SESSION' : 'SESSÃO ATIVA')}</span>
        </div>
      </div>
      <div className="op-meta mono">
        <span>ID #{opId}</span>
        <span>{en ? 'SINCE' : 'DESDE'} {since}</span>
        <span className="op-barcode" aria-hidden="true" />
      </div>
      {!store.isDemo && me?.mode === 'session' && (
        <button type="button" className="op-logout" onClick={() => setPwModal(true)} title="Alterar senha">
          <Icon name="settings" />
          <span>Senha</span>
        </button>
      )}
      {!store.isDemo && (
        <button type="button" className="op-logout" onClick={logout} title={en ? 'Log out' : 'Sair'}>
          <Icon name="x" />
          <span>{en ? 'Log out' : 'Sair'}</span>
        </button>
      )}
      {pwModal && (
        <Modal title="Alterar senha" onClose={() => setPwModal(false)}
          footer={<>
            <Button variant="subtle" onClick={() => setPwModal(false)}>Cancelar</Button>
            <Button variant="primary" icon="check" disabled={newPw.length < 6 || !curPw} onClick={changePassword}>Salvar</Button>
          </>}>
          <Field label="Senha atual"><TextInput type="password" value={curPw} onChange={setCurPw} /></Field>
          <Field label="Nova senha (mín. 6)"><TextInput type="password" value={newPw} onChange={setNewPw} /></Field>
        </Modal>
      )}
    </div>
  );
}

// Usuários do estúdio (só admin): cria, troca o papel, redefine senha e remove.
// admin = tudo · operador = produção, sem financeiro, ajustes, usuários e backups
function UsersPanel({ store }) {
  const { toast, confirm, prompt } = useToast();
  const [users, setUsers] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'operador' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetch('/api/users')
      .then(r => (r.ok ? r.json() : null))
      .then(d => setUsers(Array.isArray(d) ? d : null))
      .catch(() => setUsers(null));
  }, []);
  useEffect(() => { if (!store.isDemo) load(); }, [store.isDemo, load]);

  const api = async (url, opts = {}) => {
    const r = await fetch(url, {
      ...opts,
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Erro');
    return d;
  };

  const add = async () => {
    setBusy(true);
    try {
      await api('/api/users', { method: 'POST', body: JSON.stringify(form) });
      toast.ok(`Usuário ${form.email} criado`);
      setForm({ name: '', email: '', password: '', role: 'operador' });
      load();
    } catch (err) {
      toast.err(err.message);
    } finally {
      setBusy(false);
    }
  };

  const resetPw = async (u) => {
    const pw = await prompt({ title: 'Redefinir senha', label: `Nova senha para ${u.email} (mín. 6)` });
    if (!pw) return;
    try {
      await api(`/api/users/${u.id}/password`, { method: 'POST', body: JSON.stringify({ password: pw }) });
      toast.ok('Senha redefinida — as sessões desse usuário foram encerradas.');
    } catch (err) {
      toast.err(err.message);
    }
  };

  const setRole = async (u, role) => {
    try {
      await api(`/api/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ role }) });
      toast.ok(`${u.email} agora é ${role === 'admin' ? 'administrador' : 'operador'}`);
      load();
    } catch (err) {
      toast.err(err.message);
    }
  };

  const remove = async (u) => {
    const ok = await confirm({ title: 'Remover usuário', message: `Remover ${u.email}? Ele perde o acesso imediatamente.`, danger: true });
    if (!ok) return;
    try {
      await api(`/api/users/${u.id}`, { method: 'DELETE' });
      toast.ok('Usuário removido');
      load();
    } catch (err) {
      toast.err(err.message);
    }
  };

  if (store.isDemo || !users) return null;
  const canAdd = form.email.includes('@') && form.password.length >= 6 && !busy;

  return (
    <DeckPanel icon="settings" title="Usuários" code="CFG·USR">
      <div className="stack" style={{ gap: 6 }}>
        {users.map(u => (
          <div key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0 }}>
              <b>{u.name || u.email}</b>{u.isMe && <span className="mono" style={{ marginLeft: 6, fontSize: 11, color: 'var(--accent)' }}>(você)</span>}
              <div className="mono" style={{ fontSize: 11, color: 'var(--ink-3)' }}>{u.email}</div>
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              {u.isMe
                ? <span className="tag mono">{u.role === 'admin' ? 'Administrador' : 'Operador'}</span>
                : (
                  <div className="segmented" role="group" aria-label={`Papel de ${u.email}`}>
                    <button type="button" className={u.role === 'admin' ? 'on' : ''} onClick={() => u.role !== 'admin' && setRole(u, 'admin')}>Admin</button>
                    <button type="button" className={u.role !== 'admin' ? 'on' : ''} onClick={() => u.role === 'admin' && setRole(u, 'operador')}>Operador</button>
                  </div>
                )}
              {!u.isMe && <Button size="sm" variant="ghost" onClick={() => resetPw(u)}>Redefinir senha</Button>}
              {!u.isMe && <Button size="sm" variant="ghost" icon="x" onClick={() => remove(u)}>Remover</Button>}
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, marginTop: 14, alignItems: 'end' }}>
        <Field label="Nome"><TextInput value={form.name} onChange={v => setForm(f => ({ ...f, name: v }))} /></Field>
        <Field label="E-mail"><TextInput type="email" value={form.email} onChange={v => setForm(f => ({ ...f, email: v }))} /></Field>
        <Field label="Senha inicial"><TextInput type="password" value={form.password} onChange={v => setForm(f => ({ ...f, password: v }))} /></Field>
        <Field label="Papel">
          <Select value={form.role} onChange={v => setForm(f => ({ ...f, role: v }))}>
            <option value="operador">Operador</option>
            <option value="admin">Administrador</option>
          </Select>
        </Field>
        <Button variant="primary" icon="plus" disabled={!canAdd} onClick={add}>Adicionar</Button>
      </div>
      <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, marginTop: 10 }}>
        Operador: pedidos, orçamentos (com custo e lucro de cada peça), agenda, clientes, catálogo,
        impressoras e filamentos. Não acessa a tela Financeiro (despesas e DRE), Ajustes, usuários,
        backups nem as chaves e endereços de integração.
      </div>
    </DeckPanel>
  );
}

function NfcFormatModal({ store, editing, example, onClose }) {
  const t = store.t;
  const tplDefault = '{\n  "type": "{material}",\n  "color": "#{colorHex}",\n  "brand": "{brand}",\n  "min_temp": {extMin},\n  "max_temp": {extMax},\n  "diameter": {diameter},\n  "weight_g": {weightG}\n}';
  const tplExample = '{\n  "name": "{name}",\n  "sku": "{sku}",\n  "material": "{material}",\n  "color_hex": "{colorHex}",\n  "color_rgb": [{colorR}, {colorG}, {colorB}],\n  "extruder": [{extMin}, {extMax}],\n  "bed": [{bedMin}, {bedMax}],\n  "diameter_mm": {diameter},\n  "weight_g": {weightG},\n  "length_m": {lengthM}\n}';
  const [f, setF] = useState(editing || { name: '', template: tplDefault });
  const tplRef = useRef(null);
  const set = (p) => setF(s => ({ ...s, ...p }));
  const save = () => {
    if (!(f.name || '').trim() || !(f.template || '').trim()) return;
    if (editing) store.updateNfcFormat(editing.id, f);
    else store.addNfcFormat(f);
    onClose();
  };

  const insertPlaceholder = (p) => {
    const token = '{' + p + '}';
    const el = tplRef.current;
    const cur = f.template || '';
    if (!el || typeof el.selectionStart !== 'number') {
      set({ template: cur + token });
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = cur.slice(0, start) + token + cur.slice(end);
    set({ template: next });
    setTimeout(() => {
      el.focus();
      el.selectionStart = el.selectionEnd = start + token.length;
    }, 0);
  };

  if (example) {
    return (
      <Modal title={t('nfc_example')} onClose={onClose}
        footer={<>
          <Button variant="subtle" onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" icon="plus" onClick={() => { store.addNfcFormat({ name: 'OpenSpool custom', template: tplExample }); onClose(); }}>{t('nfc_add_fmt')}</Button>
        </>}>
        <div className="nfc-note mono"><Icon name="alert" /><span>{t('nfc_placeholders')}: {NFC.PLACEHOLDERS.map(p => '{' + p + '}').join('  ')}</span></div>
        <Field label={t('nfc_template') + ' (JSON)'}>
          <pre className="nfc-json mono" style={{ maxHeight: 320 }}>{tplExample}</pre>
        </Field>
      </Modal>
    );
  }

  return (
    <Modal title={editing ? t('edit') : t('nfc_add_fmt')} onClose={onClose}
      footer={<><Button variant="subtle" onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="check" onClick={save} disabled={!(f.name || '').trim() || !(f.template || '').trim()}>{t('save')}</Button></>}>
      <Field label={t('nfc_fmt_name')}><TextInput value={f.name} onChange={v => set({ name: v })} placeholder="Ex: Bambu / OpenSpool custom" /></Field>
      <Field label={t('nfc_template')} hint="JSON">
        <textarea ref={tplRef} className="nfc-tpl mono" value={f.template} onChange={e => set({ template: e.target.value })} rows={9} />
      </Field>
      <div className="nfc-ph">
        <span className="card-title-mono">{t('nfc_placeholders')}</span>
        <div className="nfc-ph-list">
          {NFC.PLACEHOLDERS.map(p => (
            <button type="button" key={p} className="tag" onClick={() => insertPlaceholder(p)}>{'{' + p + '}'}</button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

function SettingsScreen() {
  const store = useStore();
  const { toast, confirm } = useToast();
  const t = store.t;
  const s = store.settings;
  const up = store.updateSettings;
  const [fmtModal, setFmtModal] = useState(null);
  const [flash, setFlash] = useState(null);
  const [backupFlash, setBackupFlash] = useState(null);
  const [mkTesting, setMkTesting] = useState(false);
  const [mkStatus, setMkStatus] = useState(null);
  const [notifyTesting, setNotifyTesting] = useState(false);
  const [newCoupon, setNewCoupon] = useState({ code: '', kind: 'pct', value: 10 });
  const [newChannel, setNewChannel] = useState({ name: '', threshold: 0, pctLow: 0, fixedLow: 0, pct: 0, fixed: 0 });
  const [newTax, setNewTax] = useState({ name: '', pct: 0 });
  const [newDisc, setNewDisc] = useState({ minQty: 10, pct: 5 });

  const mk = s.moonkobra || { enabled: false, baseUrl: '', apiKey: '', webhookSecret: '', publicCamera: false };
  const upMk = (patch) => up({ moonkobra: { ...mk, ...patch } });

  const testNotify = async () => {
    if (store.isDemo) { toast.info('Teste de webhook indisponível no modo demo.'); return; }
    setNotifyTesting(true);
    try {
      const r = await fetch('/api/notify/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: s.notifyWebhookUrl || '' }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.error || 'Falha ao enviar alerta');
      toast.ok('Alerta de teste enviado!');
    } catch (err) {
      toast.err(err.message);
    } finally {
      setNotifyTesting(false);
    }
  };

  const testMoonKobra = async () => {
    setMkTesting(true);
    setMkStatus(null);
    try {
      const r = await fetch('/api/moonkobra/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: mk.baseUrl, apiKey: mk.apiKey }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Erro ao conectar');
      setMkStatus({ ok: true, msg: `Conectado! ${(d.printers || []).length} impressora(s) encontrada(s).` });
      toast.ok('MoonKobra conectado!');
    } catch (err) {
      setMkStatus({ ok: false, msg: err.message });
      toast.err(err.message);
    } finally {
      setMkTesting(false);
    }
  };

  const genWebhookSecret = () => {
    const arr = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(arr);
    else for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    const sec = 'mk_' + Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
    upMk({ webhookSecret: sec });
  };

  const exportBackup = () => {
    const json = store.exportData();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const d = new Date();
    a.href = url; a.download = `hfsto-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (window.FX) FX.cling(store.settings.soundOn);
  };

  const importBackup = (mode) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => {
      const file = inp.files && inp.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = async (e) => {
        const res = await store.importData(e.target.result, mode);
        setBackupFlash({ ok: !!res.ok, msg: res.ok ? t('backup_ok') : t('backup_err') });
        setTimeout(() => setBackupFlash(null), 2800);
      };
      reader.readAsText(file);
    };
    inp.click();
  };

  const wipeAll = async () => {
    if (store.isDemo) {
      toast.info('Desabilitado no modo demonstração.');
      return;
    }
    const ok = await confirm({ title: t('wipe_all'), message: t('wipe_confirm'), danger: true });
    if (!ok) return;
    await store.wipeAll();
  };

  const importFmt = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => {
      const file = inp.files && inp.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const obj = JSON.parse(e.target.result);
          if (obj.template && obj.name) { store.addNfcFormat({ name: obj.name, template: obj.template }); setFlash({ ok: true, msg: t('nfc_imported') }); }
          else { store.addNfcFormat({ name: file.name.replace(/\.json$/i, ''), template: JSON.stringify(obj, null, 2) }); setFlash({ ok: true, msg: t('nfc_imported') }); }
        } catch {
          setFlash({ ok: false, msg: t('nfc_import_err') });
        }
        setTimeout(() => setFlash(null), 2400);
      };
      reader.readAsText(file);
    };
    inp.click();
  };

  const addCoupon = () => {
    const code = (newCoupon.code || '').trim().toUpperCase();
    if (!code) return;
    const list = Array.isArray(s.coupons) ? s.coupons : [];
    up({ coupons: [...list.filter(c => c.code !== code), { code, kind: newCoupon.kind, value: Number(newCoupon.value) || 0, active: true }] });
    setNewCoupon({ code: '', kind: 'pct', value: 10 });
    toast.ok(`Cupom ${code} salvo!`);
  };

  const webhookUrl = mk.webhookSecret
    ? `${window.location.origin}/api/integrations/moonkobra/webhook?secret=${encodeURIComponent(mk.webhookSecret)}`
    : '';

  if (!store.isAdmin) {
    return (
      <div className="page page-narrow stack" style={{ gap: 18 }}>
        <OperatorCard store={store} />
        <div className="empty"><Icon name="settings" /><p>{store.me ? 'As configurações do estúdio ficam com os administradores.' : 'Carregando permissões…'}</p></div>
      </div>
    );
  }

  return (
    <div className="page page-narrow stack" style={{ gap: 18 }}>
      <OperatorCard store={store} />
      <UsersPanel store={store} />

      <DeckPanel icon="settings" title={t('sec_business')} code="CFG·01">
        <div className="readout-field">
          <label>{t('language')}</label>
          <div className="seg-phys">
            <button type="button" className={s.lang === 'pt' ? 'on' : ''} onClick={() => up({ lang: 'pt' })}>PT</button>
            <button type="button" className={s.lang === 'en' ? 'on' : ''} onClick={() => up({ lang: 'en' })}>EN</button>
          </div>
        </div>
        <div className="readout-field">
          <label>{t('currency')}</label>
          <div className="seg-phys">
            {Object.keys(I18N.CURRENCIES).map(c => (
              <button type="button" key={c} className={s.currency === c ? 'on' : ''} onClick={() => up({ currency: c })}>{I18N.CURRENCIES[c].symbol}</button>
            ))}
          </div>
        </div>
      </DeckPanel>

      <DeckPanel icon="cube" title={t('sec_appearance')} code="CFG·02">
        <div className="readout-field" style={{ alignItems: 'flex-start' }}>
          <label>{t('main_color')}</label>
          <div className="accent-picker">
            {APP_DATA.ACCENT_SWATCHES.map(sw => (
              <button type="button" key={sw.hex} className={'accent-sw' + (String(s.accent).toLowerCase() === sw.hex.toLowerCase() ? ' on' : '')}
                style={{ '--sw': sw.hex }} title={sw.name} onClick={() => up({ accent: sw.hex })}>
                {String(s.accent).toLowerCase() === sw.hex.toLowerCase() && <Icon name="check" />}
              </button>
            ))}
            <label className="accent-custom" title={t('custom_color')}>
              <input type="color" value={s.accent} onChange={e => up({ accent: e.target.value })} />
              <Icon name="edit" />
            </label>
          </div>
        </div>
        <div className="readout-field">
          <label>{t('theme')}</label>
          <div className="seg-phys">
            {['console', 'blueprint', 'paper'].map(th => (
              <button key={th} type="button" className={s.theme === th ? 'on' : ''} onClick={() => {
                const defs = { console: '#E8A33B', blueprint: '#38B6E8', paper: '#C85A2B' };
                const isDef = !s.accent || Object.values(defs).some(h => h.toLowerCase() === String(s.accent).toLowerCase());
                up(isDef ? { theme: th, accent: defs[th] } : { theme: th });
              }}>{t('theme_' + th)}</button>
            ))}
          </div>
        </div>
        <div className="accent-preview">
          <span className="ap-chip" style={{ background: 'var(--accent)' }} />
          <span className="ap-chip soft" style={{ background: 'var(--accent-wash)' }} />
          <span className="ap-bar"><span style={{ width: '64%' }} /></span>
          <span className="ap-tag">{t('preview')}</span>
        </div>
      </DeckPanel>

      <DeckPanel icon="coins" title={t('sec_pricing')} code="CFG·03">
        <div className="flex" style={{ gap: 26, alignItems: 'center', flexWrap: 'wrap' }}>
          <Knob
            value={Math.min(s.pricingMode === 'margin' ? 90 : 300, Number(s.defaultMargin) || 0)}
            min={0}
            max={s.pricingMode === 'margin' ? 90 : 300}
            step={5}
            size={136}
            unit=""
            label={s.pricingMode === 'margin' ? 'Margem padrão' : t('default_margin')}
            format={(x) => x + '%'}
            onChange={v => up({ defaultMargin: v })}
          />
          <div className="grow" style={{ minWidth: 200 }}>
            <div className="muted" style={{ fontSize: 11, marginBottom: 10 }}>{t('pricing_hint')}</div>
            <div className="flex flex-wrap" style={{ gap: 6, marginBottom: 14 }}>
              {(s.pricingMode === 'margin' ? [20, 35, 50, 65, 80] : [50, 80, 100, 150, 200]).map(p => (
                <button type="button" key={p} className={'tag' + (Number(s.defaultMargin) === p ? ' accent' : '')} style={{ cursor: 'pointer' }} onClick={() => up({ defaultMargin: p })}>{p}%</button>
              ))}
            </div>
            <ReadoutField label="Preço mínimo unitário">
              <NumberInput value={s.minPrice} min={0} step={1} onChange={v => up({ minPrice: v })} affixLeft={store.curSymbol()} />
            </ReadoutField>
            <ReadoutField label="Pedido mínimo (sem frete)">
              <NumberInput value={s.minOrderTotal} min={0} step={5} onChange={v => up({ minOrderTotal: v })} affixLeft={store.curSymbol()} />
            </ReadoutField>
            <ReadoutField label="Arredondamento">
              <Select value={s.rounding || 'none'} onChange={v => up({ rounding: v })}>
                <option value="none">Exato (centavos)</option>
                <option value="90">Terminado em ,90</option>
                <option value="1">Inteiro (R$ 1)</option>
                <option value="5">Múltiplos de 5</option>
              </Select>
            </ReadoutField>
          </div>
        </div>
        <div className="readout-field">
          <label>Modo de capital da máquina</label>
          <div className="seg-phys">
            <button type="button" className={(s.capitalMode || 'depreciation') === 'depreciation' ? 'on' : ''} onClick={() => up({ capitalMode: 'depreciation' })}>Depreciação</button>
            <button type="button" className={s.capitalMode === 'payback' ? 'on' : ''} onClick={() => up({ capitalMode: 'payback' })}>Payback</button>
          </div>
        </div>
        <div className="readout-field">
          <label>Regra de lucro</label>
          <div className="seg-phys">
            <button type="button" className={(s.pricingMode || 'markup') === 'markup' ? 'on' : ''} onClick={() => up({ pricingMode: 'markup' })}>Markup s/ custo</button>
            <button type="button" className={s.pricingMode === 'margin' ? 'on' : ''} onClick={() => up({ pricingMode: 'margin', defaultMargin: Math.min(85, Number(s.defaultMargin) || 40) })}>Margem s/ venda</button>
          </div>
        </div>
        <div className="muted" style={{ fontSize: 11, lineHeight: 1.5, padding: '2px 0 6px' }}>
          {s.pricingMode === 'margin'
            ? 'Margem s/ venda: o lucro é essa % do preço final, já descontadas taxa do canal e imposto. 30% de margem = R$ 30 de lucro a cada R$ 100 vendidos.'
            : 'Markup s/ custo: o lucro líquido é essa % sobre o custo da peça. Taxas do canal e imposto são somados por cima.'}
        </div>
        <ReadoutField wide label="Cupons promocionais">
          <div className="stack" style={{ gap: 8 }}>
            <div className="flex flex-wrap" style={{ gap: 6 }}>
              {(s.coupons || []).map(c => (
                <span key={c.code} className="tag mono">
                  {c.code} ({c.kind === 'pct' ? c.value + '%' : store.money(c.value)})
                  <button type="button" onClick={() => up({ coupons: (s.coupons || []).filter(x => x.code !== c.code) })} style={{ marginLeft: 4 }}>×</button>
                </span>
              ))}
            </div>
            <div className="rf-addrow">
              <TextInput value={newCoupon.code} onChange={v => setNewCoupon(c => ({ ...c, code: v }))} placeholder="CODIGO10" mono />
              <Select value={newCoupon.kind} onChange={v => setNewCoupon(c => ({ ...c, kind: v }))}>
                <option value="pct">%</option>
                <option value="value">{store.curSymbol()}</option>
              </Select>
              <NumberInput value={newCoupon.value} min={1} max={newCoupon.kind === 'pct' ? 90 : undefined} step={5} onChange={v => setNewCoupon(c => ({ ...c, value: v }))} affix={newCoupon.kind === 'pct' ? '%' : store.curSymbol()} />
              <Button variant="ghost" size="sm" icon="plus" onClick={addCoupon}>Add</Button>
            </div>
          </div>
        </ReadoutField>
        <ReadoutField label="Urgência (%)" hint="adicional quando marcado"><NumberInput value={s.urgencyPct ?? 30} min={0} max={200} step={5} onChange={v => up({ urgencyPct: v })} affix="%" /></ReadoutField>
        <ReadoutField label="Embalagem padrão"><NumberInput value={s.defaultPackaging ?? 0} min={0} step={1} onChange={v => up({ defaultPackaging: v })} affixLeft={store.curSymbol()} /></ReadoutField>
        <ReadoutField wide label="Descontos por lote">
          <div className="stack" style={{ gap: 6 }}>
            <div className="flex flex-wrap" style={{ gap: 6 }}>
              {(s.qtyDiscounts || []).map((qd, i) => (
                <span key={i} className="tag mono">
                  {qd.minQty}+ un → {qd.pct}%
                  <button type="button" onClick={() => up({ qtyDiscounts: (s.qtyDiscounts || []).filter((_, idx) => idx !== i) })} style={{ marginLeft: 4 }}>×</button>
                </span>
              ))}
            </div>
            <div className="rf-addrow">
              <NumberInput value={newDisc.minQty} min={2} step={5} onChange={v => setNewDisc(d => ({ ...d, minQty: v }))} affix="un" />
              <NumberInput value={newDisc.pct} min={1} max={90} step={1} onChange={v => setNewDisc(d => ({ ...d, pct: v }))} affix="%" />
              <Button variant="ghost" size="sm" icon="plus" onClick={() => {
                const mq = Math.max(2, Number(newDisc.minQty) || 0), pc = Math.max(0, Math.min(90, Number(newDisc.pct) || 0));
                if (!pc) return;
                up({ qtyDiscounts: [...(s.qtyDiscounts || []).filter(x => Number(x.minQty) !== mq), { minQty: mq, pct: pc }].sort((a, b) => a.minQty - b.minQty) });
              }}>Add</Button>
            </div>
          </div>
        </ReadoutField>
        <ReadoutField wide label="Canais de venda">
          <div className="stack" style={{ gap: 6 }}>
            <div className="flex flex-wrap" style={{ gap: 6 }}>
              {(s.channels || []).map((ch, idx) => (
                <span key={ch.id || idx} className="tag mono">
                  {ch.name} ({ch.pct}%{ch.fixed ? ` + ${store.money(ch.fixed)}` : ''}{ch.threshold ? ` · <${ch.threshold}: ${ch.pctLow}%` : ''})
                  <button type="button" onClick={() => up({ channels: (s.channels || []).filter((_, i) => i !== idx) })} style={{ marginLeft: 4 }}>×</button>
                </span>
              ))}
            </div>
            <div className="rf-addrow">
              <TextInput value={newChannel.name} onChange={v => setNewChannel(c => ({ ...c, name: v }))} placeholder="Nome do canal" />
              <NumberInput value={newChannel.pct} min={0} max={90} step={0.5} onChange={v => setNewChannel(c => ({ ...c, pct: v }))} affix="% taxa" />
              <NumberInput value={newChannel.fixed} min={0} step={0.5} onChange={v => setNewChannel(c => ({ ...c, fixed: v }))} affixLeft={store.curSymbol()} />
              <NumberInput value={newChannel.threshold} min={0} step={5} onChange={v => setNewChannel(c => ({ ...c, threshold: v }))} affix="faixa" />
              <NumberInput value={newChannel.pctLow} min={0} max={90} step={0.5} onChange={v => setNewChannel(c => ({ ...c, pctLow: v }))} affix="% bx" />
              <Button variant="ghost" size="sm" icon="plus" onClick={() => {
                if (!newChannel.name.trim()) return;
                up({
                  channels: [...(s.channels || []), {
                    id: APP_DATA.uid('ch_'),
                    name: newChannel.name.trim(),
                    threshold: Number(newChannel.threshold) || 0,
                    pctLow: Number(newChannel.pctLow) || 0,
                    fixedLow: Number(newChannel.fixedLow) || 0,
                    pct: Number(newChannel.pct) || 0,
                    fixed: Number(newChannel.fixed) || 0,
                  }],
                });
                setNewChannel({ name: '', threshold: 0, pctLow: 0, fixedLow: 0, pct: 0, fixed: 0 });
              }}>Canal</Button>
            </div>
          </div>
        </ReadoutField>
        <ReadoutField wide label="Regimes tributários (NF)">
          <div className="stack" style={{ gap: 6 }}>
            <div className="flex flex-wrap" style={{ gap: 6 }}>
              {(s.taxes || []).map((tx, idx) => (
                <span key={tx.id || idx} className="tag mono">
                  {tx.name} ({tx.pct}%)
                  <button type="button" onClick={() => up({ taxes: (s.taxes || []).filter((_, i) => i !== idx) })} style={{ marginLeft: 4 }}>×</button>
                </span>
              ))}
            </div>
            <div className="rf-addrow">
              <TextInput value={newTax.name} onChange={v => setNewTax(x => ({ ...x, name: v }))} placeholder="Ex: Simples 6%" />
              <NumberInput value={newTax.pct} min={0} max={50} step={0.5} onChange={v => setNewTax(x => ({ ...x, pct: v }))} affix="%" />
              <Button variant="ghost" size="sm" icon="plus" onClick={() => {
                if (!newTax.name.trim()) return;
                up({ taxes: [...(s.taxes || []), { id: APP_DATA.uid('tax_'), name: newTax.name.trim(), pct: Number(newTax.pct) || 0 }] });
                setNewTax({ name: '', pct: 0 });
              }}>Imposto</Button>
            </div>
          </div>
        </ReadoutField>
      </DeckPanel>

      <DeckPanel icon="bolt" title={t('sec_costs')} code="CFG·04">
        <ReadoutField label={t('energy_tariff')}><NumberInput value={s.energyTariff} min={0} step={0.05} onChange={v => up({ energyTariff: v })} affixLeft={store.curSymbol()} affix="/kWh" /></ReadoutField>
        <ReadoutField label={t('labor_rate')}><NumberInput value={s.laborRate} min={0} step={5} onChange={v => up({ laborRate: v })} affixLeft={store.curSymbol()} affix="/h" /></ReadoutField>
        <ReadoutField label="Setup por pedido (min)" hint="rateado pela qtd"><NumberInput value={s.prepMinutes} min={0} step={5} onChange={v => up({ prepMinutes: v })} affix="min" /></ReadoutField>
        <ReadoutField label="Pós-processo / peça (min)"><NumberInput value={s.postMinutes} min={0} step={5} onChange={v => up({ postMinutes: v })} affix="min" /></ReadoutField>
        <ReadoutField label={t('finishing_pct')} hint={t('finishing_hint')}><NumberInput value={s.finishingPct} min={0} step={1} onChange={v => up({ finishingPct: v })} affix="%" /></ReadoutField>
        <ReadoutField label={t('monthly_overhead')}><NumberInput value={s.monthlyOverhead} min={0} step={50} onChange={v => up({ monthlyOverhead: v })} affixLeft={store.curSymbol()} /></ReadoutField>
        {s.monthlyOverhead > 0 && <ReadoutField label={t('overhead_hours')}><NumberInput value={s.overheadHoursMonth} min={1} step={10} onChange={v => up({ overheadHoursMonth: v })} affix="h" /></ReadoutField>}
      </DeckPanel>

      <DeckPanel icon="tag" title={t('sec_tiers')} code="CFG·05">
        <ReadoutField label={t('tier_retail')}><NumberInput value={s.tierRetail} min={0} step={5} onChange={v => up({ tierRetail: v })} affix="%" /></ReadoutField>
        <ReadoutField label={t('tier_wholesale')}><NumberInput value={s.tierWholesale} min={0} step={5} onChange={v => up({ tierWholesale: v })} affix="%" /></ReadoutField>
        <ReadoutField label={t('tier_reseller')}><NumberInput value={s.tierReseller} min={0} step={5} onChange={v => up({ tierReseller: v })} affix="%" /></ReadoutField>
      </DeckPanel>

      <DeckPanel icon="doc" title={t('sec_contact')} code="CFG·06">
        <ReadoutField label={t('contact_name')}><TextInput value={s.contactName} onChange={v => up({ contactName: v })} placeholder="Ex: Studio Forja 3D" /></ReadoutField>
        <ReadoutField label={t('contact_whats')}><TextInput value={s.contactWhats} onChange={v => up({ contactWhats: String(v).replace(/[^0-9]/g, '') })} placeholder="5511999999999" /></ReadoutField>
        <ReadoutField label="Chave Pix"><TextInput value={s.pixKey} onChange={v => up({ pixKey: v })} placeholder="CPF, CNPJ, e-mail ou aleatória" mono /></ReadoutField>
        <ReadoutField label="Favorecido Pix"><TextInput value={s.pixName} onChange={v => up({ pixName: v })} placeholder="Nome exibido ao cliente" /></ReadoutField>
        <ReadoutField label="Cidade Pix (BR Code)"><TextInput value={s.pixCity ?? 'SAO PAULO'} onChange={v => up({ pixCity: v })} placeholder="SAO PAULO" /></ReadoutField>
        <ReadoutField label="Sinal Pix padrão (%)" hint="0 = valor total no QR"><NumberInput value={s.pixDepositPct ?? 0} min={0} max={100} step={5} onChange={v => up({ pixDepositPct: v })} affix="%" /></ReadoutField>
        <div className="readout-field">
          <label>Exibir faixa estimativa em /pedido</label>
          <div className="seg-phys">
            <button type="button" className={s.publicEstimate ? 'on' : ''} onClick={() => up({ publicEstimate: true })}>ON</button>
            <button type="button" className={!s.publicEstimate ? 'on' : ''} onClick={() => up({ publicEstimate: false })}>OFF</button>
          </div>
        </div>
        <ReadoutField wide label="Webhook de alertas" hint="Discord, ntfy.sh ou telegram://token@chatId">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, alignItems: 'center' }}>
            <TextInput value={s.notifyWebhookUrl || ''} onChange={v => up({ notifyWebhookUrl: v })} placeholder="https://discord.com/api/webhooks/..." mono />
            <Button variant="subtle" size="sm" icon="bolt" disabled={notifyTesting || !(s.notifyWebhookUrl || '').trim()} onClick={testNotify}>
              {notifyTesting ? 'Enviando...' : 'Testar alerta'}
            </Button>
          </div>
        </ReadoutField>
      </DeckPanel>

      <DeckPanel icon="printer" title={t('moonkobra_title')} code="CFG·MK">
        <div className="readout-field">
          <label>Ativar integração MoonKobra</label>
          <div className="seg-phys">
            <button type="button" className={mk.enabled ? 'on' : ''} onClick={() => upMk({ enabled: true })}>ON</button>
            <button type="button" className={!mk.enabled ? 'on' : ''} onClick={() => upMk({ enabled: false })}>OFF</button>
          </div>
        </div>
        <div className="readout-field">
          <label>Câmera pública em /acompanhar/:os (só em produção)</label>
          <div className="seg-phys">
            <button type="button" className={mk.publicCamera ? 'on' : ''} onClick={() => upMk({ publicCamera: true })}>ON</button>
            <button type="button" className={!mk.publicCamera ? 'on' : ''} onClick={() => upMk({ publicCamera: false })}>OFF</button>
          </div>
        </div>
        <ReadoutField label="URL do MoonKobra"><TextInput value={mk.baseUrl} onChange={v => upMk({ baseUrl: v })} placeholder="http://192.168.1.50:7125" mono /></ReadoutField>
        <ReadoutField label="X-Api-Key"><TextInput value={mk.apiKey} onChange={v => upMk({ apiKey: v })} placeholder="Chave em MoonKobra → Config → API" mono /></ReadoutField>
        <div className="flex flex-wrap" style={{ gap: 8 }}>
          <Button variant="ghost" icon="bolt" disabled={mkTesting || !mk.baseUrl} onClick={testMoonKobra}>
            {mkTesting ? 'Testando...' : 'Testar conexão'}
          </Button>
          <Button variant="subtle" icon="refresh" onClick={genWebhookSecret}>Gerar secret de webhook</Button>
        </div>
        {mkStatus && (
          <div className={mkStatus.ok ? 'flash-ok' : 'flash-err'} style={{ marginBottom: 0 }}>
            <Icon name={mkStatus.ok ? 'check' : 'alert'} /> {mkStatus.msg}
          </div>
        )}
        {webhookUrl && (
          <div className="stack" style={{ gap: 6 }}>
            <div className="muted mono" style={{ fontSize: 10.5 }}>Webhook p/ eventos do MoonKobra:</div>
            <div className="flex" style={{ gap: 6 }}>
              <input readOnly className="mono" value={webhookUrl} style={{ flex: 1, fontSize: 11, padding: '6px 8px', background: 'var(--paper)', border: '1px solid var(--line)', borderRadius: 4, color: 'var(--ink-2)' }} />
              <Button variant="subtle" size="sm" icon="copy" onClick={async () => {
                try {
                  if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(webhookUrl);
                  else {
                    const ta = document.createElement('textarea');
                    ta.value = webhookUrl;
                    document.body.appendChild(ta); ta.select();
                    document.execCommand('copy');
                    ta.remove();
                  }
                  toast.ok('URL copiada!');
                } catch {
                  toast.info(webhookUrl);
                }
              }}>Copiar</Button>
            </div>
          </div>
        )}
      </DeckPanel>

      <DeckPanel icon="volume" title={t('sec_sound')} code="CFG·07">
        <div className="readout-field">
          <label>{t('sound_on')}</label>
          <div className="seg-phys">
            <button type="button" className={s.soundOn ? 'on' : ''} onClick={() => { up({ soundOn: true }); if (window.FX) FX.cling(true); }}>ON</button>
            <button type="button" className={!s.soundOn ? 'on' : ''} onClick={() => up({ soundOn: false })}>OFF</button>
          </div>
        </div>
        <div className="readout-field">
          <label>{t('forge_bar_s')}</label>
          <div className="seg-phys">
            <button type="button" className={s.forgeBar ? 'on' : ''} onClick={() => up({ forgeBar: true })}>ON</button>
            <button type="button" className={!s.forgeBar ? 'on' : ''} onClick={() => up({ forgeBar: false })}>OFF</button>
          </div>
        </div>
      </DeckPanel>

      <DeckPanel icon="nfc" title={t('sec_nfc')} code="CFG·08">
        <div className="readout-field">
          <label>{t('nfc_enabled')}</label>
          <div className="seg-phys">
            <button type="button" className={s.nfcEnabled !== false ? 'on' : ''} onClick={() => up({ nfcEnabled: true })}>ON</button>
            <button type="button" className={s.nfcEnabled === false ? 'on' : ''} onClick={() => up({ nfcEnabled: false })}>OFF</button>
          </div>
        </div>
        {s.nfcEnabled !== false && <>
          <ReadoutField label={t('nfc_default_fmt')}>
            <Select value={s.nfcFormat || 'ace'} onChange={v => up({ nfcFormat: v })}>
              {NFC.allFormats(s.nfcFormats).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
            </Select>
          </ReadoutField>
          <div className="nfc-fmt-list">
            {(s.nfcFormats || []).length === 0 && <div className="muted mono" style={{ fontSize: 11 }}>{t('nfc_no_custom')}</div>}
            {(s.nfcFormats || []).map(f => (
              <div className="nfc-fmt-row" key={f.id}>
                <Icon name="nfc" />
                <span className="grow">{f.name}</span>
                <button type="button" onClick={() => setFmtModal(f)} title={t('edit')}><Icon name="edit" /></button>
                <button type="button" className="danger" onClick={async () => {
                  if (await confirm({ title: t('remove'), message: t('confirm_del'), danger: true })) store.removeNfcFormat(f.id);
                }} title={t('remove')}><Icon name="trash" /></button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap" style={{ gap: 8 }}>
            <Button variant="ghost" icon="plus" onClick={() => setFmtModal('new')}>{t('nfc_add_fmt')}</Button>
            <Button variant="ghost" icon="upload" onClick={importFmt}>{t('nfc_import_fmt')}</Button>
            <Button variant="subtle" icon="file" onClick={() => setFmtModal('example')}>{t('nfc_view_example')}</Button>
          </div>
          {flash && (
            <div className={flash.ok ? 'flash-ok' : 'flash-err'} style={{ marginBottom: 0 }}>
              <Icon name={flash.ok ? 'check' : 'alert'} /> {flash.msg}
            </div>
          )}
        </>}
      </DeckPanel>

      <DeckPanel icon="save" title={t('sec_backup')} code="CFG·09">
        <div className="muted mono" style={{ fontSize: 11 }}>{t('backup_hint')}</div>
        <div className="flex flex-wrap" style={{ gap: 8 }}>
          <Button variant="primary" icon="download2" onClick={exportBackup}>{t('backup_export')}</Button>
          <Button variant="ghost" icon="upload" onClick={() => importBackup('replace')}>{t('backup_import')} · {t('backup_replace')}</Button>
          <Button variant="ghost" icon="plus" onClick={() => importBackup('merge')}>{t('backup_import')} · {t('backup_merge')}</Button>
        </div>
        {backupFlash && (
          <div className={backupFlash.ok ? 'flash-ok' : 'flash-err'} style={{ marginBottom: 0 }}>
            <Icon name={backupFlash.ok ? 'check' : 'alert'} /> {backupFlash.msg}
          </div>
        )}
        <div className="divider" style={{ margin: '4px 0' }} />
        <div className="flex between">
          <span className="card-title-mono" style={{ color: 'var(--danger)' }}>{t('danger_zone')}</span>
          <Button variant="danger" icon="trash" onClick={wipeAll}>{t('wipe_all')}</Button>
        </div>
      </DeckPanel>

      {fmtModal && <NfcFormatModal store={store} editing={fmtModal === 'new' || fmtModal === 'example' ? null : fmtModal} example={fmtModal === 'example'} onClose={() => setFmtModal(null)} />}
    </div>
  );
}

window.SettingsScreen = SettingsScreen;
