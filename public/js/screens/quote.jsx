/* Visualização e impressão do orçamento (PDF via window.print + WhatsApp + Link público) */

function QuoteIsoPiece({ hours }) {
  const U = 26, Uz = 18;
  const C = Math.cos(Math.PI / 6) * U, S = Math.sin(Math.PI / 6) * U;
  const pt = (x, y, z) => `${((x - y) * C).toFixed(1)},${((x + y) * S - z * Uz).toFixed(1)}`;
  const nL = Math.max(2, Math.min(7, Math.round((hours || 1) * 1.4)));
  const faces = [];
  for (let i = 0; i < nL; i++) {
    const t = i / (nL - 1 || 1);
    faces.push(<polygon key={'f' + i} points={`${pt(0, 1, i)} ${pt(1, 1, i)} ${pt(1, 1, i + 1)} ${pt(0, 1, i + 1)}`} fill={`color-mix(in oklab,var(--accent),#fff ${Math.round(18 + 10 * t)}%)`} />);
    faces.push(<polygon key={'r' + i} points={`${pt(1, 1, i)} ${pt(1, 0, i)} ${pt(1, 0, i + 1)} ${pt(1, 1, i + 1)}`} fill={`color-mix(in oklab,var(--accent),#000 ${Math.round(16 - 5 * t)}%)`} />);
  }
  faces.push(<polygon key="top" points={`${pt(0, 0, nL)} ${pt(1, 0, nL)} ${pt(1, 1, nL)} ${pt(0, 1, nL)}`} fill="color-mix(in oklab,var(--accent),#fff 42%)" />);
  const h2 = nL * Uz + 14;
  return <svg className="qd-iso-svg" viewBox={`-50 -${h2} 100 ${h2 + 14}`}>{faces}</svg>;
}

function QuoteScreen({ quote, fromScreen, onNavigate }) {
  const store = useStore();
  const { toast } = useToast();
  const t = store.t;
  const s = store.settings;

  const [building, setBuilding] = useState(true);
  useEffect(() => {
    if (!quote || !quote.result) return;
    setBuilding(true);
    const tm = setTimeout(() => setBuilding(false), 1500);
    return () => clearTimeout(tm);
  }, [quote]);

  if (!quote || !quote.result) {
    return (
      <div className="page page-narrow">
        <div className="empty">
          <Icon name="doc" />
          <p>{t('history_empty')}</p>
          <Button variant="primary" style={{ marginTop: 12 }} onClick={() => onNavigate(fromScreen || 'history')}>
            {t('back')}
          </Button>
        </div>
      </div>
    );
  }

  const r = quote.result;
  const money = (v) => I18N.money(v, { currency: quote.currency || store.settings.currency });
  const created = new Date(quote.savedAt || Date.now());
  const valid = new Date(quote.expiresAt || (created.getTime() + 15 * 86400000));
  const loc = store.settings.lang === 'pt' ? 'pt-BR' : 'en-US';
  const fmt = (d) => d.toLocaleDateString(loc, { day: '2-digit', month: 'long', year: 'numeric' });
  const fmtS = (d) => d.toLocaleDateString(loc, { day: '2-digit', month: '2-digit', year: '2-digit' });

  const client = quote.clientId ? (store.clients || []).find(c => c.id === quote.clientId) : null;
  const linkedOrder = quote.orderId
    ? (store.orders || []).find(o => o.id === quote.orderId)
    : (quote.id ? (store.orders || []).find(o => o.quoteId === quote.id) : null);

  const quoteNum = (quote.id || String(quote.savedAt || Date.now())).slice(-6).toUpperCase();
  const shipping = r.shippingTotal ?? r.shipping ?? 0;
  const qty = r.qty || quote.input?.quantity || 1;
  const subtotalItems = (r.listTotal != null ? r.listTotal : (r.unitPrice || 0) * qty) - shipping;

  const token = (linkedOrder && linkedOrder.publicToken) || quote.publicToken || '';
  const publicUrl = token ? `${window.location.origin}/orcamento/${encodeURIComponent(token)}` : '';

  const waMsg = `Olá${client ? ' ' + client.name.split(/\s+/)[0] : ''}! Segue o orçamento *N° ${quoteNum}* (${quote.name}): *${money(r.totalPrice)}*.`
    + (publicUrl ? `\nVeja detalhes e aprove aqui: ${publicUrl}` : '');
  const waClientHref = client && window.whatsappUrlFor ? window.whatsappUrlFor(client.contact, waMsg) : null;

  const depPct = Number(s.pixDepositPct) || 0;
  const pixAmt = (depPct > 0 && depPct < 100) ? Number(((r.totalPrice || 0) * depPct / 100).toFixed(2)) : Number(r.totalPrice || 0);
  const pixBrCode = (s.pixKey && window.HphistoPix)
    ? window.HphistoPix.buildBrCode({
        key: s.pixKey,
        name: s.pixName || s.contactName || 'HPHISTO STUDIO',
        city: s.pixCity || 'SAO PAULO',
        amount: pixAmt,
        txid: (linkedOrder?.os || 'ORCAMENTO' + quoteNum),
      })
    : '';
  const pixQrSvg = (pixBrCode && window.FX && window.FX.qrSvg) ? FX.qrSvg(pixBrCode, '#221d16', '#f7f3ea') : '';

  const copyPixBr = async () => {
    if (!pixBrCode) return;
    try { await navigator.clipboard.writeText(pixBrCode); toast.ok('Pix Copia e Cola copiado!'); }
    catch { toast.info(pixBrCode); }
  };

  const qrText = publicUrl
    || pixBrCode
    || (s.contactWhats
      ? `https://wa.me/${s.contactWhats}?text=` + encodeURIComponent(`${t('quote_for')}: ${quote.name} — ${money(r.totalPrice)}`)
      : `${t('quote_for')}: ${quote.name}\n${quote.materialName}\n${money(r.totalPrice)}`);
  const qrSvg = (window.FX && window.FX.qrSvg) ? FX.qrSvg(qrText, '#221d16', '#f7f3ea') : '';

  const copyPublicLink = async () => {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      toast.ok('Link público do orçamento copiado!');
    } catch {
      toast.info(publicUrl);
    }
  };

  return (
    <div className="page page-narrow quote-page">
      <div className="flex between flex-wrap no-print quote-toolbar" style={{ marginBottom: 16, gap: 8 }}>
        <Button variant="subtle" icon="chevL" onClick={() => onNavigate(fromScreen || 'history')}>{t('back')}</Button>
        <div className="flex flex-wrap" style={{ gap: 8 }}>
          {publicUrl && (
            <Button variant="ghost" icon="link" onClick={copyPublicLink}>Link p/ aprovar</Button>
          )}
          {waClientHref && (
            <a className="btn btn-ghost" href={waClientHref} target="_blank" rel="noopener noreferrer">
              <Icon name="send" /> WhatsApp
            </a>
          )}
          <Button variant="primary" icon="download" onClick={() => window.print()}>{t('print_quote')}</Button>
        </div>
      </div>

      <div className={'card quote-doc' + (building ? ' building' : '')} id="quote-doc">
        <div className="print-progress"><span className="pp-head" /></div>

        <div className="qd-header">
          <div className="qd-brand">
            <div className="qd-mark"><img src="assets/logo-mark.png" alt="HΦSTO" /></div>
            <div>
              <div className="qd-studio">{s.contactName || 'HΦSTO'}</div>
              <div className="qd-tagline">{store.settings.lang === 'pt' ? 'Impressão 3D sob encomenda' : 'Custom 3D printing'}</div>
            </div>
          </div>
          <div className="qd-num-block">
            <span className="qd-badge">{t('quote_for').toUpperCase()}</span>
            <div className="qd-num mono">N° {quoteNum}</div>
          </div>
        </div>

        <div className="qd-strip mono">
          <span><b>{t('date')}</b> {fmtS(created)}</span>
          <span className="qd-sep">·</span>
          <span><b>{t('valid')}</b> {fmtS(valid)}</span>
          {client && <><span className="qd-sep">·</span><span><b>{t('client')}</b> {client.name}</span></>}
          {linkedOrder && <><span className="qd-sep">·</span><span><b>OS</b> {linkedOrder.os}</span></>}
        </div>

        <div className="qd-body">
          <div className="qd-piece">
            <div className="qd-iso-wrap"><QuoteIsoPiece hours={r.hours} /></div>
            <div className="qd-piece-info">
              <div className="qd-piece-label mono">{t('item')}</div>
              <div className="qd-piece-name">{quote.name}{qty > 1 ? ` ×${qty}` : ''}</div>
              <div className="qd-specs">
                <div><span>{t('material')}</span><b>{quote.materialName}</b></div>
                {r.weight != null && <div><span>{t('weight')}</span><b>{Number(r.weight).toFixed(0)}g</b></div>}
                {r.hours != null && <div><span>{t('print_time')}</span><b>{Number(r.hours).toFixed(1)}h</b></div>}
                <div><span>{t('qty')}</span><b>{qty}</b></div>
              </div>
            </div>
          </div>

          <div className="qd-lines">
            {Array.isArray(quote.items) && quote.items.length > 0 ? quote.items.map((it, idx) => (
              <div className="qd-line" key={it.id || idx}>
                <span>{it.qty || 1}× {it.name}{it.materialName ? ` (${it.materialName})` : ''}</span>
                <span className="mono">{money(it.totalPrice ?? ((it.unitPrice || 0) * (it.qty || 1)))}</span>
              </div>
            )) : (
              <div className="qd-line">
                <span>{quote.name}{qty > 1 ? ` ×${qty}` : ''}</span>
                <span className="mono">{money(Math.max(0, subtotalItems))}</span>
              </div>
            )}
            {Array.isArray(r.discounts) && r.discounts.map((d, i) => (
              <div className="qd-line" key={i} style={{ color: '#2b7a4b' }}>
                <span>Desconto {d.label ? `(${d.label})` : ''}</span>
                <span className="mono">−{money(d.value)}</span>
              </div>
            ))}
            {shipping > 0 && (
              <div className="qd-line"><span>{t('shipping')}</span><span className="mono">{money(shipping)}</span></div>
            )}
          </div>

          <div className="qd-grand">
            <span>Total</span>
            <div className="qd-grand-val">
              <span className="qd-grand-price mono">{money(r.totalPrice)}</span>
              <span className="qd-grand-valid mono">{t('valid')} {fmt(valid)}</span>
            </div>
          </div>

          {quote.input?.notes && (
            <div className="qd-notes">
              <div className="qd-notes-lbl mono">{t('notes')}</div>
              <div>{quote.input.notes}</div>
            </div>
          )}

          {s.pixKey && (
            <div className="qd-notes" style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              {pixQrSvg && <div style={{ width: 72, height: 72, flex: 'none', borderRadius: 6, overflow: 'hidden', border: '1px solid #d7cfc2' }} dangerouslySetInnerHTML={{ __html: pixQrSvg }} />}
              <div style={{ flex: 1, minWidth: 180 }}>
                <div className="qd-notes-lbl mono">
                  PIX · {s.pixName || s.contactName || 'Pagamento'} · {depPct > 0 && depPct < 100 ? `Sinal ${depPct}% (${money(pixAmt)})` : money(pixAmt)}
                </div>
                <div className="mono" style={{ wordBreak: 'break-all' }}>{s.pixKey}</div>
                {pixBrCode && (
                  <button type="button" className="btn btn-subtle no-print" style={{ marginTop: 6, padding: '4px 10px', fontSize: 11 }} onClick={copyPixBr}>
                    Copiar Pix Copia e Cola
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="qd-foot">
            {qrSvg && <div className="qd-qr" dangerouslySetInnerHTML={{ __html: qrSvg }} />}
            <div className="qd-foot-info">
              {s.contactWhats && <div className="qd-foot-contact mono">WhatsApp: {s.contactWhats}</div>}
              {s.contactName && <div className="qd-foot-contact mono">{s.contactName}</div>}
              <div className="qd-foot-gen mono">{t('scan_quote')}</div>
            </div>
            <div className="qd-foot-logo"><div className="qd-mark sm"><img src="assets/logo-mark.png" alt="" /></div></div>
          </div>

          <div className="qd-barcode">
            <div className="qd-barcode-num mono">N° {quoteNum}</div>
            <div className="qd-thanks">{t('quote_thanks')}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

window.QuoteScreen = QuoteScreen;
