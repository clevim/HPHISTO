const { readState } = require('./db');

const EVENT_TITLES = {
  new_order: 'Novo pedido recebido',
  quote_approved: 'Orçamento aprovado pelo cliente',
  quote_rejected: 'Orçamento recusado / pedido de ajuste',
  print_done: 'Impressão concluída',
  print_failed: 'Falha / cancelamento na impressão',
  print_paused: 'Impressão pausada',
  test: 'Teste de alerta HΦSTO',
};

function detectKind(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return null;
  if (/^telegram:\/\/([^@]+)@(.+)$/i.test(s)) return 'telegram';
  let parsed;
  try { parsed = new URL(s); } catch { return null; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (host === 'discord.com' || host === 'discordapp.com' || host.endsWith('.discord.com')) return 'discord';
  if (host === 'ntfy.sh' || parsed.pathname.split('/').filter(Boolean).length === 1 && s.includes('ntfy')) return 'ntfy';
  return 'webhook';
}

async function sendNotification(rawUrl, title, message, event, data) {
  const cleanUrl = String(rawUrl || '').trim();
  const kind = detectKind(cleanUrl);
  if (!kind) return { ok: false, error: 'URL de notificação inválida ou não configurada' };

  try {
    let targetUrl = cleanUrl;
    let headers = { 'Content-Type': 'application/json' };
    let body;

    if (kind === 'discord') {
      body = JSON.stringify({
        username: 'HΦSTO Studio',
        embeds: [{
          title,
          description: message,
          color: event === 'print_failed' || event === 'quote_rejected' ? 0xe5533b : 0xe8a33b,
          timestamp: new Date().toISOString(),
        }],
      });
    } else if (kind === 'telegram') {
      const m = cleanUrl.match(/^telegram:\/\/([^@]+)@(.+)$/i);
      const token = decodeURIComponent(m[1]);
      const chatId = decodeURIComponent(m[2]);
      targetUrl = `https://api.telegram.org/bot${token}/sendMessage`;
      body = JSON.stringify({
        chat_id: chatId,
        text: `${title}\n${message}`,
      });
    } else if (kind === 'ntfy') {
      headers = { Title: title, 'Content-Type': 'text/plain; charset=utf-8' };
      body = message;
    } else {
      body = JSON.stringify({ event, title, message, data: data || {}, ts: Date.now() });
    }

    const r = await fetch(targetUrl, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(4000),
    });
    return { ok: r.ok, status: r.status, error: r.ok ? undefined : `HTTP ${r.status}` };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : 'Erro de rede' };
  }
}

function buildMessage(event, data = {}) {
  switch (event) {
    case 'new_order':
      return `${data.os || 'OS'} · Cliente: ${data.name || '—'} · Item: ${data.item || '—'} (×${data.qty || 1})`;
    case 'quote_approved':
      return `${data.os ? data.os + ' · ' : ''}${data.name || 'Orçamento'} aprovado pelo cliente!`;
    case 'quote_rejected':
      return `${data.os ? data.os + ' · ' : ''}${data.name || 'Orçamento'} recusado/ajuste: ${data.reason || 'sem observação'}`;
    case 'print_done':
      return `Job ${data.title || data.filename || ''} finalizado!`;
    case 'print_failed':
      return `Atenção no job ${data.title || data.filename || ''} (${data.rawEvent || 'falha'})`;
    case 'print_paused':
      return `Job ${data.title || data.filename || ''} pausado.`;
    default:
      return data.message || EVENT_TITLES[event] || 'Notificação HΦSTO';
  }
}

function notifyEvent(event, data) {
  try {
    const state = readState();
    const url = state.settings?.notifyWebhookUrl;
    if (!url) return;
    const title = EVENT_TITLES[event] || 'HΦSTO Studio';
    const msg = buildMessage(event, data);
    Promise.resolve(sendNotification(url, title, msg, event, data)).catch(() => {});
  } catch { /* fire-and-forget */ }
}

module.exports = { notifyEvent, sendNotification };
