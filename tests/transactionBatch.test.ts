import { TransactionModel } from '@/models/transaction.model';
import { PaymentRequestModel } from '@/models/paymentRequest.model';
import { expireStaleRequests } from '@/services/checkout.service';
import { emit } from '@/services/realtime';
import { closeDatabase, connectDatabase, getDb } from '@/utils/database';

jest.mock('@/services/realtime', () => ({ emit: jest.fn() }));

describe('transaction batch lookup', () => {
  beforeAll(async () => {
    await connectDatabase(':memory:');
    const db = getDb();
    db.prepare(
      "INSERT INTO users (id, name, email, password_hash, role) VALUES ('cashier', 'Cashier', 'cashier@example.com', 'unused', 'cashier')",
    ).run();
    db.prepare("INSERT INTO customers (id, name) VALUES ('customer', 'Customer')").run();
    const insert = db.prepare(
      `INSERT INTO transactions
        (id, reference, user_id, customer_id, subtotal_cents, total_cents, status)
       VALUES (?, ?, 'cashier', 'customer', 100, 100, 'pending')`,
    );
    for (let i = 0; i < 100; i++) insert.run(`sale-${i}`, `S-${i}`);
    const pay = db.prepare(
      `INSERT INTO payments (id, transaction_id, method, amount_cents, status)
       VALUES (?, 'sale-0', 'cash', ?, ?)`,
    );
    pay.run('first-payment', 20, 'completed');
    pay.run('second-payment', 30, 'completed');
    pay.run('failed-payment', 40, 'failed');
    pay.run('pending-payment', 50, 'pending');
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => closeDatabase());

  it('loads 100 transactions using a single parameterized IN query', () => {
    const ids = Array.from({ length: 100 }, (_, i) => `sale-${i}`);
    const prepare = jest.spyOn(getDb(), 'prepare');

    const sales = TransactionModel.findAll(ids);

    expect(sales).toHaveLength(100);
    expect(new Set(sales.map((s) => s.id))).toEqual(new Set(ids));
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledWith(expect.stringContaining('WHERE t.id IN (?, ?'));
  });

  it('preserves joined fields and completed-payment totals', () => {
    const [sale] = TransactionModel.findAll(['sale-0']);

    expect(sale).toEqual(TransactionModel.findById('sale-0'));
    expect(sale).toMatchObject({ cashierName: 'Cashier', customerName: 'Customer' });
    expect(sale.paidCents).toBe(50);
    expect(sale.balanceCents).toBe(50);
  });

  it('skips SQL entirely for an empty batch', () => {
    const prepare = jest.spyOn(getDb(), 'prepare');

    expect(TransactionModel.findAll([])).toEqual([]);
    expect(prepare).not.toHaveBeenCalled();
  });

  it('deduplicates IDs and safely ignores unknown IDs', () => {
    const prepare = jest.spyOn(getDb(), 'prepare');
    const sales = TransactionModel.findAll(['sale-0', 'sale-0', "missing') OR 1=1 --"]);

    expect(sales.map((s) => s.id)).toEqual(['sale-0']);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledWith(expect.stringContaining('WHERE t.id IN (?, ?)'));
  });

  it('restores stock once for a shared unpaid sale and preserves a partially paid sale', () => {
    const db = getDb();
    db.prepare(
      "INSERT INTO products (id, name, sku, price_cents, stock) VALUES ('product', 'Item', 'SKU', 100, 7)",
    ).run();
    db.prepare(
      `INSERT INTO transaction_items
        (id, transaction_id, product_id, name, sku, unit_price_cents, quantity, line_total_cents)
       VALUES ('item', 'sale-2', 'product', 'Item', 'SKU', 100, 3, 300)`,
    ).run();
    const makeRequest = (memo: string, transactionId: string, expiresAt: string) =>
      PaymentRequestModel.create({
        transactionId,
        destination: 'merchant',
        assetCode: 'XLM',
        assetIssuer: null,
        amount: '1.0000000',
        memo,
        uri: 'web+stellar:pay',
        expiresAt,
      });
    const expiredAt = '2026-01-01T00:00:00.000Z';
    const first = makeRequest('first', 'sale-2', expiredAt);
    const second = makeRequest('second', 'sale-2', expiredAt);
    const partial = makeRequest('partial', 'sale-0', expiredAt);
    const future = makeRequest('future', 'sale-2', '2026-01-03T00:00:00.000Z');

    expect(expireStaleRequests(new Date('2026-01-02T00:00:00.000Z'))).toBe(3);

    expect(TransactionModel.findById('sale-2')!.status).toBe('void');
    expect(TransactionModel.findById('sale-0')).toMatchObject({ status: 'pending', paidCents: 50 });
    expect(db.prepare("SELECT stock FROM products WHERE id = 'product'").get()!.stock).toBe(10);
    for (const r of [first, second, partial]) {
      expect(PaymentRequestModel.findById(r.id)!.status).toBe('expired');
      expect(emit).toHaveBeenCalledWith('payment:expired', { ...r, status: 'expired' });
    }
    expect(PaymentRequestModel.findById(future.id)!.status).toBe('cancelled');
  });
});
