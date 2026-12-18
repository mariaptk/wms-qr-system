const { BasePage } = require('./BasePage');

class ShipmentsPage extends BasePage {
  constructor(page) {
    super(page);
    this.newShipmentLink = page.getByRole('link', { name: 'Новая отгрузка' });
    this.searchInput = page.getByPlaceholder('Номер заказа, получатель или адрес');
    /** Select — фильтр по статусу на списке отгрузок */
    this.statusSelect = page.locator('.filters select').first();
    this.sortSelect = page.locator('.filters select').nth(1);
  }

  async open() {
    await this.goto('/shipments');
    await this.waitForHeading('Отгрузки');
  }

  async openNewShipment() {
    await this.newShipmentLink.click();
    await this.waitForHeading('Новая отгрузка');
  }

  /**
   * @param {string} statusValue — значение option, например "new"
   */
  async filterByStatus(statusValue) {
    await this.statusSelect.selectOption(statusValue);
  }
}

module.exports = { ShipmentsPage };
