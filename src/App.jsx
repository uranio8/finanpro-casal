import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
import { INITIAL_STATE } from './data/initialState';
import {
  formatCurrency,
  getMonthLabel,
  shiftYearMonth,
  addMonthsToDate,
  getEffectiveMonthIncome,
  buildSafeDueDate,
  computeCardInvoiceDueDate,
  computeUberItemBreakdown,
  generateInstallmentSchedule,
  getCategories,
  isAutoSalaryTransaction,
  syncMonthIncomeAndTitheTransactions
} from './utils/formatters';
import {
  loadInitialFinanceState,
  sanitizeAndRepairCommitmentsState
} from './utils/stateMigration';
import {
  loadSnapshots,
  recordSnapshot,
  getSnapshotById,
  deleteSnapshotById
} from './utils/snapshotHistory';
import { useSupabaseCloudSync } from './hooks/useSupabaseCloudSync';
import DashboardView from './components/DashboardView';
import TransactionsView from './components/TransactionsView';
import TransactionModal from './components/TransactionModal';
import MonthIncomeModal from './components/MonthIncomeModal';
import PwaGuideModal from './components/PwaGuideModal';

const CommitmentsView = lazy(() => import('./components/CommitmentsView'));
const ExtraIncomeView = lazy(() => import('./components/ExtraIncomeView'));
const CardsView = lazy(() => import('./components/CardsView'));
const GoalsAndChecklistView = lazy(() => import('./components/GoalsAndChecklistView'));
const CoupleSplitView = lazy(() => import('./components/CoupleSplitView'));
const SettingsView = lazy(() => import('./components/SettingsView'));
const ReportPrintModal = lazy(() => import('./components/ReportPrintModal'));
const GlobalSearchModal = lazy(() => import('./components/GlobalSearchModal'));
const AiAssistantModal = lazy(() => import('./components/AiAssistantModal'));

const STORAGE_KEY = 'finanpro_couple_state_v1';
const LAYOUT_PREF_KEY = 'finanpro_layout_pref_v1';
const APP_DISPLAY_VERSION = '2.1';

export default function App() {
  const [state, setState] = useState(() => loadInitialFinanceState(STORAGE_KEY));
  const [snapshots, setSnapshots] = useState(() => loadSnapshots());

  const [activeRoute, setActiveRoute] = useState('dashboard');
  const [fabOpen, setFabOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [mobileQuickAddOpen, setMobileQuickAddOpen] = useState(false);
  const [layoutPref, setLayoutPref] = useState(() => {
    try {
      return localStorage.getItem(LAYOUT_PREF_KEY) || 'auto';
    } catch {
      return 'auto';
    }
  });
  const [toast, setToast] = useState(null); // { message, undoSnapshotId }
  const toastTimerRef = useRef(null);

  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isMonthIncomeModalOpen, setIsMonthIncomeModalOpen] = useState(false);
  const [globalSearchState, setGlobalSearchState] = useState({ open: false, initialQuery: '' });
  const [isAiAssistantOpen, setIsAiAssistantOpen] = useState(false);

  const [deferredPwaPrompt, setDeferredPwaPrompt] = useState(null);
  const [isPwaGuideModalOpen, setIsPwaGuideModalOpen] = useState(false);

  const pwaEnv = (() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return { isStandalone: false, isIOS: false, isInAppBrowser: false, isMobileDevice: false };
    }
    const ua = navigator.userAgent || '';
    const isIOS =
      /iphone|ipad|ipod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isMobileDevice =
      /android|iphone|ipod|iemobile|opera mini|mobile/i.test(ua) ||
      (isIOS && window.screen && Math.min(window.screen.width, window.screen.height) <= 820);
    const isInAppBrowser = /whatsapp|instagram|fban|fbav|wv/i.test(ua);
    const isStandalone =
      Boolean(window.navigator.standalone) ||
      Boolean(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    return { isStandalone, isIOS, isInAppBrowser, isMobileDevice };
  })();

  const isForcedMobileLayout =
    layoutPref === 'mobile' || (layoutPref === 'auto' && pwaEnv.isMobileDevice);

  const handleSetLayoutPref = (nextPref) => {
    setLayoutPref(nextPref);
    try {
      localStorage.setItem(LAYOUT_PREF_KEY, nextPref);
    } catch {
      // ignore storage quota errors
    }
  };

  const handleForceAppUpdate = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // ignore
    }
    window.location.reload();
  };

  // Global Modal for New or Edited Transaction (Expense or Income)
  const [txModal, setTxModal] = useState({
    open: false,
    type: 'expense',
    editingId: null,
    commitmentId: null
  });
  const [externalCommitmentModal, setExternalCommitmentModal] = useState(false);
  const [quickCatEditor, setQuickCatEditor] = useState(null);
  const activeCategories = getCategories(state);

  const defaultCard = state.cards[0] || { id: 'card-inter', dueDay: 15, owner: 'partner1' };

  const [txForm, setTxForm] = useState({
    title: '',
    type: 'expense',
    category: 'mercado',
    amount: '',
    dueDate: buildSafeDueDate(state.selectedMonth, defaultCard.dueDay || 15),
    status: 'pending',
    owner: 'joint',
    paidBy: defaultCard.owner === 'partner2' ? 'partner2' : 'partner1',
    paymentMethod: 'Cartão de Crédito',
    cardId: defaultCard.id,
    propagateToPendingInstallments: true
  });

  const showToast = useCallback((msg, options = {}) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    const duration = options.undoSnapshotId ? 6500 : 3400;
    setToast({
      message: msg,
      undoSnapshotId: options.undoSnapshotId || null
    });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, duration);
  }, []);

  const createRestorePoint = useCallback((currentState, label) => {
    const snap = recordSnapshot(currentState, label);
    setSnapshots(loadSnapshots());
    return snap;
  }, []);

  const handleRestoreSnapshot = useCallback(
    (snapshotId, skipConfirm = false) => {
      const snap = getSnapshotById(snapshotId);
      if (!snap || !snap.state) {
        showToast('Ponto de restauração não encontrado.');
        return;
      }
      if (
        !skipConfirm &&
        !window.confirm(
          `Deseja restaurar o ponto "${snap.label}"? Os dados voltarão exatamente para como estavam naquele momento.`
        )
      ) {
        return;
      }
      const restored = sanitizeAndRepairCommitmentsState({
        ...INITIAL_STATE,
        ...snap.state
      });
      setState({
        ...restored,
        transactions: syncMonthIncomeAndTitheTransactions(
          restored,
          restored.selectedMonth || '2026-11'
        )
      });
      showToast(`Estado restaurado com sucesso ("${snap.label}")! ↩✨`);
    },
    [showToast]
  );

  const handleDeleteSnapshot = useCallback((snapshotId) => {
    const updated = deleteSnapshotById(snapshotId);
    setSnapshots(updated);
  }, []);

  const handleCreateManualSnapshot = useCallback(() => {
    createRestorePoint(
      state,
      `Ponto manual (${getMonthLabel(state.selectedMonth)})`
    );
    showToast('Ponto de restauração salvo localmente! 🔖');
  }, [state, createRestorePoint, showToast]);

  const {
    supabaseConfig,
    cloudSyncStatus,
    isOnline,
    skipNextAutoPushRef,
    isSupabaseConfigured: cloudConfigured,
    handleSaveSupabaseConfig,
    handlePushToCloud,
    handlePullFromCloud
  } = useSupabaseCloudSync({
    state,
    setState,
    storageKey: STORAGE_KEY,
    isBusyEditing:
      txModal.open || isMonthIncomeModalOpen || globalSearchState.open || isAiAssistantOpen,
    showToast
  });

  // Capture PWA beforeinstallprompt event
  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setDeferredPwaPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPwa = async () => {
    if (deferredPwaPrompt) {
      deferredPwaPrompt.prompt();
      await deferredPwaPrompt.userChoice;
      setDeferredPwaPrompt(null);
      return;
    }
    setIsPwaGuideModalOpen(true);
  };

  // Atalhos Globais de Teclado: Ctrl+K / Cmd+K (Busca Global) e Escape (Fechar modais)
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchState((prev) => ({ open: !prev.open, initialQuery: '' }));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setIsAiAssistantOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (isAiAssistantOpen) {
          setIsAiAssistantOpen(false);
        }
        if (globalSearchState.open) {
          setGlobalSearchState({ open: false, initialQuery: '' });
        }
        if (txModal.open) {
          setTxModal({ open: false, type: 'expense', editingId: null, commitmentId: null });
        }
        if (isMonthIncomeModalOpen) {
          setIsMonthIncomeModalOpen(false);
        }
        if (isReportModalOpen) {
          setIsReportModalOpen(false);
        }
        if (isPwaGuideModalOpen) {
          setIsPwaGuideModalOpen(false);
        }
        if (fabOpen) {
          setFabOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    globalSearchState.open,
    isAiAssistantOpen,
    txModal.open,
    isMonthIncomeModalOpen,
    isReportModalOpen,
    isPwaGuideModalOpen,
    fabOpen
  ]);

  // Navegação de Mês na Sidebar garantindo sincronização de Salários, Primícias e Recorrentes Contínuas sem disparar push desnecessário na nuvem
  const handleNavigateMonth = (delta) => {
    skipNextAutoPushRef.current = true;
    setState((prev) => {
      const nextMonth = shiftYearMonth(prev.selectedMonth, delta);
      const nextState = {
        ...prev,
        selectedMonth: nextMonth
      };
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, nextMonth)
      };
    });
  };

  const handleJumpToSearchResult = (item) => {
    if (!item) return;
    if (item.month && item.month.length === 7 && item.month !== state.selectedMonth) {
      skipNextAutoPushRef.current = true;
      setState((prev) => {
        const nextState = {
          ...prev,
          selectedMonth: item.month
        };
        return {
          ...nextState,
          transactions: syncMonthIncomeAndTitheTransactions(nextState, item.month)
        };
      });
    }
    if (item.route) {
      setActiveRoute(item.route);
    }
  };

  const handleRemoveAiMemoryRule = (keyword) => {
    if (!keyword) return;
    setState((prev) => {
      const nextRules = { ...(prev.couple?.aiMemoryRules || {}) };
      delete nextRules[keyword];
      return {
        ...prev,
        couple: {
          ...prev.couple,
          aiMemoryRules: nextRules,
          updatedAt: new Date().toISOString()
        }
      };
    });
    showToast(`Regra "${keyword}" removida da memória da IA.`);
  };

  const handleOpenNewTransaction = (type = 'expense', preselectedCardId = null) => {
    const chosenCard =
      (preselectedCardId && state.cards.find((c) => c.id === preselectedCardId)) ||
      state.cards[0] ||
      { id: 'card-inter', dueDay: 15, owner: 'partner1' };

    const isExpense = type === 'expense';
    const now = new Date();
    const todayYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const todayStr = `${todayYm}-${String(now.getDate()).padStart(2, '0')}`;
    const defaultPurchaseDate =
      state.selectedMonth === todayYm ? todayStr : `${state.selectedMonth}-05`;
    const cardCalc = computeCardInvoiceDueDate(defaultPurchaseDate, chosenCard);

    setTxForm({
      title: '',
      type,
      category: type === 'income' ? 'extra' : 'mercado',
      amount: '',
      purchaseDate: defaultPurchaseDate,
      dueDate: isExpense ? cardCalc.dueDate : defaultPurchaseDate,
      status: type === 'income' ? 'paid' : 'pending',
      owner: type === 'income' ? 'partner1' : 'joint',
      paidBy: chosenCard.owner === 'partner2' ? 'partner2' : 'partner1',
      paymentMethod: isExpense ? 'Cartão de Crédito' : 'PIX',
      cardId: isExpense ? chosenCard.id : '',
      alreadyFundedInCdi: false,
      fundedMonth: cardCalc.purchaseYm,
      installmentMode: 'single',
      installmentValueMode: 'monthly',
      installmentsCount: 2,
      propagateToPendingInstallments: false
    });
    setTxModal({ open: true, type, editingId: null, commitmentId: null });
    setFabOpen(false);
  };

  const handleOpenEditTransaction = (tx) => {
    if (!tx) return;
    setTxForm({
      title: tx.title || '',
      type: tx.type || 'expense',
      category: tx.category || (tx.type === 'income' ? 'extra' : 'outros'),
      amount: tx.amount ?? '',
      purchaseDate: tx.purchaseDate || tx.dueDate || `${state.selectedMonth}-05`,
      dueDate: tx.dueDate || `${state.selectedMonth}-10`,
      status: tx.status || 'pending',
      owner: tx.owner || 'joint',
      paidBy: tx.paidBy || 'partner1',
      paymentMethod: tx.paymentMethod || (tx.cardId ? 'Cartão de Crédito' : 'PIX'),
      cardId: tx.cardId || state.cards[0]?.id || '',
      alreadyFundedInCdi: Boolean(tx.alreadyFundedInCdi),
      fundedMonth:
        tx.fundedMonth ||
        shiftYearMonth((tx.dueDate || state.selectedMonth).slice(0, 7), -1),
      installmentMode: 'single',
      installmentsCount: 1,
      propagateToPendingInstallments: Boolean(tx.commitmentId)
    });
    setTxModal({
      open: true,
      type: tx.type || 'expense',
      editingId: tx.id,
      commitmentId: tx.commitmentId || null
    });
  };

  const handleSelectCardInTxModal = (newCardId) => {
    const chosen = state.cards.find((c) => c.id === newCardId);
    if (!chosen) {
      setTxForm((prev) => ({ ...prev, cardId: newCardId }));
      return;
    }
    setTxForm((prev) => {
      const pDate = prev.purchaseDate || prev.dueDate || `${state.selectedMonth}-05`;
      const calc = computeCardInvoiceDueDate(pDate, chosen);
      return {
        ...prev,
        cardId: newCardId,
        dueDate: calc.dueDate,
        fundedMonth: prev.alreadyFundedInCdi ? calc.purchaseYm : prev.fundedMonth,
        paidBy: chosen.owner === 'partner2' ? 'partner2' : 'partner1'
      };
    });
  };

  const handleSaveTransaction = (e) => {
    e.preventDefault();
    const amountNum = Number(txForm.amount);
    if (!txForm.title.trim() || amountNum <= 0) return;

    const chosenCard = state.cards.find((c) => c.id === txForm.cardId);
    const effectiveCardId =
      txForm.type === 'expense' && txForm.paymentMethod === 'Cartão de Crédito'
        ? txForm.cardId
        : '';

    if (txModal.editingId) {
      setState((prev) => {
        const nowIso = new Date().toISOString();
        const originalTx = prev.transactions.find((t) => t.id === txModal.editingId);
        const commId = txModal.commitmentId;
        const shouldPropagate = Boolean(commId && txForm.propagateToPendingInstallments);

        const updatedTransactions = prev.transactions.map((t) => {
          if (t.id === txModal.editingId) {
            return {
              ...t,
              title: txForm.title.trim(),
              type: txForm.type,
              category: txForm.category,
              amount: amountNum,
              purchaseDate: txForm.purchaseDate || txForm.dueDate,
              dueDate: txForm.dueDate,
              status: txForm.status,
              paidDate: txForm.status === 'paid' ? t.paidDate || txForm.dueDate : '',
              owner: txForm.owner,
              paidBy: txForm.paidBy,
              paymentMethod: txForm.paymentMethod,
              cardId: effectiveCardId,
              alreadyFundedInCdi: Boolean(txForm.alreadyFundedInCdi),
              fundedMonth: txForm.alreadyFundedInCdi ? txForm.fundedMonth || '' : '',
              isCustomEdited: true,
              updatedAt: nowIso
            };
          }
          if (shouldPropagate && t.commitmentId === commId && t.status === 'pending') {
            const ym = t.dueDate ? t.dueDate.slice(0, 7) : prev.selectedMonth;
            const nextDueDate =
              effectiveCardId && chosenCard
                ? buildSafeDueDate(ym, chosenCard.dueDay || 15)
                : t.dueDate;
            return {
              ...t,
              title: t.installmentNumber === 0 ? `${txForm.title.trim()} (Entrada)` : txForm.title.trim(),
              category: txForm.category,
              ...(prev.commitments.find((c) => c.id === commId)?.isIndefinite
                ? { amount: amountNum }
                : {}),
              owner: txForm.owner,
              paidBy: txForm.paidBy,
              paymentMethod: txForm.paymentMethod,
              cardId: effectiveCardId,
              purchaseDate: txForm.purchaseDate || t.purchaseDate || t.dueDate,
              dueDate: nextDueDate,
              updatedAt: nowIso
            };
          }
          return t;
        });

        let updatedCommitments = prev.commitments;
        if (commId) {
          const linked = updatedTransactions
            .filter((t) => t.commitmentId === commId)
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
          const newTotal = Number(
            linked.reduce((acc, t) => acc + Number(t.amount || 0), 0).toFixed(2)
          );
          const newEnd = linked.length > 0 ? linked[linked.length - 1].dueDate : undefined;

          updatedCommitments = prev.commitments.map((c) =>
            c.id === commId
              ? {
                  ...c,
                  ...(shouldPropagate
                    ? {
                        title: txForm.title.trim(),
                        category: txForm.category,
                        owner: txForm.owner,
                        paidBy: txForm.paidBy,
                        paymentMethod: txForm.paymentMethod,
                        cardId: effectiveCardId
                      }
                    : {}),
                  monthlyAmount: c.isIndefinite
                    ? shouldPropagate
                      ? amountNum
                      : c.monthlyAmount || amountNum
                    : c.monthlyAmount || amountNum,
                  totalAmount: c.isIndefinite
                    ? shouldPropagate
                      ? amountNum
                      : c.totalAmount || c.monthlyAmount || amountNum
                    : newTotal,
                  endDate: c.isIndefinite ? null : newEnd || c.endDate,
                  updatedAt: nowIso
                }
              : c
          );
        }

        if (originalTx && isAutoSalaryTransaction(originalTx)) {
          const targetYm = (txForm.dueDate || originalTx.dueDate || prev.selectedMonth).slice(0, 7);
          const currentEff = getEffectiveMonthIncome(prev, targetYm);
          const isP2 = (txForm.owner || originalTx.owner) === 'partner2';
          const updatedMonthIncome = {
            partner1Income: isP2 ? currentEff.partner1Income : amountNum,
            partner2Income: isP2 ? amountNum : currentEff.partner2Income,
            donationAmount: currentEff.donationAmount
          };
          const nextState = {
            ...prev,
            couple:
              targetYm === prev.selectedMonth
                ? {
                    ...prev.couple,
                    ...(isP2 ? { partner2Income: amountNum } : { partner1Income: amountNum })
                  }
                : prev.couple,
            monthlyIncomes: {
              ...(prev.monthlyIncomes || {}),
              [targetYm]: updatedMonthIncome
            },
            transactions: updatedTransactions,
            commitments: updatedCommitments
          };
          return {
            ...nextState,
            transactions: syncMonthIncomeAndTitheTransactions(nextState, targetYm)
          };
        }

        return {
          ...prev,
          transactions: updatedTransactions,
          commitments: updatedCommitments
        };
      });

      setTxModal({ open: false, type: 'expense', editingId: null, commitmentId: null });
      showToast('Lançamento atualizado com sucesso! ✏️');
      return;
    }

    const {
      propagateToPendingInstallments,
      installmentMode,
      installmentValueMode,
      installmentsCount,
      ...cleanForm
    } = txForm;

    if (txForm.type === 'expense' && installmentMode === 'indefinite') {
      const commId = `comm-${Date.now()}`;
      const nowIso = new Date().toISOString();
      const dueDay = Number((txForm.dueDate || '').split('-')[2]) || chosenCard?.dueDay || 10;
      const newCommitment = {
        id: commId,
        title: txForm.title.trim(),
        type: 'recurring',
        isIndefinite: true,
        active: true,
        category: txForm.category,
        totalAmount: amountNum,
        monthlyAmount: amountNum,
        downPayment: 0,
        installmentsCount: 12,
        startDate: txForm.dueDate,
        endDate: null,
        dueDay,
        owner: txForm.owner,
        paidBy: txForm.paidBy,
        paymentMethod: txForm.paymentMethod,
        cardId: effectiveCardId,
        updatedAt: nowIso
      };

      const firstTx = {
        id: `tx-indef-${commId}-${(txForm.dueDate || state.selectedMonth).slice(0, 7)}`,
        commitmentId: commId,
        title: txForm.title.trim(),
        type: 'expense',
        category: txForm.category,
        amount: amountNum,
        purchaseDate: txForm.purchaseDate || txForm.dueDate,
        dueDate: txForm.dueDate,
        paidDate: txForm.status === 'paid' ? txForm.dueDate : '',
        status: txForm.status || 'pending',
        owner: txForm.owner,
        paidBy: txForm.paidBy,
        paymentMethod: txForm.paymentMethod,
        cardId: effectiveCardId,
        alreadyFundedInCdi: Boolean(txForm.alreadyFundedInCdi),
        fundedMonth: txForm.alreadyFundedInCdi ? txForm.fundedMonth || '' : '',
        isIndefiniteRecurrence: true,
        updatedAt: nowIso
      };

      setState((prev) => ({
        ...prev,
        commitments: [newCommitment, ...(prev.commitments || [])],
        transactions: [firstTx, ...(prev.transactions || [])]
      }));

      setTxModal({ open: false, type: 'expense', editingId: null, commitmentId: null });
      showToast(
        `Gasto fixo contínuo "${txForm.title.trim()}" (${formatCurrency(amountNum)}/mês) ativado sem data final! ♾️`
      );
      return;
    }

    const parsedCount = Math.max(1, parseInt(installmentsCount, 10) || 1);
    if (
      txForm.type === 'expense' &&
      installmentMode === 'installment' &&
      parsedCount > 1
    ) {
      const commId = `comm-${Date.now()}`;
      const effectiveTotalAmount =
        installmentValueMode === 'monthly'
          ? Number((amountNum * parsedCount).toFixed(2))
          : amountNum;
      const schedule = generateInstallmentSchedule(effectiveTotalAmount, parsedCount, txForm.dueDate);
      const endDate = schedule[schedule.length - 1]?.dueDate || txForm.dueDate;
      const nowIso = new Date().toISOString();
      const newCommitment = {
        id: commId,
        title: txForm.title.trim(),
        type: 'installment',
        category: txForm.category,
        totalAmount: effectiveTotalAmount,
        downPayment: 0,
        installmentsCount: parsedCount,
        monthlyAmount: schedule[0]?.amount || amountNum,
        startDate: txForm.dueDate,
        endDate,
        dueDay: Number((txForm.dueDate || '').split('-')[2]) || chosenCard?.dueDay || 15,
        owner: txForm.owner,
        paidBy: txForm.paidBy,
        paymentMethod: txForm.paymentMethod,
        cardId: effectiveCardId,
        active: true,
        updatedAt: nowIso
      };

      const generatedTxs = schedule.map((inst) => ({
        id: `tx-${commId}-${inst.number}`,
        commitmentId: commId,
        title: txForm.title.trim(),
        type: 'expense',
        category: txForm.category,
        amount: inst.amount,
        purchaseDate: txForm.purchaseDate || txForm.dueDate,
        dueDate: inst.dueDate,
        paidDate: '',
        status: 'pending',
        owner: txForm.owner,
        paidBy: txForm.paidBy,
        paymentMethod: txForm.paymentMethod,
        cardId: effectiveCardId,
        installmentNumber: inst.number,
        totalInstallments: parsedCount,
        alreadyFundedInCdi: Boolean(txForm.alreadyFundedInCdi),
        fundedMonth: txForm.alreadyFundedInCdi ? txForm.fundedMonth || '' : '',
        updatedAt: nowIso
      }));

      setState((prev) => ({
        ...prev,
        commitments: [newCommitment, ...(prev.commitments || [])],
        transactions: [...generatedTxs, ...(prev.transactions || [])]
      }));

      setTxModal({ open: false, type: 'expense', editingId: null, commitmentId: null });
      showToast(
        `Compra parcelada em ${parsedCount}x (${formatCurrency(
          schedule[0]?.amount
        )}/mês) lançada para os próximos meses! 💳✨`
      );
      return;
    }

    const newTx = {
      id: `tx-${Date.now()}`,
      ...cleanForm,
      purchaseDate: txForm.purchaseDate || txForm.dueDate,
      cardId: effectiveCardId,
      amount: amountNum,
      alreadyFundedInCdi: Boolean(txForm.alreadyFundedInCdi),
      fundedMonth: txForm.alreadyFundedInCdi ? txForm.fundedMonth || '' : '',
      paidDate: txForm.status === 'paid' ? txForm.dueDate : '',
      updatedAt: new Date().toISOString()
    };

    setState((prev) => ({
      ...prev,
      transactions: [...prev.transactions, newTx]
    }));

    setTxModal({ open: false, type: 'expense', editingId: null, commitmentId: null });
    showToast(
      txForm.type === 'income'
        ? 'Receita registrada com sucesso!'
        : txForm.paymentMethod === 'Cartão de Crédito' && chosenCard
          ? `Gasto lançado na fatura do ${chosenCard.name}! 💳`
          : 'Despesa lançada com sucesso!'
    );
  };

  // Converter simulação do "Cabe no Orçamento?" diretamente em compra real
  const handleCreateSimulatedPurchase = (simPayload) => {
    if (!simPayload || Number(simPayload.totalAmount) <= 0) return;
    const nowIso = new Date().toISOString();

    if (simPayload.installmentsCount <= 1 && Number(simPayload.downPayment || 0) <= 0) {
      const singleTx = {
        id: `tx-sim-${Date.now()}`,
        title: simPayload.title,
        type: 'expense',
        category: simPayload.category,
        amount: Number(simPayload.totalAmount),
        purchaseDate: simPayload.purchaseDate,
        dueDate: simPayload.firstDueDate,
        paidDate: '',
        status: 'pending',
        owner: simPayload.owner,
        paidBy: simPayload.paidBy,
        paymentMethod: simPayload.paymentMethod,
        cardId: simPayload.cardId || '',
        updatedAt: nowIso
      };
      setState((prev) => ({
        ...prev,
        transactions: [singleTx, ...(prev.transactions || [])]
      }));
      showToast(`Compra "${simPayload.title}" (${formatCurrency(simPayload.totalAmount)}) lançada! ✨`);
      return;
    }

    const generatedInstallments = [];
    if (Number(simPayload.downPayment || 0) > 0) {
      generatedInstallments.push({
        number: 0,
        amount: Number(simPayload.downPayment),
        dueDate: simPayload.purchaseDate
      });
    }
    (simPayload.schedule || []).forEach((inst) => {
      generatedInstallments.push(inst);
    });

    handleAddCommitment({
      title: simPayload.title,
      type: 'installment',
      category: simPayload.category,
      totalAmount: simPayload.totalAmount,
      downPayment: simPayload.downPayment || 0,
      downPaymentMethod: simPayload.downPaymentMethod || 'PIX',
      installmentsCount: simPayload.installmentsCount,
      monthlyAmount: simPayload.schedule?.[0]?.amount || simPayload.totalAmount,
      purchaseDate: simPayload.purchaseDate,
      startDate: simPayload.firstDueDate,
      endDate: simPayload.endDate,
      dueDay: Number((simPayload.firstDueDate || '').split('-')[2]) || 15,
      owner: simPayload.owner,
      paidBy: simPayload.paidBy,
      paymentMethod: simPayload.paymentMethod,
      cardId: simPayload.cardId || '',
      active: true,
      notes: 'Criado a partir do Simulador "Cabe no Orçamento?".',
      generatedInstallments
    });
  };

  // Clonagem Automática de Contas Fixas do Mês Anterior
  const handleClonePreviousMonthFixedExpenses = () => {
    const targetYm = state.selectedMonth;
    const prevYm = shiftYearMonth(targetYm, -1);

    const isEligibleFixedExpense = (t) =>
      t.type === 'expense' &&
      t.category !== 'dizimo' &&
      !t.commitmentId &&
      t.installmentNumber !== 0 &&
      !String(t.id || '').startsWith('tx-goal-') &&
      (t.category === 'moradia' ||
        t.category === 'assinaturas' ||
        t.category === 'saude' ||
        t.paymentMethod !== 'Cartão de Crédito');

    const candidateSourceTxs = state.transactions.filter(
      (t) => t.dueDate && t.dueDate.startsWith(prevYm) && isEligibleFixedExpense(t)
    );

    const sourceList =
      candidateSourceTxs.length > 0
        ? candidateSourceTxs
        : state.transactions.filter(
            (t) => t.dueDate && t.dueDate.startsWith('2026-11') && isEligibleFixedExpense(t)
          );

    const existingTitlesInTarget = new Set(
      state.transactions
        .filter((t) => t.dueDate && t.dueDate.startsWith(targetYm))
        .map((t) => (t.title || '').trim().toLowerCase())
    );

    const clonedTxs = [];
    sourceList.forEach((src, idx) => {
      const normalizedTitle = (src.title || '').trim().toLowerCase();
      if (!normalizedTitle || existingTitlesInTarget.has(normalizedTitle)) return;
      existingTitlesInTarget.add(normalizedTitle);

      const dayNum = Number(src.dueDate.slice(8, 10)) || 10;
      clonedTxs.push({
        id: `tx-clone-${targetYm}-${Date.now()}-${idx}`,
        title: src.title,
        type: 'expense',
        category: src.category,
        amount: Number(src.amount || 0),
        dueDate: buildSafeDueDate(targetYm, dayNum),
        paidDate: '',
        status: 'pending',
        owner: src.owner || 'joint',
        paidBy: src.paidBy || 'partner1',
        paymentMethod: src.paymentMethod || 'PIX',
        cardId: src.paymentMethod === 'Cartão de Crédito' ? src.cardId : ''
      });
    });

    if (clonedTxs.length === 0) {
      showToast(
        `Todas as contas fixas recorrentes já estão lançadas em ${getMonthLabel(targetYm)}! ✅`
      );
      return 0;
    }

    setState((prev) => ({
      ...prev,
      transactions: [...prev.transactions, ...clonedTxs]
    }));
    showToast(
      `${clonedTxs.length} conta(s) fixa(s) clonada(s) para ${getMonthLabel(targetYm)} como Pendentes! ⚡`
    );
    return clonedTxs.length;
  };

  const handleQuickPayTransaction = (txId) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) =>
        t.id === txId
          ? {
              ...t,
              status: 'paid',
              paidDate: t.dueDate || `${prev.selectedMonth}-10`,
              updatedAt: nowIso
            }
          : t
      )
    }));
    showToast('Conta quitada com sucesso! ✨');
  };

  const handleToggleTransactionStatus = (txId, updates) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) =>
        t.id === txId ? { ...t, ...updates, updatedAt: nowIso } : t
      )
    }));
    showToast('Status do lançamento atualizado!');
  };

  const removeTransactionsWithCommitmentSync = (prevState, txIdsToDelete) => {
    const nowIso = new Date().toISOString();
    const idSet = new Set(txIdsToDelete);
    const deletedTxs = prevState.transactions.filter((t) => idSet.has(t.id));
    let remainingTransactions = prevState.transactions.filter((t) => !idSet.has(t.id));
    let updatedCommitments = [...(prevState.commitments || [])];
    const nextDeletedIds = { ...(prevState.deletedIds || {}) };
    txIdsToDelete.forEach((id) => {
      nextDeletedIds[id] = nowIso;
    });

    const affectedCommIds = Array.from(
      new Set(deletedTxs.map((t) => t.commitmentId).filter(Boolean))
    );

    affectedCommIds.forEach((commId) => {
      const brotherTxs = remainingTransactions
        .filter((t) => t.commitmentId === commId)
        .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

      if (brotherTxs.length === 0) {
        nextDeletedIds[commId] = nowIso;
        updatedCommitments = updatedCommitments.filter((c) => c.id !== commId);
        return;
      }

      const regularTxs = brotherTxs.filter((t) => t.installmentNumber > 0);
      const newTotalCount = regularTxs.length;
      const renumberedTxs = brotherTxs.map((t) => {
        if (t.installmentNumber === 0) return t;
        const newIdx = regularTxs.findIndex((rt) => rt.id === t.id) + 1;
        return {
          ...t,
          installmentNumber: newIdx,
          totalInstallments: newTotalCount,
          updatedAt: nowIso
        };
      });

      const newTotalAmount = Number(
        renumberedTxs.reduce((acc, t) => acc + Number(t.amount || 0), 0).toFixed(2)
      );
      const newEndDate = renumberedTxs[renumberedTxs.length - 1].dueDate;

      updatedCommitments = updatedCommitments.map((c) =>
        c.id === commId
          ? {
              ...c,
              totalAmount: c.isIndefinite ? c.totalAmount : newTotalAmount,
              installmentsCount: c.isIndefinite ? c.installmentsCount : newTotalCount,
              endDate: c.isIndefinite ? null : newEndDate,
              updatedAt: nowIso
            }
          : c
      );

      remainingTransactions = remainingTransactions.map((t) => {
        const renumbered = renumberedTxs.find((rt) => rt.id === t.id);
        return renumbered || t;
      });
    });

    return {
      ...prevState,
      deletedIds: nextDeletedIds,
      commitments: updatedCommitments,
      transactions: remainingTransactions
    };
  };

  const handleDeleteTransaction = (txId) => {
    const targetToConfirm = state.transactions.find((t) => t.id === txId);
    if (
      targetToConfirm &&
      !window.confirm(
        `Deseja realmente excluir o lançamento "${targetToConfirm.title}" (${formatCurrency(
          targetToConfirm.amount
        )})?`
      )
    ) {
      return;
    }

    const snap = createRestorePoint(
      state,
      `Antes de excluir "${targetToConfirm?.title || 'lançamento'}"`
    );

    setState((prev) => removeTransactionsWithCommitmentSync(prev, [txId]));
    showToast('Lançamento removido.', { undoSnapshotId: snap?.id });
  };

  // Ações em Lote na Tabela de Lançamentos
  const handleBatchUpdateTransactions = (txIds = [], payload = {}) => {
    if (!Array.isArray(txIds) || txIds.length === 0) return;
    const snap = createRestorePoint(
      state,
      `Antes de edição em lote (${txIds.length} itens)`
    );
    const idSet = new Set(txIds);
    const nowIso = new Date().toISOString();

    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) => {
        if (!idSet.has(t.id)) return t;
        if (payload.action === 'mark_paid') {
          return {
            ...t,
            status: 'paid',
            paidDate: t.paidDate || t.dueDate || `${prev.selectedMonth}-10`,
            updatedAt: nowIso
          };
        }
        if (payload.action === 'mark_pending') {
          return {
            ...t,
            status: 'pending',
            paidDate: '',
            updatedAt: nowIso
          };
        }
        if (payload.action === 'fund_cdi') {
          if (t.type !== 'expense' || t.paymentMethod !== 'Cartão de Crédito') return t;
          const nextFunded = !t.alreadyFundedInCdi;
          const txYm = (t.dueDate || prev.selectedMonth).slice(0, 7);
          return {
            ...t,
            alreadyFundedInCdi: nextFunded,
            fundedMonth: nextFunded ? t.fundedMonth || shiftYearMonth(txYm, -1) : '',
            updatedAt: nowIso
          };
        }
        if (payload.action === 'set_category' && payload.category) {
          return {
            ...t,
            category: payload.category,
            updatedAt: nowIso
          };
        }
        if (payload.action === 'set_owner' && payload.owner) {
          return {
            ...t,
            owner: payload.owner,
            updatedAt: nowIso
          };
        }
        return t;
      })
    }));

    showToast(`${txIds.length} lançamento(s) atualizado(s) em lote! ⚡`, {
      undoSnapshotId: snap?.id
    });
  };

  const handleBatchDeleteTransactions = (txIds = []) => {
    if (!Array.isArray(txIds) || txIds.length === 0) return false;
    if (
      !window.confirm(
        `Deseja realmente excluir os ${txIds.length} lançamento(s) selecionado(s)?`
      )
    ) {
      return false;
    }

    const snap = createRestorePoint(
      state,
      `Antes de excluir ${txIds.length} lançamento(s) em lote`
    );
    setState((prev) => removeTransactionsWithCommitmentSync(prev, txIds));
    showToast(`${txIds.length} lançamento(s) excluído(s) em lote.`, {
      undoSnapshotId: snap?.id
    });
    return true;
  };

  // Extra Income Handlers
  const syncLinkedUberTransactions = (prevState, extraItem, nowIso) => {
    if (!extraItem || extraItem.type !== 'uber') {
      return {
        transactions: prevState.transactions || [],
        deletedIds: prevState.deletedIds || {},
        affectedMonths: []
      };
    }

    const cards = prevState.cards || [];
    const existingTxs = prevState.transactions || [];
    const desiredMap = new Map();
    const affectedMonths = new Set();
    if (extraItem.date) affectedMonths.add(extraItem.date.slice(0, 7));

    const buildLinkedTx = ({
      id,
      title,
      category,
      purchaseDate,
      amount,
      paymentMethod,
      cardId,
      logId = null
    }) => {
      const method = paymentMethod || 'PIX';
      const isCard = method === 'Cartão de Crédito';
      const card = isCard ? cards.find((c) => c.id === cardId) : null;
      const dueDate =
        isCard && card ? computeCardInvoiceDueDate(purchaseDate, card) : purchaseDate;
      if (dueDate) affectedMonths.add(dueDate.slice(0, 7));
      const existing = existingTxs.find((t) => t.id === id);
      const keepPaid = existing && existing.status === 'paid' && existing.paidDate;
      return {
        id,
        title,
        type: 'expense',
        category,
        amount: Number(Number(amount).toFixed(2)),
        dueDate,
        purchaseDate,
        paidDate: isCard ? (keepPaid ? existing.paidDate : '') : purchaseDate,
        status: isCard ? (keepPaid ? 'paid' : 'pending') : 'paid',
        owner: extraItem.owner || 'partner1',
        paidBy: extraItem.owner === 'partner2' ? 'partner2' : 'partner1',
        paymentMethod: method,
        cardId: isCard ? cardId || '' : '',
        linkedUberTankId: extraItem.id,
        linkedTankLogId: logId,
        notes: `Gerado automaticamente pelo Diário Uber (${extraItem.appPlatform || 'Uber'})`,
        updatedAt: nowIso
      };
    };

    const fuelAmount = Number(extraItem.fuelCost || 0);
    if (extraItem.fuelLinkToTransactions && fuelAmount > 0 && extraItem.date) {
      const fuelId = `tx-uber-fuel-${extraItem.id}`;
      desiredMap.set(
        fuelId,
        buildLinkedTx({
          id: fuelId,
          title: `⛽ Abastecimento ${extraItem.appPlatform || 'Uber'}`,
          category: 'transporte',
          purchaseDate: extraItem.date,
          amount: fuelAmount,
          paymentMethod: extraItem.fuelPaymentMethod || 'PIX',
          cardId: extraItem.fuelCardId || ''
        })
      );
    }

    (extraItem.tankLogs || []).forEach((log) => {
      if (!log || log.kind !== 'expense' || !log.linkToTransactions || Number(log.amount) <= 0) {
        return;
      }
      const logId = `tx-uber-log-${log.id}`;
      const logDate = log.date || extraItem.date;
      const isFuelLabel = /combust|gasol|etanol|abastec|gnv|óleo|oleo/i.test(log.label || '');
      desiredMap.set(
        logId,
        buildLinkedTx({
          id: logId,
          title: `${log.label || '🍔 Merenda / Rua'} (${extraItem.appPlatform || 'Uber'})`,
          category: isFuelLabel ? 'transporte' : 'mercado',
          purchaseDate: logDate,
          amount: Number(log.amount),
          paymentMethod: log.paymentMethod || 'PIX',
          cardId: log.cardId || '',
          logId: log.id
        })
      );
    });

    const nextDeletedIds = { ...(prevState.deletedIds || {}) };
    const nextTransactions = [];
    existingTxs.forEach((tx) => {
      if (tx.linkedUberTankId === extraItem.id) {
        if (tx.dueDate) affectedMonths.add(tx.dueDate.slice(0, 7));
        if (desiredMap.has(tx.id)) {
          nextTransactions.push(desiredMap.get(tx.id));
          desiredMap.delete(tx.id);
        } else {
          nextDeletedIds[tx.id] = nowIso;
        }
      } else {
        nextTransactions.push(tx);
      }
    });

    desiredMap.forEach((tx) => {
      delete nextDeletedIds[tx.id];
      nextTransactions.push(tx);
    });

    return {
      transactions: nextTransactions,
      deletedIds: nextDeletedIds,
      affectedMonths: Array.from(affectedMonths).filter(Boolean)
    };
  };

  const handleAddExtraIncome = (itemData, companionNextMonthItem = null) => {
    const baseTs = Date.now();
    const nowIso = new Date().toISOString();
    const newItem = {
      id: `ext-${baseTs}`,
      ...itemData,
      updatedAt: nowIso
    };
    const itemsToAdd = [newItem];
    if (companionNextMonthItem) {
      itemsToAdd.push({
        id: `ext-${baseTs + 1}`,
        ...companionNextMonthItem,
        updatedAt: nowIso
      });
    }

    setState((prev) => {
      const nextExtraIncomes = [...(prev.extraIncomes || []), ...itemsToAdd];
      const targetYm = newItem.date ? newItem.date.slice(0, 7) : prev.selectedMonth;
      let nextState = {
        ...prev,
        extraIncomes: nextExtraIncomes
      };
      const syncedLinks = syncLinkedUberTransactions(nextState, newItem, nowIso);
      nextState = {
        ...nextState,
        transactions: syncedLinks.transactions,
        deletedIds: syncedLinks.deletedIds
      };
      const monthsToSync = new Set([targetYm, ...syncedLinks.affectedMonths]);
      if (companionNextMonthItem?.date) {
        monthsToSync.add(companionNextMonthItem.date.slice(0, 7));
      }
      monthsToSync.forEach((ym) => {
        nextState = {
          ...nextState,
          transactions: syncMonthIncomeAndTitheTransactions(nextState, ym)
        };
      });
      return nextState;
    });
    showToast(
      itemData.type === 'uber'
        ? 'Abastecimento / giro de Uber registrado! 🚗💨'
        : itemData.type === 'fruits'
        ? 'Remessa de frutas registrada com sucesso! 🍓✨'
        : itemData.type === 'commission'
        ? `Comissão (${itemData.storePlatform || 'TikTok / Loja'}) registrada! 📱💰`
        : itemData.type === 'class'
        ? 'Aula particular registrada na semana! 🎓'
        : 'Ganho extra registrado com sucesso! 💰'
    );
  };

  const handleUpdateExtraIncome = (updatedItem) => {
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const oldItem = (prev.extraIncomes || []).find((i) => i.id === updatedItem.id);
      const oldYm = oldItem?.date ? oldItem.date.slice(0, 7) : prev.selectedMonth;
      const newYm = updatedItem.date ? updatedItem.date.slice(0, 7) : prev.selectedMonth;
      const mergedItem = oldItem ? { ...oldItem, ...updatedItem, updatedAt: nowIso } : updatedItem;
      const nextExtraIncomes = (prev.extraIncomes || []).map((i) =>
        i.id === updatedItem.id ? mergedItem : i
      );
      let nextState = {
        ...prev,
        extraIncomes: nextExtraIncomes
      };
      const syncedLinks = syncLinkedUberTransactions(nextState, mergedItem, nowIso);
      nextState = {
        ...nextState,
        transactions: syncedLinks.transactions,
        deletedIds: syncedLinks.deletedIds
      };
      const monthsToSync = new Set([oldYm, newYm, ...syncedLinks.affectedMonths]);
      monthsToSync.forEach((ym) => {
        nextState = {
          ...nextState,
          transactions: syncMonthIncomeAndTitheTransactions(nextState, ym)
        };
      });
      return nextState;
    });
    showToast('Registro de renda extra atualizado com sucesso! ✨');
  };

  const handleToggleExtraIncomeStatus = (itemId) => {
    setState((prev) => {
      const targetItem = (prev.extraIncomes || []).find((i) => i.id === itemId);
      const targetYm = targetItem?.date ? targetItem.date.slice(0, 7) : prev.selectedMonth;
      const nowIso = new Date().toISOString();
      const nextExtraIncomes = (prev.extraIncomes || []).map((i) => {
        if (i.id !== itemId) return i;
        const nextStatus = i.status === 'received' ? 'pending' : 'received';
        const isBatch = i.type === 'uber' || i.type === 'fruits';
        return {
          ...i,
          status: nextStatus,
          ...(isBatch ? { tankClosed: nextStatus === 'received' } : {}),
          updatedAt: nowIso
        };
      });
      const nextState = {
        ...prev,
        extraIncomes: nextExtraIncomes
      };
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, targetYm)
      };
    });
    showToast('Status, primícias (Dízimo/Oferta) e Saldo Livre atualizados! ✨');
  };

  const handleBatchMarkExtraIncomesReceived = (itemIds = [], label = 'Comissões') => {
    if (!Array.isArray(itemIds) || itemIds.length === 0) return;
    const idSet = new Set(itemIds);
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const affectedYms = new Set();
      const nextExtraIncomes = (prev.extraIncomes || []).map((i) => {
        if (!idSet.has(i.id)) return i;
        if (i.date) affectedYms.add(i.date.slice(0, 7));
        const isBatch = i.type === 'uber' || i.type === 'fruits';
        return {
          ...i,
          status: 'received',
          ...(isBatch ? { tankClosed: true } : {}),
          updatedAt: nowIso
        };
      });
      let nextState = {
        ...prev,
        extraIncomes: nextExtraIncomes
      };
      if (affectedYms.size === 0) affectedYms.add(prev.selectedMonth);
      affectedYms.forEach((ym) => {
        nextState = {
          ...nextState,
          transactions: syncMonthIncomeAndTitheTransactions(nextState, ym)
        };
      });
      return nextState;
    });
    showToast(`${itemIds.length} item(ns) de ${label} marcados como Sacados e enviados ao Saldo Livre! 💰✨`);
  };

  const handleDeleteExtraIncome = (itemId) => {
    const target = (state.extraIncomes || []).find((i) => i.id === itemId);
    const snap = createRestorePoint(
      state,
      `Antes de excluir renda extra "${target?.title || ''}"`
    );
    setState((prev) => {
      const nowIso = new Date().toISOString();
      const targetItem = (prev.extraIncomes || []).find((i) => i.id === itemId);
      const targetYm = targetItem?.date ? targetItem.date.slice(0, 7) : prev.selectedMonth;
      const nextExtraIncomes = (prev.extraIncomes || []).filter((i) => i.id !== itemId);
      const nextDeletedIds = { ...(prev.deletedIds || {}), [itemId]: nowIso };
      const monthsToSync = new Set([targetYm]);
      const remainingTransactions = (prev.transactions || []).filter((tx) => {
        if (tx.linkedUberTankId === itemId) {
          nextDeletedIds[tx.id] = nowIso;
          if (tx.dueDate) monthsToSync.add(tx.dueDate.slice(0, 7));
          return false;
        }
        return true;
      });
      let nextState = {
        ...prev,
        deletedIds: nextDeletedIds,
        extraIncomes: nextExtraIncomes,
        transactions: remainingTransactions
      };
      monthsToSync.forEach((ym) => {
        nextState = {
          ...nextState,
          transactions: syncMonthIncomeAndTitheTransactions(nextState, ym)
        };
      });
      return nextState;
    });
    showToast('Registro de renda extra removido.', { undoSnapshotId: snap?.id });
  };

  const handleUpdateWeeklyExtraFuel = (ym, weekLabel, fuelAmount) => {
    const cleanVal = Math.max(0, Number(fuelAmount) || 0);
    setState((prev) => {
      const targetYm = ym || prev.selectedMonth;
      const nextWeeklyFuel = {
        ...(prev.weeklyExtraFuelCosts || {}),
        [targetYm]: {
          ...((prev.weeklyExtraFuelCosts || {})[targetYm] || {}),
          [weekLabel]: cleanVal
        }
      };
      const nextState = {
        ...prev,
        weeklyExtraFuelCosts: nextWeeklyFuel
      };
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, targetYm)
      };
    });
  };

  const handleSplitWeeklyExtraFuel = (ym, weekLabel, nextWeekLabel) => {
    setState((prev) => {
      const targetYm = ym || prev.selectedMonth;
      const currentMap = (prev.weeklyExtraFuelCosts || {})[targetYm] || {};
      const currentVal = Math.max(0, Number(currentMap[weekLabel] || 0));
      if (currentVal <= 0 || !nextWeekLabel) return prev;
      const totalCents = Math.round(currentVal * 100);
      const firstHalf = Math.ceil(totalCents / 2) / 100;
      const secondHalf = Math.floor(totalCents / 2) / 100;
      const nextWeeklyFuel = {
        ...(prev.weeklyExtraFuelCosts || {}),
        [targetYm]: {
          ...currentMap,
          [weekLabel]: firstHalf,
          [nextWeekLabel]: Number((Number(currentMap[nextWeekLabel] || 0) + secondHalf).toFixed(2))
        }
      };
      const nextState = {
        ...prev,
        weeklyExtraFuelCosts: nextWeeklyFuel
      };
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, targetYm)
      };
    });
    showToast(`Gasolina dividida entre ${weekLabel} e ${nextWeekLabel}! ⛽`);
  };

  const handleSaveStudentProfile = ({ name, defaultTitle, unitPrice }) => {
    setState((prev) => {
      const existing = prev.savedStudents || [];
      const found = existing.find((s) => s.name.toLowerCase() === name.toLowerCase());
      const nowIso = new Date().toISOString();
      const nextStudents = found
        ? existing.map((s) =>
            s.id === found.id ? { ...s, name, defaultTitle, unitPrice, updatedAt: nowIso } : s
          )
        : [
            ...existing,
            { id: `stu-${Date.now()}`, name, defaultTitle, unitPrice, updatedAt: nowIso }
          ];
      return { ...prev, savedStudents: nextStudents };
    });
    showToast(`Aluno "${name}" salvo para lançamentos rápidos! 🎓`);
  };

  const handleAddUberTankLog = (tankId, logEntry) => {
    if (!tankId || !logEntry || Number(logEntry.amount) <= 0) return;
    const nowIso = new Date().toISOString();
    const cleanLog = {
      id: `tlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: logEntry.date || `${state.selectedMonth}-05`,
      kind: logEntry.kind === 'expense' ? 'expense' : 'earning',
      fruitId: logEntry.fruitId || null,
      qtySold: Number(logEntry.qtySold) > 0 ? Number(logEntry.qtySold) : 0,
      unit: logEntry.unit || '',
      label:
        (logEntry.label || '').trim() ||
        (logEntry.kind === 'expense' ? '🍔 Merenda / Rua' : '💰 Venda / Ganho'),
      amount: Number(Number(logEntry.amount).toFixed(2)),
      ...(logEntry.kind === 'expense'
        ? {
            paymentMethod: logEntry.paymentMethod || 'PIX',
            cardId: logEntry.paymentMethod === 'Cartão de Crédito' ? logEntry.cardId || '' : '',
            linkToTransactions: Boolean(logEntry.linkToTransactions)
          }
        : {})
    };

    setState((prev) => {
      const targetItem = (prev.extraIncomes || []).find((i) => i.id === tankId);
      if (!targetItem) return prev;
      const targetYm = targetItem.date ? targetItem.date.slice(0, 7) : prev.selectedMonth;
      let updatedTankForLinks = null;

      const nextExtraIncomes = (prev.extraIncomes || []).map((item) => {
        if (item.id !== tankId) return item;
        const hasFruitList = Array.isArray(item.fruitItems) && item.fruitItems.length > 0;
        const existingLogs = Array.isArray(item.tankLogs)
          ? item.tankLogs
          : [
              ...(!hasFruitList && Number(item.grossAmount || 0) > 0
                ? [
                    {
                      id: `tlog-init-earn-${item.id}`,
                      date: item.date,
                      kind: 'earning',
                      label: '💰 Ganhos iniciais',
                      amount: Number(item.grossAmount)
                    }
                  ]
                : []),
              ...(Number(item.extraStreetCost || 0) > 0
                ? [
                    {
                      id: `tlog-init-exp-${item.id}`,
                      date: item.date,
                      kind: 'expense',
                      label: '🍔 Custos iniciais',
                      amount: Number(item.extraStreetCost)
                    }
                  ]
                : [])
            ];

        const updatedDraft = {
          ...item,
          initialGrossAmount: 0,
          initialStreetCost: 0,
          tankLogs: [...existingLogs, cleanLog],
          updatedAt: nowIso
        };
        const bd = computeUberItemBreakdown(updatedDraft);
        updatedTankForLinks = {
          ...updatedDraft,
          fuelCost: bd.fuelCost,
          purchaseCost: item.type === 'fruits' ? bd.fuelCost : item.purchaseCost,
          grossAmount: bd.rawGross,
          extraStreetCost: bd.streetCost,
          maintenanceReserveAmount: bd.maintenanceReserve,
          amount: bd.lucroLivreSigned
        };
        return updatedTankForLinks;
      });

      let nextState = {
        ...prev,
        extraIncomes: nextExtraIncomes
      };
      if (updatedTankForLinks) {
        const syncedLinks = syncLinkedUberTransactions(nextState, updatedTankForLinks, nowIso);
        nextState = {
          ...nextState,
          transactions: syncedLinks.transactions,
          deletedIds: syncedLinks.deletedIds
        };
        const monthsToSync = new Set([targetYm, ...syncedLinks.affectedMonths]);
        monthsToSync.forEach((ym) => {
          nextState = {
            ...nextState,
            transactions: syncMonthIncomeAndTitheTransactions(nextState, ym)
          };
        });
        return nextState;
      }
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, targetYm)
      };
    });

    showToast(
      cleanLog.kind === 'expense'
        ? `Custo "${cleanLog.label}" (-${formatCurrency(cleanLog.amount)}) descontado! 📉`
        : `+${formatCurrency(cleanLog.amount)} somado e Lucro Livre recalculado! 💰✨`
    );
  };

  const handleRemoveUberTankLog = (tankId, logId) => {
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const targetItem = (prev.extraIncomes || []).find((i) => i.id === tankId);
      if (!targetItem) return prev;
      const targetYm = targetItem.date ? targetItem.date.slice(0, 7) : prev.selectedMonth;
      let updatedTankForLinks = null;

      const nextExtraIncomes = (prev.extraIncomes || []).map((item) => {
        if (item.id !== tankId || !Array.isArray(item.tankLogs)) return item;
        const nextLogs = item.tankLogs.filter((l) => l.id !== logId);
        const updatedDraft = {
          ...item,
          initialGrossAmount: 0,
          initialStreetCost: 0,
          tankLogs: nextLogs,
          updatedAt: nowIso
        };
        const bd = computeUberItemBreakdown(updatedDraft);
        updatedTankForLinks = {
          ...updatedDraft,
          grossAmount: bd.rawGross,
          extraStreetCost: bd.streetCost,
          maintenanceReserveAmount: bd.maintenanceReserve,
          amount: bd.lucroLivreSigned
        };
        return updatedTankForLinks;
      });

      let nextState = {
        ...prev,
        extraIncomes: nextExtraIncomes
      };
      if (updatedTankForLinks) {
        const syncedLinks = syncLinkedUberTransactions(nextState, updatedTankForLinks, nowIso);
        nextState = {
          ...nextState,
          transactions: syncedLinks.transactions,
          deletedIds: syncedLinks.deletedIds
        };
        const monthsToSync = new Set([targetYm, ...syncedLinks.affectedMonths]);
        monthsToSync.forEach((ym) => {
          nextState = {
            ...nextState,
            transactions: syncMonthIncomeAndTitheTransactions(nextState, ym)
          };
        });
        return nextState;
      }
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, targetYm)
      };
    });
    showToast('Item removido do tanque e lucro atualizado.');
  };

  const handleUpdateUberTankLog = (tankId, logId, updatedEntry) => {
    if (!tankId || !logId || !updatedEntry || Number(updatedEntry.amount) <= 0) return;
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const targetItem = (prev.extraIncomes || []).find((i) => i.id === tankId);
      if (!targetItem || !Array.isArray(targetItem.tankLogs)) return prev;
      const targetYm = targetItem.date ? targetItem.date.slice(0, 7) : prev.selectedMonth;
      let updatedTankForLinks = null;

      const nextExtraIncomes = (prev.extraIncomes || []).map((item) => {
        if (item.id !== tankId || !Array.isArray(item.tankLogs)) return item;
        const nextLogs = item.tankLogs.map((l) =>
          l.id === logId
            ? {
                ...l,
                date: updatedEntry.date || l.date,
                kind: updatedEntry.kind || l.kind,
                fruitId: updatedEntry.fruitId !== undefined ? updatedEntry.fruitId : l.fruitId,
                qtySold:
                  updatedEntry.qtySold !== undefined
                    ? Number(updatedEntry.qtySold) > 0
                      ? Number(updatedEntry.qtySold)
                      : 0
                    : l.qtySold,
                unit: updatedEntry.unit !== undefined ? updatedEntry.unit : l.unit,
                label: (updatedEntry.label || '').trim() || l.label,
                amount: Number(Number(updatedEntry.amount).toFixed(2)),
                ...(updatedEntry.kind === 'expense' || l.kind === 'expense'
                  ? {
                      paymentMethod:
                        updatedEntry.paymentMethod !== undefined
                          ? updatedEntry.paymentMethod
                          : l.paymentMethod || 'PIX',
                      cardId:
                        (updatedEntry.paymentMethod ?? l.paymentMethod) === 'Cartão de Crédito'
                          ? updatedEntry.cardId !== undefined
                            ? updatedEntry.cardId
                            : l.cardId || ''
                          : '',
                      linkToTransactions:
                        updatedEntry.linkToTransactions !== undefined
                          ? Boolean(updatedEntry.linkToTransactions)
                          : Boolean(l.linkToTransactions)
                    }
                  : {})
              }
            : l
        );
        const updatedDraft = {
          ...item,
          initialGrossAmount: 0,
          initialStreetCost: 0,
          tankLogs: nextLogs,
          updatedAt: nowIso
        };
        const bd = computeUberItemBreakdown(updatedDraft);
        updatedTankForLinks = {
          ...updatedDraft,
          fuelCost: bd.fuelCost,
          purchaseCost: item.type === 'fruits' ? bd.fuelCost : item.purchaseCost,
          grossAmount: bd.rawGross,
          extraStreetCost: bd.streetCost,
          maintenanceReserveAmount: bd.maintenanceReserve,
          amount: bd.lucroLivreSigned
        };
        return updatedTankForLinks;
      });

      let nextState = {
        ...prev,
        extraIncomes: nextExtraIncomes
      };
      if (updatedTankForLinks) {
        const syncedLinks = syncLinkedUberTransactions(nextState, updatedTankForLinks, nowIso);
        nextState = {
          ...nextState,
          transactions: syncedLinks.transactions,
          deletedIds: syncedLinks.deletedIds
        };
        const monthsToSync = new Set([targetYm, ...syncedLinks.affectedMonths]);
        monthsToSync.forEach((ym) => {
          nextState = {
            ...nextState,
            transactions: syncMonthIncomeAndTitheTransactions(nextState, ym)
          };
        });
        return nextState;
      }
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, targetYm)
      };
    });
    showToast('Lançamento do tanque atualizado e lucro recalculado! ✏️✨');
  };

  const handleToggleUberTankClosed = (tankId) => {
    const nowIso = new Date().toISOString();
    let closedNow = true;
    let targetType = 'uber';

    setState((prev) => {
      const targetItem = (prev.extraIncomes || []).find((i) => i.id === tankId);
      if (!targetItem) return prev;
      targetType = targetItem.type || 'uber';
      closedNow = !targetItem.tankClosed;
      const targetYm = targetItem.date ? targetItem.date.slice(0, 7) : prev.selectedMonth;

      const nextExtraIncomes = (prev.extraIncomes || []).map((item) => {
        if (item.id !== tankId) return item;
        const logDates = Array.isArray(item.tankLogs)
          ? item.tankLogs.map((l) => l?.date).filter(Boolean).sort()
          : [];
        const inferredClosedDate =
          item.closedDate ||
          (logDates.length > 0 ? logDates[logDates.length - 1] : nowIso.slice(0, 10));
        return {
          ...item,
          tankClosed: closedNow,
          status: closedNow ? 'received' : 'pending',
          ...(closedNow ? { closedDate: inferredClosedDate } : {}),
          updatedAt: nowIso
        };
      });

      const nextState = {
        ...prev,
        extraIncomes: nextExtraIncomes
      };
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, targetYm)
      };
    });

    showToast(
      closedNow
        ? targetType === 'fruits'
          ? 'Lote fechado! Dízimo, Oferta e Saldo Livre do mês atualizados! 🍓✅'
          : 'Tanque fechado! Dízimo, Oferta, Manutenção e Saldo Livre atualizados! 🚗✅'
        : 'Reaberto para apuração (retirado temporariamente do Saldo Livre).'
    );
  };

  const handleTransferUberMaintenanceToGoal = (ym, reserveAmount) => {
    const cleanAmt = Number(Number(reserveAmount || 0).toFixed(2));
    if (cleanAmt <= 0) return;
    const targetYm = ym || state.selectedMonth;

    setState((prev) => {
      const nowIso = new Date().toISOString();
      const existingGoal = (prev.goals || []).find((g) => {
        const t = (g.title || '').toLowerCase();
        return t.includes('manutenção') || t.includes('manutencao') || t.includes('uber') || t.includes('revisão');
      });

      let nextGoals;
      if (existingGoal) {
        nextGoals = (prev.goals || []).map((g) =>
          g.id === existingGoal.id
            ? {
                ...g,
                currentAmount: Number((Number(g.currentAmount || 0) + cleanAmt).toFixed(2)),
                updatedAt: nowIso
              }
            : g
        );
      } else {
        nextGoals = [
          ...(prev.goals || []),
          {
            id: `goal-uber-maint-${Date.now()}`,
            title: '🚗 Manutenção & Revisão (Uber)',
            category: 'Veículo & Manutenção',
            targetAmount: 2500,
            currentAmount: cleanAmt,
            deadline: `${targetYm.slice(0, 4)}-12-31`,
            updatedAt: nowIso
          }
        ];
      }

      const nextExtraIncomes = (prev.extraIncomes || []).map((item) => {
        if (
          item.type === 'uber' &&
          item.date &&
          item.date.startsWith(targetYm) &&
          Number(item.maintenanceReserveAmount || 0) > 0 &&
          !item.maintenanceTransferredToGoal
        ) {
          return {
            ...item,
            maintenanceTransferredToGoal: true,
            updatedAt: nowIso
          };
        }
        return item;
      });

      return {
        ...prev,
        goals: nextGoals,
        extraIncomes: nextExtraIncomes
      };
    });

    showToast(
      `Reserva de ${formatCurrency(cleanAmt)} guardada na Caixinha de Manutenção do Carro! 🚗🔧`
    );
  };

  const handleCarryFuelToNextMonth = (ym, weekLabel, carryAmount) => {
    const cleanCarry = Math.max(0, Number(carryAmount) || 0);
    if (cleanCarry <= 0) return;
    const nextYm = shiftYearMonth(ym, 1);
    setState((prev) => {
      const currFuelMap = { ...((prev.weeklyExtraFuelCosts || {})[ym] || {}) };
      const nextFuelMap = { ...((prev.weeklyExtraFuelCosts || {})[nextYm] || {}) };
      const currentWeekVal = Number(currFuelMap[weekLabel] || 0);
      currFuelMap[weekLabel] = Math.max(0, Number((currentWeekVal - cleanCarry).toFixed(2)));
      nextFuelMap['Semana 1'] = Number((Number(nextFuelMap['Semana 1'] || 0) + cleanCarry).toFixed(2));
      const nextState = {
        ...prev,
        weeklyExtraFuelCosts: {
          ...(prev.weeklyExtraFuelCosts || {}),
          [ym]: currFuelMap,
          [nextYm]: nextFuelMap
        }
      };
      const syncedCurr = syncMonthIncomeAndTitheTransactions(nextState, ym);
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions({ ...nextState, transactions: syncedCurr }, nextYm)
      };
    });
    showToast(`Saldo de ${formatCurrency(cleanCarry)} transferido para ${getMonthLabel(nextYm)}!`);
  };

  const handleImportStatementTransactions = (importedTxs, importedCommitments = []) => {
    if (!Array.isArray(importedTxs) || importedTxs.length === 0) return;
    const snap = createRestorePoint(
      state,
      `Antes de importar extrato (${importedTxs.length} itens)`
    );
    setState((prev) => ({
      ...prev,
      commitments:
        Array.isArray(importedCommitments) && importedCommitments.length > 0
          ? [...importedCommitments, ...(prev.commitments || [])]
          : prev.commitments,
      transactions: [...importedTxs, ...(prev.transactions || [])]
    }));
    const extraCommMsg =
      Array.isArray(importedCommitments) && importedCommitments.length > 0
        ? ` (+${importedCommitments.length} parcelamento(s) futuro(s))`
        : '';
    showToast(`${importedTxs.length} lançamento(s) importado(s)${extraCommMsg}! 📄`, {
      undoSnapshotId: snap?.id
    });
  };

  const handleSaveSharedAiConfig = (sharedCfg) => {
    setState((prev) => ({
      ...prev,
      couple: {
        ...prev.couple,
        sharedAiConfig: sharedCfg || null,
        updatedAt: new Date().toISOString()
      }
    }));
  };

  const handleApplyAiCommitPayload = (commitPayload, draftedCount = 1) => {
    if (!commitPayload) return;
    const {
      transactionsToAdd = [],
      commitmentsToAdd = [],
      extraIncomesToAdd = [],
      tankLogsToAdd = [],
      tanksToClose = [],
      txIdsToPay = [],
      txEditsToApply = [],
      txIdsToDelete = [],
      txIdsToFundCdi = [],
      goalDepositsToApply = [],
      learnedMemoryRules = null
    } = commitPayload;

    if (
      transactionsToAdd.length === 0 &&
      commitmentsToAdd.length === 0 &&
      extraIncomesToAdd.length === 0 &&
      tankLogsToAdd.length === 0 &&
      tanksToClose.length === 0 &&
      txIdsToPay.length === 0 &&
      txEditsToApply.length === 0 &&
      txIdsToDelete.length === 0 &&
      txIdsToFundCdi.length === 0 &&
      goalDepositsToApply.length === 0
    ) {
      return;
    }

    const snap = createRestorePoint(
      state,
      `Antes de lançar ${draftedCount} item(ns) via Assistente IA`
    );

    const nowIso = new Date().toISOString();

    setState((prev) => {
      let nextTransactions =
        transactionsToAdd.length > 0
          ? [...transactionsToAdd, ...(prev.transactions || [])]
          : [...(prev.transactions || [])];
      let nextExtraIncomes =
        extraIncomesToAdd.length > 0
          ? [...extraIncomesToAdd, ...(prev.extraIncomes || [])]
          : [...(prev.extraIncomes || [])];
      let nextGoals = [...(prev.goals || [])];
      let nextDeletedIds = { ...(prev.deletedIds || {}) };
      const affectedExtraYms = new Set(
        extraIncomesToAdd.map((i) => (i.date ? i.date.slice(0, 7) : prev.selectedMonth)).filter(Boolean)
      );

      // 1. Logs diretos em Tanques Uber ou Lotes Ceasa abertos
      if (tankLogsToAdd.length > 0) {
        tankLogsToAdd.forEach(({ targetTankId, logEntry }, idx) => {
          const cleanLog = {
            id: `tlog-ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
            date: logEntry.date || `${prev.selectedMonth}-05`,
            kind: logEntry.kind === 'expense' ? 'expense' : 'earning',
            fruitId: logEntry.fruitId || null,
            qtySold: Number(logEntry.qtySold) > 0 ? Number(logEntry.qtySold) : 0,
            unit: logEntry.unit || '',
            label: logEntry.label || (logEntry.kind === 'expense' ? '🍔 Merenda' : '🚗 Corridas'),
            amount: Number(Number(logEntry.amount || 0).toFixed(2)),
            ...(logEntry.kind === 'expense'
              ? {
                  paymentMethod: logEntry.paymentMethod || 'PIX',
                  cardId:
                    logEntry.paymentMethod === 'Cartão de Crédito' ? logEntry.cardId || '' : '',
                  linkToTransactions: Boolean(logEntry.linkToTransactions)
                }
              : {})
          };
          let updatedTankItem = null;
          nextExtraIncomes = nextExtraIncomes.map((item) => {
            if (item.id !== targetTankId) return item;
            if (item.date) affectedExtraYms.add(item.date.slice(0, 7));
            const existingLogs = Array.isArray(item.tankLogs) ? item.tankLogs : [];
            const updatedDraft = {
              ...item,
              initialGrossAmount: 0,
              initialStreetCost: 0,
              tankLogs: [...existingLogs, cleanLog],
              updatedAt: nowIso
            };
            const bd = computeUberItemBreakdown(updatedDraft);
            updatedTankItem = {
              ...updatedDraft,
              fuelCost: bd.fuelCost,
              purchaseCost: item.type === 'fruits' ? bd.fuelCost : item.purchaseCost,
              grossAmount: bd.rawGross,
              extraStreetCost: bd.streetCost,
              maintenanceReserveAmount: bd.maintenanceReserve,
              amount: bd.lucroLivreSigned
            };
            return updatedTankItem;
          });
          if (updatedTankItem && cleanLog.kind === 'expense' && cleanLog.linkToTransactions) {
            const syncedLinks = syncLinkedUberTransactions(
              { ...prev, transactions: nextTransactions, deletedIds: nextDeletedIds },
              updatedTankItem,
              nowIso
            );
            nextTransactions = syncedLinks.transactions;
            nextDeletedIds = syncedLinks.deletedIds;
            syncedLinks.affectedMonths.forEach((ym) => affectedMonths.add(ym));
          }
        });
      }

      // 1B. Fechar Tanques Uber ou Lotes Ceasa abertos (e opcionalmente guardar manutenção na Caixinha)
      if (tanksToClose.length > 0) {
        tanksToClose.forEach(({ targetTankId, transferMaintToGoal }) => {
          const targetItem = nextExtraIncomes.find((i) => i.id === targetTankId);
          if (!targetItem) return;
          if (targetItem.date) affectedExtraYms.add(targetItem.date.slice(0, 7));

          const bd = computeUberItemBreakdown(targetItem);
          const maintAmt =
            transferMaintToGoal &&
            targetItem.type === 'uber' &&
            !targetItem.maintenanceTransferredToGoal
              ? Number(bd.maintenanceReserve || 0)
              : 0;

          if (maintAmt > 0) {
            const existingGoal = nextGoals.find((g) => {
              const t = (g.title || '').toLowerCase();
              return (
                t.includes('manutenção') ||
                t.includes('manutencao') ||
                t.includes('uber') ||
                t.includes('revisão')
              );
            });
            if (existingGoal) {
              nextGoals = nextGoals.map((g) =>
                g.id === existingGoal.id
                  ? {
                      ...g,
                      currentAmount: Number((Number(g.currentAmount || 0) + maintAmt).toFixed(2)),
                      updatedAt: nowIso
                    }
                  : g
              );
            }
          }

          nextExtraIncomes = nextExtraIncomes.map((item) =>
            item.id === targetTankId
              ? {
                  ...item,
                  tankClosed: true,
                  status: 'received',
                  ...(maintAmt > 0 ? { maintenanceTransferredToGoal: true } : {}),
                  updatedAt: nowIso
                }
              : item
          );
        });
      }

      // 2. Dar baixa em contas pendentes existentes
      if (txIdsToPay.length > 0) {
        const payMap = new Map(txIdsToPay.map((p) => [p.txId, p.paidDate]));
        nextTransactions = nextTransactions.map((t) =>
          payMap.has(t.id)
            ? {
                ...t,
                status: 'paid',
                paidDate: payMap.get(t.id) || t.dueDate || `${prev.selectedMonth}-10`,
                updatedAt: nowIso
              }
            : t
        );
      }

      // 2B. Editar valor/status de lançamentos existentes
      if (txEditsToApply.length > 0) {
        const editMap = new Map(txEditsToApply.map((e) => [e.txId, e]));
        nextTransactions = nextTransactions.map((t) => {
          const ed = editMap.get(t.id);
          if (!ed) return t;
          return {
            ...t,
            ...(ed.amount > 0 ? { amount: ed.amount } : {}),
            ...(ed.status ? { status: ed.status } : {}),
            isCustomEdited: true,
            updatedAt: nowIso
          };
        });
      }

      // 2C. Excluir lançamentos existentes com registro em deletedIds
      if (txIdsToDelete.length > 0) {
        const delSet = new Set(txIdsToDelete.map((d) => d.txId));
        delSet.forEach((id) => {
          nextDeletedIds[id] = nowIso;
        });
        nextTransactions = nextTransactions.filter((t) => !delSet.has(t.id));
      }

      // 3. Separar compras existentes no CDI
      if (txIdsToFundCdi.length > 0) {
        const cdiSet = new Set(txIdsToFundCdi.map((c) => c.txId));
        nextTransactions = nextTransactions.map((t) =>
          cdiSet.has(t.id)
            ? {
                ...t,
                alreadyFundedInCdi: true,
                fundedMonth: t.fundedMonth || shiftYearMonth((t.dueDate || prev.selectedMonth).slice(0, 7), -1),
                updatedAt: nowIso
              }
            : t
        );
      }

      // 4. Aportes em Caixinhas / Metas
      if (goalDepositsToApply.length > 0) {
        goalDepositsToApply.forEach((dep, idx) => {
          const targetGoal = nextGoals.find((g) => g.id === dep.goalId);
          if (!targetGoal || dep.amount <= 0) return;
          nextGoals = nextGoals.map((g) =>
            g.id === dep.goalId
              ? {
                  ...g,
                  currentAmount: Number((Number(g.currentAmount || 0) + dep.amount).toFixed(2)),
                  updatedAt: nowIso
                }
              : g
          );
          if (dep.recordAsTransaction) {
            nextTransactions = [
              {
                id: `tx-goal-ai-${Date.now()}-${idx}`,
                title: `Aporte na Caixinha: ${targetGoal.title}`,
                type: 'expense',
                category: 'outros',
                amount: dep.amount,
                purchaseDate: `${prev.selectedMonth}-10`,
                dueDate: `${prev.selectedMonth}-10`,
                paidDate: `${prev.selectedMonth}-10`,
                status: 'paid',
                owner: 'joint',
                paidBy: dep.paidBy || 'partner1',
                paymentMethod: 'PIX',
                updatedAt: nowIso
              },
              ...nextTransactions
            ];
          }
        });
      }

      let nextState = {
        ...prev,
        deletedIds: nextDeletedIds,
        couple: learnedMemoryRules
          ? {
              ...prev.couple,
              aiMemoryRules: learnedMemoryRules,
              updatedAt: nowIso
            }
          : prev.couple,
        commitments:
          commitmentsToAdd.length > 0
            ? [...commitmentsToAdd, ...(prev.commitments || [])]
            : prev.commitments,
        extraIncomes: nextExtraIncomes,
        goals: nextGoals,
        transactions: nextTransactions
      };

      affectedExtraYms.forEach((ym) => {
        nextState = {
          ...nextState,
          transactions: syncMonthIncomeAndTitheTransactions(nextState, ym)
        };
      });

      return nextState;
    });

    showToast(
      `Assistente IA: ${draftedCount} ação(ões)/item(ns) aplicado(s) com sucesso! ✨`,
      { undoSnapshotId: snap?.id }
    );
  };

  const handleToggleTransactionCdiReserve = (txId) => {
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) => {
        if (t.id !== txId) return t;
        const nextFunded = !t.alreadyFundedInCdi;
        const txYm = (t.dueDate || prev.selectedMonth).slice(0, 7);
        return {
          ...t,
          alreadyFundedInCdi: nextFunded,
          fundedMonth: nextFunded ? t.fundedMonth || shiftYearMonth(txYm, -1) : '',
          updatedAt: new Date().toISOString()
        };
      })
    }));
    showToast('Reserva CDI da compra atualizada! 💰');
  };

  const handleFundAllCardInvoiceInCdi = (cardId, ym) => {
    const targetYm = ym || state.selectedMonth;
    const defaultFundedMonth = shiftYearMonth(targetYm, -1);
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) => {
        if (
          t.type === 'expense' &&
          t.cardId === cardId &&
          t.dueDate &&
          t.dueDate.startsWith(targetYm) &&
          !t.alreadyFundedInCdi
        ) {
          return {
            ...t,
            alreadyFundedInCdi: true,
            fundedMonth: defaultFundedMonth,
            updatedAt: new Date().toISOString()
          };
        }
        return t;
      })
    }));
    showToast('Fatura inteira marcada como já guardada no CDI! 💰✨');
  };

  const handleSaveCategory = (catData) => {
    const cleanName = (catData?.name || '').trim();
    if (!cleanName) return;
    const nowIso = new Date().toISOString();
    let createdOrEditedId = catData.id;

    setState((prev) => {
      const currentCats = getCategories(prev);
      if (catData.isNew || !catData.id) {
        const slug = cleanName
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');
        createdOrEditedId = `${slug || 'cat'}-${Date.now().toString().slice(-4)}`;
        const newCat = {
          id: createdOrEditedId,
          name: cleanName,
          icon: catData.icon || 'fa-tags',
          color: catData.color || '#3b82f6',
          updatedAt: nowIso
        };
        return {
          ...prev,
          categories: [...currentCats, newCat]
        };
      }
      return {
        ...prev,
        categories: currentCats.map((c) =>
          c.id === catData.id
            ? {
                ...c,
                name: cleanName,
                icon: catData.icon || c.icon,
                color: catData.color || c.color,
                updatedAt: nowIso
              }
            : c
        )
      };
    });

    if (createdOrEditedId && txModal.open) {
      setTxForm((prev) => ({ ...prev, category: createdOrEditedId }));
    }
    showToast(catData.isNew ? `Categoria "${cleanName}" criada! 🏷️` : `Categoria "${cleanName}" atualizada! ✏️`);
  };

  const handleDeleteCategory = (catId) => {
    if (!catId || catId === 'dizimo' || catId === 'outros') return;
    const currentCats = getCategories(state);
    const target = currentCats.find((c) => c.id === catId);
    if (
      target &&
      !window.confirm(
        `Deseja remover a categoria "${target.name}"? Os lançamentos dela passarão para "Outros Gastos".`
      )
    ) {
      return;
    }

    const snap = createRestorePoint(state, `Antes de remover categoria "${target?.name || ''}"`);
    setState((prev) => ({
      ...prev,
      categories: getCategories(prev).filter((c) => c.id !== catId),
      deletedIds: { ...(prev.deletedIds || {}), [catId]: new Date().toISOString() },
      transactions: (prev.transactions || []).map((t) =>
        t.category === catId ? { ...t, category: 'outros' } : t
      ),
      commitments: (prev.commitments || []).map((c) =>
        c.category === catId ? { ...c, category: 'outros' } : c
      )
    }));
    showToast('Categoria removida.', { undoSnapshotId: snap?.id });
  };

  const handleAddCommitment = (newCommData) => {
    const commId = `comm-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const { generatedInstallments, ...commRecord } = newCommData;

    const newCommitment = {
      id: commId,
      ...commRecord,
      updatedAt: nowIso
    };

    const newTransactions = (generatedInstallments || []).map((inst) => ({
      id: `tx-${commId}-${inst.number}`,
      commitmentId: commId,
      title:
        inst.number === 0
          ? `${commRecord.title} (Entrada)`
          : commRecord.title,
      type: 'expense',
      category: commRecord.category,
      amount: inst.amount,
      purchaseDate: commRecord.purchaseDate || commRecord.startDate || inst.dueDate,
      dueDate: inst.dueDate,
      paidDate: inst.number === 0 ? inst.dueDate : '',
      status: inst.number === 0 ? 'paid' : 'pending',
      owner: commRecord.owner,
      paidBy: commRecord.paidBy,
      paymentMethod:
        inst.number === 0
          ? commRecord.downPaymentMethod || 'PIX'
          : commRecord.paymentMethod,
      cardId:
        inst.number === 0
          ? ''
          : commRecord.paymentMethod === 'Cartão de Crédito'
            ? commRecord.cardId
            : '',
      installmentNumber: inst.number,
      totalInstallments: commRecord.installmentsCount,
      updatedAt: nowIso
    }));

    setState((prev) => ({
      ...prev,
      commitments: [newCommitment, ...prev.commitments],
      transactions: [...prev.transactions, ...newTransactions]
    }));

    showToast(
      `Compromisso "${commRecord.title}" salvo com ${newTransactions.length} lançamentos gerados!`
    );
  };

  const handleDeleteCommitment = (commId) => {
    const targetComm = state.commitments.find((c) => c.id === commId);
    if (
      targetComm &&
      !window.confirm(
        `Deseja realmente excluir o compromisso "${targetComm.title}" e todas as suas parcelas vinculadas?`
      )
    ) {
      return;
    }

    const snap = createRestorePoint(
      state,
      `Antes de excluir contrato "${targetComm?.title || ''}"`
    );

    setState((prev) => {
      const nowIso = new Date().toISOString();
      const nextDeletedIds = { ...(prev.deletedIds || {}), [commId]: nowIso };
      prev.transactions.forEach((t) => {
        if (t.commitmentId === commId) {
          nextDeletedIds[t.id] = nowIso;
        }
      });
      return {
        ...prev,
        deletedIds: nextDeletedIds,
        commitments: prev.commitments.filter((c) => c.id !== commId),
        transactions: prev.transactions.filter((t) => t.commitmentId !== commId)
      };
    });
    showToast('Parcelamento e parcelas vinculadas excluídos.', {
      undoSnapshotId: snap?.id
    });
  };

  const handleUpdateCommitment = (commId, updates) => {
    setState((prev) => {
      const existingComm = prev.commitments.find((c) => c.id === commId);
      const targetCard =
        updates.paymentMethod === 'Cartão de Crédito'
          ? prev.cards.find((c) => c.id === updates.cardId)
          : null;
      const effectiveCardId =
        updates.paymentMethod === 'Cartão de Crédito' ? updates.cardId || '' : '';

      const isIndefinite = updates.installmentsCount === 'indefinite';
      const effectiveType = isIndefinite ? 'recurring' : updates.type || existingComm?.type || 'installment';

      const otherTransactions = prev.transactions.filter((t) => t.commitmentId !== commId);
      const commTransactions = prev.transactions
        .filter((t) => t.commitmentId === commId)
        .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

      const preservedTxs = commTransactions
        .filter((t) => t.installmentNumber === 0 || t.status === 'paid')
        .map((t) => ({
          ...t,
          title: t.installmentNumber === 0 ? `${updates.title} (Entrada)` : updates.title,
          category: updates.category,
          owner: updates.owner,
          purchaseDate: updates.purchaseDate || t.purchaseDate || existingComm?.purchaseDate || t.dueDate
        }));

      const paidRegularCount = preservedTxs.filter((t) => t.installmentNumber > 0).length;
      const existingPendingTxs = commTransactions.filter(
        (t) => t.installmentNumber !== 0 && t.status === 'pending'
      );

      const pendingAmounts = existingPendingTxs
        .map((t) => Number(t.amount || 0))
        .filter((v) => v > 0);
      const minPendingAmount =
        pendingAmounts.length > 0 ? Math.min(...pendingAmounts) : 0;

      const fallbackAmount =
        minPendingAmount ||
        existingComm?.monthlyAmount ||
        existingComm?.totalAmount ||
        0;
      const monthlyVal =
        updates.pendingInstallmentAmount !== undefined &&
        Number(updates.pendingInstallmentAmount) > 0
          ? Number(updates.pendingInstallmentAmount)
          : Number(fallbackAmount);

      const targetTotalCount = isIndefinite
        ? paidRegularCount + 1
        : Math.max(
            paidRegularCount,
            parseInt(updates.installmentsCount, 10) ||
              paidRegularCount + existingPendingTxs.length ||
              1
          );
      const pendingToGenerate = Math.max(0, targetTotalCount - paidRegularCount);

      const baseFirstPendingDate =
        updates.firstPendingDate ||
        existingPendingTxs[0]?.dueDate ||
        existingComm?.startDate ||
        buildSafeDueDate(prev.selectedMonth, targetCard?.dueDay || 15);

      const nowIso = new Date().toISOString();
      const rebuiltPendingTxs = Array.from({ length: pendingToGenerate }, (_, idx) => {
        const instNum = paidRegularCount + idx + 1;
        const prevPending = existingPendingTxs[idx];
        const dueDate = addMonthsToDate(baseFirstPendingDate, idx);
        return {
          id: prevPending?.id || `tx-${commId}-${instNum}-${Date.now()}`,
          commitmentId: commId,
          title: updates.title,
          type: 'expense',
          category: updates.category,
          amount: monthlyVal,
          purchaseDate:
            updates.purchaseDate ||
            prevPending?.purchaseDate ||
            existingComm?.purchaseDate ||
            existingComm?.startDate ||
            dueDate,
          dueDate,
          paidDate: '',
          status: 'pending',
          owner: updates.owner,
          paidBy: updates.paidBy,
          paymentMethod: updates.paymentMethod,
          cardId: effectiveCardId,
          installmentNumber: instNum,
          totalInstallments: isIndefinite ? undefined : targetTotalCount,
          isIndefiniteRecurrence: isIndefinite,
          alreadyFundedInCdi: Boolean(prevPending?.alreadyFundedInCdi),
          fundedMonth: prevPending?.fundedMonth || '',
          updatedAt: nowIso
        };
      });

      const allCommTxs = [
        ...preservedTxs.map((t) =>
          t.installmentNumber > 0
            ? { ...t, totalInstallments: isIndefinite ? undefined : targetTotalCount }
            : t
        ),
        ...rebuiltPendingTxs
      ];

      const newTotalAmount = Number(
        allCommTxs.reduce((acc, t) => acc + Number(t.amount || 0), 0).toFixed(2)
      );
      const newEndDate = isIndefinite
        ? null
        : allCommTxs.length > 0
        ? allCommTxs[allCommTxs.length - 1].dueDate
        : undefined;
      const dueDay = Number((baseFirstPendingDate || '').split('-')[2]) || targetCard?.dueDay || 15;

      const nextDeletedIds = { ...(prev.deletedIds || {}) };
      const keptTxIds = new Set(allCommTxs.map((t) => t.id));
      commTransactions.forEach((t) => {
        if (!keptTxIds.has(t.id)) {
          nextDeletedIds[t.id] = nowIso;
        }
      });

      const updatedCommitments = prev.commitments.map((c) =>
        c.id === commId
          ? {
              ...c,
              title: updates.title,
              type: effectiveType,
              isIndefinite,
              active: true,
              installmentsCount: isIndefinite ? 1 : targetTotalCount,
              monthlyAmount: monthlyVal,
              dueDay,
              category: updates.category,
              owner: updates.owner,
              paidBy: updates.paidBy,
              paymentMethod: updates.paymentMethod,
              cardId: effectiveCardId,
              notes: updates.notes ?? c.notes,
              purchaseDate: updates.purchaseDate || c.purchaseDate || c.startDate,
              totalAmount: isIndefinite ? monthlyVal : newTotalAmount,
              endDate: newEndDate,
              updatedAt: nowIso
            }
          : c
      );

      const nextState = {
        ...prev,
        deletedIds: nextDeletedIds,
        commitments: updatedCommitments,
        transactions: [...otherTransactions, ...allCommTxs]
      };
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, prev.selectedMonth)
      };
    });

    showToast(`Contrato "${updates.title}" atualizado com sucesso! ✏️`);
  };

  const handleAnticipateInstallments = (
    commId,
    txIdsToAnticipate = [],
    discountAmount = 0,
    markAsPaid = true
  ) => {
    if (!commId || !Array.isArray(txIdsToAnticipate) || txIdsToAnticipate.length === 0) return;

    const cleanDiscount = Math.max(0, Number(discountAmount) || 0);
    const idSet = new Set(txIdsToAnticipate);

    setState((prev) => {
      const targetYm = prev.selectedMonth;
      const targetTxs = prev.transactions.filter(
        (t) => t.commitmentId === commId && idSet.has(t.id) && t.status === 'pending'
      );
      if (targetTxs.length === 0) return prev;

      const count = targetTxs.length;
      const baseDiscountPerTx =
        count > 0 ? Math.floor((cleanDiscount / count) * 100) / 100 : 0;
      let discountDistributedSoFar = 0;

      const discountMap = {};
      targetTxs.forEach((t, idx) => {
        const isLast = idx === count - 1;
        const disc = isLast
          ? Number((cleanDiscount - discountDistributedSoFar).toFixed(2))
          : baseDiscountPerTx;
        discountDistributedSoFar += disc;
        discountMap[t.id] = disc;
      });

      const updatedTransactions = prev.transactions.map((t) => {
        if (!idSet.has(t.id) || t.commitmentId !== commId || t.status !== 'pending') {
          return t;
        }
        const cardObj = prev.cards.find((c) => c.id === t.cardId);
        const dayToUse = cardObj?.dueDay || Number(t.dueDate?.slice(8, 10)) || 15;
        const newDueDate = buildSafeDueDate(targetYm, dayToUse);
        const disc = discountMap[t.id] || 0;
        const newAmount = Math.max(0.01, Number((Number(t.amount || 0) - disc).toFixed(2)));
        const suffix = t.title.includes('(Antecipada)') ? '' : ' (Antecipada)';

        return {
          ...t,
          title: `${t.title}${suffix}`,
          amount: newAmount,
          dueDate: newDueDate,
          status: markAsPaid ? 'paid' : 'pending',
          paidDate: markAsPaid ? newDueDate : ''
        };
      });

      const linkedAfter = updatedTransactions
        .filter((t) => t.commitmentId === commId)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      const newTotalAmount = Number(
        linkedAfter.reduce((acc, t) => acc + Number(t.amount || 0), 0).toFixed(2)
      );
      const newEndDate =
        linkedAfter.length > 0 ? linkedAfter[linkedAfter.length - 1].dueDate : undefined;

      const updatedCommitments = prev.commitments.map((c) =>
        c.id === commId
          ? {
              ...c,
              totalAmount: newTotalAmount,
              endDate: newEndDate || c.endDate
            }
          : c
      );

      return {
        ...prev,
        commitments: updatedCommitments,
        transactions: updatedTransactions
      };
    });

    showToast(
      cleanDiscount > 0
        ? `${txIdsToAnticipate.length} parcela(s) antecipada(s) com economia de ${formatCurrency(
            cleanDiscount
          )}! ⚡🎉`
        : `${txIdsToAnticipate.length} parcela(s) antecipada(s) para ${getMonthLabel(
            state.selectedMonth
          )}! ⚡`
    );
  };

  const handleAddCard = (cardData) => {
    const newCard = {
      id: `card-${Date.now()}`,
      ...cardData
    };
    setState((prev) => ({
      ...prev,
      cards: [...prev.cards, newCard]
    }));
    showToast(`Cartão ${cardData.name} adicionado!`);
  };

  const handleUpdateCard = (cardId, updatedCardData) => {
    const dueDayNum = Number(updatedCardData.dueDay) || 15;
    const newPaidBy =
      updatedCardData.owner === 'partner2'
        ? 'partner2'
        : updatedCardData.owner === 'partner1'
          ? 'partner1'
          : null;

    setState((prev) => {
      const updatedCards = prev.cards.map((c) =>
        c.id === cardId ? { ...c, ...updatedCardData } : c
      );

      const updatedTransactions = prev.transactions.map((t) => {
        if (t.cardId === cardId && t.status === 'pending' && t.dueDate) {
          const ym = t.dueDate.slice(0, 7);
          return {
            ...t,
            dueDate: buildSafeDueDate(ym, dueDayNum),
            paidBy: newPaidBy || t.paidBy
          };
        }
        return t;
      });

      const updatedCommitments = prev.commitments.map((comm) => {
        if (comm.cardId === cardId) {
          const linked = updatedTransactions
            .filter((t) => t.commitmentId === comm.id)
            .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

          const newEndDate =
            linked.length > 0
              ? linked[linked.length - 1].dueDate
              : comm.endDate
                ? buildSafeDueDate(comm.endDate.slice(0, 7), dueDayNum)
                : comm.endDate;

          const newStartDate = comm.startDate
            ? buildSafeDueDate(comm.startDate.slice(0, 7), dueDayNum)
            : comm.startDate;

          return {
            ...comm,
            startDate: newStartDate,
            endDate: newEndDate,
            paidBy: newPaidBy || comm.paidBy
          };
        }
        return comm;
      });

      return {
        ...prev,
        cards: updatedCards,
        transactions: updatedTransactions,
        commitments: updatedCommitments
      };
    });
    showToast(`Cartão e datas de vencimento da fatura (dia ${dueDayNum}) atualizados!`);
  };

  const handleDeleteCard = (cardId) => {
    const target = state.cards.find((c) => c.id === cardId);
    const snap = createRestorePoint(state, `Antes de remover cartão "${target?.name || ''}"`);
    setState((prev) => {
      const nowIso = new Date().toISOString();
      const remainingCards = prev.cards.filter((c) => c.id !== cardId);
      const fallbackCard = remainingCards[0] || null;

      const updatedTransactions = prev.transactions.map((t) => {
        if (t.cardId === cardId) {
          return {
            ...t,
            cardId: fallbackCard ? fallbackCard.id : '',
            paymentMethod: fallbackCard ? 'Cartão de Crédito' : 'Outros (Cartão Removido)',
            updatedAt: nowIso
          };
        }
        return t;
      });

      const updatedCommitments = prev.commitments.map((c) => {
        if (c.cardId === cardId) {
          return {
            ...c,
            cardId: fallbackCard ? fallbackCard.id : '',
            paymentMethod: fallbackCard ? 'Cartão de Crédito' : 'Outros (Cartão Removido)',
            updatedAt: nowIso
          };
        }
        return c;
      });

      return {
        ...prev,
        deletedIds: { ...(prev.deletedIds || {}), [cardId]: nowIso },
        cards: remainingCards,
        transactions: updatedTransactions,
        commitments: updatedCommitments
      };
    });
    showToast('Cartão removido e lançamentos atualizados.', { undoSnapshotId: snap?.id });
  };

  const handlePayFullCardInvoice = (cardId, yearMonth) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) =>
        t.cardId === cardId &&
        t.dueDate &&
        t.dueDate.startsWith(yearMonth) &&
        t.status === 'pending'
          ? {
              ...t,
              status: 'paid',
              paidDate: t.dueDate || `${yearMonth}-15`,
              updatedAt: nowIso
            }
          : t
      )
    }));
    showToast('Fatura do cartão marcada como paga neste mês! 💳');
  };

  const handleAddGoal = (goalData) => {
    const newGoal = {
      id: `goal-${Date.now()}`,
      ...goalData,
      updatedAt: new Date().toISOString()
    };
    setState((prev) => ({
      ...prev,
      goals: [...prev.goals, newGoal]
    }));
    showToast('Nova Caixinha / Meta criada!');
  };

  const handleDepositGoal = (goalId, depositVal, recordAsTransaction = false, paidBy = 'partner1') => {
    setState((prev) => {
      const targetGoal = prev.goals.find((g) => g.id === goalId);
      const updatedGoals = prev.goals.map((g) =>
        g.id === goalId
          ? { ...g, currentAmount: Number(g.currentAmount || 0) + depositVal }
          : g
      );

      let updatedTransactions = prev.transactions;
      if (recordAsTransaction && targetGoal) {
        const gCat = `${targetGoal.category || ''} ${targetGoal.title || ''}`.toLowerCase();
        let txCategory = 'outros';
        if (gCat.includes('viag') || gCat.includes('sonho') || gCat.includes('férias') || gCat.includes('praia')) {
          txCategory = 'viagens';
        } else if (/\bcasa\b/i.test(gCat) || gCat.includes('reforma') || gCat.includes('móv') || gCat.includes('eletro') || gCat.includes('sofá')) {
          txCategory = 'eletro';
        } else if (gCat.includes('veículo') || gCat.includes('carro') || gCat.includes('moto') || gCat.includes('ipva') || gCat.includes('manuten')) {
          txCategory = 'transporte';
        }

        const depositTx = {
          id: `tx-goal-${Date.now()}`,
          title: `Aporte na Caixinha: ${targetGoal.title}`,
          type: 'expense',
          category: txCategory,
          amount: depositVal,
          dueDate: `${prev.selectedMonth}-10`,
          paidDate: `${prev.selectedMonth}-10`,
          status: 'paid',
          owner: 'joint',
          paidBy: paidBy || 'partner1',
          paymentMethod: 'PIX'
        };
        updatedTransactions = [...prev.transactions, depositTx];
      }

      return {
        ...prev,
        goals: updatedGoals,
        transactions: updatedTransactions
      };
    });
    showToast(
      recordAsTransaction
        ? `Aporte de ${formatCurrency(depositVal)} guardado na Caixinha e registrado no mês! 🎉`
        : `Aporte de ${formatCurrency(depositVal)} guardado na Caixinha! 🎉`
    );
  };

  const handleDeleteGoal = (goalId) => {
    const target = state.goals.find((g) => g.id === goalId);
    const snap = createRestorePoint(state, `Antes de remover meta "${target?.title || ''}"`);
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      deletedIds: { ...(prev.deletedIds || {}), [goalId]: nowIso },
      goals: prev.goals.filter((g) => g.id !== goalId)
    }));
    showToast('Meta removida.', { undoSnapshotId: snap?.id });
  };

  const handleUpdateGoal = (goalId, updatedGoalData) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      goals: prev.goals.map((g) =>
        g.id === goalId ? { ...g, ...updatedGoalData, updatedAt: nowIso } : g
      )
    }));
    showToast(`Meta "${updatedGoalData.title || 'Caixinha'}" atualizada com sucesso! ✨`);
  };

  const effectiveIncome = getEffectiveMonthIncome(state, state.selectedMonth);

  const [monthIncomeForm, setMonthIncomeForm] = useState({
    partner1Income: '',
    partner2Income: '',
    donationAmount: ''
  });

  const openMonthIncomeModal = () => {
    setMonthIncomeForm({
      partner1Income: effectiveIncome.partner1Income,
      partner2Income: effectiveIncome.partner2Income,
      donationAmount: effectiveIncome.donationAmount
    });
    setIsMonthIncomeModalOpen(true);
  };

  const handleSaveMonthIncome = (e) => {
    e.preventDefault();
    const p1Sal = Number(monthIncomeForm.partner1Income) || 0;
    const p2Sal = Number(monthIncomeForm.partner2Income) || 0;
    const don = Number(monthIncomeForm.donationAmount) || 0;
    const ym = state.selectedMonth;
    const nowIso = new Date().toISOString();

    setState((prev) => {
      const updatedMonthlyIncomes = {
        ...(prev.monthlyIncomes || {}),
        [ym]: {
          partner1Income: p1Sal,
          partner2Income: p2Sal,
          donationAmount: don,
          updatedAt: nowIso
        }
      };

      const nextState = {
        ...prev,
        monthlyIncomes: updatedMonthlyIncomes
      };

      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, ym)
      };
    });

    setIsMonthIncomeModalOpen(false);
    showToast(`Renda de ${getMonthLabel(ym)} salva com sucesso! 💰`);
  };

  const handleToggleChecklist = (chkId) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      checklist: prev.checklist.map((c) =>
        c.id === chkId ? { ...c, done: !c.done, updatedAt: nowIso } : c
      )
    }));
  };

  const handleAddChecklistItem = (group, title) => {
    const newItem = {
      id: `chk-${Date.now()}`,
      group,
      title,
      deadlineLabel: 'Mensal',
      done: false,
      updatedAt: new Date().toISOString()
    };
    setState((prev) => ({
      ...prev,
      checklist: [...prev.checklist, newItem]
    }));
  };

  const handleDeleteChecklistItem = (chkId) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      deletedIds: { ...(prev.deletedIds || {}), [chkId]: nowIso },
      checklist: prev.checklist.filter((c) => c.id !== chkId)
    }));
  };

  const handleResetChecklist = () => {
    setState((prev) => ({
      ...prev,
      checklist: (prev.checklist || []).map((c) => ({ ...c, done: false }))
    }));
    showToast('Checklist reiniciado para a nova rotina mensal! ✨');
  };

  const handleSettleMonthSplit = (yearMonth, settlementPayload) => {
    const ym = yearMonth || state.selectedMonth;
    const todayIso = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();

    setState((prev) => {
      const updatedSettlements = {
        ...(prev.monthlySettlements || {}),
        [ym]: {
          settled: true,
          settledAt: todayIso,
          ...settlementPayload,
          updatedAt: nowIso
        }
      };

      const updatedChecklist = (prev.checklist || []).map((item) => {
        const lower = (item.title || '').toLowerCase();
        if (lower.includes('acerto') || lower.includes('fechamento') || item.id === 'chk-6' || item.id === 'chk-8') {
          return { ...item, done: true };
        }
        return item;
      });

      return {
        ...prev,
        monthlySettlements: updatedSettlements,
        checklist: updatedChecklist
      };
    });

    showToast(`Acerto do casal de ${getMonthLabel(ym)} confirmado e marcado no Checklist! 🤝✨`);
  };

  const handleReopenMonthSplit = (yearMonth) => {
    const ym = yearMonth || state.selectedMonth;
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const nextSettlements = { ...(prev.monthlySettlements || {}) };
      delete nextSettlements[ym];

      const updatedChecklist = (prev.checklist || []).map((item) => {
        const lower = (item.title || '').toLowerCase();
        if (lower.includes('acerto') || lower.includes('fechamento') || item.id === 'chk-6' || item.id === 'chk-8') {
          return { ...item, done: false, updatedAt: nowIso };
        }
        return item;
      });

      return {
        ...prev,
        deletedIds: { ...(prev.deletedIds || {}), [`settlement:${ym}`]: nowIso },
        monthlySettlements: nextSettlements,
        checklist: updatedChecklist
      };
    });
    showToast(`Acerto de ${getMonthLabel(ym)} reaberto para ajustes.`);
  };

  const handleUpdateCoupleSettings = (updates) => {
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const ym = prev.selectedMonth;
      const hasIncomeOrDonationUpdate =
        updates.partner1Income !== undefined ||
        updates.partner2Income !== undefined ||
        updates.donationAmount !== undefined;

      const updatedMonthlyIncomes =
        hasIncomeOrDonationUpdate && prev.monthlyIncomes?.[ym]
          ? {
              ...prev.monthlyIncomes,
              [ym]: {
                ...prev.monthlyIncomes[ym],
                ...(updates.partner1Income !== undefined
                  ? { partner1Income: Number(updates.partner1Income) }
                  : {}),
                ...(updates.partner2Income !== undefined
                  ? { partner2Income: Number(updates.partner2Income) }
                  : {}),
                ...(updates.donationAmount !== undefined
                  ? { donationAmount: Number(updates.donationAmount) }
                  : {}),
                updatedAt: nowIso
              }
            }
          : prev.monthlyIncomes;

      const nextState = {
        ...prev,
        couple: {
          ...prev.couple,
          ...updates,
          updatedAt: nowIso
        },
        monthlyIncomes: updatedMonthlyIncomes
      };
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, ym)
      };
    });
    showToast('Configurações de Wesley & Beatriz atualizadas!');
  };

  const handleUpdateCategoryBudgets = (newBudgets) => {
    setState((prev) => ({
      ...prev,
      categoryBudgets: newBudgets
    }));
    showToast('Tetos de orçamento por categoria salvos!');
  };

  const handleExportBackup = () => {
    const json = JSON.stringify(state, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `finanpro_backup_${state.selectedMonth}.json`;
    a.click();
    showToast('Backup JSON exportado com sucesso!');
  };

  const handleImportBackup = (parsedState, options = {}) => {
    try {
      if (!parsedState || typeof parsedState !== 'object') {
        alert('Arquivo de backup inválido.');
        return;
      }

      const snap = createRestorePoint(state, 'Antes de importar arquivo de Backup (.json)');

      const mapCardId = (cid) => {
        if (!cid) return '';
        if (cid === 'card-2') return 'card-inter';
        if (cid === 'card-1' || cid === 'card-3') return 'card-nubank';
        return cid;
      };

      const importIso = new Date().toISOString();
      const stampArrayUpdatedAt = (arr, fallback) =>
        (Array.isArray(arr) ? arr : fallback).map((item) =>
          item && typeof item === 'object' ? { ...item, updatedAt: importIso } : item
        );
      const stampMapUpdatedAt = (obj) => {
        if (!obj || typeof obj !== 'object') return {};
        return Object.fromEntries(
          Object.entries(obj).map(([k, v]) => [
            k,
            v && typeof v === 'object' ? { ...v, updatedAt: importIso } : v
          ])
        );
      };

      const sanitizedCards = stampArrayUpdatedAt(parsedState.cards, INITIAL_STATE.cards);

      const sanitizedTransactions = Array.isArray(parsedState.transactions)
        ? parsedState.transactions.map((t) => ({
            ...t,
            cardId: mapCardId(t.cardId),
            updatedAt: importIso
          }))
        : stampArrayUpdatedAt(INITIAL_STATE.transactions, []);

      const sanitizedCommitments = Array.isArray(parsedState.commitments)
        ? parsedState.commitments.map((c) => ({
            ...c,
            cardId: mapCardId(c.cardId),
            updatedAt: importIso
          }))
        : stampArrayUpdatedAt(INITIAL_STATE.commitments, []);

      const importedBase = sanitizeAndRepairCommitmentsState({
        ...INITIAL_STATE,
        ...parsedState,
        version: parsedState.version || '2.0.0',
        cards: sanitizedCards,
        transactions: sanitizedTransactions,
        commitments: sanitizedCommitments,
        extraIncomes: stampArrayUpdatedAt(parsedState.extraIncomes, INITIAL_STATE.extraIncomes || []),
        goals: stampArrayUpdatedAt(parsedState.goals, INITIAL_STATE.goals || []),
        checklist: stampArrayUpdatedAt(parsedState.checklist, INITIAL_STATE.checklist || []),
        savedStudents: stampArrayUpdatedAt(parsedState.savedStudents, INITIAL_STATE.savedStudents || []),
        categories: stampArrayUpdatedAt(parsedState.categories, INITIAL_STATE.categories || []),
        monthlyIncomes: stampMapUpdatedAt(parsedState.monthlyIncomes),
        monthlySettlements: stampMapUpdatedAt(parsedState.monthlySettlements),
        couple: {
          ...INITIAL_STATE.couple,
          ...(parsedState.couple || {}),
          updatedAt: importIso
        }
      });

      const syncedState = {
        ...importedBase,
        transactions: syncMonthIncomeAndTitheTransactions(
          importedBase,
          importedBase.selectedMonth || '2026-11'
        )
      };

      setState(syncedState);
      if (!options.silentToast) {
        showToast('Backup JSON restaurado com sucesso! ✨', {
          undoSnapshotId: snap?.id
        });
      }
    } catch (err) {
      console.error('Erro na importação de backup:', err);
      alert('Falha ao processar arquivo de backup.');
    }
  };

  const handleResetToDemo = () => {
    if (
      window.confirm(
        'Tem certeza de que deseja restaurar os dados de demonstração? Todas as suas alterações atuais serão substituídas pelo modelo inicial.'
      )
    ) {
      const snap = createRestorePoint(state, 'Antes de restaurar dados de demonstração');
      setState({
        ...INITIAL_STATE,
        transactions: syncMonthIncomeAndTitheTransactions(
          INITIAL_STATE,
          INITIAL_STATE.selectedMonth || '2026-11'
        )
      });
      showToast('Dados de demonstração restaurados!', { undoSnapshotId: snap?.id });
    }
  };

  const handleClearAllData = () => {
    if (
      window.confirm(
        'Atenção: deseja zerar TODOS os dados financeiros (lançamentos, parcelamentos, cartões, metas, rendas extras e salários)?\n\nUm ponto de restauração local será salvo automaticamente caso precise desfazer.'
      )
    ) {
      const snap = createRestorePoint(state, 'Antes de zerar todos os dados');
      setState((prev) => {
        const clearedState = {
          ...prev,
          couple: {
            ...prev.couple,
            partner1Income: 0,
            partner2Income: 0,
            donationAmount: 0,
            monthlySavingsTarget: 0
          },
          monthlyIncomes: {},
          monthlySettlements: {},
          extraIncomes: [],
          weeklyExtraFuelCosts: {},
          savedStudents: [],
          deletedIds: {},
          clearedAt: new Date().toISOString(),
          transactions: [],
          commitments: [],
          cards: [],
          goals: [],
          checklist: (prev.checklist || INITIAL_STATE.checklist).map((item) => ({
            ...item,
            done: false
          }))
        };
        return {
          ...clearedState,
          transactions: syncMonthIncomeAndTitheTransactions(
            clearedState,
            clearedState.selectedMonth || '2026-11'
          )
        };
      });
      showToast('Sistema zerado! Pronto para registrar seus gastos reais.', {
        undoSnapshotId: snap?.id
      });
    }
  };

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: 'fa-chart-line' },
    { id: 'extra-income', label: 'Renda Extra & Negócios', icon: 'fa-sack-dollar' },
    { id: 'commitments', label: 'Parcelados & Fixas', icon: 'fa-file-invoice-dollar' },
    { id: 'transactions', label: 'Lançamentos & Mês', icon: 'fa-calendar-check' },
    { id: 'cards', label: 'Cartões & Faturas', icon: 'fa-credit-card' },
    { id: 'goals', label: 'Metas & Checklist', icon: 'fa-piggy-bank' },
    { id: 'couple', label: 'Divisão do Casal', icon: 'fa-scale-balanced' },
    { id: 'settings', label: 'Configurações', icon: 'fa-gear' }
  ];

  const isSecondaryMobileRoute = ['cards', 'couple', 'goals', 'settings'].includes(activeRoute);

  const handleSelectRoute = (routeId) => {
    setActiveRoute(routeId);
    setMobileMoreOpen(false);
    setMobileQuickAddOpen(false);
    setFabOpen(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div
      className={`app-shell ${isForcedMobileLayout ? 'force-mobile-layout' : ''} ${
        !pwaEnv.isMobileDevice && layoutPref === 'mobile' ? 'desktop-mobile-preview' : ''
      }`}
    >
      {/* BARRA SUPERIOR COMPACTA EXCLUSIVA PARA CELULAR (ANDROID & iOS) */}
      <header className="mobile-top-header no-print">
        <div className="mobile-brand" onClick={() => handleSelectRoute('dashboard')}>
          <div className="mobile-brand-icon">
            <i className="fa-solid fa-wallet"></i>
          </div>
          <strong>FinanPro!</strong>
        </div>

        <div className="mobile-month-switcher">
          <button
            type="button"
            className="mobile-month-btn"
            aria-label="Mês anterior"
            onClick={() => handleNavigateMonth(-1)}
          >
            <i className="fa-solid fa-chevron-left"></i>
          </button>
          <span className="mobile-month-label">{getMonthLabel(state.selectedMonth)}</span>
          <button
            type="button"
            className="mobile-month-btn"
            aria-label="Próximo mês"
            onClick={() => handleNavigateMonth(1)}
          >
            <i className="fa-solid fa-chevron-right"></i>
          </button>
        </div>

        <div className="mobile-top-actions">
          <button
            type="button"
            className="mobile-icon-action"
            title="Assistente IA (Enviar Print, Foto ou PDF)"
            aria-label="Assistente IA"
            onClick={() => setIsAiAssistantOpen(true)}
          >
            <i className="fa-solid fa-wand-magic-sparkles text-emerald"></i>
          </button>
          <button
            type="button"
            className="mobile-icon-action"
            title="Busca Global em todos os meses"
            aria-label="Busca Global"
            onClick={() => setGlobalSearchState({ open: true, initialQuery: '' })}
          >
            <i className="fa-solid fa-magnifying-glass"></i>
          </button>
          {cloudConfigured && (
            <button
              type="button"
              className="mobile-icon-action"
              title="Sincronizar com a nuvem"
              onClick={() => handlePullFromCloud()}
            >
              <i
                className={`fa-solid ${
                  !isOnline
                    ? 'fa-wifi-slash text-amber'
                    : cloudSyncStatus === 'syncing'
                    ? 'fa-arrows-rotate fa-spin'
                    : cloudSyncStatus === 'error'
                    ? 'fa-triangle-exclamation text-amber'
                    : 'fa-cloud-check'
                }`}
              ></i>
            </button>
          )}
          <button
            type="button"
            className="mobile-icon-action"
            title="Renda do Casal neste mês"
            onClick={openMonthIncomeModal}
          >
            <i className="fa-solid fa-sack-dollar"></i>
          </button>
          {!pwaEnv.isMobileDevice && layoutPref === 'mobile' && (
            <button
              type="button"
              className="mobile-icon-action"
              title="Voltar para Visão Computador (Desktop)"
              onClick={() => handleSetLayoutPref('desktop')}
            >
              <i className="fa-solid fa-desktop"></i>
            </button>
          )}
        </div>
      </header>

      {/* SIDEBAR ESQUERDA (DESKTOP) */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-logo-icon">
            <i className="fa-solid fa-wallet"></i>
          </div>
          <div>
            <h1>FinanPro!</h1>
            <span>FINANÇAS A DOIS</span>
          </div>
        </div>

        {/* SELETOR DE MÊS NA SIDEBAR */}
        <div className="sidebar-month-picker">
          <button
            className="month-nav-btn"
            title="Mês anterior"
            onClick={() => handleNavigateMonth(-1)}
          >
            <i className="fa-solid fa-chevron-left"></i>
          </button>
          <div className="month-current">
            <small>Mês Ativo</small>
            <strong>{getMonthLabel(state.selectedMonth)}</strong>
          </div>
          <button
            className="month-nav-btn"
            title="Próximo mês"
            onClick={() => handleNavigateMonth(1)}
          >
            <i className="fa-solid fa-chevron-right"></i>
          </button>
        </div>

        <nav className="sidebar-nav">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`nav-link ${activeRoute === item.id ? 'active' : ''}`}
              onClick={() => setActiveRoute(item.id)}
            >
              <i className={`fa-solid ${item.icon}`}></i>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button className="btn-backup-sidebar" onClick={handleExportBackup}>
            <i className="fa-solid fa-cloud-arrow-down"></i> Backup Rápido (.json)
          </button>
          <div className="version-tag">
            <span>FinanPro v{APP_DISPLAY_VERSION}</span>
            <button
              type="button"
              onClick={handleForceAppUpdate}
              title="Limpar cache de tela e verificar versão mais recente (seus dados permanecem salvos)"
              style={{
                background: 'none',
                border: 'none',
                color: 'rgba(255,255,255,0.7)',
                fontSize: '11px',
                cursor: 'pointer',
                padding: 0,
                textDecoration: 'underline'
              }}
            >
              🔄 Atualizar
            </button>
          </div>
        </div>
      </aside>

      {/* ÁREA DE CONTEÚDO PRINCIPAL */}
      <main className="main-content">
        {/* TOPBAR DE FILTRO DE VISÃO */}
        <header className="topbar">
          <div className="topbar-left">
            <span className="topbar-label">
              <i className="fa-solid fa-filter"></i> Filtrar Visão:
            </span>
            <div className="owner-filter-pills">
              {[
                { id: 'all', label: 'Visão Completa' },
                { id: 'joint', label: '🏠 Contas da Casa (Conjunto)' },
                { id: 'partner1', label: `👤 ${state.couple.partner1Name}` },
                { id: 'partner2', label: `👤 ${state.couple.partner2Name}` }
              ].map((f) => (
                <button
                  key={f.id}
                  className={`owner-pill ${state.ownerFilter === f.id ? 'active' : ''}`}
                  onClick={() => {
                    skipNextAutoPushRef.current = true;
                    setState((prev) => ({ ...prev, ownerFilter: f.id }));
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="btn btn-sm btn-soft"
              style={{ gap: '6px' }}
              title="Conversar com a IA, colar prints ou enviar faturas/extratos em PDF"
              onClick={() => setIsAiAssistantOpen(true)}
            >
              <i className="fa-solid fa-wand-magic-sparkles text-emerald"></i>
              <span>Assistente IA</span>
            </button>

            <button
              type="button"
              className="btn btn-sm btn-outline"
              style={{ gap: '6px' }}
              title="Pesquisar em todos os meses (Atalho: Ctrl+K)"
              onClick={() => setGlobalSearchState({ open: true, initialQuery: '' })}
            >
              <i className="fa-solid fa-magnifying-glass"></i>
              <span>Buscar</span>
              <kbd className="kbd-shortcut">Ctrl K</kbd>
            </button>

            {cloudConfigured && (
              <button
                className="btn btn-sm btn-outline"
                style={{ gap: '6px' }}
                title="Status da Sincronização em Nuvem (Supabase). Clique para buscar atualizações."
                onClick={() => handlePullFromCloud()}
              >
                <i
                  className={`fa-solid ${
                    cloudSyncStatus === 'syncing'
                      ? 'fa-arrows-rotate fa-spin'
                      : cloudSyncStatus === 'error'
                        ? 'fa-triangle-exclamation text-amber'
                        : 'fa-cloud-check text-emerald'
                  }`}
                ></i>{' '}
                <span>
                  {!isOnline
                    ? 'Offline'
                    : cloudSyncStatus === 'syncing'
                      ? 'Sincronizando...'
                      : cloudSyncStatus === 'error'
                        ? 'Erro Nuvem'
                        : 'Nuvem'}
                </span>
              </button>
            )}
            {!pwaEnv.isStandalone && (
              <button
                type="button"
                className="btn btn-sm btn-soft"
                style={{ gap: '6px' }}
                title="Instalar o FinanPro! como aplicativo na tela inicial do celular"
                onClick={handleInstallPwa}
              >
                <i className="fa-solid fa-mobile-screen-button text-emerald"></i>{' '}
                <span>Instalar App</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-outline"
              style={{ gap: '6px' }}
              title="Alternar para o modo de visualização Mobile / Compacto"
              onClick={() => handleSetLayoutPref('mobile')}
            >
              <i className="fa-solid fa-mobile-screen"></i>
              <span>Visão Mobile</span>
            </button>

            <button
              className="btn btn-sm btn-outline"
              style={{ gap: '6px' }}
              title="Clique para definir quanto cada um recebeu neste mês específico"
              onClick={openMonthIncomeModal}
            >
              <i className="fa-solid fa-money-bill-wave text-emerald"></i> Renda:{' '}
              <strong className="text-emerald">
                {formatCurrency(effectiveIncome.partner1Income + effectiveIncome.partner2Income)}
              </strong>
            </button>
            <button
              className="btn btn-sm btn-primary"
              onClick={() => handleOpenNewTransaction('expense')}
            >
              <i className="fa-solid fa-plus"></i> + Lançar
            </button>
          </div>
        </header>

        {/* ROTAS / VIEWS */}
        <Suspense
          fallback={
            <div className="card" style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
              Carregando módulo...
            </div>
          }
        >
          {activeRoute === 'dashboard' && (
            <DashboardView
              state={state}
              onNavigate={setActiveRoute}
              onOpenNewTransaction={handleOpenNewTransaction}
              onQuickPayTransaction={handleQuickPayTransaction}
              onOpenMonthIncomeModal={openMonthIncomeModal}
              onOpenReportModal={() => setIsReportModalOpen(true)}
              onCreateSimulatedPurchase={handleCreateSimulatedPurchase}
              onOpenCommitmentModal={() => {
                setActiveRoute('commitments');
                setExternalCommitmentModal(true);
              }}
            />
          )}

          {activeRoute === 'extra-income' && (
            <ExtraIncomeView
              state={state}
              onAddExtraIncome={handleAddExtraIncome}
              onUpdateExtraIncome={handleUpdateExtraIncome}
              onToggleExtraIncomeStatus={handleToggleExtraIncomeStatus}
              onBatchMarkExtraIncomesReceived={handleBatchMarkExtraIncomesReceived}
              onUpdateCoupleSettings={handleUpdateCoupleSettings}
              onDeleteExtraIncome={handleDeleteExtraIncome}
              onUpdateWeeklyExtraFuel={handleUpdateWeeklyExtraFuel}
              onSplitWeeklyExtraFuel={handleSplitWeeklyExtraFuel}
              onSaveStudentProfile={handleSaveStudentProfile}
              onCarryFuelToNextMonth={handleCarryFuelToNextMonth}
              onTransferUberMaintenanceToGoal={handleTransferUberMaintenanceToGoal}
              onAddUberTankLog={handleAddUberTankLog}
              onUpdateUberTankLog={handleUpdateUberTankLog}
              onRemoveUberTankLog={handleRemoveUberTankLog}
              onToggleUberTankClosed={handleToggleUberTankClosed}
            />
          )}

          {activeRoute === 'commitments' && (
            <CommitmentsView
              state={state}
              onAddCommitment={handleAddCommitment}
              onUpdateCommitment={handleUpdateCommitment}
              onAnticipateInstallments={handleAnticipateInstallments}
              onDeleteCommitment={handleDeleteCommitment}
              onQuickPayTransaction={handleQuickPayTransaction}
              externalModalOpen={externalCommitmentModal}
              setExternalModalOpen={setExternalCommitmentModal}
            />
          )}

          {activeRoute === 'transactions' && (
            <TransactionsView
              state={state}
              onOpenNewTransaction={handleOpenNewTransaction}
              onOpenEditTransaction={handleOpenEditTransaction}
              onClonePreviousMonthFixedExpenses={handleClonePreviousMonthFixedExpenses}
              onImportStatementTransactions={handleImportStatementTransactions}
              onToggleTransactionStatus={handleToggleTransactionStatus}
              onToggleTransactionCdiReserve={handleToggleTransactionCdiReserve}
              onDeleteTransaction={handleDeleteTransaction}
              onBatchUpdateTransactions={handleBatchUpdateTransactions}
              onBatchDeleteTransactions={handleBatchDeleteTransactions}
              onOpenAiAssistant={() => setIsAiAssistantOpen(true)}
              onOpenGlobalSearch={(q) =>
                setGlobalSearchState({ open: true, initialQuery: q || '' })
              }
            />
          )}

          {activeRoute === 'cards' && (
            <CardsView
              state={state}
              onAddCard={handleAddCard}
              onUpdateCard={handleUpdateCard}
              onDeleteCard={handleDeleteCard}
              onPayFullCardInvoice={handlePayFullCardInvoice}
              onOpenNewTransactionWithCard={(cardId) =>
                handleOpenNewTransaction('expense', cardId)
              }
              onToggleTransactionCdiReserve={handleToggleTransactionCdiReserve}
              onFundAllCardInvoiceInCdi={handleFundAllCardInvoiceInCdi}
            />
          )}

          {activeRoute === 'goals' && (
            <GoalsAndChecklistView
              state={state}
              onAddGoal={handleAddGoal}
              onUpdateGoal={handleUpdateGoal}
              onDepositGoal={handleDepositGoal}
              onDeleteGoal={handleDeleteGoal}
              onToggleChecklist={handleToggleChecklist}
              onAddChecklistItem={handleAddChecklistItem}
              onDeleteChecklistItem={handleDeleteChecklistItem}
              onResetChecklist={handleResetChecklist}
            />
          )}

          {activeRoute === 'couple' && (
            <CoupleSplitView
              state={state}
              onUpdateCoupleSettings={handleUpdateCoupleSettings}
              onOpenMonthIncomeModal={openMonthIncomeModal}
              onSettleMonthSplit={handleSettleMonthSplit}
              onReopenMonthSplit={handleReopenMonthSplit}
            />
          )}

          {activeRoute === 'settings' && (
            <SettingsView
              state={state}
              onUpdateCoupleSettings={handleUpdateCoupleSettings}
              onUpdateCategoryBudgets={handleUpdateCategoryBudgets}
              onSaveCategory={handleSaveCategory}
              onDeleteCategory={handleDeleteCategory}
              onExportBackup={handleExportBackup}
              onImportBackup={handleImportBackup}
              onResetToDemo={handleResetToDemo}
              onClearAllData={handleClearAllData}
              snapshots={snapshots}
              onCreateManualSnapshot={handleCreateManualSnapshot}
              onRestoreSnapshot={(id) => handleRestoreSnapshot(id, false)}
              onDeleteSnapshot={handleDeleteSnapshot}
              onOpenAiAssistant={() => setIsAiAssistantOpen(true)}
              supabaseConfig={supabaseConfig}
              cloudSyncStatus={cloudSyncStatus}
              onSaveSupabaseConfig={handleSaveSupabaseConfig}
              onPushToCloud={handlePushToCloud}
              onPullFromCloud={handlePullFromCloud}
              onInstallPwa={handleInstallPwa}
            />
          )}
        </Suspense>
      </main>

      {/* BOTÃO FLUTUANTE DE "AÇÕES RÁPIDAS" (FAB) */}
      <div className={`fab-container ${fabOpen ? 'open' : ''}`}>
        {fabOpen && (
          <div className="fab-menu">
            <button
              onClick={() => {
                setIsAiAssistantOpen(true);
                setFabOpen(false);
              }}
            >
              <i className="fa-solid fa-wand-magic-sparkles text-emerald"></i> Lançar com IA (Print, Foto ou PDF)
            </button>
            {state.cards && state.cards.length > 0 ? (
              state.cards.slice(0, 3).map((card) => (
                <button
                  key={card.id}
                  onClick={() => handleOpenNewTransaction('expense', card.id)}
                >
                  <i className="fa-solid fa-credit-card"></i> Gasto no {card.name} (
                  {card.owner === 'partner2' ? state.couple.partner2Name : state.couple.partner1Name})
                </button>
              ))
            ) : (
              <button onClick={() => handleOpenNewTransaction('expense')}>
                <i className="fa-solid fa-wallet"></i> Novo Gasto (PIX / Dinheiro)
              </button>
            )}
            <button
              onClick={() => {
                setGlobalSearchState({ open: true, initialQuery: '' });
                setFabOpen(false);
              }}
            >
              <i className="fa-solid fa-magnifying-glass"></i> Busca Global em Todos os Meses
            </button>
            <button
              onClick={() => {
                setActiveRoute('extra-income');
                setFabOpen(false);
              }}
            >
              <i className="fa-solid fa-car-side"></i> Registrar Uber / Aula / Extra
            </button>
            <button
              onClick={() => {
                setActiveRoute('commitments');
                setExternalCommitmentModal(true);
                setFabOpen(false);
              }}
            >
              <i className="fa-solid fa-file-invoice-dollar"></i> Compra Parcelada no Cartão
            </button>
            <button
              onClick={() => {
                setActiveRoute('cards');
                setFabOpen(false);
              }}
            >
              <i className="fa-solid fa-calendar-day"></i> Ver Faturas &amp; Vencimentos
            </button>
          </div>
        )}
        <button
          className="fab-trigger"
          onClick={() => setFabOpen(!fabOpen)}
          title="Ações Rápidas"
        >
          <i className={`fa-solid ${fabOpen ? 'fa-xmark' : 'fa-bolt'}`}></i>
          <span>Ações Rápidas</span>
        </button>
      </div>

      {/* BARRA DE NAVEGAÇÃO INFERIOR ESTILO APP NATIVO (ANDROID & iOS) */}
      <nav className="mobile-bottom-nav no-print" aria-label="Navegação principal mobile">
        <button
          type="button"
          className={`mobile-nav-item ${activeRoute === 'dashboard' ? 'active' : ''}`}
          onClick={() => handleSelectRoute('dashboard')}
        >
          <i className="fa-solid fa-chart-pie"></i>
          <span>Início</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${activeRoute === 'transactions' ? 'active' : ''}`}
          onClick={() => handleSelectRoute('transactions')}
        >
          <i className="fa-solid fa-calendar-check"></i>
          <span>Mês</span>
        </button>

        <button
          type="button"
          className="mobile-nav-center-add"
          aria-label="Novo lançamento ou ação rápida"
          onClick={() => {
            setMobileMoreOpen(false);
            setMobileQuickAddOpen((prev) => !prev);
          }}
        >
          <span className="mobile-add-circle">
            <i className={`fa-solid ${mobileQuickAddOpen ? 'fa-xmark' : 'fa-plus'}`}></i>
          </span>
          <span className="mobile-add-label">Lançar</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${activeRoute === 'commitments' ? 'active' : ''}`}
          onClick={() => handleSelectRoute('commitments')}
        >
          <i className="fa-solid fa-file-invoice-dollar"></i>
          <span>Parcelas</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${activeRoute === 'extra-income' ? 'active' : ''}`}
          onClick={() => handleSelectRoute('extra-income')}
        >
          <i className="fa-solid fa-car-side"></i>
          <span>Extras</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${isSecondaryMobileRoute || mobileMoreOpen ? 'active' : ''}`}
          onClick={() => {
            setMobileQuickAddOpen(false);
            setMobileMoreOpen((prev) => !prev);
          }}
        >
          <i className="fa-solid fa-bars"></i>
          <span>Mais</span>
        </button>
      </nav>

      {/* BOTTOM SHEET MOBILE: AÇÕES RÁPIDAS (+) */}
      {mobileQuickAddOpen && (
        <div
          className="modal-backdrop mobile-sheet-backdrop"
          onClick={() => setMobileQuickAddOpen(false)}
        >
          <div className="mobile-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-sheet-handle" />
            <div className="mobile-sheet-header">
              <strong>⚡ O que deseja lançar agora?</strong>
              <button
                type="button"
                className="close-btn"
                onClick={() => setMobileQuickAddOpen(false)}
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div className="mobile-sheet-grid">
              <button
                type="button"
                className="mobile-sheet-action primary"
                onClick={() => {
                  setMobileQuickAddOpen(false);
                  setIsAiAssistantOpen(true);
                }}
              >
                <i className="fa-solid fa-wand-magic-sparkles"></i>
                <div>
                  <strong>Lançar com IA (Print, Foto ou PDF)</strong>
                  <small>Converse e extraia comprovantes ou faturas</small>
                </div>
              </button>

              <button
                type="button"
                className="mobile-sheet-action"
                onClick={() => {
                  setMobileQuickAddOpen(false);
                  handleOpenNewTransaction('expense');
                }}
              >
                <i className="fa-solid fa-cart-shopping"></i>
                <div>
                  <strong>Novo Gasto do Mês</strong>
                  <small>Cartão de crédito, PIX ou dinheiro</small>
                </div>
              </button>

              <button
                type="button"
                className="mobile-sheet-action"
                onClick={() => {
                  setMobileQuickAddOpen(false);
                  handleOpenNewTransaction('income');
                }}
              >
                <i className="fa-solid fa-arrow-trend-up text-emerald"></i>
                <div>
                  <strong>Nova Receita / Entrada</strong>
                  <small>Entrada avulsa no mês</small>
                </div>
              </button>

              <button
                type="button"
                className="mobile-sheet-action"
                onClick={() => {
                  setMobileQuickAddOpen(false);
                  setActiveRoute('commitments');
                  setExternalCommitmentModal(true);
                }}
              >
                <i className="fa-solid fa-file-invoice-dollar"></i>
                <div>
                  <strong>Compra Parcelada / Conta Fixa</strong>
                  <small>Parcelar em 2x a 48x ou fixa contínua</small>
                </div>
              </button>

              <button
                type="button"
                className="mobile-sheet-action"
                onClick={() => {
                  setMobileQuickAddOpen(false);
                  setActiveRoute('extra-income');
                }}
              >
                <i className="fa-solid fa-sack-dollar"></i>
                <div>
                  <strong>Renda Extra (Uber, Frutas, TikTok, Aula)</strong>
                  <small>Abrir tanque, lote Ceasa ou comissão</small>
                </div>
              </button>

              {state.cards &&
                state.cards.slice(0, 2).map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    className="mobile-sheet-action"
                    onClick={() => {
                      setMobileQuickAddOpen(false);
                      handleOpenNewTransaction('expense', card.id);
                    }}
                  >
                    <i className="fa-solid fa-credit-card" style={{ color: card.color }}></i>
                    <div>
                      <strong>Lançar direto no {card.name}</strong>
                      <small>
                        {card.owner === 'partner2'
                          ? state.couple.partner2Name
                          : state.couple.partner1Name}{' '}
                        · Vence dia {card.dueDay}
                      </small>
                    </div>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM SHEET MOBILE: MENU "MAIS" */}
      {mobileMoreOpen && (
        <div
          className="modal-backdrop mobile-sheet-backdrop"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div className="mobile-bottom-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-sheet-handle" />
            <div className="mobile-sheet-header">
              <strong>Mais Módulos &amp; Ajustes</strong>
              <button
                type="button"
                className="close-btn"
                onClick={() => setMobileMoreOpen(false)}
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div className="mobile-more-routes-grid">
              <button
                type="button"
                className={`mobile-more-tile ${activeRoute === 'cards' ? 'active' : ''}`}
                onClick={() => handleSelectRoute('cards')}
              >
                <i className="fa-solid fa-credit-card"></i>
                <strong>Cartões &amp; Faturas</strong>
                <small>Limites e Reserva CDI</small>
              </button>

              <button
                type="button"
                className={`mobile-more-tile ${activeRoute === 'couple' ? 'active' : ''}`}
                onClick={() => handleSelectRoute('couple')}
              >
                <i className="fa-solid fa-scale-balanced"></i>
                <strong>Divisão do Casal</strong>
                <small>Acerto justo do mês</small>
              </button>

              <button
                type="button"
                className={`mobile-more-tile ${activeRoute === 'goals' ? 'active' : ''}`}
                onClick={() => handleSelectRoute('goals')}
              >
                <i className="fa-solid fa-piggy-bank"></i>
                <strong>Metas &amp; Checklist</strong>
                <small>Caixinhas e rotina</small>
              </button>

              <button
                type="button"
                className={`mobile-more-tile ${activeRoute === 'settings' ? 'active' : ''}`}
                onClick={() => handleSelectRoute('settings')}
              >
                <i className="fa-solid fa-gear"></i>
                <strong>Configurações</strong>
                <small>Temas, nuvem e categorias</small>
              </button>
            </div>

            <div className="mobile-more-quick-strip">
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => {
                  setMobileMoreOpen(false);
                  openMonthIncomeModal();
                }}
              >
                <i className="fa-solid fa-money-bill-wave text-emerald"></i> Renda:{' '}
                <strong>
                  {formatCurrency(effectiveIncome.partner1Income + effectiveIncome.partner2Income)}
                </strong>
              </button>

              {!pwaEnv.isStandalone && (
                <button
                  type="button"
                  className="btn btn-sm btn-soft"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    handleInstallPwa();
                  }}
                >
                  <i className="fa-solid fa-mobile-screen-button"></i> Instalar App
                </button>
              )}

              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => {
                  setMobileMoreOpen(false);
                  handleExportBackup();
                }}
              >
                <i className="fa-solid fa-download"></i> Backup .json
              </button>

              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={handleForceAppUpdate}
              >
                <i className="fa-solid fa-arrows-rotate"></i> Atualizar v{APP_DISPLAY_VERSION}
              </button>

              {!pwaEnv.isMobileDevice && layoutPref === 'mobile' && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    handleSetLayoutPref('desktop');
                  }}
                >
                  <i className="fa-solid fa-desktop"></i> Voltar p/ Visão PC
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAIS GLOBAIS EXTRAÍDOS */}
      <TransactionModal
        state={state}
        txModal={txModal}
        setTxModal={setTxModal}
        txForm={txForm}
        setTxForm={setTxForm}
        activeCategories={activeCategories}
        quickCatEditor={quickCatEditor}
        setQuickCatEditor={setQuickCatEditor}
        onSelectCardInTxModal={handleSelectCardInTxModal}
        onSaveCategory={handleSaveCategory}
        onSaveTransaction={handleSaveTransaction}
      />

      <MonthIncomeModal
        isOpen={isMonthIncomeModalOpen}
        state={state}
        monthIncomeForm={monthIncomeForm}
        setMonthIncomeForm={setMonthIncomeForm}
        onSave={handleSaveMonthIncome}
        onClose={() => setIsMonthIncomeModalOpen(false)}
      />

      <PwaGuideModal
        isOpen={isPwaGuideModalOpen}
        pwaEnv={pwaEnv}
        showToast={showToast}
        onClose={() => setIsPwaGuideModalOpen(false)}
      />

      {globalSearchState.open && (
        <Suspense fallback={null}>
          <GlobalSearchModal
            state={state}
            initialQuery={globalSearchState.initialQuery}
            onSelectResult={handleJumpToSearchResult}
            onClose={() => setGlobalSearchState({ open: false, initialQuery: '' })}
          />
        </Suspense>
      )}

      {isReportModalOpen && (
        <Suspense fallback={null}>
          <ReportPrintModal state={state} onClose={() => setIsReportModalOpen(false)} />
        </Suspense>
      )}

      {isAiAssistantOpen && (
        <Suspense fallback={null}>
          <AiAssistantModal
            state={state}
            onSaveSharedAiConfig={handleSaveSharedAiConfig}
            onRemoveAiMemoryRule={handleRemoveAiMemoryRule}
            onApplyAiCommitPayload={handleApplyAiCommitPayload}
            onClose={() => setIsAiAssistantOpen(false)}
          />
        </Suspense>
      )}

      {/* TOAST DE FEEDBACK COM BOTÃO DE DESFAZER (UNDO) */}
      {toast && (
        <div className="toast-notification">
          <i className="fa-solid fa-circle-check"></i>
          <span>{typeof toast === 'string' ? toast : toast.message}</span>
          {toast.undoSnapshotId && (
            <button
              type="button"
              className="toast-undo-btn"
              onClick={() => handleRestoreSnapshot(toast.undoSnapshotId, true)}
            >
              <i className="fa-solid fa-rotate-left"></i> Desfazer
            </button>
          )}
        </div>
      )}
    </div>
  );
}
