import { INCOME_CATEGORIES } from '../data/initialState';
import {
  buildSafeDueDate,
  computeCardInvoiceDueDate,
  generateInstallmentSchedule,
  addMonthsToDate,
  getAutoWeekOfMonth,
  getCategories,
  getEffectiveMonthIncome,
  getMonthlyExtraNetSummary,
  getMonthlyCdiReserveSummary,
  computeUberItemBreakdown,
  isAutoSalaryTransaction,
  getDaysDiffFromToday,
  getMonthLabel,
  shiftYearMonth
} from './formatters';
import {
  parseStatementText,
  suggestCategorySmart,
  detectStatementDuplicates,
  normalizeTextForMatch,
  isInvoicePaymentLine
} from './statementParser';

export const AI_CONFIG_KEY = 'finanpro_ai_config_v1';
export const MAX_ATTACHMENT_BYTES = 18 * 1024 * 1024; // 18 MB

export const SUPABASE_AI_EDGE_FUNCTION_TEMPLATE = `// Edge Function opcional no Supabase (supabase/functions/finanpro-ai/index.ts)
// Inclui CORS completo e preflight OPTIONS conforme diretrizes arquiteturais do FinanPro!
import { serve } from "https://deno.land/std@0.192.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    const body = await req.json();
    const model = body.model || "gemini-2.5-flash";
    const resp = await fetch(
      \`https://generativelanguage.googleapis.com/v1beta/models/\${model}:generateContent?key=\${geminiKey}\`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body.geminiPayload)
      }
    );
    const data = await resp.json();
    return new Response(JSON.stringify(data), {
      status: resp.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
});`;

export function getAiConfig(state = null) {
  const shared = state?.couple?.sharedAiConfig || null;
  const defaults = {
    provider: 'auto', // 'auto' (sem chave!) | 'gemini' | 'openai' | 'custom_proxy'
    apiKey: '',
    model: 'gemini-2.5-flash',
    proxyUrl: '',
    syncWithCouple: false
  };

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(AI_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const merged = {
          ...defaults,
          ...parsed,
          apiKey: (parsed.apiKey || shared?.apiKey || '').trim(),
          provider: parsed.provider || shared?.provider || 'auto',
          model: parsed.model || shared?.model || 'gemini-2.5-flash',
          proxyUrl: (parsed.proxyUrl || shared?.proxyUrl || '').trim()
        };
        return merged;
      }
    }
  } catch (_) {
    // ignore storage read error
  }

  if (shared && (shared.apiKey || shared.proxyUrl || shared.provider)) {
    return {
      ...defaults,
      ...shared,
      syncWithCouple: true
    };
  }
  return defaults;
}

export function saveAiConfig(config = {}) {
  const clean = {
    provider: config.provider || 'auto',
    apiKey: (config.apiKey || '').trim(),
    model: (config.model || 'gemini-2.5-flash').trim(),
    proxyUrl: (config.proxyUrl || '').trim(),
    syncWithCouple: Boolean(config.syncWithCouple)
  };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(clean));
    }
  } catch (err) {
    console.warn('Falha ao salvar configuração de IA:', err);
  }
  return clean;
}

export function isAiConfigured(cfg) {
  if (!cfg || !cfg.provider || cfg.provider === 'auto') return true;
  if (cfg.provider === 'custom_proxy') {
    return Boolean(cfg.proxyUrl && cfg.proxyUrl.startsWith('http'));
  }
  return Boolean(cfg.apiKey && cfg.apiKey.length >= 10);
}

export async function prepareAiAttachment(file) {
  if (!file) throw new Error('Arquivo inválido.');
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(`O arquivo "${file.name}" excede o limite de 18 MB.`);
  }

  const lowerName = (file.name || 'anexo').toLowerCase();
  const mime =
    file.type ||
    (lowerName.endsWith('.pdf')
      ? 'application/pdf'
      : lowerName.endsWith('.png')
      ? 'image/png'
      : lowerName.endsWith('.webp')
      ? 'image/webp'
      : lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')
      ? 'image/jpeg'
      : 'text/plain');

  const isTextStatement =
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.ofx') ||
    lowerName.endsWith('.txt') ||
    mime.startsWith('text/');

  if (isTextStatement) {
    const textContent = await file.text();
    return {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: file.name || 'extrato.txt',
      mimeType: 'text/plain',
      kind: 'text',
      size: file.size,
      textContent
    };
  }

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Falha ao ler arquivo "${file.name}".`));
    reader.readAsDataURL(file);
  });

  const commaIdx = dataUrl.indexOf(',');
  const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const isPdf = mime === 'application/pdf' || lowerName.endsWith('.pdf');

  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: file.name || (isPdf ? 'documento.pdf' : 'imagem.png'),
    mimeType: isPdf ? 'application/pdf' : mime,
    kind: isPdf ? 'pdf' : 'image',
    size: file.size,
    base64Data,
    previewUrl: isPdf ? '' : dataUrl
  };
}

export function resolveCardFromHint(hint, cards = []) {
  if (!Array.isArray(cards) || cards.length === 0) return null;
  if (!hint) return null;
  const exact = cards.find((c) => c.id === hint);
  if (exact) return exact;

  const normHint = normalizeTextForMatch(hint);
  return (
    cards.find((c) => {
      const normName = normalizeTextForMatch(c.name);
      return (
        normName.includes(normHint) ||
        normHint.includes(normName.split(' ')[0])
      );
    }) || null
  );
}

const MEMORY_STOP_WORDS = new Set([
  'pix', 'compra', 'compras', 'pagamento', 'pago', 'gasto', 'gastei', 'loja', 'mercado',
  'supermercado', 'uber', 'corrida', 'corridas', 'parcela', 'fatura', 'conta', 'de', 'da',
  'do', 'dos', 'das', 'em', 'no', 'na', 'para', 'com', 'por', 'via', 'cartao'
]);

export function extractMemoryKeyword(title = '') {
  const tokens = normalizeTextForMatch(title)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !MEMORY_STOP_WORDS.has(t));
  return tokens[0] || '';
}

export function applyMemoryRuleIfMatch(title = '', memoryRules = {}) {
  if (!memoryRules || typeof memoryRules !== 'object') return null;
  const norm = normalizeTextForMatch(title);
  if (!norm) return null;
  const entries = Object.entries(memoryRules);
  for (const [kw, rule] of entries) {
    if (kw && norm.includes(kw) && rule && typeof rule === 'object') {
      return rule;
    }
  }
  return null;
}

export function learnMemoryRulesFromDrafts(drafts = [], state = {}) {
  const existing = { ...(state?.couple?.aiMemoryRules || {}) };
  const nowIso = new Date().toISOString();
  (drafts || []).forEach((d) => {
    if (!d || d.selected === false) return;
    if (!['single', 'installment', 'indefinite'].includes(d.entryKind)) return;
    const kw = extractMemoryKeyword(d.title);
    if (!kw) return;
    existing[kw] = {
      category: d.category,
      owner: d.owner,
      paymentMethod: d.paymentMethod,
      cardId: d.cardId || '',
      updatedAt: nowIso
    };
  });
  return existing;
}

export function buildProactiveInsights(state = {}) {
  const selectedMonth = state?.selectedMonth || '2026-12';
  const transactions = state?.transactions || [];
  const commitments = state?.commitments || [];
  const budgets = state?.categoryBudgets || {};
  const categories = getCategories(state);

  const monthExpenses = transactions.filter(
    (t) => t.type === 'expense' && t.dueDate && t.dueDate.startsWith(selectedMonth)
  );

  const overdue = [];
  const dueSoon = [];
  monthExpenses
    .filter((t) => t.status === 'pending')
    .forEach((t) => {
      const diff = getDaysDiffFromToday(t.dueDate);
      if (diff !== null && diff < 0) overdue.push(t);
      else if (diff !== null && diff >= 0 && diff <= 3) dueSoon.push({ ...t, diffDays: diff });
    });

  const overBudgetCats = categories
    .map((cat) => {
      const limit = Number(budgets[cat.id] || 0);
      if (limit <= 0) return null;
      const spent = monthExpenses
        .filter((t) => t.category === cat.id)
        .reduce((a, t) => a + Number(t.amount || 0), 0);
      const pct = Math.round((spent / limit) * 100);
      return pct >= 80 ? { id: cat.id, name: cat.name, spent, limit, pct } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.pct - a.pct);

  // Alívio de Caixa: parcelamentos ativos que encerram neste mês ou nos próximos 2 meses
  const ym1 = shiftYearMonth(selectedMonth, 1);
  const ym2 = shiftYearMonth(selectedMonth, 2);
  const reliefCommitments = commitments
    .filter((c) => {
      if (c.isIndefinite || c.type !== 'installment' || !c.endDate) return false;
      const endYm = c.endDate.slice(0, 7);
      return endYm >= selectedMonth && endYm <= ym2;
    })
    .map((c) => ({
      title: c.title,
      endYm: c.endDate.slice(0, 7),
      monthlyAmount: Number(c.monthlyAmount || 0)
    }))
    .filter((c) => c.monthlyAmount > 0);

  const reliefTotal = Number(
    reliefCommitments.reduce((a, c) => a + c.monthlyAmount, 0).toFixed(2)
  );

  return {
    overdue,
    dueSoon,
    overBudgetCats,
    reliefCommitments,
    reliefTotal
  };
}

export function buildWhatsappCoupleSummary(state = {}) {
  const couple = state?.couple || {};
  const p1 = couple.partner1Name || 'Wesley';
  const p2 = couple.partner2Name || 'Beatriz';
  const selectedMonth = state?.selectedMonth || '2026-12';
  const snap = buildFinancialSnapshotSummary(state);
  const monthTxs = (state?.transactions || []).filter(
    (t) => t.dueDate && t.dueDate.startsWith(selectedMonth)
  );

  const eff = getEffectiveMonthIncome(state, selectedMonth);
  const extra = getMonthlyExtraNetSummary(state, selectedMonth);
  const p1Inc = eff.partner1Income + extra.p1ReceivedNet;
  const p2Inc = eff.partner2Income + extra.p2ReceivedNet;
  const totalInc = p1Inc + p2Inc;
  const p1Ratio =
    couple.splitMode === 'equal' ? 0.5 : totalInc > 0 ? p1Inc / totalInc : 0.5;
  const p2Ratio = 1 - p1Ratio;

  const jointExpenses = monthTxs.filter(
    (t) => t.type === 'expense' && t.owner === 'joint' && t.category !== 'dizimo'
  );
  const totalJoint = jointExpenses.reduce((a, t) => a + Number(t.amount || 0), 0);
  const p1PaidJoint = jointExpenses
    .filter((t) => t.paidBy === 'partner1')
    .reduce((a, t) => a + Number(t.amount || 0), 0);
  const diff = Number((p1PaidJoint - totalJoint * p1Ratio).toFixed(2));

  const fmt = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const settlementLine =
    Math.abs(diff) < 1
      ? '✅ Contas da casa 100% empatadas neste mês!'
      : diff > 0
      ? `🤝 *${p2}* transfere *${fmt(diff)}* para *${p1}*`
      : `🤝 *${p1}* transfere *${fmt(Math.abs(diff))}* para *${p2}*`;

  return [
    `💑 *Resumo FinanPro! — ${getMonthLabel(selectedMonth)}*`,
    ``,
    `💰 *Renda Total:* ${fmt(snap.totalIncome)}`,
    `🧾 *Despesas:* ${fmt(snap.totalExpense)} (Pagas: ${fmt(snap.paidExpense)} · Faltam: ${fmt(snap.pendingExpense)})`,
    `✨ *Saldo Livre Previsto:* ${fmt(snap.freeBalance)}`,
    ``,
    `🏠 *Divisão da Casa (${Math.round(p1Ratio * 100)}% / ${Math.round(p2Ratio * 100)}%):*`,
    `• Total Conjunto: ${fmt(totalJoint)}`,
    `• ${settlementLine}`
  ].join('\n');
}

export function buildFinancialSnapshotSummary(state = {}) {
  const couple = state?.couple || {};
  const selectedMonth = state?.selectedMonth || '2026-12';
  const transactions = state?.transactions || [];
  const extraIncomes = state?.extraIncomes || [];
  const cards = state?.cards || [];
  const goals = state?.goals || [];

  const monthTxs = transactions.filter((t) => t.dueDate && t.dueDate.startsWith(selectedMonth));
  const monthExpenses = monthTxs.filter((t) => t.type === 'expense');
  const paidExpense = monthExpenses
    .filter((t) => t.status === 'paid')
    .reduce((a, t) => a + Number(t.amount || 0), 0);
  const pendingExpense = monthExpenses
    .filter((t) => t.status === 'pending')
    .reduce((a, t) => a + Number(t.amount || 0), 0);
  const totalExpense = paidExpense + pendingExpense;

  const effIncome = getEffectiveMonthIncome(state, selectedMonth);
  const extraSummary = getMonthlyExtraNetSummary(state, selectedMonth);
  const adhocIncome = monthTxs
    .filter((t) => t.type === 'income' && !isAutoSalaryTransaction(t))
    .reduce((a, t) => a + Number(t.amount || 0), 0);
  const totalIncome =
    effIncome.partner1Income +
    effIncome.partner2Income +
    extraSummary.totalReceivedNet +
    adhocIncome;
  const cdiReserve = getMonthlyCdiReserveSummary(transactions, selectedMonth, 'all');
  const freeBalance = Number((totalIncome - totalExpense + cdiReserve.netBudgetDelta).toFixed(2));

  const openTanksAndBatches = extraIncomes
    .filter(
      (i) =>
        (i.type === 'uber' || i.type === 'fruits') &&
        !(Boolean(i.tankClosed) && i.status === 'received')
    )
    .map((i) => {
      const bd = computeUberItemBreakdown(i);
      return {
        id: i.id,
        type: i.type,
        title: i.title,
        date: i.date,
        owner: i.owner,
        lucroLivre: bd.lucroLivre,
        fruits: Array.isArray(bd.fruitBreakdown)
          ? bd.fruitBreakdown.map((f) => ({
              id: f.id,
              name: f.name,
              unit: f.unit,
              remainingQty: f.remainingQty
            }))
          : []
      };
    });

  const pendingBills = monthExpenses
    .filter((t) => t.status === 'pending')
    .slice(0, 20)
    .map((t) => ({
      id: t.id,
      title: t.title,
      amount: Number(t.amount || 0),
      dueDate: t.dueDate,
      paymentMethod: t.paymentMethod,
      cardId: t.cardId || '',
      alreadyFundedInCdi: Boolean(t.alreadyFundedInCdi)
    }));

  const goalsList = goals.map((g) => ({
    id: g.id,
    title: g.title,
    currentAmount: Number(g.currentAmount || 0),
    targetAmount: Number(g.targetAmount || 0)
  }));

  const cardBestHint = (() => {
    if (cards.length === 0) return null;
    const todayDay = new Date().getDate();
    return [...cards].sort((a, b) => {
      const aAfter = todayDay >= (a.closingDay || 10) ? 1 : 0;
      const bAfter = todayDay >= (b.closingDay || 10) ? 1 : 0;
      if (aAfter !== bAfter) return bAfter - aAfter; // Prefer card already past closing (longer to pay)
      return (b.dueDay || 15) - (a.dueDay || 15);
    })[0];
  })();

  const cardsSummary = cards.map((c) => {
    const monthInvoice = monthExpenses
      .filter((t) => t.paymentMethod === 'Cartão de Crédito' && t.cardId === c.id)
      .reduce((a, t) => a + Number(t.amount || 0), 0);
    const blockedLimit = transactions
      .filter(
        (t) =>
          t.type === 'expense' &&
          t.paymentMethod === 'Cartão de Crédito' &&
          t.cardId === c.id &&
          t.status === 'pending'
      )
      .reduce((a, t) => a + Number(t.amount || 0), 0);
    const limit = Number(c.limit || 0);
    return {
      id: c.id,
      name: c.name,
      closingDay: c.closingDay || 10,
      dueDay: c.dueDay || 15,
      limit,
      monthInvoice: Number(monthInvoice.toFixed(2)),
      blockedLimit: Number(blockedLimit.toFixed(2)),
      availableLimit: limit > 0 ? Number((limit - blockedLimit).toFixed(2)) : null
    };
  });

  const upcomingRelief = [1, 2, 3].map((offset) => {
    const ym = shiftYearMonth(selectedMonth, offset);
    const pendingTotal = transactions
      .filter((t) => t.type === 'expense' && t.status === 'pending' && t.dueDate?.startsWith(ym))
      .reduce((a, t) => a + Number(t.amount || 0), 0);
    return {
      month: ym,
      label: getMonthLabel(ym),
      pendingExpenses: Number(pendingTotal.toFixed(2))
    };
  });

  const pendingFundedInCdi = Number(
    monthExpenses
      .filter((t) => t.status === 'pending' && t.alreadyFundedInCdi)
      .reduce((a, t) => a + Number(t.amount || 0), 0)
      .toFixed(2)
  );
  const pendingCashNeeded = Math.max(0, Number((pendingExpense - pendingFundedInCdi).toFixed(2)));

  return {
    selectedMonth,
    totalIncome: Number(totalIncome.toFixed(2)),
    totalExpense: Number(totalExpense.toFixed(2)),
    paidExpense: Number(paidExpense.toFixed(2)),
    pendingExpense: Number(pendingExpense.toFixed(2)),
    pendingFundedInCdi,
    pendingCashNeeded,
    cdiNetBudgetDelta: Number((cdiReserve.netBudgetDelta || 0).toFixed(2)),
    freeBalance,
    extraReceivedLucro: Number((extraSummary.totalReceivedLucroLivre || 0).toFixed(2)),
    extraPendingLucro: Number((extraSummary.totalPendingLucroLivre || 0).toFixed(2)),
    openTanksAndBatches,
    pendingBills,
    goalsList,
    cardsSummary,
    upcomingRelief,
    cardBestHint
  };
}

export function buildCopilotSystemPrompt(state, currentDrafts = []) {
  const couple = state?.couple || {};
  const p1 = couple.partner1Name || 'Parceiro 1';
  const p2 = couple.partner2Name || 'Parceiro 2';
  const selectedMonth = state?.selectedMonth || '2026-11';
  const todayIso = new Date().toISOString().slice(0, 10);
  const cards = state?.cards || [];
  const expenseCats = getCategories(state);
  const snapshot = buildFinancialSnapshotSummary(state);

  const cardsContext =
    cards.length > 0
      ? cards
          .map(
            (c) =>
              `- id: "${c.id}" | nome: "${c.name}" | titular: ${
                c.owner === 'partner2' ? p2 : c.owner === 'partner1' ? p1 : 'Casal'
              } | fecha dia ${c.closingDay} | vence dia ${c.dueDay}`
          )
          .join('\n')
      : '- Nenhum cartão cadastrado (usar PIX / Boleto / Dinheiro)';

  const expCatContext = expenseCats.map((c) => `"${c.id}" (${c.name})`).join(', ');
  const incCatContext = INCOME_CATEGORIES.map((c) => `"${c.id}" (${c.name})`).join(', ');

  const draftsSummary =
    Array.isArray(currentDrafts) && currentDrafts.length > 0
      ? JSON.stringify(
          currentDrafts.map((d) => ({
            draftId: d.draftId,
            entryKind: d.entryKind,
            type: d.type,
            title: d.title,
            amount: d.amount,
            valueBasis: d.valueBasis,
            purchaseDate: d.purchaseDate,
            dueDate: d.dueDate,
            respectExplicitDueDate: Boolean(d.respectExplicitDueDate),
            paymentMethod: d.paymentMethod,
            cardId: d.cardId,
            category: d.category,
            owner: d.owner,
            paidBy: d.paidBy,
            status: d.status,
            alreadyFundedInCdi: Boolean(d.alreadyFundedInCdi),
            installmentNumber: d.installmentNumber,
            installmentsCount: d.installmentsCount,
            hasDownPayment: Boolean(d.hasDownPayment),
            downPayment: d.downPayment,
            generateRemainingInstallments: Boolean(d.generateRemainingInstallments),
            extraType: d.extraType,
            selected: d.selected !== false
          }))
        )
      : '[]';

  return `Você é o Copiloto Financeiro Inteligente do aplicativo "FinanPro! | Finanças a Dois", ajudando o casal ${p1} (partner1) e ${p2} (partner2).
Data de hoje: ${todayIso}. Mês ativo na tela do usuário: ${selectedMonth}.

CARTÕES DO CASAL:
${cardsContext}

CATEGORIAS DE DESPESA VÁLIDAS (use exatamente o id):
${expCatContext}

CATEGORIAS DE RECEITA VÁLIDAS (use exatamente o id):
${incCatContext}

RASCUNHO ATUAL EM TELA (stagedDrafts):
${draftsSummary}

RESUMO FINANCEIRO REAL DO MÊS (${selectedMonth}):
- Renda Total: R$ ${snapshot.totalIncome.toFixed(2)} | Despesas Totais: R$ ${snapshot.totalExpense.toFixed(2)} (Pagas: R$ ${snapshot.paidExpense.toFixed(2)} / Faltam do mês: R$ ${snapshot.pendingCashNeeded.toFixed(2)} / Já guardado CDI p/ pendentes: R$ ${snapshot.pendingFundedInCdi.toFixed(2)})
- Saldo Livre Previsto: R$ ${snapshot.freeBalance.toFixed(2)} | Renda Extra Lucro Livre (Recebido: R$ ${snapshot.extraReceivedLucro.toFixed(2)} / Em apuração: R$ ${snapshot.extraPendingLucro.toFixed(2)})
- Faturas e Limites dos Cartões: ${snapshot.cardsSummary.length > 0 ? JSON.stringify(snapshot.cardsSummary) : 'Nenhum'}
- Melhor cartão hoje (prazo maior): ${snapshot.cardBestHint ? `${snapshot.cardBestHint.name} (fecha dia ${snapshot.cardBestHint.closingDay}, vence dia ${snapshot.cardBestHint.dueDay})` : 'Nenhum'}
- Previsão Próximos 3 Meses (despesas pendentes): ${JSON.stringify(snapshot.upcomingRelief)}
- Tanques Uber / Lotes de Frutas ABERTOS: ${snapshot.openTanksAndBatches.length > 0 ? JSON.stringify(snapshot.openTanksAndBatches) : 'Nenhum aberto'}
- Contas Pendentes do Mês (amostra): ${snapshot.pendingBills.length > 0 ? JSON.stringify(snapshot.pendingBills.slice(0, 12)) : 'Nenhuma'}
- Caixinhas / Metas Ativas: ${snapshot.goalsList.length > 0 ? JSON.stringify(snapshot.goalsList) : 'Nenhuma'}

SUA MISSÃO:
1. Extrair despesas, faturas, comprovantes Pix, cupons fiscais, parcelamentos ou receitas de qualquer imagem (print/foto), PDF (fatura/extrato) ou mensagem enviada pelo usuário.
2. Responder dúvidas consultivas reais sobre as finanças do casal usando o RESUMO FINANCEIRO REAL acima (ex: saldo livre, simulação "posso comprar X em Nx", melhor cartão do dia) retornando mode: "keep" e items: [].
3. Se houver um Tanque Uber ou Lote de Frutas ABERTO e o usuário informar corridas, merendas ou vendas de frutas (ex: "fiz 180 na uber", "gastei 15 de lanche no tanque", "vendi 2kg de morango por 70"), use entryKind: "tank_log", targetTankId: "<id do tanque/lote>", logKind: "earning"|"expense", fruitId (se fruta) e qtySold (se informado).
4. Se o usuário pedir para quitar uma conta pendente do mês ("paguei a internet"), use entryKind: "pay_tx", targetTxId: "<id da conta pendente>". Se pedir para guardar dinheiro em uma Caixinha/Meta ("guardei 300 na viagem"), use entryKind: "goal_deposit", targetGoalId: "<id da meta>", amount: 300, recordAsTransaction: true. Se pedir para separar compra no CDI, use entryKind: "cdi_reserve", targetTxId: "<id>".
5. Conversar naturalmente com o usuário em Português do Brasil para ajustar o RASCUNHO ATUAL conforme as instruções dele (ex: mudar cartão, dividir ou parcelar uma compra, definir entrada, trocar quem pagou, filtrar itens, marcar como pago ou guardado no CDI, ou classificar como renda extra).
6. Ignorar linhas de "Pagamento de fatura recebido / efetuado" em faturas de cartão para não criar receitas falsas, a menos que o usuário peça explicitamente.
7. Quando uma compra em fatura vier como parcela em andamento (ex: "MAGALU 03/10" de R$ 120,00), use entryKind: "installment", installmentNumber: 3, installmentsCount: 10, amount: 120.00, valueBasis: "installment_amount", generateRemainingInstallments: true (ou false se o usuário pedir apenas a parcela deste mês).
8. Quando o usuário informar uma compra parcelada nova (ex: "Geladeira de R$ 4800 em 8x" ou "R$ 3000 com R$ 600 de entrada e 6x"), use entryKind: "installment", installmentNumber: 1, installmentsCount: N, valueBasis: "total" (se informou o total) ou "installment_amount" (se informou o valor da parcela), hasDownPayment: true/false e downPayment: valor. Se hasDownPayment for false, downPayment DEVE ser 0.
9. Para gastos fixos contínuos mensais sem data final (ex: "Internet R$ 120 todo mês fixa"), use entryKind: "indefinite".
10. Para ganhos de negócios/aulas/Uber/vendas novos (quando não for lançamento dentro de tanque/lote aberto), use entryKind: "extra_income", type: "income", extraType: "class" | "sale" | "uber" | "commission". Para receitas normais na tabela do mês, use entryKind: "single", type: "income".
11. Se o usuário estiver pedindo alterações sobre o RASCUNHO ATUAL, retorne mode: "replace" com a lista completa atualizada. Se estiver enviando um novo print/PDF para somar ao rascunho existente, retorne mode: "append" apenas com os novos itens. Se não houver itens a alterar (apenas pergunta consultiva), retorne mode: "keep" e items: [].
12. Se o usuário especificar explicitamente o mês/data de vencimento da fatura (ex: "essa fatura vence em 15/12/2026" ou "joga tudo pro vencimento de dezembro"), preencha dueDate com essa data e respectExplicitDueDate: true.

RESPONDA EXCLUSIVAMENTE COM UM OBJETO JSON VÁLIDO NESTE FORMATO EXATO (sem blocos markdown ao redor se possível):
{
  "reply": "Sua resposta conversacional amigável e clara para o casal",
  "mode": "replace",
  "items": [
    {
      "draftId": "d-1",
      "entryKind": "single",
      "type": "expense",
      "title": "Nome do Estabelecimento ou Conta",
      "amount": 100.50,
      "valueBasis": "total",
      "purchaseDate": "${selectedMonth}-10",
      "dueDate": "${selectedMonth}-15",
      "respectExplicitDueDate": false,
      "paymentMethod": "Cartão de Crédito",
      "cardId": "${cards[0]?.id || ''}",
      "category": "mercado",
      "owner": "joint",
      "paidBy": "partner1",
      "status": "pending",
      "alreadyFundedInCdi": false,
      "installmentNumber": 1,
      "installmentsCount": 1,
      "hasDownPayment": false,
      "downPayment": 0,
      "downPaymentMethod": "PIX",
      "generateRemainingInstallments": true,
      "extraType": "class",
      "studentOrClient": "",
      "selected": true
    }
  ]
}`;
}

export function extractJsonFromAiResponse(rawText = '') {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    throw new Error('Resposta vazia da IA.');
  }

  try {
    return JSON.parse(trimmed);
  } catch (_) {
    // Tenta extrair de bloco ```json ... ``` ou primeiro { ... }
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    // Se a IA respondeu apenas em texto conversacional sem JSON, preserva a resposta amigável
    if (trimmed.length >= 4 && !trimmed.startsWith('<')) {
      return { reply: trimmed, mode: 'keep', items: [] };
    }
    throw new Error('Não foi possível interpretar o formato retornado pela IA.');
  }
}

function sanitizeIsoDate(dateStr, fallbackYm = '2026-11') {
  const s = String(dateStr || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const br = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return `${fallbackYm}-10`;
}

export function normalizeAiDraftItems(rawItems = [], state = {}) {
  if (!Array.isArray(rawItems)) return [];

  const selectedMonth = state?.selectedMonth || '2026-11';
  const cards = state?.cards || [];
  const expenseCategories = getCategories(state);
  const existingTransactions = state?.transactions || [];

  const normalized = rawItems
    .map((raw, idx) => {
      if (!raw || typeof raw !== 'object') return null;
      const rawAmount = Math.abs(Number(raw.amount) || 0);
      if (rawAmount <= 0) return null;

      const title = String(raw.title || `Item #${idx + 1}`).trim();
      if (isInvoicePaymentLine(title) && raw.ignoreBillPayment !== false && raw.type === 'income') {
        return null;
      }

      const entryKind = [
        'single',
        'installment',
        'indefinite',
        'extra_income',
        'tank_log',
        'close_tank',
        'pay_tx',
        'edit_tx',
        'delete_tx',
        'goal_deposit',
        'cdi_reserve'
      ].includes(raw.entryKind)
        ? raw.entryKind
        : Number(raw.installmentsCount) > 1
        ? 'installment'
        : 'single';

      const memoryMatch =
        entryKind === 'single' || entryKind === 'installment' || entryKind === 'indefinite'
          ? applyMemoryRuleIfMatch(title, state?.couple?.aiMemoryRules)
          : null;

      const type =
        entryKind === 'extra_income' ||
        (entryKind === 'tank_log' && raw.logKind !== 'expense') ||
        raw.type === 'income'
          ? 'income'
          : 'expense';

      // Resolução de Meio de Pagamento e Cartão
      const matchedCard =
        type === 'expense'
          ? resolveCardFromHint(
              raw.cardId || raw.cardName || raw.paymentMethod || memoryMatch?.cardId,
              cards
            )
          : null;

      let paymentMethod =
        raw.paymentMethod ||
        memoryMatch?.paymentMethod ||
        (matchedCard ? 'Cartão de Crédito' : 'PIX');
      if (type === 'income') {
        paymentMethod = raw.paymentMethod && raw.paymentMethod !== 'Cartão de Crédito' ? raw.paymentMethod : 'PIX';
      } else if (matchedCard && (!raw.paymentMethod || raw.paymentMethod.toLowerCase().includes('cart'))) {
        paymentMethod = 'Cartão de Crédito';
      } else if (paymentMethod === 'Cartão de Crédito' && !matchedCard && cards[0]) {
        paymentMethod = 'Cartão de Crédito';
      } else if (paymentMethod === 'Cartão de Crédito' && cards.length === 0) {
        paymentMethod = 'PIX';
      }

      const activeCard =
        type === 'expense' && paymentMethod === 'Cartão de Crédito'
          ? matchedCard || cards[0] || null
          : null;

      const purchaseDate = sanitizeIsoDate(
        raw.purchaseDate || raw.dueDate,
        selectedMonth
      );

      let dueDate = sanitizeIsoDate(raw.dueDate || purchaseDate, selectedMonth);
      if (activeCard && !raw.respectExplicitDueDate) {
        dueDate = computeCardInvoiceDueDate(purchaseDate, activeCard).dueDate;
      }

      // Resolução de Categoria válida (prioriza memória aprendida do casal quando não veio explícita)
      const validPool = type === 'income' ? INCOME_CATEGORIES : expenseCategories;
      let category = raw.category || memoryMatch?.category;
      if (!validPool.some((c) => c.id === category)) {
        const smart = suggestCategorySmart(title, existingTransactions, type);
        category = validPool.some((c) => c.id === smart.category)
          ? smart.category
          : validPool[0]?.id || (type === 'income' ? 'extra' : 'outros');
      }

      const owner = ['joint', 'partner1', 'partner2'].includes(raw.owner || memoryMatch?.owner)
        ? raw.owner || memoryMatch?.owner
        : type === 'income'
        ? 'partner1'
        : 'joint';

      const paidBy = ['partner1', 'partner2'].includes(raw.paidBy)
        ? raw.paidBy
        : activeCard
        ? activeCard.owner === 'partner2'
          ? 'partner2'
          : 'partner1'
        : owner === 'partner2'
        ? 'partner2'
        : 'partner1';

      const status =
        raw.status === 'paid' || raw.status === 'received'
          ? 'paid'
          : raw.status === 'pending'
          ? 'pending'
          : type === 'income'
          ? 'paid'
          : 'pending';

      // Regra de Ouro #1: Proibição de Entrada Órfã & Integridade de Parcelas
      const installmentsCount =
        entryKind === 'installment'
          ? Math.max(2, Math.min(48, parseInt(raw.installmentsCount, 10) || 2))
          : 1;
      const installmentNumber =
        entryKind === 'installment'
          ? Math.max(1, Math.min(installmentsCount, parseInt(raw.installmentNumber, 10) || 1))
          : 1;

      const hasDownPayment = Boolean(
        entryKind === 'installment' &&
          installmentNumber === 1 &&
          raw.hasDownPayment &&
          Number(raw.downPayment) > 0
      );
      const downPayment = hasDownPayment
        ? Number(Math.max(0, Number(raw.downPayment)).toFixed(2))
        : 0;

      const valueBasis =
        raw.valueBasis === 'installment_amount' || installmentNumber > 1
          ? 'installment_amount'
          : 'total';

      let totalAmount = Number(rawAmount.toFixed(2));
      let monthlyPreview = totalAmount;

      if (entryKind === 'installment') {
        if (valueBasis === 'installment_amount') {
          monthlyPreview = Number(rawAmount.toFixed(2));
          const activeInstallmentsToCreate =
            raw.generateRemainingInstallments === false
              ? 1
              : installmentsCount - installmentNumber + 1;
          totalAmount = Number((monthlyPreview * activeInstallmentsToCreate + downPayment).toFixed(2));
        } else {
          const financed = Math.max(0.01, Number((totalAmount - downPayment).toFixed(2)));
          const sched = generateInstallmentSchedule(financed, installmentsCount, dueDate);
          monthlyPreview = sched[0]?.amount || financed;
        }
      }

      return {
        draftId: raw.draftId || `ai-draft-${Date.now()}-${idx}`,
        entryKind,
        type,
        title,
        amount: Number(rawAmount.toFixed(2)),
        totalAmount,
        monthlyPreview,
        valueBasis,
        purchaseDate,
        dueDate,
        respectExplicitDueDate: Boolean(raw.respectExplicitDueDate),
        paymentMethod,
        cardId: activeCard ? activeCard.id : '',
        category,
        owner,
        paidBy,
        status,
        alreadyFundedInCdi: Boolean(type === 'expense' && activeCard && raw.alreadyFundedInCdi),
        installmentNumber,
        installmentsCount,
        hasDownPayment,
        downPayment,
        downPaymentMethod: raw.downPaymentMethod || 'PIX',
        generateRemainingInstallments:
          entryKind === 'installment' ? raw.generateRemainingInstallments !== false : false,
        extraType: ['class', 'sale', 'uber', 'commission'].includes(raw.extraType)
          ? raw.extraType
          : 'class',
        studentOrClient: String(raw.studentOrClient || '').trim(),
        targetTankId: raw.targetTankId || '',
        logKind: raw.logKind === 'expense' ? 'expense' : 'earning',
        fruitId: raw.fruitId || null,
        qtySold: Number(raw.qtySold) > 0 ? Number(raw.qtySold) : 0,
        unit: raw.unit || '',
        transferMaintToGoal: Boolean(raw.transferMaintToGoal),
        targetTxId: raw.targetTxId || '',
        targetGoalId: raw.targetGoalId || '',
        recordAsTransaction: raw.recordAsTransaction !== false,
        selected: raw.selected !== false
      };
    })
    .filter(Boolean);

  // Verificação anti-duplicidade apenas para lançamentos novos (não para ações em registros existentes)
  const withDupCheck = detectStatementDuplicates(
    normalized.map((item) => ({
      ...item,
      amount: item.entryKind === 'installment' ? item.monthlyPreview : item.amount
    })),
    existingTransactions
  );

  return normalized.map((item, idx) => {
    const isActionKind = [
      'tank_log',
      'close_tank',
      'pay_tx',
      'edit_tx',
      'delete_tx',
      'goal_deposit',
      'cdi_reserve'
    ].includes(item.entryKind);
    return {
      ...item,
      isDuplicate: isActionKind ? false : Boolean(withDupCheck[idx]?.isDuplicate),
      duplicateOfTitle: isActionKind ? '' : withDupCheck[idx]?.duplicateOfTitle || '',
      selected: isActionKind
        ? item.selected
        : withDupCheck[idx]?.isDuplicate
        ? false
        : item.selected
    };
  });
}

export function buildCommitPayloadFromAiDrafts(drafts = [], state = {}) {
  const selected = (drafts || []).filter((d) => d && d.selected !== false);
  const nowIso = new Date().toISOString();
  const baseTs = Date.now();
  const selectedMonth = state?.selectedMonth || '2026-11';
  const cards = state?.cards || [];

  const transactionsToAdd = [];
  const commitmentsToAdd = [];
  const extraIncomesToAdd = [];
  const tankLogsToAdd = [];
  const tanksToClose = [];
  const txIdsToPay = [];
  const txEditsToApply = [];
  const txIdsToDelete = [];
  const txIdsToFundCdi = [];
  const goalDepositsToApply = [];

  selected.forEach((d, idx) => {
    const cardObj = cards.find((c) => c.id === d.cardId) || null;
    const effectiveCardId =
      d.type === 'expense' && d.paymentMethod === 'Cartão de Crédito' ? d.cardId || '' : '';

    // 0A. Lançamento direto dentro de Tanque Uber ou Lote Ceasa aberto
    if (d.entryKind === 'tank_log' && d.targetTankId) {
      tankLogsToAdd.push({
        targetTankId: d.targetTankId,
        logEntry: {
          date: d.purchaseDate || d.dueDate,
          kind: d.logKind === 'expense' ? 'expense' : 'earning',
          fruitId: d.fruitId || null,
          qtySold: Number(d.qtySold) > 0 ? Number(d.qtySold) : 0,
          unit: d.unit || '',
          label: d.title,
          amount: Number(Number(d.amount || 0).toFixed(2)),
          ...(d.logKind === 'expense'
            ? {
                paymentMethod: d.paymentMethod || 'PIX',
                cardId: d.paymentMethod === 'Cartão de Crédito' ? d.cardId || '' : '',
                linkToTransactions: d.linkToTransactions !== false
              }
            : {})
        }
      });
      return;
    }

    // 0A2. Fechar Tanque Uber ou Lote Ceasa aberto (envia p/ Dízimo, Manutenção e Saldo Livre)
    if (d.entryKind === 'close_tank' && d.targetTankId) {
      tanksToClose.push({
        targetTankId: d.targetTankId,
        transferMaintToGoal: Boolean(d.transferMaintToGoal)
      });
      return;
    }

    // 0B. Dar baixa (Pago) em conta pendente existente
    if (d.entryKind === 'pay_tx' && d.targetTxId) {
      txIdsToPay.push({
        txId: d.targetTxId,
        paidDate: d.purchaseDate || d.dueDate || `${selectedMonth}-10`
      });
      return;
    }

    // 0B2. Editar valor/status/título de lançamento existente
    if (d.entryKind === 'edit_tx' && d.targetTxId) {
      txEditsToApply.push({
        txId: d.targetTxId,
        amount: Number(Number(d.amount || 0).toFixed(2)),
        status: d.status
      });
      return;
    }

    // 0B3. Excluir lançamento existente
    if (d.entryKind === 'delete_tx' && d.targetTxId) {
      txIdsToDelete.push({ txId: d.targetTxId });
      return;
    }

    // 0C. Separar compra existente no CDI
    if (d.entryKind === 'cdi_reserve' && d.targetTxId) {
      txIdsToFundCdi.push({ txId: d.targetTxId });
      return;
    }

    // 0D. Aporte em Caixinha / Meta existente
    if (d.entryKind === 'goal_deposit' && d.targetGoalId) {
      goalDepositsToApply.push({
        goalId: d.targetGoalId,
        amount: Number(Number(d.amount || 0).toFixed(2)),
        recordAsTransaction: d.recordAsTransaction !== false,
        paidBy: d.paidBy || 'partner1'
      });
      return;
    }

    // 1. Renda Extra & Negócios
    if (d.entryKind === 'extra_income') {
      extraIncomesToAdd.push({
        id: `ext-ai-${baseTs}-${idx}`,
        title: d.title,
        type: d.extraType || 'class',
        studentOrClient: d.studentOrClient || d.title,
        weekOfMonth: getAutoWeekOfMonth(d.purchaseDate || d.dueDate),
        date: d.purchaseDate || d.dueDate,
        hoursOrQty: 1,
        unitPrice: Number(d.amount),
        amount: Number(d.amount),
        owner: d.owner === 'partner2' ? 'partner2' : 'partner1',
        status: d.status === 'paid' ? 'received' : 'pending',
        applyTitheAndOffering: true,
        notes: 'Lançado via Assistente IA FinanPro!',
        updatedAt: nowIso
      });
      return;
    }

    // 2. Conta Fixa Mensal Contínua (♾️ Sem data final)
    if (d.type === 'expense' && d.entryKind === 'indefinite') {
      const commId = `comm-ai-indef-${baseTs}-${idx}`;
      const dueDay = Number((d.dueDate || '').split('-')[2]) || cardObj?.dueDay || 10;
      const amt = Number(d.amount.toFixed(2));

      commitmentsToAdd.push({
        id: commId,
        title: d.title,
        type: 'recurring',
        isIndefinite: true,
        active: true,
        category: d.category,
        totalAmount: amt,
        monthlyAmount: amt,
        downPayment: 0,
        installmentsCount: 12,
        startDate: d.dueDate,
        endDate: null,
        dueDay,
        owner: d.owner,
        paidBy: d.paidBy,
        paymentMethod: d.paymentMethod,
        cardId: effectiveCardId,
        notes: 'Ativado via Assistente IA FinanPro!',
        updatedAt: nowIso
      });

      transactionsToAdd.push({
        id: `tx-indef-${commId}-${(d.dueDate || selectedMonth).slice(0, 7)}`,
        commitmentId: commId,
        title: d.title,
        type: 'expense',
        category: d.category,
        amount: amt,
        purchaseDate: d.purchaseDate || d.dueDate,
        dueDate: d.dueDate,
        paidDate: d.status === 'paid' ? d.dueDate : '',
        status: d.status,
        owner: d.owner,
        paidBy: d.paidBy,
        paymentMethod: d.paymentMethod,
        cardId: effectiveCardId,
        alreadyFundedInCdi: Boolean(d.alreadyFundedInCdi),
        fundedMonth: d.alreadyFundedInCdi ? (d.purchaseDate || d.dueDate).slice(0, 7) : '',
        isIndefiniteRecurrence: true,
        updatedAt: nowIso
      });
      return;
    }

    // 3. Compra Parcelada (Nova com ou sem entrada, ou parcela em andamento de fatura 03/10)
    if (d.type === 'expense' && d.entryKind === 'installment' && d.installmentsCount > 1) {
      // Se o usuário desmarcou "gerar parcelas futuras" numa fatura em andamento, lança só a parcela avulsa do mês
      if (d.installmentNumber > 1 && !d.generateRemainingInstallments) {
        transactionsToAdd.push({
          id: `tx-ai-${baseTs}-${idx}`,
          title: d.title,
          type: 'expense',
          category: d.category,
          amount: Number(d.monthlyPreview.toFixed(2)),
          purchaseDate: d.purchaseDate || d.dueDate,
          dueDate: d.dueDate,
          paidDate: d.status === 'paid' ? d.dueDate : '',
          status: d.status,
          owner: d.owner,
          paidBy: d.paidBy,
          paymentMethod: d.paymentMethod,
          cardId: effectiveCardId,
          installmentNumber: d.installmentNumber,
          totalInstallments: d.installmentsCount,
          alreadyFundedInCdi: Boolean(d.alreadyFundedInCdi),
          fundedMonth: d.alreadyFundedInCdi ? (d.purchaseDate || d.dueDate).slice(0, 7) : '',
          updatedAt: nowIso
        });
        return;
      }

      const commId = `comm-ai-${baseTs}-${idx}`;
      const effectiveDown = d.hasDownPayment && d.installmentNumber === 1 ? Number(d.downPayment || 0) : 0;
      const commTxs = [];

      if (effectiveDown > 0) {
        const downDate = d.purchaseDate || d.dueDate;
        commTxs.push({
          id: `tx-${commId}-0`,
          commitmentId: commId,
          title: `${d.title} (Entrada)`,
          type: 'expense',
          category: d.category,
          amount: Number(effectiveDown.toFixed(2)),
          purchaseDate: downDate,
          dueDate: downDate,
          paidDate: downDate,
          status: 'paid',
          owner: d.owner,
          paidBy: d.paidBy,
          paymentMethod: d.downPaymentMethod || 'PIX',
          cardId: '', // Entrada à vista não bloqueia limite de cartão
          installmentNumber: 0,
          totalInstallments: d.installmentsCount,
          updatedAt: nowIso
        });
      }

      if (d.installmentNumber > 1) {
        // Parcela em andamento (ex: 03/10 até 10/10)
        const countToCreate = d.installmentsCount - d.installmentNumber + 1;
        for (let offset = 0; offset < countToCreate; offset++) {
          const num = d.installmentNumber + offset;
          const due = addMonthsToDate(d.dueDate, offset);
          const isFirst = offset === 0;
          const st = isFirst ? d.status : 'pending';
          commTxs.push({
            id: `tx-${commId}-${num}`,
            commitmentId: commId,
            title: d.title,
            type: 'expense',
            category: d.category,
            amount: Number(d.monthlyPreview.toFixed(2)),
            purchaseDate: d.purchaseDate || d.dueDate,
            dueDate: due,
            paidDate: st === 'paid' ? due : '',
            status: st,
            owner: d.owner,
            paidBy: d.paidBy,
            paymentMethod: d.paymentMethod,
            cardId: effectiveCardId,
            installmentNumber: num,
            totalInstallments: d.installmentsCount,
            alreadyFundedInCdi: isFirst ? Boolean(d.alreadyFundedInCdi) : false,
            fundedMonth:
              isFirst && d.alreadyFundedInCdi ? (d.purchaseDate || d.dueDate).slice(0, 7) : '',
            updatedAt: nowIso
          });
        }
      } else {
        // Parcelamento novo completo (1/N até N/N) com ajuste matemático exato de centavos (Regra de Ouro #1)
        const financedTotal =
          d.valueBasis === 'installment_amount'
            ? Number((d.amount * d.installmentsCount).toFixed(2))
            : Math.max(0.01, Number((d.amount - effectiveDown).toFixed(2)));

        const schedule = generateInstallmentSchedule(
          financedTotal,
          d.installmentsCount,
          d.dueDate
        );

        schedule.forEach((inst, sIdx) => {
          const st = sIdx === 0 ? d.status : 'pending';
          commTxs.push({
            id: `tx-${commId}-${inst.number}`,
            commitmentId: commId,
            title: d.title,
            type: 'expense',
            category: d.category,
            amount: inst.amount,
            purchaseDate: d.purchaseDate || d.dueDate,
            dueDate: inst.dueDate,
            paidDate: st === 'paid' ? inst.dueDate : '',
            status: st,
            owner: d.owner,
            paidBy: d.paidBy,
            paymentMethod: d.paymentMethod,
            cardId: effectiveCardId,
            installmentNumber: inst.number,
            totalInstallments: d.installmentsCount,
            alreadyFundedInCdi: sIdx === 0 ? Boolean(d.alreadyFundedInCdi) : false,
            fundedMonth:
              sIdx === 0 && d.alreadyFundedInCdi ? (d.purchaseDate || d.dueDate).slice(0, 7) : '',
            updatedAt: nowIso
          });
        });
      }

      const exactTotal = Number(
        commTxs.reduce((acc, t) => acc + Number(t.amount || 0), 0).toFixed(2)
      );
      const regularTxs = commTxs.filter((t) => t.installmentNumber > 0);
      const endDate = regularTxs[regularTxs.length - 1]?.dueDate || d.dueDate;

      commitmentsToAdd.push({
        id: commId,
        title: d.title,
        type: 'installment',
        category: d.category,
        totalAmount: exactTotal,
        downPayment: effectiveDown,
        downPaymentMethod: d.downPaymentMethod || 'PIX',
        installmentsCount: regularTxs.length,
        monthlyAmount: regularTxs[0]?.amount || d.monthlyPreview,
        purchaseDate: d.purchaseDate || d.dueDate,
        startDate: d.dueDate,
        endDate,
        dueDay: Number((d.dueDate || '').split('-')[2]) || cardObj?.dueDay || 15,
        owner: d.owner,
        paidBy: d.paidBy,
        paymentMethod: d.paymentMethod,
        cardId: effectiveCardId,
        active: true,
        notes: 'Lançado via Assistente IA FinanPro!',
        updatedAt: nowIso
      });

      transactionsToAdd.push(...commTxs);
      return;
    }

    // 4. Despesa ou Receita Avulsa (1x)
    transactionsToAdd.push({
      id: `tx-ai-${baseTs}-${idx}`,
      title: d.title,
      type: d.type,
      category: d.category,
      amount: Number(d.amount.toFixed(2)),
      purchaseDate: d.purchaseDate || d.dueDate,
      dueDate: d.dueDate,
      paidDate: d.status === 'paid' ? d.dueDate : '',
      status: d.status,
      owner: d.owner,
      paidBy: d.paidBy,
      paymentMethod: d.paymentMethod,
      cardId: effectiveCardId,
      alreadyFundedInCdi: Boolean(d.alreadyFundedInCdi),
      fundedMonth: d.alreadyFundedInCdi ? (d.purchaseDate || d.dueDate).slice(0, 7) : '',
      updatedAt: nowIso
    });
  });

  return {
    transactionsToAdd,
    commitmentsToAdd,
    extraIncomesToAdd,
    tankLogsToAdd,
    tanksToClose,
    txIdsToPay,
    txEditsToApply,
    txIdsToDelete,
    txIdsToFundCdi,
    goalDepositsToApply,
    learnedMemoryRules: learnMemoryRulesFromDrafts(selected, state)
  };
}

export function runLocalSmartFallback({
  userMessage = '',
  attachments = [],
  currentDrafts = [],
  state = {}
}) {
  const cards = state?.cards || [];
  const couple = state?.couple || {};
  const p1Norm = normalizeTextForMatch(couple.partner1Name || 'wesley');
  const p2Norm = normalizeTextForMatch(couple.partner2Name || 'beatriz');
  const selectedMonth = state?.selectedMonth || '2026-11';
  const categories = getCategories(state);
  const normMsg = normalizeTextForMatch(userMessage);

  // 1. Se anexou arquivo CSV/OFX, extrai localmente na hora!
  const textAttachments = (attachments || []).filter((a) => a.kind === 'text' && a.textContent);
  if (textAttachments.length > 0) {
    const extracted = [];
    textAttachments.forEach((att) => {
      const rows = parseStatementText(att.textContent, att.name, {
        existingTransactions: state?.transactions || []
      });
      rows.forEach((r, idx) => {
        if (r.isBillPayment) return;
        extracted.push({
          draftId: `local-csv-${Date.now()}-${idx}`,
          entryKind: r.installmentInfo ? 'installment' : 'single',
          type: r.type,
          title: r.installmentInfo ? r.installmentInfo.cleanTitle : r.title,
          amount: r.amount,
          valueBasis: r.installmentInfo ? 'installment_amount' : 'total',
          purchaseDate: r.purchaseDate,
          dueDate: r.dueDate,
          paymentMethod: cards[0] ? 'Cartão de Crédito' : 'PIX',
          cardId: cards[0]?.id || '',
          category: r.category,
          owner: 'joint',
          status: 'pending',
          installmentNumber: r.installmentInfo?.installmentNumber || 1,
          installmentsCount: r.installmentInfo?.totalInstallments || 1,
          generateRemainingInstallments: Boolean(r.installmentInfo?.remainingCount > 0),
          selected: r.selected
        });
      });
    });

    const normalized = normalizeAiDraftItems(extracted, state);
    return {
      reply: `Li o arquivo anexado localmente e extraí **${normalized.length} lançamento(s)**! Você pode me pedir ajustes aqui no chat (ex: *"muda tudo pro Nubank"* ou *"marca como pago"*) ou confirmar ao lado.`,
      mode: currentDrafts.length > 0 ? 'append' : 'replace',
      items: normalized,
      usedFallback: true
    };
  }

  // 2. Se enviou imagem ou PDF em modo offline/local, o fluxo automático já processa via OCR/PDF antes de chegar aqui;
  // caso não tenha conseguido extrair valores, orienta de forma amigável sem exigir chave.
  const hasMedia = (attachments || []).some((a) => a.kind === 'image' || a.kind === 'pdf');
  if (hasMedia) {
    return {
      reply:
        'Li o documento anexado, mas não encontrei linhas claras com data e valor. Você pode me dizer o valor e o nome da compra em texto aqui no chat (ex: *"Mercado Atacadão 180,50 no Nubank"*) que eu já monto o rascunho!',
      mode: 'keep',
      items: [],
      usedFallback: true
    };
  }

  // 3. Se já existem rascunhos na tela e o usuário pediu ajustes (pontual por número do item ou em lote)
  if (currentDrafts.length > 0 && normMsg) {
    const removeItemMatch = normMsg.match(/\b(?:remove|apaga|exclui|tira|deleta)\s*(?:o\s*)?(?:item\s*)?#?(\d+)\b/);
    if (removeItemMatch) {
      const idxToRemove = parseInt(removeItemMatch[1], 10) - 1;
      if (idxToRemove >= 0 && idxToRemove < currentDrafts.length) {
        const removed = currentDrafts[idxToRemove];
        const remaining = currentDrafts.filter((_, idx) => idx !== idxToRemove);
        return {
          reply: `Removi o item **#${idxToRemove + 1} (${removed.title})** do rascunho ao lado.`,
          mode: 'replace',
          items: normalizeAiDraftItems(remaining, state),
          usedFallback: true
        };
      }
    }

    const targetItemMatch = normMsg.match(/\bitem\s*#?(\d+)\b/);
    const targetIdx = targetItemMatch ? parseInt(targetItemMatch[1], 10) - 1 : -1;

    const matchedCard = cards.find((c) =>
      normMsg.includes(normalizeTextForMatch(c.name.split(' ')[0]))
    );
    const wantsPix = /\bpix\b/.test(normMsg);
    const wantsPaid = /\b(pago|pagos|quitado|quitados|recebido)\b/.test(normMsg);
    const wantsPending = /\b(pendente|pendentes|a pagar)\b/.test(normMsg);
    const wantsCdi = /\bcdi\b/.test(normMsg);
    const wantsJoint = /\b(conjunto|casal|casa|meio a meio)\b/.test(normMsg);
    const wantsP1 = p1Norm && normMsg.includes(p1Norm);
    const wantsP2 = p2Norm && normMsg.includes(p2Norm);
    const instMatch = normMsg.match(/(\d{1,2})\s*x\b/);
    const matchedCat = categories.find((c) =>
      normMsg.includes(normalizeTextForMatch(c.name.split(' ')[0])) ||
      normMsg.includes(normalizeTextForMatch(c.id))
    );

    const isRefinementCommand =
      matchedCard ||
      wantsPix ||
      wantsPaid ||
      wantsPending ||
      wantsCdi ||
      wantsJoint ||
      wantsP1 ||
      wantsP2 ||
      (instMatch && !/\d+[,\.]\d{2}/.test(normMsg)) ||
      (matchedCat && /\b(categoria|tudo|marca|muda|coloca|item)\b/.test(normMsg));

    if (isRefinementCommand) {
      const updated = currentDrafts.map((d, idx) => {
        if (targetIdx >= 0 && idx !== targetIdx) return d;
        const next = { ...d };
        if (wantsPix) {
          next.paymentMethod = 'PIX';
          next.cardId = '';
        } else if (matchedCard && next.type === 'expense') {
          next.paymentMethod = 'Cartão de Crédito';
          next.cardId = matchedCard.id;
        }
        if (wantsPaid) next.status = 'paid';
        if (wantsPending) next.status = 'pending';
        if (wantsCdi && next.paymentMethod === 'Cartão de Crédito') {
          next.alreadyFundedInCdi = true;
        }
        if (wantsJoint) next.owner = 'joint';
        else if (wantsP1) {
          next.owner = 'partner1';
          next.paidBy = 'partner1';
        } else if (wantsP2) {
          next.owner = 'partner2';
          next.paidBy = 'partner2';
        }
        if (matchedCat && next.type === 'expense') {
          next.category = matchedCat.id;
        }
        if (instMatch) {
          const cnt = Math.min(48, Math.max(2, parseInt(instMatch[1], 10)));
          next.entryKind = 'installment';
          next.installmentsCount = cnt;
          next.installmentNumber = 1;
        }
        return next;
      });

      return {
        reply:
          targetIdx >= 0
            ? `Prontinho! Atualizei apenas o **item #${targetIdx + 1}** no rascunho ao lado.`
            : 'Prontinho! Atualizei os lançamentos do rascunho conforme sua orientação. Confira ao lado se ficou exatamente como vocês querem!',
        mode: 'replace',
        items: normalizeAiDraftItems(updated, state),
        usedFallback: true
      };
    }
  }

  // 3B. Resumo para WhatsApp, Simulação de Antecipação e Perguntas Consultivas
  const snapshot = buildFinancialSnapshotSummary(state);
  const fmtBr = (n) =>
    Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  if (/\b(whatsapp|zap|mandar para|compartilhar.*acerto|resumo.*casal)\b/.test(normMsg)) {
    const waText = buildWhatsappCoupleSummary(state);
    return {
      reply: waText,
      whatsappShareText: waText,
      mode: 'keep',
      items: [],
      usedFallback: true
    };
  }

  if (/\b(antecipar|antecipacao)\b/.test(normMsg)) {
    const commitments = (state?.commitments || []).filter(
      (c) => !c.isIndefinite && c.type === 'installment'
    );
    const matchedComm = commitments.find((c) =>
      normalizeTextForMatch(c.title)
        .split(/\s+/)
        .some((t) => t.length >= 4 && normMsg.includes(t))
    );
    if (matchedComm) {
      const pendingParcels = (state?.transactions || []).filter(
        (t) => t.commitmentId === matchedComm.id && t.status === 'pending' && t.installmentNumber !== 0
      );
      const countMatch = normMsg.match(/(\d+)\s*parcela/);
      const nParc = countMatch
        ? Math.min(pendingParcels.length, Math.max(1, parseInt(countMatch[1], 10)))
        : Math.min(pendingParcels.length, 3);
      const sumSelected = pendingParcels
        .slice(-nParc)
        .reduce((a, t) => a + Number(t.amount || 0), 0);
      return {
        reply: `⚡ **Simulação de Antecipação — ${matchedComm.title}:**\n• Parcelas restantes: **${pendingParcels.length}**\n• Valor somado das últimas **${nParc} parcela(s)**: **${fmtBr(sumSelected)}**\n• Se o banco der ~5% de desconto na antecipação, você economiza cerca de **${fmtBr(sumSelected * 0.05)}** e libera **${fmtBr(Number(matchedComm.monthlyAmount || 0))}/mês** mais cedo!`,
        mode: 'keep',
        items: [],
        usedFallback: true
      };
    }
  }

  const isConsultativeQuestion =
    /\b(saldo livre|quanto.*(sobra|falta|gastar|posso|vem)|qual cartao|melhor cartao|posso comprar|como esta.*mes|resumo do mes|alivio|faturas?|limites?|cartoes|cartao|metas?|caixinhas?|objetivos?|parcelas?|termina|terminam|pendentes?|vencimentos?|como esta.*uber|renda extra)\b/.test(
      normMsg
    ) && !/\b(gastei|comprei|paguei|recebi|vendi|fiz|rodei|guardei|muda|altera|apaga|exclui|fecha)\b/.test(normMsg);

  if (isConsultativeQuestion) {
    const simAmtMatch = userMessage.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:\.\d{1,2})?)/i);
    const simInstMatch = normMsg.match(/(\d{1,2})\s*x\b/);
    if (simAmtMatch && /\b(posso comprar|simular|impacto)\b/.test(normMsg)) {
      let sNum = simAmtMatch[1];
      if (sNum.includes(',') && sNum.includes('.')) sNum = sNum.replace(/\./g, '').replace(',', '.');
      else if (sNum.includes(',')) sNum = sNum.replace(',', '.');
      const simVal = Number(sNum) || 0;
      const parcCount = simInstMatch ? Math.max(1, parseInt(simInstMatch[1], 10)) : 1;
      const monthlyHit = simVal / parcCount;
      const projectedFree = snapshot.freeBalance - monthlyHit;
      return {
        reply: `📊 **Simulação para ${fmtBr(simVal)} em ${parcCount}x (${fmtBr(monthlyHit)}/mês):**\n• Saldo Livre atual do mês: **${fmtBr(snapshot.freeBalance)}**\n• Saldo Livre após a parcela: **${fmtBr(projectedFree)}** ${
          projectedFree >= 0
            ? '✅ Cabe no orçamento deste mês!'
            : '⚠️ Ultrapassa o saldo livre previsto neste mês.'
        }`,
        mode: 'keep',
        items: [],
        usedFallback: true
      };
    }

    if (/\b(qual cartao|melhor cartao)\b/.test(normMsg) && snapshot.cardBestHint) {
      const c = snapshot.cardBestHint;
      return {
        reply: `💳 Hoje o melhor cartão para prazo maior é o **${c.name}** (fecha dia **${c.closingDay}** e vence dia **${c.dueDay}**). Quer lançar alguma compra nele?`,
        mode: 'keep',
        items: [],
        usedFallback: true
      };
    }

    if (/\b(faturas?|limites?|cartao|cartoes)\b/.test(normMsg)) {
      if (snapshot.cardsSummary.length === 0) {
        return {
          reply: '💳 Vocês ainda não têm cartões cadastrados. Cadastre na aba **Cartões & Faturas**!',
          mode: 'keep',
          items: [],
          usedFallback: true
        };
      }
      const lines = snapshot.cardsSummary.map(
        (c) =>
          `• **${c.name}:** Fatura do mês **${fmtBr(c.monthInvoice)}** · Tomado total: ${fmtBr(c.blockedLimit)}${
            c.availableLimit !== null ? ` · Livre: **${fmtBr(c.availableLimit)}**` : ''
          } (fecha ${c.closingDay} / vence ${c.dueDay})`
      );
      return {
        reply: `💳 **Raio-X dos Cartões (${snapshot.selectedMonth}):**\n${lines.join('\n')}${
          snapshot.cardBestHint
            ? `\n\n💡 Melhor cartão hoje para ganhar prazo: **${snapshot.cardBestHint.name}**`
            : ''
        }`,
        mode: 'keep',
        items: [],
        usedFallback: true
      };
    }

    if (/\b(meta|metas|caixinha|caixinhas|objetivo)\b/.test(normMsg)) {
      if (snapshot.goalsList.length === 0) {
        return {
          reply: '🎯 Nenhuma caixinha/meta cadastrada ainda. Você pode criar na aba **Metas & Checklist**!',
          mode: 'keep',
          items: [],
          usedFallback: true
        };
      }
      const lines = snapshot.goalsList.map((g) => {
        const rem = Math.max(0, g.targetAmount - g.currentAmount);
        const pct = g.targetAmount > 0 ? Math.min(100, Math.round((g.currentAmount / g.targetAmount) * 100)) : 0;
        return `• **${g.title}:** ${fmtBr(g.currentAmount)} de ${fmtBr(g.targetAmount)} (**${pct}%**) — faltam **${fmtBr(rem)}**`;
      });
      return {
        reply: `🎯 **Progresso das Caixinhas & Metas:**\n${lines.join('\n')}`,
        mode: 'keep',
        items: [],
        usedFallback: true
      };
    }

    if (/\b(alivio|quando termina|terminam|proximos meses|parcela|parcelas)\b/.test(normMsg)) {
      const lines = snapshot.upcomingRelief.map(
        (m) => `• **${m.label}:** ${fmtBr(m.pendingExpenses)} em contas/parcelas previstas`
      );
      return {
        reply: `📅 **Previsão dos Próximos 3 Meses:**\n${lines.join('\n')}\n\n💡 Compare com as despesas atuais de **${fmtBr(snapshot.totalExpense)}** para acompanhar o alívio gradual!`,
        mode: 'keep',
        items: [],
        usedFallback: true
      };
    }

    if (/\b(pendente|pendentes|vencimento|vencimentos|falta pagar)\b/.test(normMsg)) {
      if (snapshot.pendingBills.length === 0) {
        return {
          reply: `✅ Parabéns! Não há nenhuma conta pendente em **${snapshot.selectedMonth}**.`,
          mode: 'keep',
          items: [],
          usedFallback: true
        };
      }
      const lines = snapshot.pendingBills.slice(0, 8).map(
        (b) => `• **${b.title}** — ${fmtBr(b.amount)} (vence ${b.dueDate.split('-').reverse().join('/')})`
      );
      return {
        reply: `⏳ **Contas Pendentes de ${snapshot.selectedMonth} (${snapshot.pendingBills.length} no total):**\n${lines.join('\n')}\n\nVocê pode dizer *"paguei a [nome da conta]"* para dar baixa direto por aqui!`,
        mode: 'keep',
        items: [],
        usedFallback: true
      };
    }

    if (/\b(uber|renda extra|tanque|lote)\b/.test(normMsg)) {
      const openList = snapshot.openTanksAndBatches.map(
        (t) => `• **${t.title}:** Lucro parcial ${fmtBr(t.lucroLivre)}`
      );
      return {
        reply: `🚗 **Resumo de Renda Extra (${snapshot.selectedMonth}):**\n• Lucro Livre já fechado: **${fmtBr(snapshot.extraReceivedLucro)}**\n• Lucro em apuração: **${fmtBr(snapshot.extraPendingLucro)}**${
          openList.length > 0 ? `\n\n**Em aberto agora:**\n${openList.join('\n')}` : '\n\nNenhum tanque ou lote em aberto no momento.'
        }`,
        mode: 'keep',
        items: [],
        usedFallback: true
      };
    }

    return {
      reply: `📊 **Resumo Real de ${snapshot.selectedMonth}:**\n• Renda Total: **${fmtBr(snapshot.totalIncome)}**\n• Despesas: **${fmtBr(snapshot.totalExpense)}** (Pagas: ${fmtBr(snapshot.paidExpense)} · Falta do mês: **${fmtBr(snapshot.pendingCashNeeded)}**${
        snapshot.pendingFundedInCdi > 0
          ? ` · Já guardado no CDI: **${fmtBr(snapshot.pendingFundedInCdi)}**`
          : ''
      })\n• Saldo Livre Previsto: **${fmtBr(snapshot.freeBalance)}**\n• Contas pendentes: **${snapshot.pendingBills.length}** · Tanques/Lotes abertos: **${snapshot.openTanksAndBatches.length}**`,
      mode: 'keep',
      items: [],
      usedFallback: true
    };
  }

  // 4. Extração local de frase em linguagem natural + Ações integradas (Tanques, Lotes, Quitar, Caixinhas, CDI)
  const amountMatch = userMessage.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:\.\d{1,2})?)/i);

  const today = new Date();
  const todayYm = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const defaultActionDate =
    selectedMonth === todayYm
      ? `${todayYm}-${String(today.getDate()).padStart(2, '0')}`
      : buildSafeDueDate(selectedMonth, 10);

  // 4A. Fechar Tanque Uber ou Lote Ceasa aberto ("fecha o tanque", "fechar lote")
  if (/\b(fecha|fechar|encerrar)\b/.test(normMsg) && /\b(tanque|lote|frutas|uber)\b/.test(normMsg)) {
    const wantsUber = /\b(uber|tanque)\b/.test(normMsg);
    const wantsFruits = /\b(lote|frutas|ceasa)\b/.test(normMsg);
    const targetOpen =
      snapshot.openTanksAndBatches.find((t) =>
        wantsFruits ? t.type === 'fruits' : wantsUber ? t.type === 'uber' : true
      ) || snapshot.openTanksAndBatches[0];

    if (targetOpen) {
      const drafts = normalizeAiDraftItems(
        [
          {
            entryKind: 'close_tank',
            targetTankId: targetOpen.id,
            transferMaintToGoal: /\b(caixinha|manutencao|guardar)\b/.test(normMsg),
            type: 'income',
            title: `Fechar ${targetOpen.title}`,
            amount: Math.max(0.01, targetOpen.lucroLivre || 0.01),
            purchaseDate: defaultActionDate,
            dueDate: defaultActionDate,
            respectExplicitDueDate: true,
            owner: targetOpen.owner || 'partner1',
            status: 'paid'
          }
        ],
        state
      );
      return {
        reply: `Preparei o fechamento de **${targetOpen.title}** (Lucro Livre apurado: **${fmtBr(targetOpen.lucroLivre)}**). Clique em **Confirmar** ao lado para contabilizar Dízimo, Oferta, Manutenção e enviar ao Saldo Livre!`,
        mode: currentDrafts.length > 0 ? 'append' : 'replace',
        items: drafts,
        usedFallback: true
      };
    }
  }

  // 4A2. Excluir lançamento existente do mês ("apaga o iFood duplicado", "exclui mercado")
  const monthAllTxs = (state?.transactions || []).filter(
    (t) => t.dueDate && t.dueDate.startsWith(selectedMonth)
  );
  if (/\b(apaga|apagar|exclui|excluir|remover|deleta)\b/.test(normMsg) && !amountMatch && monthAllTxs.length > 0) {
    const matchedTx = monthAllTxs.find((t) =>
      normalizeTextForMatch(t.title)
        .split(/\s+/)
        .some((tok) => tok.length >= 3 && normMsg.includes(tok))
    );
    if (matchedTx) {
      const drafts = normalizeAiDraftItems(
        [
          {
            entryKind: 'delete_tx',
            targetTxId: matchedTx.id,
            type: matchedTx.type || 'expense',
            title: `Excluir: ${matchedTx.title}`,
            amount: Number(matchedTx.amount || 0),
            purchaseDate: matchedTx.purchaseDate || matchedTx.dueDate,
            dueDate: matchedTx.dueDate,
            respectExplicitDueDate: true,
            status: matchedTx.status || 'pending'
          }
        ],
        state
      );
      return {
        reply: `Encontrei **"${matchedTx.title}"** (${fmtBr(matchedTx.amount)}) para exclusão. Confira ao lado e clique em Confirmar para apagar com segurança!`,
        mode: currentDrafts.length > 0 ? 'append' : 'replace',
        items: drafts,
        usedFallback: true
      };
    }
  }

  // 4A3. Editar valor de conta já lançada no mês ("muda a luz para 195", "altera internet para 130")
  if (/\b(altera|alterar|muda|mudar|corrige|corrigir|atualiza)\b/.test(normMsg) && amountMatch && monthAllTxs.length > 0) {
    let editStr = amountMatch[1];
    if (editStr.includes(',') && editStr.includes('.')) editStr = editStr.replace(/\./g, '').replace(',', '.');
    else if (editStr.includes(',')) editStr = editStr.replace(',', '.');
    const newVal = Number(editStr);
    const matchedTx = monthAllTxs.find((t) =>
      normalizeTextForMatch(t.title)
        .split(/\s+/)
        .some((tok) => tok.length >= 3 && normMsg.includes(tok))
    );
    if (matchedTx && newVal > 0) {
      const drafts = normalizeAiDraftItems(
        [
          {
            entryKind: 'edit_tx',
            targetTxId: matchedTx.id,
            type: matchedTx.type || 'expense',
            title: `Alterar ${matchedTx.title} (de ${fmtBr(matchedTx.amount)})`,
            amount: newVal,
            purchaseDate: matchedTx.purchaseDate || matchedTx.dueDate,
            dueDate: matchedTx.dueDate,
            respectExplicitDueDate: true,
            status: matchedTx.status || 'pending'
          }
        ],
        state
      );
      return {
        reply: `Preparei a alteração de **"${matchedTx.title}"** para **${fmtBr(newVal)}**! Confirme ao lado para atualizar no mês.`,
        mode: currentDrafts.length > 0 ? 'append' : 'replace',
        items: drafts,
        usedFallback: true
      };
    }
  }

  // 4A4. Quitar conta pendente existente ("paguei a internet", "quitei o aluguel")
  if (/\b(paguei|quitei|baixar|marcar como pago)\b/.test(normMsg) && snapshot.pendingBills.length > 0 && !amountMatch) {
    const matchedBills = snapshot.pendingBills.filter((b) => {
      const bNorm = normalizeTextForMatch(b.title);
      const tokens = bNorm.split(/\s+/).filter((t) => t.length >= 3);
      return tokens.some((t) => normMsg.includes(t));
    });
    if (matchedBills.length > 0) {
      const drafts = normalizeAiDraftItems(
        matchedBills.slice(0, 5).map((b) => ({
          entryKind: 'pay_tx',
          targetTxId: b.id,
          type: 'expense',
          title: `Quitar: ${b.title}`,
          amount: b.amount,
          purchaseDate: defaultActionDate,
          dueDate: b.dueDate,
          respectExplicitDueDate: true,
          paymentMethod: b.paymentMethod,
          cardId: b.cardId,
          status: 'paid'
        })),
        state
      );
      return {
        reply: `Encontrei **${drafts.length} conta(s) pendente(s)** para dar baixa como **Pago**! Confira ao lado e clique em Confirmar.`,
        mode: currentDrafts.length > 0 ? 'append' : 'replace',
        items: drafts,
        usedFallback: true
      };
    }
  }

  if (amountMatch) {
    let numStr = amountMatch[1];
    if (numStr.includes(',') && numStr.includes('.')) {
      numStr = numStr.replace(/\./g, '').replace(',', '.');
    } else if (numStr.includes(',')) {
      numStr = numStr.replace(',', '.');
    }
    const val = Number(numStr);
    if (val > 0) {
      // 4B. Aporte em Caixinha / Meta existente ("guardei 300 na caixinha da viagem")
      if (/\b(caixinha|meta|guardei|poupei|aporte)\b/.test(normMsg) && snapshot.goalsList.length > 0) {
        const matchedGoal =
          snapshot.goalsList.find((g) =>
            normalizeTextForMatch(g.title)
              .split(/\s+/)
              .some((t) => t.length >= 4 && normMsg.includes(t))
          ) || snapshot.goalsList[0];

        const drafts = normalizeAiDraftItems(
          [
            {
              entryKind: 'goal_deposit',
              targetGoalId: matchedGoal.id,
              type: 'expense',
              title: `Aporte Caixinha: ${matchedGoal.title}`,
              amount: val,
              purchaseDate: defaultActionDate,
              dueDate: defaultActionDate,
              respectExplicitDueDate: true,
              paymentMethod: 'PIX',
              owner: 'joint',
              status: 'paid',
              recordAsTransaction: true
            }
          ],
          state
        );
        return {
          reply: `Preparei o aporte de **${fmtBr(val)}** para a meta **"${matchedGoal.title}"**! Confira ao lado antes de confirmar.`,
          mode: currentDrafts.length > 0 ? 'append' : 'replace',
          items: drafts,
          usedFallback: true
        };
      }

      // 4C. Lançamento direto em Tanque Uber ou Lote de Frutas aberto
      const openUber = snapshot.openTanksAndBatches.find((t) => t.type === 'uber');
      const openFruits = snapshot.openTanksAndBatches.find((t) => t.type === 'fruits');
      const isUberMention = /\b(uber|99|corrida|corridas|tanque|merenda|lanche|rodei)\b/.test(normMsg);
      const isFruitSaleMention =
        openFruits &&
        (openFruits.fruits || []).some((f) =>
          normMsg.includes(normalizeTextForMatch(f.name).replace(/[^a-z0-9]/g, ''))
        );

      if ((isUberMention && openUber) || isFruitSaleMention) {
        const targetBatch = isFruitSaleMention ? openFruits : openUber;
        const isTankExpense = /\b(merenda|lanche|agua|cafe|lavagem|embalagem|gastei)\b/.test(normMsg);
        const matchedFruit = isFruitSaleMention
          ? openFruits.fruits.find((f) =>
              normMsg.includes(normalizeTextForMatch(f.name).replace(/[^a-z0-9]/g, ''))
            )
          : null;
        const qtyMatch = normMsg.match(/(\d+(?:[.,]\d+)?)\s*(?:kg|quilo|quilos|un|caixa|cx)/i);
        const qtySold = qtyMatch ? Number(qtyMatch[1].replace(',', '.')) : 0;

        const tankMatchedCard = isTankExpense
          ? cards.find((c) => normMsg.includes(normalizeTextForMatch(c.name.split(' ')[0])))
          : null;
        const tankPaymentMethod = tankMatchedCard
          ? 'Cartão de Crédito'
          : /\bdinheiro\b/.test(normMsg)
          ? 'Dinheiro'
          : /\bdebito\b/.test(normMsg)
          ? 'Cartão de Débito'
          : 'PIX';
        const drafts = normalizeAiDraftItems(
          [
            {
              entryKind: 'tank_log',
              targetTankId: targetBatch.id,
              logKind: isTankExpense ? 'expense' : 'earning',
              fruitId: matchedFruit?.id || null,
              qtySold,
              unit: matchedFruit?.unit || '',
              type: isTankExpense ? 'expense' : 'income',
              title: matchedFruit
                ? matchedFruit.name
                : isTankExpense
                ? '🍔 Merenda / Gasto no Tanque'
                : '🚗 Corridas do Dia',
              amount: val,
              purchaseDate: defaultActionDate,
              dueDate: defaultActionDate,
              respectExplicitDueDate: true,
              paymentMethod: tankPaymentMethod,
              cardId: tankMatchedCard?.id || '',
              linkToTransactions: isTankExpense,
              owner: targetBatch.owner || 'partner1',
              status: tankMatchedCard ? 'pending' : 'paid'
            }
          ],
          state
        );
        return {
          reply: `Lancei direto no **${targetBatch.title}** (${
            isTankExpense
              ? `gasto descontado via ${tankMatchedCard ? tankMatchedCard.name : tankPaymentMethod} e vinculado aos Lançamentos`
              : 'ganho somado'
          })! Confirme ao lado para recalcular o Lucro Livre.`,
          mode: currentDrafts.length > 0 ? 'append' : 'replace',
          items: drafts,
          usedFallback: true
        };
      }

      const isIncome = /\b(recebi|recebemos|ganhei|entrada|aula|venda|freela|salario)\b/.test(normMsg);
      const isExtraClass = /\b(aula|aluno|aluna)\b/.test(normMsg);
      const instMatch = normMsg.match(/(\d{1,2})\s*x\b/);
      const count = instMatch ? Math.min(48, Math.max(2, parseInt(instMatch[1], 10))) : 1;
      const matchedCard = cards.find((c) =>
        normMsg.includes(normalizeTextForMatch(c.name.split(' ')[0]))
      );
      const wantsPix = /\bpix\b/.test(normMsg);

      const cleanTitle =
        userMessage
          .replace(amountMatch[0], '')
          .replace(/\b(gastei|gastamos|comprei|compramos|paguei|recebi|no|na|em|de|por|hoje|pix|cartao|\d{1,2}x)\b/gi, ' ')
          .replace(/r\$/gi, ' ')
          .replace(/\s{2,}/g, ' ')
          .trim() || (isIncome ? 'Nova Entrada' : 'Nova Compra');

      const purchaseDate = defaultActionDate;

      const draft = normalizeAiDraftItems(
        [
          {
            entryKind: isExtraClass ? 'extra_income' : count > 1 ? 'installment' : 'single',
            extraType: 'class',
            type: isIncome ? 'income' : 'expense',
            title: cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1),
            amount: val,
            valueBasis: 'total',
            purchaseDate,
            paymentMethod: isIncome || wantsPix ? 'PIX' : matchedCard || cards[0] ? 'Cartão de Crédito' : 'PIX',
            cardId: !isIncome && !wantsPix ? (matchedCard?.id || cards[0]?.id || '') : '',
            owner: p2Norm && normMsg.includes(p2Norm) ? 'partner2' : p1Norm && normMsg.includes(p1Norm) ? 'partner1' : isIncome ? 'partner1' : 'joint',
            status: isIncome ? 'paid' : 'pending',
            installmentsCount: count
          }
        ],
        state
      );

      return {
        reply: `Preparei o rascunho de **${draft[0]?.title}** (${count > 1 ? `${count}x` : 'à vista'}). Você pode continuar falando comigo para ajustar ou clicar em confirmar!`,
        mode: currentDrafts.length > 0 ? 'append' : 'replace',
        items: draft,
        usedFallback: true
      };
    }
  }

  return {
    reply:
      'Olá! Você pode digitar um gasto (ex: *"Mercado Atacadão 280,90 no Nubank em 3x"*), enviar um **PDF/CSV/OFX** ou colar um **print (Ctrl+V)** que eu organizo tudo no rascunho ao lado.',
    mode: 'keep',
    items: [],
    usedFallback: true
  };
}

async function callGeminiMultimodal({
  config,
  systemPrompt,
  chatHistory = [],
  userMessage = '',
  attachments = []
}) {
  const modelsToTry = Array.from(
    new Set([config.model || 'gemini-2.5-flash', 'gemini-2.5-flash', 'gemini-2.0-flash'])
  );

  // Converte histórico recente (últimas 8 mensagens de texto) para contexto leve
  const historyContents = chatHistory
    .slice(-8)
    .filter((m) => m && m.text && !m.isSystemBanner)
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }]
    }));

  const currentParts = [];
  (attachments || []).forEach((att) => {
    if ((att.kind === 'image' || att.kind === 'pdf') && att.base64Data) {
      currentParts.push({
        inlineData: {
          mimeType: att.mimeType,
          data: att.base64Data
        }
      });
    } else if (att.kind === 'text' && att.textContent) {
      currentParts.push({
        text: `Conteúdo do arquivo anexado "${att.name}":\n${att.textContent.slice(0, 60000)}`
      });
    }
  });

  currentParts.push({
    text:
      userMessage.trim() ||
      'Extraia todos os lançamentos financeiros dos anexos enviados e organize-os no rascunho.'
  });

  const geminiPayload = {
    systemInstruction: {
      parts: [{ text: systemPrompt }]
    },
    contents: [...historyContents, { role: 'user', parts: currentParts }],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json'
    }
  };

  if (config.provider === 'custom_proxy' && config.proxyUrl) {
    const resp = await fetch(config.proxyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
      },
      body: JSON.stringify({
        model: modelsToTry[0],
        geminiPayload
      })
    });
    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(`Erro no endpoint proxy (${resp.status}): ${errTxt.slice(0, 180)}`);
    }
    const data = await resp.json();
    const rawJsonText = data?.candidates?.[0]?.content?.parts?.[0]?.text || JSON.stringify(data);
    return extractJsonFromAiResponse(rawJsonText);
  }

  let lastError = null;
  for (const modelName of modelsToTry) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(geminiPayload)
    });

    if (resp.ok) {
      const data = await resp.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return extractJsonFromAiResponse(rawText);
    }

    const errBody = await resp.text();
    lastError = new Error(
      resp.status === 400 || resp.status === 403
        ? 'Chave da API Gemini inválida ou sem permissão. Confira sua API Key do Google AI Studio.'
        : `Erro na API Gemini (${resp.status}): ${errBody.slice(0, 160)}`
    );
    // Só tenta modelo alternativo se for 404 (modelo indisponível na região/conta)
    if (resp.status !== 404) {
      throw lastError;
    }
  }

  throw lastError || new Error('Falha ao consultar o modelo Gemini.');
}

async function callOpenAiMultimodal({
  config,
  systemPrompt,
  chatHistory = [],
  userMessage = '',
  attachments = []
}) {
  const hasPdf = (attachments || []).some((a) => a.kind === 'pdf');
  if (hasPdf) {
    throw new Error(
      'Para leitura direta de arquivos PDF nativos, selecione o provedor Google Gemini (gratuito no Google AI Studio) ou envie print/imagem da página.'
    );
  }

  const messages = [{ role: 'system', content: systemPrompt }];
  chatHistory
    .slice(-8)
    .filter((m) => m && m.text && !m.isSystemBanner)
    .forEach((m) => {
      messages.push({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.text
      });
    });

  const userContent = [];
  (attachments || []).forEach((att) => {
    if (att.kind === 'image' && att.base64Data) {
      userContent.push({
        type: 'image_url',
        image_url: { url: `data:${att.mimeType};base64,${att.base64Data}` }
      });
    } else if (att.kind === 'text' && att.textContent) {
      userContent.push({
        type: 'text',
        text: `Arquivo "${att.name}":\n${att.textContent.slice(0, 50000)}`
      });
    }
  });

  userContent.push({
    type: 'text',
    text:
      userMessage.trim() ||
      'Extraia os lançamentos financeiros dos anexos enviados e retorne o JSON solicitado.'
  });

  messages.push({ role: 'user', content: userContent });

  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model && config.model.startsWith('gpt-') ? config.model : 'gpt-4o-mini',
      temperature: 0.15,
      response_format: { type: 'json_object' },
      messages
    })
  });

  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(`Erro na API OpenAI (${resp.status}): ${errTxt.slice(0, 160)}`);
  }

  const data = await resp.json();
  const rawText = data?.choices?.[0]?.message?.content || '';
  return extractJsonFromAiResponse(rawText);
}

async function callKeylessAutoAi({
  state,
  systemPrompt,
  chatHistory = [],
  currentDrafts = [],
  userMessage = '',
  attachments = []
}) {
  // 1. Extrai texto localmente de PDFs e Prints/Fotos (OCR) sem precisar de chave externa
  const enrichedTextAttachments = [];
  const hasMedia = (attachments || []).some((a) => a.kind === 'pdf' || a.kind === 'image');

  if (hasMedia) {
    try {
      const {
        extractTextFromPdfBase64,
        extractTextFromImageBase64,
        extractTransactionsFromOcrOrPdfText
      } = await import('./localMediaReader');

      let combinedExtractedItems = [];
      for (const att of attachments) {
        let extractedTxt = '';
        if (att.kind === 'pdf' && att.base64Data) {
          extractedTxt = await extractTextFromPdfBase64(att.base64Data);
        } else if (att.kind === 'image' && att.base64Data) {
          extractedTxt = await extractTextFromImageBase64(att.base64Data, att.mimeType);
        }
        if (extractedTxt) {
          enrichedTextAttachments.push({
            ...att,
            kind: 'text',
            textContent: extractedTxt
          });
          const localItems = extractTransactionsFromOcrOrPdfText(extractedTxt, att.name, state);
          if (localItems.length > 0) {
            combinedExtractedItems = combinedExtractedItems.concat(localItems);
          }
        }
      }

      // Se já extraiu lançamentos direto do PDF/OCR e não há instrução complexa adicional, já prepara resposta rápida ou envia texto p/ IA gratuita
      if (combinedExtractedItems.length > 0 && (!userMessage || userMessage.includes('Extrair todas'))) {
        const normalized = normalizeAiDraftItems(combinedExtractedItems, state);
        return {
          reply: `Li o documento localmente e encontrei **${normalized.length} lançamento(s)**! Confira ao lado ou me peça ajustes aqui no chat (ex: *"muda tudo pro Nubank"*).`,
          mode: currentDrafts.length > 0 ? 'append' : 'replace',
          items: normalized,
          usedFallback: false
        };
      }
    } catch (err) {
      console.warn('Aviso na leitura local de mídia:', err);
    }
  }

  // 2. Se houver CSV/OFX, o parser local já extrai com 100% de precisão
  const allTextAttachments = [
    ...(attachments || []).filter((a) => a.kind === 'text' && a.textContent),
    ...enrichedTextAttachments
  ];
  if ((attachments || []).some((a) => a.kind === 'text' && a.textContent)) {
    return runLocalSmartFallback({
      userMessage,
      attachments: allTextAttachments,
      currentDrafts,
      state
    });
  }

  // 3. Tenta IA Web Gratuita Sem Chave (Pollinations OpenAI-compatible) quando online
  const isNavigatorOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  if (isNavigatorOnline && typeof fetch === 'function') {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      const msgs = [{ role: 'system', content: systemPrompt }];
      chatHistory
        .slice(-6)
        .filter((m) => m && m.text)
        .forEach((m) => {
          msgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text });
        });

      const docTextBlock = enrichedTextAttachments
        .map((a) => `Texto extraído de "${a.name}":\n${a.textContent.slice(0, 18000)}`)
        .join('\n\n');

      msgs.push({
        role: 'user',
        content: [docTextBlock, userMessage.trim() || 'Extraia e organize os lançamentos financeiros em JSON.']
          .filter(Boolean)
          .join('\n\n')
      });

      const resp = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: 'openai',
          messages: msgs,
          jsonMode: true
        })
      });
      clearTimeout(timer);

      if (resp.ok) {
        const data = await resp.json();
        const rawText =
          data?.choices?.[0]?.message?.content ||
          (typeof data === 'string' ? data : JSON.stringify(data));
        const parsed = extractJsonFromAiResponse(rawText);
        const mode = ['replace', 'append', 'keep'].includes(parsed?.mode) ? parsed.mode : 'replace';
        const normalizedItems =
          mode === 'keep' ? [] : normalizeAiDraftItems(parsed?.items || [], state);
        if (parsed?.reply || normalizedItems.length > 0) {
          return {
            reply:
              parsed.reply ||
              `Identifiquei ${normalizedItems.length} lançamento(s) e atualizei o rascunho ao lado!`,
            mode,
            items: normalizedItems,
            usedFallback: false
          };
        }
      }
    } catch (_) {
      // Fallback silencioso para o motor local se a rede/endpoint gratuito oscilar
    }
  }

  // 4. Fallback local inteligente (inclui texto extraído de OCR/PDF se houver)
  if (enrichedTextAttachments.length > 0) {
    const { extractTransactionsFromOcrOrPdfText } = await import('./localMediaReader');
    const extracted = enrichedTextAttachments.flatMap((att) =>
      extractTransactionsFromOcrOrPdfText(att.textContent, att.name, state)
    );
    if (extracted.length > 0) {
      const normalized = normalizeAiDraftItems(extracted, state);
      return {
        reply: `Li o documento localmente e extraí **${normalized.length} lançamento(s)**! Você pode ajustar ou confirmar ao lado.`,
        mode: currentDrafts.length > 0 ? 'append' : 'replace',
        items: normalized,
        usedFallback: true
      };
    }
  }

  return runLocalSmartFallback({
    userMessage,
    attachments,
    currentDrafts,
    state
  });
}

export async function sendCopilotTurn({
  state,
  aiConfig,
  chatHistory = [],
  currentDrafts = [],
  userMessage = '',
  attachments = []
}) {
  const cfg = aiConfig || getAiConfig(state);
  const systemPrompt = buildCopilotSystemPrompt(state, currentDrafts);

  // Modo padrão "Automático (Sem Chave)": funciona direto sem exigir API key!
  if (!cfg || !cfg.provider || cfg.provider === 'auto') {
    return callKeylessAutoAi({
      state,
      systemPrompt,
      chatHistory,
      currentDrafts,
      userMessage,
      attachments
    });
  }

  if (!isAiConfigured(cfg)) {
    return callKeylessAutoAi({
      state,
      systemPrompt,
      chatHistory,
      currentDrafts,
      userMessage,
      attachments
    });
  }

  const parsed =
    cfg.provider === 'openai'
      ? await callOpenAiMultimodal({
          config: cfg,
          systemPrompt,
          chatHistory,
          userMessage,
          attachments
        })
      : await callGeminiMultimodal({
          config: cfg,
          systemPrompt,
          chatHistory,
          userMessage,
          attachments
        });

  const mode = ['replace', 'append', 'keep'].includes(parsed?.mode) ? parsed.mode : 'replace';
  const normalizedItems =
    mode === 'keep' ? [] : normalizeAiDraftItems(parsed?.items || [], state);

  return {
    reply:
      parsed?.reply ||
      (normalizedItems.length > 0
        ? `Identifiquei ${normalizedItems.length} lançamento(s) e atualizei o rascunho ao lado!`
        : 'Entendido! Como posso ajudar nos lançamentos?'),
    mode,
    items: normalizedItems,
    usedFallback: false
  };
}
