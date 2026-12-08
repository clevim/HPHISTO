/* SpoolHub3D v3 — Carretel CNC usinado com 12 voltas 3D reais, shader Silk anti-estouro, PMREM e inércia */

(function () {
  const { useState, useEffect, useRef } = React;

  let _pixelCtx = null;
  function parseCssColorToRgb(val, fallback) {
    const raw = String(val || '').trim();
    if (/^#[0-9a-f]{6}$/i.test(raw)) {
      return [
        parseInt(raw.slice(1, 3), 16) / 255,
        parseInt(raw.slice(3, 5), 16) / 255,
        parseInt(raw.slice(5, 7), 16) / 255,
      ];
    }
    try {
      if (!_pixelCtx) {
        const cv = document.createElement('canvas');
        cv.width = 1; cv.height = 1;
        _pixelCtx = cv.getContext('2d', { willReadFrequently: true });
      }
      _pixelCtx.clearRect(0, 0, 1, 1);
      _pixelCtx.fillStyle = '#000000';
      _pixelCtx.fillStyle = raw;
      _pixelCtx.fillRect(0, 0, 1, 1);
      const data = _pixelCtx.getImageData(0, 0, 1, 1).data;
      if (data && data[3] > 0) {
        return [data[0] / 255, data[1] / 255, data[2] / 255];
      }
    } catch { /* ignore */ }
    return fallback || [0.91, 0.64, 0.23];
  }

  const COIL_VERT = `
    varying vec3 vNormal;
    varying vec3 vTangent;
    varying vec3 vViewPos;
    varying vec3 vLocalPos;
    void main() {
      vLocalPos = position;
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      vViewPos = -mvPos.xyz;
      vNormal = normalize(normalMatrix * normal);
      vec2 radial = position.xy;
      float rLen = length(radial);
      vec3 localTan = rLen > 0.001 ? vec3(-radial.y / rLen, radial.x / rLen, 0.0) : vec3(1.0, 0.0, 0.0);
      vTangent = normalize(normalMatrix * localTan);
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  const COIL_FRAG = `
    uniform float uTime;
    uniform vec3 uAccent;
    uniform float uHoverBoost;
    uniform float uLightTheme;
    uniform float uStockFrac;
    uniform float uOuterR;
    varying vec3 vNormal;
    varying vec3 vTangent;
    varying vec3 vViewPos;
    varying vec3 vLocalPos;

    void main() {
      vec3 N = normalize(vNormal);
      vec3 T = normalize(vTangent);
      vec3 V = normalize(vViewPos);
      float r = length(vLocalPos.xy);
      float theta = atan(vLocalPos.y, vLocalPos.x);

      // Fios individuais de filamento com sulcos profundos (sem estourar p/ branco/amarelo chapado)
      float isWall = abs(vLocalPos.z) < 0.175 ? 1.0 : 0.0;
      float wraps = 52.0 * max(0.4, uStockFrac);
      float spiralPhase = (r * wraps + theta / 6.2831853) * 6.2831853;
      float axialPhase = vLocalPos.z * 115.0;
      float groovePhase = mix(spiralPhase, axialPhase, isWall);
      float ridge = pow(0.5 + 0.5 * sin(groovePhase), 1.55);

      vec3 perturb = N * (0.20 * cos(groovePhase));
      vec3 shiftedT = normalize(T + N * (0.22 * sin(groovePhase)));
      vec3 shadedN = normalize(N + perturb);

      vec3 L1 = normalize(vec3(0.52, 0.78, 0.85));
      vec3 L2 = normalize(vec3(-0.75, -0.35, 0.45));
      float diff1 = max(dot(shadedN, L1), 0.0);
      float diff2 = max(dot(shadedN, L2), 0.0) * 0.30;

      // Kajiya-Kay especular controlado para efeito seda realista
      vec3 H = normalize(L1 + V);
      float tDotH = clamp(dot(shiftedT, H), -1.0, 1.0);
      float sinTH = sqrt(max(0.0, 1.0 - tDotH * tDotH));
      float kajiya = pow(sinTH, 34.0) * (0.35 + 0.45 * ridge);

      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);

      // Pulso sutil de forja ao longo do enrolamento
      float wave = fract(theta / 6.2831853 - uTime * 0.14 + r * 0.36);
      float pulse = smoothstep(0.0, 0.07, wave) * (1.0 - smoothstep(0.07, 0.30, wave));
      pulse *= (0.35 + 0.65 * ridge);

      vec3 deepCrevice = uAccent * (uLightTheme > 0.5 ? 0.28 : 0.14);
      vec3 threadBody = uAccent * mix(0.28, 0.86, ridge);
      vec3 col = mix(deepCrevice, threadBody, 0.24 + 0.76 * diff1 + diff2);
      col += mix(uAccent, vec3(1.0), 0.52) * kajiya * (0.42 + 0.35 * uHoverBoost);
      col += mix(uAccent, vec3(1.0, 0.90, 0.68), 0.45) * pulse * (0.22 + 0.48 * uHoverBoost);
      col += uAccent * fresnel * (0.22 + 0.18 * uHoverBoost);

      // AO profundo na cavidade das flanges e núcleo
      float radialAo = smoothstep(0.92, 1.06, r) * smoothstep(uOuterR + 0.02, max(0.96, uOuterR - 0.16), r);
      float axialAo = smoothstep(0.21, 0.07, abs(vLocalPos.z));
      float edgeAo = mix(radialAo, axialAo, isWall);
      col *= mix(0.38, 1.0, edgeAo);

      // Shoulder suave para nunca clipar cor
      col = col / (1.0 + col * 0.26);
      gl_FragColor = vec4(col, 0.99);
    }
  `;

  const STRAND_VERT = `
    uniform float uTime;
    uniform float uSeed;
    uniform float uActive;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vec3 pos = position;
      float env = sin(uv.x * 3.14159265);
      float amp = (0.018 + 0.014 * uActive) * env;
      pos.z += sin(uv.x * 8.0 - uTime * 2.0 + uSeed) * amp;
      pos.y += cos(uv.x * 6.0 + uTime * 1.5 + uSeed) * amp * 0.45;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    }
  `;

  const STRAND_FRAG = `
    uniform float uTime;
    uniform float uSeed;
    uniform float uActive;
    uniform float uDim;
    uniform vec3 uAccent;
    uniform float uLightTheme;
    varying vec2 vUv;
    void main() {
      float flow = fract(vUv.x * 1.35 - uTime * (0.38 + 0.42 * uActive) + uSeed * 0.19);
      float spark = smoothstep(0.0, 0.07, flow) * (1.0 - smoothstep(0.07, 0.32, flow));
      vec3 base = mix(vec3(uLightTheme > 0.5 ? 0.52 : 0.24), uAccent, 0.30 + 0.70 * uActive);
      vec3 glow = mix(uAccent, vec3(1.0), 0.55) * spark * (0.55 + 0.95 * uActive);
      float alpha = (0.24 + 0.62 * uActive + 0.38 * spark) * uDim;
      alpha *= smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
      gl_FragColor = vec4(base + glow, clamp(alpha, 0.0, 0.95));
    }
  `;

  function buildStudioEnvMap(THREE, renderer) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x11100e);
      const panelGeo = new THREE.PlaneGeometry(6, 4);
      const warmMat = new THREE.MeshBasicMaterial({ color: 0xffe4bd, side: THREE.DoubleSide });
      const coolMat = new THREE.MeshBasicMaterial({ color: 0x7da4cc, side: THREE.DoubleSide });
      const p1 = new THREE.Mesh(panelGeo, warmMat); p1.position.set(3.5, 4.5, 4); p1.lookAt(0, 0, 0);
      const p2 = new THREE.Mesh(panelGeo, coolMat); p2.position.set(-4.5, -2.5, 3); p2.lookAt(0, 0, 0);
      envScene.add(p1, p2);
      const rt = pmrem.fromScene(envScene, 0.04);
      panelGeo.dispose(); warmMat.dispose(); coolMat.dispose(); pmrem.dispose();
      return rt;
    } catch {
      return null;
    }
  }

  function makeMachinedFlangeShape(THREE, winCount) {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 1.60, 0, Math.PI * 2, false);
    const innerHole = new THREE.Path();
    innerHole.absarc(0, 0, 0.90, 0, Math.PI * 2, true);
    shape.holes.push(innerHole);

    // 6 fendas radiais estreitas e elegantes entre raios sólidos CNC
    const rIn = 1.12, rOut = 1.44;
    const step = (Math.PI * 2) / winCount;
    const halfSpan = step * 0.185;
    for (let i = 0; i < winCount; i++) {
      const aMid = i * step;
      const a0 = aMid - halfSpan;
      const a1 = aMid + halfSpan;
      const win = new THREE.Path();
      win.absarc(0, 0, rOut, a0, a1, false);
      win.absarc(0, 0, rIn, a1, a0, true);
      win.closePath();
      shape.holes.push(win);
    }
    return shape;
  }

  function SpoolSvgFallback({ nodes, polar, stockPct, hoveredIdx }) {
    const spiralD = (() => {
      const turns = 9, rIn = 103;
      const rOut = rIn + Math.max(0.14, Math.min(1, stockPct / 100)) * 34;
      const steps = turns * 48;
      let d = '';
      for (let s = 0; s <= steps; s++) {
        const f = s / steps;
        const ang = f * turns * 2 * Math.PI;
        const r = rIn + (rOut - rIn) * f;
        const x = 150 + r * Math.cos(ang), y = 150 + r * Math.sin(ang);
        d += (s === 0 ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2) + ' ';
      }
      return d;
    })();
    const strandD = (a, b) => {
      const dx = b.x - a.x, dy = b.y - a.y;
      return `M${a.x.toFixed(2)} ${a.y.toFixed(2)} Q${(a.x + dx * 0.5).toFixed(2)} ${(a.y + dy * 0.5).toFixed(2)} ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
    };

    return (
      <>
        <div className="spool-glow" />
        <svg className="spool-strands" viewBox="0 0 100 100" preserveAspectRatio="none">
          {nodes.map((n, i) => {
            const a = polar(24, i), b = polar(35.8, i);
            const d0 = strandD(a, b);
            const isHot = hoveredIdx === i;
            return (
              <g key={n.id} style={{ opacity: hoveredIdx == null || isHot ? 1 : 0.35, transition: 'opacity .18s' }}>
                <path className="strand-base" d={d0} />
                <path className="strand-flow" d={d0} style={{ animationDelay: (i * -0.42) + 's', strokeWidth: isHot ? 1.1 : 0.7 }} />
              </g>
            );
          })}
        </svg>
        <svg className="spool-art" viewBox="0 0 300 300">
          <g className="spool-spin">
            <circle cx="150" cy="150" r="145" className="sp-flange" />
            <circle cx="150" cy="150" r="137" className="sp-flange-in" />
            <circle cx="150" cy="150" r="137" className="sp-wind-mass" />
            <path d={spiralD} className="sp-spiral" />
            <path d={spiralD} className="sp-spiral-glow" pathLength="1000" />
            {Array.from({ length: 8 }).map((_, i) => {
              const a = (i * 45 - 90) * Math.PI / 180;
              return <circle key={i} cx={150 + 141 * Math.cos(a)} cy={150 + 141 * Math.sin(a)} r="6" className="sp-hole" />;
            })}
            <circle cx="150" cy="150" r="104" className="sp-core-shadow" />
            <circle cx="150" cy="150" r="102" className="sp-core-ring" />
          </g>
        </svg>
      </>
    );
  }

  function SpoolHub3D({ nodes, polar, stockPct, hoveredIdx, theme, accent }) {
    const canvasRef = useRef(null);
    const [threeReady, setThreeReady] = useState(() => !!window.THREE);
    const [webglFailed, setWebglFailed] = useState(false);

    const reducedMotion = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;

    const propsRef = useRef({ hoveredIdx, stockPct, theme, accent });
    propsRef.current = { hoveredIdx, stockPct, theme, accent };

    useEffect(() => {
      if (window.THREE) { setThreeReady(true); return; }
      const onReady = () => setThreeReady(true);
      window.addEventListener('hfsto:three-ready', onReady);
      return () => window.removeEventListener('hfsto:three-ready', onReady);
    }, []);

    useEffect(() => {
      if (!threeReady || webglFailed || reducedMotion || !window.THREE) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const THREE = window.THREE;

      let renderer;
      try {
        renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
      } catch {
        setWebglFailed(true);
        return;
      }
      if (!renderer.getContext()) {
        setWebglFailed(true);
        return;
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace || THREE.LinearSRGBColorSpace;
      if (THREE.ACESFilmicToneMapping !== undefined) {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.98;
      }

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
      camera.position.set(0, 0, 10.6);

      const disposables = [];
      const envRT = buildStudioEnvMap(THREE, renderer);
      if (envRT) {
        scene.environment = envRT.texture;
        disposables.push(envRT);
      }

      const resize = () => {
        const w = canvas.clientWidth || 500;
        const h = canvas.clientHeight || 500;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
      };
      resize();
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
      if (ro) ro.observe(canvas);

      const ambient = new THREE.AmbientLight(0xffffff, 0.65);
      const key = new THREE.DirectionalLight(0xfff4e0, 1.9);
      key.position.set(4, 5.5, 7);
      const rim = new THREE.DirectionalLight(0xffb86c, 1.05);
      rim.position.set(-5, -3.5, 3);
      scene.add(ambient, key, rim);

      const spoolTiltGroup = new THREE.Group();
      scene.add(spoolTiltGroup);
      const spoolGroup = new THREE.Group();
      spoolTiltGroup.add(spoolGroup);

      // Flanges CNC usinadas com 6 fendas finas + colarinho metálico + rebites sextavados
      const flangeShape = makeMachinedFlangeShape(THREE, 6);
      const flangeGeo = new THREE.ExtrudeGeometry(flangeShape, {
        depth: 0.058,
        bevelEnabled: true,
        bevelSegments: 2,
        steps: 1,
        bevelSize: 0.016,
        bevelThickness: 0.016,
        curveSegments: 56,
      });
      flangeGeo.center();
      disposables.push(flangeGeo);

      const flangeMat = new THREE.MeshStandardMaterial({
        color: 0x221e1a,
        metalness: 0.62,
        roughness: 0.30,
      });
      disposables.push(flangeMat);

      const frontFlange = new THREE.Mesh(flangeGeo, flangeMat);
      frontFlange.position.z = 0.25;
      const backFlange = new THREE.Mesh(flangeGeo, flangeMat);
      backFlange.position.z = -0.25;
      spoolGroup.add(frontFlange, backFlange);

      const rimGeo = new THREE.TorusGeometry(1.60, 0.021, 14, 72);
      const hubCollarGeo = new THREE.TorusGeometry(0.91, 0.024, 14, 64);
      const rimMat = new THREE.MeshStandardMaterial({ color: 0x8b7e6f, metalness: 0.84, roughness: 0.22 });
      disposables.push(rimGeo, hubCollarGeo, rimMat);
      const frontRim = new THREE.Mesh(rimGeo, rimMat); frontRim.position.z = 0.285;
      const backRim = new THREE.Mesh(rimGeo, rimMat); backRim.position.z = -0.285;
      const hubCollar = new THREE.Mesh(hubCollarGeo, rimMat); hubCollar.position.z = 0.285;
      spoolGroup.add(frontRim, backRim, hubCollar);

      // 6 rebites sextavados nos raios sólidos da flange
      const boltGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.024, 6);
      boltGeo.rotateX(Math.PI / 2);
      disposables.push(boltGeo);
      for (let i = 0; i < 6; i++) {
        const a = (i + 0.5) * ((Math.PI * 2) / 6);
        const bolt = new THREE.Mesh(boltGeo, rimMat);
        bolt.position.set(Math.cos(a) * 1.28, Math.sin(a) * 1.28, 0.292);
        spoolGroup.add(bolt);
      }

      // Massa real de filamento: base sulcada + 12 anéis Torus 3D concêntricos em camadas
      const coilGeo = new THREE.CylinderGeometry(1.44, 1.44, 0.40, 72, 1, true);
      coilGeo.rotateX(Math.PI / 2);
      const coilFaceGeo = new THREE.RingGeometry(0.94, 1.44, 72, 24);
      disposables.push(coilGeo, coilFaceGeo);

      const coilUniforms = {
        uTime: { value: 0 },
        uAccent: { value: new THREE.Color(0xe8a33b) },
        uHoverBoost: { value: 0 },
        uLightTheme: { value: 0 },
        uStockFrac: { value: 0.8 },
        uOuterR: { value: 1.44 },
      };
      const coilMat = new THREE.ShaderMaterial({
        vertexShader: COIL_VERT,
        fragmentShader: COIL_FRAG,
        uniforms: coilUniforms,
        side: THREE.DoubleSide,
        transparent: true,
      });
      disposables.push(coilMat);

      const coilGroup = new THREE.Group();
      const coilWall = new THREE.Mesh(coilGeo, coilMat);
      const coilFront = new THREE.Mesh(coilFaceGeo, coilMat); coilFront.position.z = 0.165;
      const coilBack = new THREE.Mesh(coilFaceGeo, coilMat); coilBack.position.z = -0.165;
      coilGroup.add(coilWall, coilFront, coilBack);

      // 12 voltas físicas empilhadas em profundidade Z para silhueta de fios reais
      for (let rIdx = 0; rIdx < 12; rIdx++) {
        const rad = 0.97 + rIdx * 0.041;
        const zOff = (rIdx % 2 === 0 ? 1 : -1) * (0.04 + (rIdx % 3) * 0.045);
        const tGeo = new THREE.TorusGeometry(rad, 0.023, 10, 64);
        disposables.push(tGeo);
        const tMeshF = new THREE.Mesh(tGeo, coilMat);
        tMeshF.position.z = 0.175 + zOff * 0.25;
        coilGroup.add(tMeshF);
      }
      spoolGroup.add(coilGroup);

      // Fios radiais limpos saindo da borda da flange (r=25%) até a borda externa do ícone (r=35.8%)
      const strandTiltGroup = new THREE.Group();
      scene.add(strandTiltGroup);
      const strandMeshes = [];
      const halfVisHeight = Math.tan((34 * Math.PI / 180) / 2) * 10.6;
      const worldSpan = halfVisHeight * 2;

      nodes.forEach((_, i) => {
        const a = polar(25.0, i);
        const b = polar(35.8, i);
        const toWorld = (pt) => new THREE.Vector3(
          ((pt.x - 50) / 100) * worldSpan,
          -((pt.y - 50) / 100) * worldSpan,
          0
        );
        const p0 = toWorld(a); p0.z = 0.12;
        const p3 = toWorld(b); p3.z = 0.02;
        const mid1 = p0.clone().lerp(p3, 0.38); mid1.z = 0.24;
        const mid2 = p0.clone().lerp(p3, 0.72); mid2.z = -0.03;

        const curve = new THREE.CatmullRomCurve3([p0, mid1, mid2, p3]);
        const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.013, 6, false);
        const uniforms = {
          uTime: { value: 0 },
          uSeed: { value: i * 1.7 + 0.3 },
          uActive: { value: 0 },
          uDim: { value: 1 },
          uAccent: { value: new THREE.Color(0xe8a33b) },
          uLightTheme: { value: 0 },
        };
        const mat = new THREE.ShaderMaterial({
          vertexShader: STRAND_VERT,
          fragmentShader: STRAND_FRAG,
          uniforms,
          transparent: true,
          depthWrite: false,
        });
        disposables.push(tubeGeo, mat);
        const mesh = new THREE.Mesh(tubeGeo, mat);
        strandTiltGroup.add(mesh);
        strandMeshes.push({ mesh, uniforms, idx: i });
      });

      const pointer = { x: 0, y: 0 };
      const drag = { active: false, lastAngle: 0, vel: 0 };
      const parentEl = canvas.parentElement;
      const stageAngle = (clientX, clientY) => {
        if (!parentEl) return 0;
        const rect = parentEl.getBoundingClientRect();
        return Math.atan2(clientY - (rect.top + rect.height / 2), clientX - (rect.left + rect.width / 2));
      };
      const onPointerDown = (e) => {
        if (e.target && e.target.closest && (e.target.closest('.spool-node') || e.target.closest('.spool-core'))) return;
        drag.active = true;
        drag.lastAngle = stageAngle(e.clientX, e.clientY);
      };
      const onPointerMove = (e) => {
        if (!parentEl) return;
        const rect = parentEl.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
        pointer.y = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
        if (drag.active) {
          const curA = stageAngle(e.clientX, e.clientY);
          let da = curA - drag.lastAngle;
          if (da > Math.PI) da -= Math.PI * 2;
          if (da < -Math.PI) da += Math.PI * 2;
          drag.lastAngle = curA;
          spinAngle -= da;
          drag.vel = Math.max(-5.5, Math.min(5.5, -da * 40));
        }
      };
      const onPointerUp = () => { drag.active = false; };
      const onPointerLeave = () => { pointer.x = 0; pointer.y = 0; drag.active = false; };
      if (parentEl) {
        parentEl.addEventListener('pointerdown', onPointerDown);
        parentEl.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        parentEl.addEventListener('pointerleave', onPointerLeave);
      }

      let rafId = 0;
      let inView = true;
      let spinAngle = 0;
      let lastT = performance.now();
      let tiltX = 0.24, tiltY = 0;
      let hoverBoost = 0;

      const syncThemeColors = () => {
        const cs = getComputedStyle(document.documentElement);
        const accentRgb = parseCssColorToRgb(cs.getPropertyValue('--accent'), [0.91, 0.64, 0.23]);
        const isLight = propsRef.current.theme === 'paper' ? 1 : 0;
        coilUniforms.uAccent.value.setRGB(accentRgb[0], accentRgb[1], accentRgb[2]);
        coilUniforms.uLightTheme.value = isLight;
        strandMeshes.forEach(s => {
          s.uniforms.uAccent.value.setRGB(accentRgb[0], accentRgb[1], accentRgb[2]);
          s.uniforms.uLightTheme.value = isLight;
        });

        if (propsRef.current.theme === 'paper') {
          flangeMat.color.setHex(0xd6d0c4);
          flangeMat.metalness = 0.28;
          flangeMat.roughness = 0.40;
          rimMat.color.setHex(0x9a9386);
        } else if (propsRef.current.theme === 'blueprint') {
          flangeMat.color.setHex(0x162436);
          flangeMat.metalness = 0.60;
          flangeMat.roughness = 0.28;
          rimMat.color.setHex(0x527399);
        } else {
          flangeMat.color.setHex(0x221d18);
          flangeMat.metalness = 0.62;
          flangeMat.roughness = 0.30;
          rimMat.color.setHex(0x887968);
        }
      };

      let prevTheme = null, prevAccent = null;
      const scheduleNext = () => {
        if (!rafId && inView && !document.hidden) {
          lastT = performance.now();
          rafId = requestAnimationFrame(animate);
        }
      };
      const animate = (now) => {
        rafId = 0;
        if (document.hidden || !inView) return;
        rafId = requestAnimationFrame(animate);
        const dt = Math.min(0.05, (now - lastT) / 1000);
        lastT = now;

        const { hoveredIdx: hIdx, stockPct: pct, theme: curTheme, accent: curAccent } = propsRef.current;
        if (curTheme !== prevTheme || curAccent !== prevAccent) {
          syncThemeColors();
          prevTheme = curTheme;
          prevAccent = curAccent;
        }

        const tSec = now * 0.001;
        const targetBoost = hIdx != null ? 1 : 0;
        hoverBoost += (targetBoost - hoverBoost) * Math.min(1, dt * 6);

        const sFrac = Math.max(0.24, Math.min(1, (Number(pct) || 0) / 100));
        const coilScale = 0.72 + 0.28 * sFrac;
        coilGroup.scale.set(coilScale, coilScale, 1);
        coilUniforms.uTime.value = tSec;
        coilUniforms.uHoverBoost.value = hoverBoost;
        coilUniforms.uStockFrac.value = sFrac;
        coilUniforms.uOuterR.value = 1.44 * coilScale;

        let targetTiltX = pointer.y * 0.16 + 0.24;
        let targetTiltY = pointer.x * 0.20;
        if (hIdx != null && nodes[hIdx]) {
          const p = polar(1, hIdx);
          targetTiltY = (p.x - 50) * 0.28;
          targetTiltX = -(p.y - 50) * 0.26 + 0.18;
        }
        tiltX += (targetTiltX - tiltX) * Math.min(1, dt * 5.5);
        tiltY += (targetTiltY - tiltY) * Math.min(1, dt * 5.5);

        if (!drag.active) {
          spinAngle += dt * (0.20 + 0.42 * hoverBoost + drag.vel);
          drag.vel *= Math.exp(-3.2 * dt);
          if (Math.abs(drag.vel) < 0.002) drag.vel = 0;
        }
        spoolTiltGroup.rotation.x = tiltX;
        spoolTiltGroup.rotation.y = tiltY;
        spoolGroup.rotation.z = -spinAngle;

        strandTiltGroup.rotation.x = tiltX * 0.25;
        strandTiltGroup.rotation.y = tiltY * 0.25;

        strandMeshes.forEach(s => {
          const isHot = hIdx === s.idx ? 1 : 0;
          const dimTarget = hIdx == null ? 1 : (isHot ? 1 : 0.30);
          s.uniforms.uTime.value = tSec;
          s.uniforms.uActive.value += (isHot - s.uniforms.uActive.value) * Math.min(1, dt * 8);
          s.uniforms.uDim.value += (dimTarget - s.uniforms.uDim.value) * Math.min(1, dt * 8);
        });

        renderer.render(scene, camera);
      };

      const io = typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            inView = entries.some(e => e.isIntersecting);
            if (inView) scheduleNext();
          }, { threshold: 0.05 })
        : null;
      if (io) io.observe(canvas);
      const onVis = () => { if (!document.hidden && inView) scheduleNext(); };
      document.addEventListener('visibilitychange', onVis);

      syncThemeColors();
      scheduleNext();

      return () => {
        if (rafId) cancelAnimationFrame(rafId);
        if (ro) ro.disconnect();
        if (io) io.disconnect();
        document.removeEventListener('visibilitychange', onVis);
        if (parentEl) {
          parentEl.removeEventListener('pointerdown', onPointerDown);
          parentEl.removeEventListener('pointermove', onPointerMove);
          parentEl.removeEventListener('pointerleave', onPointerLeave);
        }
        window.removeEventListener('pointerup', onPointerUp);
        disposables.forEach(d => { try { d.dispose(); } catch { /* ignore */ } });
        try { renderer.dispose(); } catch { /* ignore */ }
      };
    }, [threeReady, webglFailed, reducedMotion, nodes.length]);

    if (!threeReady || webglFailed || reducedMotion) {
      return <SpoolSvgFallback nodes={nodes} polar={polar} stockPct={stockPct} hoveredIdx={hoveredIdx} />;
    }

    return (
      <>
        <div className="spool-glow" />
        <canvas ref={canvasRef} className="spool-canvas3d" aria-hidden="true" />
      </>
    );
  }

  window.SpoolHub3D = SpoolHub3D;
})();
