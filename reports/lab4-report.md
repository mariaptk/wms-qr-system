# Лабораторная работа №4. Автоматизация UI-тестов (Page Object Model)

| | |
|---|---|
| Студент | М.В. Петюк |
| Группа | 320602 |
| Дата | 18.12.2026 |
| Проект | WMS, склад и отгрузка товаров с QR-кодами |
| Приложение | https://wms-qr-system.vercel.app |
| API | https://wms-api-pai4.onrender.com |

Учётная запись для прогона: кладовщик `ivanova@example.com`. Пароль берётся из переменной окружения `DEMO_PASSWORD` / `E2E_PASSWORD` и в отчёт не входит.

---

## 1. Цель работы

Научиться писать **автоматические UI-тесты** для веб-приложения: запускать браузер из кода, находить элементы на странице, выполнять действия пользователя и проверять результат. Для организации кода используется шаблон **Page Object Model (POM)**: локаторы и действия живут в классах страниц, а в тестах остаётся только сценарий «что проверить».

Практическая часть: по тест-кейсам лабораторной №2 (создание отгрузки) автоматизированы **1 позитивный** и **3 негативных** сценария.

---

## 2. Краткая теория

### 2.1. Что такое UI-автотесты

UI-автотест открывает сайт в браузере так же, как человек: вводит текст, нажимает кнопки, читает сообщения на экране. Отличие в том, что шаги записаны программой и повторяются одинаково при каждом запуске. Это удобно для регрессии: после правок кода можно быстро убедиться, что форма отгрузки по-прежнему создаёт карточку и отклоняет неверные данные.

Автотест **не заменяет** ручное исследование новых экранов, но хорошо ловит поломки уже известных сценариев.

### 2.2. Selenium и Playwright

В методичке часто приводят пример на **Java + Selenium WebDriver**. Selenium управляет браузером через драйвер и давно стал стандартом. Для этого проекта выбран **Playwright для Node.js**: язык совпадает с кодом WMS (JavaScript), установка проще, а встроенные ожидания снижают «мигающие» падения из‑за медленной загрузки.

Идея та же, что у Selenium: открыть страницу → найти элемент → действие → проверка. Отличаются только библиотека и синтаксис.

### 2.3. Page Object Model и BasePage

**Page Object Model** — способ не дублировать селекторы. Каждая страница (вход, список отгрузок, форма) описывается классом:

- поля класса — элементы (кнопка «Сохранить», поле «Номер заказа»);
- методы — действия («войти», «заполнить форму», «сохранить»).

Тест вызывает методы страниц и **не содержит сырых локаторов** (`page.locator(...)` прямо в `test(...)` для бизнес-шагов). Так при смене вёрстки правят один page object, а не десятки тестов.

**BasePage** — общий родитель. В нём лежат действия, нужные всем экранам: переход по URL, клик по ссылке в меню, чтение блока ошибки. Конкретные страницы наследуют `BasePage` и добавляют свои поля.

### 2.4. Типы веб-элементов, которые покрыты в работе

| Тип | Где в WMS | Как используется в POM |
|---|---|---|
| Textbox (поле ввода) | Email, пароль, номер заказа, получатель, адрес… | `LoginPage`, `ShipmentFormPage` |
| Button (кнопка) | «Войти», «Сохранить» | методы `login`, `save` |
| Hyperlink (ссылка) | «Отгрузки», «Новая отгрузка», «Регистрация» | `BasePage.navLink`, `ShipmentsPage.newShipmentLink` |
| Select (выпадающий список) | Фильтр статуса на списке отгрузок | `ShipmentsPage.statusSelect` / `filterByStatus` |

В Playwright вместо аннотаций `@BeforeEach` / `@AfterEach` из JUnit используются хуки `test.beforeEach` и `test.afterEach`: перед каждым тестом выполняется вход и открытие формы, после — очистка `localStorage`.

---

## 3. Выбор тест-кейсов из ЛР2

Объект автоматизации — use case «Создание отгрузки» (`/shipments/new`). Из файла тест-кейсов ЛР2 взяты четыре кейса с однозначным ожидаемым результатом на экране.

| ID | Тип | Суть | Ожидание на UI |
|---|---|---|---|
| **TC-SHIP-001** | позитивный | Все поля заполнены корректно | «Отгрузка сохранена», статус «Новая», QR вида `SHP-` + 16 hex-символов |
| **TC-SHIP-006** | негативный | Номер заказа из 2 символов (`AB`) | Форма остаётся; «Ошибка валидации»; «Номер заказа: 3–32 символа…» |
| **TC-SHIP-008** | негативный | Получатель из 1 символа (`Я`) | Форма остаётся; «Получатель не короче 2 символов» |
| **TC-SHIP-015** | негативный | Повтор уже занятого номера заказа | Форма остаётся; «уже существует» / «Номер заказа занят» |

Почему не «пустые поля» отдельными ID: в ЛР2 пустая форма описана как TC-SHIP-024 и часто останавливается проверкой браузера (`required`) без ответа API. Выбранные негативные кейсы показывают **сообщения сервера на экране**, что нагляднее для отчёта и стабильнее для автотеста.

Номер заказа в позитивном и дублирующем сценариях генерируется уникальным (`LAB4-…`), чтобы повторный прогон не упирался в уже созданные в продакшене записи. Для TC-SHIP-015 тест сначала сам создаёт отгрузку, затем пытается создать вторую с тем же номером — так не зависит от того, сохранился ли старый `LAB2-015`.

---

## 4. Структура проекта тестов

В репозитории добавлен каталог `e2e/`:

```
e2e/
├── package.json              # зависимости Playwright, скрипт npm test
├── playwright.config.js      # baseURL, браузер Chromium, таймауты
├── .env.example              # E2E_BASE_URL, E2E_EMAIL, E2E_PASSWORD (без секрета)
├── README.md                 # как запустить
├── fixtures/
│   └── testData.js           # учётные данные и вспомогательные значения
├── pages/
│   ├── BasePage.js           # общий родитель
│   ├── LoginPage.js
│   ├── ShipmentsPage.js
│   ├── ShipmentFormPage.js
│   └── ShipmentDetailPage.js
├── scripts/
│   └── capture-lab4-screens.js
└── tests/
    └── shipment-create.spec.js
```

Из корня репозитория: `npm run test:e2e` (делегирует в `e2e`).

Среда прогона этой работы: продакшен-фронт на Vercel и API на Render. Перед тестами вызывался `GET /health`, чтобы «разбудить» free-tier Render.

---

## 5. Листинги ключевых фрагментов

### 5.1. BasePage

```javascript
class BasePage {
  constructor(page) {
    this.page = page;
  }

  async goto(path = '/') {
    await this.page.goto(path, { waitUntil: 'domcontentloaded' });
  }

  navLink(label) {
    return this.page.locator('nav').getByRole('link', { name: label });
  }

  alertError() {
    return this.page.locator('.alert-error');
  }
}
```

Класс хранит объект `page` Playwright и даёт наследникам общие методы. Локаторы ошибки и навигации описаны один раз.

### 5.2. Page Object формы отгрузки (фрагмент)

```javascript
class ShipmentFormPage extends BasePage {
  constructor(page) {
    super(page);
    this.orderNumberInput = page.locator('label')
      .filter({ hasText: 'Номер заказа' }).locator('input');
    this.saveButton = page.getByRole('button', { name: 'Сохранить' });
  }

  async fill(data) {
    if (data.orderNumber !== undefined) {
      await this.orderNumberInput.fill(String(data.orderNumber));
    }
    // …остальные поля
  }

  async save() {
    await this.saveButton.click();
  }
}
```

Тест не знает, как именно размечена вёрстка: он вызывает `fill` и `save`.

### 5.3. Пример теста (TC-SHIP-001)

```javascript
test.beforeEach(async ({ page }) => {
  const { email, password } = credentials();
  const loginPage = new LoginPage(page);
  await loginPage.open();
  await loginPage.login(email, password);
  const shipmentsPage = new ShipmentsPage(page);
  await shipmentsPage.open();
  await shipmentsPage.filterByStatus('new'); // select
  await shipmentsPage.openNewShipment();
});

test('TC-SHIP-001: …', async ({ page }) => {
  const form = new ShipmentFormPage(page);
  const orderNumber = uniqueOrderNumber('LAB4');
  await form.fill({ orderNumber, plannedDate: futurePlannedDate(14), ...VALID_SHIPMENT });
  await form.save();
  const detail = new ShipmentDetailPage(page);
  await detail.expectSaved();
  await expect(detail.statusBadge.first()).toHaveText('Новая');
  expect(await detail.getQrCode()).toMatch(/^SHP-[0-9A-F]{16}$/i);
});
```

В теле теста нет CSS-селекторов полей — только page objects и проверки.

---

## 6. Результаты прогона

Дата прогона: **18.12.2026**. Браузер: Chromium (Playwright). Стенд: https://wms-qr-system.vercel.app, API `/health` → `status: ok`, версия `0.3.0`.

Команда: `cd e2e && npm test` (из корня — `npm run test:e2e`).

| ID | Название | Результат | Комментарий |
|---|---|---|---|
| TC-SHIP-001 | Все поля заполнены | **Passed** | Карточка создана, «Новая», QR `SHP-…` |
| TC-SHIP-006 | Номер из 2 символов | **Passed** | Показана ошибка валидации номера |
| TC-SHIP-008 | Получатель из 1 символа | **Passed** | Показано «Получатель не короче 2 символов» |
| TC-SHIP-015 | Повтор номера | **Passed** | Показано сообщение о занятом номере |

**Итого: 4 passed, 0 failed** (≈ 30 с на полный прогон).

Фрагмент вывода:

```
Running 4 tests using 1 worker
  ✓  TC-SHIP-001: все поля заполнены → успех… 
  ✓  TC-SHIP-006: номер заказа из 2 символов → ошибка валидации
  ✓  TC-SHIP-008: получатель из 1 символа → ошибка валидации
  ✓  TC-SHIP-015: повтор номера заказа → «Номер заказа занят»
  4 passed
```

### Скриншоты

![Страница входа](lab4-media/01-login.png)

*Рисунок 1. Страница входа перед авторизацией кладовщика.*

![Список отгрузок](lab4-media/02-shipments-list.png)

*Рисунок 2. Список отгрузок: ссылка «Новая отгрузка» и select фильтра статуса.*

![Ошибка TC-SHIP-006](lab4-media/03-tc-ship-006-error.png)

*Рисунок 3. Негативный сценарий TC-SHIP-006: сообщение об ошибке валидации номера.*

![Успех TC-SHIP-001](lab4-media/04-tc-ship-001-success.png)

*Рисунок 4. Позитивный сценарий: «Отгрузка сохранена», статус «Новая», QR-код.*

---

## 7. Вывод

В работе настроены UI-автотесты Playwright с явным Page Object Model: общий `BasePage`, страницы входа, списка, формы и карточки. Из ЛР2 автоматизированы TC-SHIP-001, TC-SHIP-006, TC-SHIP-008 и TC-SHIP-015. Покрыты типы элементов textbox, button, hyperlink и select. Все четыре теста успешно прошли на живом стенде. Такой каркас можно расширять другими кейсами ЛР2 (адрес, вес, даты), не меняя стиль организации кода.

---

## 8. Как запустить самостоятельно

1. Убедиться, что API отвечает (Render может «спать»):

```bash
curl -sS https://wms-api-pai4.onrender.com/health
```

2. Установить зависимости и браузер Playwright:

```bash
cd e2e
npm install
npx playwright install chromium
```

3. Создать локальный `.env` (файл в git не коммитится):

```bash
cp .env.example .env
# В .env указать:
# E2E_BASE_URL=https://wms-qr-system.vercel.app
# E2E_EMAIL=ivanova@example.com
# E2E_PASSWORD=<тот же пароль, что DEMO_PASSWORD при seed:demo>
```

4. Запустить тесты:

```bash
npm test
# или из корня репозитория:
npm run test:e2e
```

Для локального фронта: поднять API и `frontend` (`npm run dev`), в `e2e/.env` задать `E2E_BASE_URL=http://localhost:5173`.

Отчёт HTML Playwright: `cd e2e && npx playwright show-report`.
