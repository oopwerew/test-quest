import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import 'dotenv/config';
import { pool, checkConnection } from './db.js';
import { createEmployeesRouter } from './routes/employees.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Создаёт и настраивает Express-приложение.
 * @param {{ query: Function }} dbPool
 * @returns {import('express').Express}
 */
export function createApp(dbPool = pool) {
  const app = express();

  app.use(express.json());
  app.use(express.static(path.join(__dirname, '../public')));
  app.use('/api', createEmployeesRouter(dbPool));

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Маршрут не найден' });
  });

  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  });

  return app;
}

async function start() {
  const PORT = Number(process.env.PORT) || 3000;
  try {
    await checkConnection();
    console.log('Подключение к MySQL успешно установлено');
    const app = createApp(pool);
    app.listen(PORT, () => {
      console.log(`Сервер запущен на http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Ошибка подключения к базе данных:', error);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  start();
}
