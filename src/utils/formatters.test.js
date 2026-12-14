import { describe, it, expect } from 'vitest';
import {
  buildSafeDueDate,
  computeCardInvoiceDueDate,
  formatCurrencyInput,
  parseCurrencyInput,
  generateInstallmentSchedule,
  getMonthlyExtraNetSummary,
  getMonthlyCdiReserveSummary,
  computeTankMonthSplit,
  syncMonthIncomeAndTitheTransactions,
  computeAnnualCashFlow,
  simulatePurchaseImpact,
  getNextUberWorkWeek,
  getTankClosedDate
} from './formatters';

describe('formatCurrencyInput & parseCurrencyInput', () => {
  it('parses raw digit typing into decimal numbers without needing comma and formats back', () => {
    expect(parseCurrencyInput('15000')).toBe(150);
    expect(formatCurrencyInput(150)).toBe('150,00');
    expect(parseCurrencyInput('125050')).toBe(1250.5);
    expect(formatCurrencyInput(1250.5)).toBe('1.250,50');
    expect(parseCurrencyInput('000')).toBe('');
  });
});

describe('generateInstallmentSchedule', () => {
  it('adjusts periodic decimal remainder on the last installment so sum equals totalAmount', () => {
    const schedule = generateInstallmentSchedule(100, 3, '2026-11-15');
    expect(schedule).toHaveLength(3);
    expect(schedule.map((s) => s.amount)).toEqual([33.33, 33.33, 33.34]);
    expect(schedule[2].dueDate).toBe('2027-01-15');
  });
});

describe('computeCardInvoiceDueDate', () => {
  it('keeps invoice in same month before closing day and shifts to next month on/after closing day', () => {
    const card = { closingDay: 8, dueDay: 15 };
    const before = computeCardInvoiceDueDate('2026-11-05', card);
    expect(before.isAfterClosing).toBe(false);
    expect(before.dueDate).toBe('2026-11-15');
    expect(before.invoiceYm).toBe('2026-11');

    const after = computeCardInvoiceDueDate('2026-11-12', card);
    expect(after.isAfterClosing).toBe(true);
    expect(after.dueDate).toBe('2026-12-15');
    expect(after.invoiceYm).toBe('2026-12');
    expect(after.purchaseYm).toBe('2026-11');
  });
});

describe('getMonthlyCdiReserveSummary', () => {
  it('deducts CDI reserve in purchase month and covers invoice month without going negative', () => {
    const txs = [
      {
        id: 'tx-card-1',
        type: 'expense',
        title: 'Compra Novembro p/ Fatura Dezembro',
        amount: 500,
        dueDate: '2026-12-15',
        owner: 'joint',
        paymentMethod: 'Cartão de Crédito',
        alreadyFundedInCdi: true,
        fundedMonth: '2026-11'
      }
    ];

    const nov = getMonthlyCdiReserveSummary(txs, '2026-11');
    expect(nov.provisionedForFutureInvoices).toBe(500);
    expect(nov.coveredFromPriorReserve).toBe(0);
    expect(nov.netBudgetDelta).toBe(-500);

    const dec = getMonthlyCdiReserveSummary(txs, '2026-12');
    expect(dec.monthInvoiceFunded).toBe(500);
    expect(dec.coveredFromPriorReserve).toBe(500);
    expect(dec.provisionedForFutureInvoices).toBe(0);
    expect(dec.netBudgetDelta).toBe(500);
  });
});

describe('buildSafeDueDate', () => {
  it('clamps day 31 to 28 in non-leap February and 29 in leap February', () => {
    expect(buildSafeDueDate('2026-02', 31)).toBe('2026-02-28');
    expect(buildSafeDueDate('2024-02', 31)).toBe('2024-02-29');
    expect(buildSafeDueDate('2026-04', 31)).toBe('2026-04-30');
  });
});

describe('getMonthlyExtraNetSummary', () => {
  it('deducts full 2-week fuel cost from monthly total without losing carryover', () => {
    const state = {
      extraIncomes: [
        {
          id: 'e1',
          date: '2026-11-05',
          weekOfMonth: 'Semana 1',
          amount: 150,
          owner: 'partner1',
          status: 'received',
          type: 'class',
          hoursOrQty: 2,
          applyTitheAndOffering: true
        },
        {
          id: 'e2',
          date: '2026-11-12',
          weekOfMonth: 'Semana 2',
          amount: 225,
          owner: 'partner1',
          status: 'received',
          type: 'class',
          hoursOrQty: 3,
          applyTitheAndOffering: true
        }
      ],
      weeklyExtraFuelCosts: {
        '2026-11': {
          'Semana 1': 230
        }
      }
    };

    const summary = getMonthlyExtraNetSummary(state, '2026-11');
    expect(summary.totalGross).toBe(375);
    expect(summary.totalWeeklyFuel).toBe(230);
    expect(summary.totalNet).toBe(145);
    expect(summary.p1TitheableNet).toBe(145);
    expect(summary.byWeek['Semana 1'].fuelCarryOver).toBe(80);
  });

  it('calculates Tithe, Offering, and Maintenance Reserve ALL strictly on Lucro Livre (Gross - Fuel - Street/Merenda)', () => {
    const state = {
      selectedMonth: '2026-12',
      couple: {
        partner1Name: 'Wesley',
        partner2Name: 'Beatriz',
        partner1Income: 0,
        partner2Income: 0,
        titheEnabled: true,
        tithePercent: 10,
        partner1OfferingPercent: 5,
        partner2OfferingPercent: 5,
        donationAmount: 0,
        includeExtraInTithe: true
      },
      extraIncomes: [
        {
          id: 'tank-1',
          type: 'uber',
          appPlatform: 'Uber',
          date: '2026-12-05',
          weekOfMonth: 'Semana 1',
          fuelCost: 150,
          maintenanceReservePct: 10,
          tankLogs: [
            { id: 'l1', date: '2026-12-05', kind: 'expense', label: '🍔 Merenda', amount: 30 },
            { id: 'l2', date: '2026-12-06', kind: 'expense', label: '💧 Água e Lanche', amount: 20 },
            { id: 'l3', date: '2026-12-08', kind: 'earning', label: '💰 Corridas Uber', amount: 500 }
          ],
          owner: 'partner1',
          status: 'received',
          applyTitheAndOffering: true
        }
      ],
      weeklyExtraFuelCosts: {},
      transactions: []
    };

    const summary = getMonthlyExtraNetSummary(state, '2026-12');
    // Recebido = 500 | Abastecimento = 150 | Merendas = 50 -> Lucro Livre = 300!
    expect(summary.uberSummary.gross).toBe(500);
    expect(summary.uberSummary.fuel).toBe(150);
    expect(summary.uberSummary.streetCost).toBe(50);
    expect(summary.uberSummary.lucroLivre).toBe(300);
    expect(summary.totalLucroLivre).toBe(300);

    // Base do Dízimo + Oferta = EXATAMENTE o Lucro Livre (300), não reduzida pela manutenção!
    expect(summary.p1TitheableNet).toBe(300);
    // Reserva de Manutenção (10% sobre o Lucro Livre 300) = 30
    expect(summary.uberSummary.maintenanceReserve).toBe(30);
    // Valor líquido enviado ao orçamento doméstico após reservar 30 da manutenção = 270
    expect(summary.totalNet).toBe(270);

    // Verifica lançamento automático de Dízimo (10% = 30) + Oferta (5% = 15) = 45 sobre R$ 300!
    const txs = syncMonthIncomeAndTitheTransactions(state, '2026-12');
    const p1Diz = txs.find((t) => t.category === 'dizimo' && t.owner === 'partner1');
    expect(p1Diz).toBeDefined();
    expect(p1Diz.amount).toBe(45);
    // Sobra limpa final = 270 - 45 = 225 (300 - 30 Dízimo - 15 Oferta - 30 Manutenção)
  });

  it('splits multi-day tank fuel proportionally across month boundary without losing cents', () => {
    const splitEven = computeTankMonthSplit('2026-12-30', 4, 200);
    expect(splitEven.crossesMonth).toBe(true);
    expect(splitEven.daysInCurrMonth).toBe(2);
    expect(splitEven.daysInNextMonth).toBe(2);
    expect(splitEven.nextYm).toBe('2027-01');
    expect(splitEven.currMonthFuel).toBe(100);
    expect(splitEven.nextMonthFuel).toBe(100);

    const splitOdd = computeTankMonthSplit('2026-12-31', 3, 100);
    expect(splitOdd.crossesMonth).toBe(true);
    expect(splitOdd.daysInCurrMonth).toBe(1);
    expect(splitOdd.daysInNextMonth).toBe(2);
    expect(Number((splitOdd.currMonthFuel + splitOdd.nextMonthFuel).toFixed(2))).toBe(100);
  });

  it('calculates joint Fruit Spread (buy vs sell) and TikTok Commissions with exact 50/50 cent split and Tithe on Spread only', () => {
    const state = {
      selectedMonth: '2026-12',
      couple: {
        partner1Name: 'Wesley',
        partner2Name: 'Beatriz',
        partner1Income: 0,
        partner2Income: 0,
        titheEnabled: true,
        tithePercent: 10,
        partner1OfferingPercent: 5,
        partner2OfferingPercent: 5,
        donationAmount: 0,
        includeExtraInTithe: true
      },
      extraIncomes: [
        // Lote de Frutas do Casal: comprou por R$ 200 + R$ 20 embalagens = R$ 220 custo; vendeu R$ 380,01 -> Spread = R$ 160,01
        {
          id: 'fruit-1',
          type: 'fruits',
          title: '🍓 Morango & Uva',
          date: '2026-12-03',
          weekOfMonth: 'Semana 1',
          purchaseCost: 200,
          fuelCost: 200,
          tankLogs: [
            { id: 'f-exp', date: '2026-12-03', kind: 'expense', label: '🛍️ Embalagens', amount: 20 },
            { id: 'f-s1', date: '2026-12-04', kind: 'earning', label: '🍓 Vendas Quinta', amount: 180.01 },
            { id: 'f-s2', date: '2026-12-05', kind: 'earning', label: '🍓 Vendas Sexta', amount: 200 }
          ],
          owner: 'joint',
          status: 'received',
          applyTitheAndOffering: true
        },
        // Comissão TikTok Shop já sacada (R$ 100,00) do Casal
        {
          id: 'comm-1',
          type: 'commission',
          storePlatform: '🎵 TikTok Shop',
          title: 'Comissão TikTok Shop',
          date: '2026-12-10',
          weekOfMonth: 'Semana 2',
          grossAmount: 100,
          amount: 100,
          owner: 'joint',
          status: 'received',
          applyTitheAndOffering: true
        },
        // Comissão Shopee ainda pendente no app (R$ 80,00) -> não entra no Dízimo antes do saque!
        {
          id: 'comm-2',
          type: 'commission',
          storePlatform: '🧡 Shopee',
          title: 'Comissão Shopee Pendente',
          date: '2026-12-12',
          weekOfMonth: 'Semana 2',
          grossAmount: 80,
          amount: 80,
          owner: 'joint',
          status: 'pending',
          applyTitheAndOffering: true
        }
      ],
      weeklyExtraFuelCosts: {},
      transactions: []
    };

    const summary = getMonthlyExtraNetSummary(state, '2026-12', 'all');
    // Frutas: Vendido 380.01 - Custo 220 = Spread 160.01
    expect(summary.fruitsSummary.totalSales).toBe(380.01);
    expect(summary.fruitsSummary.totalCost).toBe(220);
    expect(summary.fruitsSummary.lucroLivre).toBe(160.01);

    // Comissões: 100 sacado + 80 pendente = 180 total
    expect(summary.commissionsSummary.received).toBe(100);
    expect(summary.commissionsSummary.pending).toBe(80);
    expect(summary.commissionsSummary.lucroLivre).toBe(180);

    // Divisão exata de centavos 50/50 para o Casal (160.01 + 180 = 340.01 -> P1: 170.01, P2: 170.00)
    expect(Number((summary.p1Net + summary.p2Net).toFixed(2))).toBe(340.01);

    // Base dizimável recebida = 160.01 (Spread das frutas) + 100.00 (TikTok sacado) = 260.01 (P1: 130.01, P2: 130.00)
    expect(Number((summary.p1TitheableNet + summary.p2TitheableNet).toFixed(2))).toBe(260.01);

    // Filtro 'joint' retorna apenas os itens conjuntos do Casal
    const jointOnly = getMonthlyExtraNetSummary(state, '2026-12', 'joint');
    expect(jointOnly.totalLucroLivre).toBe(340.01);
  });

  it('tracks multi-fruit Ceasa batch with kg and unit quantities, per-fruit sales, remaining stock, and total spread', () => {
    const state = {
      selectedMonth: '2026-12',
      extraIncomes: [
        {
          id: 'ceasa-1',
          type: 'fruits',
          title: '🛒 Lote Ceasa — 08/12/2026',
          date: '2026-12-08',
          weekOfMonth: 'Semana 2',
          owner: 'joint',
          status: 'received',
          fruitItems: [
            { id: 'fr-morango', name: '🍓 Morango', boughtQty: 2, unit: 'kg', cost: 50, initialSold: 0 },
            { id: 'fr-melancia', name: '🍉 Melancia', boughtQty: 2, unit: 'un', cost: 30, initialSold: 0 },
            { id: 'fr-manga', name: '🥭 Manga', boughtQty: 3, unit: 'un', cost: 15, initialSold: 0 }
          ],
          tankLogs: [
            { id: 's1', date: '2026-12-08', kind: 'earning', fruitId: 'fr-morango', label: '🍓 Morango', qtySold: 0.5, unit: 'kg', amount: 20 },
            { id: 's2', date: '2026-12-09', kind: 'earning', fruitId: 'fr-morango', label: '🍓 Morango', qtySold: 1.5, unit: 'kg', amount: 60 },
            { id: 's3', date: '2026-12-09', kind: 'earning', fruitId: 'fr-melancia', label: '🍉 Melancia', qtySold: 1, unit: 'un', amount: 25 },
            { id: 's4', date: '2026-12-10', kind: 'earning', fruitId: 'fr-manga', label: '🥭 Manga', qtySold: 3, unit: 'un', amount: 30 },
            { id: 'e1', date: '2026-12-08', kind: 'expense', label: '🛍️ Embalagens', amount: 5 }
          ]
        }
      ],
      weeklyExtraFuelCosts: {}
    };

    const summary = getMonthlyExtraNetSummary(state, '2026-12', 'all');
    // Custo frutas = 50 + 30 + 15 = 95 | Embalagens = 5 -> Custo total = 100
    // Vendas = 20 + 60 + 25 + 30 = 135 -> Lucro Livre no Spread = 35
    expect(summary.fruitsSummary.purchaseCost).toBe(95);
    expect(summary.fruitsSummary.extraCost).toBe(5);
    expect(summary.fruitsSummary.totalSales).toBe(135);
    expect(summary.fruitsSummary.lucroLivre).toBe(35);
  });

  it('keeps open (pending) fruit batches and Uber tanks out of Tithe and Saldo Livre until closed', () => {
    const baseCouple = {
      partner1Name: 'Wesley',
      partner2Name: 'Beatriz',
      partner1Income: 0,
      partner2Income: 0,
      titheEnabled: true,
      tithePercent: 10,
      partner1OfferingPercent: 5,
      partner2OfferingPercent: 5,
      donationAmount: 0,
      includeExtraInTithe: true
    };

    const openState = {
      selectedMonth: '2026-12',
      couple: baseCouple,
      extraIncomes: [
        {
          id: 'open-fruit',
          type: 'fruits',
          date: '2026-12-08',
          weekOfMonth: 'Semana 2',
          owner: 'partner1',
          status: 'pending',
          tankClosed: false,
          applyTitheAndOffering: true,
          fruitItems: [{ id: 'f1', name: '🍓 Morango', boughtQty: 2, unit: 'kg', cost: 50, initialSold: 0 }],
          tankLogs: [{ id: 's1', date: '2026-12-09', kind: 'earning', fruitId: 'f1', amount: 150 }]
        }
      ],
      weeklyExtraFuelCosts: {},
      transactions: []
    };

    // Enquanto aberto ('pending'), prévia de lucro livre = 100, mas Saldo Livre recebido = 0 e Dízimo = 0!
    const openSummary = getMonthlyExtraNetSummary(openState, '2026-12');
    expect(openSummary.fruitsSummary.lucroLivre).toBe(100);
    expect(openSummary.totalReceivedNet).toBe(0);
    expect(openSummary.p1TitheableNet).toBe(0);
    expect(syncMonthIncomeAndTitheTransactions(openState, '2026-12')).toHaveLength(0);

    // Ao clicar em "Fechar Lote" (status: 'received', tankClosed: true), envia 100 p/ Saldo Livre e gera Dízimo+Oferta (15)
    const closedState = {
      ...openState,
      extraIncomes: [{ ...openState.extraIncomes[0], status: 'received', tankClosed: true }]
    };
    const closedSummary = getMonthlyExtraNetSummary(closedState, '2026-12');
    expect(closedSummary.totalReceivedNet).toBe(100);
    expect(closedSummary.p1TitheableNet).toBe(100);
    const closedTxs = syncMonthIncomeAndTitheTransactions(closedState, '2026-12');
    expect(closedTxs.find((t) => t.category === 'dizimo')?.amount).toBe(15);
  });

  it('never reduces already-closed batch profit when a new Ceasa fruit batch is opened with initial cost and 0 sales', () => {
    const state = {
      selectedMonth: '2026-12',
      extraIncomes: [
        {
          id: 'uber-1-closed',
          type: 'uber',
          date: '2026-12-02',
          owner: 'partner1',
          grossAmount: 500,
          fuelCost: 150,
          extraStreetCost: 50,
          maintenanceReservePct: 10,
          status: 'received',
          tankClosed: true,
          applyTitheAndOffering: true
        },
        {
          id: 'fruit-2-open',
          type: 'fruits',
          date: '2026-12-05',
          owner: 'partner1',
          purchaseCost: 400,
          initialGrossAmount: 0,
          tankLogs: [],
          status: 'pending',
          tankClosed: false,
          applyTitheAndOffering: true
        }
      ],
      weeklyExtraFuelCosts: {}
    };

    const summary = getMonthlyExtraNetSummary(state, '2026-12');
    expect(summary.p1TitheableNet).toBe(300);
    expect(summary.p1ReceivedNet).toBe(270);
    expect(summary.totalReceivedNet).toBe(270);
  });
});

describe('syncMonthIncomeAndTitheTransactions', () => {
  it('calculates tithe and offering on salary plus net extra income after weekly fuel', () => {
    const state = {
      selectedMonth: '2026-11',
      couple: {
        partner1Name: 'Wesley',
        partner2Name: 'Beatriz',
        partner1Income: 1000,
        partner2Income: 0,
        titheEnabled: true,
        tithePercent: 10,
        partner1OfferingPercent: 5,
        partner2OfferingPercent: 5,
        donationAmount: 0,
        includeExtraInTithe: true
      },
      monthlyIncomes: {},
      extraIncomes: [
        {
          id: 'e1',
          date: '2026-11-05',
          weekOfMonth: 'Semana 1',
          amount: 300,
          owner: 'partner1',
          status: 'received',
          applyTitheAndOffering: true
        }
      ],
      weeklyExtraFuelCosts: {
        '2026-11': { 'Semana 1': 100 }
      },
      transactions: []
    };

    const txs = syncMonthIncomeAndTitheTransactions(state, '2026-11');
    const p1Tithe = txs.find((t) => t.category === 'dizimo' && t.owner === 'partner1');
    // (1000 salary + (300 - 100) net extra) * 15% = 1200 * 0.15 = 180
    expect(p1Tithe).toBeDefined();
    expect(p1Tithe.amount).toBe(180);
  });

  it('removes salary and tithe transactions when incomes are zeroed', () => {
    const state = {
      selectedMonth: '2026-11',
      couple: {
        partner1Name: 'Wesley',
        partner2Name: 'Beatriz',
        partner1Income: 0,
        partner2Income: 0,
        titheEnabled: true,
        tithePercent: 10,
        partner1OfferingPercent: 5,
        partner2OfferingPercent: 5,
        donationAmount: 0,
        includeExtraInTithe: true
      },
      monthlyIncomes: {},
      extraIncomes: [],
      weeklyExtraFuelCosts: {},
      transactions: [
        { id: 'tx-inc-p1-2026-11', type: 'income', category: 'salario', owner: 'partner1', dueDate: '2026-11-05', title: 'Salário Mensal — Wesley', amount: 6500 },
        { id: 'tx-diz-p1-2026-11', type: 'expense', category: 'dizimo', owner: 'partner1', dueDate: '2026-11-06', title: 'Dízimo', amount: 975 }
      ]
    };

    const txs = syncMonthIncomeAndTitheTransactions(state, '2026-11');
    expect(txs).toHaveLength(0);
  });

  it('auto-materializes indefinite recurring expenses (e.g. health plan) in any future month', () => {
    const state = {
      selectedMonth: '2028-05',
      couple: {
        partner1Name: 'Wesley',
        partner2Name: 'Beatriz',
        partner1Income: 0,
        partner2Income: 0,
        titheEnabled: false
      },
      commitments: [
        {
          id: 'comm-health',
          title: 'Plano de Saúde Unimed',
          type: 'recurring',
          isIndefinite: true,
          active: true,
          category: 'saude',
          monthlyAmount: 450,
          totalAmount: 450,
          startDate: '2026-11-10',
          dueDay: 10,
          owner: 'joint',
          paymentMethod: 'PIX'
        }
      ],
      transactions: []
    };

    const txs = syncMonthIncomeAndTitheTransactions(state, '2028-05');
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({
      commitmentId: 'comm-health',
      title: 'Plano de Saúde Unimed',
      amount: 450,
      dueDate: '2028-05-10'
    });
  });

  it('preserves customized indefinite recurring bills and CDI reserve flags when navigating backward to past months, and cleans unedited future auto-items', () => {
    const state = {
      selectedMonth: '2026-12',
      couple: {
        partner1Name: 'Wesley',
        partner2Name: 'Beatriz',
        partner1Income: 5000,
        partner2Income: 3000,
        titheEnabled: true,
        tithePercent: 10,
        partner1OfferingPercent: 5,
        partner2OfferingPercent: 5
      },
      commitments: [
        {
          id: 'comm-health',
          title: 'Plano de Saúde Casal',
          type: 'recurring',
          isIndefinite: true,
          active: true,
          category: 'saude',
          monthlyAmount: 450,
          totalAmount: 450,
          startDate: '2026-11-10',
          dueDay: 10,
          owner: 'joint',
          paymentMethod: 'PIX'
        }
      ],
      transactions: []
    };

    // Materializa Dez/2026 e edita valor + Reserva CDI
    state.transactions = syncMonthIncomeAndTitheTransactions(state, '2026-12').map((t) =>
      t.id === 'tx-indef-comm-health-2026-12'
        ? { ...t, amount: 512.9, alreadyFundedInCdi: true, isCustomEdited: true }
        : t
    );

    // Visita meses futuros de 2027 e depois consulta Nov/2026
    state.transactions = syncMonthIncomeAndTitheTransactions(state, '2027-06');
    state.transactions = syncMonthIncomeAndTitheTransactions(state, '2026-11');

    // Volta para Dez/2026: edição de 512.9 e CDI seguem intactos, e provisões fantasmas de 2027-06 foram limpas
    state.transactions = syncMonthIncomeAndTitheTransactions(state, '2026-12');
    const decHealth = state.transactions.find(
      (t) => t.commitmentId === 'comm-health' && t.dueDate.startsWith('2026-12')
    );
    expect(decHealth?.amount).toBe(512.9);
    expect(decHealth?.alreadyFundedInCdi).toBe(true);
    expect(state.transactions.filter((t) => t.dueDate.startsWith('2027-06'))).toHaveLength(0);

    // E o Gráfico Anual de 2027 projeta a conta fixa contínua nos 12 meses sem precisar materializar
    const cashFlow2027 = computeAnnualCashFlow(state, '2027', 'all');
    expect(cashFlow2027.activeMonthsCount).toBe(12);
    expect(cashFlow2027.values[0].sum).toBeGreaterThanOrEqual(450);
  });
});

describe('simulatePurchaseImpact & reliefMilestones', () => {
  const baseState = {
    selectedMonth: '2026-11',
    ownerFilter: 'all',
    couple: {
      partner1Name: 'Wesley',
      partner2Name: 'Beatriz',
      partner1Income: 6500,
      partner2Income: 5500,
      titheEnabled: false,
      monthlySavingsTarget: 2500
    },
    cards: [
      {
        id: 'card-inter',
        name: 'Inter Platinum',
        owner: 'partner1',
        limit: 5000,
        closingDay: 8,
        dueDay: 15
      }
    ],
    commitments: [
      {
        id: 'comm-fridge',
        title: 'Geladeira',
        type: 'installment',
        totalAmount: 1800,
        monthlyAmount: 600,
        installmentsCount: 3,
        startDate: '2026-10-15',
        endDate: '2026-12-15',
        owner: 'joint',
        active: true
      }
    ],
    transactions: [
      {
        id: 'tx-1',
        commitmentId: 'comm-fridge',
        title: 'Geladeira',
        type: 'expense',
        amount: 600,
        dueDate: '2026-10-15',
        status: 'paid',
        owner: 'joint',
        cardId: 'card-inter',
        installmentNumber: 1,
        totalInstallments: 3
      },
      {
        id: 'tx-2',
        commitmentId: 'comm-fridge',
        title: 'Geladeira',
        type: 'expense',
        amount: 600,
        dueDate: '2026-11-15',
        status: 'pending',
        owner: 'joint',
        cardId: 'card-inter',
        installmentNumber: 2,
        totalInstallments: 3
      },
      {
        id: 'tx-3',
        commitmentId: 'comm-fridge',
        title: 'Geladeira',
        type: 'expense',
        amount: 600,
        dueDate: '2026-12-15',
        status: 'pending',
        owner: 'joint',
        cardId: 'card-inter',
        installmentNumber: 3,
        totalInstallments: 3
      }
    ]
  };

  it('computes projectedFreeBalance and reliefMilestones in computeAnnualCashFlow', () => {
    const flow2026 = computeAnnualCashFlow(baseState, '2026', 'all');
    const dec = flow2026.values.find((v) => v.ym === '2026-12');
    expect(dec.projectedIncome).toBe(12000);
    expect(dec.projectedFreeBalance).toBe(11400);
    expect(flow2026.reliefMilestones).toHaveLength(1);
    expect(flow2026.reliefMilestones[0]).toMatchObject({
      endingYm: '2026-12',
      reliefStartsYm: '2027-01',
      monthlyRelief: 600
    });
  });

  it('guarantees exact cent sum, zeros orphan downPayment when unchecked, and detects card limit overflow', () => {
    const simOrphanCheck = simulatePurchaseImpact(baseState, {
      amount: 1000,
      valueMode: 'total',
      installmentsCount: 3,
      hasDownPayment: false,
      downPayment: 400, // deve ser ignorado (Regra de Ouro #1: Proibição de Entrada Órfã)
      paymentMethod: 'Cartão de Crédito',
      cardId: 'card-inter',
      purchaseDate: '2026-11-05'
    });

    expect(simOrphanCheck.effectiveDownPayment).toBe(0);
    expect(simOrphanCheck.scheduleSum).toBe(1000);
    expect(simOrphanCheck.schedule.map((s) => s.amount)).toEqual([333.33, 333.33, 333.34]);
    expect(simOrphanCheck.verdict).toBe('comfortable');
    // Limite Inter = 5000, já bloqueado = 1200 (tx-2 + tx-3), nova compra = 1000 -> livre 2800
    expect(simOrphanCheck.cardImpact.afterAvailableLimit).toBe(2800);

    // Simular compra que estoura o limite do cartão (disponível atual = 3800)
    const simExceed = simulatePurchaseImpact(baseState, {
      amount: 4500,
      valueMode: 'total',
      installmentsCount: 5,
      hasDownPayment: false,
      paymentMethod: 'Cartão de Crédito',
      cardId: 'card-inter',
      purchaseDate: '2026-11-05'
    });
    expect(simExceed.cardImpact.exceedsLimit).toBe(true);
    expect(simExceed.verdict).toBe('negative');
  });
});

describe('getNextUberWorkWeek & getTankClosedDate', () => {
  it('advances Uber work week after closed tanks even if day <= 14', () => {
    const existingTanks = [
      { id: 'u1', type: 'uber', date: '2026-12-01', weekOfMonth: 'Semana 1', tankClosed: true, status: 'received' },
      { id: 'u2', type: 'uber', date: '2026-12-08', weekOfMonth: 'Semana 2', tankClosed: true, status: 'received' }
    ];

    expect(getNextUberWorkWeek(existingTanks, '2026-12-13')).toBe('Semana 3');
  });

  it('infers closedDate from latest tankLog when explicit closedDate is absent', () => {
    const closedTank = {
      id: 'u2',
      type: 'uber',
      date: '2026-12-08',
      tankClosed: true,
      tankLogs: [
        { id: 'l1', date: '2026-12-08', amount: 150 },
        { id: 'l2', date: '2026-12-10', amount: 200 }
      ]
    };

    expect(getTankClosedDate(closedTank)).toBe('2026-12-10');
    expect(getTankClosedDate({ ...closedTank, closedDate: '2026-12-12' })).toBe('2026-12-12');
    expect(getTankClosedDate({ id: 'u3', type: 'uber', date: '2026-12-13', tankClosed: false })).toBe('');
  });

  it('adds linked Uber expense coverage to receivedNet without inflating titheableNet', () => {
    const state = {
      couple: { partner1Name: 'Wesley', partner2Name: 'Beatriz' },
      extraIncomes: [
        {
          id: 'uber-linked-1',
          type: 'uber',
          date: '2026-12-13',
          weekOfMonth: 'Semana 3',
          owner: 'partner1',
          status: 'received',
          tankClosed: true,
          applyTitheAndOffering: true,
          fuelCost: 200,
          fuelLinkToTransactions: true,
          fuelPaymentMethod: 'Cartão de Crédito',
          fuelCardId: 'card-nubank',
          maintenanceReservePct: 10,
          tankLogs: [
            { id: 'e1', kind: 'earning', date: '2026-12-14', amount: 500 },
            {
              id: 's1',
              kind: 'expense',
              date: '2026-12-14',
              amount: 30,
              linkToTransactions: true,
              paymentMethod: 'PIX'
            },
            {
              id: 's2',
              kind: 'expense',
              date: '2026-12-14',
              amount: 20,
              linkToTransactions: false
            }
          ]
        }
      ]
    };

    const summary = getMonthlyExtraNetSummary(state, '2026-12');
    // Bruto = 500, Combustível = 200, Merendas = 50 -> Lucro Livre = 250; Manut 10% = 25 -> Líquido = 225
    expect(summary.totalReceivedLucroLivre).toBe(250);
    expect(summary.p1TitheableNet).toBe(250);
    // Despesas vinculadas em Lançamentos = 200 (combustível) + 30 (merenda PIX) = 230
    expect(summary.totalLinkedCostCoverage).toBe(230);
    // Saldo Livre recebe 225 + 230 = 455 (que menos os 230 de despesa nos Lançamentos resulta exatamente em 225)
    expect(summary.totalReceivedNet).toBe(455);
  });
});

