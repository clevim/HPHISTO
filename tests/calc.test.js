const test = require('node:test');
const assert = require('node:assert/strict');
const CALC = require('../public/js/core/calc');

const BASE_PRINTER = {
  id: 'p1',
  name: 'Kobra X',
  power: 350, // 350 W
  dutyCycle: 0.65,
  value: 2400,
  capitalMode: 'depreciation',
  lifeHours: 2400, // R$ 1.00/h
  paybackMonths: 12,
  daysPerMonth: 22,
  hoursPerDay: 8,
  maintPerHour: 0.50,
  failurePct: 0,
};

const BASE_MAT = {
  id: 'm1',
  name: 'PLA Preto',
  type: 'PLA',
  pricePerKg: 100, // R$ 0.10/g
  diameter: 1.75,
  density: 1.24,
  color: '#111111',
};

const BASE_SETTINGS = {
  energyTariff: 1.0, // R$ 1/kWh
  energyDutyCycle: 0.65,
  laborRate: 60, // R$ 1/min
  postMinutes: 0,
  prepMinutes: 0,
  finishingPct: 0,
  monthlyOverhead: 0,
  overheadHoursMonth: 160,
  defaultPackaging: 0,
  defaultMargin: 0,
  pricingMode: 'markup',
  urgencyPct: 30,
  minPrice: 0,
  rounding: 'none',
  includeFlush: true,
  channels: [
    { id: 'pix', name: 'Pix / Dinheiro', pct: 0, fixed: 0 },
    { id: 'shopee', name: 'Shopee', threshold: 80, pctLow: 20, fixedLow: 4, pct: 14, fixed: 4 },
  ],
  taxes: [
    { id: 'none', name: 'Sem imposto', pct: 0 },
    { id: 'mei', name: 'Simples 6%', pct: 6 },
  ],
  qtyDiscounts: [
    { minQty: 5, pct: 10 },
    { minQty: 10, pct: 20 },
  ],
  coupons: [
    { code: 'VIP10', kind: 'pct', value: 10, minTotal: 0, active: true },
    { code: 'FIXO5', kind: 'value', value: 5, minTotal: 20, active: true },
    { code: 'EXPIRADO', kind: 'pct', value: 50, minTotal: 0, validUntil: '2020-01-01', active: true },
  ],
};

test('cálculo básico de filamento, energia dutyCycle, depreciação e manutenção', () => {
  const res = CALC.compute({
    inputMode: 'weight',
    weightG: 100,
    timeHours: 2,
    timeMinutes: 0,
    quantity: 1,
    channelId: 'pix',
    taxId: 'none',
    margin: 0,
  }, BASE_PRINTER, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);

  // material: 100g * 0.10 = 10.00
  // energia: 0.35kW * 0.65 * 2h * 1.0 = 0.455 -> IEEE-754 r2(0.45499999999999996) = 0.45
  // depreciação: (2400/2400)*2h = 2.00
  // manutenção: 0.50*2h = 1.00
  assert.equal(res.breakdown.material, 10);
  assert.equal(res.breakdown.energy, 0.45);
  assert.equal(res.breakdown.depreciation, 2);
  assert.equal(res.breakdown.maintenance, 1);
  assert.equal(res.unitCost, 13.46);
  assert.equal(res.unitPrice, 13.46);
});

test('perPlate e multicor AMS/ACE com flush e wastePct', () => {
  const mat2 = { id: 'm2', name: 'PLA Branco', type: 'PLA', pricePerKg: 200, color: '#ffffff' };
  const res = CALC.compute({
    quantity: 4,
    perPlate: 2,
    wastePct: 10,
    timeHours: 4,
    timeMinutes: 0,
    tools: [
      { tool: 0, materialId: 'm1', weightG: 40, flushG: 10 }, // unit net = (40/2)*1.1 = 22g -> R$2.20, flush = 5g -> R$0.50
      { tool: 1, materialId: 'm2', weightG: 20, flushG: 6 },  // unit net = (20/2)*1.1 = 11g -> R$2.20, flush = 3g -> R$0.60
    ],
    channelId: 'pix',
    taxId: 'none',
    margin: 0,
  }, { ...BASE_PRINTER, power: 0, value: 0, maintPerHour: 0 }, BASE_MAT, BASE_SETTINGS, [BASE_MAT, mat2]);

  assert.equal(res.hours, 2);
  assert.equal(res.weight, 33);
  assert.equal(res.flushG, 8);
  assert.equal(res.breakdown.material, 17.6); // 4.40 * 4
  assert.equal(res.breakdown.flush, 4.4);     // 1.10 * 4
  assert.equal(res.totalCost, 22);
});

test('capitalMode: payback nunca soma com depreciation', () => {
  const payRes = CALC.compute({
    weightG: 0,
    timeHours: 1,
    capitalMode: 'payback',
    margin: 0,
    channelId: 'pix',
  }, BASE_PRINTER, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  // payback: 2400 / (12 * 22 * 8) = 2400 / 2112 = 1.1364/h
  assert.ok(Math.abs(payRes.breakdown.depreciation - 1.14) <= 0.01);

  const depRes = CALC.compute({
    weightG: 0,
    timeHours: 1,
    capitalMode: 'depreciation',
    margin: 0,
    channelId: 'pix',
  }, BASE_PRINTER, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  assert.equal(depRes.breakdown.depreciation, 1);
});

test('provisão de falhas f/(1-f) e rateio de custos fixos do pedido por qty', () => {
  const res = CALC.compute({
    weightG: 100, // 10.00/un
    timeHours: 0,
    quantity: 5,
    modelingFee: 50, // 10.00/un
    prepMinutes: 25, // 25 min * 1/min = 25.00 -> 5.00/un
    channelId: 'pix',
    margin: 0,
  }, { ...BASE_PRINTER, failurePct: 20, power: 0, value: 0, maintPerHour: 0 }, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);

  // failure sobre 10.00 = 10 * (0.20 / 0.80) = 2.50/un * 5 = 12.50
  assert.equal(res.breakdown.failure, 12.5);
  assert.equal(res.breakdown.modeling, 50);
  assert.equal(res.breakdown.labor, 25);
  assert.equal(res.orderFixedTotal, 75);
  assert.equal(res.orderFixedPerUnit, 15);
  assert.equal(res.unitCost, 27.5);
  assert.equal(res.totalCost, 137.5);
});

test('BOM consumables, exclusão seletiva e modo margem vs markup', () => {
  const res = CALC.compute({
    weightG: 100,
    timeHours: 1,
    quantity: 2,
    consumables: [{ name: 'Imã', qty: 4, cost: 1.5 }], // 6.00/un
    exclude: ['energy', 'machine'],
    pricingMode: 'margin',
    margin: 25,
    channelId: 'pix',
  }, BASE_PRINTER, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);

  assert.equal(res.breakdown.energy, 0);
  assert.equal(res.breakdown.depreciation, 0);
  assert.equal(res.breakdown.consumables, 12);
  assert.equal(res.unitCost, 16);
  // 25% margem sobre venda -> 16 / (1 - 0.25) = 21.333... -> ceil(21.333...) = 21.34
  assert.equal(res.unitPrice, 21.34);
});

test('canal Shopee 2 faixas + imposto + gross-up fecha lucro esperado', () => {
  // Faixa < R$80 -> 20% + R$4 + imposto 6% = 26% + R$4 fixo
  const low = CALC.compute({
    weightG: 100, // 10.00
    timeHours: 0,
    quantity: 1,
    margin: 100, // net = 20.00
    channelId: 'shopee',
    taxId: 'mei',
  }, { ...BASE_PRINTER, power: 0, value: 0, maintPerHour: 0 }, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);

  // grossUp: (20 + 4) / (1 - 0.20 - 0.06) = 24 / 0.74 = 32.4324 -> 32.44 (< 80)
  assert.ok(low.unitPrice >= 32.43 && low.unitPrice <= 32.45);
  assert.equal(low.fee, 20);
  assert.ok(Math.abs(low.totalProfit - 10) <= 0.05);

  // Faixa >= R$80 -> 14% + R$4 + imposto 6% = 20% + R$4 fixo
  const high = CALC.compute({
    weightG: 500, // 50.00
    timeHours: 0,
    quantity: 1,
    margin: 50, // net = 75.00
    channelId: 'shopee',
    taxId: 'mei',
  }, { ...BASE_PRINTER, power: 0, value: 0, maintPerHour: 0 }, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);

  // grossUp: (75 + 4) / (1 - 0.14 - 0.06) = 79 / 0.80 = 98.75 (>= 80)
  assert.equal(high.unitPrice, 98.75);
  assert.equal(high.fee, 14);
  assert.ok(Math.abs(high.totalProfit - 25) <= 0.02);
});

test('arredondamento, minPrice só com unitCost > 0, urgência, lote, cupom e totalOverride', () => {
  const zeroCost = CALC.compute({ weightG: 0, timeHours: 0, margin: 50 }, BASE_PRINTER, BASE_MAT, { ...BASE_SETTINGS, minPrice: 20 }, [BASE_MAT]);
  assert.equal(zeroCost.totalPrice, 0);

  // minPrice deve ser aplicado ANTES do frete sem gross-up (peça R$10 -> minPrice R$20 + frete R$15 = R$35)
  const minBeforeShip = CALC.compute({
    weightG: 100, timeHours: 0, margin: 0, shipping: 15, feeOnShipping: false, channelId: 'pix',
  }, { ...BASE_PRINTER, power: 0, value: 0, maintPerHour: 0 }, BASE_MAT, { ...BASE_SETTINGS, minPrice: 20 }, [BASE_MAT]);
  assert.equal(minBeforeShip.unitPrice, 35);

  const disc = CALC.compute({
    weightG: 100,
    timeHours: 0,
    quantity: 5,
    urgent: true,       // +30% sobre 10.00 = 13.00/un -> 65.00 lista
    rounding: '90',     // 13.00 -> 13.90 -> 69.50
    couponCode: 'VIP10',
    channelId: 'pix',
    margin: 0,
  }, { ...BASE_PRINTER, power: 0, value: 0, maintPerHour: 0 }, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);

  assert.equal(disc.unitList, 13.9);
  assert.equal(disc.listTotal, 69.5);
  // -10% qty = 6.95 -> 62.55; -10% cupom = 6.26 -> 56.29
  assert.equal(disc.discounts.length, 2);
  assert.equal(disc.totalPrice, 56.29);

  const expired = CALC.compute({
    weightG: 100, timeHours: 0, couponCode: 'EXPIRADO', channelId: 'pix', margin: 0,
  }, { ...BASE_PRINTER, power: 0, value: 0, maintPerHour: 0 }, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  assert.equal(expired.couponError, 'expired');

  const over = CALC.compute({
    weightG: 100, timeHours: 0, totalOverride: 99, channelId: 'pix', margin: 0,
  }, { ...BASE_PRINTER, power: 0, value: 0, maintPerHour: 0 }, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  assert.equal(over.totalPrice, 99);
  assert.equal(over.totalOverride, true);
});

test('resiliência contra strings vazias, vírgulas PT-BR, NaN e negativos', () => {
  const res = CALC.compute({
    weightG: '12,5',
    timeHours: '-3',
    timeMinutes: 'NaN',
    quantity: '0',
    perPlate: -2,
    margin: '50',
  }, BASE_PRINTER, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  assert.equal(res.weight, 12.5);
  assert.equal(res.hours, 0);
  assert.equal(res.qty, 1);
  assert.equal(res.perPlate, 1);
  assert.ok(Number.isFinite(res.totalPrice));
});

test('cupons aceitam desconto percentual (pct) e valor fixo (value)', () => {
  const settingsWithCoupons = {
    ...BASE_SETTINGS,
    coupons: [
      { code: 'PCT10', kind: 'pct', value: 10, active: true },
      { code: 'FIX15', kind: 'value', value: 15, active: true },
    ],
  };
  const zeroPrn = { ...BASE_PRINTER, power: 0, value: 0, maintPerHour: 0 };

  // 1000g * R$100/kg = R$100 (taxId: 'none')
  const pctRes = CALC.compute({
    weightG: 1000, timeHours: 0, margin: 0, channelId: 'pix', taxId: 'none', couponCode: 'PCT10',
  }, zeroPrn, BASE_MAT, settingsWithCoupons, [BASE_MAT]);
  assert.equal(pctRes.discounts.find(d => d.kind === 'coupon').value, 10);
  assert.equal(pctRes.totalPrice, 90);

  const valRes = CALC.compute({
    weightG: 1000, timeHours: 0, margin: 0, channelId: 'pix', taxId: 'none', couponCode: 'FIX15',
  }, zeroPrn, BASE_MAT, settingsWithCoupons, [BASE_MAT]);
  assert.equal(valRes.discounts.find(d => d.kind === 'coupon').value, 15);
  assert.equal(valRes.totalPrice, 85);
});

const BARE_PRINTER = { ...BASE_PRINTER, power: 0, value: 0, maintPerHour: 0 };

test('modo margem: margem real = margem pedida mesmo com taxa de canal e imposto', () => {
  const res = CALC.compute({
    weightG: 100, // custo 10.00
    timeHours: 0,
    pricingMode: 'margin',
    margin: 30,
    channelId: 'shopee', // faixa baixa: 20% + R$4
    taxId: 'mei', // 6%
  }, BARE_PRINTER, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  // (10 + 4) / (1 - 0.20 - 0.06 - 0.30) = 14 / 0.44 = 31.818... -> 31.82
  assert.equal(res.unitPrice, 31.82);
  assert.ok(Math.abs(res.realMarginPct - 30) <= 0.05, `margem real ${res.realMarginPct}`);
});

test('modo margem: urgência sobe o preço e mantém a margem', () => {
  const base = { weightG: 100, timeHours: 0, pricingMode: 'margin', margin: 25, channelId: 'pix' };
  const normal = CALC.compute(base, BARE_PRINTER, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  const urg = CALC.compute({ ...base, urgent: true }, BARE_PRINTER, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  assert.ok(urg.unitPrice > normal.unitPrice);
  assert.ok(urg.urgencyValue > 0);
  assert.ok(Math.abs(urg.realMarginPct - (1 - 10 / urg.unitPrice) * 100) <= 0.05);
});

test('preço de equilíbrio zera o lucro e lucro por hora de máquina', () => {
  const res = CALC.compute({
    weightG: 100, timeHours: 2, quantity: 2, margin: 100, channelId: 'shopee', taxId: 'mei',
  }, BARE_PRINTER, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  // custo 10/un -> equilíbrio (10 + 4) / (1 - 0.20 - 0.06) = 18.92
  assert.equal(res.breakEvenUnit, 18.92);
  // 2 h por peça x 2 peças = 4 h de máquina
  assert.equal(res.profitPerMachineHour, Math.round(res.totalProfit / 4 * 100) / 100);
  const noTime = CALC.compute({ weightG: 100, timeHours: 0, margin: 100 }, BARE_PRINTER, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  assert.equal(noTime.profitPerMachineHour, null);
});

test('pedido mínimo vale para o pedido inteiro e não conta o frete', () => {
  const s = { ...BASE_SETTINGS, minOrderTotal: 50 };
  const small = CALC.compute({ weightG: 100, timeHours: 0, quantity: 2, margin: 0, shipping: 15, channelId: 'pix' }, BARE_PRINTER, BASE_MAT, s, [BASE_MAT]);
  assert.equal(small.minOrderApplied, true);
  assert.equal(small.totalPrice, 65); // 50 de peças + 15 de frete
  const big = CALC.compute({ weightG: 100, timeHours: 0, quantity: 10, margin: 0, channelId: 'pix' }, BARE_PRINTER, BASE_MAT, s, [BASE_MAT]);
  assert.equal(big.minOrderApplied, false);
  assert.equal(big.listTotal, 100);
  const zero = CALC.compute({ weightG: 0, timeHours: 0 }, BARE_PRINTER, BASE_MAT, s, [BASE_MAT]);
  assert.equal(zero.totalPrice, 0);
});

test('desgaste do bico por kg entra na manutenção (inclui purga)', () => {
  const p = { ...BARE_PRINTER, nozzleCost: 50, nozzleLifeKg: 5 };
  const res = CALC.compute({ weightG: 200, flushG: 50, timeHours: 0, margin: 0 }, p, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  // 0.25 kg / 5 kg * R$50 = R$2.50
  assert.equal(res.breakdown.maintenance, 2.5);
  const off = CALC.compute({ weightG: 200, flushG: 50, timeHours: 0, margin: 0, exclude: ['machine'] }, p, BASE_MAT, BASE_SETTINGS, [BASE_MAT]);
  assert.equal(off.breakdown.maintenance, 0);
});
