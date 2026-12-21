describe('config start-up validation', () => {
  const original = process.env;

  afterEach(() => {
    process.env = original;
    jest.resetModules();
  });

  it('rejects EXCHANGE_RATE_CACHE_TTL_SECONDS <= 0 at load time', async () => {
    process.env = { ...original, EXCHANGE_RATE_CACHE_TTL_SECONDS: '0' };
    await jest.isolateModulesAsync(async () => {
      await expect(import('@/config/config')).rejects.toThrow(
        'EXCHANGE_RATE_CACHE_TTL_SECONDS must be greater than 0',
      );
    });
  });

  it('loads with the default cache TTL', async () => {
    process.env = { ...original };
    delete process.env.EXCHANGE_RATE_CACHE_TTL_SECONDS;
    await jest.isolateModulesAsync(async () => {
      const { config } = await import('@/config/config');
      expect(config.exchangeRate.cacheTtlSeconds).toBe(60);
    });
  });

  it('rejects encryption keys that are not 32-byte hex values', async () => {
    process.env = { ...original, ENCRYPTION_KEY: 'not-a-key' };
    await jest.isolateModulesAsync(async () => {
      await expect(import('@/config/config')).rejects.toThrow(
        'ENCRYPTION_KEY must be exactly 64 hexadecimal characters (32 bytes)',
      );
    });
  });

  it('requires ENCRYPTION_KEY', async () => {
    process.env = { ...original };
    delete process.env.ENCRYPTION_KEY;
    await jest.isolateModulesAsync(async () => {
      await expect(import('@/config/config')).rejects.toThrow(
        'Missing required environment variable ENCRYPTION_KEY',
      );
    });
  });
});
