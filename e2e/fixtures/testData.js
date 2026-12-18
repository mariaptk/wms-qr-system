/**
 * Общие тестовые данные для сценариев создания отгрузки (ЛР2).
 * Номер заказа для позитивного кейса генерируется уникальным, чтобы не конфликтовать с прошлыми прогонами.
 */

function uniqueOrderNumber(prefix = 'LAB4') {
  const stamp = Date.now().toString(36).toUpperCase();
  return `${prefix}-${stamp}`.slice(0, 32);
}

function futurePlannedDate(daysAhead = 14) {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

const VALID_SHIPMENT = {
  customerName: 'ООО «Продторг»',
  deliveryAddress: 'г. Минск, ул. Тимирязева, 65',
  packagesCount: 3,
  totalWeightKg: '12.5',
  carrier: 'Белпочта',
  comment: 'Доставка до 12:00',
};

function credentials() {
  const email = process.env.E2E_EMAIL || 'ivanova@example.com';
  const password = process.env.E2E_PASSWORD || process.env.DEMO_PASSWORD || 'Sklad2026!';
  return { email, password };
}

module.exports = {
  uniqueOrderNumber,
  futurePlannedDate,
  VALID_SHIPMENT,
  credentials,
};
