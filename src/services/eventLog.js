const { MongoClient } = require('mongodb');
const { writeAudit } = require('./auditService');
const { logger } = require('../utils/logger');

const COLLECTION = 'events';
let client = null;
let collection = null;
let openUri = '';

function mongoUri() {
  return (process.env.MONGODB_URI || '').trim();
}

function resetClient() {
  const current = client;
  client = null;
  collection = null;
  openUri = '';
  if (current) current.close().catch(() => {});
}

/**
 * true — событие записано в MongoDB.
 * false — адреса нет, писать нужно в PostgreSQL.
 * Бросает ошибку, если MongoDB указана, но не ответила.
 */
async function insertMongo(doc) {
  const uri = mongoUri();
  if (!uri) return false;

  if (!client || openUri !== uri) {
    resetClient();
    client = new MongoClient(uri, { serverSelectionTimeoutMS: 1000 });
    openUri = uri;
    await client.connect();
    collection = client.db().collection(COLLECTION);
  }

  await collection.insertOne(doc);
  return true;
}

async function writePostgres(doc) {
  await writeAudit({
    userId: doc.userId,
    action: doc.action,
    entity: doc.entity || 'event',
    entityId: doc.entityId,
    details: doc.details,
    req: {
      ip: doc.ip,
      get: () => doc.userAgent,
    },
  });
}

/**
 * Журнал события. Сначала MongoDB. Если её нет или она не ответила —
 * та же запись уходит в audit_logs. Наружу ошибка не выходит.
 */
async function recordEvent(event) {
  const doc = {
    action: event.action,
    userId: event.userId || null,
    entity: event.entity || 'event',
    entityId: event.entityId ? String(event.entityId) : null,
    details: event.details || null,
    ip: event.ip || event.req?.ip || null,
    userAgent: (
      event.userAgent
      || (typeof event.req?.get === 'function' ? event.req.get('user-agent') : '')
      || ''
    ).slice(0, 512) || null,
    createdAt: new Date(),
  };

  try {
    if (await insertMongo(doc)) return;
  } catch (err) {
    resetClient();
    logger.warn({
      message: 'MongoDB недоступна, событие уходит в журнал PostgreSQL',
      action: doc.action,
      error: err.message,
    });
  }

  try {
    await writePostgres(doc);
  } catch (err) {
    logger.error({
      message: 'Не удалось записать событие ни в MongoDB, ни в PostgreSQL',
      action: doc.action,
      error: err.message,
    });
  }
}

function recordAccessDenied(req, details) {
  return recordEvent({
    action: 'access.denied',
    userId: req.user?.id || null,
    entity: 'access',
    details,
    ip: req.ip,
    userAgent: typeof req.get === 'function' ? req.get('user-agent') : null,
  });
}

async function closeMongo() {
  const current = client;
  client = null;
  collection = null;
  openUri = '';
  if (current) await current.close().catch(() => {});
}

module.exports = {
  recordEvent,
  recordAccessDenied,
  resetClient,
  closeMongo,
};
