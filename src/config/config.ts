import 'dotenv/config';
import {
  assertStellarNetworkSettings,
  parseStellarNetwork,
  STELLAR_NETWORKS,
} from '@/config/stellarNetwork';

type Env = 'development' | 'production' | 'test';

function str(name: string, fallback?: string): string {
  const value = process.env[name];
  if (value !== undefined && value !== '') return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required environment variable ${name}`);
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) throw new Error(`${name} must be an integer, got "${raw}"`);
  return value;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw.toLowerCase());
}

function storeCurrencyDecimals(): number {
  const raw = str('STORE_CURRENCY_DECIMALS', '2');
  if (!/^[0-7]$/.test(raw)) {
    throw new Error('STORE_CURRENCY_DECIMALS must be an integer between 0 and 7');
  }
  return Number(raw);
}

const env = str('NODE_ENV', 'development') as Env;
// A typo such as "mainnnet" must stop start-up, not silently select testnet.
const network = parseStellarNetwork(str('STELLAR_NETWORK', 'testnet'));

export const config = {
  env,
  isProd: env === 'production',
  isTest: env === 'test',
  port: int('PORT', 3000),
  logLevel: str('LOG_LEVEL', env === 'production' ? 'info' : 'debug'),
  client: {
    url: str('CLIENT_URL', 'http://localhost:5173'),
  },
  jwt: {
    // No default: a baked-in secret would let anyone mint admin tokens.
    secret: str('JWT_SECRET'),
    expiresIn: str('JWT_EXPIRES_IN', '12h'),
  },
  encryption: {
    // Independent 32-byte key material for data-at-rest encryption.
    key: str('ENCRYPTION_KEY'),
  },
  database: {
    path: str('DATABASE_PATH', './data/stellarpos.db'),
  },
  email: {
    // 'log' (default) prints emails; 'resend' sends through api.resend.com.
    provider: str('EMAIL_PROVIDER', 'log'),
    apiKey: str('EMAIL_API_KEY', ''),
    from: str('EMAIL_FROM', 'StellarPOS <receipts@example.com>'),
  },
  exchangeRate: {
    // Optional FX provider. An empty URL keeps checkouts working offline by
    // falling back to STELLAR_ASSET_RATE. Every successful lookup (live or
    // fallback) is served from Redis for cacheTtlSeconds before refetching,
    // so burst traffic never hammers the external API.
    apiUrl: str('EXCHANGE_RATE_API_URL', ''),
    apiKey: str('EXCHANGE_RATE_API_KEY', ''),
    cacheTtlSeconds: int('EXCHANGE_RATE_CACHE_TTL_SECONDS', 60),
  },
  verification: {
    // Onboarding links used to expire after 15 minutes. Merchants rarely see
    // the email that quickly, so the default is now a full day.
    tokenTtlHours: int('VERIFICATION_TOKEN_TTL_HOURS', 24),
    resendCooldownSeconds: int('VERIFICATION_RESEND_COOLDOWN_SECONDS', 60),
  },
  outbox: {
    // Transactional outbox: email rows are committed with the sale and sent
    // asynchronously, so a retried transaction cannot send the mail twice.
    pollIntervalMs: int('OUTBOX_POLL_INTERVAL_MS', 5_000),
    maxAttempts: int('OUTBOX_MAX_ATTEMPTS', 5),
    staleLockSeconds: int('OUTBOX_STALE_LOCK_SECONDS', 60),
  },
  settlement: {
    intervalHours: int('SETTLEMENT_INTERVAL_HOURS', 24),
    batchSize: int('SETTLEMENT_BATCH_SIZE', 100),
  },
  backup: {
    dir: str('BACKUP_DIR', './data/backups'),
    intervalHours: int('BACKUP_INTERVAL_HOURS', 0),
    keep: int('BACKUP_KEEP', 14),
  },
  webhooks: {
    // Required, no default: an empty secret would leave webhook routes
    // unauthenticated. str() throws at startup when it is unset or empty (#321).
    secret: str('WEBHOOK_SECRET'),
    toleranceSeconds: int('WEBHOOK_TOLERANCE_SECONDS', 300),
  },
  store: {
    name: str('STORE_NAME', 'StellarPOS Store'),
    currencyDecimals: storeCurrencyDecimals(),
    currency: str('STORE_CURRENCY', 'USD').toUpperCase(),
    taxRateBps: int('TAX_RATE_BPS', 0),
    // Processing fee in basis points (250 = 2.5%). Always applied with
    // integer arithmetic in stroops/cents — never through a JS float.
    feeRateBps: int('FEE_RATE_BPS', 0),
  },
  // Static asset CDN (#160). When set, the server redirects /docs/* and
  // /static/* requests to CDN_URL instead of serving them from Node.js.
  // Leave empty in development to serve files locally.
  cdn: {
    url: str('CDN_URL', ''),
  },
  // Redis URL for session / cache store (#159). Required in production when
  // horizontal scaling is needed; unused in single-node development/test.
  redis: {
    url: str('REDIS_URL', ''),
  },
  stellar: {
    network,
    horizonUrl: str(
      'STELLAR_HORIZON_URL',
      network === 'mainnet' ? 'https://horizon.stellar.org' : 'https://horizon-testnet.stellar.org',
    ),
    // Checked against `network` at start-up (see assertStellarNetworkSettings).
    networkPassphrase: str('STELLAR_NETWORK_PASSPHRASE', STELLAR_NETWORKS[network].passphrase),
    merchantPublicKey: str('STELLAR_MERCHANT_PUBLIC_KEY', ''),
    asset: {
      code: str('STELLAR_ASSET_CODE', 'XLM'),
      issuer: str('STELLAR_ASSET_ISSUER', ''),
    },
    assetRate: str('STELLAR_ASSET_RATE', '1'),
    paymentTtlMinutes: int('STELLAR_PAYMENT_TTL_MINUTES', 15),
    watcher: {
      enabled: bool('STELLAR_WATCHER_ENABLED', env !== 'test'),
      intervalMs: int('STELLAR_WATCHER_INTERVAL_MS', 5000),
    },
    contracts: {
      paymentProcessor: str('STELLAR_PAYMENT_PROCESSOR_ID', ''),
      merchantRegistry: str('STELLAR_MERCHANT_REGISTRY_ID', ''),
    },
  },
  health: {
    // Upper bound for each dependency probe behind GET /health and /healthz.
    timeoutMs: int('HEALTH_CHECK_TIMEOUT_MS', 1000),
  },
  metrics: {
    // Optional. When set, GET /metrics requires "Authorization: Bearer <token>".
    token: str('METRICS_TOKEN', ''),
  },
  shutdown: {
    // SIGTERM: how long in-flight requests get to finish, and separately how long
    // the job queue gets to flush. After the first request deadline, open sockets are cut.
    timeoutMs: int('SHUTDOWN_TIMEOUT_MS', 10_000),
  },
  request: {
    timeoutMs: int('REQUEST_TIMEOUT_MS', 30_000),
  },
  auth: {
    maxFailedLogins: int('AUTH_MAX_FAILED_LOGINS', 5),
    lockoutMinutes: int('AUTH_LOCKOUT_MINUTES', 15),
    registerMaxPerHour: int('AUTH_REGISTER_MAX_PER_HOUR', 5),
  },
} as const;

if (config.isProd && config.jwt.secret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters in production');
}
if (!/^[\da-f]{64}$/i.test(config.encryption.key)) {
  throw new Error('ENCRYPTION_KEY must be exactly 64 hexadecimal characters (32 bytes)');
}
if (config.email.provider === 'resend' && !config.email.apiKey) {
  throw new Error('EMAIL_API_KEY is required when EMAIL_PROVIDER=resend');
}
if (config.store.taxRateBps < 0 || config.store.taxRateBps > 10_000) {
  throw new Error('TAX_RATE_BPS must be between 0 and 10000');
}
if (config.exchangeRate.cacheTtlSeconds <= 0) {
  throw new Error('EXCHANGE_RATE_CACHE_TTL_SECONDS must be greater than 0');
}
if (config.verification.tokenTtlHours <= 0) {
  throw new Error('VERIFICATION_TOKEN_TTL_HOURS must be greater than 0');
}
if (config.outbox.pollIntervalMs <= 0 || config.outbox.maxAttempts <= 0) {
  throw new Error('OUTBOX_POLL_INTERVAL_MS and OUTBOX_MAX_ATTEMPTS must be greater than 0');
}
if (config.store.feeRateBps < 0 || config.store.feeRateBps > 10_000) {
  throw new Error('FEE_RATE_BPS must be between 0 and 10000');
}
assertStellarNetworkSettings({
  network: config.stellar.network,
  horizonUrl: config.stellar.horizonUrl,
  networkPassphrase: config.stellar.networkPassphrase,
});
if (config.health.timeoutMs <= 0) {
  throw new Error('HEALTH_CHECK_TIMEOUT_MS must be greater than 0');
}
if (config.shutdown.timeoutMs <= 0) {
  throw new Error('SHUTDOWN_TIMEOUT_MS must be greater than 0');
}
if (config.request.timeoutMs <= 0) {
  throw new Error('REQUEST_TIMEOUT_MS must be greater than 0');
}
if (config.auth.maxFailedLogins <= 0) {
  throw new Error('AUTH_MAX_FAILED_LOGINS must be greater than 0');
}
if (config.auth.lockoutMinutes <= 0) {
  throw new Error('AUTH_LOCKOUT_MINUTES must be greater than 0');
}
if (config.auth.registerMaxPerHour <= 0) {
  throw new Error('AUTH_REGISTER_MAX_PER_HOUR must be greater than 0');
}

export type Config = typeof config;
