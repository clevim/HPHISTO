const { db } = require('./db');

const VALID_STATUSES = new Set([
  'novo', 'em_analise', 'orcado', 'aguardando_aprovacao',
  'aprovado', 'em_producao', 'pos_processamento', 'pronto',
  'entregue', 'cancelado',
]);
const LEGACY_MAP = Object.assign(Object.create(null), {
  producao: 'em_producao',
  em_andamento: 'em_producao',
  aguardando: 'aguardando_aprovacao',
  concluido: 'entregue',
  feito: 'entregue',
});

function normStatus(st) {
  if (!st || typeof st !== 'string') return 'novo';
  if (VALID_STATUSES.has(st)) return st;
  return LEGACY_MAP[st] || 'novo';
}

function safeMaterialCapacity(mat) {
  const sw = Number(mat.spoolWeight);
  const spoolWeight = (Number.isFinite(sw) && sw > 0) ? sw : 1000;
  const rawSpools = (mat.spools !== '' && mat.spools != null) ? Number(mat.spools) : 1;
  const spools = Number.isFinite(rawSpools) ? Math.max(0, rawSpools) : 1;
  return { spoolWeight, spools, total: spoolWeight * spools };
}

function deductMaterialGrams(state, matId, grams) {
  if (!matId || !Number.isFinite(grams) || grams <= 0) return false;
  const mat = (state.materials || []).find(m => m && m.id === matId);
  if (!mat) return false;
  const { total } = safeMaterialCapacity(mat);
  const hasRem = mat.remainingG !== '' && mat.remainingG != null && Number.isFinite(Number(mat.remainingG));
  const cur = hasRem ? Number(mat.remainingG) : total;
  mat.remainingG = Math.max(0, +(cur - grams).toFixed(2));
  return true;
}

// Dá baixa idempotente no estoque (single ou multi-tool + actualGrams); só marca stockDeducted quando algo foi baixado
function deductJobStock(state, job, actualGrams) {
  if (!job || job.stockDeducted || !job.deductStock) return false;
  const qty = Math.max(1, Number(job.qty) || 1);
  const actual = Number.isFinite(Number(actualGrams)) && Number(actualGrams) > 0 ? Number(actualGrams) : 0;
  let anyDeducted = false;

  if (Array.isArray(job.tools) && job.tools.some(tl => tl && tl.materialId)) {
    const validTools = job.tools.filter(tl => tl && typeof tl === 'object' && tl.materialId);
    const plannedTotal = validTools.reduce((sum, tl) => {
      const g = Math.max(0, Number(tl.grams ?? tl.weightG ?? 0) || 0);
      const fl = Math.max(0, Number(tl.flushG || 0) || 0);
      return sum + (g + fl) * qty;
    }, 0);

    if (plannedTotal > 0) {
      const scale = actual > 0 ? (actual / plannedTotal) : 1;
      for (const tl of validTools) {
        const g = Math.max(0, Number(tl.grams ?? tl.weightG ?? 0) || 0);
        const fl = Math.max(0, Number(tl.flushG || 0) || 0);
        if (deductMaterialGrams(state, tl.materialId, (g + fl) * qty * scale)) anyDeducted = true;
      }
    } else if (actual > 0 && validTools[0]) {
      if (deductMaterialGrams(state, validTools[0].materialId, actual)) anyDeducted = true;
    }
  } else if (job.materialId) {
    const planned = Math.max(0, (Number(job.weightG) || 0) * qty);
    const deduct = actual > 0 ? actual : planned;
    if (deductMaterialGrams(state, job.materialId, deduct)) anyDeducted = true;
  }

  if (anyDeducted) {
    job.stockDeducted = true;
    job.serverUpdatedAt = Date.now();
  }
  return anyDeducted;
}

function syncOrderAfterJobDone(state, job) {
  if (!job || (!job.quoteId && !job.orderId)) return;
  const relatedJobs = (state.schedule || []).filter(j =>
    j && ((job.orderId && j.orderId === job.orderId) || (job.quoteId && j.quoteId === job.quoteId))
  );
  if (relatedJobs.length > 0 && !relatedJobs.every(j => j.status === 'done')) return;

  const order = job.orderId
    ? db.prepare('SELECT * FROM orders WHERE id = ?').get(job.orderId)
    : db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(job.quoteId);
  if (!order) return;
  const st = normStatus(order.status);
  if (st !== 'entregue' && st !== 'cancelado' && st !== 'pronto') {
    db.prepare("UPDATE orders SET status = 'pos_processamento', updated_at = unixepoch() WHERE id = ?").run(order.id);
  }
}

module.exports = { safeMaterialCapacity, deductJobStock, syncOrderAfterJobDone };
