# Учет сотрудников

Веб-приложение для ведения списка сотрудников: просмотр таблицы, поиск по ФИО, фильтрация по отделу и должности, добавление, редактирование и увольнение.

## Стек
- Node.js, Express
- MySQL (`mysql2`)
- HTML, CSS, JavaScript

## Возможности
- таблица сотрудников со всеми полями и статусом
- поиск по ФИО, телефону и паспорту, фильтрация по отделу, должности и статусу
- добавление и редактирование сотрудника с масками ввода паспорта (`0000 000000`) и телефона (`+7 (000) 000-00-00`)
- увольнение без удаления записи из базы: сотрудник получает статус «Уволен», редактирование блокируется на клиенте и на сервере

## Структура
- `db/schema.sql`, `db/seed.sql` — схема базы данных и начальные данные
- `src/db.js`, `src/server.js` — подключение к MySQL и запуск Express-сервера
- `src/routes/employees.js` — маршруты API
- `src/validators/employee.js` — валидация данных сотрудника
- `public/index.html`, `public/styles.css`, `public/app.js` — веб-интерфейс
- `tests/employees.test.js` — тесты валидации и API

## Запуск
1. Установить зависимости:
   ```bash
   npm install
   ```
2. Скопировать `.env.example` в `.env` и указать параметры подключения к MySQL (`PORT`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`).
3. Создать базу данных и загрузить схему с тестовыми данными:
   ```bash
   mysql --default-character-set=utf8mb4 -u root -p < db/schema.sql
   mysql --default-character-set=utf8mb4 -u root -p < db/seed.sql
   ```
4. Запустить сервер:
   ```bash
   npm start
   ```
   Приложение будет доступно по адресу `http://localhost:3000`.

## API
- `GET /api/meta` — списки отделов и должностей
- `GET /api/employees` — список сотрудников с фильтрацией (`q`, `department_id`, `position_id`, `status`)
- `POST /api/employees` — создание сотрудника
- `PUT /api/employees/:id` — редактирование сотрудника (запрещено для уволенных, возвращает `409`)
- `PATCH /api/employees/:id/fire` — увольнение сотрудника (`is_fired = 1`, `fired_at = NOW()`)

## Тесты
```bash
npm test
```
