import { describe, it, expect } from 'vitest';
import {
  buildCopilotSystemPrompt,
  buildFinancialSnapshotSummary,
  extractJsonFromAiResponse,
  normalizeAiDraftItems,
  buildCommitPayloadFromAiDrafts,
  runLocalSmartFallback,
  getAiConfig,
  isAiConfigured,
  learnMemoryRulesFromDrafts,
  buildProactiveInsights,
  buildWhatsappCoupleSummary
} from './aiCopilotService';
import { extractTransactionsFromOcrOrPdfText } from './localMediaReader';

const mockState = {
  selectedMonth: '2026-11',
  couple: {
    partner1Name: 'Wesley',
    partner2Name: 'Beatriz'
  },
  cards: [
    {
      id: 'card-inter',
      name: 'Inter Platinum (Wesley)',
      owner: 'partner1',
      closingDay: 8,
      dueDay: 15
    },
    {
      id: 'card-nubank',
      name: 'Nubank Chroma (Beatriz)',
      owner: 'partner2',
      closingDay: 15,
      dueDay: 22
    }
  ],
  transactions: [
    {
      id: 'tx-already',
      type: 'expense',
      title: 'Supermercado Atacadão',
      amount: 420.5,
      purchaseDate: '2026-11-04',
      dueDate: '2026-11-22'
    }
  ]
};

describe('aiCopilotService', () => {
  it('builds contextual system prompt with couple names, cards, and staged drafts', () => {
    const prompt = buildCopilotSystemPrompt(mockState, [
      { draftId: 'd-1', title: 'Teste', amount: 50, entryKind: 'single', type: 'expense' }
    ]);
    expect(prompt).toContain('Wesley');
    expect(prompt).toContain('Beatriz');
    expect(prompt).toContain('card-nubank');
    expect(prompt).toContain('"draftId":"d-1"');
  });

  it('extracts JSON reliably even when wrapped in markdown code fences', () => {
    const raw = 'Claro! Aqui está:\n```json\n{"reply":"Pronto!","mode":"replace","items":[]}\n```';
    const parsed = extractJsonFromAiResponse(raw);
    expect(parsed.reply).toBe('Pronto!');
    expect(parsed.mode).toBe('replace');
  });

  it('normalizes AI items, computes real card dueDate, enforces Golden Rule #1 on installments, and flags duplicates', () => {
    const rawAiItems = [
      // 1. Compra no Nubank após fechamento (dia 18 >= fecha 15 -> vence 22/12) parcelada em 3x de dízima (100 / 3) com entrada órfã desmarcada
      {
        title: 'Cafeteira Expresso',
        entryKind: 'installment',
        type: 'expense',
        amount: 100,
        valueBasis: 'total',
        installmentsCount: 3,
        hasDownPayment: false,
        downPayment: 30, // deve ser zerado (Proibição de Entrada Órfã)
        purchaseDate: '2026-11-18',
        cardId: 'Nubank',
        category: 'eletro',
        owner: 'joint'
      },
      // 2. Parcela em andamento extraída de PDF de fatura (03/05 de R$ 150)
      {
        title: 'Pneu Carro',
        entryKind: 'installment',
        type: 'expense',
        amount: 150,
        valueBasis: 'installment_amount',
        installmentNumber: 3,
        installmentsCount: 5,
        generateRemainingInstallments: true,
        purchaseDate: '2026-11-02',
        cardId: 'Inter',
        category: 'transporte'
      },
      // 3. Duplicata já lançada na planilha
      {
        title: 'Supermercado Atacadao',
        entryKind: 'single',
        type: 'expense',
        amount: 420.5,
        purchaseDate: '2026-11-04',
        cardId: 'card-nubank'
      },
      // 4. Renda Extra (Aula Particular)
      {
        title: 'Aula Particular Cálculo',
        entryKind: 'extra_income',
        extraType: 'class',
        type: 'income',
        amount: 270,
        purchaseDate: '2026-11-10',
        owner: 'partner1',
        status: 'paid'
      }
    ];

    const normalized = normalizeAiDraftItems(rawAiItems, mockState);
    expect(normalized).toHaveLength(4);

    // Item 1: Nubank pós-fechamento -> 2026-12-22 e downPayment zerado
    expect(normalized[0].cardId).toBe('card-nubank');
    expect(normalized[0].dueDate).toBe('2026-12-22');
    expect(normalized[0].downPayment).toBe(0);
    expect(normalized[0].selected).toBe(true);

    // Item 3: Duplicata detectada e desmarcada automaticamente
    expect(normalized[2].isDuplicate).toBe(true);
    expect(normalized[2].selected).toBe(false);

    // Gera payload final de commit apenas para os selecionados (Itens 1, 2 e 4)
    const commit = buildCommitPayloadFromAiDrafts(normalized, mockState);
    expect(commit.commitmentsToAdd).toHaveLength(2);
    expect(commit.extraIncomesToAdd).toHaveLength(1);

    // Soma exata de centavos da Cafeteira (33.33 + 33.33 + 33.34 = 100.00)
    const coffeeComm = commit.commitmentsToAdd.find((c) => c.title === 'Cafeteira Expresso');
    const coffeeTxs = commit.transactionsToAdd.filter((t) => t.commitmentId === coffeeComm.id);
    expect(coffeeTxs.map((t) => t.amount)).toEqual([33.33, 33.33, 33.34]);
    expect(coffeeComm.totalAmount).toBe(100);

    // Parcelas restantes do Pneu (3/5, 4/5, 5/5 = 3 parcelas de 150 = 450)
    const tireComm = commit.commitmentsToAdd.find((c) => c.title === 'Pneu Carro');
    const tireTxs = commit.transactionsToAdd.filter((t) => t.commitmentId === tireComm.id);
    expect(tireTxs).toHaveLength(3);
    expect(tireTxs[0].installmentNumber).toBe(3);
    expect(tireTxs[2].installmentNumber).toBe(5);
    expect(tireComm.totalAmount).toBe(450);
  });

  it('supports local conversational fallback and refinement without API key', () => {
    const firstTurn = runLocalSmartFallback({
      userMessage: 'Gastei 180,90 no iFood hoje no Nubank',
      attachments: [],
      currentDrafts: [],
      state: mockState
    });
    expect(firstTurn.items).toHaveLength(1);
    expect(firstTurn.items[0].amount).toBe(180.9);
    expect(firstTurn.items[0].category).toBe('lazer');
    expect(firstTurn.items[0].cardId).toBe('card-nubank');

    // Conversa para refinar o rascunho atual ("muda tudo pro Inter e marca como pago")
    const secondTurn = runLocalSmartFallback({
      userMessage: 'Muda tudo pro Inter e marca como pago',
      attachments: [],
      currentDrafts: firstTurn.items,
      state: mockState
    });
    expect(secondTurn.mode).toBe('replace');
    expect(secondTurn.items[0].cardId).toBe('card-inter');
    expect(secondTurn.items[0].status).toBe('paid');
  });

  it('defaults to keyless auto mode and parses OCR/PDF statement and PIX receipt text locally', () => {
    const defaultCfg = getAiConfig(mockState);
    expect(defaultCfg.provider).toBe('auto');
    expect(isAiConfigured(defaultCfg)).toBe(true);

    const invoiceText = `
      05/12/2026 SUPERMERCADO ATACADAO 245,80
      07/12/2026 MERCADO LIVRE 2/5 89,90
    `;
    const parsedLines = extractTransactionsFromOcrOrPdfText(invoiceText, 'fatura.pdf', mockState);
    expect(parsedLines).toHaveLength(2);
    expect(parsedLines[0].amount).toBe(245.8);
    expect(parsedLines[1].entryKind).toBe('installment');
    expect(parsedLines[1].installmentNumber).toBe(2);
    expect(parsedLines[1].installmentsCount).toBe(5);

    const pixReceiptText = `
      Comprovante de Transferência PIX
      Recebedor: Farmácia São João
      Valor pago: R$ 74,50
      Data: 08/12/2026
    `;
    const parsedPix = extractTransactionsFromOcrOrPdfText(pixReceiptText, 'pix.png', mockState);
    expect(parsedPix).toHaveLength(1);
    expect(parsedPix[0].amount).toBe(74.5);
    expect(parsedPix[0].paymentMethod).toBe('PIX');
    expect(parsedPix[0].status).toBe('paid');
  });

  it('supports open Uber/Ceasa tank logs, bill payoff, goal deposit, consultative queries, and habit memory', () => {
    const richState = {
      ...mockState,
      couple: {
        ...mockState.couple,
        partner1Income: 5000,
        partner2Income: 3000,
        aiMemoryRules: {}
      },
      extraIncomes: [
        {
          id: 'tank-open-1',
          type: 'uber',
          title: 'Tanque 08/12',
          date: '2026-11-08',
          owner: 'partner1',
          fuelCost: 200,
          tankLogs: [],
          tankClosed: false,
          status: 'pending'
        }
      ],
      goals: [
        { id: 'goal-trip', title: 'Viagem de Férias', currentAmount: 1000, targetAmount: 5000 }
      ],
      transactions: [
        ...mockState.transactions,
        {
          id: 'tx-net-pending',
          type: 'expense',
          title: 'Internet Fibra',
          amount: 120,
          dueDate: '2026-11-15',
          status: 'pending',
          paymentMethod: 'PIX'
        }
      ]
    };

    // 1. Pergunta consultiva
    const consult = runLocalSmartFallback({
      userMessage: 'Posso comprar uma TV de R$ 1.200 em 6x?',
      state: richState
    });
    expect(consult.mode).toBe('keep');
    expect(consult.reply).toContain('Simulação');

    // 2. Lançamento direto no Tanque Uber aberto
    const uberTurn = runLocalSmartFallback({
      userMessage: 'Fiz 190 na Uber hoje',
      state: richState
    });
    expect(uberTurn.items).toHaveLength(1);
    expect(uberTurn.items[0].entryKind).toBe('tank_log');
    expect(uberTurn.items[0].targetTankId).toBe('tank-open-1');
    const uberCommit = buildCommitPayloadFromAiDrafts(uberTurn.items, richState);
    expect(uberCommit.tankLogsToAdd).toHaveLength(1);
    expect(uberCommit.tankLogsToAdd[0].logEntry.amount).toBe(190);

    // 3. Dar baixa em conta pendente + Aporte em Caixinha
    const payTurn = runLocalSmartFallback({
      userMessage: 'Paguei a Internet Fibra',
      state: richState
    });
    expect(payTurn.items[0].entryKind).toBe('pay_tx');
    expect(payTurn.items[0].targetTxId).toBe('tx-net-pending');

    const goalTurn = runLocalSmartFallback({
      userMessage: 'Guardei 300 na Caixinha da Viagem',
      state: richState
    });
    expect(goalTurn.items[0].entryKind).toBe('goal_deposit');
    expect(goalTurn.items[0].targetGoalId).toBe('goal-trip');

    // 4. Memória de hábitos do casal aprende e reaplica automaticamente
    const learned = learnMemoryRulesFromDrafts(
      [
        {
          entryKind: 'single',
          title: 'Petshop Amigo',
          category: 'outros',
          owner: 'partner2',
          paymentMethod: 'Cartão de Crédito',
          cardId: 'card-inter',
          selected: true
        }
      ],
      richState
    );
    const stateWithMemory = {
      ...richState,
      couple: { ...richState.couple, aiMemoryRules: learned }
    };
    const nextDraft = normalizeAiDraftItems(
      [{ title: 'Petshop Amigo Filial', amount: 95, type: 'expense' }],
      stateWithMemory
    );
    expect(nextDraft[0].category).toBe('outros');
    expect(nextDraft[0].owner).toBe('partner2');
    expect(nextDraft[0].cardId).toBe('card-inter');
  });

  it('supports proactive insights, WhatsApp summary, closing tanks, editing/deleting transactions, and receipt category split', () => {
    const richState = {
      ...mockState,
      couple: { ...mockState.couple, partner1Income: 5000, partner2Income: 3000 },
      categoryBudgets: { mercado: 500 },
      commitments: [
        {
          id: 'comm-pc',
          title: 'Computador Novo',
          type: 'installment',
          monthlyAmount: 300,
          endDate: '2026-12-15'
        }
      ],
      extraIncomes: [
        {
          id: 'tank-open-2',
          type: 'uber',
          title: 'Tanque 10/12',
          date: '2026-11-10',
          owner: 'partner1',
          fuelCost: 150,
          tankLogs: [{ id: 'l1', date: '2026-11-10', kind: 'earning', amount: 350 }],
          tankClosed: false,
          status: 'pending'
        }
      ],
      transactions: [
        ...mockState.transactions.map((t) => ({ ...t, category: 'mercado' })),
        {
          id: 'tx-pc-4',
          commitmentId: 'comm-pc',
          type: 'expense',
          title: 'Computador Novo',
          amount: 300,
          dueDate: '2026-11-15',
          status: 'pending',
          installmentNumber: 4
        },
        {
          id: 'tx-luz',
          type: 'expense',
          title: 'Conta de Luz',
          amount: 160,
          dueDate: '2026-11-15',
          status: 'pending'
        }
      ]
    };

    // 1. Raio-X proativo: Mercado (420.50 / 500 = 84% >= 80%) + Alívio de Caixa (+300)
    const insights = buildProactiveInsights(richState);
    expect(insights.overBudgetCats.some((c) => c.id === 'mercado' && c.pct >= 80)).toBe(true);
    expect(insights.reliefTotal).toBe(300);

    // 2. Resumo WhatsApp
    const waTurn = runLocalSmartFallback({ userMessage: 'Gera resumo whatsapp do casal', state: richState });
    expect(waTurn.whatsappShareText).toContain('Resumo FinanPro');
    expect(buildWhatsappCoupleSummary(richState)).toContain('Divisão da Casa');

    // 3. Fechar Tanque Uber aberto
    const closeTurn = runLocalSmartFallback({ userMessage: 'Fecha o tanque de Uber', state: richState });
    expect(closeTurn.items[0].entryKind).toBe('close_tank');
    const closeCommit = buildCommitPayloadFromAiDrafts(closeTurn.items, richState);
    expect(closeCommit.tanksToClose).toHaveLength(1);

    // 4. Editar e Excluir lançamento existente
    const editTurn = runLocalSmartFallback({ userMessage: 'Muda a Conta de Luz para 195', state: richState });
    expect(editTurn.items[0].entryKind).toBe('edit_tx');
    expect(editTurn.items[0].amount).toBe(195);

    const delTurn = runLocalSmartFallback({ userMessage: 'Apaga a Conta de Luz', state: richState });
    expect(delTurn.items[0].entryKind).toBe('delete_tx');
    expect(delTurn.items[0].targetTxId).toBe('tx-luz');

    // 5. Split de Cupom Fiscal por Categoria
    const receiptText = `
      CUPOM FISCAL 09/12/2026
      ARROZ TIO JOAO 32,90
      DIPIRONA SODICA 18,50
    `;
    const splitItems = extractTransactionsFromOcrOrPdfText(receiptText, 'cupom.jpg', richState);
    expect(splitItems.length).toBeGreaterThanOrEqual(2);
    expect(new Set(splitItems.map((i) => i.category)).size).toBeGreaterThanOrEqual(2);
  });

  it('handles conversational non-JSON replies, card/goal/relief queries, item removal, and linked Uber expenses', () => {
    const plain = extractJsonFromAiResponse('Seu saldo livre está positivo este mês!');
    expect(plain.mode).toBe('keep');
    expect(plain.reply).toContain('saldo livre');

    const richState = {
      ...mockState,
      goals: [{ id: 'g1', title: 'Viagem', currentAmount: 1000, targetAmount: 2500 }],
      extraIncomes: [
        {
          id: 'tank-1',
          type: 'uber',
          title: 'Tanque Uber — 13/12/2026',
          date: '2026-11-13',
          owner: 'partner1',
          status: 'pending',
          tankClosed: false,
          fuelCost: 200,
          tankLogs: []
        }
      ]
    };

    const cardsAns = runLocalSmartFallback({ userMessage: 'Como estão as faturas dos cartões?', state: richState });
    expect(cardsAns.mode).toBe('keep');
    expect(cardsAns.reply).toContain('Inter Platinum');
    expect(cardsAns.reply).toContain('Nubank Chroma');

    const goalsAns = runLocalSmartFallback({ userMessage: 'Quanto falta para minhas metas?', state: richState });
    expect(goalsAns.reply).toContain('Viagem');
    expect(goalsAns.reply).toContain('40%');

    const reliefAns = runLocalSmartFallback({ userMessage: 'Como vai ser o alívio nos próximos meses?', state: richState });
    expect(reliefAns.reply).toContain('Previsão dos Próximos 3 Meses');

    const uberExpense = runLocalSmartFallback({
      userMessage: 'Gastei 25 de lanche no uber no Nubank',
      state: richState
    });
    expect(uberExpense.items[0].entryKind).toBe('tank_log');
    expect(uberExpense.items[0].logKind).toBe('expense');
    expect(uberExpense.items[0].cardId).toBe('card-nubank');
    const uberCommit = buildCommitPayloadFromAiDrafts(uberExpense.items, richState);
    expect(uberCommit.tankLogsToAdd[0].logEntry.linkToTransactions).toBe(true);
    expect(uberCommit.tankLogsToAdd[0].logEntry.cardId).toBe('card-nubank');

    const draftRemoval = runLocalSmartFallback({
      userMessage: 'Remove o item 1',
      currentDrafts: [
        { draftId: 'd-1', title: 'Item Um', amount: 10, entryKind: 'single', type: 'expense' },
        { draftId: 'd-2', title: 'Item Dois', amount: 20, entryKind: 'single', type: 'expense' }
      ],
      state: richState
    });
    expect(draftRemoval.items).toHaveLength(1);
    expect(draftRemoval.items[0].title).toBe('Item Dois');

    const cdiSnapState = {
      selectedMonth: '2026-12',
      couple: { partner1Name: 'Wesley', partner2Name: 'Beatriz', partner1Income: 4000, partner2Income: 0 },
      transactions: [
        {
          id: 'tx-inv-1',
          type: 'expense',
          title: 'Fatura Cartão',
          amount: 5000,
          dueDate: '2026-12-15',
          status: 'pending',
          owner: 'joint',
          alreadyFundedInCdi: false
        },
        {
          id: 'tx-inv-cdi',
          type: 'expense',
          title: 'Compra já guardada no CDI',
          amount: 1500,
          dueDate: '2026-12-15',
          status: 'pending',
          owner: 'joint',
          alreadyFundedInCdi: true,
          fundedMonth: '2026-11'
        }
      ]
    };
    const snap = buildFinancialSnapshotSummary(cdiSnapState);
    expect(snap.pendingExpense).toBe(6500);
    expect(snap.pendingFundedInCdi).toBe(1500);
    expect(snap.pendingCashNeeded).toBe(5000);
  });
});
