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
  syncMonthIncomeAndTitheTransactions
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
});

