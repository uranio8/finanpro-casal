import { useState, useEffect, useRef, useCallback } from 'react';
import { INITIAL_STATE } from '../data/initialState';
import { syncMonthIncomeAndTitheTransactions } from '../utils/formatters';
import { sanitizeAndRepairCommitmentsState } from '../utils/stateMigration';
import {
  getSupabaseConfig,
  saveSupabaseConfig,
  isSupabaseConfigured,
  pushStateToSupabase,
  pullStateFromSupabase,
  checkRemoteUpdatedAt,
  mergeCloudAndLocalState,
  extractPairingFromLocation,
  subscribeCoupleRealtime
} from '../utils/supabaseSync';

export function useSupabaseCloudSync({
  state,
  setState,
  storageKey,
  isBusyEditing = false,
  showToast
}) {
  const pairedOnLoadRef = useRef(false);
  const [supabaseConfig, setSupabaseConfig] = useState(() => {
    const baseCfg = getSupabaseConfig();
    const pairing = extractPairingFromLocation();
    if (pairing && pairing.coupleCode) {
      pairedOnLoadRef.current = true;
      return saveSupabaseConfig({
        ...baseCfg,
        ...(pairing.url ? { url: pairing.url } : {}),
        ...(pairing.anonKey ? { anonKey: pairing.anonKey } : {}),
        coupleCode: pairing.coupleCode,
        autoSync: true,
        lastSyncAt: null
      });
    }
    return baseCfg;
  });
  const [cloudSyncStatus, setCloudSyncStatus] = useState('idle'); // 'idle' | 'syncing' | 'synced' | 'error'
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const skipNextAutoPushRef = useRef(false);
  const hasMountedRef = useRef(false);
  const lastSyncedAtRef = useRef(supabaseConfig?.lastSyncAt || null);
  const isPushPendingRef = useRef(false);
  const isPushingNowRef = useRef(false);
  const hasDirtyPushRef = useRef(false);
  const hasPendingOfflineChangesRef = useRef(false);
  const latestStateRef = useRef(state);
  const latestConfigRef = useRef(supabaseConfig);

  latestStateRef.current = state;
  latestConfigRef.current = supabaseConfig;

  const cfgUrl = supabaseConfig?.url || '';
  const cfgAnonKey = supabaseConfig?.anonKey || '';
  const cfgCoupleCode = supabaseConfig?.coupleCode || '';
  const cfgAutoSync = supabaseConfig?.autoSync !== false;
  const isAutoSyncEnabled = isSupabaseConfigured(supabaseConfig) && cfgAutoSync;

  const applyRemoteCloudMerge = useCallback(
    (remotePayload) => {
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
    },
    [setState]
  );

  // Auto-pull inicial do Supabase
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

  const flushPushToCloud = useCallback(
    async ({ keepalive = false } = {}) => {
      const cfg = latestConfigRef.current;
      if (!isSupabaseConfigured(cfg) || cfg.autoSync === false) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        hasPendingOfflineChangesRef.current = true;
        return;
      }
      if (isPushingNowRef.current) return;

      isPushingNowRef.current = true;
      isPushPendingRef.current = true;
      setCloudSyncStatus('syncing');

      try {
        let stateToPush = latestStateRef.current;
        if (!keepalive) {
          const meta = await checkRemoteUpdatedAt(cfg);
          const remoteMs = meta.ok && meta.updatedAt ? new Date(meta.updatedAt).getTime() : 0;
          const localMs = lastSyncedAtRef.current ? new Date(lastSyncedAtRef.current).getTime() : 0;

          if (remoteMs > localMs) {
            const remoteRes = await pullStateFromSupabase(cfg);
            if (remoteRes.ok && remoteRes.payload) {
              stateToPush = mergeCloudAndLocalState(latestStateRef.current, remoteRes.payload);
              skipNextAutoPushRef.current = true;
              applyRemoteCloudMerge(remoteRes.payload);
            }
          }
        }

        const res = await pushStateToSupabase(stateToPush, cfg, { keepalive });
        if (res.ok) {
          hasDirtyPushRef.current = false;
          hasPendingOfflineChangesRef.current = false;
          lastSyncedAtRef.current = res.syncedAt || new Date().toISOString();
          setCloudSyncStatus('synced');
          setSupabaseConfig((prev) =>
            prev.lastSyncAt === res.syncedAt ? prev : { ...prev, lastSyncAt: res.syncedAt }
          );
        } else {
          hasPendingOfflineChangesRef.current = true;
          setCloudSyncStatus('error');
        }
      } finally {
        isPushingNowRef.current = false;
        isPushPendingRef.current = false;
      }
    },
    [applyRemoteCloudMerge]
  );

  // Persistência em localStorage, tema no body e auto-push com debounce
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch (e) {
      console.error('Erro ao salvar localStorage:', e);
    }
    if (typeof document !== 'undefined') {
      document.body.className = state.couple?.theme || 'theme-emerald';
    }

    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }

    if (skipNextAutoPushRef.current) {
      skipNextAutoPushRef.current = false;
      return;
    }

    if (isAutoSyncEnabled) {
      hasDirtyPushRef.current = true;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        hasPendingOfflineChangesRef.current = true;
        return;
      }
      setCloudSyncStatus('syncing');
      isPushPendingRef.current = true;
      const timer = setTimeout(() => {
        flushPushToCloud();
      }, 900);
      return () => {
        isPushPendingRef.current = false;
        clearTimeout(timer);
      };
    }
  }, [state, storageKey, isAutoSyncEnabled, cfgUrl, cfgAnonKey, cfgCoupleCode, flushPushToCloud]);

  // Flush imediato ao minimizar/trocar de app no celular ou fechar a aba
  useEffect(() => {
    if (!isAutoSyncEnabled) return;

    const handlePageExitOrHide = () => {
      if (hasDirtyPushRef.current && typeof navigator !== 'undefined' && navigator.onLine) {
        flushPushToCloud({ keepalive: true });
      }
    };

    const handleVisibilityHide = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        handlePageExitOrHide();
      }
    };

    window.addEventListener('pagehide', handlePageExitOrHide);
    document.addEventListener('visibilitychange', handleVisibilityHide);
    return () => {
      window.removeEventListener('pagehide', handlePageExitOrHide);
      document.removeEventListener('visibilitychange', handleVisibilityHide);
    };
  }, [isAutoSyncEnabled, cfgUrl, cfgAnonKey, cfgCoupleCode, flushPushToCloud]);

  // Background pull quando a aba fica visível e a cada 8s em repouso
  useEffect(() => {
    if (!isAutoSyncEnabled) return;
    let checking = false;

    const checkAndPullIfNewer = async () => {
      if (checking || isPushPendingRef.current || hasDirtyPushRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (isBusyEditing) return;

      checking = true;
      try {
        const cfg = latestConfigRef.current;
        const meta = await checkRemoteUpdatedAt(cfg);
        if (!meta.ok || meta.empty || !meta.updatedAt) return;

        const remoteMs = new Date(meta.updatedAt).getTime();
        const localMs = lastSyncedAtRef.current ? new Date(lastSyncedAtRef.current).getTime() : 0;
        if (remoteMs > localMs) {
          setCloudSyncStatus('syncing');
          const res = await pullStateFromSupabase(cfg);
          if (res.ok && res.payload && !isPushPendingRef.current && !hasDirtyPushRef.current) {
            skipNextAutoPushRef.current = true;
            lastSyncedAtRef.current = res.updatedAt || meta.updatedAt;
            applyRemoteCloudMerge(res.payload);
            setCloudSyncStatus('synced');
            setSupabaseConfig((prev) =>
              prev.lastSyncAt === (res.updatedAt || meta.updatedAt)
                ? prev
                : { ...prev, lastSyncAt: res.updatedAt || meta.updatedAt }
            );
          }
        }
      } finally {
        checking = false;
      }
    };

    const onFocusOrVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        checkAndPullIfNewer();
      }
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const intervalId = setInterval(checkAndPullIfNewer, 8000);

    const unsubscribeRealtime = subscribeCoupleRealtime(latestConfigRef.current, async (record) => {
      if (isPushPendingRef.current || hasDirtyPushRef.current || isPushingNowRef.current) return;
      if (isBusyEditing) return;
      const remoteUpdatedAt = record?.updated_at || null;
      const remoteMs = remoteUpdatedAt ? new Date(remoteUpdatedAt).getTime() : 0;
      const localMs = lastSyncedAtRef.current ? new Date(lastSyncedAtRef.current).getTime() : 0;
      if (remoteMs && remoteMs <= localMs) return;

      if (record?.payload && typeof record.payload === 'object') {
        skipNextAutoPushRef.current = true;
        lastSyncedAtRef.current = remoteUpdatedAt || new Date().toISOString();
        applyRemoteCloudMerge(record.payload);
        setCloudSyncStatus('synced');
        setSupabaseConfig((prev) =>
          prev.lastSyncAt === lastSyncedAtRef.current
            ? prev
            : { ...prev, lastSyncAt: lastSyncedAtRef.current }
        );
      } else {
        checkAndPullIfNewer();
      }
    });

    if (pairedOnLoadRef.current) {
      pairedOnLoadRef.current = false;
      if (showToast) {
        showToast('Dispositivo pareado com o casal! Sincronizando dados... 🔗☁️');
      }
    }

    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      clearInterval(intervalId);
      unsubscribeRealtime();
    };
  }, [
    isAutoSyncEnabled,
    cfgUrl,
    cfgAnonKey,
    cfgCoupleCode,
    isBusyEditing,
    applyRemoteCloudMerge,
    showToast
  ]);

  // Monitoramento de reconexão offline -> online
  useEffect(() => {
    const onOffline = () => setIsOnline(false);
    const onOnline = async () => {
      setIsOnline(true);
      if (
        isSupabaseConfigured(supabaseConfig) &&
        supabaseConfig.autoSync &&
        hasPendingOfflineChangesRef.current
      ) {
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
          if (showToast) showToast('Conexão restaurada! Alterações offline sincronizadas. ☁️');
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
  }, [state, supabaseConfig, setState, showToast]);

  const handleSaveSupabaseConfig = (newCfg) => {
    const saved = saveSupabaseConfig(newCfg);
    setSupabaseConfig(saved);
    if (showToast) showToast('Configuração de nuvem (Supabase) salva!');
  };

  const handlePushToCloud = async (customCfg) => {
    const cfgToUse = customCfg || supabaseConfig;
    if (!isSupabaseConfigured(cfgToUse)) {
      if (showToast) showToast('Preencha a URL, Anon Key e Código do Casal primeiro.');
      return { ok: false };
    }
    setCloudSyncStatus('syncing');
    const res = await pushStateToSupabase(state, cfgToUse);
    if (res.ok) {
      lastSyncedAtRef.current = res.syncedAt || new Date().toISOString();
      setCloudSyncStatus('synced');
      setSupabaseConfig(getSupabaseConfig());
      if (showToast) showToast('Dados sincronizados na nuvem com sucesso! ☁️✨');
    } else {
      setCloudSyncStatus('error');
      if (showToast) showToast('Falha ao enviar para o Supabase. Verifique a tabela e chaves.');
    }
    return res;
  };

  const handlePullFromCloud = async (customCfg) => {
    const cfgToUse = customCfg || supabaseConfig;
    if (!isSupabaseConfigured(cfgToUse)) {
      if (showToast) showToast('Preencha a URL, Anon Key e Código do Casal primeiro.');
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
      if (showToast) showToast('Dados sincronizados e mesclados a partir da nuvem! 📲☁️');
    } else if (res.ok && res.empty) {
      setCloudSyncStatus('idle');
      if (showToast) showToast('Nenhum dado encontrado para este Código do Casal ainda. Envie primeiro!');
    } else {
      setCloudSyncStatus('error');
      if (showToast) showToast('Erro ao buscar dados da nuvem.');
    }
    return res;
  };

  return {
    supabaseConfig,
    cloudSyncStatus,
    isOnline,
    skipNextAutoPushRef,
    isSupabaseConfigured: isSupabaseConfigured(supabaseConfig),
    handleSaveSupabaseConfig,
    handlePushToCloud,
    handlePullFromCloud
  };
}
