const { BasePage } = require('./BasePage');

class ShipmentDetailPage extends BasePage {
  constructor(page) {
    super(page);
    this.savedAlert = page.locator('.alert-success');
    this.statusBadge = page.locator('.status');
    this.qrCode = page.locator('.label-text code');
    this.editLink = page.getByRole('link', { name: 'Изменить' });
  }

  async expectSaved() {
    await this.savedAlert.waitFor({ state: 'visible' });
  }

  async getTitle() {
    return (await this.page.locator('h1').first().innerText()).trim();
  }

  async getStatusText() {
    return (await this.statusBadge.first().innerText()).trim();
  }

  async getQrCode() {
    return (await this.qrCode.innerText()).trim();
  }
}

module.exports = { ShipmentDetailPage };
