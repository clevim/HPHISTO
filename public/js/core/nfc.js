/* Gerador de NFC/RFID para filamentos — formato Anycubic ACE v2 + OpenSpool + JSON */
window.NFC = (function () {

  const MAT_SKU = { PLA: 'PL', PETG: 'PT', ABS: 'AB', TPU: 'TP', ASA: 'AS', PA: 'PA', PC: 'PC', 'PLA+': 'PP', FLEX: 'TP', HIPS: 'AB', TRITAN: 'PT' };
  const COLOR_SKU = [
    { code: 'RD', rgb: [220, 50, 50] }, { code: 'GR', rgb: [70, 170, 80] },
    { code: 'BL', rgb: [60, 110, 200] }, { code: 'WH', rgb: [240, 240, 240] },
    { code: 'BK', rgb: [30, 30, 30] }, { code: 'YL', rgb: [230, 200, 50] },
    { code: 'OR', rgb: [230, 130, 50] }, { code: 'PK', rgb: [225, 100, 160] },
    { code: 'PU', rgb: [150, 100, 210] }, { code: 'LB', rgb: [120, 190, 220] },
  ];

  const TEMP_DEFAULTS = {
    PLA: { ext: [190, 220], bed: [50, 60] }, 'PLA+': { ext: [205, 230], bed: [55, 65] },
    PETG: { ext: [230, 250], bed: [70, 85] }, ABS: { ext: [230, 260], bed: [90, 110] },
    ASA: { ext: [240, 260], bed: [90, 110] }, TPU: { ext: [210, 235], bed: [40, 60] },
    FLEX: { ext: [210, 235], bed: [40, 60] }, TRITAN: { ext: [240, 260], bed: [70, 85] },
    HIPS: { ext: [230, 245], bed: [90, 110] }, PC: { ext: [260, 290], bed: [100, 120] },
    PA: { ext: [250, 280], bed: [80, 100] },
  };

  function hexToRgb(hex) {
    if (!hex) return [240, 240, 240];
    let h = String(hex).replace('#', '').trim();
    if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map(c => c + c).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) return [240, 240, 240];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function nearestColorCode(rgb) {
    let best = COLOR_SKU[0], bd = Infinity;
    for (const c of COLOR_SKU) {
      const d = (c.rgb[0] - rgb[0]) ** 2 + (c.rgb[1] - rgb[1]) ** 2 + (c.rgb[2] - rgb[2]) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    return best.code;
  }

  function toLE16(v) {
    const n = Number.isFinite(Number(v)) ? Number(v) : 0;
    const clamped = Math.max(0, Math.min(65535, Math.round(n)));
    return [clamped & 0xFF, (clamped >> 8) & 0xFF];
  }

  function padASCII(str, len) {
    const clean = String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '');
    const out = [];
    for (let i = 0; i < len; i++) out.push(i < clean.length ? clean.charCodeAt(i) & 0xFF : 0x00);
    return out;
  }

  function normMat(type) {
    const t = String(type || 'PLA').toUpperCase();
    if (MAT_SKU[t]) return t;
    if (t.includes('PETG')) return 'PETG';
    if (t.includes('PLA+')) return 'PLA+';
    if (t.includes('PLA')) return 'PLA';
    if (t.includes('ABS')) return 'ABS';
    if (t.includes('TPU') || t.includes('FLEX')) return 'TPU';
    if (t.includes('ASA')) return 'ASA';
    if (t.includes('TRITAN')) return 'TRITAN';
    if (t.includes('HIPS')) return 'HIPS';
    if (t.includes('PA') || t.includes('NYLON')) return 'PA';
    if (t.includes('PC')) return 'PC';
    return 'PLA';
  }

  function generateSKU(type, colorCode, seq) {
    const matCode = MAT_SKU[normMat(type)] || 'PL';
    const num = seq != null ? String(seq).padStart(3, '0').slice(-3) : String(Math.floor(100 + Math.random() * 900));
    return `AH${matCode}${colorCode}-${num}`;
  }

  // material do app → dados de 1 rolo do filamento ACE
  function fromMaterial(m) {
    const mat = m || {};
    const matKey = normMat(mat.type);
    const rgb = hexToRgb(mat.color || mat.colorHex);
    const colorCode = nearestColorCode(rgb);
    const td = TEMP_DEFAULTS[matKey] || TEMP_DEFAULTS.PLA;

    const spoolW = Math.max(50, Number(mat.spoolWeight) || 1000);
    const spools = mat.spools != null ? Math.max(0, Number(mat.spools) || 0) : 1;
    const totalAll = spoolW * spools;
    const remAll = (mat.remainingG !== '' && mat.remainingG != null && Number.isFinite(Number(mat.remainingG)))
      ? Math.max(0, Number(mat.remainingG))
      : totalAll;
    // Uma tag representa 1 carretel físico (nunca ultrapassa spoolW)
    const spoolRem = remAll <= 0 ? 0 : (remAll % spoolW === 0 ? spoolW : Math.min(spoolW, remAll % spoolW));

    const dens = Math.max(0.1, Number(mat.density) || 1.24);
    const diam = Math.max(0.1, Number(mat.diameter) || 1.75);
    const r = diam / 2;
    const area = Math.PI * r * r;
    const lenTotal = Math.round((spoolW / dens) / area);
    const lenRem = Math.round((spoolRem / dens) / area);

    return {
      brand: (mat.brand && mat.brand.trim()) ? mat.brand.trim().slice(0, 4).toUpperCase() : 'AC',
      material: matKey,
      color: { r: rgb[0], g: rgb[1], b: rgb[2] },
      colorCode,
      extruder: {
        min: mat.extMin != null && mat.extMin !== '' ? Number(mat.extMin) : td.ext[0],
        max: mat.extMax != null && mat.extMax !== '' ? Number(mat.extMax) : td.ext[1],
      },
      bed: {
        min: mat.bedMin != null && mat.bedMin !== '' ? Number(mat.bedMin) : td.bed[0],
        max: mat.bedMax != null && mat.bedMax !== '' ? Number(mat.bedMax) : td.bed[1],
      },
      diameter: Math.round(diam * 100),
      totalLength: lenTotal,
      remainingLength: Math.min(lenTotal, lenRem),
      weight: Math.round(spoolW),
      sku: mat.sku || generateSKU(mat.type, colorCode),
    };
  }

  function buildACETag(data) {
    const pages = {};
    pages[4] = [0x7B, 0x00, 0x65, 0x00];
    const skuBytes = padASCII(data.sku, 12);
    pages[5] = skuBytes.slice(0, 4);
    pages[6] = skuBytes.slice(4, 8);
    pages[7] = skuBytes.slice(8, 12);
    pages[8] = [0, 0, 0, 0];
    pages[10] = padASCII(String(data.brand || 'AC').substring(0, 4), 4);
    pages[15] = padASCII(String(data.material || 'PLA').substring(0, 4), 4);
    pages[20] = [0xFF, data.color.r, data.color.g, data.color.b];
    pages[24] = [...toLE16(data.extruder.min), ...toLE16(data.extruder.max)];
    pages[29] = [...toLE16(data.bed.min), ...toLE16(data.bed.max)];
    pages[30] = [...toLE16(data.diameter), ...toLE16(data.totalLength)];
    pages[31] = [...toLE16(data.weight), ...toLE16(data.remainingLength)];
    return pages;
  }

  function serializeBytes(pages) {
    const buf = new Uint8Array(28 * 4);
    Object.keys(pages).forEach(k => {
      const page = +k, off = (page - 4) * 4;
      if (off >= 0 && off < buf.length) pages[k].forEach((b, i) => { buf[off + i] = b; });
    });
    return buf;
  }

  const hx = (b) => b.toString(16).toUpperCase().padStart(2, '0');

  function pageRows(pages) {
    return Object.keys(pages).map(Number).sort((a, b) => a - b).map(p => ({
      page: p, bytes: pages[p], hex: pages[p].map(hx).join(' '),
      ascii: pages[p].map(b => (b >= 32 && b < 127) ? String.fromCharCode(b) : '·').join(''),
    }));
  }

  function fullHexDump(pages) {
    const buf = serializeBytes(pages);
    const lines = [];
    for (let p = 4; p <= 31; p++) {
      const off = (p - 4) * 4;
      const row = [buf[off], buf[off + 1], buf[off + 2], buf[off + 3]];
      lines.push(`Page ${String(p).padStart(2, '0')}: ${row.map(hx).join(' ')}`);
    }
    return lines.join('\n');
  }

  function nfcSupported() {
    return typeof window !== 'undefined' && 'NDEFReader' in window;
  }

  function colorHex(data) {
    return [data.color.r, data.color.g, data.color.b].map(x => Math.max(0, Math.min(255, Number(x) || 0)).toString(16).padStart(2, '0').toUpperCase()).join('');
  }

  function ctx(data, name) {
    return {
      name: name || data.material, sku: data.sku, brand: data.brand, material: data.material,
      colorHex: colorHex(data), colorR: data.color.r, colorG: data.color.g, colorB: data.color.b,
      extMin: Number(data.extruder.min) || 0, extMax: Number(data.extruder.max) || 0,
      bedMin: Number(data.bed.min) || 0, bedMax: Number(data.bed.max) || 0,
      diameter: ((Number(data.diameter) || 175) / 100).toFixed(2),
      weightG: Number(data.weight) || 0, lengthM: Number(data.totalLength) || 0,
    };
  }

  function renderTpl(tpl, c) {
    return String(tpl).replace(/\{(\w+)\}/g, (m, k) => {
      if (!(k in c)) return m;
      const val = c[k];
      if (typeof val === 'number') return String(val);
      return JSON.stringify(String(val)).slice(1, -1);
    });
  }

  const PLACEHOLDERS = ['name', 'sku', 'brand', 'material', 'colorHex', 'colorR', 'colorG', 'colorB', 'extMin', 'extMax', 'bedMin', 'bedMax', 'diameter', 'weightG', 'lengthM'];

  const BUILTINS = [
    { id: 'ace', name: 'Anycubic ACE (v2)', kind: 'binary', builtin: true },
    { id: 'openspool', name: 'OpenSpool (NDEF)', kind: 'json', builtin: true },
    { id: 'generic', name: 'JSON (NDEF)', kind: 'json', builtin: true },
  ];

  function allFormats(custom) {
    return [...BUILTINS, ...((custom || []).map(c => ({ ...c, kind: 'json', builtin: false })))];
  }
  function findFormat(id, custom) {
    return allFormats(custom).find(f => f.id === id) || BUILTINS[0];
  }

  function buildOutput(fmt, data, name) {
    if (!fmt || fmt.kind === 'binary' || fmt.id === 'ace') {
      const pages = buildACETag(data);
      return { kind: 'binary', pages, rows: pageRows(pages), dump: fullHexDump(pages), bytes: serializeBytes(pages) };
    }
    const c = ctx(data, name);
    let obj;
    if (fmt.id === 'openspool') {
      obj = {
        version: '1.0', protocol: 'openspool', type: data.material, color_hex: colorHex(data),
        brand: data.brand === 'AC' ? 'Generic' : data.brand,
        min_temp: Number(data.extruder.min) || 0, max_temp: Number(data.extruder.max) || 0,
      };
    } else if (fmt.template) {
      const rendered = renderTpl(fmt.template, c);
      try { obj = JSON.parse(rendered); }
      catch { return { kind: 'json', error: 'JSON inválido no template', text: rendered }; }
    } else {
      obj = {
        name: c.name, sku: data.sku, brand: data.brand, material: data.material, color: '#' + colorHex(data),
        extruder: [Number(data.extruder.min) || 0, Number(data.extruder.max) || 0],
        bed: [Number(data.bed.min) || 0, Number(data.bed.max) || 0],
        diameter_mm: +((Number(data.diameter) || 175) / 100).toFixed(2),
        weight_g: Number(data.weight) || 0, length_m: Number(data.totalLength) || 0,
      };
    }
    return { kind: 'json', obj, text: JSON.stringify(obj, null, 2) };
  }

  return {
    fromMaterial, buildACETag, serializeBytes, pageRows, fullHexDump, generateSKU,
    normMat, hexToRgb, nearestColorCode, nfcSupported, TEMP_DEFAULTS, MAT_SKU,
    allFormats, findFormat, buildOutput, colorHex, PLACEHOLDERS, BUILTINS,
  };
})();
