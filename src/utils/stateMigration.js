import { INITIAL_STATE, CATEGORIES } from '../data/initialState';
import { syncMonthIncomeAndTitheTransactions } from './formatters';

export function mapLegacyCardId(cid) {
  if (!cid) return '';
  if (cid === 'card-2') return 'card-inter';
  if (cid === 'card-1' || cid === 'card-3') return 'card-nubank';
  return cid;
}

export function sanitizeAndRepairCommitmentsState(state) {
  if (!state || typeof state !== 'object') return state;
  const commitments = Array.isArray(state.commitments) ? state.commitments : [];
  let transactions = Array.isArray(state.transactions) ? [...state.transactions] : [];
  const deletedIds = { ...(state.deletedIds || {}) };
  const nowIso = new Date().toISOString();
  const nowDate = new Date();
  const realCurrentYm = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
  const activeYm = state.selectedMonth || '2026-11';
  const keepThroughYm = activeYm >= realCurrentYm ? activeYm : realCurrentYm;
  let didRepair = false;

  const repairedCommitments = commitments.map((c) => {
    const linked = transactions
      .filter((t) => t.commitmentId === c.id)
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

    if (linked.length === 0) {
      const safeMonthly = Number(c.monthlyAmount || c.totalAmount || 0);
      return {
        ...c,
        monthlyAmount: safeMonthly
      };
    }

    const downPaymentTx = linked.find((t) => t.installmentNumber === 0) || null;
    const regularTxs = linked.filter((t) => t.installmentNumber !== 0);

    const positiveAmounts = regularTxs
      .map((t) => Number(t.amount || 0))
      .filter((v) => v > 0);

    // O menor valor positivo entre as parcelas regulares é o valor base real da parcela mensal
    const minAmount =
      positiveAmounts.length > 0
        ? Math.min(...positiveAmounts)
        : Number(c.monthlyAmount || c.totalAmount || 0);
    const maxAmount =
      positiveAmounts.length > 0 ? Math.max(...positiveAmounts) : minAmount;

    // Detecta salto exponencial (ex: parcela gerada com a soma total acumulada)
    const hasExponentialGrowth = minAmount > 0 && maxAmount > minAmount * 1.45;
    const isIndefinite = Boolean(c.isIndefinite);
    const targetCount = isIndefinite
      ? 1
      : Math.max(1, parseInt(c.installmentsCount, 10) || regularTxs.length || 1);

    // 1. Deduplicar parcelas regulares por mês (YYYY-MM) para remover duplicatas tx-rec-* / tx-indef-*
    const byMonth = new Map();
    for (const tx of regularTxs) {
      const ym = (tx.dueDate || '').slice(0, 7);
      if (!byMonth.has(ym)) {
        byMonth.set(ym, tx);
      } else {
        const existing = byMonth.get(ym);
        // Prioriza parcela já paga ou parcela original (não gerada por tx-rec / tx-indef)
        const existingIsAuto =
          String(existing.id || '').startsWith('tx-rec-') ||
          String(existing.id || '').startsWith('tx-indef-');
        const currentIsAuto =
          String(tx.id || '').startsWith('tx-rec-') ||
          String(tx.id || '').startsWith('tx-indef-');
        if (
          (tx.status === 'paid' && existing.status !== 'paid') ||
          (!currentIsAuto && existingIsAuto)
        ) {
          byMonth.set(ym, tx);
        }
      }
    }

    let keptRegular = Array.from(byMonth.values()).sort((a, b) =>
      (a.dueDate || '').localeCompare(b.dueDate || '')
    );

    if (isIndefinite) {
      // Para conta fixa contínua (♾️ Fixa Mensal), preserva meses pagos, editados manualmente, com Reserva CDI ou até o mês vigente/ativo
      const baseRefAmt = Number(c.monthlyAmount || minAmount || 0);
      const filteredIndef = keptRegular.filter((t) => {
        const ym = (t.dueDate || '').slice(0, 7);
        const hasCustomAmt =
          baseRefAmt > 0 &&
          !hasExponentialGrowth &&
          Math.abs(Number(t.amount || 0) - baseRefAmt) > 0.009;
        return (
          t.status === 'paid' ||
          Boolean(t.alreadyFundedInCdi) ||
          Boolean(t.isCustomEdited) ||
          hasCustomAmt ||
          ym <= keepThroughYm
        );
      });
      keptRegular =
        filteredIndef.length > 0 ? filteredIndef : keptRegular.slice(0, 1);
    } else if (keptRegular.length > targetCount) {
      // Para compromissos com número definido de parcelas, remove parcelas excedentes geradas além do prazo contratado
      keptRegular = keptRegular.slice(0, targetCount);
    }

    const keptIds = new Set(keptRegular.map((t) => t.id));
    if (downPaymentTx) keptIds.add(downPaymentTx.id);

    linked.forEach((t) => {
      if (!keptIds.has(t.id)) {
        deletedIds[t.id] = nowIso;
        didRepair = true;
      }
    });

    const trueMonthlyAmount = Number(
      (
        hasExponentialGrowth
          ? minAmount
          : Number(c.monthlyAmount) > 0 && Number(c.monthlyAmount) <= minAmount * 1.45
          ? Number(c.monthlyAmount)
          : minAmount
      ).toFixed(2)
    );

    if (
      hasExponentialGrowth ||
      linked.length !== keptIds.size ||
      Number(c.monthlyAmount || 0) !== trueMonthlyAmount
    ) {
      didRepair = true;
    }

    // Filtra e corrige os lançamentos mantidos deste compromisso
    transactions = transactions
      .filter((t) => t.commitmentId !== c.id || keptIds.has(t.id))
      .map((t) => {
        if (t.commitmentId !== c.id || t.installmentNumber === 0) return t;
        const idx = keptRegular.findIndex((r) => r.id === t.id);
        const instNum = idx >= 0 ? idx + 1 : 1;
        const currentAmt = Number(t.amount || 0);
        const needsAmountFix =
          hasExponentialGrowth ||
          currentAmt <= 0 ||
          (trueMonthlyAmount > 0 && currentAmt > trueMonthlyAmount * 1.45);
        const fixedAmt = needsAmountFix ? trueMonthlyAmount : currentAmt;

        if (
          needsAmountFix ||
          t.installmentNumber !== instNum ||
          Boolean(t.isIndefiniteRecurrence) !== isIndefinite
        ) {
          return {
            ...t,
            amount: fixedAmt,
            installmentNumber: instNum,
            totalInstallments: isIndefinite ? undefined : keptRegular.length,
            isIndefiniteRecurrence: isIndefinite,
            updatedAt: nowIso
          };
        }
        return t;
      });

    const updatedLinked = transactions
      .filter((t) => t.commitmentId === c.id)
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

    const recalculatedTotal = isIndefinite
      ? trueMonthlyAmount
      : Number(
          updatedLinked
            .reduce((acc, t) => acc + Number(t.amount || 0), 0)
            .toFixed(2)
        );

    const lastDate = isIndefinite
      ? null
      : updatedLinked.length > 0
      ? updatedLinked[updatedLinked.length - 1].dueDate
      : c.endDate;

    return {
      ...c,
      monthlyAmount: trueMonthlyAmount,
      totalAmount: recalculatedTotal,
      installmentsCount: isIndefinite ? 1 : keptRegular.length,
      endDate: lastDate,
      ...(didRepair ? { updatedAt: nowIso } : {})
    };
  });

  return {
    ...state,
    commitments: repairedCommitments,
    transactions,
    deletedIds
  };
}

export function loadInitialFinanceState(storageKey) {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      const hasOldDemoCards =
        Array.isArray(parsed.cards) &&
        parsed.cards.some((c) => c.id === 'card-1' || c.id === 'card-2');

      const cardsToUse =
        hasOldDemoCards || !Array.isArray(parsed.cards)
          ? INITIAL_STATE.cards
          : parsed.cards;

      const needsVersion130Upgrade = !parsed.version || parsed.version < '1.3.0';

      let migratedTransactions = Array.isArray(parsed.transactions)
        ? parsed.transactions.map((t) => ({
            ...t,
            cardId: mapLegacyCardId(t.cardId)
          }))
        : INITIAL_STATE.transactions;

      let migratedCommitments = Array.isArray(parsed.commitments)
        ? parsed.commitments.map((c) => ({
            ...c,
            cardId: mapLegacyCardId(c.cardId)
          }))
        : INITIAL_STATE.commitments;

      if (needsVersion130Upgrade) {
        const initialCommIds = new Set(INITIAL_STATE.commitments.map((c) => c.id));
        const userCustomCommitments = migratedCommitments.filter((c) => !initialCommIds.has(c.id));
        migratedCommitments = [...INITIAL_STATE.commitments, ...userCustomCommitments];

        const userCustomTransactions = migratedTransactions.filter(
          (t) => !t.commitmentId || !initialCommIds.has(t.commitmentId)
        );
        migratedTransactions = [...INITIAL_STATE.transactions, ...userCustomTransactions];
      }

      let migratedMonthlyIncomes =
        parsed.monthlyIncomes && typeof parsed.monthlyIncomes === 'object'
          ? { ...parsed.monthlyIncomes }
          : { ...INITIAL_STATE.monthlyIncomes };

      const needsVersion140Upgrade = !parsed.version || parsed.version < '1.4.0';
      if (needsVersion140Upgrade) {
        if (
          migratedMonthlyIncomes['2026-11']?.partner1Income === 5900 &&
          migratedMonthlyIncomes['2026-11']?.partner2Income === 700
        ) {
          migratedMonthlyIncomes['2026-11'] = {
            partner1Income: 6500,
            partner2Income: 5500,
            donationAmount: 0
          };
        }
      }

      const baseLoadedState = {
        ...INITIAL_STATE,
        ...parsed,
        version: '2.0.0',
        couple: {
          ...INITIAL_STATE.couple,
          ...(parsed.couple || {}),
          partner2Name:
            parsed.couple?.partner2Name === 'Esposa' || !parsed.couple?.partner2Name
              ? 'Beatriz'
              : parsed.couple.partner2Name
        },
        cards: cardsToUse,
        transactions: migratedTransactions,
        commitments: migratedCommitments,
        monthlyIncomes: migratedMonthlyIncomes,
        monthlySettlements: parsed.monthlySettlements || {},
        categoryBudgets: {
          ...INITIAL_STATE.categoryBudgets,
          ...(parsed.categoryBudgets || {})
        },
        extraIncomes: Array.isArray(parsed.extraIncomes)
          ? parsed.extraIncomes
          : INITIAL_STATE.extraIncomes,
        weeklyExtraFuelCosts: parsed.weeklyExtraFuelCosts || {},
        categories:
          Array.isArray(parsed.categories) && parsed.categories.length > 0
            ? parsed.categories
            : CATEGORIES,
        savedStudents: Array.isArray(parsed.savedStudents) ? parsed.savedStudents : [],
        deletedIds: parsed.deletedIds || {}
      };

      const repairedLoadedState = sanitizeAndRepairCommitmentsState(baseLoadedState);

      return {
        ...repairedLoadedState,
        transactions: syncMonthIncomeAndTitheTransactions(
          repairedLoadedState,
          repairedLoadedState.selectedMonth || '2026-11'
        )
      };
    }
  } catch (e) {
    console.error('Erro ao ler localStorage:', e);
  }
  return {
    ...INITIAL_STATE,
    categories: CATEGORIES,
    savedStudents: [],
    deletedIds: {},
    transactions: syncMonthIncomeAndTitheTransactions(
      INITIAL_STATE,
      INITIAL_STATE.selectedMonth || '2026-11'
    )
  };
}

