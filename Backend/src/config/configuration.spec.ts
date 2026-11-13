import { configuration, validateEnv } from './configuration';

describe('environment validation', () => {
  it('fails early with a readable message when DATABASE_URL is missing or wrong', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({ DATABASE_URL: 'mongodb://x' })).toThrow(/postgresql:\/\//);
    expect(() => validateEnv({ DATABASE_URL: 'postgresql://u@h/db', PORT: 'abc' })).toThrow(/PORT/);
  });

  it('accepts a valid configuration', () => {
    expect(() =>
      validateEnv({ DATABASE_URL: 'postgresql://u@h/db', PORT: '3000', NODE_ENV: 'production' }),
    ).not.toThrow();
  });
});

describe('configuration()', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('allows any origin by default (as before) and restricts when CORS_ORIGIN is set', () => {
    delete process.env.CORS_ORIGIN;
    expect(configuration().corsOrigins).toBe('*');
    process.env.CORS_ORIGIN = 'http://localhost:5173, https://erp.example';
    expect(configuration().corsOrigins).toEqual(['http://localhost:5173', 'https://erp.example']);
  });

  it('disables Swagger in production unless asked', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.SWAGGER_ENABLED;
    expect(configuration().swaggerEnabled).toBe(false);
    process.env.SWAGGER_ENABLED = 'true';
    expect(configuration().swaggerEnabled).toBe(true);
  });
});
