import { createTestApp, resetDatabase, url, type TestApp } from './app';

describe('Platform behaviour (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t);
  });
  afterAll(() => t.close());

  it('every response carries a request id; a safe caller id is echoed, an unsafe one replaced', async () => {
    const own = await t.api().get(url('/health')).expect(200);
    expect(own.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    const given = await t.api().get(url('/health')).set('X-Request-Id', 'lb-trace-12345678').expect(200);
    expect(given.headers['x-request-id']).toBe('lb-trace-12345678');
    const unsafe = await t.api().get(url('/health')).set('X-Request-Id', '<script>injected</script>').expect(200);
    expect(unsafe.headers['x-request-id']).not.toContain('injected');
  });

  it('GET /health/ready checks the database', async () => {
    const res = await t.api().get(url('/health/ready')).expect(200);
    expect(res.body).toMatchObject({ ok: true, database: 'up' });
  });

  it('GET /health', async () => {
    const res = await t.api().get(url('/health')).expect(200);
    expect(res.body).toEqual({ ok: true, time: expect.any(String) });
  });

  it('unknown routes answer the legacy 404 body', async () => {
    const res = await t.api().post(url('/nope?x=1')).expect(404);
    expect(res.body).toEqual({ message: 'Route POST /api/v1/nope?x=1 does not exist' });
  });

  it('malformed ids answer 400 "Invalid value for _id"; unknown ids 404', async () => {
    expect((await t.api().get(url('/machine/abc')).expect(400)).body).toEqual({ message: 'Invalid value for _id' });
    expect((await t.api().get(url('/machine/aaaaaaaaaaaaaaaaaaaaaaaa')).expect(404)).body).toEqual({
      message: 'Machine not found',
    });
  });

  it('malformed JSON is a 400 (the legacy API answered 500)', async () => {
    const res = await t.api().post(url('/machine')).set('content-type', 'application/json').send('{bad').expect(400);
    expect(res.body.message).toEqual(expect.any(String));
  });

  it('bodies over 1 MB are rejected', async () => {
    await t
      .api()
      .post(url('/machine'))
      .send({ additionalNotes: 'x'.repeat(1_100_000) })
      .expect(413);
  });

  it('type errors in a body come back as { message, fields } with dotted paths', async () => {
    const res = await t
      .api()
      .post(url('/product/cost-preview'))
      .send({ rawMaterials: [{ rawMaterialId: 'RM', quantity: 'lots' }] })
      .expect(400);
    expect(res.body).toEqual({
      message: 'Must be a number',
      fields: { 'rawMaterials.0.quantity': 'Must be a number' },
    });
  });

  it('sends security headers and allows only the configured frontend origin, with credentials', async () => {
    // Multi-tenancy: the refresh cookie needs credentialed CORS, which browsers refuse with a wildcard.
    const res = await t.api().get(url('/health')).set('Origin', 'http://app.test').expect(200);
    expect(res.headers['access-control-allow-origin']).toBe('http://app.test');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    const other = await t.api().get(url('/health')).set('Origin', 'http://evil.example').expect(200);
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('answers CORS preflight for the frontend', async () => {
    const res = await t
      .api()
      .options(url('/orders'))
      .set('Origin', 'http://app.test')
      .set('Access-Control-Request-Method', 'PUT')
      .expect(204);
    expect(res.headers['access-control-allow-methods']).toContain('PUT');
  });

  it('serves the OpenAPI document covering every module', async () => {
    const res = await t.api().get('/api/docs-json').expect(200);
    const paths = Object.keys(res.body.paths);
    expect(paths.length).toBeGreaterThanOrEqual(60);
    for (const p of [
      '/api/v1/orders',
      '/api/v1/financial/overview',
      '/api/v1/dashboard/summary',
      '/api/v1/productproduction/batch',
      '/api/v1/rawmaterial/low-stock',
    ]) {
      expect(paths).toContain(p);
    }
  });
});
