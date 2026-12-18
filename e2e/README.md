# UI-автотесты WMS (Playwright + Page Object Model)

Автотесты формы создания отгрузки для лабораторной работы №4.

## Структура

| Путь | Назначение |
|---|---|
| `pages/BasePage.js` | Общие действия: переход, навигация, алерты |
| `pages/LoginPage.js` | Страница входа (textbox, button, hyperlink) |
| `pages/ShipmentsPage.js` | Список отгрузок (select фильтра, ссылка «Новая отгрузка») |
| `pages/ShipmentFormPage.js` | Форма создания отгрузки |
| `pages/ShipmentDetailPage.js` | Карточка после сохранения |
| `tests/shipment-create.spec.js` | TC-SHIP-001, 006, 008, 015 |
| `fixtures/testData.js` | Учётные данные и вспомогательные значения |

## Запуск

```bash
curl -sS https://wms-api-pai4.onrender.com/health   # разбудить Render
npm install
npx playwright install chromium
cp .env.example .env                                # E2E_PASSWORD из DEMO_PASSWORD
npm test
```

Из корня репозитория: `npm run test:e2e`.

## Переменные окружения

См. [`.env.example`](.env.example). Файл `.env` в git не попадает.
