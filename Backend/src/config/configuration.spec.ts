import { configuration, validateEnv } from './configuration';

const SECRET = 'x'.repeat(32);

describe('environment validation', () => {
  it('fails early with a readable message when DATABASE_URL is missing or wrong', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({ DATABASE_URL: 'postgresql://u@h/db' })).toThrow(/mongodb:\/\//);
    expect(() => validateEnv({ DATABASE_URL: 'mongodb://u@h/?replicaSet=rs0' })).toThrow(/names the database/);
    expect(() => validateEnv({ DATABASE_URL: 'mongodb://u@h/db', PORT: 'abc', JWT_ACCESS_SECRET: SECRET })).toThrow(
      /PORT/,
    );
  });

  it('requires a long JWT secret', () => {
    expect(() => validateEnv({ DATABASE_URL: 'mongodb://u@h/db' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => validateEnv({ DATABASE_URL: 'mongodb://u@h/db', JWT_ACCESS_SECRET: 'short' })).toThrow(
      /32 characters/,
    );
  });

  it('requires email, app URL and explicit CORS origins in production', () => {
    const base = { DATABASE_URL: 'mongodb://u@h/db', JWT_ACCESS_SECRET: SECRET, NODE_ENV: 'production' };
    expect(() => validateEnv(base)).toThrow(/RESEND_API_KEY: required in production/);
    expect(() =>
      validateEnv({
        ...base,
        APP_URL: 'https://erp.example',
        RESEND_API_KEY: 're_x',
        RESEND_FROM_EMAIL: 'no-reply@erp.example',
        CORS_ORIGIN: '*',
      }),
    ).toThrow(/CORS_ORIGIN/);
  });

  it('accepts a valid configuration', () => {
    expect(() =>
      validateEnv({
        DATABASE_URL: 'mongodb://u@h/db',
        PORT: '3000',
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: SECRET,
        APP_URL: 'https://erp.example',
        RESEND_API_KEY: 're_x',
        RESEND_FROM_EMAIL: 'no-reply@erp.example',
        CORS_ORIGIN: 'https://erp.example',
      }),
    ).not.toThrow();
  });
});

describe('configuration()', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('allows the frontend origin by default (cookies need explicit origins) and CORS_ORIGIN overrides it', () => {
    delete process.env.CORS_ORIGIN;
    delete process.env.APP_URL;
    expect(configuration().corsOrigins).toEqual(['http://localhost:5173']);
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
