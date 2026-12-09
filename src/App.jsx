import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { INITIAL_STATE, CATEGORIES, INCOME_CATEGORIES } from './data/initialState';
import {
  formatCurrency,
  formatDateBR,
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
import CurrencyInput from './components/CurrencyInput';
import {
  getSupabaseConfig,
  saveSupabaseConfig,
  isSupabaseConfigured,
  pushStateToSupabase,
  pullStateFromSupabase,
  checkRemoteUpdatedAt,
  mergeCloudAndLocalState
} from './utils/supabaseSync';
import {
  loadInitialFinanceState,
  sanitizeAndRepairCommitmentsState
} from './utils/stateMigration';
import DashboardView from './components/DashboardView';
import TransactionsView from './components/TransactionsView';

const CommitmentsView = lazy(() => import('./components/CommitmentsView'));
const ExtraIncomeView = lazy(() => import('./components/ExtraIncomeView'));
const CardsView = lazy(() => import('./components/CardsView'));
const GoalsAndChecklistView = lazy(() => import('./components/GoalsAndChecklistView'));
const CoupleSplitView = lazy(() => import('./components/CoupleSplitView'));
const SettingsView = lazy(() => import('./components/SettingsView'));
const ReportPrintModal = lazy(() => import('./components/ReportPrintModal'));

const STORAGE_KEY = 'finanpro_couple_state_v1';

export default function App() {
  const [state, setState] = useState(() => loadInitialFinanceState(STORAGE_KEY));

  const [activeRoute, setActiveRoute] = useState('dashboard');
  const [fabOpen, setFabOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [mobileQuickAddOpen, setMobileQuickAddOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isMonthIncomeModalOpen, setIsMonthIncomeModalOpen] = useState(false);

  // Supabase Cloud Sync & PWA State
  const [supabaseConfig, setSupabaseConfig] = useState(() => getSupabaseConfig());
  const [cloudSyncStatus, setCloudSyncStatus] = useState('idle'); // 'idle' | 'syncing' | 'synced' | 'error'
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [deferredPwaPrompt, setDeferredPwaPrompt] = useState(null);
  const [isPwaGuideModalOpen, setIsPwaGuideModalOpen] = useState(false);

  const pwaEnv = (() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return { isStandalone: false, isIOS: false, isInAppBrowser: false };
    }
    const ua = navigator.userAgent || '';
    const isIOS =
      /iphone|ipad|ipod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isInAppBrowser = /whatsapp|instagram|fban|fbav|wv/i.test(ua);
    const isStandalone =
      Boolean(window.navigator.standalone) ||
      Boolean(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    return { isStandalone, isIOS, isInAppBrowser };
  })();
  const skipNextAutoPushRef = useRef(false);
  const hasMountedRef = useRef(false);
  const lastSyncedAtRef = useRef(supabaseConfig?.lastSyncAt || null);
  const isPushPendingRef = useRef(false);
  const hasPendingOfflineChangesRef = useRef(false);

  // Global Modal for New or Edited Transaction (Expense or Income)
  const [txModal, setTxModal] = useState({
    open: false,
    type: 'expense',
    editingId: null,
    commitmentId: null
  });
  const [externalCommitmentModal, setExternalCommitmentModal] = useState(false);
  const [quickCatEditor, setQuickCatEditor] = useState(null); // { id, name, color, icon, isNew }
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

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3400);
  };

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

  const applyRemoteCloudMerge = (remotePayload) => {
    if (!remotePayload || typeof remotePayload !== 'object') return;
    const mapCardId = (cid) => {
      if (!cid) return '';
      if (cid === 'card-2') return 'card-inter';
      if (cid === 'card-1' || cid === 'card-3') return 'card-nubank';
      return cid;
    };
    setState((prev) => {
      const mergedRaw = mergeCloudAndLocalState(prev, remotePayload);
      const repaired = sanitizeAndRepairCommitmentsState({
        ...INITIAL_STATE,
        ...mergedRaw,
        version: mergedRaw.version || '2.0.0',
        cards: Array.isArray(mergedRaw.cards) ? mergedRaw.cards : INITIAL_STATE.cards,
        transactions: Array.isArray(mergedRaw.transactions)
          ? mergedRaw.transactions.map((t) => ({ ...t, cardId: mapCardId(t.cardId) }))
          : INITIAL_STATE.transactions,
        commitments: Array.isArray(mergedRaw.commitments)
          ? mergedRaw.commitments.map((c) => ({ ...c, cardId: mapCardId(c.cardId) }))
          : INITIAL_STATE.commitments,
        couple: {
          ...INITIAL_STATE.couple,
          ...(mergedRaw.couple || {})
        }
      });
      return {
        ...repaired,
        transactions: syncMonthIncomeAndTitheTransactions(
          repaired,
          repaired.selectedMonth || prev.selectedMonth || '2026-11'
        )
      };
    });
  };

  // Auto-pull from Supabase on startup when configured & autoSync is enabled
  useEffect(() => {
    if (!isSupabaseConfigured(supabaseConfig) || !supabaseConfig.autoSync) return;
    let cancelled = false;
    (async () => {
      setCloudSyncStatus('syncing');
      const res = await pullStateFromSupabase(supabaseConfig);
      if (cancelled) return;
      if (res.ok && res.payload) {
        skipNextAutoPushRef.current = true;
        lastSyncedAtRef.current = res.updatedAt || new Date().toISOString();
        applyRemoteCloudMerge(res.payload);
        setCloudSyncStatus('synced');
        setSupabaseConfig(getSupabaseConfig());
      } else if (res.ok && res.empty) {
        setCloudSyncStatus('idle');
      } else {
        setCloudSyncStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync to localStorage, apply theme class & optional auto-sync to Supabase
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error('Erro ao salvar localStorage:', e);
    }
    document.body.className = state.couple?.theme || 'theme-emerald';

    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }

    if (skipNextAutoPushRef.current) {
      skipNextAutoPushRef.current = false;
      return;
    }

    if (isSupabaseConfigured(supabaseConfig) && supabaseConfig.autoSync) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        hasPendingOfflineChangesRef.current = true;
        return;
      }
      setCloudSyncStatus('syncing');
      isPushPendingRef.current = true;
      const timer = setTimeout(async () => {
        let stateToPush = state;
        const meta = await checkRemoteUpdatedAt(supabaseConfig);
        const remoteMs = meta.ok && meta.updatedAt ? new Date(meta.updatedAt).getTime() : 0;
        const localMs = lastSyncedAtRef.current ? new Date(lastSyncedAtRef.current).getTime() : 0;

        if (remoteMs > localMs) {
          const remoteRes = await pullStateFromSupabase(supabaseConfig);
          if (remoteRes.ok && remoteRes.payload) {
            stateToPush = mergeCloudAndLocalState(state, remoteRes.payload);
            skipNextAutoPushRef.current = true;
            applyRemoteCloudMerge(remoteRes.payload);
          }
        }

        const res = await pushStateToSupabase(stateToPush, supabaseConfig);
        isPushPendingRef.current = false;
        if (res.ok) {
          hasPendingOfflineChangesRef.current = false;
          lastSyncedAtRef.current = res.syncedAt || new Date().toISOString();
          setCloudSyncStatus('synced');
          setSupabaseConfig((prev) => ({ ...prev, lastSyncAt: res.syncedAt }));
        } else {
          hasPendingOfflineChangesRef.current = true;
          setCloudSyncStatus('error');
        }
      }, 1400);
      return () => {
        isPushPendingRef.current = false;
        clearTimeout(timer);
      };
    }
  }, [state]);

  // Real-time background pull (on tab focus/visibility + every 8s when visible & idle)
  useEffect(() => {
    if (!isSupabaseConfigured(supabaseConfig) || !supabaseConfig.autoSync) return;
    let checking = false;

    const checkAndPullIfNewer = async () => {
      if (checking || isPushPendingRef.current) return;
      if (document.visibilityState === 'hidden') return;
      if (txModal.open || isMonthIncomeModalOpen) return;

      checking = true;
      try {
        const meta = await checkRemoteUpdatedAt(supabaseConfig);
        if (!meta.ok || meta.empty || !meta.updatedAt) return;

        const remoteMs = new Date(meta.updatedAt).getTime();
        const localMs = lastSyncedAtRef.current ? new Date(lastSyncedAtRef.current).getTime() : 0;
        if (remoteMs > localMs) {
          setCloudSyncStatus('syncing');
          const res = await pullStateFromSupabase(supabaseConfig);
          if (res.ok && res.payload && !isPushPendingRef.current) {
            skipNextAutoPushRef.current = true;
            lastSyncedAtRef.current = res.updatedAt || meta.updatedAt;
            applyRemoteCloudMerge(res.payload);
            setCloudSyncStatus('synced');
            setSupabaseConfig(getSupabaseConfig());
          }
        }
      } finally {
        checking = false;
      }
    };

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        checkAndPullIfNewer();
      }
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const intervalId = setInterval(checkAndPullIfNewer, 8000);

    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      clearInterval(intervalId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabaseConfig.url, supabaseConfig.anonKey, supabaseConfig.coupleCode, supabaseConfig.autoSync, txModal.open, isMonthIncomeModalOpen]);

  // Monitor online/offline status & auto-merge/sync on reconnect
  useEffect(() => {
    const onOffline = () => setIsOnline(false);
    const onOnline = async () => {
      setIsOnline(true);
      if (isSupabaseConfigured(supabaseConfig) && supabaseConfig.autoSync && hasPendingOfflineChangesRef.current) {
        setCloudSyncStatus('syncing');
        const remote = await pullStateFromSupabase(supabaseConfig);
        const stateToPush =
          remote.ok && remote.payload ? mergeCloudAndLocalState(state, remote.payload) : state;
        const pushed = await pushStateToSupabase(stateToPush, supabaseConfig);
        if (pushed.ok) {
          hasPendingOfflineChangesRef.current = false;
          lastSyncedAtRef.current = pushed.syncedAt || new Date().toISOString();
          skipNextAutoPushRef.current = true;
          setState(stateToPush);
          setCloudSyncStatus('synced');
          showToast('Conexão restaurada! Alterações offline sincronizadas. ☁️');
        } else {
          setCloudSyncStatus('error');
        }
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, supabaseConfig]);

  // Fechar modais ao pressionar tecla Escape (Acessibilidade WCAG)
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (txModal.open) {
          setTxModal({ open: false, type: 'expense', editingId: null, commitmentId: null });
        }
        if (isMonthIncomeModalOpen) {
          setIsMonthIncomeModalOpen(false);
        }
        if (isReportModalOpen) {
          setIsReportModalOpen(false);
        }
        if (fabOpen) {
          setFabOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [txModal.open, isMonthIncomeModalOpen, isReportModalOpen, fabOpen]);

  const handleSaveSupabaseConfig = (newCfg) => {
    const saved = saveSupabaseConfig(newCfg);
    setSupabaseConfig(saved);
    showToast('Configuração de nuvem (Supabase) salva!');
  };

  const handlePushToCloud = async (customCfg) => {
    const cfgToUse = customCfg || supabaseConfig;
    if (!isSupabaseConfigured(cfgToUse)) {
      showToast('Preencha a URL, Anon Key e Código do Casal primeiro.');
      return { ok: false };
    }
    setCloudSyncStatus('syncing');
    const res = await pushStateToSupabase(state, cfgToUse);
    if (res.ok) {
      lastSyncedAtRef.current = res.syncedAt || new Date().toISOString();
      setCloudSyncStatus('synced');
      setSupabaseConfig(getSupabaseConfig());
      showToast('Dados sincronizados na nuvem com sucesso! ☁️✨');
    } else {
      setCloudSyncStatus('error');
      showToast('Falha ao enviar para o Supabase. Verifique a tabela e chaves.');
    }
    return res;
  };

  const handlePullFromCloud = async (customCfg) => {
    const cfgToUse = customCfg || supabaseConfig;
    if (!isSupabaseConfigured(cfgToUse)) {
      showToast('Preencha a URL, Anon Key e Código do Casal primeiro.');
      return { ok: false };
    }
    setCloudSyncStatus('syncing');
    const res = await pullStateFromSupabase(cfgToUse);
    if (res.ok && res.payload) {
      skipNextAutoPushRef.current = true;
      lastSyncedAtRef.current = res.updatedAt || new Date().toISOString();
      applyRemoteCloudMerge(res.payload);
      setCloudSyncStatus('synced');
      setSupabaseConfig(getSupabaseConfig());
      showToast('Dados sincronizados e mesclados a partir da nuvem! 📲☁️');
    } else if (res.ok && res.empty) {
      setCloudSyncStatus('idle');
      showToast('Nenhum dado encontrado para este Código do Casal ainda. Envie primeiro!');
    } else {
      setCloudSyncStatus('error');
      showToast('Erro ao buscar dados da nuvem.');
    }
    return res;
  };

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

        // Se o usuário editou diretamente um Salário Mensal automático na tabela, sincronizar monthlyIncomes e recalcular Dízimo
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

    // Se o usuário selecionou "Fixa Mensal (Contínua / Sem data para finalizar)" direto no modal de gasto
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

    // Se o usuário selecionou "Parcelado" (2x a 48x) direto no modal de gasto, gera automaticamente o parcelamento para os próximos meses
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

  // Clonagem Automática de Contas Fixas do Mês Anterior (Luz, Água, Condomínio, Internet, Feira, etc.)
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

    // Search previous month first; if empty, fallback to reference month '2026-11'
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

    setState((prev) => {
      const nowIso = new Date().toISOString();
      const targetTx = prev.transactions.find((t) => t.id === txId);
      const remainingTransactions = prev.transactions.filter((t) => t.id !== txId);
      const nextDeletedIds = { ...(prev.deletedIds || {}), [txId]: nowIso };

      // If it belonged to a commitment, keep commitment and remaining transactions in sync
      if (targetTx && targetTx.commitmentId) {
        const commId = targetTx.commitmentId;
        const brotherTxs = remainingTransactions
          .filter((t) => t.commitmentId === commId)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

        if (brotherTxs.length === 0) {
          // If all installments were deleted, remove the commitment master record
          nextDeletedIds[commId] = nowIso;
          return {
            ...prev,
            deletedIds: nextDeletedIds,
            commitments: prev.commitments.filter((c) => c.id !== commId),
            transactions: remainingTransactions
          };
        }

        // Renumber remaining installments so counting stays consistent (e.g. 1/3, 2/3)
        const regularTxs = brotherTxs.filter((t) => t.installmentNumber > 0);
        const newTotalCount = regularTxs.length;
        const renumberedTxs = brotherTxs.map((t) => {
          if (t.installmentNumber === 0) return t; // down payment
          const newIdx = regularTxs.findIndex((rt) => rt.id === t.id) + 1;
          return {
            ...t,
            installmentNumber: newIdx,
            totalInstallments: newTotalCount,
            updatedAt: nowIso
          };
        });

        // Update commitments master record
        const newTotalAmount = renumberedTxs.reduce((acc, t) => acc + Number(t.amount || 0), 0);
        const newEndDate = renumberedTxs[renumberedTxs.length - 1].dueDate;

        const updatedCommitments = prev.commitments.map((c) =>
          c.id === commId
            ? {
              ...c,
              totalAmount: newTotalAmount,
              installmentsCount: newTotalCount,
              endDate: newEndDate,
              updatedAt: nowIso
            }
            : c
        );

        const updatedTransactions = remainingTransactions.map((t) => {
          const renumbered = renumberedTxs.find((rt) => rt.id === t.id);
          return renumbered || t;
        });

        return {
          ...prev,
          deletedIds: nextDeletedIds,
          commitments: updatedCommitments,
          transactions: updatedTransactions
        };
      }

      return {
        ...prev,
        deletedIds: nextDeletedIds,
        transactions: remainingTransactions
      };
    });
    showToast('Lançamento removido.');
  };

  // Extra Income (Uber, Aulas Particulares & Vendas) Handlers — Sincronizados automaticamente com Primícias na Agenda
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
      nextState = {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, targetYm)
      };
      if (companionNextMonthItem?.date) {
        const compYm = companionNextMonthItem.date.slice(0, 7);
        if (compYm !== targetYm) {
          nextState = {
            ...nextState,
            transactions: syncMonthIncomeAndTitheTransactions(nextState, compYm)
          };
        }
      }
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
      const nextExtraIncomes = (prev.extraIncomes || []).map((i) =>
        i.id === updatedItem.id ? { ...i, ...updatedItem, updatedAt: nowIso } : i
      );
      let nextState = {
        ...prev,
        extraIncomes: nextExtraIncomes
      };
      nextState = {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, oldYm)
      };
      if (newYm !== oldYm) {
        nextState = {
          ...nextState,
          transactions: syncMonthIncomeAndTitheTransactions(nextState, newYm)
        };
      }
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

  const handleDeleteExtraIncome = (itemId) => {
    setState((prev) => {
      const nowIso = new Date().toISOString();
      const targetItem = (prev.extraIncomes || []).find((i) => i.id === itemId);
      const targetYm = targetItem?.date ? targetItem.date.slice(0, 7) : prev.selectedMonth;
      const nextExtraIncomes = (prev.extraIncomes || []).filter((i) => i.id !== itemId);
      const nextState = {
        ...prev,
        deletedIds: { ...(prev.deletedIds || {}), [itemId]: nowIso },
        extraIncomes: nextExtraIncomes
      };
      return {
        ...nextState,
        transactions: syncMonthIncomeAndTitheTransactions(nextState, targetYm)
      };
    });
    showToast('Registro de renda extra removido.');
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
      amount: Number(Number(logEntry.amount).toFixed(2))
    };

    setState((prev) => {
      const targetItem = (prev.extraIncomes || []).find((i) => i.id === tankId);
      if (!targetItem) return prev;
      const targetYm = targetItem.date ? targetItem.date.slice(0, 7) : prev.selectedMonth;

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
        return {
          ...updatedDraft,
          fuelCost: bd.fuelCost,
          purchaseCost: item.type === 'fruits' ? bd.fuelCost : item.purchaseCost,
          grossAmount: bd.rawGross,
          extraStreetCost: bd.streetCost,
          maintenanceReserveAmount: bd.maintenanceReserve,
          amount: bd.lucroLivreSigned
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
        return {
          ...updatedDraft,
          grossAmount: bd.rawGross,
          extraStreetCost: bd.streetCost,
          maintenanceReserveAmount: bd.maintenanceReserve,
          amount: bd.lucroLivreSigned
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
    showToast('Item removido do tanque e lucro atualizado.');
  };

  const handleUpdateUberTankLog = (tankId, logId, updatedEntry) => {
    if (!tankId || !logId || !updatedEntry || Number(updatedEntry.amount) <= 0) return;
    const nowIso = new Date().toISOString();
    setState((prev) => {
      const targetItem = (prev.extraIncomes || []).find((i) => i.id === tankId);
      if (!targetItem || !Array.isArray(targetItem.tankLogs)) return prev;
      const targetYm = targetItem.date ? targetItem.date.slice(0, 7) : prev.selectedMonth;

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
                amount: Number(Number(updatedEntry.amount).toFixed(2))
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
        return {
          ...updatedDraft,
          fuelCost: bd.fuelCost,
          purchaseCost: item.type === 'fruits' ? bd.fuelCost : item.purchaseCost,
          grossAmount: bd.rawGross,
          extraStreetCost: bd.streetCost,
          maintenanceReserveAmount: bd.maintenanceReserve,
          amount: bd.lucroLivreSigned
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

      const nextExtraIncomes = (prev.extraIncomes || []).map((item) =>
        item.id === tankId
          ? {
              ...item,
              tankClosed: closedNow,
              status: closedNow ? 'received' : 'pending',
              updatedAt: nowIso
            }
          : item
      );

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

  const handleImportStatementTransactions = (importedTxs) => {
    if (!Array.isArray(importedTxs) || importedTxs.length === 0) return;
    setState((prev) => ({
      ...prev,
      transactions: [...importedTxs, ...(prev.transactions || [])]
    }));
    showToast(`${importedTxs.length} lançamento(s) importado(s) do extrato! 📄`);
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
    setState((prev) => {
      const currentCats = getCategories(prev);
      const target = currentCats.find((c) => c.id === catId);
      if (target && !window.confirm(`Deseja remover a categoria "${target.name}"? Os lançamentos dela passarão para "Outros Gastos".`)) {
        return prev;
      }
      return {
        ...prev,
        categories: currentCats.filter((c) => c.id !== catId),
        deletedIds: { ...(prev.deletedIds || {}), [catId]: new Date().toISOString() },
        transactions: (prev.transactions || []).map((t) =>
          t.category === catId ? { ...t, category: 'outros' } : t
        ),
        commitments: (prev.commitments || []).map((c) =>
          c.category === catId ? { ...c, category: 'outros' } : c
        )
      };
    });
    showToast('Categoria removida.');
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
          ? (commRecord.downPaymentMethod || 'PIX')
          : commRecord.paymentMethod,
      cardId:
        inst.number === 0
          ? '' // Entrada à vista não infla nem prende limite de fatura de cartão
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
    showToast('Parcelamento e parcelas vinculadas excluídos.');
  };

  // Edição completa de Parcelamento / Conta Fixa existente (incluindo quantidade de meses, modo contínuo e datas)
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

      const allCommTxs = [...preservedTxs.map((t) =>
        t.installmentNumber > 0
          ? { ...t, totalInstallments: isIndefinite ? undefined : targetTotalCount }
          : t
      ), ...rebuiltPendingTxs];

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

  // Antecipação de Parcelas com Desconto (Estilo Nubank / Inter)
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
      // 1. Update card
      const updatedCards = prev.cards.map((c) =>
        c.id === cardId ? { ...c, ...updatedCardData } : c
      );

      // 2. Update pending transactions linked to this card with safe month day clamping & updated paidBy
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

      // 3. Update commitments linked to this card (recalculate endDate to match new dueDay)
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
    setState((prev) => {
      const nowIso = new Date().toISOString();
      const remainingCards = prev.cards.filter((c) => c.id !== cardId);
      const fallbackCard = remainingCards[0] || null;

      // Safely reassign or clean transactions & commitments linked to deleted card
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
    showToast('Cartão removido e lançamentos atualizados.');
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
        // Mapeamento inteligente de categoria da Caixinha para o plano de contas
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
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      deletedIds: { ...(prev.deletedIds || {}), [goalId]: nowIso },
      goals: prev.goals.filter((g) => g.id !== goalId)
    }));
    showToast('Meta removida.');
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

  // Liquidação do Acerto Mensal do Casal com 1 Clique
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

      // Marca automaticamente a tarefa de fechamento/acerto no Checklist do Mês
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

      // Desmarca automaticamente a tarefa de fechamento/acerto no Checklist do Mês para refletir a reabertura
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

      const mapCardId = (cid) => {
        if (!cid) return '';
        if (cid === 'card-2') return 'card-inter';
        if (cid === 'card-1' || cid === 'card-3') return 'card-nubank';
        return cid;
      };

      const sanitizedCards = Array.isArray(parsedState.cards)
        ? parsedState.cards
        : INITIAL_STATE.cards;

      const sanitizedTransactions = Array.isArray(parsedState.transactions)
        ? parsedState.transactions.map((t) => ({ ...t, cardId: mapCardId(t.cardId) }))
        : INITIAL_STATE.transactions;

      const sanitizedCommitments = Array.isArray(parsedState.commitments)
        ? parsedState.commitments.map((c) => ({ ...c, cardId: mapCardId(c.cardId) }))
        : INITIAL_STATE.commitments;

      const importedBase = sanitizeAndRepairCommitmentsState({
        ...INITIAL_STATE,
        ...parsedState,
        version: parsedState.version || '2.0.0',
        cards: sanitizedCards,
        transactions: sanitizedTransactions,
        commitments: sanitizedCommitments,
        couple: {
          ...INITIAL_STATE.couple,
          ...(parsedState.couple || {})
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
        showToast('Backup JSON restaurado com sucesso! ✨');
      }
    } catch (err) {
      console.error('Erro na importação de backup:', err);
      alert('Falha ao processar arquivo de backup.');
    }
  };

  const handleResetToDemo = () => {
    if (
      window.confirm(
        'Tem certeza de que deseja restaurar os dados de demonstração? Todas as suas alterações, contas, metas e rendas cadastradas serão substituídas pelo modelo inicial.'
      )
    ) {
      setState({
        ...INITIAL_STATE,
        transactions: syncMonthIncomeAndTitheTransactions(
          INITIAL_STATE,
          INITIAL_STATE.selectedMonth || '2026-11'
        )
      });
      showToast('Dados de demonstração restaurados!');
    }
  };

  const handleClearAllData = () => {
    if (
      window.confirm(
        'Atenção: deseja zerar TODOS os dados financeiros (lançamentos, parcelamentos, cartões, metas, rendas extras e salários)?\n\nRecomendamos exportar um backup .json antes se quiser guardar o histórico atual. Essa ação não pode ser desfeita.'
      )
    ) {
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
      showToast('Sistema zerado! Pronto para registrar seus gastos reais.');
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

  const selectedCardInModal = state.cards.find((c) => c.id === txForm.cardId);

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
    <div className="app-shell">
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
          {isSupabaseConfigured(supabaseConfig) && (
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
            <span>FinanPro v{state.version}</span>
            <span>Wesley &amp; {state.couple.partner2Name}</span>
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
            {isSupabaseConfigured(supabaseConfig) && (
              <button
                className="btn btn-sm btn-outline"
                style={{ gap: '6px' }}
                title="Status da Sincronização em Nuvem (Supabase). Clique para buscar atualizações."
                onClick={() => handlePullFromCloud()}
              >
                <i
                  className={`fa-solid ${cloudSyncStatus === 'syncing'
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

      {/* BOTTOM SHEET MOBILE: MENU "MAIS" (CARTÕES, CASAL, METAS, CONFIGURAÇÕES & UTILIDADES) */}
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
            </div>
          </div>
        </div>
      )}

      {/* MODAL GLOBAL: NOVA OU EDITAR DESPESA / RECEITA AVULSA */}
      {txModal.open && (
        <div
          className="modal-backdrop"
          onClick={() =>
            setTxModal({ open: false, type: 'expense', editingId: null, commitmentId: null })
          }
        >
          <div
            className="modal-box lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>
                <i
                  className={`fa-solid ${txModal.editingId
                      ? 'fa-pen-to-square text-emerald'
                      : txForm.type === 'income'
                        ? 'fa-arrow-trend-up text-emerald'
                        : 'fa-credit-card'
                    }`}
                ></i>{' '}
                {txModal.editingId
                  ? 'Editar Lançamento Existente'
                  : txForm.type === 'income'
                    ? 'Nova Receita / Entrada no Mês'
                    : 'Cadastrar Gasto (Cartão de Crédito / Pix)'}
              </h3>
              <button
                className="close-btn"
                onClick={() =>
                  setTxModal({ open: false, type: 'expense', editingId: null, commitmentId: null })
                }
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={handleSaveTransaction} className="modal-body">
              {!txModal.editingId && (
                <div
                  style={{
                    display: 'flex',
                    gap: '8px',
                    marginBottom: '12px',
                    background: 'var(--bg-subtle)',
                    padding: '4px',
                    borderRadius: '10px'
                  }}
                >
                  <button
                    type="button"
                    className={`btn btn-sm ${txForm.type === 'expense' ? 'btn-primary' : 'btn-outline'}`}
                    style={{ flex: 1, border: 'none' }}
                    onClick={() =>
                      setTxForm((prev) => ({
                        ...prev,
                        type: 'expense',
                        category: CATEGORIES[0]?.id || 'moradia'
                      }))
                    }
                  >
                    <i className="fa-solid fa-arrow-trend-down"></i> Despesa / Gasto
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${txForm.type === 'income' ? 'btn-primary' : 'btn-outline'}`}
                    style={{ flex: 1, border: 'none' }}
                    onClick={() =>
                      setTxForm((prev) => ({
                        ...prev,
                        type: 'income',
                        category: INCOME_CATEGORIES[0]?.id || 'salario',
                        paymentMethod: 'PIX'
                      }))
                    }
                  >
                    <i className="fa-solid fa-arrow-trend-up"></i> Receita / Entrada
                  </button>
                </div>
              )}
              {/* LINHA 1: DESCRIÇÃO (2fr) + VALOR COM MÁSCARA AUTOMÁTICA (1fr) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '2fr 1fr',
                  gap: '12px',
                  alignItems: 'end',
                  marginBottom: '12px'
                }}
              >
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="tx-title">Descrição da Compra ou Conta *</label>
                  <input
                    id="tx-title"
                    type="text"
                    required
                    placeholder={
                      txForm.type === 'income'
                        ? 'Ex: Salário, Freelance...'
                        : 'Ex: Supermercado, Plano de Saúde, Farmácia...'
                    }
                    value={txForm.title}
                    onChange={(e) => setTxForm({ ...txForm, title: e.target.value })}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="tx-amount">
                    {txForm.installmentMode === 'indefinite'
                      ? 'Valor Mensal Fixo (R$) *'
                      : txForm.installmentMode === 'installment'
                      ? txForm.installmentValueMode === 'monthly'
                        ? 'Valor da Parcela (R$) *'
                        : 'Valor Total (R$) *'
                      : 'Valor (R$) *'}
                  </label>
                  <CurrencyInput
                    id="tx-amount"
                    required
                    placeholder="0,00"
                    value={txForm.amount}
                    onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })}
                    style={{ fontWeight: 700, fontSize: '15px', color: 'var(--primary)' }}
                  />
                </div>
              </div>

              {/* LINHA 2: FORMA DE PAGAMENTO + CONDIÇÃO (À VISTA / PARCELADO / FIXA SEM FIM) LADO A LADO */}
              {txForm.type === 'expense' ? (
                <>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: !txModal.editingId ? '1.15fr 1fr' : '1fr',
                      gap: '12px',
                      marginBottom: '10px'
                    }}
                  >
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label htmlFor="tx-method">Forma de Pagamento</label>
                      <div
                        id="tx-method"
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(4, 1fr)',
                          gap: '6px'
                        }}
                      >
                        {[
                          { id: 'Cartão de Crédito', label: '💳 Cartão' },
                          { id: 'PIX', label: '💠 PIX' },
                          { id: 'Cartão de Débito', label: '💳 Débito' },
                          { id: 'Boleto', label: '📄 Boleto' }
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            className={`btn btn-sm ${
                              txForm.paymentMethod === m.id ? 'btn-primary' : 'btn-outline'
                            }`}
                            style={{ padding: '7px 6px', fontSize: '12px' }}
                            onClick={() => {
                              if (m.id === 'Cartão de Crédito' && state.cards[0]) {
                                handleSelectCardInTxModal(txForm.cardId || state.cards[0].id);
                              }
                              setTxForm((prev) => ({
                                ...prev,
                                paymentMethod: m.id
                              }));
                            }}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {!txModal.editingId && (
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label>Frequência / Parcelamento</label>
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(3, 1fr)',
                            gap: '6px'
                          }}
                        >
                          <button
                            type="button"
                            className={`btn btn-sm ${
                              txForm.installmentMode === 'single' || !txForm.installmentMode
                                ? 'btn-primary'
                                : 'btn-outline'
                            }`}
                            style={{ padding: '7px 6px', fontSize: '12px' }}
                            onClick={() =>
                              setTxForm((prev) => ({
                                ...prev,
                                installmentMode: 'single',
                                installmentsCount: 1
                              }))
                            }
                          >
                            À Vista (1x)
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${
                              txForm.installmentMode === 'installment' ? 'btn-primary' : 'btn-outline'
                            }`}
                            style={{ padding: '7px 6px', fontSize: '12px' }}
                            onClick={() =>
                              setTxForm((prev) => ({
                                ...prev,
                                installmentMode: 'installment',
                                installmentsCount:
                                  Number(prev.installmentsCount) > 1 ? prev.installmentsCount : 2
                              }))
                            }
                          >
                            🔄 Parcelado
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${
                              txForm.installmentMode === 'indefinite' ? 'btn-primary' : 'btn-outline'
                            }`}
                            style={{ padding: '7px 6px', fontSize: '12px' }}
                            title="Para contas contínuas sem data final (ex: Plano de Saúde, Condomínio, Internet, Academia)"
                            onClick={() =>
                              setTxForm((prev) => ({
                                ...prev,
                                installmentMode: 'indefinite'
                              }))
                            }
                          >
                            ♾️ Fixa Mensal
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* FAIXA EXPANSÍVEL QUANDO PARCELADO OU FIXA CONTÍNUA */}
                  {!txModal.editingId && txForm.installmentMode === 'indefinite' && (
                    <div
                      style={{
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '10px',
                        padding: '8px 12px',
                        marginBottom: '10px',
                        fontSize: '12px',
                        color: 'var(--primary)',
                        fontWeight: 600
                      }}
                    >
                      <i className="fa-solid fa-infinity"></i> Gasto recorrente contínuo (sem data para finalizar) — será gerado automaticamente todos os meses por{' '}
                      <strong>{formatCurrency(txForm.amount || 0)}/mês</strong>.
                    </div>
                  )}

                  {!txModal.editingId && txForm.installmentMode === 'installment' && (
                    <div
                      style={{
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '10px',
                        padding: '9px 12px',
                        marginBottom: '10px'
                      }}
                    >
                      <div className="flex-between wrap" style={{ gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', gap: '4px' }}>
                            <button
                              type="button"
                              className={`btn btn-sm ${
                                txForm.installmentValueMode === 'monthly' ? 'btn-soft' : 'btn-outline'
                              }`}
                              style={{ padding: '4px 8px', fontSize: '11.5px' }}
                              onClick={() =>
                                setTxForm((prev) => ({ ...prev, installmentValueMode: 'monthly' }))
                              }
                            >
                              Valor Mensal
                            </button>
                            <button
                              type="button"
                              className={`btn btn-sm ${
                                txForm.installmentValueMode !== 'monthly' ? 'btn-soft' : 'btn-outline'
                              }`}
                              style={{ padding: '4px 8px', fontSize: '11.5px' }}
                              onClick={() =>
                                setTxForm((prev) => ({ ...prev, installmentValueMode: 'total' }))
                              }
                            >
                              Valor Total
                            </button>
                          </div>
                          <label htmlFor="tx-inst-count" style={{ fontSize: '12px', margin: 0, fontWeight: 600 }}>
                            Meses:
                          </label>
                          <select
                            id="tx-inst-count"
                            value={txForm.installmentsCount || 2}
                            onChange={(e) =>
                              setTxForm((prev) => ({
                                ...prev,
                                installmentsCount: Number(e.target.value)
                              }))
                            }
                            style={{ padding: '4px 8px', fontSize: '12.5px', width: 'auto' }}
                          >
                            {Array.from({ length: 47 }, (_, i) => i + 2).map((n) => (
                              <option key={n} value={n}>
                                {n}x
                              </option>
                            ))}
                          </select>
                        </div>

                        {Number(txForm.amount) > 0 && (
                          <div style={{ fontSize: '12px', color: 'var(--primary)', fontWeight: 600 }}>
                            {(() => {
                              const count = txForm.installmentsCount || 2;
                              const totalCalc =
                                txForm.installmentValueMode === 'monthly'
                                  ? Number((Number(txForm.amount) * count).toFixed(2))
                                  : Number(txForm.amount);
                              const sched = generateInstallmentSchedule(
                                totalCalc,
                                count,
                                txForm.dueDate
                              );
                              const lastDue = sched[sched.length - 1]?.dueDate;
                              return (
                                <>
                                  <i className="fa-solid fa-calendar-check"></i>{' '}
                                  {sched.length}x de {formatCurrency(sched[0]?.amount)} (Total:{' '}
                                  {formatCurrency(totalCalc)}) · Até{' '}
                                  {getMonthLabel((lastDue || '').slice(0, 7))}
                                </>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* BLOCO UNIFICADO DO CARTÃO OU PAGAMENTO DIRETO */}
                  {txForm.paymentMethod === 'Cartão de Crédito' ? (
                    <div
                      style={{
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '12px',
                        padding: '10px 12px',
                        marginBottom: '10px'
                      }}
                    >
                      <div className="form-grid-2" style={{ marginBottom: '8px' }}>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label htmlFor="tx-card">Qual Cartão? *</label>
                          <select
                            id="tx-card"
                            value={txForm.cardId}
                            onChange={(e) => handleSelectCardInTxModal(e.target.value)}
                          >
                            {state.cards.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} (Fecha dia {c.closingDay})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label htmlFor="tx-purchase-date">Data da Compra *</label>
                          <input
                            id="tx-purchase-date"
                            type="date"
                            required
                            value={txForm.purchaseDate || txForm.dueDate}
                            onChange={(e) => {
                              const newPurchaseDate = e.target.value;
                              const chosen =
                                state.cards.find((c) => c.id === txForm.cardId) || state.cards[0];
                              const calc = computeCardInvoiceDueDate(newPurchaseDate, chosen);
                              setTxForm((prev) => ({
                                ...prev,
                                purchaseDate: newPurchaseDate,
                                dueDate: calc.dueDate,
                                fundedMonth: calc.purchaseYm
                              }));
                            }}
                          />
                        </div>
                      </div>

                      <div
                        className="flex-between wrap"
                        style={{
                          paddingTop: '8px',
                          borderTop: '1px dashed var(--border-color)',
                          gap: '8px',
                          fontSize: '12px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <i
                            className="fa-solid fa-calendar-day"
                            style={{ color: selectedCardInModal?.color || 'var(--primary)' }}
                          ></i>
                          <span>
                            Fatura vence em <strong>{formatDateBR(txForm.dueDate)}</strong>
                            {selectedCardInModal &&
                              computeCardInvoiceDueDate(
                                txForm.purchaseDate || txForm.dueDate,
                                selectedCardInModal
                              ).isAfterClosing && (
                                <span style={{ color: 'var(--primary)', fontWeight: 700 }}>
                                  {' '}(Mês seguinte · após dia {selectedCardInModal.closingDay})
                                </span>
                              )}
                          </span>
                          <input
                            id="tx-date"
                            type="date"
                            aria-label="Vencimento da Fatura"
                            value={txForm.dueDate}
                            onChange={(e) => setTxForm({ ...txForm, dueDate: e.target.value })}
                            style={{
                              width: '28px',
                              height: '24px',
                              padding: '0 4px',
                              border: 'none',
                              background: 'transparent',
                              cursor: 'pointer'
                            }}
                            title="Ajustar data de vencimento manualmente"
                          />
                        </div>

                        <label className="checkbox-inline" htmlFor="tx-cdi-reserve" style={{ margin: 0 }}>
                          <input
                            id="tx-cdi-reserve"
                            type="checkbox"
                            checked={Boolean(txForm.alreadyFundedInCdi)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              const pYm = (txForm.purchaseDate || txForm.dueDate || state.selectedMonth).slice(0, 7);
                              setTxForm((prev) => ({
                                ...prev,
                                alreadyFundedInCdi: checked,
                                fundedMonth: checked ? pYm : ''
                              }));
                            }}
                          />
                          <span>
                            <strong>💰 Já guardado no CDI</strong>
                          </span>
                        </label>
                      </div>
                    </div>
                  ) : (
                    <div className="form-grid-3" style={{ marginBottom: '10px' }}>
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="tx-purchase-date-direct">Data do Gasto / Compra *</label>
                        <input
                          id="tx-purchase-date-direct"
                          type="date"
                          required
                          value={txForm.purchaseDate || txForm.dueDate}
                          onChange={(e) => {
                            const nextPurchase = e.target.value;
                            setTxForm((prev) => ({
                              ...prev,
                              purchaseDate: nextPurchase,
                              dueDate:
                                !prev.dueDate || prev.dueDate === prev.purchaseDate
                                  ? nextPurchase
                                  : prev.dueDate
                            }));
                          }}
                        />
                      </div>
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="tx-date">Vencimento / Pagamento *</label>
                        <input
                          id="tx-date"
                          type="date"
                          required
                          value={txForm.dueDate}
                          onChange={(e) => setTxForm({ ...txForm, dueDate: e.target.value })}
                        />
                      </div>
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="tx-paidby-direct">Quem Pagou? *</label>
                        <select
                          id="tx-paidby-direct"
                          value={txForm.paidBy}
                          onChange={(e) => setTxForm({ ...txForm, paidBy: e.target.value })}
                        >
                          <option value="partner1">{state.couple.partner1Name}</option>
                          <option value="partner2">{state.couple.partner2Name}</option>
                        </select>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="form-group" style={{ marginBottom: '10px' }}>
                  <label htmlFor="tx-date">Data do Recebimento *</label>
                  <input
                    id="tx-date"
                    type="date"
                    required
                    value={txForm.dueDate}
                    onChange={(e) => setTxForm({ ...txForm, dueDate: e.target.value })}
                  />
                </div>
              )}

              {/* CATEGORIA (COM ATALHO + NOVA / EDITAR), DIVISÃO E SITUAÇÃO EM 1 LINHA LARGA */}
              {quickCatEditor && txForm.type === 'expense' && (
                <div
                  style={{
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--primary)',
                    borderRadius: '10px',
                    padding: '8px 10px',
                    marginBottom: '10px',
                    display: 'flex',
                    gap: '8px',
                    alignItems: 'center',
                    flexWrap: 'wrap'
                  }}
                >
                  <input
                    id="quick-cat-name"
                    type="text"
                    aria-label="Nome da categoria"
                    placeholder="Nome da categoria (ex: Pets, Academia...)"
                    value={quickCatEditor.name}
                    onChange={(e) =>
                      setQuickCatEditor({ ...quickCatEditor, name: e.target.value })
                    }
                    style={{ flex: 1, minWidth: '160px', padding: '5px 8px', fontSize: '12.5px' }}
                  />
                  <input
                    id="quick-cat-color"
                    type="color"
                    aria-label="Cor da categoria"
                    value={quickCatEditor.color || '#3b82f6'}
                    onChange={(e) =>
                      setQuickCatEditor({ ...quickCatEditor, color: e.target.value })
                    }
                    style={{ width: '36px', height: '32px', padding: '2px' }}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      if (!quickCatEditor.name.trim()) return;
                      handleSaveCategory(quickCatEditor);
                      setQuickCatEditor(null);
                    }}
                  >
                    Salvar Categoria
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline"
                    onClick={() => setQuickCatEditor(null)}
                  >
                    Cancelar
                  </button>
                </div>
              )}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1.35fr 1.15fr 0.9fr',
                  gap: '12px'
                }}
              >
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <div className="flex-between" style={{ marginBottom: '4px' }}>
                    <label htmlFor="tx-cat" style={{ margin: 0 }}>Categoria</label>
                    {txForm.type === 'expense' && (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          className="btn-link"
                          style={{ fontSize: '11px' }}
                          onClick={() =>
                            setQuickCatEditor({
                              id: '',
                              name: '',
                              icon: 'fa-tags',
                              color: '#3b82f6',
                              isNew: true
                            })
                          }
                        >
                          + Nova
                        </button>
                        <button
                          type="button"
                          className="btn-link"
                          style={{ fontSize: '11px' }}
                          onClick={() => {
                            const curr = activeCategories.find((c) => c.id === txForm.category);
                            if (curr) setQuickCatEditor({ ...curr, isNew: false });
                          }}
                        >
                          ✏️ Editar
                        </button>
                      </div>
                    )}
                  </div>
                  <select
                    id="tx-cat"
                    value={txForm.category}
                    onChange={(e) => setTxForm({ ...txForm, category: e.target.value })}
                  >
                    {(txForm.type === 'income' ? INCOME_CATEGORIES : activeCategories).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="tx-owner">
                    {txForm.type === 'income' ? 'Quem recebeu?' : 'Divisão'}
                  </label>
                  <select
                    id="tx-owner"
                    value={txForm.owner}
                    onChange={(e) => setTxForm({ ...txForm, owner: e.target.value })}
                  >
                    {txForm.type !== 'income' && (
                      <option value="joint">🏠 Casal (Conjunto)</option>
                    )}
                    <option value="partner1">👤 {state.couple.partner1Name}</option>
                    <option value="partner2">👤 {state.couple.partner2Name}</option>
                  </select>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="tx-status">Situação</label>
                  <select
                    id="tx-status"
                    value={txForm.status}
                    onChange={(e) => setTxForm({ ...txForm, status: e.target.value })}
                  >
                    <option value="pending">
                      {txForm.type === 'income'
                        ? '⏳ A Receber'
                        : txForm.paymentMethod === 'Cartão de Crédito'
                        ? '💳 Na Fatura'
                        : '⏳ Pendente'}
                    </option>
                    <option value="paid">
                      {txForm.type === 'income' ? '✅ Recebido' : '✅ Quitado'}
                    </option>
                  </select>
                </div>
              </div>

              {txModal.editingId && txModal.commitmentId && (
                <div className="form-group" style={{ marginTop: '10px' }}>
                  <label className="checkbox-label" htmlFor="tx-propagate-comm">
                    <input
                      id="tx-propagate-comm"
                      type="checkbox"
                      checked={Boolean(txForm.propagateToPendingInstallments)}
                      onChange={(e) =>
                        setTxForm({
                          ...txForm,
                          propagateToPendingInstallments: e.target.checked
                        })
                      }
                    />
                    <span>
                      Propagar descrição, categoria, cartão e divisão para as demais parcelas
                      pendentes deste parcelamento
                    </span>
                  </label>
                </div>
              )}

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    setTxModal({
                      open: false,
                      type: 'expense',
                      editingId: null,
                      commitmentId: null
                    })
                  }
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary">
                  <i className="fa-solid fa-check"></i>{' '}
                  {txModal.editingId ? 'Salvar Alterações' : 'Salvar Gasto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CENTRAL DE RELATÓRIOS MENSAL E ANUAL (PDF / IMPRESSÃO) */}
      {isReportModalOpen && (
        <Suspense fallback={null}>
          <ReportPrintModal state={state} onClose={() => setIsReportModalOpen(false)} />
        </Suspense>
      )}

      {/* MODAL: DEFINIR RENDA ESPECÍFICA DO MÊS */}
      {isMonthIncomeModalOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setIsMonthIncomeModalOpen(false)}
        >
          <div
            className="modal-box lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>
                <i className="fa-solid fa-money-bill-wave text-emerald"></i> Renda de{' '}
                {getMonthLabel(state.selectedMonth)}
              </h3>
              <button
                className="close-btn"
                onClick={() => setIsMonthIncomeModalOpen(false)}
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <form onSubmit={handleSaveMonthIncome} className="modal-body">
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0 }}>
                Defina quanto você e seu cônjuge receberam em{' '}
                <strong>{getMonthLabel(state.selectedMonth)}</strong>. Esta alteração se aplica{' '}
                <strong>apenas a este mês</strong>, mantendo intacto o histórico dos outros meses.
              </p>

              <div className="form-grid-2">
                <div className="form-group">
                  <label htmlFor="m-p1-inc">
                    Salário de {state.couple.partner1Name} (R$) *
                  </label>
                  <CurrencyInput
                    id="m-p1-inc"
                    required
                    placeholder="6.500,00"
                    value={monthIncomeForm.partner1Income}
                    onChange={(e) =>
                      setMonthIncomeForm({
                        ...monthIncomeForm,
                        partner1Income: e.target.value
                      })
                    }
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="m-p2-inc">
                    Salário de {state.couple.partner2Name} (R$) *
                  </label>
                  <CurrencyInput
                    id="m-p2-inc"
                    required
                    placeholder="5.500,00"
                    value={monthIncomeForm.partner2Income}
                    onChange={(e) =>
                      setMonthIncomeForm({
                        ...monthIncomeForm,
                        partner2Income: e.target.value
                      })
                    }
                  />
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="m-don-inc">
                  Doações Esporádicas / Especiais deste Mês (R$)
                </label>
                <CurrencyInput
                  id="m-don-inc"
                  placeholder="0,00"
                  value={monthIncomeForm.donationAmount}
                  onChange={(e) =>
                    setMonthIncomeForm({
                      ...monthIncomeForm,
                      donationAmount: e.target.value
                    })
                  }
                />
              </div>

              {/* SIMULAÇÃO EM TEMPO REAL DAS PRIMÍCIAS DESTE MÊS */}
              {(() => {
                const ym = state.selectedMonth;
                const p1 = Number(monthIncomeForm.partner1Income) || 0;
                const p2 = Number(monthIncomeForm.partner2Income) || 0;
                const don = Number(monthIncomeForm.donationAmount) || 0;
                const tithePct = state.couple.titheEnabled
                  ? Number(state.couple.tithePercent ?? 10)
                  : 0;
                const p1Off = state.couple.titheEnabled
                  ? Number(state.couple.partner1OfferingPercent ?? 5)
                  : 0;
                const p2Off = state.couple.titheEnabled
                  ? Number(state.couple.partner2OfferingPercent ?? 5)
                  : 0;

                const monthExtras = (state.extraIncomes || []).filter((i) => i.date?.startsWith(ym));
                const p1Extra = state.couple.includeExtraInTithe
                  ? monthExtras
                    .filter(
                      (i) =>
                        i.owner === 'partner1' &&
                        i.status === 'received' &&
                        i.applyTitheAndOffering !== false
                    )
                    .reduce((a, i) => a + Number(i.amount || 0), 0)
                  : 0;
                const p2Extra = state.couple.includeExtraInTithe
                  ? monthExtras
                    .filter(
                      (i) =>
                        i.owner === 'partner2' &&
                        i.status === 'received' &&
                        i.applyTitheAndOffering !== false
                    )
                    .reduce((a, i) => a + Number(i.amount || 0), 0)
                  : 0;
                const totalExtraM = p1Extra + p2Extra;

                const p1TitheTotal = Number((((p1 + p1Extra) * (tithePct + p1Off)) / 100).toFixed(2));
                const p2TitheTotal = Number((((p2 + p2Extra) * (tithePct + p2Off)) / 100).toFixed(2));
                const totalIncomeM = p1 + p2 + totalExtraM;
                const totalTitheDon = Number((p1TitheTotal + p2TitheTotal + don).toFixed(2));
                const netIncomeM = totalIncomeM - totalTitheDon;

                return (
                  <div className="installment-plan-box" style={{ background: 'var(--bg-subtle)' }}>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: '12px',
                        marginBottom: '8px',
                        color: 'var(--text-main)'
                      }}
                    >
                      <i className="fa-solid fa-calculator text-emerald"></i> Simulação de Primícias em{' '}
                      {getMonthLabel(state.selectedMonth)}:
                    </div>
                    <div className="form-grid-3">
                      <div className="preview-pill">
                        <span>Renda Total (Salários{totalExtraM > 0 ? ' + Extras' : ''})</span>
                        <strong className="text-emerald">{formatCurrency(totalIncomeM)}</strong>
                      </div>
                      <div className="preview-pill">
                        <span>Dízimo + Oferta Casal</span>
                        <strong style={{ color: '#059669' }}>{formatCurrency(totalTitheDon)}</strong>
                        <small>
                          10% + {p1Off}% / {p2Off}%
                        </small>
                      </div>
                      <div className="preview-pill">
                        <span>Sobra Líquida</span>
                        <strong className="text-emerald">{formatCurrency(netIncomeM)}</strong>
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setIsMonthIncomeModalOpen(false)}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary">
                  <i className="fa-solid fa-check"></i> Salvar Renda de{' '}
                  {getMonthLabel(state.selectedMonth)}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL VISUAL: PASSO A PASSO PARA INSTALAR NO IPHONE (SAFARI) & CELULAR */}
      {isPwaGuideModalOpen && (
        <div className="modal-backdrop" onClick={() => setIsPwaGuideModalOpen(false)}>
          <div
            className="modal-box"
            style={{ maxWidth: '500px', width: '94%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3>
                <i className="fa-brands fa-apple"></i> Instalar FinanPro! no iPhone / Celular
              </h3>
              <button className="close-btn" onClick={() => setIsPwaGuideModalOpen(false)}>
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div className="modal-body">
              {pwaEnv.isInAppBrowser && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    background: '#fef3c7',
                    color: '#92400e',
                    border: '1px solid #f59e0b',
                    marginBottom: '14px',
                    fontSize: '13px'
                  }}
                >
                  <strong>⚠️ Você abriu por dentro do WhatsApp / Rede Social!</strong>
                  <p style={{ margin: '4px 0 8px 0', fontSize: '12.5px' }}>
                    O navegador interno bloqueia a instalação. Toque no ícone do{' '}
                    <strong>Safari (bússola)</strong> no canto inferior direito ou copie o link abaixo
                    e cole no <strong>Safari</strong>:
                  </p>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      if (navigator.clipboard && window.location?.href) {
                        navigator.clipboard.writeText(window.location.href);
                        showToast('Link copiado! Agora abra o Safari e cole no endereço.');
                      }
                    }}
                  >
                    <i className="fa-regular fa-copy"></i> Copiar Link p/ Abrir no Safari
                  </button>
                </div>
              )}

              <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
                No <strong>iPhone (iOS)</strong>, a Apple faz a instalação direto pelo menu do{' '}
                <strong>Safari</strong> em 3 toques rápidos:
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '12px',
                    borderRadius: '12px',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-color)'
                  }}
                >
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      background: 'var(--primary)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      flexShrink: 0
                    }}
                  >
                    1
                  </div>
                  <div style={{ fontSize: '13px' }}>
                    Abra este site no <strong>Safari</strong> e toque no botão{' '}
                    <strong>Compartilhar</strong>{' '}
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '1px 7px',
                        borderRadius: '6px',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--border-color)',
                        fontWeight: 700
                      }}
                    >
                      <i className="fa-solid fa-arrow-up-from-bracket text-emerald"></i>
                    </span>{' '}
                    (quadradinho com seta para cima na barra do Safari).
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '12px',
                    borderRadius: '12px',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-color)'
                  }}
                >
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      background: 'var(--primary)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      flexShrink: 0
                    }}
                  >
                    2
                  </div>
                  <div style={{ fontSize: '13px' }}>
                    Role a lista de opções para cima e toque em{' '}
                    <strong>
                      <i className="fa-regular fa-square-plus text-emerald"></i> Adicionar à Tela de
                      Início
                    </strong>
                    .
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '12px',
                    borderRadius: '12px',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-color)'
                  }}
                >
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      background: 'var(--primary)',
                      color: '#fff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      flexShrink: 0
                    }}
                  >
                    3
                  </div>
                  <div style={{ fontSize: '13px' }}>
                    Confirme tocando em <strong>Adicionar</strong> no canto superior direito. Pronto!
                    O ícone verde do <strong>FinanPro!</strong> aparecerá junto com seus aplicativos!
                  </div>
                </div>
              </div>

              {!pwaEnv.isIOS && (
                <p
                  style={{
                    marginTop: '12px',
                    fontSize: '12px',
                    color: 'var(--text-muted)',
                    background: 'var(--bg-subtle)',
                    padding: '8px 10px',
                    borderRadius: '8px'
                  }}
                >
                  <i className="fa-brands fa-android text-emerald"></i> <strong>No Android:</strong>{' '}
                  toque nos 3 pontinhos <strong>⋮</strong> do Chrome e escolha{' '}
                  <strong>&quot;Instalar aplicativo&quot;</strong> ou{' '}
                  <strong>&quot;Adicionar à tela inicial&quot;</strong>.
                </p>
              )}

              <div className="modal-footer" style={{ marginTop: '16px' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  onClick={() => setIsPwaGuideModalOpen(false)}
                >
                  Entendi! Vou adicionar agora
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TOAST DE FEEDBACK */}
      {toast && (
        <div className="toast-notification">
          <i className="fa-solid fa-circle-check"></i>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
