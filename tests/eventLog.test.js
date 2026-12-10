const request = require('supertest');
const bcrypt = require('bcrypt');
const app = require('../src/app');
const { sequelize, User, AuditLog } = require('../src/models');
const { warmDummyHash } = require('../src/services/authService');
const { closeMongo } = require('../src/services/eventLog');
const { today } = require('../src/utils/dates');

jest.mock('mongodb', () => ({
  MongoClient: jest.fn().mockImplementation(() => ({
    connect: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    close: jest.fn().mockResolvedValue(undefined),
    db: jest.fn(),
  })),
}));

const { MongoClient } = require('mongodb');

const PASSWORD = 'Password1!';
const savedUri = process.env.MONGODB_URI;

function auth(token) {
  return { Authorization: `Bearer ${token}` };
}

beforeAll(async () => {
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/wms';
  await sequelize.sync({ force: true });
  await warmDummyHash();
});

afterAll(async () => {
  process.env.MONGODB_URI = savedUri;
  await closeMongo();
  await sequelize.close();
});

beforeEach(async () => {
  MongoClient.mockClear();
  await sequelize.query(
    'TRUNCATE TABLE audit_logs, sessions, shipments, products, storage_locations, users RESTART IDENTITY CASCADE',
  );
});

test('недоступная MongoDB не роняет вход, создание и смену статуса', async () => {
  await User.create({
    email: 'clerk@example.com',
    role: 'user',
    name: 'Кладовщик',
    passwordHash: await bcrypt.hash(PASSWORD, 4),
  });

  const login = await request(app).post('/auth/login').send({
    email: 'clerk@example.com',
    password: PASSWORD,
  });
  expect(login.status).toBe(200);
  expect(MongoClient).toHaveBeenCalled();

  const logged = await AuditLog.findOne({ where: { action: 'auth.login' } });
  expect(logged).not.toBeNull();
  expect(logged.entity).toBe('user');
  expect(logged.details.email).toBe('clerk@example.com');

  const token = login.body.data.accessToken;
  const planned = new Date(`${today()}T00:00:00Z`);
  planned.setUTCDate(planned.getUTCDate() + 1);
  const created = await request(app).post('/shipments').set(auth(token)).send({
    orderNumber: 'ord-mongo',
    customerName: 'ООО «Гиппо»',
    deliveryAddress: 'г. Минск, ул. Притыцкого, 156',
    plannedDate: planned.toISOString().slice(0, 10),
    packagesCount: 1,
    totalWeightKg: 2,
  });
  expect(created.status).toBe(201);

  const createdLog = await AuditLog.findOne({ where: { action: 'shipment.created' } });
  expect(createdLog).not.toBeNull();
  expect(createdLog.entityId).toBe(created.body.data.id);

  const status = await request(app)
    .patch(`/shipments/${created.body.data.id}/status`)
    .set(auth(token))
    .send({ status: 'picking' });
  expect(status.status).toBe(200);

  const statusLog = await AuditLog.findOne({ where: { action: 'shipment.status_changed' } });
  expect(statusLog).not.toBeNull();
  expect(statusLog.details).toMatchObject({ from: 'new', to: 'picking' });
});
