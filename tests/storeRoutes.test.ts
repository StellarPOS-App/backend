import express from 'express';
import request from 'supertest';

jest.mock('@/config/config', () => ({
  config: {
    jwt: { secret: 'test-secret-for-store-routes', expiresIn: '1h' },
    store: { name: 'StellarPOS Test Store', currency: 'USD', taxRateBps: 500 },
    stellar: {
      network: 'testnet',
      merchantPublicKey: 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA',
      asset: { code: 'USDC', issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5' },
      assetRate: 1,
      paymentTtlMinutes: 15,
      contracts: {},
    },
  },
}));

jest.mock('@/services/stellar.service', () => ({
  isValidPublicKey: jest.fn((key: string) => key.startsWith('G') && key.length === 56),
  getAccountBalances: jest.fn(async () => [{ asset: 'XLM', balance: '100.0000000' }]),
}));

jest.mock('@/services/export.service', () => ({
  queueExport: jest.fn(),
}));

jest.mock('@/models/user.model', () => ({
  UserModel: {
    findById: jest.fn((id: string) => {
      if (id === 'admin-1') {
        return {
          id: 'admin-1',
          email: 'admin@example.com',
          name: 'Admin User',
          role: 'admin',
          kycStatus: 'approved',
          active: true,
        };
      }
      if (id === 'cashier-1') {
        return {
          id: 'cashier-1',
          email: 'cashier@example.com',
          name: 'Cashier User',
          role: 'cashier',
          kycStatus: 'pending',
          active: true,
        };
      }
      return undefined;
    }),
  },
}));

import storeRoutes from '@/routes/store.routes';
import merchantRoutes from '@/routes/merchant.routes';
import docsRoutes from '@/routes/docs.routes';
import { signToken } from '@/middleware/auth.middleware';
import { errorHandler } from '@/middleware/error.middleware';

function buildTestApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/store', storeRoutes);
  app.use('/api/v1/merchant', merchantRoutes);
  app.use('/api/docs', docsRoutes);
  app.use(errorHandler);
  return app;
}

describe('Store vs Merchant route separation (#430)', () => {
  const app = buildTestApp();
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  it('serves public storefront settings at GET /api/v1/store without authentication', async () => {
    const res = await request(app).get('/api/v1/store').expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      name: 'StellarPOS Test Store',
      currency: 'USD',
      taxRateBps: 500,
      stellar: { network: 'testnet', enabled: true },
    });
    expect(res.body.data).not.toHaveProperty('balances');
  });

  it('enforces admin/manager auth on GET /api/v1/store/wallet', async () => {
    await request(app).get('/api/v1/store/wallet').expect(401);

    const cashierToken = signToken({
      sub: 'cashier-1',
      email: 'cashier@example.com',
      role: 'cashier',
    });
    await request(app).get('/api/v1/store/wallet').set(bearer(cashierToken)).expect(403);

    const adminToken = signToken({
      sub: 'admin-1',
      email: 'admin@example.com',
      role: 'admin',
    });
    const okRes = await request(app)
      .get('/api/v1/store/wallet')
      .set(bearer(adminToken))
      .expect(200);
    expect(okRes.body.success).toBe(true);
    expect(okRes.body.data.configured).toBe(true);
    expect(okRes.body.data.balances).toHaveLength(1);
  });

  it('keeps merchant self-service export separate at POST /api/v1/merchant/export', async () => {
    await request(app).post('/api/v1/merchant/export').expect(401);

    const userToken = signToken({
      sub: 'cashier-1',
      email: 'cashier@example.com',
      role: 'cashier',
    });
    const res = await request(app)
      .post('/api/v1/merchant/export')
      .set(bearer(userToken))
      .expect(202);
    expect(res.body.success).toBe(true);
  });

  it('documents public store, admin store wallet, and merchant export in OpenAPI spec', async () => {
    const res = await request(app).get('/api/docs/openapi.json').expect(200);
    expect(res.body.paths['/api/v1/store']?.get?.tags).toContain('Storefront (Public)');
    expect(res.body.paths['/api/v1/store/wallet']?.get?.tags).toContain('Store Operations (Admin)');
    expect(res.body.paths['/api/v1/merchant/export']?.post?.tags).toContain(
      'Merchant Self-Service',
    );
  });
});
