import { Router } from 'express';

/**
 * Экранирует спецсимволы LIKE (% и _) для безопасного подстрочного поиска.
 * @param {string} value
 * @returns {string}
 */
export function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

/**
 * Разбирает положительный целочисленный идентификатор из query-параметра.
 * @param {unknown} raw
 * @returns {number | null}
 */
function parsePositiveInt(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

/**
 * Формирует SQL-условия WHERE и массив параметров для фильтрации сотрудников.
 * @param {Record<string, unknown>} query
 * @returns {{ whereSql: string, params: Array<string | number> }}
 */
export function buildEmployeesFilter(query = {}) {
  const conditions = [];
  const params = [];

  const q = typeof query.q === 'string' ? query.q.trim() : '';
  if (q.length > 0) {
    const pattern = `%${escapeLike(q)}%`;
    conditions.push('(e.full_name LIKE ? OR e.phone LIKE ? OR e.passport LIKE ?)');
    params.push(pattern, pattern, pattern);
  }

  const departmentId = parsePositiveInt(query.department_id);
  if (departmentId !== null) {
    conditions.push('e.department_id = ?');
    params.push(departmentId);
  }

  const positionId = parsePositiveInt(query.position_id);
  if (positionId !== null) {
    conditions.push('e.position_id = ?');
    params.push(positionId);
  }

  if (query.status === 'active') {
    conditions.push('e.is_fired = 0');
  } else if (query.status === 'fired') {
    conditions.push('e.is_fired = 1');
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return { whereSql, params };
}

/**
 * Создаёт Express-роутер для справочников и сотрудников.
 * @param {{ query: Function }} dbPool
 * @returns {import('express').Router}
 */
export function createEmployeesRouter(dbPool) {
  const router = Router();

  router.get('/meta', async (req, res, next) => {
    try {
      const [departments] = await dbPool.query('SELECT id, name FROM departments ORDER BY name ASC');
      const [positions] = await dbPool.query('SELECT id, name FROM positions ORDER BY name ASC');
      res.json({ departments, positions });
    } catch (error) {
      next(error);
    }
  });

  router.get('/employees', async (req, res, next) => {
    try {
      const { whereSql, params } = buildEmployeesFilter(req.query);
      const sql = `
        SELECT
          e.id,
          e.full_name,
          e.birth_date,
          e.passport,
          e.phone,
          e.address,
          e.department_id,
          d.name AS department_name,
          e.position_id,
          p.name AS position_name,
          e.salary,
          e.hire_date,
          e.is_fired,
          e.fired_at,
          e.created_at,
          e.updated_at
        FROM employees e
        JOIN departments d ON e.department_id = d.id
        JOIN positions p ON e.position_id = p.id
        ${whereSql}
        ORDER BY e.is_fired ASC, e.full_name ASC
      `;
      const [employees] = await dbPool.query(sql, params);
      res.json(employees);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
