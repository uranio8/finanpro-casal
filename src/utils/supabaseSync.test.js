import { describe, it, expect } from 'vitest';
import { mergeCloudAndLocalState } from './supabaseSync';

describe('mergeCloudAndLocalState', () => {
  it('merges distinct offline items created on different devices without losing either', () => {
    const localState = {
      transactions: [{ id: 'tx-pc-1', title: 'Mercado PC', amount: 150, updatedAt: '2026-11-13T10:00:00Z' }],
      cards: [],
      commitments: [],
      extraIncomes: [],
      goals: [],
      checklist: [],
      savedStudents: []
    };
    const remoteState = {
      transactions: [{ id: 'tx-mob-1', title: 'Farmácia Celular', amount: 45, updatedAt: '2026-11-13T10:01:00Z' }],
      cards: [],
      commitments: [],
      extraIncomes: [],
      goals: [],
      checklist: [],
      savedStudents: []
    };

    const merged = mergeCloudAndLocalState(localState, remoteState);
    expect(merged.transactions.map((t) => t.id).sort()).toEqual(['tx-mob-1', 'tx-pc-1']);
  });

  it('respects deletedIds when an item was removed', () => {
    const localState = {
      transactions: [{ id: 'tx-1', title: 'Antigo', amount: 50, updatedAt: '2026-11-13T09:00:00Z' }],
      deletedIds: {}
    };
    const remoteState = {
      transactions: [],
      deletedIds: { 'tx-1': '2026-11-13T10:00:00Z' }
    };

    const merged = mergeCloudAndLocalState(localState, remoteState);
    expect(merged.transactions).toHaveLength(0);
  });

  it('preserves each device local selectedMonth and ownerFilter while merging transactions and updated couple settings', () => {
    const wesleyPhone = {
      selectedMonth: '2027-01',
      ownerFilter: 'partner1',
      couple: { partner1Name: 'Wesley', splitMode: 'proportional', updatedAt: '2026-12-03T09:00:00Z' },
      deletedIds: { 'tx-del-wesley': '2026-12-03T10:05:00Z' },
      transactions: [
        { id: 'tx-paid-wesley', title: 'Internet', status: 'paid', updatedAt: '2026-12-03T10:05:00Z' }
      ]
    };
    const beatrizIphone = {
      selectedMonth: '2026-12',
      ownerFilter: 'partner2',
      couple: { partner1Name: 'Wesley', splitMode: 'equal', updatedAt: '2026-12-03T10:06:00Z' },
      deletedIds: {},
      transactions: [
        { id: 'tx-del-wesley', title: 'Item Antigo', status: 'pending', updatedAt: '2026-12-01T08:00:00Z' },
        { id: 'tx-paid-wesley', title: 'Internet', status: 'pending', updatedAt: '2026-12-01T08:00:00Z' },
        { id: 'tx-new-bia', title: 'Mercado Beatriz', status: 'paid', updatedAt: '2026-12-03T10:06:00Z' }
      ]
    };

    const mergedOnWesley = mergeCloudAndLocalState(wesleyPhone, beatrizIphone);
    // Tela do Wesley continua em Jan/2027 e no filtro dele
    expect(mergedOnWesley.selectedMonth).toBe('2027-01');
    expect(mergedOnWesley.ownerFilter).toBe('partner1');
    // Item excluído não volta ("sem zumbi"), status pago mais recente vence, e compra nova da Beatriz entra
    expect(mergedOnWesley.transactions.some((t) => t.id === 'tx-del-wesley')).toBe(false);
    expect(mergedOnWesley.transactions.find((t) => t.id === 'tx-paid-wesley')?.status).toBe('paid');
    expect(mergedOnWesley.transactions.some((t) => t.id === 'tx-new-bia')).toBe(true);
    // Configuração mais recente da Beatriz vence
    expect(mergedOnWesley.couple.splitMode).toBe('equal');
  });

  it('preserves local clear when localClearedTs is newer than remoteClearedTs', () => {
    const localState = {
      selectedMonth: '2026-12',
      ownerFilter: 'all',
      clearedAt: '2026-12-11T10:00:00Z',
      transactions: []
    };
    const remoteState = {
      selectedMonth: '2026-11',
      clearedAt: '2026-12-01T08:00:00Z',
      transactions: [{ id: 'tx-old', title: 'Antigo', amount: 100, updatedAt: '2026-12-10T10:00:00Z' }]
    };

    const merged = mergeCloudAndLocalState(localState, remoteState);
    expect(merged.transactions).toHaveLength(0);
    expect(merged.selectedMonth).toBe('2026-12');
  });

  it('lets freshly stamped imported items win over older remote items', () => {
    const localState = {
      transactions: [
        { id: 'tx-1', title: 'Importado Celular', amount: 250, updatedAt: '2026-12-11T10:15:00Z' }
      ]
    };
    const remoteState = {
      transactions: [
        { id: 'tx-1', title: 'Versão Antiga Nuvem', amount: 120, updatedAt: '2026-12-10T09:00:00Z' }
      ]
    };

    const merged = mergeCloudAndLocalState(localState, remoteState);
    expect(merged.transactions).toHaveLength(1);
    expect(merged.transactions[0].title).toBe('Importado Celular');
    expect(merged.transactions[0].amount).toBe(250);
  });
});

