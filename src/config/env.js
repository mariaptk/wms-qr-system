require('dotenv').config({ quiet: true });
const packageJson = require('../../package.json');

function readInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Переменная ${name} должна быть числом`);
  }
  return value;
}

const env = process.env.NODE_ENV || 'development';
const isTest = env === 'test';
const isProd = env === 'production';

function readSecret(name, testFallback) {
  const value = process.env[name] || (isTest ? testFallback : '');
  if (!value || value.length < 32) {
    throw new Error(`${name} обязателен и должен быть не короче 32 символов`);
  }
  return value;
}

const accessSecret = readSecret('JWT_SECRET', 'test-access-secret-should-be-32-characters-min');
const refreshSecret = readSecret('JWT_REFRESH_SECRET', 'test-refresh-secret-should-be-32-characters');

if (accessSecret === refreshSecret) {
  throw new Error('JWT_SECRET и JWT_REFRESH_SECRET должны различаться');
}

const databaseUrl = isTest
  ? (process.env.TEST_DATABASE_URL || 'postgres://wms:wms@127.0.0.1:5432/wms_test')
  : process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL обязателен');
}

// Фронтенд на Vercel и API на Render — разные сайты: refresh-cookie дойдёт до API только с SameSite=None.
const cookieSameSite = (process.env.COOKIE_SAMESITE || 'strict').toLowerCase();
if (!['strict', 'lax', 'none'].includes(cookieSameSite)) {
  throw new Error('COOKIE_SAMESITE: strict, lax или none');
}

module.exports = {
  env,
  isProd,
  isTest,
  port: readInt('PORT', 3000),
  databaseUrl,
  databaseSsl: process.env.DATABASE_SSL === 'true',
  // Пустая строка — журнал событий сразу пишется в PostgreSQL, без попытки подключения.
  mongodbUri: (process.env.MONGODB_URI || '').trim(),
  trustProxy: process.env.TRUST_PROXY === 'true',
  jwt: {
    accessSecret,
    refreshSecret,
    accessTtl: process.env.JWT_ACCESS_TTL || '15m',
    refreshTtlMs: readInt('JWT_REFRESH_TTL_MS', 7 * 24 * 60 * 60 * 1000),
    issuer: 'wms-api',
  },
  bcryptRounds: readInt('BCRYPT_ROUNDS', isTest ? 4 : 12),
  lock: {
    maxAttempts: 5,
    lockMs: 15 * 60 * 1000,
  },
  sessions: {
    maxPerUser: readInt('MAX_SESSIONS', 3),
  },
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:3000')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
  rateLimit: {
    windowMs: readInt('RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
    max: isTest ? 10000 : readInt('RATE_LIMIT_MAX', 100),
    authWindowMs: readInt('RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000),
    authMax: isTest ? 10000 : readInt('AUTH_RATE_LIMIT_MAX', 20),
    userWindowMs: readInt('USER_RATE_LIMIT_WINDOW_MS', 60 * 1000),
    userMax: isTest ? 10000 : readInt('USER_RATE_LIMIT_MAX', 60),
  },
  bodyLimit: process.env.BODY_LIMIT || '100kb',
  cookies: {
    secure: isProd || cookieSameSite === 'none',
    sameSite: cookieSameSite,
  },
  release: {
    version: packageJson.version,
    // Render подставляет хеш собранного коммита сам, локально его нет.
    commit: process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || 'local',
  },
  sentry: {
    dsn: isTest ? '' : (process.env.SENTRY_DSN || ''),
    environment: process.env.SENTRY_ENVIRONMENT || env,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE || 0),
  },
  betterStack: {
    sourceToken: isTest ? '' : (process.env.BETTER_STACK_SOURCE_TOKEN || ''),
    ingestingHost: process.env.BETTER_STACK_INGESTING_HOST || '',
  },
  healthDbCacheMs: readInt('HEALTH_DB_CACHE_MS', isProd ? 15 * 60 * 1000 : 0),
  healthchecks: {
    pingUrl: isTest ? '' : (process.env.HEALTHCHECKS_PING_URL || '').replace(/\/+$/, ''),
    intervalMs: readInt('HEALTHCHECKS_INTERVAL_MS', 60 * 1000),
  },
  telegram: {
    botToken: isTest ? '' : (process.env.TELEGRAM_BOT_TOKEN || ''),
    chatId: process.env.TELEGRAM_CHAT_ID || '',
    alertIntervalMs: readInt('TELEGRAM_ALERT_INTERVAL_MS', 60 * 1000),
  },
  admin: {
    email: process.env.ADMIN_EMAIL || 'admin@example.com',
    password: process.env.ADMIN_PASSWORD || '',
    name: process.env.ADMIN_NAME || 'Администратор',
  },
};
