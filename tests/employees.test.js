import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { escapeLike, buildEmployeesFilter } from '../src/routes/employees.js';
import { createApp } from '../src/server.js';

describe('escapeLike', () => {
  it('экранирует спецсимволы LIKE (%, _, \\)', () => {
    assert.equal(escapeLike('100%_test\\ok'), '100\\%\\_test\\\\ok');
  });
});

describe('buildEmployeesFilter', () => {
  it('возвращает пустое условие для пустых фильтров', () => {
    assert.deepEqual(buildEmployeesFilter({}), { whereSql: '', params: [] });
    assert.deepEqual(buildEmployeesFilter({ q: '   ', department_id: '', status: 'all' }), {
      whereSql: '',
      params: []
    });
  });

  it('формирует поиск по ФИО, телефону и паспорту с экранированием', () => {
    const result = buildEmployeesFilter({ q: '  Иван_50%  ' });
    assert.equal(
      result.whereSql,
      'WHERE (e.full_name LIKE ? OR e.phone LIKE ? OR e.passport LIKE ?)'
    );
    assert.deepEqual(result.params, ['%Иван\\_50\\%%', '%Иван\\_50\\%%', '%Иван\\_50\\%%']);
  });

  it('валидирует числовые department_id и position_id и игнорирует некорректные', () => {
    assert.deepEqual(buildEmployeesFilter({ department_id: '3', position_id: '7' }), {
      whereSql: 'WHERE e.department_id = ? AND e.position_id = ?',
      params: [3, 7]
    });
    assert.deepEqual(buildEmployeesFilter({ department_id: '-1', position_id: 'abc' }), {
      whereSql: '',
      params: []
    });
  });

  it('добавляет фильтр по статусу active и fired', () => {
    assert.deepEqual(buildEmployeesFilter({ status: 'active' }), {
      whereSql: 'WHERE e.is_fired = 0',
      params: []
    });
    assert.deepEqual(buildEmployeesFilter({ status: 'fired' }), {
      whereSql: 'WHERE e.is_fired = 1',
      params: []
    });
  });

  it('комбинирует все фильтры через AND', () => {
    const result = buildEmployeesFilter({
      q: 'Петров',
      department_id: '2',
      position_id: '4',
      status: 'active'
    });
    assert.equal(
      result.whereSql,
      'WHERE (e.full_name LIKE ? OR e.phone LIKE ? OR e.passport LIKE ?) AND e.department_id = ? AND e.position_id = ? AND e.is_fired = 0'
    );
    assert.deepEqual(result.params, ['%Петров%', '%Петров%', '%Петров%', 2, 4]);
  });
});

async function withServer(dbPool, fn) {
  const app = createApp(dbPool);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('API /api/meta и /api/employees', () => {
  it('GET /api/meta возвращает отделы и должности', async () => {
    const mockPool = {
      async query(sql) {
        if (sql.includes('FROM departments')) return [[{ id: 1, name: 'Разработка' }]];
        if (sql.includes('FROM positions')) return [[{ id: 2, name: 'Инженер' }]];
        throw new Error('Unexpected SQL');
      }
    };

    await withServer(mockPool, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/meta`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.deepEqual(data, {
        departments: [{ id: 1, name: 'Разработка' }],
        positions: [{ id: 2, name: 'Инженер' }]
      });
    });
  });

  it('GET /api/employees передаёт параметры фильтрации в SQL-запрос', async () => {
    const captured = [];
    const mockPool = {
      async query(sql, params) {
        captured.push({ sql, params });
        return [[{ id: 10, full_name: 'Иванов Иван', is_fired: 0 }]];
      }
    };

    await withServer(mockPool, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/employees?q=Иван&department_id=2&status=active`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.length, 1);
      assert.equal(data[0].full_name, 'Иванов Иван');
      assert.match(captured[0].sql, /WHERE \(e\.full_name LIKE \? OR e\.phone LIKE \? OR e\.passport LIKE \?\) AND e\.department_id = \? AND e\.is_fired = 0/);
      assert.deepEqual(captured[0].params, ['%Иван%', '%Иван%', '%Иван%', 2]);
    });
  });

  it('возвращает 404 на несуществующий маршрут /api/*', async () => {
    const mockPool = { async query() { return [[]]; } };
    await withServer(mockPool, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/unknown`);
      assert.equal(res.status, 404);
      const data = await res.json();
      assert.equal(data.error, 'Маршрут не найден');
    });
  });

  it('возвращает 500 при ошибке базы данных', async () => {
    const mockPool = {
      async query() {
        throw new Error('DB connection lost');
      }
    };
    await withServer(mockPool, async (baseUrl) => {
      const origError = console.error;
      console.error = () => {};
      try {
        const res = await fetch(`${baseUrl}/api/employees`);
        assert.equal(res.status, 500);
        const data = await res.json();
        assert.equal(data.error, 'Внутренняя ошибка сервера');
      } finally {
        console.error = origError;
      }
    });
  });
});
