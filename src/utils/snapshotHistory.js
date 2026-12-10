export const SNAPSHOT_STORAGE_KEY = 'finanpro_snapshots_v1';
export const MAX_SNAPSHOTS = 8;

let memoryFallbackStore = [];

function resolveStorage(customStorage) {
  if (customStorage) return customStorage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function loadSnapshots(customStorage = null) {
  const storage = resolveStorage(customStorage);
  if (!storage) return [...memoryFallbackStore];
  try {
    const raw = storage.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('Falha ao ler snapshots locais:', err);
    return [];
  }
}

function persistSnapshots(list, customStorage = null) {
  const storage = resolveStorage(customStorage);
  if (!storage) {
    memoryFallbackStore = [...list];
    return true;
  }

  let candidate = [...list];
  while (candidate.length > 0) {
    try {
      storage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(candidate));
      return true;
    } catch (err) {
      // Se atingir limite de cota do localStorage, remove o snapshot mais antigo e tenta de novo
      candidate.pop();
    }
  }

  try {
    storage.setItem(SNAPSHOT_STORAGE_KEY, '[]');
  } catch (_) {
    // ignore
  }
  return false;
}

export function recordSnapshot(currentState, label = 'Ponto de restauração', options = {}) {
  if (!currentState || typeof currentState !== 'object') return null;

  const maxLimit = options.maxSnapshots || MAX_SNAPSHOTS;
  const existing = loadSnapshots(options.storage);
  const nowIso = new Date().toISOString();

  let clonedState;
  try {
    clonedState = JSON.parse(JSON.stringify(currentState));
  } catch (_) {
    return null;
  }

  const snapshot = {
    id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: String(label || 'Alteração automática').trim(),
    createdAt: nowIso,
    selectedMonth: clonedState.selectedMonth || '2026-11',
    txCount: Array.isArray(clonedState.transactions) ? clonedState.transactions.length : 0,
    commitmentsCount: Array.isArray(clonedState.commitments) ? clonedState.commitments.length : 0,
    state: clonedState
  };

  const nextList = [snapshot, ...existing].slice(0, maxLimit);
  persistSnapshots(nextList, options.storage);
  return snapshot;
}

export function getSnapshotById(snapshotId, customStorage = null) {
  if (!snapshotId) return null;
  const list = loadSnapshots(customStorage);
  return list.find((s) => s.id === snapshotId) || null;
}

export function deleteSnapshotById(snapshotId, customStorage = null) {
  const list = loadSnapshots(customStorage).filter((s) => s.id !== snapshotId);
  persistSnapshots(list, customStorage);
  return list;
}

export function clearAllSnapshots(customStorage = null) {
  persistSnapshots([], customStorage);
  return [];
}
