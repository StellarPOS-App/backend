/**
 * Storefront & store-operations routes (`/api/v1/store`).
 *
 * Distinct from `/api/v1/merchant` (`merchant.routes.ts`), which handles
 * authenticated merchant-account self-service actions (e.g. GDPR export).
 *
 * Access boundary within `/api/v1/store`:
 * - Public (`publicStoreRouter`):
 *   - `GET /api/v1/store` — non-sensitive POS terminal bootstrap settings
 *     (store name, currency, tax rate, public Stellar checkout config).
 * - Admin / Manager (`adminStoreRouter`, `authenticate` + `authorize('admin', 'manager')`):
 *   - `GET /api/v1/store/wallet` — live Horizon balances for the store's
 *     receiving Stellar account.
 */
import { Router } from 'express';
import { config } from '@/config/config';
import { authenticate, authorize } from '@/middleware/auth.middleware';
import { getAccountBalances, isValidPublicKey } from '@/services/stellar.service';
import { asyncHandler, sendSuccess } from '@/utils/helpers';

const router = Router();
const publicStoreRouter = Router();
const adminStoreRouter = Router();

/** Public store settings the terminal needs before anyone signs in. */
publicStoreRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    sendSuccess(res, {
      name: config.store.name,
      currency: config.store.currency,
      taxRateBps: config.store.taxRateBps,
      stellar: {
        network: config.stellar.network,
        enabled: Boolean(config.stellar.merchantPublicKey),
        merchantPublicKey: config.stellar.merchantPublicKey || null,
        asset: { code: config.stellar.asset.code, issuer: config.stellar.asset.issuer || null },
        assetRate: config.stellar.assetRate,
        paymentTtlMinutes: config.stellar.paymentTtlMinutes,
        contracts: config.stellar.contracts,
      },
    });
  }),
);

adminStoreRouter.use(authenticate, authorize('admin', 'manager'));

/** Admin/Manager: live balances of the store's receiving Stellar account. */
adminStoreRouter.get(
  '/wallet',
  asyncHandler(async (_req, res) => {
    const key = config.stellar.merchantPublicKey;
    if (!key || !isValidPublicKey(key)) {
      sendSuccess(res, { configured: false, balances: [] });
      return;
    }
    sendSuccess(res, { configured: true, publicKey: key, balances: await getAccountBalances(key) });
  }),
);

router.use(publicStoreRouter);
router.use(adminStoreRouter);

export default router;
