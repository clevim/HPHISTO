/* Dados padrão + presets + dados de demonstração */
window.APP_DATA = (function () {
  const uid = (p) => {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return p + crypto.randomUUID().replace(/-/g, '').slice(0, 10);
      }
    } catch { /* fallback */ }
    return p + Math.random().toString(36).slice(2, 10);
  };

  const MATERIALS = [];
  const PRINTERS = [];

  const DEFAULT_CHANNELS = [
    { id: 'pix', name: 'Venda direta / Pix', threshold: 0, pctLow: 0, fixedLow: 0, pct: 0, fixed: 0 },
    { id: 'card', name: 'Cartão de crédito', threshold: 0, pctLow: 0, fixedLow: 0, pct: 4.99, fixed: 0 },
    { id: 'shopee_cnpj', name: 'Shopee (CNPJ)', threshold: 80, pctLow: 20, fixedLow: 4, pct: 14, fixed: 20 },
    { id: 'shopee_cpf', name: 'Shopee (CPF +450 ped.)', threshold: 80, pctLow: 20, fixedLow: 7, pct: 14, fixed: 23 },
    { id: 'ml_classic', name: 'Mercado Livre Clássico', threshold: 79, pctLow: 12, fixedLow: 6.75, pct: 12, fixed: 0 },
    { id: 'ml_premium', name: 'Mercado Livre Premium', threshold: 79, pctLow: 17, fixedLow: 6.75, pct: 17, fixed: 0 },
  ];

  const DEFAULT_TAXES = [
    { id: 'mei', name: 'MEI (0%)', pct: 0 },
    { id: 'simples1', name: 'Simples Nacional — Comércio (4%)', pct: 4 },
    { id: 'simples2', name: 'Simples Nacional — Fabricação (4.5%)', pct: 4.5 },
    { id: 'iss', name: 'ISS / Serviço (5%)', pct: 5 },
  ];

  const DEFAULT_QTY_DISCOUNTS = [
    { minQty: 10, pct: 5 },
    { minQty: 50, pct: 10 },
  ];

  const SETTINGS = {
    lang: 'pt', currency: 'BRL',
    energyTariff: 1.12,        // R$/kWh
    energyDutyCycle: 0.65,     // fator médio de uso da fonte durante impressão
    capitalMode: 'depreciation', // 'depreciation' | 'payback'
    pricingMode: 'markup',     // 'markup' | 'margin'
    laborRate: 35,             // R$/h
    prepMinutes: 0,            // setup por pedido (min)
    postMinutes: 0,            // pós-processamento por peça (min)
    defaultPackaging: 0,
    monthlyOverhead: 0,        // custos fixos mensais
    overheadHoursMonth: 160,   // horas/mês p/ ratear overhead
    defaultMargin: 80,         // %
    cardFeePct: 0,             // taxa direta %
    finishingPct: 10,          // acabamento % s/ material (modo simples)
    minPrice: 0,               // preço mínimo unitário
    minOrderTotal: 0,          // pedido mínimo (valor das peças, sem frete)
    rounding: 'none',          // 'none' | '90' | '1' | '5'
    urgencyPct: 30,            // adicional de urgência %
    includeFlush: true,        // incluir purga ACE
    feeOnShipping: false,
    channels: DEFAULT_CHANNELS,
    defaultChannel: 'pix',
    taxes: DEFAULT_TAXES,
    defaultTax: 'mei',
    qtyDiscounts: DEFAULT_QTY_DISCOUNTS,
    coupons: [],
    theme: 'console',
    accent: '#E8A33B',
    soundOn: true,
    forgeBar: true,
    tierRetail: 80,
    tierWholesale: 45,
    tierReseller: 20,
    contactName: '',
    contactWhats: '',
    pixKey: '',
    pixName: '',
    pixCity: 'SAO PAULO',
    pixDepositPct: 0,
    publicEstimate: false,
    notifyWebhookUrl: '',
    nfcFormat: 'ace',
    nfcEnabled: true,
    nfcFormats: [],
    moonkobra: { enabled: false, baseUrl: '', apiKey: '', webhookSecret: '', publicCamera: false },
  };

  const ACCENT_SWATCHES = [
    { name: 'Âmbar', hex: '#E8A33B' },
    { name: 'Laranja', hex: '#E8743B' },
    { name: 'Verde', hex: '#5BD16B' },
    { name: 'Ciano', hex: '#3BC4C4' },
    { name: 'Azul', hex: '#5B9BE8' },
    { name: 'Violeta', hex: '#9B6BE8' },
    { name: 'Rosa', hex: '#E85B9B' },
    { name: 'Vermelho', hex: '#E5533B' },
  ];

  function hexLuminance(hex) {
    const clean = String(hex || '').replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 0.5;
    const toLin = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    const r = toLin(parseInt(clean.slice(0, 2), 16));
    const g = toLin(parseInt(clean.slice(2, 4), 16));
    const b = toLin(parseInt(clean.slice(4, 6), 16));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  const THEME_DEFAULTS = { console: '#E8A33B', blueprint: '#38B6E8', paper: '#C85A2B' };

  // aplica a cor principal + tema globalmente (fonte única de verdade)
  function applyAppTheme(s) {
    const root = document.documentElement;
    const theme = (s && ['console', 'blueprint', 'paper'].includes(s.theme)) ? s.theme : 'console';
    const fallback = THEME_DEFAULTS[theme] || '#E8A33B';
    const rawAccent = (s && s.accent && s.accent !== 'auto') ? s.accent : fallback;
    const accent = /^#[0-9a-fA-F]{6}$/.test(rawAccent) ? rawAccent : fallback;
    const lum = hexLuminance(accent);
    const ink = lum > 0.34 ? '#17130d' : '#ffffff';

    root.setAttribute('data-theme', theme);
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-press', `oklch(from ${accent} calc(l - 0.07) c h)`);
    root.style.setProperty('--accent-wash', theme === 'paper'
      ? `oklch(from ${accent} 0.90 calc(c * 0.28) h)`
      : `oklch(from ${accent} 0.30 calc(c * 0.48) h)`);
    root.style.setProperty('--accent-fg', theme === 'paper'
      ? `oklch(from ${accent} 0.38 calc(c * 0.95) h)`
      : `oklch(from ${accent} 0.84 calc(c * 0.9) h)`);
    root.style.setProperty('--accent-ink', ink);
    root.style.setProperty('--readout-accent', `oklch(from ${accent} calc(l + 0.04) c h)`);

    try {
      localStorage.setItem('calc3d_theme', theme);
      localStorage.setItem('calc3d_accent', accent);
    } catch { /* ignore */ }
  }
  window.applyAppTheme = applyAppTheme;

  // Helper único de estoque & reserva por material
  function materialStock(m, schedule) {
    const mat = m || {};
    const sw = Number(mat.spoolWeight) || 1000;
    const spools = mat.spools != null ? Math.max(0, Number(mat.spools) || 0) : 1;
    const total = sw * spools;
    const remaining = (mat.remainingG !== '' && mat.remainingG != null && Number.isFinite(Number(mat.remainingG)))
      ? Math.max(0, Number(mat.remainingG))
      : total;
    const lowStockG = Number(mat.lowStockG) || 0;
    const reserved = Array.isArray(schedule)
      ? schedule
          .filter(j => j && j.materialId === mat.id && j.deductStock && !j.stockDeducted && (j.status === 'queued' || j.status === 'printing'))
          .reduce((a, j) => a + (Number(j.weightG) || 0) * Math.max(1, Number(j.qty) || 1), 0)
      : 0;
    const available = Math.max(0, remaining - reserved);
    const pct = total > 0 ? Math.min(100, (remaining / total) * 100) : 0;
    const low = remaining <= lowStockG;
    return { spoolWeight: sw, spools, total, remaining, reserved, available, pct, low };
  }

  const CONSUMABLE_PRESETS = [
    { label: 'Cola / fixação', cost: 0.50 },
    { label: 'Spray fixador', cost: 0.80 },
    { label: 'Lixa', cost: 0.30 },
    { label: 'Primer (spray)', cost: 1.20 },
    { label: 'Tinta spray', cost: 1.50 },
    { label: 'Verniz', cost: 1.00 },
    { label: 'Inserto M3 (un)', cost: 0.45 },
    { label: 'Ímã neodímio (un)', cost: 1.20 },
  ];

  // ── Dados de demonstração ────────────────────────────────────────────────────
  const now = Date.now();
  const daysAgo = (d) => now - d * 86400000;
  const localIso = (d) => {
    const dt = new Date(d);
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  };

  const DEMO_SETTINGS = {
    ...SETTINGS,
    contactName: 'Studio Forja 3D',
    contactWhats: '5511987654321',
    pixKey: 'contato@forja3d.com.br',
    pixName: 'Studio Forja 3D',
    defaultMargin: 80,
    soundOn: false,
  };

  const DEMO_PRINTERS = [
    { id: 'prn_d1', name: 'Creality Ender 3 Pro', model: 'FDM 220×220', power: 270, value: 1200, lifespanYears: 3,
      paybackMonths: 18, hoursPerDay: 8, daysPerMonth: 22, maintenancePct: 10, failurePct: 12 },
    { id: 'prn_d2', name: 'Anycubic Kobra X + ACE', model: 'FDM Multicor 4 slots', power: 320, value: 3899, lifespanYears: 4,
      paybackMonths: 24, hoursPerDay: 10, daysPerMonth: 25, maintenancePct: 8, failurePct: 6, maintPerHour: 0.30 },
  ];

  const DEMO_MATERIALS = [
    { id: 'mat_d1', name: 'PLA Branco Básico', type: 'PLA', brand: '3DFila', colorName: 'Branco',
      color: '#f5f5f0', pricePerKg: 99.90, density: 1.25, diameter: 1.75,
      spoolWeight: 1000, spools: 2, remainingG: 1650, lowStockG: 200,
      extMin: 190, extMax: 220, bedMin: 50, bedMax: 60 },
    { id: 'mat_d2', name: 'PETG Transparente', type: 'PETG', brand: '3DFila', colorName: 'Natural',
      color: '#5ec9a8', pricePerKg: 96.90, density: 1.27, diameter: 1.75,
      spoolWeight: 1000, spools: 1, remainingG: 280, lowStockG: 300,
      extMin: 230, extMax: 250, bedMin: 70, bedMax: 90 },
    { id: 'mat_d3', name: 'TPU 95A Preto', type: 'TPU', brand: 'Polymaker', colorName: 'Preto',
      color: '#222222', pricePerKg: 147.90, density: 1.22, diameter: 1.75,
      spoolWeight: 500, spools: 1, remainingG: 380, lowStockG: 100,
      extMin: 220, extMax: 240, bedMin: 40, bedMax: 60 },
    { id: 'mat_d4', name: 'PLA Silk Âmbar', type: 'PLA', brand: '3DFila', colorName: 'Âmbar',
      color: '#E8A33B', pricePerKg: 119.90, density: 1.22, diameter: 1.75,
      spoolWeight: 1000, spools: 3, remainingG: 2800, lowStockG: 200,
      extMin: 200, extMax: 225, bedMin: 55, bedMax: 65 },
    { id: 'mat_d5', name: 'ABS Premium Preto', type: 'ABS', brand: '3DFila', colorName: 'Preto',
      color: '#191919', pricePerKg: 85.90, density: 1.05, diameter: 1.75,
      spoolWeight: 1000, spools: 1, remainingG: 820, lowStockG: 200,
      extMin: 230, extMax: 250, bedMin: 90, bedMax: 110 },
  ];

  function buildDemoQuote(id, name, savedAt, printerId, materialId, inputPatch, status) {
    const printer = DEMO_PRINTERS.find(p => p.id === printerId) || DEMO_PRINTERS[0];
    const material = DEMO_MATERIALS.find(m => m.id === materialId) || DEMO_MATERIALS[0];
    const baseInput = {
      name, quantity: 1, printerId: printer.id, materialId: material.id,
      inputMode: 'weight', weightG: 40, lengthM: '', timeHours: 2, timeMinutes: 0,
      gcodeName: null, gcodeGeo: null, laborHours: 0, modelingFee: 0,
      packaging: 0, shipping: 0, useOverhead: true, consumables: [],
      margin: 80, cardFeePct: 0, notes: '', clientId: '', status: status || 'approved',
      ...inputPatch,
    };
    const result = (typeof window !== 'undefined' && window.CALC)
      ? window.CALC.compute(baseInput, printer, material, DEMO_SETTINGS, DEMO_MATERIALS)
      : { weight: baseInput.weightG, hours: baseInput.timeHours, qty: baseInput.quantity, unitCost: 10, totalCost: 10, unitPrice: 18, totalPrice: 18, unitProfit: 8, totalProfit: 8, margin: 80, fee: 0, shippingTotal: baseInput.shipping || 0, lines: [] };
    return {
      id, name, savedAt, currency: 'BRL',
      materialName: material.name, printerName: printer.name,
      clientId: baseInput.clientId || null,
      status: status || 'approved',
      input: baseInput,
      result,
    };
  }

  const DEMO_HISTORY = [
    buildDemoQuote('q_d1', 'Suporte de Fone', daysAgo(2), 'prn_d1', 'mat_d1', { weightG: 38, timeHours: 2, timeMinutes: 6, quantity: 2, clientId: 'cli_d1' }, 'approved'),
    buildDemoQuote('q_d2', 'Case Raspberry Pi 4', daysAgo(5), 'prn_d2', 'mat_d2', { weightG: 62, timeHours: 3, timeMinutes: 24, quantity: 10, clientId: 'cli_d2' }, 'approved'),
    buildDemoQuote('q_d3', 'Máscara Cosplay V2', daysAgo(8), 'prn_d2', 'mat_d4', { weightG: 148, timeHours: 9, timeMinutes: 12, quantity: 1, laborHours: 0.4, shipping: 18, clientId: 'cli_d3', _mode: 'detailed' }, 'sent'),
    buildDemoQuote('q_d4', 'Sola de Sandália TPU', daysAgo(12), 'prn_d2', 'mat_d3', { weightG: 220, timeHours: 7, timeMinutes: 30, quantity: 6, cardFeePct: 4.99, clientId: 'cli_d2' }, 'approved'),
    buildDemoQuote('q_d5', 'Miniatura DnD — Guerreiro', daysAgo(18), 'prn_d1', 'mat_d1', { weightG: 12, timeHours: 3, timeMinutes: 48, quantity: 1, clientId: 'cli_d4' }, 'approved'),
    buildDemoQuote('q_d6', 'Clip Organizador de Fios (×20)', daysAgo(25), 'prn_d1', 'mat_d1', { weightG: 4, timeHours: 0, timeMinutes: 24, quantity: 20, modelingFee: 10, shipping: 8, clientId: 'cli_d1', _mode: 'detailed' }, 'approved'),
  ];

  const DEMO_CATALOG = [
    {
      id: 'prod_d1', name: 'Suporte de Fone Universal', createdAt: daysAgo(60),
      color: DEMO_MATERIALS[0].color, materialName: DEMO_MATERIALS[0].name, printerName: DEMO_PRINTERS[0].name,
      weight: 38, hours: 2.1, unitCost: DEMO_HISTORY[0].result.unitCost, unitPrice: DEMO_HISTORY[0].result.unitPrice,
      input: { ...DEMO_HISTORY[0].input, clientId: '', quantity: 1 },
    },
    {
      id: 'prod_d2', name: 'Miniatura RPG 32mm', createdAt: daysAgo(45),
      color: DEMO_MATERIALS[3].color, materialName: DEMO_MATERIALS[3].name, printerName: DEMO_PRINTERS[1].name,
      weight: 12, hours: 3.8, unitCost: DEMO_HISTORY[4].result.unitCost, unitPrice: DEMO_HISTORY[4].result.unitPrice,
      input: { ...DEMO_HISTORY[4].input, clientId: '', quantity: 1, laborHours: 0.4, modelingFee: 5, _mode: 'detailed' },
    },
  ];

  const DEMO_DATA = {
    settings: DEMO_SETTINGS,
    printers: DEMO_PRINTERS,
    materials: DEMO_MATERIALS,
    clients: [
      { id: 'cli_d1', name: 'João Makerlabs', contact: '11 98888-1234', notes: 'Prefere PLA. Paga no Pix.', createdAt: daysAgo(90) },
      { id: 'cli_d2', name: 'Loja Geek Imports', contact: 'geek@imports.com.br', notes: 'Pedidos em atacado, prazo 5 dias.', createdAt: daysAgo(60) },
      { id: 'cli_d3', name: 'Studio Prop Art', contact: '@propstudio', notes: 'Cosplay e props. Aceita PETG e TPU.', createdAt: daysAgo(45) },
      { id: 'cli_d4', name: 'Rodrigo Gomes', contact: '47 99999-5678', notes: '', createdAt: daysAgo(15) },
    ],
    history: DEMO_HISTORY,
    schedule: [
      { id: 'job_d1', title: 'Case RPi (lote)', quoteId: 'q_d2', orderId: 'ord_d2', printerId: 'prn_d2', materialId: 'mat_d2',
        status: 'printing', date: localIso(now), dueDate: localIso(now + 2 * 86400000), hours: 3.4, qty: 5, weightG: 62, deductStock: true },
      { id: 'job_d2', title: 'Solados TPU', quoteId: 'q_d4', printerId: 'prn_d2', materialId: 'mat_d3',
        status: 'queued', date: localIso(now + 86400000), dueDate: localIso(now + 4 * 86400000), hours: 7.5, qty: 6, weightG: 220, deductStock: true },
    ],
    catalog: DEMO_CATALOG,
    orders: [
      {
        id: 'ord_d1', os: 'OS-1042', name: 'João Makerlabs', contact: '11 98888-1234',
        deadline: localIso(now + 3 * 86400000), focus: 'detail', color: 'mono',
        quantity: 2, materialPref: 'PLA Branco', notes: 'Suporte p/ headset gamer',
        deliveryMode: 'retirada', paymentStatus: 'pendente', status: 'novo', seen: false,
        publicToken: 'demo-tok-1042',
        model: { mode: 'file', value: 'headset_stand_v3.stl', size: 420000, hasFile: false },
        clientId: 'cli_d1', quoteId: null, createdAt: daysAgo(0.2),
      },
      {
        id: 'ord_d2', os: 'OS-1041', name: 'Loja Geek Imports', contact: '11 97777-4321',
        deadline: localIso(now + 2 * 86400000), focus: 'function', color: 'mono',
        quantity: 10, materialPref: 'PETG Transparente', notes: 'Lote semanal',
        deliveryMode: 'entrega', paymentStatus: 'sinal_pago', depositAmount: 120,
        status: 'em_producao', seen: true, publicToken: 'demo-tok-1041',
        model: { mode: 'link', value: 'https://www.printables.com/model/12345', size: 0, hasFile: false },
        clientId: 'cli_d2', quoteId: 'q_d2', createdAt: daysAgo(3),
      },
    ],
  };

  return {
    MATERIALS, PRINTERS, SETTINGS, DEFAULT_CHANNELS, DEFAULT_TAXES, DEFAULT_QTY_DISCOUNTS,
    CONSUMABLE_PRESETS, ACCENT_SWATCHES, uid, materialStock, DEMO_DATA,
  };
})();
