# Шпаргалка к защите курсовой: WMS с QR-кодами

**Студентка:** Мария Петюк, группа 320602  
**Проект:** система управления складом и отгрузкой товаров с QR-кодами  
**Репозиторий:** `mariaptk/wms-qr-system`, ветка `kurs` (коммит ориентира: `48cd8a2`)  
**ПЗ:** `docs/kursovaya-pz-fixed.docx`  
**Чеклист требований:** `internal/kursovaya-requirements.md`

> Документ для устной защиты: что это, зачем, как работает, где в коде.  
> **Правда только по коду ветки `kurs`.** Если чего-то нет в коде или UI — так и написано.  
> **Секреты, пароли и строки подключения сюда не включены.**

---

## 0. Главные находки (коротко)

1. **Три звена:** браузер → React на **Vercel** → Express на **Render** → данные в **PostgreSQL (Neon)**; журнал событий — **MongoDB Atlas** (если задан `MONGODB_URI`), иначе fallback в таблицу `audit_logs`.
2. **Три CRUD-сущности на API:** отгрузки, товары, ячейки. **В UI полный CRUD только у отгрузок**; товары и ячейки на сайте — **только просмотр** (создание/правка/удаление — через API/Postman).
3. **Роли:** `user` (кладовщик), `moderator` (старший смены), `admin`. Регистрация всегда создаёт `user`.
4. **Mongo-события** (`recordEvent`): `auth.login`, `shipment.created`, `shipment.status_changed`, `access.denied`. Удаление отгрузки, CRUD товаров/ячеек/пользователей админом — **сразу в Postgres `audit_logs`** через `writeAudit`, не через Mongo.
5. **Отказоустойчивость журнала:** таймаут подключения Mongo 1 с; при ошибке или пустом URI — запись в `audit_logs`, запрос пользователя не падает (`src/services/eventLog.js`, тест `tests/eventLog.test.js`).
6. **docker-compose** поднимает **только PostgreSQL**, не весь стек и не MongoDB.
7. **`MONGODB_URI` нет в `render.yaml`** — на Render его нужно добавить вручную; в ПЗ честно сказано, что до задания URI события идут в Postgres.
8. **Дефект DEF-SHIP-001** (низкая серьёзность): для даты `2026-02-31` API отдаёт два сообщения сразу. Из календаря UI такую дату выбрать нельзя.
9. **Страницы администрирования пользователей в UI нет** — управление пользователями только через API (`/users`).
10. **CI/CD** в workflow срабатывает на push в `main`/`ipr22` (не на `kurs`); автодеплой Render/Vercel выключен, выкладку делает Actions.

---

## 1. Как устроен проект простыми словами

### 1.1. Что это за система

На складе кладовщик создаёт **отгрузку** (документ: номер заказа, получатель, адрес, дата, места, вес). Сервер сам выдаёт уникальный **QR-код** вида `SHP-…`. Этикетку печатают и клеят на груз. На этапах сборки / упаковки / отгрузки / доставки код сканируют камерой телефона или ручным сканером — система находит отгрузку и позволяет перевести статус по цепочке.

Справочники **товаров** и **ячеек хранения** есть в базе и на экране «Справочники», но в текущей версии отгрузка **не привязана** к конкретным товарам и ячейкам (это ограничение честно описано в ПЗ и заключении).

### 1.2. Из каких частей состоит

| Часть | Что делает | Технологии (по `package.json` / README) | Где живёт |
|---|---|---|---|
| Клиент (фронтенд) | Экраны, формы, сканер | React 19, Vite 8, React Router 7, html5-qrcode | Vercel Hobby: `https://wms-qr-system.vercel.app` |
| Сервер (бэкенд) | REST API, права, QR, журнал | Node.js 22, Express 5, Sequelize 6, JWT, Joi, Helmet, qrcode, Winston | Render free: `https://wms-api-pai4.onrender.com` |
| Основная БД | Пользователи, сессии, товары, ячейки, отгрузки, аудит | PostgreSQL 16 | Neon free |
| Журнал событий | Часть «бизнес-событий» | MongoDB (драйвер `mongodb`, **без Mongoose**) | MongoDB Atlas (если задан URI) |
| CI/CD | Тесты → Docker → деплой | GitHub Actions | GitHub |
| Мониторинг | Доступность, логи, ошибки | UptimeRobot, Healthchecks.io, Sentry, Better Stack, Telegram | внешние сервисы |

### 1.3. Схема потока одного запроса

```
Пользователь в браузере
        │
        │  открывает сайт (HTML/JS с Vercel)
        ▼
  React-приложение (frontend/)
        │
        │  fetch на VITE_API_URL
        │  + Authorization: Bearer <access>
        │  + credentials: include (cookie refresh / CSRF)
        ▼
  Express API на Render (src/app.js → routes → controllers)
        │
        ├──────────────► PostgreSQL на Neon
        │                 (Sequelize-модели: users, sessions,
        │                  products, storage_locations,
        │                  shipments, audit_logs)
        │
        └──────────────► MongoDB Atlas (опционально)
                          коллекция events
                          (через src/services/eventLog.js;
                           при сбое → audit_logs)
```

**По шагам «что происходит внутри сервера»:**

1. Middleware безопасности: Helmet, CORS, request-id, JSON, sanitize, hpp, анти-SQLi по query (`src/app.js`, `src/middleware/security.js`).
2. Rate limit (глобальный / auth / user).
3. Маршрут (`src/routes/…`) → при необходимости `authenticate`, `roleGuard`, `validate` (Joi).
4. Контроллер → при необходимости сервис (`authService`, `eventLog`, `auditService`) → модель Sequelize → SQL в Postgres.
5. Ответ `{ data: … }` или `{ error: { message, details } }`.

### 1.4. Цепочка статусов отгрузки

`new → picking → packed → shipped → delivered`  
Отмена (`cancelled`) — только пока груз на складе (`new` / `picking` / `packed`).  
Правила: `src/constants/shipments.js` (сервер) и зеркало `frontend/src/lib/shipments.js` (кнопки UI).

---

## 2. Хостинг и внешние сервисы

Ниже — **имена переменных без значений**. Значения лежат в панелях сервисов / GitHub Secrets / локальном `.env` (не коммитится).

### 2.1. Vercel (фронтенд)

- **Зачем:** раздать собранный SPA (статика Vite).
- **Почему:** бесплатный Hobby, удобно с React/Vite, HTTPS из коробки.
- **Настройки:** Root Directory = `frontend`; `frontend/vercel.json` — `git.deploymentEnabled: false` (автодеплой Git выключен), SPA-rewrites на `index.html`, security headers.
- **Переменные:** `VITE_API_URL` (адрес Render), опционально `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT`, при сборке — `VITE_RELEASE` / Sentry source maps.
- **Как проверить:** открыть сайт; в DevTools → Network увидеть запросы на API; при «спящем» Render первый запрос может подождать до ~1 мин (сообщение об этом есть в `frontend/src/api.js`).

**Лимиты Hobby (ориентир из документации, на которую ссылается ПЗ):** лимиты трафика/сборок; для учебного проекта обычно хватает. Точные цифры на защите лучше открыть актуальную страницу Limits Vercel.

### 2.2. Render (бэкенд)

- **Зачем:** держать Node.js API 24/7 (с оговоркой free-плана).
- **Конфиг:** `render.yaml` — сервис `wms-api`, Node, free, Frankfurt, ветка `ipr22`, `autoDeployTrigger: "off"`, health `/health`.
- **Переменные в blueprint:** `NODE_ENV`, `NODE_VERSION`, `TZ`, `TRUST_PROXY`, `COOKIE_SAMESITE=none`, `DATABASE_SSL`, `RATE_LIMIT_MAX`, генерируемые `JWT_SECRET` / `JWT_REFRESH_SECRET`; sync:false — `DATABASE_URL`, `CORS_ORIGINS`, Sentry, Better Stack, Telegram, Healthchecks.
- **Важно:** **`MONGODB_URI` в `render.yaml` отсутствует** — добавляется вручную в Environment Render, иначе события пишутся в Postgres.
- **Как проверить:** `GET …/health` → `status: ok`, `db: ok`, поле `commit`; Swagger `/api-docs`; страница `/status`.

**Лимиты free (из README/доков Render):** сервис засыпает без трафика; cold start. В проекте UptimeRobot дергает `/health`, чтобы реже спал.

### 2.3. Neon (PostgreSQL)

- **Зачем:** управляемый Postgres без своего сервера.
- **Переменные:** `DATABASE_URL`, `DATABASE_SSL=true` на Render.
- **Лимиты free (из README):** ~100 CU-часов/мес, сон после ~5 мин простоя. Поэтому `HEALTH_DB_CACHE_MS` в production по умолчанию 15 минут — health/metrics не «будят» базу каждую минуту.
- **Как проверить:** `/health` с `db: ok`; после `seed:demo` — вход демо-пользователем.

### 2.4. MongoDB Atlas

- **Зачем:** отдельный журнал событий (документная модель удобна для «логов действий»).
- **Переменная:** `MONGODB_URI` (см. `.env.example`). Коллекция: `events`, БД — из URI.
- **Лимиты M0:** есть в источниках ПЗ (Atlas Free Cluster Limits).
- **Как проверить:** после входа документ в `events` с `action: "auth.login"`; либо при пустом URI — строка в `audit_logs`.

### 2.5. GitHub и GitHub Actions

- **Файл:** `.github/workflows/deploy.yml`.
- **Триггеры:** push в `main`/`ipr22`, PR в `main`, вручную.
- **Цепочка:** backend (ESLint+Jest+Postgres service) ∥ frontend (ESLint+Vitest+build) → docker build → deploy Render (Deploy Hook + ожидание commit на `/health`) → deploy Vercel → notify Telegram.
- **Секреты/vars (имена):** `RENDER_DEPLOY_HOOK_URL`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, опц. `SENTRY_AUTH_TOKEN`; vars `BACKEND_URL`, `FRONTEND_URL`, опц. `SENTRY_ORG`, `SENTRY_FRONTEND_PROJECT`.
- **Замечание для защиты:** код курсовой в ветке `kurs`; production в README/ПЗ собирается с `ipr22`. Mongo-журнал из `kurs` — после слияния и задания URI.

### 2.6. Telegram

- **В коде есть:** `src/services/telegram.js` — алерты бэкенда (старт, 5xx); в CI job `notify` — итог сборки.
- **Переменные:** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (Render и/или GitHub Secrets).
- **Имя бота в репозиторий не записывается** (README).

### 2.7. Прочий мониторинг (из README; панели в репо не копируются)

| Сервис | Роль | Переменная / как |
|---|---|---|
| UptimeRobot | HTTP-мониторы фронта и `/health` | вне кода |
| Healthchecks.io | heartbeat раз в минуту → Telegram при тишине | `HEALTHCHECKS_PING_URL` |
| Sentry | ошибки Node и React | `SENTRY_DSN`, `VITE_SENTRY_DSN` |
| Better Stack Logs | удалённые логи Winston | `BETTER_STACK_SOURCE_TOKEN`, `BETTER_STACK_INGESTING_HOST` |
| `/metrics`, `/status` | метрики процесса | без секретов |

### 2.8. Где смотреть переменные окружения

| Место | Что |
|---|---|
| `.env.example` / `frontend/.env.example` | полный список имён для локалки |
| `src/config/env.js` | как сервер читает и валидирует переменные |
| Render → Environment | production API |
| Vercel → Project → Environment Variables | `VITE_*` |
| GitHub → Settings → Secrets and variables → Actions | CI/CD |

---

## 3. PostgreSQL: таблицы, поля, связи, seed, роли

Схема создаётся Sequelize-моделями + `syncSchema()` (`src/config/schema.js`): недостающие таблицы/столбцы; **не** `alter: true` целиком (избегают дублей unique-ограничений). Отдельных SQL-миграций в репозитории **нет**.

Автополя Sequelize у моделей: `createdAt`, `updatedAt` (у `audit_logs` — `updatedAt: false`).

### 3.1. `users` — `src/models/user.js`

| Поле | Тип | Смысл |
|---|---|---|
| `id` | UUID PK | идентификатор |
| `email` | STRING(255) unique | логин |
| `passwordHash` | STRING(255) | bcrypt; в defaultScope скрыт |
| `role` | STRING(20) | `user` / `moderator` / `admin` |
| `name` | STRING(100) | отображаемое имя |
| `failedAttempts` | INTEGER | счётчик неудачных входов |
| `lockUntil` | DATE nullable | блокировка до времени |

### 3.2. `sessions` — `src/models/session.js`

| Поле | Смысл |
|---|---|
| `id` | UUID сессии (= `sid` в JWT) |
| `userId` | FK → users, CASCADE |
| `tokenHash` | SHA-256 refresh-токена |
| `expiresAt` | срок |
| `revokedAt` | отозвана |
| `ip`, `userAgent` | метаданные |

### 3.3. `products` — `src/models/product.js`

`id`, `sku` unique, `name`, `unit` (`pcs|kg|g|l|box|pack`), `description`, `isActive`, `createdBy` → users SET NULL.

### 3.4. `storage_locations` — `src/models/storageLocation.js`

`id`, `code` unique, `zone`, `description`, `isBlocked`, `createdBy` → users SET NULL.

### 3.5. `shipments` — `src/models/shipment.js`

`id`, `orderNumber` unique, `qrCode` unique, `customerName`, `deliveryAddress`, `plannedDate` (DATEONLY), `status`, `packagesCount`, `totalWeightKg`, `carrier`, `comment`, `shippedAt`, `createdBy` → users SET NULL. Индексы: `status`, `plannedDate`.

**Связи с products/locations в БД нет.**

### 3.6. `audit_logs` — `src/models/auditLog.js`

`id`, `userId`, `action`, `entity`, `entityId`, `details` JSONB, `ip`, `userAgent`, `createdAt`.

### 3.7. Связи (`src/models/index.js`)

- User 1—* Session (CASCADE)
- User 1—* Product / StorageLocation / Shipment / AuditLog (SET NULL на createdBy/userId)

### 3.8. Роли и права (кратко)

| Действие | user | moderator | admin |
|---|---|---|---|
| Создать отгрузку, менять статус любой | ✓ | ✓ | ✓ |
| Править карточку отгрузки | своя | любая | любая |
| Удалить отгрузку | — | — | ✓ |
| Создать товар | ✓ | ✓ | ✓ |
| PATCH товар / ячейки | — | ✓ | ✓ |
| DELETE товар / ячейка | — | — | ✓ |
| GET products | **публично** | | |
| GET locations | после входа | | |
| Пользователи / audit | — | — | ✓ |

Ранги: `src/constants/roles.js` — user=1, moderator=2, admin=3.

### 3.9. Seed

| Команда | Действие |
|---|---|
| `npm run seed` | syncSchema + админ |
| `npm run seed:demo` | + демо (`src/demoData.js`): moderator, 2 user, 10 products, 10 locations, 15 shipments |
| `npm run db:reset` / `db:reset:demo` | force sync + заново |

Пароли — из `ADMIN_PASSWORD` / `DEMO_PASSWORD`, в git не хранятся.

---

## 4. MongoDB: зачем, формат, события, fallback

### 4.1. Зачем отдельная Mongo

Postgres — строгие сущности (уникальные номера, FK, статусы). Журнал «кто что сделал» — поток документов без жёсткой схемы; Mongo удобна как event log. Основной бизнес **не** зависит от Mongo.

### 4.2. Коллекция `events`

Пишет `src/services/eventLog.js` → `insertOne` в коллекцию `events`.

Типичный документ:

```json
{
  "action": "shipment.status_changed",
  "userId": "<uuid или null>",
  "entity": "shipment",
  "entityId": "<uuid>",
  "details": { "orderNumber": "…", "from": "new", "to": "picking" },
  "ip": "…",
  "userAgent": "…",
  "createdAt": "<Date>"
}
```

### 4.3. Что идёт через `recordEvent` (Mongo → иначе audit_logs)

| action | Откуда | details (примерно) |
|---|---|---|
| `auth.login` | `authController.login` ~34–42 | `{ email }` |
| `shipment.created` | `shipmentController.create` ~194–202 | `{ orderNumber, status }` |
| `shipment.status_changed` | `shipmentController.changeStatus` ~234–242 | `{ orderNumber, from, to }` |
| `access.denied` | `roleGuard`, `assertCanEdit`, чужой user | `{ reason, … }` |

### 4.4. Что идёт только в Postgres `writeAudit` (не Mongo)

Примеры: `shipment.deleted`; `product.created/updated/deleted` (audit при create/update — **только если** роль admin); то же для locations; `user.updated` (admin), `user.role_changed`, `user.unlocked`, `user.deleted`.  
Чтение: `GET /audit` — admin (`auditController`).

### 4.5. Отказоустойчивость

Файл: `src/services/eventLog.js`.

1. Нет `MONGODB_URI` → сразу Postgres.
2. Есть URI → `MongoClient` с `serverSelectionTimeoutMS: 1000`.
3. Успех → конец.
4. Ошибка → `resetClient()`, `logger.warn`, затем `writePostgres` → `audit_logs`.
5. Если и Postgres не смог — `logger.error`, **наружу ошибка не пробрасывается** (`recordEvent` глотает сбой журнала).

Демо на защите: временно убрать/очистить `MONGODB_URI` на Render (или локально), войти → в `audit_logs` появится `auth.login`; API ответит 200. Автотест: `tests/eventLog.test.js` (мок Mongo с ECONNREFUSED).

---

## 5. Карта кода по функциям проекта

Ниже — «где лежит» и «как работает». Номера строк ориентировочные по коммиту ветки `kurs`.

### 5.1. Регистрация / вход / JWT refresh / CSRF

| Что | Где |
|---|---|
| UI вход | `frontend/src/pages/LoginPage.jsx` — `submit` → `useAuth().login` |
| UI регистрация | `RegisterPage.jsx` → `api.register` |
| Контекст | `frontend/src/auth.jsx` |
| Клиент API | `frontend/src/api.js` — `login`, `refreshSession`, CSRF в `localStorage` (`wms.csrf`) |
| Маршруты | `src/routes/auth.js` |
| Контроллер | `src/controllers/authController.js` |
| Логика | `src/services/authService.js` — bcrypt, lock 5/15 мин, session limit 3, ротация refresh |
| Токены | `src/utils/tokens.js` — access 15m, refresh 7d, HS256 |
| Cookie | `src/utils/cookies.js` — `refreshToken` HttpOnly Path=/auth; `csrf_token` читаемый |
| CSRF | `csrfGuard` в `src/middleware/security.js` на refresh/logout |
| Auth middleware | `src/middleware/authenticate.js` — роль из БД, проверка сессии |

**Сценарий входа:** форма → POST `/auth/login` → проверка пароля → Session → access+refresh+csrf → cookies → `recordEvent(auth.login)` → фронт сохраняет access в памяти и csrf в localStorage → редирект на сводку.

### 5.2. Роли и доступы

`roleGuard` (`src/middleware/roleGuard.js`), проверки в контроллерах (`assertCanEdit`, сравнение `req.user.id`), на UI — `hasRole` / `canEdit` в `lib/shipments.js` (скрытие кнопок; **настоящая** защита на сервере).

### 5.3. Товары / ячейки

Контроллеры `productController.js`, `locationController.js`; routes `products.js`, `locations.js`; UI только список — `CatalogPage.jsx`.

### 5.4. Отгрузки и статусы

`shipmentController.js` + `routes/shipments.js` + validators `validators/shipment.js` + constants `constants/shipments.js`.  
UI: список, форма, карточка — `ShipmentsPage`, `ShipmentFormPage`, `ShipmentPage`.

### 5.5. QR и сканирование

Генерация кода: `newQrCode()` в контроллере; картинка: `qrcode` → GET `/:id/qr`.  
Скан: GET `/shipments/scan/:code`; UI `ScanPage.jsx` (html5-qrcode dynamic import + ручной ввод).

### 5.6. Пользователи

API: `routes/users.js` + `userController.js`. **Страницы пользователей во фронтенде нет.**

### 5.7. Аудит / события

`eventLog.js`, `auditService.js`, `routes/audit.js`, `auditController.js`.

### 5.8. Rate limit / безопасность

`rateLimiters.js`, `security.js`, Helmet/CORS в `app.js`, `sanitize.js`, `redact.js`, bcrypt 12.

### 5.9. Валидация / ошибки / логи

`middleware/validate.js` + `validators/*`; `errorHandler.js` + `utils/errors.js`; Winston `utils/logger.js` + Better Stack опционально; `requestLog.js`.

### 5.10. Тесты

Backend Jest: `tests/api.test.js`, `shipments.test.js`, `eventLog.test.js`, `monitoring.test.js`, `rateLimit.test.js`, `errors.test.js` (README: 47; ПЗ упоминает 48 — ориентир «десятки тестов»).  
Frontend Vitest: `hooks.test.js`, `lib/shipments.test.js`.

### 5.11. Фронтенд-страницы

Маршруты и lazy: `App.jsx` 8–16, 79–94. Страницы в `frontend/src/pages/`.

### 5.12. Дебаунс и lazy-loading

`useDebounced` — `hooks.js` ~31–37; список отгрузок 300 мс; справочники тоже.  
`React.lazy` + `Suspense` в `App.jsx`; сканер дополнительно dynamic-import `html5-qrcode`.

### 5.13. CI/CD и Docker

`.github/workflows/deploy.yml`; `Dockerfile` (только backend); `docker-compose.yml` — **только postgres:16-alpine**.

---

## 6. Честные слабые места и как о них говорить

| Слабое место | Как сказать на защите |
|---|---|
| CRUD в UI только у отгрузок | «Три модуля CRUD есть на API; для курсовой в интерфейсе полностью закрыты отгрузки — основной сценарий склада. Товары и ячейки смотрятся в UI, пишутся через API/Postman. В заключении ПЗ это указано.» |
| Нет связи отгрузка–товар–ячейка | «Справочники заведены отдельно; позиции в отгрузке — развитие системы.» |
| docker-compose только Postgres | «Compose для локальной БД разработки. Образ API — Dockerfile; Mongo — Atlas или локально отдельно; в проде API на Render.» |
| DEF-SHIP-001 | «Несуществующая дата вроде 31 февраля: API правильно отклоняет, но клеит лишнее сообщение о “прошлой дате”. Из UI такую дату не выбрать. Серьёзность низкая, выпуск не блокирует.» |
| Free-тарифы / сон Render и Neon | «Учебный деплой на free: cold start, лимит CU Neon — поэтому кеш health 15 мин и пинг UptimeRobot.» |
| Санкции / доступность зарубежного SaaS | «Риск недоступности сервисов из региона учтён в приложении Г ПЗ; архитектура не привязана к одному вендору жёстко — код свой, данные в SQL.» |
| Ветка `kurs` vs деплой с `ipr22` | «ПЗ прямо пишет: Mongo из kurs заработает после merge и `MONGODB_URI`; до этого fallback в Postgres.» |
| Нет UI пользователей | «Админ-операции пользователей — через защищённый API; отдельный экран не делался.» |
| Сообщения браузера на EN | «HTML5-валидация зависит от языка браузера; серверные ошибки — на русском.» |
| Mongoose не используется | «Сознательно: один insert в коллекцию через официальный драйвер, без ODM.» |

---

## 7. Вероятные вопросы преподавателя (≥40) и короткие ответы

Говори своими словами; ниже — смысл ответа.

### 7.1. Архитектура

1. **Что такое трёхзвенная архитектура у вас?** — Браузер с React, сервер Express, база Postgres (+ опционально Mongo для журнала).
2. **Почему клиент и API на разных доменах?** — Статику удобно на Vercel, API с Node — на Render; поэтому CORS, `COOKIE_SAMESITE=none`, CSRF на cookie-маршрутах.
3. **Что такое REST?** — Ресурсы по URL, методы GET/POST/PUT/PATCH/DELETE, ответы JSON.
4. **Где OpenAPI/Swagger?** — `/api-docs`, описание в `src/docs/openapi.js`.
5. **Что делает middleware?** — Промежуточные функции Express: лог, CORS, auth, валидация, роли, лимиты.
6. **Как идёт запрос от кнопки до БД?** — React → `api.js` → fetch → route → middleware → controller → Sequelize → Postgres.
7. **Зачем SPA и rewrites в vercel.json?** — Чтобы `/shipments/…` при обновлении страницы отдавал `index.html`, а роутер React разобрал путь.
8. **Почему access в памяти, а refresh в cookie?** — Access короткий и не читается скриптом с диска как refresh; refresh HttpOnly, чтобы XSS его не украл.

### 7.2. Выбор технологий

9. **Почему React?** — Компоненты, маршруты, экосистема; требование дисциплины — клиент на React.
10. **Почему Express?** — Простой REST на Node, middleware, много примеров.
11. **Почему Sequelize, а не «голый» SQL?** — Модели, параметризованные запросы, меньше риска склейки SQL.
12. **Почему Joi?** — Единые схемы body/query/params, `stripUnknown`, понятные сообщения.
13. **Почему Vite?** — Быстрая dev-сборка современного фронта.
14. **Почему qrcode + html5-qrcode?** — Сервер рисует PNG/SVG; клиент читает камерой в браузере.

### 7.3. MongoDB vs PostgreSQL

15. **Зачем две СУБД?** — Postgres для структурированных сущностей и ограничений; Mongo — журнал событий-документов.
16. **Что будет без Mongo?** — Система работает; события пишутся в `audit_logs`.
17. **Почему не Mongoose?** — Нужен простой `insertOne`, схема жёстко не требуется.
18. **Какие события в Mongo?** — `auth.login`, `shipment.created`, `shipment.status_changed`, `access.denied`.
19. **Удаление отгрузки в Mongo?** — Нет, сразу `writeAudit` → `shipment.deleted` в Postgres.
20. **Где код fallback?** — `src/services/eventLog.js`, таймаут 1 с.

### 7.4. Отказоустойчивость

21. **Сломается ли создание отгрузки, если Mongo лежит?** — Нет: контроллер уже сохранил отгрузку; журнал пытается Mongo и уходит в Postgres.
22. **Как доказать?** — Тест `eventLog.test.js` или убрать `MONGODB_URI` и проверить `audit_logs`.
23. **Что с Neon sleep?** — Кеш проверки БД 15 мин в prod, чтобы не жечь CU-часы.
24. **Что с Render sleep?** — Cold start; UptimeRobot/Healthchecks; фронт пишет «просыпается до минуты».

### 7.5. Безопасность

25. **Как хранятся пароли?** — Только bcrypt-хеш, 12 раундов (в тесте меньше).
26. **Защита от перебора?** — Блокировка после 5 попыток на 15 мин + rate limit на `/auth/*`.
27. **Что в JWT?** — `sub`, `role` (но роль для доступа перечитывается из БД), `sid`, срок; подпись HS256.
28. **Зачем CSRF?** — На refresh/logout браузер сам шлёт cookie; double-submit cookie + заголовок.
29. **SQL-инъекции?** — Sequelize с параметрами + экранирование LIKE + middleware по опасным шаблонам в query.
30. **XSS?** — Helmet CSP, sanitize строк, JSON escape; пароль не режется (нужен спецсимвол).
31. **CORS?** — Белый список `CORS_ORIGINS`.
32. **Сколько сессий?** — До 3; четвёртый вход гасит старую; reuse refresh отзывает все.

### 7.6. Тестирование

33. **Какие автотесты?** — Jest+Supertest на Postgres; Vitest на хуки/правила статусов.
34. **Что проверяет eventLog-тест?** — При мёртвой Mongo вход/создание/статус = 200 и запись в `audit_logs`.
35. **Ручные проверки?** — Postman коллекции; отчёт lab3; контрольные примеры в гл. 3 ПЗ.
36. **DEF-SHIP-001?** — См. раздел 6.

### 7.7. Деплой

37. **Кто деплоит?** — GitHub Actions после зелёных тестов; Render/Vercel auto-deploy выключены.
38. **Как Actions узнаёт, что Render обновился?** — Ждёт `/health` с тем же `commit`, что `GITHUB_SHA`.
39. **Что в Docker?** — Образ API; compose — локальный Postgres.
40. **Какие секреты где?** — Render/Vercel/GitHub Secrets; не в git.

### 7.8. ПЗ / СТП / предметная область

41. **Цель работы?** — Веб-приложение учёта отгрузок с QR и ролями (формулировка во введении ПЗ).
42. **Три модуля?** — Отгрузки, товары, ячейки (CRUD на API).
43. **Объект / предмет?** — Процесс отгрузки / веб-средства учёта с QR.
44. **Зачем QR, а не только номер заказа?** — Быстрый поиск на полу склада без набора длинного номера.
45. **Какие роли на складе?** — Кладовщик, старший смены, администратор.
46. **ИИ в работе?** — В §2.1 ПЗ указано использование Cursor (подсказки, черновики); ответственность за текст и код — студента.
47. **Оформление?** — СТП 01–2024, структура титул→задание→…→приложения А–Г (чеклист).
48. **Почему в UI нет редактирования справочников?** — Сознательное ограничение объёма UI; API полный (честный ответ).
49. **Что покажете из мониторинга?** — `/status`, страница «Мониторинг», опционально тестовая ошибка админом.
50. **Как устроен дебаунс?** — `useDebounced` 300 мс: строка в URL меняется сразу, запрос к API — после паузы.

---

## 8. План демонстрации (7–10 минут) и чек-лист

### 8.1. Сценарий показа

1. **(30 с)** Открыть фронт; кратко: склад, QR, три роли, Vercel+Render+Neon.
2. **(30 с)** Показать `/health` и при желании Swagger.
3. **(1 мин)** Вход кладовщиком (`ivanova@…` / пароль из окружения, не называть вслух с экрана презентации). Сводка: KPI, статусы.
4. **(2 мин)** Новая отгрузка → сохранить → карточка с QR → «Печать»/PNG → «Начать сборку» (смена статуса).
5. **(1,5 мин)** Сканер: ручной ввод кода (камера — если HTTPS/localhost и разрешение) → следующий статус.
6. **(1 мин)** Список: поиск с паузой, фильтр статуса, просроченные.
7. **(1 мин)** Справочники: товары/ячейки, поиск; честно сказать «правка через API».
8. **(1 мин)** Мониторинг; при наличии админа — не обязательно жать test-error на проде.
9. **(1 мин)** Код: `eventLog.js` (fallback) + `App.jsx` (lazy) + `ShipmentsPage` (debounce). Опционально: «без Mongo событие в audit_logs».
10. **(30 с)** Слабые места одним абзацем + «готово к вопросам».

### 8.2. Чек-лист до защиты

- [ ] Работают ссылки фронта и `/health` (учти cold start Render).
- [ ] Демо-данные актуальны (`seed:demo` на нужную БД при необходимости).
- [ ] Знаешь пароли демо, **не светишь** их на слайдах.
- [ ] Прогнан сценарий кладовщика на проде или локально.
- [ ] Открыт VS Code на ветке `kurs` (worktree), поиск Ctrl+Shift+F работает.
- [ ] ПЗ `kursovaya-pz-fixed.docx` + эта шпаргалка под рукой.
- [ ] Можешь показать Postman или curl создания товара (доказательство CRUD справочника).
- [ ] Можешь объяснить DEF-SHIP-001 и отсутствие UI пользователей.
- [ ] Telegram/Sentry — только если реально настроены; не выдумывать.
- [ ] Запасной план: локальный `npm start` + `frontend npm run dev`, если интернет/хостинг ляжет.

---

## 9. Как ориентироваться в коде: от экрана к коду

Этот раздел — на случай, если преподаватель ткнёт в любую кнопку и спросит: «Где это рисуется? Что будет при нажатии?»

### 9.1. Общий метод поиска (для новичка)

#### Шаг A. Понять, что за элемент на сайте

1. Открой сайт (прод или `http://localhost:5173`).
2. Нажми **F12** (DevTools).
3. Вкладка **Elements** (Inspector): кнопка выбора элемента (иконка курсора) → клик по кнопке на странице → справа HTML. Смотри текст («Войти»), классы (`btn btn-primary`).
4. Вкладка **Network**: поставь фильтр Fetch/XHR → нажми кнопку ещё раз → смотри **Method**, **URL**, **Status**, тело ответа.
5. Вкладка **Console**: если ошибка — красный текст (часто подсказка, какой модуль упал).

#### Шаг B. Найти отрисовку во фронтенде

1. Открой проект в VS Code (папка репозитория / worktree `kurs`).
2. **Ctrl+Shift+F** (поиск по проекту) — вставь **точный текст кнопки**, например `Войти` или `Начать сборку`.
3. Обычно попадёшь в `frontend/src/pages/….jsx` или `App.jsx`.
4. Рядом с кнопкой ищи `onClick={…}` или у формы `onSubmit={…}` — это обработчик.
5. Если обработчик вызывает `api.чтоТо` — открой `frontend/src/api.js` и найди этот метод: там **HTTP-метод и путь**.

#### Шаг C. Найти обработку на бэкенде

1. По URL из Network / `api.js`, например `POST /shipments`, иди в `src/routes/`.  
   - Префикс монтируется в `src/routes/index.js` (`/shipments` → `routes/shipments.js`).
2. В файле маршрута смотри цепочку: `authenticate` → `roleGuard` → `validate` → `asyncHandler(controller.fn)`.
3. Открой функцию контроллера в `src/controllers/…`.
4. Если есть сервис — `src/services/…` (auth, eventLog, audit…).
5. Обращения к данным: `Shipment.create`, `User.findOne` → модель в `src/models/…` → **таблица** `tableName`.

#### Шаг D. Шпаргалка «как искать»

| Есть | Ищем так |
|---|---|
| Текст на кнопке | Ctrl+Shift+F по `frontend/` |
| URL `/auth/login` | Ctrl+Shift+F `'/login'` в `src/routes` или `router.post('/login'` |
| Имя таблицы `shipments` | модель с `tableName: 'shipments'` |
| Событие Mongo `auth.login` | поиск `auth.login` или `recordEvent` |
| Проверка роли | `roleGuard(` или `ROLE_RANK` / `hasRole` |
| Страница по адресу `/scan` | `App.jsx` → `<Route path="/scan"` → lazy-файл |

#### Шаг E. Как открыть проект и прыгать по коду

1. `File → Open Folder` → каталог с веткой `kurs`.
2. **Ctrl+P** — быстрый переход к файлу по имени (`ShipmentPage`).
3. **Ctrl+Shift+F** — поиск строки по всему проекту.
4. **F12** / Ctrl+клик по имени функции — Go to Definition (если JS-язык сервис понял импорт).
5. **Alt+←** — назад.
6. Держи слева дерево: `frontend/src/pages`, `src/routes`, `src/controllers`, `src/services`, `src/models`.

---

### 9.2. Полная таблица: элемент UI → код → API → БД

**Нет в UI (важно):** отдельного раздела «Пользователи» / «Аудит» / форм создания товара или ячейки **нет**. Их CRUD — только API.

Обозначения путей: FE = `frontend/src`, BE = `src`.

#### Общая оболочка (после входа)

| Элемент | FE файл / место | Обработчик | API | Backend | Данные |
|---|---|---|---|---|---|
| Навигация «Сводка / Отгрузки / …» | `App.jsx` ~18–24, 39–41 `NavLink` | переход React Router | нет | — | — |
| Lazy-загрузка страниц | `App.jsx` ~8–16, `Suspense` ~61 | при первом заходе на маршрут качается chunk | нет | — | — |
| Защита маршрутов | `RequireAuth` `App.jsx` ~54–63 | нет user → `/login` | при старте `refreshSession` → `POST /auth/refresh` | `routes/auth.js` + `csrfGuard` + `authController.refresh` | `sessions` |
| Кнопка «Выйти» | `App.jsx` ~46 | `logout` из `auth.jsx` ~32–37 | `POST /auth/logout` + CSRF | `authController.logout` | `sessions.revokedAt` |
| Подпись роли | `App.jsx` ~45 + `ROLE_LABELS` в `lib/shipments.js` | — | — | — | из объекта user после login/refresh |

#### Вход `/login`

| Элемент | FE | Обработчик | API | Backend | Данные / события |
|---|---|---|---|---|---|
| Поля Email/Пароль | `LoginPage.jsx` ~45–53 | `setForm` | — | — | — |
| Кнопка «Войти» | ~55–57 `type="submit"` | `submit` ~16–27 → `login()` | `POST /auth/login` (`api.js` ~116–119) | `authLimiter` → `validate(loginSchema)` → `authController.login` → `authService.login` | `users`, `sessions`; событие **`auth.login`** (Mongo/`audit_logs`) |
| Ссылка «Регистрация…» | ~58 `Link to=/register` | навигация | — | — | — |

#### Регистрация `/register`

| Элемент | FE | Обработчик | API | Backend | Данные |
|---|---|---|---|---|---|
| Форма имя/email/пароль | `RegisterPage.jsx` | `submit` ~12–24 | `POST /auth/register` | `authController.register` → `authService.register` (роль всегда `user`) | `users` |
| «Зарегистрироваться» | ~50–52 | то же | то же | то же | то же |
| Ссылка на вход | ~53 | navigate | — | — | — |

*Событие Mongo при регистрации **не** пишется (в коде `recordEvent` только на login).*

#### Сводка `/`

| Элемент | FE | Обработчик | API | Backend | Данные |
|---|---|---|---|---|---|
| Загрузка KPI | `DashboardPage.jsx` ~11 | `useLoad` → `api.shipmentStats` | `GET /shipments/stats` | `shipmentController.stats` | `shipments` (агрегаты) |
| Список «на сегодня» | ~12–14 | `api.shipments({ plannedFrom/To: today })` | `GET /shipments?…` | `shipmentController.list` | `shipments` |
| «Новая отгрузка» | ~21 `Link` | переход `/shipments/new` | — | — | — |
| «Сканировать QR» | ~22 | `/scan` | — | — | — |
| KPI «На сегодня» / «Просрочено» | ~29–33 | `Link` с query | потом список дергает GET | list | `shipments` |
| Полоски статусов | ~45–51 | `Link to=/shipments?status=` | — | — | — |
| Клик по отгрузке в списке | ~66 | `Link to=/shipments/:id` | — | — | — |

#### Список отгрузок `/shipments`

| Элемент | FE | Обработчик | API | Backend | Данные |
|---|---|---|---|---|---|
| Поиск | `ShipmentsPage.jsx` ~61–62 | `update({search})` + **`useDebounced(..., 300)`** ~30 | `GET /shipments?search=` | `list` ILIKE | `shipments` |
| Фильтр статуса | ~63–66 | `update({status})` | `GET …&status=` | list | |
| Даты с/по | ~67–68 | `plannedFrom/To` | query | list | |
| Сортировка | ~69–71 | `sort` | query | list (whitelist полей) | |
| «↑/↓» | ~72–75 | `order` asc/desc | query | list | |
| «Сбросить» | ~77 | `setParams({})` | снова GET без фильтров | list | |
| Строка таблицы | ~100 | `navigate(/shipments/id)` | — | — | — |
| Пагинация | ~119–121 | `page±1` | `GET …&page=` | list | |
| «Новая отгрузка» | ~57 | Link | — | — | — |
| Режим overdue | query `overdue=1` ~33–35, фильтр `isOverdue` | GET с `plannedTo=вчера` | list + фильтр на клиенте | |

#### Форма создания/правки `/shipments/new`, `/shipments/:id/edit`

| Элемент | FE | Обработчик | API | Backend | Данные / события |
|---|---|---|---|---|---|
| Загрузка при edit | `ShipmentFormPage.jsx` ~17–27 | `api.shipment(id)` | `GET /shipments/:id` | `getById` | `shipments` |
| «Сохранить» | ~102 submit | `createShipment` или `updateShipment` ~36 | `POST /shipments` или `PUT /shipments/:id` | `create` / `replace` (+ `assertCanEdit`) | insert/update `shipments`; при create — **`shipment.created`** |
| «Отмена» | ~103 Link | назад | — | — | — |
| Валидация полей | подсказки UI + ошибки API | — | — | Joi `validators/shipment.js` | — |

#### Карточка `/shipments/:id`

| Элемент | FE | Обработчик | API | Backend | Данные / события |
|---|---|---|---|---|---|
| Загрузка | `ShipmentPage.jsx` ~42 | `api.shipment` | GET `:id` | getById | |
| Картинка QR | `useQrImage` ~19–34 | `api.shipmentQr` | `GET /:id/qr` | `qrImage` (библиотека qrcode) | читает `qrCode` |
| Кнопки «Следующий шаг» | ~104–109 | `changeStatus(status)` ~50–60 | `PATCH /:id/status` | `changeStatus` | update; **`shipment.status_changed`** |
| «Изменить» | ~115 | Link edit если `canEdit` | — | на сервере при PUT снова проверка | |
| «Удалить» (только admin) | ~116 | `remove` ~63–70 | `DELETE /:id` | `roleGuard(admin)` + `remove` | delete; **`writeAudit shipment.deleted`** (Postgres) |
| «Печать этикетки» | ~134 | `window.print()` | нет | — | — |
| «Скачать PNG» | ~135 | скачивание blob-URL | уже получен GET qr | — | — |
| «← К списку» | ~117 | Link | — | — | — |

#### Сканер `/scan`

| Элемент | FE | Обработчик | API | Backend | Данные / события |
|---|---|---|---|---|---|
| «Включить камеру» | `ScanPage.jsx` ~84–86 | `startCamera` ~45–61, dynamic `html5-qrcode` | нет до распознавания | — | — |
| Кадр камеры | callback ~54 | `lookup(text)` ~17–37 | `GET /shipments/scan/:code` | `scan` | `shipments` по `qrCode` |
| «Выключить камеру» | ~87 | `stopCamera` | — | — | — |
| Поле + «Найти» | ~89–91 | `lookup(manual)` | тот же GET scan | scan | |
| Кнопки следующего статуса | ~108–111 | `advance` ~68–73 | `PATCH …/status` | changeStatus | **`shipment.status_changed`** |
| «Открыть карточку» | ~113 | Link | — | — | — |

#### Справочники `/catalog`

| Элемент | FE | Обработчик | API | Backend | Данные |
|---|---|---|---|---|---|
| Вкладка «Товары» | `CatalogPage.jsx` ~70 | `setTab('products')` | — | — | — |
| Вкладка «Ячейки» | ~71 | `setTab('locations')` | — | — | — |
| Поиск | ~72–73 + debounce ~63 | `api.products` / `api.locations` | `GET /products` (без auth!) / `GET /locations` (с auth) | list | `products` / `storage_locations` |
| Кнопок создать/изменить | **нет в UI** | — | POST/PATCH/DELETE есть на API | controllers | + audit при admin |

#### Мониторинг `/monitoring`

| Элемент | FE | Обработчик | API | Backend | Данные |
|---|---|---|---|---|---|
| Автообновление | `MonitoringPage.jsx` ~50–68 | каждые 10 с `api.metrics` | `GET /metrics` | `routes/monitoring.js` | процесс + `checkDatabase` |
| «Страница метрик API» | ~91 | внешняя ссылка | `GET /status` HTML | monitoring | |
| «Swagger» | ~92 | ссылка | `/api-docs` | swagger-ui | |
| «Ошибка на сервере» (admin) | ~137 | `backendError` → `api.backendTestError` | `POST /monitoring/test-error` | `authenticate`+`roleGuard(admin)` → throw | Sentry/Telegram |
| «Ошибка во фронтенде» | ~138 | `Sentry.captureException` | нет обязательного API | — | Sentry browser |
| «Сбой рендеринга» | ~139 | `setCrash(true)` → ErrorBoundary | — | — | Sentry/boundary |

#### Ошибка ErrorBoundary

| Элемент | FE | Обработчик |
|---|---|---|
| «Попробовать снова» | `main.jsx` ~16 | `resetError` Sentry boundary |

---

### 9.3. Шесть разборов «нажала кнопку — что произошло»

#### Пример 1. Войти

1. `LoginPage` submit → `auth.login` → `api.login` → `POST /auth/login`.
2. `authLimiter` + Joi email/password.
3. `authService.login`: найти user, bcrypt, снять lock/счётчик, лимит сессий, создать `sessions`, подписать access/refresh, csrf.
4. `setAuthCookies`; `recordEvent({ action: 'auth.login' })` → Mongo или `audit_logs`.
5. Ответ JSON; фронт кладёт access в память, csrf в `localStorage`; переход на `/`.

#### Пример 2. Создать отгрузку

1. Форма → `api.createShipment` → `POST /shipments` с Bearer.
2. `authenticate` + `userLimiter` + `roleGuard('user')` + Joi (дата не в прошлом, номер и т.д.).
3. `create`: уникальность номера → `Shipment.create` со `status:'new'`, `qrCode: SHP-…`, `createdBy`.
4. `recordEvent('shipment.created')`.
5. 201 → редирект на карточку; QR догрузится отдельно GET `…/qr`.

#### Пример 3. Смена статуса (Mongo-событие)

1. Кнопка «Начать сборку» → `PATCH /shipments/:id/status` `{ status: 'picking' }`.
2. Auth; Joi status; `changeStatus`: проверка `SHIPMENT_TRANSITIONS`.
3. Save; если `shipped` — заполнить `shippedAt`.
4. `recordEvent('shipment.status_changed', details: { from, to })`.
5. UI обновляет карточку через `setData`.

#### Пример 4. Сканирование QR

1. Камера или «Найти» → `normalizeQr` → `GET /shipments/scan/SHP-…`.
2. Auth; `scan` ищет по `qrCode`; 404 если нет.
3. Показ результата; «Упаковано» → тот же PATCH status, что в примере 3.

#### Пример 5. Поиск с дебаунсом

1. Ввод в поиск списка → каждый символ пишет `search` в URL.
2. `useDebounced` ждёт 300 мс без новых символов.
3. `useLoad` → `GET /shipments?search=…`.
4. Сервер ILIKE по номеру/получателю/адресу с экранированием `%_`.
5. Устаревший ответ отбрасывается счётчиком в `useLoad` (быстрый ввод не покажет старый список).

#### Пример 6. Отказ в доступе (событие `access.denied`)

1. Кладовщик жмёт то, что UI мог скрыть, но запрос всё же ушёл (или чужой PUT).
2. `roleGuard` или `assertCanEdit` / проверка в `userController`.
3. `logSecurity` + `recordAccessDenied` → Mongo/`audit_logs` с `action: 'access.denied'`.
4. Ответ **403**; операция не выполняется.

---

### 9.4. 15 тренировочных вопросов «покажите в коде»

1. **Где кнопка «Войти»?** — `frontend/src/pages/LoginPage.jsx` ~55–57, форма `onSubmit={submit}`.
2. **Где вызывается API входа?** — `frontend/src/api.js` метод `login` ~116–119; контекст `auth.jsx` ~29–30.
3. **Где маршрут POST login на сервере?** — `src/routes/auth.js` ~13.
4. **Где пишется `auth.login` в журнал?** — `src/controllers/authController.js` ~34–42 → `recordEvent`.
5. **Где React.lazy для страниц?** — `frontend/src/App.jsx` ~8–16.
6. **Где дебаунс поиска отгрузок?** — `ShipmentsPage.jsx` ~30; хук `hooks.js` ~31–37.
7. **Где цепочка статусов на сервере?** — `src/constants/shipments.js` `SHIPMENT_TRANSITIONS`.
8. **Где те же переходы для подписей кнопок?** — `frontend/src/lib/shipments.js` `TRANSITIONS` / `ACTION_LABELS`.
9. **Где проверка «можно ли править чужую отгрузку»?** — сервер `assertCanEdit` в `shipmentController.js` ~55–76; UI `canEdit` в `lib/shipments.js` ~44–47.
10. **Где генерация QR-строки?** — `newQrCode` в `shipmentController.js` ~32–34 при `create`.
11. **Где картинка QR?** — `qrImage` ~175–184; фронт `useQrImage` в `ShipmentPage.jsx`.
12. **Где fallback Mongo → Postgres?** — `src/services/eventLog.js` `recordEvent` ~61–96, таймаут в `insertMongo` ~33.
13. **Где rate limit на логин?** — `authLimiter` в `routes/auth.js` + настройка в `rateLimiters.js` / `config/env.js`.
14. **Где кнопка «Удалить» отгрузку и почему её нет у кладовщика?** — `ShipmentPage.jsx` ~116 `hasRole(user,'admin')`; сервер `roleGuard('admin')` в `routes/shipments.js` ~54–58.
15. **Где CSRF проверяется?** — `csrfGuard` `src/middleware/security.js` ~65–78; вешается на refresh/logout в `routes/auth.js` ~15–16; фронт шлёт заголовок из `localStorage` в `api.js` `refreshSession`/`logout`.

---

### 9.5. Мини-шпаргалка «URL → файл маршрута»

| URL | Файл |
|---|---|
| `/auth/*` | `src/routes/auth.js` |
| `/shipments/*` | `src/routes/shipments.js` |
| `/products/*` | `src/routes/products.js` |
| `/locations/*` | `src/routes/locations.js` |
| `/users/*` | `src/routes/users.js` |
| `/audit` | `src/routes/audit.js` |
| `/health`, `/metrics`, `/status`, `/monitoring/test-error` | `src/routes/monitoring.js` |

| Таблица | Модель |
|---|---|
| `users` | `src/models/user.js` |
| `sessions` | `session.js` |
| `products` | `product.js` |
| `storage_locations` | `storageLocation.js` |
| `shipments` | `shipment.js` |
| `audit_logs` | `auditLog.js` |
| Mongo `events` | не модель Sequelize — `services/eventLog.js` |

---

## 10. Что помечено как «в коде нет» (чтобы не выдумать)

- UI админки пользователей и просмотра аудита.
- UI создания/редактирования товаров и ячеек.
- Связь отгрузки с товарами/ячейками в БД.
- Mongo/Mongoose-схемы; SQL-файлы миграций.
- `MONGODB_URI` в `render.yaml`.
- docker-compose с API или Mongo (только Postgres).
- Автодеплой ветки `kurs` в текущем `deploy.yml` (триггеры `main`/`ipr22`).
- Имя Telegram-бота и URL панелей UptimeRobot/Sentry в репозитории.

---

*Конец шпаргалки. Удачи на защите.*
