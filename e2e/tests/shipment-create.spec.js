const { test, expect } = require('@playwright/test');
const { LoginPage } = require('../pages/LoginPage');
const { ShipmentsPage } = require('../pages/ShipmentsPage');
const { ShipmentFormPage } = require('../pages/ShipmentFormPage');
const { ShipmentDetailPage } = require('../pages/ShipmentDetailPage');
const {
  credentials,
  uniqueOrderNumber,
  futurePlannedDate,
  VALID_SHIPMENT,
} = require('../fixtures/testData');

/**
 * Перед каждым тестом: вход кладовщиком и переход к форме новой отгрузки.
 * После каждого: выход не обязателен — браузерный контекст изолирован.
 */
test.describe('Создание отгрузки (ЛР4, POM)', () => {
  test.beforeEach(async ({ page }) => {
    const { email, password } = credentials();
    const loginPage = new LoginPage(page);
    await loginPage.open();
    await loginPage.login(email, password);

    const shipmentsPage = new ShipmentsPage(page);
    await shipmentsPage.open();
    // Select на списке: покрываем тип элемента «выпадающий список»
    await shipmentsPage.filterByStatus('new');
    await shipmentsPage.openNewShipment();
  });

  test.afterEach(async ({ page }) => {
    // Явная пауза не нужна; оставляем hook как аналог @AfterEach из Java.
    await page.evaluate(() => localStorage.clear()).catch(() => {});
  });

  test('TC-SHIP-001: все поля заполнены → успех, статус «Новая», QR SHP-…', async ({ page }) => {
    const form = new ShipmentFormPage(page);
    const orderNumber = uniqueOrderNumber('LAB4');
    const plannedDate = futurePlannedDate(14);

    await form.fill({
      orderNumber,
      plannedDate,
      ...VALID_SHIPMENT,
    });
    await form.save();

    const detail = new ShipmentDetailPage(page);
    await detail.expectSaved();
    await expect(detail.savedAlert).toContainText('Отгрузка сохранена');
    await expect(page.locator('h1')).toContainText(`Отгрузка ${orderNumber}`);
    await expect(detail.statusBadge.first()).toHaveText('Новая');

    const qr = await detail.getQrCode();
    expect(qr).toMatch(/^SHP-[0-9A-F]{16}$/i);
    await expect(detail.editLink).toBeVisible();
  });

  test('TC-SHIP-006: номер заказа из 2 символов → ошибка валидации', async ({ page }) => {
    const form = new ShipmentFormPage(page);
    await form.fill({
      orderNumber: 'AB',
      plannedDate: futurePlannedDate(14),
      ...VALID_SHIPMENT,
    });
    await form.save();

    await expect(page.getByRole('heading', { name: 'Новая отгрузка' })).toBeVisible();
    await expect(form.alertError()).toBeVisible();
    const text = await form.getAlertErrorText();
    expect(text).toMatch(/Ошибка валидации/);
    expect(text).toMatch(/Номер заказа:\s*3–32 символа/);
    await expect(form.fieldError('Номер заказа')).toContainText('Номер заказа');
  });

  test('TC-SHIP-008: получатель из 1 символа → ошибка валидации', async ({ page }) => {
    const form = new ShipmentFormPage(page);
    await form.fill({
      orderNumber: uniqueOrderNumber('LAB4N'),
      plannedDate: futurePlannedDate(14),
      ...VALID_SHIPMENT,
      customerName: 'Я',
    });
    await form.save();

    await expect(page.getByRole('heading', { name: 'Новая отгрузка' })).toBeVisible();
    await expect(form.alertError()).toBeVisible();
    const text = await form.getAlertErrorText();
    expect(text).toMatch(/Ошибка валидации/);
    expect(text).toMatch(/Получатель не короче 2 символов/);
    await expect(form.fieldError('Получатель')).toContainText('Получатель не короче 2 символов');
  });

  test('TC-SHIP-015: повтор номера заказа → «Номер заказа занят»', async ({ page }) => {
    const form = new ShipmentFormPage(page);
    const orderNumber = uniqueOrderNumber('LAB4D');
    const plannedDate = futurePlannedDate(14);
    const payload = {
      orderNumber,
      plannedDate,
      customerName: VALID_SHIPMENT.customerName,
      deliveryAddress: VALID_SHIPMENT.deliveryAddress,
      packagesCount: 1,
    };

    // Шаг подготовки: создаём первую отгрузку с этим номером
    await form.fill(payload);
    await form.save();
    const detail = new ShipmentDetailPage(page);
    await detail.expectSaved();

    // Повторное создание с тем же номером
    const shipmentsPage = new ShipmentsPage(page);
    await shipmentsPage.open();
    await shipmentsPage.openNewShipment();
    await form.fill(payload);
    await form.save();

    await expect(page.getByRole('heading', { name: 'Новая отгрузка' })).toBeVisible();
    await expect(form.alertError()).toBeVisible();
    const text = await form.getAlertErrorText();
    expect(text).toMatch(/уже существует|Номер заказа занят/);
  });
});
