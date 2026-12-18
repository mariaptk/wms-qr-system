/**
 * Базовый Page Object: общие действия со страницей.
 * Конкретные страницы наследуют этот класс и описывают свои локаторы.
 */
class BasePage {
  /**
   * @param {import('@playwright/test').Page} page
   */
  constructor(page) {
    this.page = page;
  }

  async goto(path = '/') {
    await this.page.goto(path, { waitUntil: 'domcontentloaded' });
  }

  async waitForHeading(text) {
    await this.page.getByRole('heading', { name: text }).waitFor({ state: 'visible' });
  }

  /** Гиперссылка навигации в боковой панели */
  navLink(label) {
    return this.page.locator('nav').getByRole('link', { name: label });
  }

  async openNav(label) {
    await this.navLink(label).click();
  }

  alertError() {
    return this.page.locator('.alert-error');
  }

  alertSuccess() {
    return this.page.locator('.alert-success');
  }

  async getAlertErrorText() {
    return (await this.alertError().innerText()).trim();
  }
}

module.exports = { BasePage };
