import { Router } from 'express';
import { validateEmployeePayload } from '../validators/employee.js';

const EMPLOYEE_SELECT = `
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
`;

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
 * Проверяет существование отдела и должности в БД.
 * @param {{ query: Function }} dbPool
 * @param {number} departmentId
 * @param {number} positionId
 * @returns {Promise<Record<string, string> | null>}
 */
async function checkReferencesExist(dbPool, departmentId, positionId) {
  const [[deptRows], [posRows]] = await Promise.all([
    dbPool.query('SELECT id FROM departments WHERE id = ?', [departmentId]),
    dbPool.query('SELECT id FROM positions WHERE id = ?', [positionId])
  ]);

  const fields = {};
  if (deptRows.length === 0) {
    fields.department_id = 'Указанный отдел не найден';
  }
  if (posRows.length === 0) {
    fields.position_id = 'Указанная должность не найдена';
  }

  return Object.keys(fields).length > 0 ? fields : null;
}

/**
 * Возвращает базовый статус сотрудника по id или null, если он не найден.
 * @param {{ query: Function }} dbPool
 * @param {number} id
 * @returns {Promise<{ id: number, is_fired: number } | null>}
 */
async function findEmployeeStatus(dbPool, id) {
  const [rows] = await dbPool.query('SELECT id, is_fired FROM employees WHERE id = ?', [id]);
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Возвращает полную карточку сотрудника по id.
 * @param {{ query: Function }} dbPool
 * @param {number} id
 * @returns {Promise<Record<string, unknown> | null>}
 */
async function getEmployeeById(dbPool, id) {
  const [rows] = await dbPool.query(`${EMPLOYEE_SELECT} WHERE e.id = ?`, [id]);
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Проверяет, связана ли ошибка MySQL с дубликатом уникального поля.
 * @param {unknown} error
 * @returns {boolean}
 */
function isDuplicateEntryError(error) {
  return error?.code === 'ER_DUP_ENTRY' || error?.errno === 1062;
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
        ${EMPLOYEE_SELECT}
        ${whereSql}
        ORDER BY e.is_fired ASC, e.full_name ASC
      `;
      const [employees] = await dbPool.query(sql, params);
      res.json(employees);
    } catch (error) {
      next(error);
    }
  });

  router.post('/employees', async (req, res, next) => {
    try {
      const validation = validateEmployeePayload(req.body);
      if (!validation.valid) {
        return res.status(400).json({
          error: validation.error,
          fields: validation.fields
        });
      }

      const data = validation.data;
      const missingRefs = await checkReferencesExist(
        dbPool,
        data.department_id,
        data.position_id
      );
      if (missingRefs) {
        return res.status(400).json({
          error: 'Указанный отдел или должность не существуют',
          fields: missingRefs
        });
      }

      const [insertResult] = await dbPool.query(
        `INSERT INTO employees
          (full_name, birth_date, passport, phone, address, department_id, position_id, salary, hire_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.full_name,
          data.birth_date,
          data.passport,
          data.phone,
          data.address,
          data.department_id,
          data.position_id,
          data.salary,
          data.hire_date
        ]
      );

      const employee = await getEmployeeById(dbPool, insertResult.insertId);
      return res.status(201).json(employee);
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        return res.status(409).json({
          error: 'Сотрудник с таким паспортом уже существует',
          fields: { passport: 'Паспорт уже зарегистрирован' }
        });
      }
      next(error);
    }
  });

  router.put('/employees/:id', async (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (id === null) {
        return res.status(400).json({ error: 'Некорректный идентификатор сотрудника' });
      }

      const existing = await findEmployeeStatus(dbPool, id);
      if (!existing) {
        return res.status(404).json({ error: 'Сотрудник не найден' });
      }

      if (Number(existing.is_fired) === 1) {
        return res.status(409).json({ error: 'Редактирование уволенного сотрудника запрещено' });
      }

      const validation = validateEmployeePayload(req.body);
      if (!validation.valid) {
        return res.status(400).json({
          error: validation.error,
          fields: validation.fields
        });
      }

      const data = validation.data;
      const missingRefs = await checkReferencesExist(
        dbPool,
        data.department_id,
        data.position_id
      );
      if (missingRefs) {
        return res.status(400).json({
          error: 'Указанный отдел или должность не существуют',
          fields: missingRefs
        });
      }

      await dbPool.query(
        `UPDATE employees
         SET full_name = ?,
             birth_date = ?,
             passport = ?,
             phone = ?,
             address = ?,
             department_id = ?,
             position_id = ?,
             salary = ?,
             hire_date = ?
         WHERE id = ?`,
        [
          data.full_name,
          data.birth_date,
          data.passport,
          data.phone,
          data.address,
          data.department_id,
          data.position_id,
          data.salary,
          data.hire_date,
          id
        ]
      );

      const updated = await getEmployeeById(dbPool, id);
      return res.status(200).json(updated);
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        return res.status(409).json({
          error: 'Сотрудник с таким паспортом уже существует',
          fields: { passport: 'Паспорт уже зарегистрирован' }
        });
      }
      next(error);
    }
  });

  router.patch('/employees/:id/fire', async (req, res, next) => {
    try {
      const id = parsePositiveInt(req.params.id);
      if (id === null) {
        return res.status(400).json({ error: 'Некорректный идентификатор сотрудника' });
      }

      const existing = await findEmployeeStatus(dbPool, id);
      if (!existing) {
        return res.status(404).json({ error: 'Сотрудник не найден' });
      }

      if (Number(existing.is_fired) === 1) {
        return res.status(409).json({ error: 'Сотрудник уже уволен' });
      }

      await dbPool.query(
        'UPDATE employees SET is_fired = 1, fired_at = NOW() WHERE id = ?',
        [id]
      );

      const updated = await getEmployeeById(dbPool, id);
      return res.status(200).json(updated);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
