import { describe, it, expect } from 'vitest';
import {
  loadSnapshots,
  recordSnapshot,
  getSnapshotById,
  deleteSnapshotById,
  clearAllSnapshots
} from './snapshotHistory';

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    }
  };
}

describe('snapshotHistory (Undo / Rollback)', () => {
  it('records deep-cloned snapshots, caps at maxSnapshots, and retrieves by id', () => {
    const storage = createMockStorage();
    const sampleState = {
      selectedMonth: '2026-11',
      transactions: [{ id: 'tx-1', title: 'Mercado', amount: 250 }],
      commitments: []
    };

    const first = recordSnapshot(sampleState, 'Antes de excluir Mercado', {
      storage,
      maxSnapshots: 3
    });
    expect(first).toBeTruthy();
    expect(first.txCount).toBe(1);

    // Mutar estado original não deve afetar o snapshot salvo
    sampleState.transactions.push({ id: 'tx-2', title: 'Extra', amount: 100 });

    const fetched = getSnapshotById(first.id, storage);
    expect(fetched.state.transactions).toHaveLength(1);

    // Testar rotação no limite máximo (3)
    recordSnapshot(sampleState, 'Snap 2', { storage, maxSnapshots: 3 });
    recordSnapshot(sampleState, 'Snap 3', { storage, maxSnapshots: 3 });
    const fourth = recordSnapshot(sampleState, 'Snap 4', { storage, maxSnapshots: 3 });

    const all = loadSnapshots(storage);
    expect(all).toHaveLength(3);
    expect(all[0].id).toBe(fourth.id);
    expect(getSnapshotById(first.id, storage)).toBeNull();

    // Remover um snapshot específico e limpar tudo
    const afterDel = deleteSnapshotById(fourth.id, storage);
    expect(afterDel).toHaveLength(2);

    clearAllSnapshots(storage);
    expect(loadSnapshots(storage)).toHaveLength(0);
  });
});
