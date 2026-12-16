import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LedgerPage } from './LedgerPage.jsx';
import { ToastContainer } from '../components/layout/ToastContainer.jsx';
import { useLedgerStore } from '../store/ledgerStore.js';
import { useToastStore } from '../store/toastStore.js';

const mocks = vi.hoisted(() => ({
  transactions: vi.fn(),
  createCharge: vi.fn(),
  registerPublicKey: vi.fn(),
}));

vi.mock('../services/api.js', () => ({
  ledgerApi: { transactions: mocks.transactions },
  cryptoApi: { registerPublicKey: mocks.registerPublicKey },
}));
vi.mock('../services/chargeService.js', () => ({ createCharge: mocks.createCharge }));

const emptyPage = { items: [], total: 0, page: 1, limit: 20 };

function renderLedgerPage() {
  return render(<><LedgerPage /><ToastContainer /></>);
}

async function openAndFillChargeForm(user, { amount = '19.95', description = 'Demo charge' } = {}) {
  await user.click(screen.getAllByRole('button', { name: /new charge/i })[0]);
  await user.type(screen.getByLabelText(/amount/i), amount);
  await user.clear(screen.getByLabelText(/description/i));
  await user.type(screen.getByLabelText(/description/i), description);
}

describe('LedgerPage charge lifecycle', () => {
  beforeEach(() => {
    sessionStorage.clear();
    sessionStorage.setItem('ledgerguard-private-key', 'private-key');
    mocks.transactions.mockReset().mockResolvedValue(emptyPage);
    mocks.createCharge.mockReset();
    mocks.registerPublicKey.mockReset();
    useLedgerStore.getState().reset();
    useToastStore.getState().reset();
  });

  it('converts dollars to cents and shows a success toast', async () => {
    const user = userEvent.setup();
    mocks.createCharge.mockResolvedValue({
      data: { transactionId: 'transaction-1', amount: 1995, currency: 'USD', status: 'completed' },
      replayed: false,
    });
    renderLedgerPage();

    await openAndFillChargeForm(user);
    await user.click(screen.getByRole('button', { name: /submit charge/i }));

    await screen.findByText('Charge completed.');
    expect(mocks.createCharge).toHaveBeenCalledWith({
      amount: 1995,
      currency: 'USD',
      metadata: { description: 'Demo charge' },
    }, 'private-key', { simulateFailure: false });
  });

  it('shows the failed row and rollback details for a simulated timeout', async () => {
    const user = userEvent.setup();
    const failedTransaction = {
      _id: 'transaction-failed',
      amount: 1995,
      currency: 'USD',
      status: 'failed',
      createdAt: '2026-12-16T10:00:00.000Z',
      metadata: {
        description: 'Demo charge',
        failureReason: 'Simulated network timeout',
        errorCode: 'NETWORK_TIMEOUT',
      },
    };
    mocks.transactions
      .mockResolvedValueOnce(emptyPage)
      .mockResolvedValueOnce({ items: [failedTransaction], total: 1, page: 1, limit: 20 });
    mocks.createCharge.mockRejectedValue({
      code: 'NETWORK_TIMEOUT',
      message: 'Simulated network timeout',
      response: { status: 500, data: { error: { code: 'NETWORK_TIMEOUT', message: 'Simulated network timeout' } } },
    });
    renderLedgerPage();

    await openAndFillChargeForm(user);
    await user.click(screen.getByRole('checkbox', { name: /simulate backend timeout/i }));
    await user.click(screen.getByRole('button', { name: /submit charge/i }));

    expect((await screen.findAllByText('FAILED')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('No charge was applied.').length).toBeGreaterThan(0);
    expect(mocks.createCharge).toHaveBeenCalledWith(expect.objectContaining({
      amount: 1995,
      metadata: { description: 'Demo charge' },
    }), 'private-key', { simulateFailure: true });

    await user.click(screen.getAllByRole('button', { name: /view failure details/i })[0]);
    expect(screen.getAllByText('Transaction aborted - no charge was applied').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Failure code: NETWORK_TIMEOUT').length).toBeGreaterThan(0);
  });
});
