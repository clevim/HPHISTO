// Validação leve de `settings`: impede que um cliente com bug grave tipos absurdos
// (ex.: objeto no lugar de número) e corrompa o cálculo. Chaves desconhecidas são aceitas
// para manter compatibilidade com versões futuras do app.

const NUMERIC = [
  'energyTariff', 'energyDutyCycle', 'laborRate', 'prepMinutes', 'postMinutes',
  'defaultPackaging', 'monthlyOverhead', 'overheadHoursMonth', 'defaultMargin',
  'cardFeePct', 'finishingPct', 'minPrice', 'minOrderTotal', 'urgencyPct', 'tierRetail',
  'tierWholesale', 'tierReseller', 'pixDepositPct',
];
const BOOLEAN = ['includeFlush', 'feeOnShipping', 'soundOn', 'forgeBar', 'publicEstimate', 'nfcEnabled'];
const STRING = [
  'lang', 'currency', 'capitalMode', 'pricingMode', 'rounding', 'defaultChannel', 'defaultTax',
  'theme', 'accent', 'contactName', 'contactWhats', 'pixKey', 'pixName', 'pixCity',
  'notifyWebhookUrl', 'nfcFormat',
];
const ARRAY = ['channels', 'taxes', 'qtyDiscounts', 'coupons', 'nfcFormats'];
const OBJECT = ['moonkobra'];
const MAX_STRING = 2000;

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function validateSettings(s) {
  if (!isPlainObject(s)) return 'Campo "settings" deve ser um objeto';
  for (const k of NUMERIC) {
    if (!(k in s)) continue;
    const v = s[k];
    if (v === '' || v === null) continue;
    if (typeof v === 'number' ? !Number.isFinite(v)
      : !(typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)))) {
      return `settings.${k} deve ser numérico`;
    }
  }
  for (const k of BOOLEAN) {
    if (k in s && s[k] !== null && typeof s[k] !== 'boolean' && s[k] !== 0 && s[k] !== 1) {
      return `settings.${k} deve ser booleano`;
    }
  }
  for (const k of STRING) {
    if (k in s && s[k] !== null && (typeof s[k] !== 'string' || s[k].length > MAX_STRING)) {
      return `settings.${k} deve ser texto (máx. ${MAX_STRING})`;
    }
  }
  for (const k of ARRAY) {
    if (k in s && s[k] !== null && !Array.isArray(s[k])) return `settings.${k} deve ser uma lista`;
  }
  for (const k of OBJECT) {
    if (k in s && s[k] !== null && !isPlainObject(s[k])) return `settings.${k} deve ser um objeto`;
  }
  const cf = Number(s.cardFeePct);
  if (s.cardFeePct !== '' && s.cardFeePct != null && (cf < 0 || cf >= 100)) {
    return 'settings.cardFeePct deve estar entre 0 e 99.9';
  }
  return null;
}

module.exports = { validateSettings };
