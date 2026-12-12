/* BuildChamber v3 — Chamber Cam 3D WebGL (mesa PEI + bico flutuante, auto-fit exato e 100% camadas) */

function bedTempForMaterial(material) {
  if (!material) return 60;
  const direct = Number(material.bedTemp ?? material.bedMin);
  if (Number.isFinite(direct) && direct > 0) return Math.round(direct);
  const t = String(material.type || material.name || '').toUpperCase();
  if (t.includes('ABS') || t.includes('ASA')) return 100;
  if (t.includes('PC')) return 105;
  if (t.includes('NYLON') || t.includes('PA')) return 85;
  if (t.includes('PETG')) return 75;
  if (t.includes('TPU') || t.includes('FLEX')) return 45;
  return 60;
}

function makePeiBedTexture(THREE, accentHex) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#171410';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % 512;
    const y = (i * 137) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 16; i++) {
    const p = (i / 16) * 512;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
  }

  ctx.strokeStyle = accentHex || '#E8A33B';
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 4; i++) {
    const p = (i / 4) * 512;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
  }

  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.moveTo(256 - 18, 256); ctx.lineTo(256 + 18, 256);
  ctx.moveTo(256, 256 - 18); ctx.lineTo(256, 256 + 18);
  ctx.stroke();
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(cv);
  tex.anisotropy = 4;
  return tex;
}

function ChamberCanvas3D({
  geoData, viewMode, onViewModeChange, result, input, material, bedDeg,
  hoverKey, isModel, hasGco, playing, onTogglePlay,
}) {
  const hostRef = useRef(null);
  const totalLayers = geoData?.layers?.length || 1;
  const [maxLayer, setMaxLayer] = useState(totalLayers);
  const propsRef = useRef({ hoverKey, playing, viewMode, maxLayer, totalLayers });
  propsRef.current = { hoverKey, playing, viewMode, maxLayer, totalLayers };
  const ctrlRef = useRef(null);
  const fitFnRef = useRef(null);

  useEffect(() => {
    setMaxLayer(geoData?.layers?.length || 1);
  }, [geoData]);

  useEffect(() => {
    if (!(isModel && geoData && viewMode === '3d' && playing)) return;
    const iv = setInterval(() => {
      if (document.hidden) return;
      setMaxLayer(cur => (cur >= totalLayers ? 1 : cur + 1));
    }, Math.max(25, Math.min(120, Math.round(3500 / Math.max(1, totalLayers)))));
    return () => clearInterval(iv);
  }, [isModel, geoData, viewMode, playing, totalLayers]);

  const gcoDims = (() => {
    if (!geoData?.layers?.length) return null;
    const b = geoData.bounds || {};
    let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9;
    geoData.layers.forEach(l => l.paths.forEach(path => path.forEach(p => {
      if (p[0] < bx0) bx0 = p[0]; if (p[0] > bx1) bx1 = p[0];
      if (p[1] < by0) by0 = p[1]; if (p[1] > by1) by1 = p[1];
    })));
    if (!Number.isFinite(bx0)) return null;
    const sx = Math.max(1, bx1 - bx0);
    const sy = Math.max(1, by1 - by0);
    const sz = Math.max(1, (Number(b.maxz || 0) - Number(b.minz || 0)));
    return { bx0, bx1, by0, by1, sx, sy, sz, minz: Number(b.minz || 0) };
  })();

  useEffect(() => {
    const host = hostRef.current;
    const THREE = window.THREE;
    if (!host || !THREE) return;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace || THREE.LinearSRGBColorSpace;
    host.innerHTML = '';
    // setSize(..., false) não define o tamanho CSS: sem isso o canvas aparece no tamanho do
    // buffer (largura × devicePixelRatio), empurra o contêiner e cresce em laço no celular
    Object.assign(renderer.domElement.style, { display: 'block', width: '100%', height: '100%' });
    host.appendChild(renderer.domElement);

    const disposables = [];
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.2, 5000);

    scene.add(new THREE.HemisphereLight(0xfff5e6, 0x1a1612, 1.05));
    const keyLight = new THREE.DirectionalLight(0xfff2dc, 1.45);
    keyLight.position.set(1.2, 0.9, 1.8);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x70a8d8, 0.55);
    rimLight.position.set(-1.3, -1.0, 0.8);
    scene.add(rimLight);

    const lines = result?.lines || [];
    const hasData = lines.length > 0 && (result?.unitCost || 0) > 0;
    const showGcode3D = !!(geoData?.layers?.length && gcoDims && viewMode === '3d');

    let modelW = 80, modelD = 80, modelH = 55;
    if (showGcode3D) {
      modelW = gcoDims.sx;
      modelD = gcoDims.sy;
      modelH = gcoDims.sz;
    } else if (hasData) {
      const h = Math.min(96, Math.max(24, 20 + Math.log10(1 + result.unitCost) * 32));
      modelW = 46; modelD = 46; modelH = h;
    }
    const bedSize = Math.max(60, Math.max(modelW, modelD) * (showGcode3D ? 1.48 : 1.95));

    // Mesa PEI aquecida (sem hastes laterais)
    const mColHex = (material && /^#[0-9a-f]{6}$/i.test(material.color || '')) ? material.color : '#E8A33B';
    const bedTex = makePeiBedTexture(THREE, mColHex);
    disposables.push(bedTex);

    const bedTopMat = new THREE.MeshStandardMaterial({ map: bedTex, roughness: 0.52, metalness: 0.42 });
    const bedSideMat = new THREE.MeshStandardMaterial({ color: 0x201c17, roughness: 0.45, metalness: 0.65 });
    const bedGeo = new THREE.BoxGeometry(bedSize, bedSize, bedSize * 0.032);
    disposables.push(bedTopMat, bedSideMat, bedGeo);
    const bedMesh = new THREE.Mesh(bedGeo, [bedSideMat, bedSideMat, bedSideMat, bedSideMat, bedTopMat, bedSideMat]);
    bedMesh.position.z = -bedSize * 0.016;
    scene.add(bedMesh);

    const heatFrac = Math.max(0.15, Math.min(1, ((bedDeg || 60) - 35) / 70));
    const glowRingGeo = new THREE.RingGeometry(bedSize * 0.28, bedSize * 0.45, 48);
    const glowRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hasData || showGcode3D ? 0xe87b2b : 0x806035),
      transparent: true,
      opacity: (hasData || showGcode3D) ? (0.09 + 0.14 * heatFrac) : 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    disposables.push(glowRingGeo, glowRingMat);
    const glowRing = new THREE.Mesh(glowRingGeo, glowRingMat);
    glowRing.position.z = 0.06;
    scene.add(glowRing);

    // Bico flutuante (extrusora compacta + cone de latão + ponta quente iluminada)
    const headGroup = new THREE.Group();
    const sHead = Math.max(0.55, Math.min(2.2, Math.max(modelW, modelD, modelH) * 0.022));
    const blockGeo = new THREE.BoxGeometry(4.2 * sHead, 3.6 * sHead, 4.2 * sHead);
    const blockMat = new THREE.MeshStandardMaterial({ color: 0x2a241e, metalness: 0.62, roughness: 0.34 });
    const heatbreakGeo = new THREE.CylinderGeometry(1.0 * sHead, 1.0 * sHead, 2.0 * sHead, 14);
    heatbreakGeo.rotateX(Math.PI / 2);
    const heatbreakMat = new THREE.MeshStandardMaterial({ color: 0x9c9488, metalness: 0.85, roughness: 0.25 });
    const nozzleGeo = new THREE.ConeGeometry(1.4 * sHead, 3.2 * sHead, 14);
    nozzleGeo.rotateX(-Math.PI / 2);
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd99b38, metalness: 0.88, roughness: 0.22 });
    const tipGeo = new THREE.SphereGeometry(0.65 * sHead, 10, 10);
    const tipMat = new THREE.MeshBasicMaterial({ color: (hasData || showGcode3D) ? 0xffae3d : 0x5c5246 });
    disposables.push(blockGeo, blockMat, heatbreakGeo, heatbreakMat, nozzleGeo, brassMat, tipGeo, tipMat);

    const blockMesh = new THREE.Mesh(blockGeo, blockMat); blockMesh.position.z = 6.2 * sHead;
    const hbMesh = new THREE.Mesh(heatbreakGeo, heatbreakMat); hbMesh.position.z = 3.5 * sHead;
    const nozzle = new THREE.Mesh(nozzleGeo, brassMat); nozzle.position.z = 1.5 * sHead;
    const tip = new THREE.Mesh(tipGeo, tipMat); tip.position.z = 0.1 * sHead;
    headGroup.add(blockMesh, hbMesh, nozzle, tip);

    const nozzleLight = new THREE.PointLight(0xff9f2e, (hasData || showGcode3D) ? 1.8 : 0.35, bedSize * 0.9);
    nozzleLight.position.set(0, 0, 1.5 * sHead);
    headGroup.add(nozzleLight);
    scene.add(headGroup);

    // Conteúdo 1: G-code Toolpath WebGL com sombreamento real por camada
    let gcoLineGeo = null;
    let layerEndVerts = [];
    let layerTips = [];
    if (showGcode3D) {
      const cxB = (gcoDims.bx0 + gcoDims.bx1) / 2;
      const cyB = (gcoDims.by0 + gcoDims.by1) / 2;
      const pos = [];
      const col = [];
      const tools = Array.isArray(input?.tools) ? input.tools : [];
      const palette = ['#E8A33B', '#38B6E8', '#5BD16B', '#E85B9B', '#9B6BE8'];
      const baseColor = new THREE.Color(mColHex);
      const layerCount = Math.max(1, geoData.layers.length - 1);

      geoData.layers.forEach((layer, layerIdx) => {
        const z = Math.max(0.08, Number(layer.z || 0) - gcoDims.minz);
        const zRatio = layerIdx / layerCount;
        const shade = (0.76 + 0.28 * zRatio) * (layerIdx % 2 ? 1.03 : 0.94);
        let tipX = 0, tipY = 0;

        layer.paths.forEach((path, pIdx) => {
          if (!Array.isArray(path) || path.length < 2) return;
          const toolIdx = Array.isArray(layer.tools) ? (layer.tools[pIdx] ?? 0) : 0;
          const toolObj = tools.find(x => Number(x.tool) === Number(toolIdx)) || tools[toolIdx];
          const hex = (toolObj && /^#[0-9a-f]{6}$/i.test(toolObj.color || ''))
            ? toolObj.color
            : (tools.length > 1 ? palette[toolIdx % palette.length] : null);
          const tCol = hex ? new THREE.Color(hex) : baseColor;
          const r = Math.min(1, tCol.r * shade);
          const g = Math.min(1, tCol.g * shade);
          const b = Math.min(1, tCol.b * shade);
          for (let k = 0; k < path.length - 1; k++) {
            const a = path[k], c = path[k + 1];
            const ax = a[0] - cxB, ay = a[1] - cyB;
            const cxp = c[0] - cxB, cyp = c[1] - cyB;
            pos.push(ax, ay, z, cxp, cyp, z);
            col.push(r, g, b, r, g, b);
            tipX = cxp; tipY = cyp;
          }
        });
        layerEndVerts.push(Math.round(pos.length / 3));
        layerTips.push([tipX, tipY, z]);
      });

      gcoLineGeo = new THREE.BufferGeometry();
      gcoLineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      gcoLineGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const lineMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.96 });
      disposables.push(gcoLineGeo, lineMat);
      scene.add(new THREE.LineSegments(gcoLineGeo, lineMat));
    }

    // Conteúdo 2: Estratos de custo em blocos 3D empilhados
    const strataMeshes = [];
    if (!showGcode3D && hasData) {
      let zAcc = 0;
      lines.forEach((l) => {
        const h = Math.max(1.2, (l.value / Math.max(0.0001, result.unitCost)) * modelH);
        const slabGeo = new THREE.BoxGeometry(modelW, modelD, Math.max(0.8, h - 0.35));
        const baseCol = new THREE.Color(/^#[0-9a-f]{6}$/i.test(l.color || '') ? l.color : mColHex);
        const slabMat = new THREE.MeshStandardMaterial({
          color: baseCol,
          roughness: 0.36,
          metalness: 0.16,
          emissive: baseCol.clone().multiplyScalar(0.12),
        });
        disposables.push(slabGeo, slabMat);
        const slab = new THREE.Mesh(slabGeo, slabMat);
        slab.position.set(0, 0, zAcc + h / 2);
        slab.userData = { key: l.key, baseCol };
        scene.add(slab);
        strataMeshes.push(slab);
        zAcc += h;
      });
    }

    // Auto-Fit firme no frustum vertical e horizontal
    const ctrl = { yaw: 0.68, pitch: 1.08, dist: 120, targetZ: modelH * 0.40, drag: false, lx: 0, ly: 0 };
    ctrlRef.current = ctrl;

    const computeFit = () => {
      const w = Math.max(140, host.clientWidth);
      const h = Math.max(140, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const vFov = camera.fov * (Math.PI / 180);
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
      const radius = showGcode3D
        ? Math.max(4, 0.5 * Math.hypot(modelW, modelD, modelH))
        : Math.max(22, bedSize * 0.56);
      const distV = radius / Math.sin(vFov / 2);
      const distH = radius / Math.sin(hFov / 2);
      ctrl.targetZ = showGcode3D ? modelH * 0.40 : (hasData ? modelH * 0.44 : 14);
      ctrl.dist = Math.max(distV, distH) * (showGcode3D ? 0.98 : 1.05);
      ctrl.yaw = 0.68;
      ctrl.pitch = 1.08;
    };
    fitFnRef.current = computeFit;

    const resize = () => {
      const w = Math.max(140, host.clientWidth);
      const h = Math.max(140, host.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    computeFit();
    resize();

    const onDown = (e) => {
      ctrl.drag = true;
      ctrl.lx = e.clientX;
      ctrl.ly = e.clientY;
      host.style.cursor = 'grabbing';
    };
    const onMove = (e) => {
      if (!ctrl.drag) return;
      ctrl.yaw -= (e.clientX - ctrl.lx) * 0.012;
      ctrl.pitch = Math.max(0.22, Math.min(1.48, ctrl.pitch - (e.clientY - ctrl.ly) * 0.01));
      ctrl.lx = e.clientX;
      ctrl.ly = e.clientY;
    };
    const onUp = () => { ctrl.drag = false; host.style.cursor = 'grab'; };
    const onWheel = (e) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.1 : 0.91;
      ctrl.dist = Math.max(8, Math.min(2400, ctrl.dist * factor));
    };

    host.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    host.addEventListener('wheel', onWheel, { passive: false });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
    if (ro) ro.observe(host);

    let rafId = 0;
    let inView = true;
    const reducedMotion = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;

    const schedule = () => {
      if (!rafId && inView && !document.hidden) rafId = requestAnimationFrame(renderLoop);
    };
    const renderLoop = (now) => {
      rafId = 0;
      if (document.hidden || !inView) return;
      rafId = requestAnimationFrame(renderLoop);

      const tSec = now * 0.001;
      const { hoverKey: hk, maxLayer: ml, viewMode: vm } = propsRef.current;

      if (!ctrl.drag && !reducedMotion && (!showGcode3D || vm === '3d')) {
        ctrl.yaw += 0.0022;
      }

      if (showGcode3D && gcoLineGeo && layerEndVerts.length) {
        const idx = Math.max(0, Math.min(layerEndVerts.length - 1, ml - 1));
        gcoLineGeo.setDrawRange(0, layerEndVerts[idx] || 0);
        const [tx, ty, tz] = layerTips[idx] || [0, 0, modelH];
        headGroup.position.set(tx, ty, tz + 1.2 + Math.sin(tSec * 2.4) * 0.25);
      } else if (hasData) {
        const bobX = Math.sin(tSec * 1.15) * (modelW * 0.25);
        const bobY = Math.cos(tSec * 0.85) * (modelD * 0.22);
        const headZ = modelH + 2.2 + Math.sin(tSec * 2.2) * 0.8;
        headGroup.position.set(bobX, bobY, headZ);
      } else {
        headGroup.position.set(Math.sin(tSec * 0.55) * 8, Math.cos(tSec * 0.4) * 4, 24 + Math.sin(tSec * 1.6) * 1.2);
        glowRingMat.opacity = 0.07 + 0.05 * Math.sin(tSec * 1.8);
      }

      if (strataMeshes.length) {
        strataMeshes.forEach(slab => {
          const isHot = hk === slab.userData.key;
          const isDim = hk && !isHot;
          slab.material.opacity = isDim ? 0.35 : 1.0;
          slab.material.transparent = !!isDim;
          slab.material.emissiveIntensity = isHot ? 1.8 : 0.45;
          const sc = isHot ? 1.06 : 1.0;
          slab.scale.set(sc, sc, 1);
        });
      }

      camera.position.set(
        ctrl.dist * Math.sin(ctrl.pitch) * Math.cos(ctrl.yaw),
        ctrl.dist * Math.sin(ctrl.pitch) * Math.sin(ctrl.yaw),
        ctrl.dist * Math.cos(ctrl.pitch) + ctrl.targetZ
      );
      camera.up.set(0, 0, 1);
      camera.lookAt(0, 0, ctrl.targetZ);
      renderer.render(scene, camera);
    };

    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(entries => {
          inView = entries.some(e => e.isIntersecting);
          if (inView) schedule();
        }, { threshold: 0.05 })
      : null;
    if (io) io.observe(host);
    const onVis = () => { if (!document.hidden && inView) schedule(); };
    document.addEventListener('visibilitychange', onVis);

    schedule();

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      host.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      host.removeEventListener('wheel', onWheel);
      disposables.forEach(d => { try { d.dispose(); } catch { /* ignore */ } });
      try { renderer.dispose(); } catch { /* ignore */ }
    };
  }, [geoData, viewMode, result?.unitCost, result?.lines?.length, input?.tools, material?.color, bedDeg]);

  const resetFit = () => {
    if (fitFnRef.current) fitFnRef.current();
  };

  return (
    <div style={{ position: 'relative', width: '100%', height: '380px', minHeight: '380px' }}>
      <div ref={hostRef} style={{ width: '100%', height: '100%', cursor: 'grab' }} />
      <div className="chamber-hud-tools">
        {hasGco && (
          <div className="chamber-mode-seg">
            <button type="button" className={viewMode === '3d' ? 'on' : ''} onClick={() => onViewModeChange('3d')}>3D</button>
            <button type="button" className={viewMode === 'strata' ? 'on' : ''} onClick={() => onViewModeChange('strata')}>Estratos</button>
          </div>
        )}
        {isModel && geoData && viewMode === '3d' && (
          <button type="button" className="chamber-rot-btn" onClick={onTogglePlay} title={playing ? 'Pausar animação' : 'Simular impressão'}>
            <Icon name={playing ? 'pause' : 'play'} style={{ width: 12, height: 12 }} />
          </button>
        )}
        <button type="button" className="chamber-rot-btn" onClick={resetFit} title="Centralizar / Reset Zoom">
          <Icon name="maximize" style={{ width: 12, height: 12 }} />
        </button>
      </div>

      {isModel && geoData && viewMode === '3d' && (
        <div className="chamber-layer-bar">
          <span className="mono" style={{ fontSize: 10, color: 'var(--hud-ink)', whiteSpace: 'nowrap', flex: 'none' }}>
            Camada <b>{maxLayer}</b>/{totalLayers}
          </span>
          <input
            type="range"
            min={1}
            max={totalLayers}
            value={maxLayer}
            onChange={e => setMaxLayer(Number(e.target.value) || 1)}
            aria-label="Camada G-code 3D"
          />
          {gcoDims && (
            <span className="mono" style={{ fontSize: 9.5, color: 'var(--hud-ink-2)', whiteSpace: 'nowrap', flex: 'none' }}>
              {gcoDims.sx.toFixed(0)}×{gcoDims.sy.toFixed(0)}×{gcoDims.sz.toFixed(0)}mm
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function ChamberSvgFallback({ hasData, result, store, bedDeg, t }) {
  return (
    <div style={{ position: 'relative', width: '100%', height: '340px', display: 'grid', placeItems: 'center' }}>
      <div className="muted mono" style={{ fontSize: 11, textAlign: 'center', padding: 20 }}>
        {hasData ? `${result.lines.length} componentes · ${store.money(result.unitCost)} · Mesa ${bedDeg}°` : t('empty_calc')}
      </div>
    </div>
  );
}

function BuildChamber({ result, store, input, material, hoverKey }) {
  const t = store.t;
  const lines = result.lines || [];
  const hasData = lines.length > 0 && result.unitCost > 0;
  const isModel = !!(input && input.gcodeName && material);
  const geoData = isModel && input.gcodeGeo && input.gcodeGeo.layers && input.gcodeGeo.layers.length > 0 ? input.gcodeGeo : null;
  const hasGco = !!geoData;

  const [threeReady, setThreeReady] = useState(() => !!window.THREE);
  const [viewMode, setViewMode] = useState(() => (hasGco ? '3d' : 'strata'));
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (window.THREE) { setThreeReady(true); return; }
    const onReady = () => setThreeReady(true);
    window.addEventListener('hfsto:three-ready', onReady);
    return () => window.removeEventListener('hfsto:three-ready', onReady);
  }, []);

  useEffect(() => {
    if (hasGco) {
      setViewMode('3d');
      setPlaying(false);
    } else {
      setViewMode('strata');
    }
  }, [hasGco, input?.gcodeName]);

  const bedDeg = bedTempForMaterial(material);

  return (
    <div className={'chamber' + (hasData || hasGco ? '' : ' idle')}>
      <div className="chamber-head">
        <div className="chamber-status">
          <span className="led" />
          {hasGco
            ? (t('gcode_loaded') || 'G-CODE 3D')
            : hasData
              ? (t('printing_cost') || 'SIMULAÇÃO')
              : (t('standby') || 'EM ESPERA')}
          <span style={{ opacity: .55, marginLeft: 4 }}>
            · {hasGco ? geoData.nLayers + ' ' + (t('layers_n') || 'camadas') : lines.length + ' ' + (t('cost_items') || 'custos')}
          </span>
        </div>
        <div className="lcd">
          <span className="lcd-cur">{store.curSymbol()}</span>
          <span className="lcd-num">{I18N.num(result.unitPrice, store.settings, 2)}</span>
        </div>
      </div>

      <div className="build-bay">
        <span className="viewport-tag">
          {threeReady
            ? (hasGco && viewMode === '3d' ? '▸ Chamber Cam · G-code 3D' : hasData ? '▸ Chamber Cam · Estratos 3D' : '▸ Chamber Cam · Live')
            : '▸ Chamber Cam'}
        </span>

        {threeReady ? (
          <ChamberCanvas3D
            geoData={geoData}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            result={result}
            input={input}
            material={material}
            bedDeg={bedDeg}
            hoverKey={hoverKey}
            isModel={isModel}
            hasGco={hasGco}
            playing={playing}
            onTogglePlay={() => setPlaying(p => !p)}
          />
        ) : (
          <ChamberSvgFallback hasData={hasData} result={result} store={store} bedDeg={bedDeg} t={t} />
        )}

        <div className="bed-temp">
          BED {hasData || hasGco ? `${bedDeg}°` : '—'} · {result.weight ? result.weight.toFixed(0) + 'G' : '0G'} · {result.hours ? result.hours.toFixed(1) + 'H' : '0H'}
        </div>

        {!hasData && !hasGco && (
          <div className="chamber-empty-pill mono">{t('empty_calc')}</div>
        )}
      </div>
    </div>
  );
}

window.BuildChamber = BuildChamber;
