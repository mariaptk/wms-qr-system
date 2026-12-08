# Контрольная работа. Интеграция клиентской и серверной частей, оптимизация и деплой

| | |
|---|---|
| Студент | М.В. Петюк |
| Группа | 320602 |
| Дата | 08.12.2026 |
| Проект | WMS, склад и отгрузка товаров с QR-кодами |
| Ветка | `kr22` |

Клиент не переписывался. Список, карточка и форма отгрузки уже были. В этой ветке поиск отгрузок явно ждёт паузу 300 мс, а страницы грузятся через `React.lazy` и `Suspense`. HTTP-клиент — `fetch`, axios в проекте нет.

## 1. Ссылки

| Что | Адрес |
|---|---|
| Сайт | https://wms-qr-system.vercel.app |
| API | https://wms-api-pai4.onrender.com |
| Проверка API | https://wms-api-pai4.onrender.com/health |
| Ветка | https://github.com/mariaptk/wms-qr-system/tree/kr22 |

Скриншот делает студентка: открытый сайт https://wms-qr-system.vercel.app после входа `ivanova@example.com`.

08.12.2026 ответ `GET /health` был таким: `status` «ok», база «ok», версия `0.3.0`, commit `765edfc6aa87fe9f772ad94fe016c461116bb594`, `env` «production». Это сборка, которая уже стоит на Render. Код ветки `kr22` с ленивыми страницами в этот ответ ещё не входит: workflow выкладывает `main` и `ipr22`, а в `render.yaml` указана ветка `ipr22`.

## 2. Как связаны клиент и сервер

Адрес API читается в `frontend/src/api.js`:

```js
export const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/+$/, '');
```

Локально в `frontend/.env` стоит `VITE_API_URL=http://localhost:3000`. На Vercel та же переменная указывает на `https://wms-api-pai4.onrender.com`. Vite подставляет `VITE_*` в текст сборки, поэтому смена адреса требует новой сборки.

Запросы идут через `fetch` (`credentials: 'include'`). Тело — JSON. После входа к запросу добавляется `Authorization: Bearer` с access-токеном из памяти модуля. Axios нет.

Сайт и API — разные источники: `https://wms-qr-system.vercel.app` и `https://wms-api-pai4.onrender.com`. Браузер пускает такой запрос только если сервер разрешил origin. В `src/app.js` список берётся из `CORS_ORIGINS`. Локально по умолчанию это `http://localhost:5173` и `http://localhost:3000` (`src/config/env.js`). На опубликованном API предварительный `OPTIONS` с origin сайта вернул `204` и заголовок `access-control-allow-origin: https://wms-qr-system.vercel.app`, плюс `access-control-allow-credentials: true`. Чужой origin в белый список не попадает.

Скриншот делает студентка: ответ `/health` и заголовки CORS в инструментах браузера или в Render.

## 3. Листинги

### Сервис API

Файл `frontend/src/api.js`. Общая отправка и методы отгрузок:

```js
response = await fetch(url, init);
// ...
export const api = {
  shipments: (query) => request('/shipments', { query }),
  shipment: (id) => request(`/shipments/${id}`),
  createShipment: (body) => request('/shipments', { method: 'POST', body }),
  updateShipment: (id, body) => request(`/shipments/${id}`, { method: 'PUT', body }),
  changeStatus: (id, status) => request(`/shipments/${id}/status`, { method: 'PATCH', body: { status } }),
  shipmentQr: (id) => request(`/shipments/${id}/qr`, { headers: { Accept: 'image/png' } }),
};
```

`request` при `401` один раз обновляет сессию через `POST /auth/refresh` и повторяет вызов. Картинка QR приходит как blob: у `<img>` нельзя приложить заголовок `Authorization`.

### Список

Файл `frontend/src/pages/ShipmentsPage.jsx`. Маршрут `/shipments`. Фильтры лежат в строке адреса, список приходит из `api.shipments`.

```js
const search = useDebounced(filters.search, 300);
const query = overdueOnly
  ? { plannedTo: dayBefore(todayIso()), sort: 'plannedDate', order: 'asc', limit: 100, page: 1 }
  : { ...filters, search, limit: 20 };
const { data, error, loading } = useLoad(() => api.shipments(query), [JSON.stringify(query)]);
```

Повторный ключ `search` перекрывает сырую строку из `filters`, поэтому в запрос уходит уже отложенное значение.

Скриншот делает студентка: список отгрузок с поиском, фильтром статуса и страницами.

### Карточка

Файл `frontend/src/pages/ShipmentPage.jsx`. Маршрут `/shipments/:id`.

```js
const { data: shipment, error, loading, setData } = useLoad(
  () => api.shipment(id).then((r) => r.data),
  [id],
);
const qrUrl = useQrImage(id);
```

`useQrImage` после монтирования качает PNG и кладёт его в `URL.createObjectURL`. Кнопки следующего статуса берут цепочку из `nextStatuses`. Своя карточка в статусах «Новая», «Сборка» и «Упакована» даёт ссылку «Изменить». Удаление на кнопке есть только у администратора.

Скриншот делает студентка: карточка отгрузки с этикеткой QR и статусом.

### Форма

Файл `frontend/src/pages/ShipmentFormPage.jsx`. Создание — `/shipments/new`, правка — `/shipments/:id/edit`. Одна страница: если в адресе есть `id`, форма сначала пустая и заполняется из `api.shipment`.

```js
const { data } = editing
  ? await api.updateShipment(id, payload)
  : await api.createShipment(payload);
navigate(`/shipments/${data.id}`, { replace: true, state: { saved: true } });
```

Поля держатся в `useState`. На создании у даты стоит `min` равный сегодняшнему дню. Ошибка API показывается через `ErrorMessage`, текст поля — через `fieldError`.

Скриншот делает студентка: форма «Новая отгрузка» и та же форма в режиме изменения.

### Оптимизация 1. Пауза поиска

Файл `frontend/src/hooks.js`, использование — `ShipmentsPage.jsx`.

```js
export function useDebounced(value, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
```

Поле обновляет адрес сразу, а `useLoad` зависит от строки запроса, в которой поиск уже отложен. Пока человек печатает, предыдущий таймер сбрасывается. `useLoad` дополнительно выбрасывает ответ устаревшего запроса, если более новый успел уйти раньше.

Проверка `frontend/src/hooks.test.js`: значения `O`, `OR`, `ORD` с шагом 80 мс не меняют строку запроса. Через 300 мс после последней буквы приходит одна строка `ORD`. Тест прошёл. Запрос на каждый символ не уходит.

Скриншот делает студентка: вкладка Network при быстром наборе в поиске отгрузок — один запрос `GET /shipments?search=...` после паузы, а не по запросу на букву.

### Оптимизация 2. Разделение кода по маршрутам

Файл `frontend/src/App.jsx`.

```js
const ShipmentsPage = lazy(() => import('./pages/ShipmentsPage.jsx'));
const ShipmentPage = lazy(() => import('./pages/ShipmentPage.jsx'));
const ShipmentFormPage = lazy(() => import('./pages/ShipmentFormPage.jsx'));
const ScanPage = lazy(() => import('./pages/ScanPage.jsx'));

<Suspense fallback={<Loading text="Загрузка раздела…" />}>{children}</Suspense>
```

Так же вынесены вход, регистрация, сводка, справочники и мониторинг. Пока файл страницы грузится, виден текст «Загрузка раздела…». Оболочка с меню при этом остаётся: `Suspense` стоит внутри `RequireAuth`, уже после проверки сессии.

Сборка `npm run build` 08.12.2026 разложила страницы по файлам. Библиотека камеры в первый файл не вошла: `ScanPage.jsx` подключает `html5-qrcode` через `import()` только в момент включения камеры, и этот кусок получился отдельным файлом около 368 КБ. Сами страницы — отдельные файлы по 2–6 КБ. Общий `index` около 308 КБ: в нём React, маршрутизатор и Sentry.

Скриншот делает студентка: список файлов `frontend/dist/assets` после `npm run build`, где видны отдельные `ShipmentsPage`, `ShipmentPage`, `ShipmentFormPage` и файл камеры.

## 4. Состояния списка

Файл `frontend/src/pages/ShipmentsPage.jsx`. Компоненты — `frontend/src/components/ui.jsx`.

| Состояние | Когда | Что на экране |
|---|---|---|
| Загрузка | `loading && !data` | «Загрузка…» и индикатор |
| Ошибка | объект `error` от `useLoad` | красный блок с `error.message` и списком `details`, если сервер прислал поля |
| Пустой список | `rows.length === 0` | «Отгрузок по этим условиям нет» |

Повторная загрузка при уже показанных строках таблицу не прячет: условие спиннера требует отсутствия данных. Ошибка сети из `fetch` превращается в `ApiError` с текстом «Сервер недоступен…».

Скриншот делает студентка: пустой результат поиска и, отдельно, сообщение об ошибке, если API выключен.

## 5. Деплой

| Часть | Где | Как выкладывается |
|---|---|---|
| Клиент | Vercel, каталог `frontend`, сайт https://wms-qr-system.vercel.app | Сборка Vite. В `frontend/vercel.json` автодеплой из Git выключен (`git.deploymentEnabled: false`), все адреса SPA отдаются как `index.html` |
| API | Render, сервис https://wms-api-pai4.onrender.com | `render.yaml`: ветка `ipr22`, `npm start`, проверка `/health`. Автодеплой по push выключен (`autoDeployTrigger: off`) |
| Выкладка | GitHub Actions, `.github/workflows/deploy.yml` | Push в `main` или `ipr22`: тесты, затем Render Deploy Hook и `vercel deploy`. Ветка `kr22` в этот список не входит |

Переменные, без значений:

| Где | Имена |
|---|---|
| Vercel | `VITE_API_URL`. По желанию `VITE_SENTRY_DSN`. Токен загрузки source maps в сборке CI, не в браузере: `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` |
| Render | `DATABASE_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `CORS_ORIGINS`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`. Мониторинг, если включён: `SENTRY_DSN`, `BETTER_STACK_SOURCE_TOKEN`, `BETTER_STACK_INGESTING_HOST`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `HEALTHCHECKS_PING_URL` |
| GitHub Actions | `RENDER_DEPLOY_HOOK_URL`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`. Адреса в переменных: `BACKEND_URL`, `FRONTEND_URL` |

Секреты лежат в панелях Vercel, Render и GitHub. Файлы `.env` в git не входят.

Локально: в корне `npm start` (сервер на порту 3000), в `frontend` файл `.env` со строкой `VITE_API_URL=http://localhost:3000` и команда `npm run dev`. Вход: `ivanova@example.com`. Пароль в отчёт не входит.

Скриншот делает студентка: проект Vercel с корневым каталогом `frontend` и сервис Render со ссылкой на `/health`.

## 6. Ответы на контрольные вопросы

### 1. Как устроена клиент-серверная схема этого проекта?

Браузер открывает React-приложение с Vercel. Данные склада отдаёт отдельный REST API на Render, база PostgreSQL к браузеру не подключена. Клиент ходит на адрес из `VITE_API_URL`. Сервер проверяет JWT, роль и поля Joi и сам пишет в базу через Sequelize.

### 2. Почему на клиенте fetch, а не axios?

В `frontend/package.json` зависимостей axios нет. Все вызовы собраны в `frontend/src/api.js` вокруг одного `fetch`: общий разбор JSON и картинок, подстановка токена и один повтор после обновления сессии. Второй HTTP-клиент здесь ничего не добавляет.

### 3. Как устроена маршрутизация?

`react-router-dom` версии 7, компонент `BrowserRouter` в `frontend/src/main.jsx`, таблица маршрутов в `frontend/src/App.jsx`. Отгрузки: `/shipments`, `/shipments/new`, `/shipments/:id`, `/shipments/:id/edit`. Без сессии `RequireAuth` уводит на `/login`. Прямой адрес вроде `/shipments/123` на Vercel не даёт 404: `vercel.json` отдаёт `index.html`, дальше адрес разбирает маршрутизатор.

### 4. Где состояние и какие хуки?

Состояние страниц — хуки, отдельного хранилища нет. `useState` держит форму, пользователя и текст поиска. `useEffect` запускает загрузку, таймер debounce и картинку QR. `useLoad` в `frontend/src/hooks.js` совмещает `useState`, `useRef`, `useCallback` и `useEffect`. Контекст входа — `useContext` в `frontend/src/auth.jsx`.

### 5. Как выглядит один запрос списка?

`ShipmentsPage` вызывает `api.shipments(query)`. `request` собирает `URL` из `API_URL + '/shipments'` и query-параметров, ставит `Accept: application/json` и Bearer-токен, затем `fetch`. Успех — тело `{ data, meta }`. Ошибка — `ApiError` со статусом и `error.message`.

### 6. Как адрес сервера попадает в клиент?

Из `import.meta.env.VITE_API_URL`. Локально это строка в `frontend/.env`. Если переменной нет, код подставляет `http://localhost:3000`. На Vercel значение задаётся в настройках проекта до сборки. Имя без префикса `VITE_` в браузерный код не попадает.

### 7. Что такое CORS в этой паре сайтов?

Страница и API на разных хостах, поэтому браузер спрашивает разрешение. Сервер в `src/app.js` отвечает разрешением только для origin из `CORS_ORIGINS` и разрешает cookie (`credentials: true`). Проверка 08.12.2026: `OPTIONS /shipments` с origin `https://wms-qr-system.vercel.app` получил этот origin в `access-control-allow-origin`. Запрос без заголовка `Origin` (curl, Postman) белый список не блокирует.

### 8. Где лежит сессия?

Access-токен хранится в переменной модуля `accessToken` в `api.js` и умирает вместе с вкладкой. В `localStorage` лежит только CSRF-ключ `wms.csrf`, он нужен заголовку `X-CSRF-Token` на обновлении и выходе. Refresh — cookie `refreshToken` с `HttpOnly` и путём `/auth` (`src/utils/cookies.js`). Скрипт страницы эту cookie прочитать не может. После перезагрузки `AuthProvider` вызывает `refreshSession()`.

### 9. Как список показывает загрузку, ошибку и пустоту?

`useLoad` возвращает `loading`, `error` и `data`. Пока данных нет и запрос идёт, рисуется `Loading`. Если `fetch` или сервер вернули ошибку, рисуется `ErrorMessage`. Если массив строк пуст, рисуется `Empty` с текстом «Отгрузок по этим условиям нет». Это три разных условия в `ShipmentsPage.jsx`, а не одна надпись на все случаи.

### 10. Чем создание отгрузки отличается от правки?

Оба режима — `ShipmentFormPage`. Без `id` форма сразу заполнена пустым шаблоном `emptyShipmentForm`, дата не может быть раньше сегодня. С `id` поля приходят из `GET /shipments/:id`, сохранение идёт `PUT`, а не `POST`. После успеха оба режима открывают карточку и показывают «Отгрузка сохранена» по `location.state.saved`.

### 11. Какие две оптимизации реально есть в коде?

Первая: debounce поиска отгрузок, `useDebounced(..., 300)` в `ShipmentsPage.jsx`. Вторая: `React.lazy` и `Suspense` для страниц в `App.jsx`. Это не комментарии. Пауза проверяется тестом `frontend/src/hooks.test.js`. Разделение видно в результате `npm run build`: отдельные файлы страниц и отдельный файл библиотеки камеры.

### 12. Почему поиск не должен ходить на сервер на каждую букву?

Каждая буква иначе даёт свой `GET /shipments`. На складе в списке десятки строк, а бесплатный API на Render легко разбудить пачкой запросов. Пауза 300 мс собирает слово в один запрос. Адресная строка при этом меняется сразу, поэтому поле не «замирает».

### 13. Что попадает в отдельные части сборки?

`React.lazy(() => import(...))` говорит сборщику Vite вынести модуль в свой файл. После сборки отдельно лежат вход, регистрация, сводка, список, карточка, форма, сканер, справочники и мониторинг. `html5-qrcode` тянется только из `ScanPage` динамическим `import()` и в общий `index` не входит. Пока кусок не приехал, `Suspense` показывает «Загрузка раздела…».

### 14. Как запустить проект локально?

В корне после `npm install` и своего `.env`: `npm start` — API на порту 3000. В каталоге `frontend`: `.env` со строкой `VITE_API_URL=http://localhost:3000`, затем `npm run dev` — сайт на порту 5173. Демо-кладовщик: `ivanova@example.com`. Пароль берётся из переменной окружения при заполнении базы и в репозиторий не записывается.

### 15. Как устроены Vercel и Render и какие переменные нужны?

Vercel собирает каталог `frontend`. Ветка, которую workflow выкладывает сам, — `main` или `ipr22`. Render по `render.yaml` следит за `ipr22` и стартует `npm start`. Оба автодеплоя по голому push выключены, выкладку запускает GitHub Actions после тестов. На Vercel нужен `VITE_API_URL`. На Render нужны адрес базы, два секрета JWT, `CORS_ORIGINS` и учётная запись администратора. Значения в отчёт не входят. Ветка контрольной `kr22` эти правила выкладки не меняет.

### 16. Что в этой работе сознательно не делалось?

Не добавлялись react-query, виртуальный список и websocket: список постраничный, живой ленты событий нет. Форма и карточка не переписывались. Камера по-прежнему включается только на странице сканера. Продакшен с `kr22` сам не обновится, пока коммит не попадёт в `ipr22` или `main` и не пройдёт workflow. `npm run db:reset` не запускался.

## 7. Вывод

Клиент на React Router показывает список отгрузок, карточку и общую форму создания и правки. С сервером он говорит через `fetch` и `VITE_API_URL`, CORS на опубликованном API сайт пускает. У списка есть отдельные состояния загрузки, ошибки и пустого результата. Две оптимизации в коде: поиск ждёт 300 мс и не шлёт запрос на каждый символ, страницы и библиотека камеры вынесены из первого файла сборки. Сайт и API уже открыты по адресам из раздела 1. Ветка `kr22` содержит эту контрольную и на Render сама не выкладывается.
