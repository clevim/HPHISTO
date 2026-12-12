/* Motor de cálculo v2 — fonte única de verdade (UMD: Browser + Node /api/calc)
   Alinhado com MoonKobra pricing.py:
   - Separação clara: por pedido (modelagem, setup) | por mesa (perPlate) | por unidade
   - Sem dupla cobrança depreciação + payback (capitalMode: 'depreciation' | 'payback')
   - Multicor/AMS (tools[] + purga ACE + desperdício%)
   - Provisão real de falhas f/(1-f) sobre custo produtivo
   - Canais com 2 faixas (Pix, Cartão, Shopee, Mercado Livre) + impostos + arredondamento + cupons + totalOverride
   - Modo margem exato: lucro = margem × preço DEPOIS de taxas e imposto
   - Desgaste de bico por kg, pedido mínimo, preço de equilíbrio e lucro por hora de máquina
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CALC = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  function num(v, def = 0, lo = null, hi = null) {
    let x = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : Number(v);
    if (!Number.isFinite(x)) x = Number(def) || 0;
    if (lo !== null && x < lo) x = lo;
    if (hi !== null && x > hi) x = hi;
    return x;
  }

  function r2(x) {
    return Math.round((Number(x) || 0) * 100) / 100;
  }

  // peso (g) a partir do comprimento (m)
  function weightFromLength(lengthM, material) {
    const m = material || {};
    const d = Math.max(0.1, num(m.diameter, 1.75, 0.1));
    const dens = Math.max(0.1, num(m.density, 1.24, 0.1));
    const r = d / 2;
    const areaMm2 = Math.PI * r * r;
    const volumeCm3 = areaMm2 * Math.max(0, num(lengthM, 0, 0));
    return volumeCm3 * dens;
  }

  // comprimento (m) a partir do peso (g)
  function lengthFromWeight(weightG, material) {
    const m = material || {};
    const d = Math.max(0.1, num(m.diameter, 1.75, 0.1));
    const dens = Math.max(0.1, num(m.density, 1.24, 0.1));
    const r = d / 2;
    const areaMm2 = Math.PI * r * r;
    const volumeCm3 = Math.max(0, num(weightG, 0, 0)) / dens;
    return volumeCm3 / areaMm2;
  }

  function roundPrice(p, mode) {
    const x = Math.max(0, Number(p) || 0);
    if (mode === '90') {
      const fl = Math.floor(x);
      return x - fl <= 0.90 + 1e-6 ? fl + 0.90 : fl + 1.90;
    }
    if (mode === '1') return Math.ceil(x - 1e-9);
    if (mode === '5') return Math.ceil(x / 5 - 1e-9) * 5;
    return Math.ceil(x * 100 - 1e-6) / 100;
  }

  function channelTier(ch, unitPrice) {
    const thr = num(ch && ch.threshold, 0, 0);
    if (thr > 0 && unitPrice < thr) {
      return {
        pct: num(ch.pctLow ?? ch.pct_low, 0, 0, 99) / 100,
        fixed: num(ch.fixedLow ?? ch.fixed_low, 0, 0),
      };
    }
    return {
      pct: num(ch && ch.pct, 0, 0, 99) / 100,
      fixed: num(ch && ch.fixed, 0, 0),
    };
  }

  // Preço que, depois de taxa do canal (% + fixo) e imposto, devolve netUnit.
  // marginRate > 0 (modo margem): reserva também essa fração do preço como lucro,
  // ou seja, preço = (custo + fixo) / (1 - %canal - %imposto - margem).
  function grossUp(netUnit, ch, taxRate, marginRate) {
    const mr = Math.max(0, Number(marginRate) || 0);
    const thr = num(ch && ch.threshold, 0, 0);
    const tries = thr > 0 ? [true, false] : [false];
    const candidates = [];
    for (const low of tries) {
      const pct = num(low ? (ch.pctLow ?? ch.pct_low) : (ch && ch.pct), 0, 0, 99) / 100;
      const fixed = num(low ? (ch.fixedLow ?? ch.fixed_low) : (ch && ch.fixed), 0, 0);
      const den = 1 - pct - taxRate - mr;
      if (den <= 0.02) continue;
      const p = (netUnit + fixed) / den;
      if (thr <= 0 || (low && p < thr) || (!low && p >= thr)) {
        candidates.push(p);
      }
    }
    if (candidates.length > 0) return Math.min(...candidates);
    if (thr > 0) return thr;
    const fallbackDen = Math.max(0.05, 1 - taxRate);
    return netUnit / fallbackDen;
  }

  function findCoupon(coupons, code, orderTotal, nowTs) {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) return { coupon: null, error: '' };
    const list = Array.isArray(coupons) ? coupons : [];
    const today = new Date(nowTs || Date.now()).toISOString().slice(0, 10);
    for (const c of list) {
      if (!c || String(c.code || '').trim().toUpperCase() !== clean) continue;
      if (c.active === false) return { coupon: null, error: 'inactive' };
      if (c.validUntil && String(c.validUntil) < today) return { coupon: null, error: 'expired' };
      if (orderTotal < num(c.minTotal, 0, 0)) return { coupon: null, error: 'min_total' };
      return { coupon: c, error: '' };
    }
    return { coupon: null, error: 'not_found' };
  }

  function listForTotal(total, qd, coupon, dp, dv) {
    let rem = dp < 100 ? (total + dv) / (1 - dp / 100) : total + dv;
    if (coupon) {
      const val = num(coupon.value, 0, 0);
      if (coupon.kind === 'pct' && val < 100) rem = rem / (1 - val / 100);
      else if (coupon.kind === 'value') rem = rem + val;
    }
    if (qd && num(qd.pct, 0, 0) > 0 && num(qd.pct, 0, 0) < 100) {
      rem = rem / (1 - qd.pct / 100);
    }
    return Math.max(0, rem);
  }

  function compute(input, printer, material, settings, allMaterials) {
    const inp = input || {};
    const p = printer || {};
    const m = material || {};
    const s = settings || {};
    const matList = Array.isArray(allMaterials) ? allMaterials : [];

    const qty = Math.max(1, Math.round(num(inp.quantity, 1, 1, 100000)));
    const perPlate = Math.max(1, Math.round(num(inp.perPlate, 1, 1, 1000)));

    // Tempo por peça (dividido por peças na mesa)
    const rawHours = num(inp.timeHours, 0, 0) + num(inp.timeMinutes, 0, 0) / 60;
    const hours = rawHours / perPlate;

    // Suporte a múltiplas ferramentas (AMS / MMU) ou filamento único
    const wasteMult = 1 + num(inp.wastePct, 0, 0, 200) / 100;
    const includeFlush = inp.includeFlush !== undefined ? !!inp.includeFlush : (s.includeFlush !== false);
    const excluded = new Set(Array.isArray(inp.exclude) ? inp.exclude : []);

    let tools = [];
    let weight = 0;
    let flushG = 0;

    if (Array.isArray(inp.tools) && inp.tools.length > 0) {
      tools = inp.tools.filter(tl => tl && typeof tl === 'object').map((tl, idx) => {
        const linked = (tl.materialId && matList.find(x => x && x.id === tl.materialId)) || (idx === 0 ? m : null);
        const priceKg = tl.pricePerKg != null && tl.pricePerKg !== ''
          ? num(tl.pricePerKg, 0, 0)
          : num(linked && linked.pricePerKg, num(m.pricePerKg, 0, 0), 0);
        const gNet = (num(tl.weightG, 0, 0) / perPlate) * wasteMult;
        const gFlush = (includeFlush && !excluded.has('flush')) ? (num(tl.flushG, 0, 0) / perPlate) : 0;
        return {
          tool: tl.tool != null ? tl.tool : idx,
          materialId: linked ? linked.id : (tl.materialId || m.id || null),
          name: (linked && linked.name) || tl.name || m.name || `Tool ${idx + 1}`,
          type: (linked && linked.type) || tl.type || m.type || 'PLA',
          color: (linked && (linked.color || linked.colorHex)) || tl.color || m.color || '#E8A33B',
          grams: gNet,
          flushG: gFlush,
          pricePerKg: priceKg,
        };
      });
      weight = tools.reduce((a, t) => a + t.grams, 0);
      flushG = tools.reduce((a, t) => a + t.flushG, 0);
    } else {
      const baseW = inp.inputMode === 'length'
        ? weightFromLength(inp.lengthM, m)
        : num(inp.weightG, 0, 0);
      weight = (baseW / perPlate) * wasteMult;
      flushG = (includeFlush && !excluded.has('flush')) ? (num(inp.flushG, 0, 0) / perPlate) : 0;
      tools = [{
        tool: 0,
        materialId: m.id || null,
        name: m.name || 'Material',
        type: m.type || 'PLA',
        color: m.color || m.colorHex || '#E8A33B',
        grams: weight,
        flushG,
        pricePerKg: num(m.pricePerKg, 0, 0),
      }];
    }

    // ---- custos diretos por unidade ----
    const material_cost = tools.reduce((a, t) => a + (t.pricePerKg / 1000) * t.grams, 0);
    const flush_cost = excluded.has('flush') ? 0 : tools.reduce((a, t) => a + (t.pricePerKg / 1000) * t.flushG, 0);

    const dutyCycle = num(p.dutyCycle ?? s.energyDutyCycle, 0.65, 0.1, 1);
    const energy = excluded.has('energy')
      ? 0
      : (num(p.power, 0, 0) / 1000) * dutyCycle * hours * num(s.energyTariff, 0, 0);

    // Taxa horária de máquina (NUNCA soma depreciação + payback ao mesmo tempo)
    let machineDep = 0;
    let machineMaint = 0;
    if (!excluded.has('machine')) {
      const val = num(p.value, 0, 0);
      const capMode = inp.capitalMode || p.capitalMode || s.capitalMode || 'depreciation';
      const dpm = num(p.daysPerMonth, 22, 1, 31);
      const hpd = num(p.hoursPerDay, 8, 1, 24);
      if (capMode === 'payback') {
        const payMonths = num(p.paybackMonths, 24, 1);
        machineDep = val ? (val / (payMonths * dpm * hpd)) * hours : 0;
      } else {
        const lifeHours = num(p.lifeHours, 0, 0) || (num(p.lifespanYears, 3, 0.1) * 12 * dpm * hpd);
        machineDep = (val && lifeHours > 0) ? (val / lifeHours) * hours : 0;
      }

      if (num(p.maintPerHour, 0, 0) > 0) {
        machineMaint = num(p.maintPerHour, 0, 0) * hours;
      } else if (num(p.maintenancePct, 0, 0) > 0) {
        machineMaint = material_cost * num(p.maintenancePct, 0, 0) / 100;
      }

      // Desgaste de bico/hotend proporcional ao filamento que passou por ele (inclui purga)
      const nozzleLifeKg = num(p.nozzleLifeKg, 0, 0);
      if (nozzleLifeKg > 0 && num(p.nozzleCost, 0, 0) > 0) {
        machineMaint += ((weight + flushG) / 1000 / nozzleLifeKg) * num(p.nozzleCost, 0, 0);
      }
    }

    const overhead = (num(s.monthlyOverhead, 0, 0) > 0 && num(s.overheadHoursMonth, 0, 0) > 0)
      ? (num(s.monthlyOverhead, 0, 0) / num(s.overheadHoursMonth, 160, 1)) * hours
      : 0;

    const consumables = (Array.isArray(inp.consumables) ? inp.consumables : []).reduce(
      (a, c) => a + num(c && c.cost, 0, 0) * Math.max(1, num(c && c.qty, 1, 1)), 0
    );

    const directUnit = material_cost + flush_cost + energy + machineDep + machineMaint + overhead + consumables;

    // Provisão real de falhas: f / (1 - f) sobre custo produtivo
    const failRate = excluded.has('failure') ? 0 : num(p.failurePct, 0, 0, 90) / 100;
    const failure = failRate > 0 ? directUnit * (failRate / (1 - failRate)) : 0;

    // Mão de obra por peça vs por pedido
    const laborRate = num(s.laborRate, 0, 0);
    const postMin = inp.postMinutes != null && inp.postMinutes !== ''
      ? num(inp.postMinutes, 0, 0)
      : (inp._mode === 'detailed' ? 0 : num(s.postMinutes, 0, 0));
    const postLabor = excluded.has('labor')
      ? 0
      : (num(inp.laborHours, 0, 0) + postMin / 60) * laborRate;

    // Acabamento % somente se solicitado explicitamente ou no modo simples sem mão de obra manual
    const applyFin = inp.applyFinishingPct !== undefined
      ? !!inp.applyFinishingPct
      : (inp._mode !== 'detailed' && num(inp.laborHours, 0, 0) === 0 && postMin === 0);
    const finishing = applyFin ? material_cost * num(s.finishingPct, 0, 0) / 100 : 0;

    const packaging = excluded.has('packaging')
      ? 0
      : num(inp.packaging !== undefined && inp.packaging !== '' ? inp.packaging : s.defaultPackaging, 0, 0);

    // Custos fixos do pedido (rateados pela quantidade, nunca multiplicados por qty!)
    const prepMin = inp.prepMinutes != null && inp.prepMinutes !== ''
      ? num(inp.prepMinutes, 0, 0)
      : num(s.prepMinutes, 0, 0);
    const prepLaborTotal = excluded.has('labor') ? 0 : (prepMin / 60) * laborRate;
    const modelingTotal = num(inp.modelingFee, 0, 0);
    const orderFixedTotal = prepLaborTotal + modelingTotal;
    const orderFixedPerUnit = orderFixedTotal / qty;

    const lines = [
      { key: 'material_cost', value: material_cost, color: '#E8743B' },
      { key: 'flush', value: flush_cost, color: '#D98B4C' },
      { key: 'energy', value: energy, color: '#3B82C4' },
      { key: 'depreciation', value: machineDep, color: '#8B5CC4' },
      { key: 'maintenance', value: machineMaint, color: '#4CAF7D' },
      { key: 'failure', value: failure, color: '#C4A23B' },
      { key: 'finishing', value: finishing, color: '#3BA9C4' },
      { key: 'labor', value: postLabor + prepLaborTotal / qty, color: '#C43B7D' },
      { key: 'modeling', value: modelingTotal / qty, color: '#6B5BC4' },
      { key: 'overhead', value: overhead, color: '#5B8B6B' },
      { key: 'consumables', value: consumables, color: '#9B6B3B' },
      { key: 'packaging', value: packaging, color: '#6B8BC4' },
    ].filter(l => l.value > 0.0000001);

    const unitCost = lines.reduce((a, l) => a + l.value, 0);
    const totalCost = unitCost * qty;

    // ---- Camada Comercial ----
    const margin = num(inp.margin != null && inp.margin !== '' ? inp.margin : s.defaultMargin, 0, 0, 1000);
    const pricingMode = inp.pricingMode || s.pricingMode || 'markup';
    let targetNetUnit = pricingMode === 'margin'
      ? (margin < 99 ? unitCost / (1 - margin / 100) : unitCost * 100)
      : unitCost * (1 + margin / 100);

    const urgent = !!inp.urgent;
    const urgencyPct = num(s.urgencyPct, 30, 0, 500);
    const urgencyUnit = urgent ? targetNetUnit * (urgencyPct / 100) : 0;
    targetNetUnit += urgencyUnit;

    const shippingTotal = num(inp.shipping, 0, 0);
    const shippingPerUnit = shippingTotal / qty;

    // Canal de venda e imposto
    const channels = Array.isArray(s.channels) ? s.channels : [];
    const taxes = Array.isArray(s.taxes) ? s.taxes : [];

    let ch = null;
    if (inp.channelId != null && inp.channelId !== '') {
      ch = channels.find((c, idx) => String(idx) === String(inp.channelId) || c.id === inp.channelId) || null;
    }
    if (!ch && inp.cardFeePct != null && inp.cardFeePct !== '') {
      ch = { name: '', threshold: 0, pct: num(inp.cardFeePct, 0, 0, 99), fixed: 0 };
    } else if (!ch && channels.length > 0 && s.defaultChannel != null) {
      ch = channels.find((c, idx) => String(idx) === String(s.defaultChannel) || c.id === s.defaultChannel) || channels[0];
    } else if (!ch) {
      ch = { name: '', threshold: 0, pct: num(s.cardFeePct, 0, 0, 99), fixed: 0 };
    }

    let tx = null;
    if (inp.taxId != null && inp.taxId !== '') {
      tx = taxes.find((t, idx) => String(idx) === String(inp.taxId) || t.id === inp.taxId) || null;
    } else if (taxes.length > 0 && s.defaultTax != null) {
      tx = taxes.find((t, idx) => String(idx) === String(s.defaultTax) || t.id === s.defaultTax) || taxes[0];
    }
    const taxRate = num(tx ? tx.pct : inp.taxPct, 0, 0, 80) / 100;

    const feeOnShipping = !!(inp.feeOnShipping ?? ch.feeOnShipping ?? s.feeOnShipping);
    const shipInGross = feeOnShipping ? shippingPerUnit : 0;
    let unitList;
    let urgencyValue = urgencyUnit * qty;
    // Modo margem exato: a margem é medida sobre o preço final, já descontadas taxas e imposto.
    // Só cai no cálculo antigo quando taxas + imposto + margem não deixam espaço (>= ~95%).
    const maxChPct = Math.max(num(ch && ch.pct, 0, 0, 99), num(ch && (ch.pctLow ?? ch.pct_low), 0, 0, 99)) / 100;
    const marginRate = margin / 100;
    const exactMargin = pricingMode === 'margin' && margin > 0 && (1 - maxChPct - taxRate - marginRate) > 0.05;
    if (exactMargin) {
      const urgCost = urgent ? unitCost * (urgencyPct / 100) : 0;
      const plain = grossUp(unitCost + shipInGross, ch, taxRate, marginRate);
      unitList = urgent ? grossUp(unitCost + urgCost + shipInGross, ch, taxRate, marginRate) : plain;
      urgencyValue = (unitList - plain) * qty;
    } else {
      unitList = grossUp(targetNetUnit + shipInGross, ch, taxRate);
    }
    // Preço de equilíbrio: menor preço unitário que paga custo, taxas e imposto (lucro zero)
    const breakEvenUnit = unitCost > 0
      ? grossUp(unitCost + shipInGross, ch, taxRate) + (feeOnShipping ? 0 : shippingPerUnit)
      : 0;
    const minPrice = num(inp.minPrice != null && inp.minPrice !== '' ? inp.minPrice : s.minPrice, 0, 0);
    const rounding = inp.rounding || s.rounding || 'none';
    if (unitCost > 0) {
      unitList = Math.max(unitList, minPrice);
    }
    if (!feeOnShipping) unitList += shippingPerUnit;
    unitList = roundPrice(unitList, rounding);

    let listTotal = r2(unitList * qty);
    // Garante que frete sem gross-up não suma caso unitList tenha sido 0
    if (listTotal === 0 && shippingTotal > 0) listTotal = r2(shippingTotal);

    // Pedido mínimo (valor das peças, sem frete): cobre o trabalho de abrir um pedido pequeno
    const minOrderTotal = num(inp.minOrderTotal != null && inp.minOrderTotal !== '' ? inp.minOrderTotal : s.minOrderTotal, 0, 0);
    const shipOutside = feeOnShipping ? 0 : shippingTotal;
    let minOrderApplied = false;
    if (unitCost > 0 && minOrderTotal > 0 && listTotal - shipOutside < minOrderTotal) {
      listTotal = r2(roundPrice(minOrderTotal, rounding) + shipOutside);
      unitList = listTotal / qty;
      minOrderApplied = true;
    }

    // Descontos na ordem: lote -> cupom -> manual
    const discounts = [];
    let remaining = listTotal;
    const qtyDiscounts = Array.isArray(s.qtyDiscounts) ? s.qtyDiscounts : [];
    const qd = qtyDiscounts
      .filter(d => d && num(d.minQty, 0) > 0 && qty >= num(d.minQty, 0) && num(d.pct, 0) > 0)
      .sort((a, b) => num(b.minQty, 0) - num(a.minQty, 0))[0] || null;
    if (qd) {
      const v = r2(remaining * num(qd.pct, 0, 0, 100) / 100);
      discounts.push({ kind: 'qty', label: `${Math.round(num(qd.minQty))}+ un`, pct: num(qd.pct), value: v });
      remaining = Math.max(0, r2(remaining - v));
    }

    const { coupon, error: couponError } = findCoupon(s.coupons, inp.couponCode, remaining);
    if (coupon) {
      const val = num(coupon.value, 0, 0);
      const isPct = (coupon.kind || coupon.type) === 'pct';
      const rawV = isPct ? r2(remaining * Math.min(100, val) / 100) : r2(val);
      const v = Math.min(rawV, remaining);
      discounts.push({ kind: 'coupon', label: String(coupon.code).toUpperCase(), pct: isPct ? val : 0, value: v });
      remaining = Math.max(0, r2(remaining - v));
    }

    const dp = num(inp.discountPct, 0, 0, 100);
    const dv = num(inp.discountValue, 0, 0);
    if (dp > 0 || dv > 0) {
      const v = Math.min(r2(remaining * dp / 100 + dv), remaining);
      discounts.push({ kind: 'manual', label: '', pct: dp, value: v });
      remaining = Math.max(0, r2(remaining - v));
    }

    const autoTotal = r2(Math.max(0, remaining));
    let totalPrice = autoTotal;
    const override = num(inp.totalOverride, 0, 0);
    if (override > 0) {
      totalPrice = r2(override);
      const lst = listForTotal(totalPrice, qd, coupon, dp, dv);
      let rem = lst;
      const newDisc = [];
      for (const d of discounts) {
        let v = 0;
        if (d.kind === 'qty') v = r2(rem * d.pct / 100);
        else if (d.kind === 'coupon' && coupon) v = r2(coupon.kind === 'pct' ? rem * num(coupon.value) / 100 : num(coupon.value));
        else v = r2(rem * dp / 100 + dv);
        v = Math.min(v, rem);
        newDisc.push({ ...d, value: v });
        rem = Math.max(0, rem - v);
      }
      discounts.splice(0, discounts.length, ...newDisc);
      listTotal = r2(totalPrice + discounts.reduce((a, d) => a + d.value, 0));
      unitList = listTotal / qty;
    }

    // Taxas e impostos reais sobre o valor final (avalia faixa do canal sobre feeBase/qty)
    const feeBase = feeOnShipping ? totalPrice : Math.max(0, totalPrice - shippingTotal);
    const tier = channelTier(ch, feeBase / qty);
    const feesChannel = r2(feeBase * tier.pct + tier.fixed * qty);
    const feesTax = r2(feeBase * taxRate);

    const totalProfit = r2(totalPrice - feesChannel - feesTax - totalCost - shippingTotal);
    const unitPrice = r2(totalPrice / qty);
    const unitProfit = r2(totalProfit / qty);
    const realMarginPct = totalPrice > 0 ? r2((totalProfit / totalPrice) * 100) : 0;
    const effectiveFeePct = r2(tier.pct * 100);
    // Lucro por hora de máquina: compara peças rápidas x lentas com a mesma régua
    const machineHours = hours * qty;
    const profitPerMachineHour = machineHours > 0 ? r2(totalProfit / machineHours) : null;

    const breakdown = {
      material: r2(material_cost * qty),
      flush: r2(flush_cost * qty),
      energy: r2(energy * qty),
      depreciation: r2(machineDep * qty),
      maintenance: r2(machineMaint * qty),
      failure: r2(failure * qty),
      finishing: r2(finishing * qty),
      labor: r2(postLabor * qty + prepLaborTotal),
      modeling: r2(modelingTotal),
      overhead: r2(overhead * qty),
      consumables: r2(consumables * qty),
      packaging: r2(packaging * qty),
    };

    return {
      weight: +weight.toFixed(3),
      flushG: +flushG.toFixed(3),
      hours: +hours.toFixed(4),
      qty,
      perPlate,
      tools,
      lines,
      unitCost: r2(unitCost),
      totalCost: r2(totalCost),
      jobCost: r2(totalCost),
      orderFixedTotal: r2(orderFixedTotal),
      orderFixedPerUnit: r2(orderFixedPerUnit),
      unitPrice,
      totalPrice,
      unitList: r2(unitList),
      listTotal,
      autoTotal,
      totalOverride: override > 0,
      unitProfit,
      totalProfit,
      breakEvenUnit: r2(breakEvenUnit),
      profitPerMachineHour,
      minOrderTotal: r2(minOrderTotal),
      minOrderApplied,
      margin,
      pricingMode,
      realMarginPct,
      fee: effectiveFeePct,
      channelName: (ch && ch.name) || '',
      taxName: (tx && tx.name) || '',
      feesChannel,
      feesTax,
      urgencyValue: r2(urgencyValue),
      discounts,
      couponError,
      shippingTotal: r2(shippingTotal),
      length: inp.inputMode === 'length' ? num(inp.lengthM, 0, 0) : lengthFromWeight(weight, m),
      breakdown,
    };
  }

  return {
    compute,
    weightFromLength,
    lengthFromWeight,
    roundPrice,
    grossUp,
    findCoupon,
  };
}));
