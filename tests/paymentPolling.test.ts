import { PaymentRequestModel, type PaymentRequest } from '@/models/paymentRequest.model';
import { TransactionModel, type Transaction } from '@/models/transaction.model';
import { expireStaleRequests } from '@/services/checkout.service';
import { emit } from '@/services/realtime';

jest.mock('@/models/paymentRequest.model', () => ({
  PaymentRequestModel: {
    listExpired: jest.fn(),
    setStatus: jest.fn(),
    findById: jest.fn(),
  },
}));
jest.mock('@/models/transaction.model', () => ({
  TransactionModel: { findAll: jest.fn(), findById: jest.fn(), void: jest.fn() },
}));
jest.mock('@/services/realtime', () => ({ emit: jest.fn() }));

const requests = jest.mocked(PaymentRequestModel);
const transactions = jest.mocked(TransactionModel);
const now = new Date('2026-01-02T00:00:00.000Z');

const request = (id: string, transactionId: string): PaymentRequest => ({
  id,
  transactionId,
  destination: 'merchant',
  assetCode: 'XLM',
  assetIssuer: null,
  amount: '1.0000000',
  memo: id,
  uri: 'web+stellar:pay',
  status: 'pending',
  txHash: null,
  payer: null,
  expiresAt: '2026-01-01T00:00:00.000Z',
  paidAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
});

const sale = (id: string, overrides: Partial<Transaction> = {}): Transaction => ({
  id,
  reference: id,
  userId: 'cashier',
  cashierName: null,
  customerId: null,
  customerName: null,
  subtotalCents: 100,
  discountCents: 0,
  taxCents: 0,
  totalCents: 100,
  paidCents: 0,
  balanceCents: 100,
  status: 'pending',
  note: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  completedAt: null,
  ...overrides,
});

describe('polling checkout expiry', () => {
  it('does not query transactions when no checkouts have expired', () => {
    requests.listExpired.mockReturnValue([]);

    expect(expireStaleRequests(now)).toBe(0);
    expect(requests.listExpired).toHaveBeenCalledWith(now.toISOString());
    expect(transactions.findAll).not.toHaveBeenCalled();
    expect(transactions.findById).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('loads 100 sales in one batch instead of looking up each order', () => {
    const stale = Array.from({ length: 100 }, (_, i) => request(`request-${i}`, `sale-${i}`));
    requests.listExpired.mockReturnValue(stale);
    // SQL need not return rows in request order.
    transactions.findAll.mockReturnValue(stale.map((r) => sale(r.transactionId)).reverse());

    expect(expireStaleRequests(now)).toBe(100);
    expect(transactions.findAll).toHaveBeenCalledTimes(1);
    expect(transactions.findAll).toHaveBeenCalledWith(stale.map((r) => r.transactionId));
    expect(transactions.findById).not.toHaveBeenCalled();
    expect(requests.findById).not.toHaveBeenCalled();
    expect(transactions.void).toHaveBeenCalledTimes(100);
    expect(requests.setStatus).toHaveBeenCalledTimes(100);
    expect(emit).toHaveBeenCalledTimes(100);
    for (const r of stale) {
      expect(transactions.void).toHaveBeenCalledWith(r.transactionId);
      expect(requests.setStatus).toHaveBeenCalledWith(r.id, 'expired');
      expect(emit).toHaveBeenCalledWith('payment:expired', { ...r, status: 'expired' });
      expect(r.status).toBe('pending');
    }
  });

  it('preserves partially paid, completed, voided, and refunded sales', () => {
    const sales = [
      sale('partial', { paidCents: 50, balanceCents: 50 }),
      sale('completed', { status: 'completed' }),
      sale('void', { status: 'void' }),
      sale('refunded', { status: 'refunded' }),
    ];
    requests.listExpired.mockReturnValue(sales.map((s) => request(`request-${s.id}`, s.id)));
    transactions.findAll.mockReturnValue(sales);

    expect(expireStaleRequests(now)).toBe(4);
    expect(transactions.void).not.toHaveBeenCalled();
    expect(requests.setStatus).toHaveBeenCalledTimes(4);
    expect(emit).toHaveBeenCalledTimes(4);
  });

  it('expires requests even when their transaction is missing', () => {
    const stale = request('request', 'missing');
    requests.listExpired.mockReturnValue([stale]);
    transactions.findAll.mockReturnValue([]);

    expect(expireStaleRequests(now)).toBe(1);
    expect(transactions.void).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith('payment:expired', { ...stale, status: 'expired' });
  });

  it('voids a shared sale only once while expiring each request', () => {
    requests.listExpired.mockReturnValue([request('first', 'sale'), request('second', 'sale')]);
    transactions.findAll.mockReturnValue([sale('sale')]);

    expect(expireStaleRequests(now)).toBe(2);
    expect(transactions.void).toHaveBeenCalledTimes(1);
    expect(transactions.void).toHaveBeenCalledWith('sale');
    expect(requests.setStatus).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledTimes(2);
  });
});
