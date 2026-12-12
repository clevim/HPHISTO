// O que cada papel enxerga do estado do estúdio.
// O operador não vê o financeiro nem as chaves secretas (MoonKobra, webhook de alertas).
// Segredos ocultos chegam ao app como REDACTED; se voltarem assim num salvamento,
// o servidor mantém o valor guardado.

const REDACTED = '__hfsto_oculto__';

function hide(v) {
  return v ? REDACTED : '';
}

function redactSettings(settings) {
  const s = { ...(settings || {}) };
  if (s.moonkobra && typeof s.moonkobra === 'object') {
    s.moonkobra = { ...s.moonkobra, apiKey: hide(s.moonkobra.apiKey), webhookSecret: hide(s.moonkobra.webhookSecret) };
  }
  if ('notifyWebhookUrl' in s) s.notifyWebhookUrl = hide(s.notifyWebhookUrl);
  return s;
}

function redactPrinter(p) {
  if (!p || typeof p !== 'object' || !p.moonkobraApiKey) return p;
  return { ...p, moonkobraApiKey: REDACTED };
}

function viewStateFor(user, state) {
  if (user && user.role === 'admin') return state;
  return {
    ...state,
    printers: (state.printers || []).map(redactPrinter),
    expenses: [],
    settings: redactSettings(state.settings),
  };
}

// Repõe chaves de impressora que o app devolveu ocultas
function restorePrinterSecrets(incoming, prev) {
  const prevById = new Map((prev || []).filter(p => p && p.id).map(p => [p.id, p]));
  return (incoming || []).map(p => {
    if (!p || typeof p !== 'object' || p.moonkobraApiKey !== REDACTED) return p;
    const old = prevById.get(p.id);
    return { ...p, moonkobraApiKey: (old && old.moonkobraApiKey) || '' };
  });
}

// Campos de integração que só o admin altera. Sem isso, um operador poderia apontar a
// impressora para outro endereço e o servidor mandaria a chave MoonKobra para lá.
const PRINTER_LOCKED = ['moonkobraUrl', 'moonkobraApiKey'];

function lockPrinterFields(p, old) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return p;
  const out = { ...p };
  for (const f of PRINTER_LOCKED) {
    if (old && old[f] !== undefined) out[f] = old[f];
    else delete out[f];
  }
  return out;
}

function lockPrinterIntegration(incoming, prev) {
  const prevById = new Map((prev || []).filter(p => p && p.id).map(p => [p.id, p]));
  return (incoming || []).map(p => lockPrinterFields(p, p && prevById.get(p.id)));
}

module.exports = {
  REDACTED, PRINTER_LOCKED, redactSettings, redactPrinter, viewStateFor,
  restorePrinterSecrets, lockPrinterFields, lockPrinterIntegration,
};
