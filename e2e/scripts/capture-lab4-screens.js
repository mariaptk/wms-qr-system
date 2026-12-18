/* eslint-disable no-console */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = process.env.OUT_DIR
  || path.join(__dirname, '..', '..', '..', '..', 'cursor', 'stores',
    'bc-c054d07d-d605-4aaf-9a5c-48c443ce3420', 'media', 'lab4');
const BASE = process.env.E2E_BASE_URL || 'https://wms-qr-system.vercel.app';
const email = process.env.E2E_EMAIL || 'ivanova@example.com';
const password = process.env.E2E_PASSWORD || process.env.DEMO_PASSWORD || 'Sklad2026!';

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: true });
  console.log('saved', file);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Вход' }).waitFor();
  await shot(page, '01-login.png');

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль').fill(password);
  await page.getByRole('button', { name: 'Войти' }).click();
  await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30_000 });

  await page.goto(`${BASE}/shipments`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'Отгрузки' }).waitFor();
  await shot(page, '02-shipments-list.png');

  await page.getByRole('link', { name: 'Новая отгрузка' }).click();
  await page.getByRole('heading', { name: 'Новая отгрузка' }).waitFor();

  const order = `LAB4-SHOT${Date.now().toString(36).toUpperCase()}`.slice(0, 32);
  const date = new Date();
  date.setDate(date.getDate() + 14);
  const planned = date.toISOString().slice(0, 10);

  await page.locator('label').filter({ hasText: 'Номер заказа' }).locator('input').fill('AB');
  await page.locator('label').filter({ hasText: 'Плановая дата' }).locator('input').fill(planned);
  await page.locator('label').filter({ hasText: 'Получатель' }).locator('input').fill('ООО «Продторг»');
  await page.locator('label').filter({ hasText: 'Адрес доставки' }).locator('input').fill('г. Минск, ул. Тимирязева, 65');
  await page.locator('label').filter({ hasText: 'Количество мест' }).locator('input').fill('3');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.locator('.alert-error').waitFor({ timeout: 20_000 });
  await shot(page, '03-tc-ship-006-error.png');

  await page.locator('label').filter({ hasText: 'Номер заказа' }).locator('input').fill(order);
  await page.locator('label').filter({ hasText: 'Общий вес' }).locator('input').fill('12.5');
  await page.locator('label').filter({ hasText: 'Перевозчик' }).locator('input').fill('Белпочта');
  await page.locator('label').filter({ hasText: 'Комментарий' }).locator('textarea').fill('Демо ЛР4');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.locator('.alert-success').waitFor({ timeout: 30_000 });
  await shot(page, '04-tc-ship-001-success.png');

  await browser.close();
  console.log('done');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
