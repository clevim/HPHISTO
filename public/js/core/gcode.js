/* Parser de G-code (Cura, Prusa/Super/Orca, Bambu, Anycubic Slicer Next) — UMD (Browser + Node) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GCODE = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const HEAD_CHARS = 64 * 1024;
  const TAIL_CHARS = 512 * 1024; // Orca/Bambu colocam o bloco de config e flush_volumes no fim

  function parseFloats(s) {
    if (!s) return [];
    const out = [];
    for (const part of String(s).split(/[,;]/)) {
      const clean = part.trim().replace(/^"+|"+$/g, '');
      const v = parseFloat(clean);
      out.push(Number.isFinite(v) ? v : 0);
    }
    return out;
  }

  function parseStrs(s) {
    if (!s) return [];
    const sep = String(s).includes(';') ? ';' : ',';
    return String(s).split(sep).map(p => p.trim().replace(/^"+|"+$/g, ''));
  }

  function parseTimeStr(txt) {
    if (!txt) return 0;
    let secs = 0;
    const re = /(\d+)\s*([dhms])/gi;
    let m;
    while ((m = re.exec(txt)) !== null) {
      const val = parseInt(m[1], 10);
      const u = m[2].toLowerCase();
      secs += val * (u === 'd' ? 86400 : u === 'h' ? 3600 : u === 'm' ? 60 : 1);
    }
    return secs;
  }

  function scanToolSequence(text) {
    const seq = [];
    const n = text.length;
    let pos = 0;
    while (pos < n) {
      let end = text.indexOf('\n', pos);
      if (end === -1) end = n;
      if (text[pos] === 'T' || text[pos] === 't') {
        const line = text.slice(pos, end).trim();
        const m = /^T(\d{1,2})(?:\s*;.*|\s*)$/i.exec(line);
        if (m) {
          const tool = parseInt(m[1], 10);
          if (seq.length === 0 || seq[seq.length - 1] !== tool) seq.push(tool);
        }
      }
      pos = end + 1;
    }
    return seq;
  }

  function flushGrams(parsed, densities) {
    const mtx = (parsed && parsed.flushMatrix) || [];
    const seq = (parsed && parsed.toolSequence) || [];
    const n = mtx.length ? Math.round(Math.sqrt(mtx.length)) : 0;
    const toolCount = Math.max((parsed && parsed.grams && parsed.grams.length) || 0, n, 1);
    const out = new Array(toolCount).fill(0);
    if (!n || n * n !== mtx.length || seq.length < 2) return out;
    const mult = (parsed && parsed.flushMultiplier) || 1;
    for (let i = 0; i < seq.length - 1; i++) {
      const a = seq[i];
      const b = seq[i + 1];
      if (a >= 0 && a < n && b >= 0 && b < n) {
        const d = (densities && densities[b]) ? densities[b] : 1.24;
        out[b] += mtx[a * n + b] * mult * d / 1000;
      }
    }
    return out;
  }

  function parseGcode(text) {
    const empty = {
      weightG: null, lengthM: null, timeHours: null, timeMinutes: null,
      grams: [], types: [], colours: [], costPerKg: [], density: [], diameter: [],
      settingsIds: [], flushMatrix: [], flushMultiplier: 1, toolSequence: [],
      flushG: [], layers: 0, slicer: '', raw: {},
    };
    if (typeof text !== 'string' || !text) return empty;

    const head = text.length <= HEAD_CHARS + TAIL_CHARS
      ? text
      : text.slice(0, HEAD_CHARS) + '\n' + text.slice(-TAIL_CHARS);

    const kv = Object.create(null);
    const kvRe = /^;\s*([^=:\r\n]+?)\s*[=:]\s*(.*)$/gm;
    let km;
    while ((km = kvRe.exec(head)) !== null) {
      const k = km[1].trim().toLowerCase();
      if (!(k in kv)) kv[k] = km[2].trim();
    }

    let grams = kv['filament used [g]'] ? parseFloats(kv['filament used [g]']).filter((_, i, a) => a.length === 1 || true) : [];
    const mm = kv['filament used [mm]'] ? parseFloats(kv['filament used [mm]']) : [];
    const density = kv['filament_density'] ? parseFloats(kv['filament_density']) : [];
    const diameter = kv['filament_diameter'] ? parseFloats(kv['filament_diameter']) : [];

    // Se não há gramas mas há mm, converte por ferramenta com densidade/diâmetro
    if (grams.length === 0 && mm.length > 0) {
      grams = mm.map((lenMm, i) => {
        const d = (diameter[i] > 0 ? diameter[i] : (diameter[0] || 1.75));
        const rho = (density[i] > 0 ? density[i] : (density[0] || 1.24));
        const r = d / 2;
        return lenMm * Math.PI * r * r * rho / 1000;
      });
    }

    // Fallback de peso total (Cura / Bambu / Prusa)
    if (grams.length === 0) {
      const totKey = kv['total filament used [g]'] || kv['total filament weight [g]']
        || kv['total filament weight (g)'] || kv['filament_weight'];
      if (totKey) {
        const vals = parseFloats(totKey);
        if (vals.length && vals[0] > 0) grams = [vals[0]];
      }
    }

    // Fallback regex legado para headers sem padrão KV simples
    if (grams.length === 0) {
      const m = head.match(/total filament weight\s*\(g\)\s*[=:]\s*([\d.]+)/i)
        || head.match(/;\s*filament[ _]weight\s*[=:]\s*([\d.]+)/i);
      if (m) {
        const v = parseFloat(m[1]);
        if (Number.isFinite(v) && v > 0) grams = [v];
      }
    }

    // Limpa ferramentas zeradas se houver pelo menos uma positiva? Mantém índices originais para bater com T0..Tn
    const totalGrams = grams.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);

    // Comprimento em metros
    let lengthM = null;
    if (mm.length > 0) {
      const totMm = mm.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
      if (totMm > 0) lengthM = +(totMm / 1000).toFixed(3);
    }
    if (lengthM == null) {
      const lm = head.match(/;\s*Filament used:\s*([\d.]+)\s*m\b/i)
        || head.match(/filament[ _]used\s*\[m\]\s*[=:]\s*([\d.]+)/i);
      if (lm) {
        const v = parseFloat(lm[1]);
        if (Number.isFinite(v)) lengthM = v;
      }
    }

    // Tempo: prioriza Cura ;TIME: e total/estimated printing time sobre model printing time
    let totalSecs = 0;
    const curaTime = head.match(/;\s*TIME\s*[:=]\s*(\d+)/i);
    if (curaTime) {
      totalSecs = parseInt(curaTime[1], 10) || 0;
    } else {
      const timeTxt = kv['estimated printing time (normal mode)']
        || kv['total estimated time']
        || kv['estimated printing time']
        || kv['model printing time']
        || '';
      if (timeTxt) {
        totalSecs = parseTimeStr(timeTxt);
      } else {
        const tm = head.match(/total estimated time\s*[=:]\s*([^\n;]+)/i)
          || head.match(/estimated printing time[^=:]*[=:]\s*([^\n;]+)/i)
          || head.match(/model printing time\s*[=:]\s*([^\n;]+)/i);
        if (tm) totalSecs = parseTimeStr(tm[1]);
      }
    }

    let timeHours = null;
    let timeMinutes = null;
    if (totalSecs > 0) {
      const totalMins = Math.max(1, Math.round(totalSecs / 60));
      timeHours = Math.floor(totalMins / 60);
      timeMinutes = totalMins % 60;
    }

    const nTools = Math.max(grams.length, 1);
    const types = kv['filament_type'] ? parseStrs(kv['filament_type']).slice(0, nTools) : [];
    const colours = kv['filament_colour'] ? parseStrs(kv['filament_colour']).slice(0, nTools) : [];
    const costPerKg = kv['filament_cost'] ? parseFloats(kv['filament_cost']).slice(0, nTools) : [];
    const settingsIds = kv['filament_settings_id'] ? parseStrs(kv['filament_settings_id']).slice(0, nTools) : [];
    const flushMatrix = kv['flush_volumes_matrix'] ? parseFloats(kv['flush_volumes_matrix']) : [];
    const flushMultArr = kv['flush_multiplier'] ? parseFloats(kv['flush_multiplier']) : [1];
    const flushMultiplier = flushMultArr[0] > 0 ? flushMultArr[0] : 1;
    const toolSequence = flushMatrix.length ? scanToolSequence(text) : [];
    const layersVal = parseFloats(kv['total layers count'] || kv['total layer number'] || '0')[0] || 0;
    const genMatch = head.match(/^;\s*generated by\s+(.+)$/im);

    const parsed = {
      weightG: grams.length > 0 ? +totalGrams.toFixed(3) : null,
      lengthM,
      timeHours,
      timeMinutes,
      grams: grams.map(g => +g.toFixed(3)),
      types,
      colours,
      costPerKg,
      density: density.slice(0, nTools),
      diameter: diameter.slice(0, nTools),
      settingsIds,
      flushMatrix,
      flushMultiplier,
      toolSequence,
      flushG: [],
      layers: Math.round(layersVal),
      slicer: genMatch ? genMatch[1].trim() : '',
    };
    parsed.flushG = flushGrams(parsed, parsed.density).map(g => +g.toFixed(3));
    parsed.raw = {
      weightG: parsed.weightG,
      lengthM: parsed.lengthM,
      timeHours: parsed.timeHours,
      timeMinutes: parsed.timeMinutes,
    };
    return parsed;
  }

  function parseAxis(ln, axisRe) {
    const m = axisRe.exec(ln);
    if (!m) return null;
    const v = parseFloat(m[1]);
    return Number.isFinite(v) ? v : null;
  }

  const RE_E = /\bE(-?\d+(?:\.\d+)?|-?\.\d+)/;

  const SKIP_TYPES = new Set([
    'prime tower', 'wipe tower', 'prime-tower',
    'support', 'support material', 'support interface', 'support material interface',
    'support transition', 'support-interface',
    'sparse infill', 'internal infill', 'internal solid infill', 'gap infill',
    'internal bridge', 'fill', 'infill',
    'skirt', 'brim', 'skirt/brim', 'custom',
    'inner wall', 'wall-inner', 'perimeter',
  ]);

  function scanGeoPass(text, skipAux) {
    let x = 0, y = 0, z = 0, lastE = 0, absXY = true, absE = true, curTool = 0, skipCur = false;
    const zMap = new Map();
    let curPath = null, curPathZ = -1, pendingEnd = null, lastPx = 0, lastPy = 0;
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9, minz = 1e9, maxz = -1e9;

    const len = text.length;
    const minSegSq = len > 25000000 ? 0.12 : (len > 6000000 ? 0.04 : 0);

    function trackBounds(px, py, pz) {
      if (px < minx) minx = px;
      if (px > maxx) maxx = px;
      if (py < miny) miny = py;
      if (py > maxy) maxy = py;
      if (pz < minz) minz = pz;
      if (pz > maxz) maxz = pz;
    }

    function flushPath() {
      if (curPath && pendingEnd) {
        curPath.push(pendingEnd);
        trackBounds(pendingEnd[0], pendingEnd[1], curPathZ);
        pendingEnd = null;
      }
    }

    let pos = 0;
    while (pos < len) {
      let end = text.indexOf('\n', pos);
      if (end === -1) end = len;
      let p = pos;
      while (p < end && text.charCodeAt(p) <= 32) p++;
      pos = end + 1;
      if (p >= end) continue;

      if (text.charCodeAt(p) === 59) {
        if (skipAux && end - p >= 6) {
          const tChar = text.charCodeAt(p + 1);
          if (tChar === 84 || tChar === 116) {
            const rawComment = text.slice(p + 1, end);
            if (/^TYPE:/i.test(rawComment)) {
              const tName = rawComment.slice(5).trim().toLowerCase();
              const nextSkip = SKIP_TYPES.has(tName);
              if (nextSkip) {
                flushPath();
                curPath = null;
              }
              skipCur = nextSkip;
            }
          }
        }
        continue;
      }

      let ln = text.slice(p, end);
      const semi = ln.indexOf(';');
      if (semi !== -1) ln = ln.slice(0, semi);
      ln = ln.trim();
      if (!ln) continue;
      if (ln.indexOf('(') !== -1) {
        ln = ln.replace(/\([^)]*\)/g, ' ').trim();
        if (!ln) continue;
      }

      let ch0 = ln.charCodeAt(0);
      if (ch0 >= 97 && ch0 <= 122) ch0 -= 32;

      if (ch0 === 84 && /^T\d+\b/i.test(ln)) {
        curTool = parseInt(ln.slice(1), 10) || 0;
        flushPath();
        curPath = null;
        continue;
      }
      if (ch0 !== 71 && ch0 !== 77) continue;

      const lnLen = ln.length;
      const c1 = lnLen > 1 ? ln.charCodeAt(1) : 0;
      const c2 = lnLen > 2 ? ln.charCodeAt(2) : 0;

      if (ch0 === 77) {
        if (c1 === 56 && (lnLen === 3 || ln.charCodeAt(3) <= 32)) {
          if (c2 === 50) { absE = true; continue; }
          if (c2 === 51) { absE = false; continue; }
        }
        continue;
      }

      if (c1 === 57 && (lnLen === 3 || ln.charCodeAt(3) <= 32)) {
        if (c2 === 48) { absXY = true; continue; }
        if (c2 === 49) { absXY = false; continue; }
        if (c2 === 50) {
          const ev = parseAxis(ln.toUpperCase(), RE_E);
          if (ev !== null) lastE = ev;
          continue;
        }
      }

      const isMotion = c1 >= 48 && c1 <= 51 && (lnLen === 2 || c2 <= 32);
      if (!isMotion) continue;

      let xm = null, ym = null, zm = null, em = null;
      let i = 2;
      while (i < lnLen) {
        while (i < lnLen && ln.charCodeAt(i) <= 32) i++;
        if (i >= lnLen) break;
        let code = ln.charCodeAt(i);
        if (code >= 97 && code <= 122) code -= 32;
        i++;
        if (code === 88 || code === 89 || code === 90 || code === 69) {
          let endNum = i;
          while (endNum < lnLen) {
            const c = ln.charCodeAt(endNum);
            if ((c >= 48 && c <= 57) || c === 46 || c === 45 || c === 43) endNum++;
            else break;
          }
          if (endNum > i) {
            const v = parseFloat(ln.slice(i, endNum));
            if (Number.isFinite(v)) {
              if (code === 88) xm = v;
              else if (code === 89) ym = v;
              else if (code === 90) zm = v;
              else em = v;
            }
            i = endNum;
          }
        } else {
          while (i < lnLen && ln.charCodeAt(i) > 32) i++;
        }
      }

      const nx = xm !== null ? (absXY ? xm : x + xm) : x;
      const ny = ym !== null ? (absXY ? ym : y + ym) : y;
      const nz = zm !== null ? (absXY ? zm : z + zm) : z;

      let extr = false;
      if (em !== null) {
        const ed = absE ? em - lastE : em;
        if (ed > 0.0001) extr = true;
        if (absE) lastE = em;
      }

      if (zm !== null && nz > z) {
        flushPath();
        curPath = null;
      }

      if (extr && (xm !== null || ym !== null) && !skipCur) {
        const k = nz.toFixed(2);
        let layer = zMap.get(k);
        if (!layer) {
          layer = { z: nz, paths: [], tools: [] };
          zMap.set(k, layer);
        }
        if (!curPath || curPathZ !== nz) {
          flushPath();
          curPath = [[x, y]];
          lastPx = x;
          lastPy = y;
          layer.paths.push(curPath);
          layer.tools.push(curTool);
          curPathZ = nz;
          trackBounds(x, y, nz);
        }
        if (minSegSq > 0) {
          const dx = nx - lastPx;
          const dy = ny - lastPy;
          if (dx * dx + dy * dy < minSegSq) {
            pendingEnd = [nx, ny];
          } else {
            curPath.push([nx, ny]);
            lastPx = nx;
            lastPy = ny;
            pendingEnd = null;
            trackBounds(nx, ny, nz);
          }
        } else {
          curPath.push([nx, ny]);
          trackBounds(nx, ny, nz);
        }
      } else if (!extr && (xm !== null || ym !== null)) {
        flushPath();
        curPath = null;
      } else if (skipCur && curPath) {
        flushPath();
        curPath = null;
      }

      x = nx; y = ny; z = nz;
    }

    flushPath();
    return { zMap, bounds: { minx, maxx, miny, maxy, minz, maxz } };
  }

  function parseGcodeGeo(text) {
    const empty = { nLayers: 0, layers: [], bounds: { minx: 0, maxx: 0, miny: 0, maxy: 0, minz: 0, maxz: 0 } };
    if (typeof text !== 'string' || !text) return empty;

    let pass = scanGeoPass(text, true);
    if (pass.zMap.size === 0) {
      pass = scanGeoPass(text, false);
    }

    const allLayers = [...pass.zMap.values()]
      .map(l => {
        const paths = [];
        const tools = [];
        l.paths.forEach((p, idx) => {
          if (p.length > 1) {
            paths.push(p);
            tools.push((l.tools && l.tools[idx]) || 0);
          }
        });
        return { z: l.z, paths, tools };
      })
      .filter(l => l.paths.length > 0)
      .sort((a, b) => a.z - b.z);

    if (allLayers.length === 0) return empty;
    const nLayers = allLayers.length;

    const want = nLayers <= 1200 ? nLayers : 1200;
    const chosen = want === nLayers ? allLayers : [];
    if (want < nLayers) {
      for (let i = 0; i < want; i++) {
        chosen.push(allLayers[Math.round(i * (nLayers - 1) / (want - 1 || 1))]);
      }
    }

    const MAXP = Math.max(120, Math.min(1200, Math.floor(260000 / Math.max(1, chosen.length))));
    const simp = chosen.map(l => {
      const totalPts = l.paths.reduce((s, p) => s + p.length, 0);
      if (totalPts <= MAXP) return { z: l.z, paths: l.paths, tools: l.tools || [] };

      let shortPts = 0;
      let longPts = 0;
      l.paths.forEach(p => {
        if (p.length <= 2) shortPts += p.length;
        else longPts += p.length;
      });

      const maxShortPts = Math.floor(MAXP * 0.5);
      const shortStride = shortPts > maxShortPts ? Math.ceil(shortPts / Math.max(2, maxShortPts)) : 1;
      let keptShortPts = 0;
      const keepShortMask = l.paths.map((p, idx) => {
        if (p.length > 2) return false;
        if (shortStride === 1 || (idx % shortStride === 0)) {
          keptShortPts += p.length;
          return true;
        }
        return false;
      });
      if (shortPts > 0 && keptShortPts === 0) {
        const firstShort = l.paths.findIndex(p => p.length > 1 && p.length <= 2);
        if (firstShort >= 0) { keepShortMask[firstShort] = true; keptShortPts += 2; }
      }

      const longBudget = Math.max(20, MAXP - keptShortPts);
      const longStep = longPts > longBudget ? Math.max(1, Math.round(longPts / longBudget)) : 1;

      const paths = [];
      const tools = [];
      l.paths.forEach((p, idx) => {
        const tool = (l.tools && l.tools[idx]) || 0;
        if (p.length <= 2) {
          if (keepShortMask[idx] && p.length > 1) {
            paths.push(p);
            tools.push(tool);
          }
          return;
        }
        if (longStep <= 1) {
          paths.push(p);
          tools.push(tool);
          return;
        }
        const out = [p[0]];
        for (let j = longStep; j < p.length - 1; j += longStep) out.push(p[j]);
        out.push(p[p.length - 1]);
        if (out.length > 1) {
          paths.push(out);
          tools.push(tool);
        }
      });
      return { z: l.z, paths, tools };
    });

    return { nLayers, layers: simp, bounds: pass.bounds };
  }

  return { parseGcode, parseGcodeGeo, flushGrams };
}));
