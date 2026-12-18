const { BasePage } = require('./BasePage');

class ShipmentFormPage extends BasePage {
  constructor(page) {
    super(page);
    this.orderNumberInput = page.locator('label').filter({ hasText: 'Номер заказа' }).locator('input');
    this.plannedDateInput = page.locator('label').filter({ hasText: 'Плановая дата' }).locator('input');
    this.customerNameInput = page.locator('label').filter({ hasText: 'Получатель' }).locator('input');
    this.deliveryAddressInput = page.locator('label').filter({ hasText: 'Адрес доставки' }).locator('input');
    this.packagesCountInput = page.locator('label').filter({ hasText: 'Количество мест' }).locator('input');
    this.weightInput = page.locator('label').filter({ hasText: 'Общий вес' }).locator('input');
    this.carrierInput = page.locator('label').filter({ hasText: 'Перевозчик' }).locator('input');
    this.commentInput = page.locator('label').filter({ hasText: 'Комментарий' }).locator('textarea');
    this.saveButton = page.getByRole('button', { name: 'Сохранить' });
    this.cancelLink = page.getByRole('link', { name: 'Отмена' });
  }

  async open() {
    await this.goto('/shipments/new');
    await this.waitForHeading('Новая отгрузка');
  }

  /**
   * Заполняет поля формы. Пустые значения не трогают поле (кроме явной очистки).
   * @param {Record<string, string|number|undefined>} data
   */
  async fill(data) {
    if (data.orderNumber !== undefined) await this.orderNumberInput.fill(String(data.orderNumber));
    if (data.plannedDate !== undefined) await this.plannedDateInput.fill(String(data.plannedDate));
    if (data.customerName !== undefined) await this.customerNameInput.fill(String(data.customerName));
    if (data.deliveryAddress !== undefined) await this.deliveryAddressInput.fill(String(data.deliveryAddress));
    if (data.packagesCount !== undefined) await this.packagesCountInput.fill(String(data.packagesCount));
    if (data.totalWeightKg !== undefined) await this.weightInput.fill(String(data.totalWeightKg));
    if (data.carrier !== undefined) await this.carrierInput.fill(String(data.carrier));
    if (data.comment !== undefined) await this.commentInput.fill(String(data.comment));
  }

  async save() {
    await this.saveButton.click();
  }

  fieldError(fieldLabel) {
    return this.page.locator('label').filter({ hasText: fieldLabel }).locator('.field-error');
  }
}

module.exports = { ShipmentFormPage };
