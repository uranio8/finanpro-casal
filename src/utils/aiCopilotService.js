import { INCOME_CATEGORIES } from '../data/initialState';
import {
  buildSafeDueDate,
  computeCardInvoiceDueDate,
  generateInstallmentSchedule,
  addMonthsToDate,
  getAutoWeekOfMonth,
  getCategories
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

export function buildCopilotSystemPrompt(state, currentDrafts = []) {
  const couple = state?.couple || {};
  const p1 = couple.partner1Name || 'Parceiro 1';
  const p2 = couple.partner2Name || 'Parceiro 2';
  const selectedMonth = state?.selectedMonth || '2026-11';
  const todayIso = new Date().toISOString().slice(0, 10);
  const cards = state?.cards || [];
  const expenseCats = getCategories(state);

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

SUA MISSÃO:
1. Extrair despesas, faturas, comprovantes Pix, cupons fiscais, parcelamentos ou receitas de qualquer imagem (print/foto), PDF (fatura/extrato) ou mensagem enviada pelo usuário.
2. Conversar naturalmente com o usuário em Português do Brasil para ajustar o RASCUNHO ATUAL conforme as instruções dele (ex: mudar cartão, dividir ou parcelar uma compra, definir entrada, trocar quem pagou, filtrar itens, marcar como pago ou guardado no CDI, ou classificar como renda extra).
3. Ignorar linhas de "Pagamento de fatura recebido / efetuado" em faturas de cartão para não criar receitas falsas, a menos que o usuário peça explicitamente.
4. Quando uma compra em fatura vier como parcela em andamento (ex: "MAGALU 03/10" de R$ 120,00), use entryKind: "installment", installmentNumber: 3, installmentsCount: 10, amount: 120.00, valueBasis: "installment_amount", generateRemainingInstallments: true (ou false se o usuário pedir apenas a parcela deste mês).
5. Quando o usuário informar uma compra parcelada nova (ex: "Geladeira de R$ 4800 em 8x" ou "R$ 3000 com R$ 600 de entrada e 6x"), use entryKind: "installment", installmentNumber: 1, installmentsCount: N, valueBasis: "total" (se informou o total) ou "installment_amount" (se informou o valor da parcela), hasDownPayment: true/false e downPayment: valor. Se hasDownPayment for false, downPayment DEVE ser 0.
6. Para gastos fixos contínuos mensais sem data final (ex: "Internet R$ 120 todo mês fixa"), use entryKind: "indefinite".
7. Para ganhos de negócios/aulas/Uber/vendas (aba Renda Extra), use entryKind: "extra_income", type: "income", extraType: "class" | "sale" | "uber" | "commission". Para receitas normais na tabela do mês, use entryKind: "single", type: "income".
8. Se o usuário estiver pedindo alterações sobre o RASCUNHO ATUAL, retorne mode: "replace" com a lista completa atualizada. Se estiver enviando um novo print/PDF para somar ao rascunho existente, retorne mode: "append" apenas com os novos itens. Se não houver itens a alterar (apenas pergunta geral), retorne mode: "keep" e items: [].
9. Se o usuário especificar explicitamente o mês/data de vencimento da fatura (ex: "essa fatura vence em 15/12/2026" ou "joga tudo pro vencimento de dezembro"), preencha dueDate com essa data e respectExplicitDueDate: true.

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

      const entryKind = ['single', 'installment', 'indefinite', 'extra_income'].includes(raw.entryKind)
        ? raw.entryKind
        : Number(raw.installmentsCount) > 1
        ? 'installment'
        : 'single';

      const type =
        entryKind === 'extra_income' || raw.type === 'income' ? 'income' : 'expense';

      // Resolução de Meio de Pagamento e Cartão
      const matchedCard =
        type === 'expense'
          ? resolveCardFromHint(raw.cardId || raw.cardName || raw.paymentMethod, cards)
          : null;

      let paymentMethod = raw.paymentMethod || (matchedCard ? 'Cartão de Crédito' : 'PIX');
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

      // Resolução de Categoria válida
      const validPool = type === 'income' ? INCOME_CATEGORIES : expenseCategories;
      let category = raw.category;
      if (!validPool.some((c) => c.id === category)) {
        const smart = suggestCategorySmart(title, existingTransactions, type);
        category = validPool.some((c) => c.id === smart.category)
          ? smart.category
          : validPool[0]?.id || (type === 'income' ? 'extra' : 'outros');
      }

      const owner = ['joint', 'partner1', 'partner2'].includes(raw.owner)
        ? raw.owner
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
        selected: raw.selected !== false
      };
    })
    .filter(Boolean);

  // Verificação anti-duplicidade com os lançamentos já existentes na planilha
  const withDupCheck = detectStatementDuplicates(
    normalized.map((item) => ({
      ...item,
      amount: item.entryKind === 'installment' ? item.monthlyPreview : item.amount
    })),
    existingTransactions
  );

  return normalized.map((item, idx) => ({
    ...item,
    isDuplicate: Boolean(withDupCheck[idx]?.isDuplicate),
    duplicateOfTitle: withDupCheck[idx]?.duplicateOfTitle || '',
    selected: withDupCheck[idx]?.isDuplicate ? false : item.selected
  }));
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

  selected.forEach((d, idx) => {
    const cardObj = cards.find((c) => c.id === d.cardId) || null;
    const effectiveCardId =
      d.type === 'expense' && d.paymentMethod === 'Cartão de Crédito' ? d.cardId || '' : '';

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
    extraIncomesToAdd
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

  // 3. Se já existem rascunhos na tela e o usuário pediu ajustes em lote pelo texto
  if (currentDrafts.length > 0 && normMsg) {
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
      (matchedCat && /\b(categoria|tudo|marca|muda|coloca)\b/.test(normMsg));

    if (isRefinementCommand) {
      const updated = currentDrafts.map((d) => {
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
        reply: 'Prontinho! Atualizei os lançamentos do rascunho conforme sua orientação. Confira ao lado se ficou exatamente como vocês querem!',
        mode: 'replace',
        items: normalizeAiDraftItems(updated, state),
        usedFallback: true
      };
    }
  }

  // 4. Extração local de frase em linguagem natural (ex: "Gastei 180,50 no Atacadão hoje no Nubank em 3x")
  const amountMatch = userMessage.match(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})|\d+(?:\.\d{1,2})?)/i);
  if (amountMatch) {
    let numStr = amountMatch[1];
    if (numStr.includes(',') && numStr.includes('.')) {
      numStr = numStr.replace(/\./g, '').replace(',', '.');
    } else if (numStr.includes(',')) {
      numStr = numStr.replace(',', '.');
    }
    const val = Number(numStr);
    if (val > 0) {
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

      const today = new Date();
      const todayYm = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
      const purchaseDate =
        selectedMonth === todayYm
          ? `${todayYm}-${String(today.getDate()).padStart(2, '0')}`
          : buildSafeDueDate(selectedMonth, 10);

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
