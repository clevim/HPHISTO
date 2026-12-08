/* Catálogo de produtos — VITRINE de pedestais iluminados */

function PrintedPiece({ color, seed }) {
  let h = 0;
  for (let i = 0; i < (seed || '').length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const rnd = (() => {
    let s = h;
    return () => {
      s |= 0; s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  })();
  const kind = h % 6;
  const safeCol = color || 'var(--accent)';
  const mw = (p) => `color-mix(in oklab, ${safeCol}, #fff ${p}%)`;
  const mb = (p) => `color-mix(in oklab, ${safeCol}, #000 ${p}%)`;
  const TOP = mw(52), FRONT = mw(28), RIGHT = mw(10), BACK = mb(20);

  const U = 28, Uz = 22;
  const C = Math.cos(Math.PI / 6) * U, S = Math.sin(Math.PI / 6) * U;
  const proj = (x, y, z) => [(x - y) * C, (x + y) * S - z * Uz];

  const rings = [];
  const pushRing = (z, r, rot, wob, N) => {
    const v = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2 + rot;
      const rr = r * (1 + (wob || 0) * Math.sin(3 * a + 1.7));
      v.push([rr * Math.cos(a), rr * Math.sin(a)]);
    }
    rings.push({ v, z });
  };

  const H = 3.0 + rnd() * 1.4, STEPS = 10;
  if (kind === 0) {
    const tw = (rnd() - 0.5) * 2.8;
    for (let i = 0; i <= STEPS; i++) { const t = i / STEPS; pushRing(t * H, 0.68 * (0.55 + 0.75 * Math.sin(Math.PI * (0.15 + t * 0.7))), t * tw, 0.16 + rnd() * 0.1, 22); }
  } else if (kind === 1) {
    const N = 6 + (h % 2) * 2, tap = 0.10 + rnd() * 0.08;
    for (let i = 0; i <= STEPS; i++) { const t = i / STEPS; pushRing(t * H, 0.74 - tap * t, 0, 0, N); }
  } else if (kind === 2) {
    const tiers = 2 + Math.floor(rnd() * 2), th = H / tiers;
    for (let s = 0; s < tiers; s++) {
      const r = 0.78 - s * 0.2, z0 = s * th;
      pushRing(z0, r, 0, 0, 4); pushRing(z0 + 0.01, r, 0, 0, 4);
      pushRing(z0 + 0.01, r * 0.76, 0, 0, 4); pushRing(z0 + th, r * 0.76, 0, 0, 4);
    }
  } else if (kind === 3) {
    const N = 5 + Math.floor(rnd() * 3);
    for (let i = 0; i <= STEPS; i++) { const t = i / STEPS; const p = t < 0.5 ? 0.4 + 0.6 * (t / 0.5) : 1 - (0.85 * ((t - 0.5) / 0.5)); pushRing(t * H, 0.70 * p, Math.PI / N, 0, N); }
  } else if (kind === 4) {
    for (let i = 0; i <= STEPS * 2; i++) { const t = i / (STEPS * 2); const r = 0.60 + (i % 2 === 0 ? 0.09 : 0); pushRing(t * H, r, i * 0.22, 0, 18); }
  } else {
    const tw = 2.2 + rnd() * 2;
    for (let i = 0; i <= STEPS; i++) { const t = i / STEPS; pushRing(t * H, 0.56, t * tw, 0, 4); }
  }

  const faces = []; let k = 0;
  for (let ri = 0; ri < rings.length - 1; ri++) {
    const lo = rings[ri], hi = rings[ri + 1];
    const N = Math.min(lo.v.length, hi.v.length) - 1;
    for (let vi = 0; vi < N; vi++) {
      const p0 = proj(lo.v[vi][0], lo.v[vi][1], lo.z);
      const p1 = proj(lo.v[vi + 1][0], lo.v[vi + 1][1], lo.z);
      const p2 = proj(hi.v[vi + 1][0], hi.v[vi + 1][1], hi.z);
      const p3 = proj(hi.v[vi][0], hi.v[vi][1], hi.z);
      const nx = p1[1] - p0[1], ny = -(p1[0] - p0[0]);
      const shade = (nx > 0 && ny < 0) ? FRONT : (nx > 0 && ny > 0) ? RIGHT : BACK;
      faces.push(<polygon key={k++} points={[p0, p1, p2, p3].map(p => p.join(',')).join(' ')} fill={shade} />);
    }
  }
  const top = rings[rings.length - 1];
  faces.push(<polygon key="t" points={top.v.slice(0, -1).map(([x, y]) => proj(x, y, top.z).join(',')).join(' ')} fill={TOP} />);

  const allP = rings.flatMap(r => r.v.map(([x, y]) => proj(x, y, r.z)));
  const xs = allP.map(p => p[0]), ys = allP.map(p => p[1]);
  const pad = 5;
  const vb = `${(Math.min(...xs) - pad).toFixed(0)} ${(Math.min(...ys) - pad).toFixed(0)} ${(Math.max(...xs) - Math.min(...xs) + 2 * pad).toFixed(0)} ${(Math.max(...ys) - Math.min(...ys) + 2 * pad).toFixed(0)}`;
  return <svg className="pp-iso" viewBox={vb}>{faces}</svg>;
}

function compressProductImage(file) {
  return new Promise((resolve, reject) => {
    const rdr = new FileReader();
    rdr.onerror = () => reject(new Error('Falha ao ler imagem'));
    rdr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem inválida'));
      img.onload = () => {
        const maxDim = 640;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL('image/jpeg', 0.78));
      };
      img.src = rdr.result;
    };
    rdr.readAsDataURL(file);
  });
}

function CatalogEditModal({ product, store, onSave, onClose }) {
  const [name, setName] = useState(product.name || '');
  const [category, setCategory] = useState(product.category || 'Geral');
  const [description, setDescription] = useState(product.description || '');
  const [photo, setPhoto] = useState(product.photo || '');
  const [isPublic, setIsPublic] = useState(!!product.isPublic);
  const [dynamicPrice, setDynamicPrice] = useState(product.dynamicPrice !== false);
  const [materialId, setMaterialId] = useState(product.materialId || product.input?.materialId || store.materials[0]?.id || '');
  const [weightG, setWeightG] = useState(product.weightG ?? product.weight ?? '');
  const [hours, setHours] = useState(product.hours ?? '');
  const [marginPct, setMarginPct] = useState(product.marginPct ?? store.settings.defaultMargin ?? 80);

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const dataUrl = await compressProductImage(f);
      setPhoto(dataUrl);
    } catch { /* ignore */ }
  };

  return (
    <Modal title="Editar produto do catálogo" onClose={onClose}>
      <div className="stack" style={{ gap: 12 }}>
        <Field label="Nome do produto">
          <TextInput value={name} onChange={setName} />
        </Field>
        <div className="grid grid-2" style={{ gap: 10 }}>
          <Field label="Categoria">
            <TextInput value={category} onChange={setCategory} placeholder="Geral, Suportes, Colecionáveis" />
          </Field>
          <Field label="Material base">
            <Select value={materialId} onChange={setMaterialId}>
              <option value="">Padrão do produto</option>
              {store.materials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid grid-3" style={{ gap: 10 }}>
          <Field label="Peso (g)">
            <NumberInput value={weightG} min={0} step={1} onChange={setWeightG} affix="g" />
          </Field>
          <Field label="Tempo (h)">
            <NumberInput value={hours} min={0} step={0.1} onChange={setHours} affix="h" />
          </Field>
          <Field label="Margem (%)">
            <NumberInput value={marginPct} min={0} max={500} step={5} onChange={setMarginPct} affix="%" />
          </Field>
        </div>
        <Field label="Descrição curta (vitrine)">
          <TextInput value={description} onChange={setDescription} placeholder="Detalhes, acabamento ou uso..." />
        </Field>
        <Field label="Foto (URL ou arquivo)">
          <div className="stack" style={{ gap: 6 }}>
            <TextInput value={photo} onChange={setPhoto} placeholder="https://... ou envie imagem abaixo" />
            <input type="file" accept="image/*" onChange={onFile} style={{ fontSize: 12 }} />
          </div>
        </Field>
        <label className="flex" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
          <input type="checkbox" checked={isPublic} onChange={e => setIsPublic(e.target.checked)} />
          <span>Exibir na vitrine pública (/catalogo)</span>
        </label>
        <label className="flex" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
          <input type="checkbox" checked={dynamicPrice} onChange={e => setDynamicPrice(e.target.checked)} />
          <span>Recalcular preço automaticamente pelos custos atuais</span>
        </label>
        <div className="flex between" style={{ marginTop: 6 }}>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={() => {
            const mat = store.materials.find(m => m.id === materialId);
            onSave({
              name: name.trim() || product.name,
              category: category.trim() || 'Geral',
              description: description.trim(),
              photo: photo.trim(),
              isPublic,
              dynamicPrice,
              materialId: materialId || undefined,
              materialName: mat ? mat.name : product.materialName,
              color: mat ? (mat.color || product.color) : product.color,
              weightG: Number(weightG) || 0,
              weight: Number(weightG) || 0,
              hours: Number(hours) || 0,
              marginPct: Number(marginPct) || 0,
              input: { ...(product.input || {}), name: name.trim() || product.name, materialId: materialId || product.input?.materialId },
            });
          }}>Salvar alterações</Button>
        </div>
      </div>
    </Modal>
  );
}

function CatalogScreen({ onNavigate, flash }) {
  const store = useStore();
  const { confirm, toast } = useToast();
  const t = store.t;
  const money = (v) => I18N.money(v, store.settings);
  const [editing, setEditing] = useState(null);

  const liveStats = (p) => {
    const w = Number(p.weightG ?? p.weight) || 0;
    const mat = store.materials.find(m => m.id === (p.materialId || p.input?.materialId)) || store.materials[0];
    const prn = store.printers.find(x => x.id === (p.printerId || p.input?.printerId)) || store.printers[0];
    if (p.dynamicPrice !== false && mat && w > 0 && window.CALC) {
      try {
        const h = Number(p.hours) || 0;
        const res = CALC.compute(
          {
            ...(p.input || {}),
            quantity: 1,
            inputMode: 'weight',
            weightG: w,
            timeHours: Math.floor(h),
            timeMinutes: Math.round((h % 1) * 60),
            margin: p.marginPct != null ? Number(p.marginPct) : Number(store.settings.defaultMargin ?? 80),
          },
          prn || { name: 'Padrão', powerW: 120, cost: 2000, lifespanHours: 4000, maintPerHour: 1 },
          mat,
          store.settings,
          store.materials
        );
        return { price: res.unitPrice, cost: res.unitCost };
      } catch { /* fallback */ }
    }
    return { price: Number(p.unitPrice || p.price || 0), cost: Number(p.unitCost || 0) };
  };

  const storefrontUrl = `${window.location.origin}/catalogo`;
  const copyStorefront = async () => {
    try { await navigator.clipboard.writeText(storefrontUrl); toast.ok('Link da vitrine /catalogo copiado!'); }
    catch { toast.info(storefrontUrl); }
  };

  return (
    <div className="page" style={{ maxWidth: 1120 }}>
      {flash && <div className="flash-ok"><Icon name="check" /> {t('product_saved')}</div>}
      <div className="flex between flex-wrap" style={{ marginBottom: 18, gap: 10 }}>
        <SectionLabel>{store.catalog.length} {t('nav_catalog').toLowerCase()}</SectionLabel>
        <div className="flex" style={{ gap: 8 }}>
          <Button variant="subtle" icon="link" onClick={copyStorefront}>Copiar /catalogo</Button>
          <a className="btn btn-ghost" href="/catalogo" target="_blank" rel="noopener noreferrer">Abrir vitrine ▸</a>
        </div>
      </div>

      <div className="shelf">
        {store.catalog.map(p => {
          const st = liveStats(p);
          return (
            <div className="ped" key={p.id}>
              <div className="ped-actions">
                <button type="button" onClick={() => setEditing(p)} title={t('edit')}><Icon name="edit" /></button>
                <button type="button" onClick={async () => {
                  if (await confirm({ title: t('remove'), message: t('confirm_del'), danger: true })) store.removeProduct(p.id);
                }} title={t('remove')} className="danger"><Icon name="trash" /></button>
              </div>
              <div className="ped-stage">
                <span className="ped-spot" style={{ '--c': p.color || 'var(--accent)' }} />
                {p.photo
                  ? <img src={p.photo} alt={p.name} style={{ maxHeight: 118, maxWidth: '82%', objectFit: 'contain', position: 'relative', zIndex: 1, borderRadius: 6 }} />
                  : <PrintedPiece color={p.color || 'var(--accent)'} seed={p.id + p.name} />}
                <span className="ped-shadow" />
                <span className="ped-tag mono">{money(st.price)}</span>
                {p.isPublic && <span className="tag accent" style={{ position: 'absolute', bottom: 8, left: 10, zIndex: 2, fontSize: 9 }}>Vitrine</span>}
              </div>
              <div className="ped-plate">
                <div className="ped-name">{p.name}</div>
                <div className="ped-meta mono">{p.materialName || '—'} · {(Number(p.weightG ?? p.weight) || 0).toFixed(0)}g · {(p.hours || 0).toFixed(1)}h</div>
                <div className="ped-foot">
                  <span className="ped-cost mono">{t('cost')} {money(st.cost)}</span>
                  <button type="button" className="ped-quote" onClick={() => onNavigate('calc', {
                    loadInput: { ...(p.input || {}), name: p.name, consumables: p.input?.consumables || [] },
                    loadKey: Date.now(),
                  })}>
                    <Icon name="calc" />{t('quote_product')}
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        <button type="button" className="ped ped-empty" onClick={() => onNavigate('calc', { loadInput: null, fresh: Date.now(), loadKey: Date.now() })}>
          <div className="ped-stage">
            <span className="ped-spot empty" />
            <span className="ped-plus"><Icon name="plus" /></span>
            <span className="ped-shadow" />
          </div>
          <div className="ped-plate">
            <div className="ped-name muted">{t('add_product')}</div>
            <div className="ped-meta mono">{t('save_to_catalog')}</div>
          </div>
        </button>
      </div>

      {store.catalog.length === 0 && (
        <p className="muted" style={{ fontSize: 12.5, marginTop: 16, textAlign: 'center' }}>{t('catalog_empty')}</p>
      )}

      {editing && (
        <CatalogEditModal
          product={editing}
          store={store}
          onClose={() => setEditing(null)}
          onSave={(patch) => { store.updateProduct(editing.id, patch); setEditing(null); toast.ok('Produto atualizado!'); }}
        />
      )}
    </div>
  );
}

window.CatalogScreen = CatalogScreen;
