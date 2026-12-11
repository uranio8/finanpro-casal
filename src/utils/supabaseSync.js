const SUPABASE_CONFIG_KEY = 'finanpro_supabase_config_v1';

const ENV_SUPABASE_URL = (import.meta.env?.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const ENV_SUPABASE_ANON_KEY = (import.meta.env?.VITE_SUPABASE_ANON_KEY || '').trim();
const ENV_DEFAULT_COUPLE_CODE = (
  import.meta.env?.VITE_SUPABASE_DEFAULT_COUPLE_CODE || 'wesley-beatriz-2026'
).trim();

export function hasEmbeddedSupabaseEnv() {
  return Boolean(ENV_SUPABASE_URL && ENV_SUPABASE_URL.startsWith('http') && ENV_SUPABASE_ANON_KEY);
}

export const SUPABASE_SQL_SETUP = `-- Execute este script no SQL Editor do seu projeto gratuito no Supabase:
CREATE TABLE IF NOT EXISTS public.couple_sync (
  couple_code TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.couple_sync ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow couple_sync public access" ON public.couple_sync;
CREATE POLICY "Allow couple_sync public access"
  ON public.couple_sync
  FOR ALL
  USING (true)
  WITH CHECK (true);

-- Habilita atualização em tempo real entre celulares:
ALTER PUBLICATION supabase_realtime ADD TABLE public.couple_sync;`;

export function getSupabaseConfig() {
  try {
    const raw = localStorage.getItem(SUPABASE_CONFIG_KEY);
    if (!raw) {
      return {
        url: ENV_SUPABASE_URL,
        anonKey: ENV_SUPABASE_ANON_KEY,
        coupleCode: ENV_DEFAULT_COUPLE_CODE,
        autoSync: true,
        lastSyncAt: null
      };
    }
    const parsed = JSON.parse(raw);
    return {
      url: (parsed.url || ENV_SUPABASE_URL || '').trim().replace(/\/+$/, ''),
      anonKey: (parsed.anonKey || ENV_SUPABASE_ANON_KEY || '').trim(),
      coupleCode: (parsed.coupleCode || ENV_DEFAULT_COUPLE_CODE).trim(),
      autoSync: parsed.autoSync !== false,
      lastSyncAt: parsed.lastSyncAt || null
    };
  } catch (e) {
    return {
      url: ENV_SUPABASE_URL,
      anonKey: ENV_SUPABASE_ANON_KEY,
      coupleCode: ENV_DEFAULT_COUPLE_CODE,
      autoSync: true,
      lastSyncAt: null
    };
  }
}

export function saveSupabaseConfig(config) {
  const clean = {
    url: (config.url || ENV_SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    anonKey: (config.anonKey || ENV_SUPABASE_ANON_KEY || '').trim(),
    coupleCode: (config.coupleCode || ENV_DEFAULT_COUPLE_CODE).trim(),
    autoSync: config.autoSync !== false,
    lastSyncAt: config.lastSyncAt || null
  };
  try {
    localStorage.setItem(SUPABASE_CONFIG_KEY, JSON.stringify(clean));
  } catch (e) {
    console.warn('Falha ao salvar configuração Supabase localmente:', e);
  }
  return clean;
}

export function buildCouplePairingLink(customCfg) {
  const cfg = customCfg || getSupabaseConfig();
  if (typeof window === 'undefined' || !isSupabaseConfigured(cfg)) return '';
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  const cleanCode = (cfg.coupleCode || ENV_DEFAULT_COUPLE_CODE).trim();

  if (
    hasEmbeddedSupabaseEnv() &&
    cfg.url.replace(/\/+$/, '') === ENV_SUPABASE_URL &&
    cfg.anonKey === ENV_SUPABASE_ANON_KEY
  ) {
    return `${baseUrl}?pair=${encodeURIComponent(cleanCode)}`;
  }

  const payload = JSON.stringify({
    c: cleanCode,
    u: cfg.url.replace(/\/+$/, ''),
    k: cfg.anonKey
  });
  const encoded = btoa(unescape(encodeURIComponent(payload)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${baseUrl}#pair_cfg=${encoded}`;
}

export function extractPairingFromLocation() {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const pairCode = url.searchParams.get('pair');
    if (pairCode && pairCode.trim()) {
      url.searchParams.delete('pair');
      window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
      return { coupleCode: pairCode.trim() };
    }

    const hash = window.location.hash || '';
    if (hash.startsWith('#pair_cfg=')) {
      const b64url = hash.slice('#pair_cfg='.length).split('&')[0];
      const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const decoded = JSON.parse(decodeURIComponent(escape(atob(padded))));
      window.history.replaceState({}, document.title, url.pathname + url.search);
      if (decoded && decoded.c && decoded.u && decoded.k) {
        return {
          coupleCode: String(decoded.c).trim(),
          url: String(decoded.u).trim().replace(/\/+$/, ''),
          anonKey: String(decoded.k).trim()
        };
      }
    }
  } catch (e) {
    console.warn('Falha ao ler link de pareamento:', e);
  }
  return null;
}

export function subscribeCoupleRealtime(cfg, onRemoteChange) {
  if (
    typeof WebSocket === 'undefined' ||
    !isSupabaseConfigured(cfg) ||
    !cfg.url.startsWith('http')
  ) {
    return () => {};
  }

  let closedByCaller = false;
  let ws = null;
  let heartbeatTimer = null;
  let reconnectTimer = null;
  let refCounter = 1;

  const wsBase = cfg.url.replace(/^http/, 'ws').replace(/\/+$/, '');
  const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(
    cfg.anonKey
  )}&vsn=1.0.0`;
  const topic = `realtime:public:couple_sync:couple_code=eq.${cfg.coupleCode}`;

  const connect = () => {
    if (closedByCaller) return;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      return;
    }

    ws.onopen = () => {
      if (closedByCaller) {
        ws.close();
        return;
      }
      ws.send(
        JSON.stringify({
          topic,
          event: 'phx_join',
          payload: {
            config: {
              broadcast: { self: false },
              presence: { key: '' },
              postgres_changes: [
                {
                  event: '*',
                  schema: 'public',
                  table: 'couple_sync',
                  filter: `couple_code=eq.${cfg.coupleCode}`
                }
              ]
            }
          },
          ref: String(refCounter++)
        })
      );

      heartbeatTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              topic: 'phoenix',
              event: 'heartbeat',
              payload: {},
              ref: String(refCounter++)
            })
          );
        }
      }, 25000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg?.event === 'postgres_changes') {
          const record = msg?.payload?.data?.record || msg?.payload?.record;
          if (onRemoteChange) onRemoteChange(record);
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (!closedByCaller) {
        reconnectTimer = setTimeout(connect, 5000);
      }
    };

    ws.onerror = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    };
  };

  connect();

  return () => {
    closedByCaller = true;
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
  };
}

export function isSupabaseConfigured(cfg = getSupabaseConfig()) {
  return Boolean(
    cfg &&
      cfg.url &&
      cfg.url.startsWith('http') &&
      cfg.anonKey &&
      cfg.coupleCode
  );
}

export async function pushStateToSupabase(state, customCfg, options = {}) {
  const cfg = customCfg || getSupabaseConfig();
  if (!isSupabaseConfigured(cfg)) {
    return { ok: false, reason: 'not_configured' };
  }

  const endpoint = `${cfg.url.replace(/\/+$/, '')}/rest/v1/couple_sync`;
  const nowIso = new Date().toISOString();
  const bodyStr = JSON.stringify({
    couple_code: cfg.coupleCode,
    payload: state,
    updated_at: nowIso
  });
  const canKeepalive = Boolean(options?.keepalive) && bodyStr.length < 60000;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      keepalive: canKeepalive,
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body: bodyStr
    });

    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, status: res.status, error: errText };
    }

    saveSupabaseConfig({ ...cfg, lastSyncAt: nowIso });
    return { ok: true, syncedAt: nowIso };
  } catch (err) {
    return { ok: false, error: err?.message || 'Erro de conexão com o Supabase' };
  }
}

export async function pullStateFromSupabase(customCfg) {
  const cfg = customCfg || getSupabaseConfig();
  if (!isSupabaseConfigured(cfg)) {
    return { ok: false, reason: 'not_configured' };
  }

  const endpoint = `${cfg.url.replace(
    /\/+$/,
    ''
  )}/rest/v1/couple_sync?couple_code=eq.${encodeURIComponent(
    cfg.coupleCode
  )}&select=payload,updated_at&limit=1`;

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`,
        Accept: 'application/json'
      }
    });

    if (!res.ok) {
      const errText = await res.text();
      return { ok: false, status: res.status, error: errText };
    }

    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0 || !rows[0].payload) {
      return { ok: true, empty: true };
    }

    const nowIso = rows[0].updated_at || new Date().toISOString();
    saveSupabaseConfig({ ...cfg, lastSyncAt: nowIso });
    return {
      ok: true,
      payload: rows[0].payload,
      updatedAt: rows[0].updated_at
    };
  } catch (err) {
    return { ok: false, error: err?.message || 'Erro de rede ao consultar Supabase' };
  }
}

export async function checkRemoteUpdatedAt(customCfg) {
  const cfg = customCfg || getSupabaseConfig();
  if (!isSupabaseConfigured(cfg)) {
    return { ok: false, reason: 'not_configured' };
  }

  const endpoint = `${cfg.url.replace(
    /\/+$/,
    ''
  )}/rest/v1/couple_sync?couple_code=eq.${encodeURIComponent(
    cfg.coupleCode
  )}&select=updated_at&limit=1`;

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`,
        Accept: 'application/json'
      }
    });
    if (!res.ok) {
      return { ok: false, status: res.status };
    }
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      return { ok: true, empty: true };
    }
    return { ok: true, updatedAt: rows[0].updated_at || null };
  } catch (err) {
    return { ok: false, error: err?.message || 'Erro de rede' };
  }
}

function mergeArrayById(localArr = [], remoteArr = [], deletedIds = {}) {
  const map = new Map();
  const isDeleted = (item) => {
    const delAt = deletedIds?.[item?.id];
    if (!delAt) return false;
    const itemTs = item?.updatedAt ? new Date(item.updatedAt).getTime() : 0;
    return new Date(delAt).getTime() >= itemTs;
  };

  (remoteArr || []).forEach((item) => {
    if (item && item.id && !isDeleted(item)) {
      map.set(item.id, item);
    }
  });

  (localArr || []).forEach((item) => {
    if (!item || !item.id || isDeleted(item)) return;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else {
      const localTs = item.updatedAt ? new Date(item.updatedAt).getTime() : 0;
      const remoteTs = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
      if (localTs > remoteTs) {
        map.set(item.id, item);
      }
    }
  });

  return Array.from(map.values());
}

function mergeDeletedIdsMap(localDel = {}, remoteDel = {}) {
  const merged = { ...(remoteDel || {}) };
  Object.entries(localDel || {}).forEach(([id, ts]) => {
    const existing = merged[id];
    if (!existing || new Date(ts).getTime() > new Date(existing).getTime()) {
      merged[id] = ts;
    }
  });
  return merged;
}

function mergeKeyedObjectsByTimestamp(localMap = {}, remoteMap = {}, deletedIds = {}, keyPrefix = 'map') {
  const keys = new Set([...Object.keys(remoteMap || {}), ...Object.keys(localMap || {})]);
  const result = {};
  keys.forEach((k) => {
    const delKey = `${keyPrefix}:${k}`;
    const delTs = deletedIds?.[delKey] ? new Date(deletedIds[delKey]).getTime() : 0;
    const loc = localMap?.[k];
    const rem = remoteMap?.[k];
    const locTs = loc?.updatedAt ? new Date(loc.updatedAt).getTime() : 0;
    const remTs = rem?.updatedAt ? new Date(rem.updatedAt).getTime() : 0;
    const chosen = loc && rem ? (locTs >= remTs ? loc : rem) : loc || rem;
    const chosenTs = Math.max(locTs, remTs);
    if (chosen && !(delTs > 0 && delTs > chosenTs)) {
      result[k] = chosen;
    }
  });
  return result;
}

export function mergeCloudAndLocalState(localState, remoteState) {
  if (!remoteState || typeof remoteState !== 'object') return localState;
  if (!localState || typeof localState !== 'object') return remoteState;

  const localClearedTs = localState.clearedAt ? new Date(localState.clearedAt).getTime() : 0;
  const remoteClearedTs = remoteState.clearedAt ? new Date(remoteState.clearedAt).getTime() : 0;

  // Se o remoto foi zerado mais recentemente que qualquer alteração local, respeita o estado zerado remoto (mantendo mês visualizado local)
  if (remoteClearedTs > localClearedTs) {
    return {
      ...remoteState,
      selectedMonth: localState.selectedMonth || remoteState.selectedMonth,
      ownerFilter: localState.ownerFilter || remoteState.ownerFilter || 'all'
    };
  }

  // Se o local foi zerado mais recentemente que o remoto, preserva a limpeza local até o push concluir
  if (localClearedTs > remoteClearedTs) {
    return {
      ...localState,
      selectedMonth: localState.selectedMonth || remoteState.selectedMonth,
      ownerFilter: localState.ownerFilter || remoteState.ownerFilter || 'all'
    };
  }

  const mergedDeletedIds = mergeDeletedIdsMap(localState.deletedIds, remoteState.deletedIds);

  const mergedWeeklyFuel = { ...(remoteState.weeklyExtraFuelCosts || {}) };
  Object.entries(localState.weeklyExtraFuelCosts || {}).forEach(([ym, weeks]) => {
    mergedWeeklyFuel[ym] = { ...(mergedWeeklyFuel[ym] || {}), ...(weeks || {}) };
  });

  const localCoupleTs = localState.couple?.updatedAt
    ? new Date(localState.couple.updatedAt).getTime()
    : 0;
  const remoteCoupleTs = remoteState.couple?.updatedAt
    ? new Date(remoteState.couple.updatedAt).getTime()
    : 0;
  const mergedCouple =
    localCoupleTs > remoteCoupleTs
      ? { ...(remoteState.couple || {}), ...(localState.couple || {}) }
      : { ...(localState.couple || {}), ...(remoteState.couple || {}) };

  return {
    ...remoteState,
    ...localState,
    // Preserva sempre o mês e filtro de visualização que cada pessoa está olhando no próprio celular
    selectedMonth: localState.selectedMonth || remoteState.selectedMonth,
    ownerFilter: localState.ownerFilter || remoteState.ownerFilter || 'all',
    couple: mergedCouple,
    monthlyIncomes: mergeKeyedObjectsByTimestamp(
      localState.monthlyIncomes,
      remoteState.monthlyIncomes,
      mergedDeletedIds,
      'income'
    ),
    monthlySettlements: mergeKeyedObjectsByTimestamp(
      localState.monthlySettlements,
      remoteState.monthlySettlements,
      mergedDeletedIds,
      'settlement'
    ),
    weeklyExtraFuelCosts: mergedWeeklyFuel,
    deletedIds: mergedDeletedIds,
    cards: mergeArrayById(localState.cards, remoteState.cards, mergedDeletedIds),
    transactions: mergeArrayById(localState.transactions, remoteState.transactions, mergedDeletedIds),
    commitments: mergeArrayById(localState.commitments, remoteState.commitments, mergedDeletedIds),
    extraIncomes: mergeArrayById(localState.extraIncomes, remoteState.extraIncomes, mergedDeletedIds),
    goals: mergeArrayById(localState.goals, remoteState.goals, mergedDeletedIds),
    checklist: mergeArrayById(localState.checklist, remoteState.checklist, mergedDeletedIds),
    savedStudents: mergeArrayById(localState.savedStudents, remoteState.savedStudents, mergedDeletedIds),
    categories: mergeArrayById(localState.categories, remoteState.categories, mergedDeletedIds)
  };
}

