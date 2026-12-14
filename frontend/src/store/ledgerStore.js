import { create } from 'zustand';
import { ledgerApi } from '../services/api.js';
import { registerStoreResetter } from './index.js';

const initialState = { items: [], total: 0, page: 1, limit: 20, loading: false, error: null };

export const useLedgerStore = create((set) => ({
  ...initialState,
  fetchTransactions: async (page = 1) => {
    set({ loading: true, error: null });
    try { const result = await ledgerApi.transactions({ page, limit: 20 }); set({ ...result, loading: false }); }
    catch (error) { set({ loading: false, error: error.response?.data?.error?.message || error.message }); }
  },
  addTransaction: (transaction) => set((state) => ({ items: [transaction, ...state.items] })),
  reset: () => set(initialState),
}));

registerStoreResetter('ledger', () => useLedgerStore.getState().reset());
