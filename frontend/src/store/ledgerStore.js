import { create } from 'zustand';
import { ledgerApi } from '../services/api.js';
import { registerStoreResetter } from './index.js';
import { useToastStore } from './toastStore.js';

const initialState = {
  items: [],
  total: 0,
  page: 1,
  limit: 20,
  loading: false,
  error: null,
  transactionLoading: false,
  transactionError: null,
};

export const useLedgerStore = create((set) => ({
  ...initialState,
  fetchTransactions: async (page = 1) => {
    set({ loading: true, error: null });
    try { const result = await ledgerApi.transactions({ page, limit: 20 }); set({ ...result, loading: false }); }
    catch (error) { set({ loading: false, error: error.response?.data?.error?.message || error.message }); }
  },
  addTransaction: (transaction) => set((state) => ({ items: [transaction, ...state.items] })),
  updateTransactionStatus: (transactionId, status) => {
    if (!transactionId || !status) return false;
    const targetId = String(transactionId);
    let matched = false;
    set((state) => ({
      items: state.items.map((item) => {
        const matchesId = String(item._id || '') === targetId || String(item.transactionId || '') === targetId;
        if (!matchesId) return item;
        matched = true;
        return { ...item, status };
      }),
    }));
    return matched;
  },
  startTransaction: () => set({ transactionLoading: true, transactionError: null }),
  transactionSuccess: (transaction, { replayed = false } = {}) => {
    set((state) => {
      const id = transaction?._id || transaction?.transactionId;
      const alreadyPresent = id && state.items.some((item) => (item._id || item.transactionId) === id);
      return {
        transactionLoading: false,
        transactionError: null,
        ...(!replayed && transaction && !alreadyPresent ? { items: [transaction, ...state.items] } : {}),
      };
    });
    useToastStore.getState().addToast(replayed ? 'This charge was already processed.' : 'Charge completed.', 'success');
  },
  transactionFailed: (failure) => {
    const message = typeof failure === 'string' ? failure : failure?.message || 'The charge failed.';
    set({ transactionLoading: false, transactionError: message });
    useToastStore.getState().addToast(message, 'failure');
  },
  transactionRolledBack: () => {
    const message = 'No charge was applied.';
    set({ transactionLoading: false, transactionError: message });
    useToastStore.getState().addToast(message, 'rollback');
  },
  reset: () => set(initialState),
}));

registerStoreResetter('ledger', () => useLedgerStore.getState().reset());
