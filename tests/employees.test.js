import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { escapeLike, buildEmployeesFilter } from '../src/routes/employees.js';
import { isValidIsoDate, validateEmployeePayload } from '../src/validators/employee.js';
import { createApp } from '../src/server.js';
import { pool } from '../src/db.js';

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

function makeValidPayload(overrides = {}) {
  return {
    full_name: 'Новиков Сергей Алексеевич',
    birth_date: '1992-05-14',
    passport: '4515 112233',
    phone: '+7 (916) 555-12-34',
    address: 'г. Москва, ул. Лесная, д. 10, кв. 5',
    department_id: 1,
    position_id: 2,
    salary: 150000,
    hire_date: '2024-03-01',
    ...overrides
  };
}

describe('Валидация данных сотрудника', () => {
  it('пропускает корректные данные и нормализует строки/числа', () => {
    const res = validateEmployeePayload(
      makeValidPayload({
        full_name: '  Новиков Сергей Алексеевич  ',
        department_id: '1',
        position_id: '2',
        salary: '150000.555'
      })
    );
    assert.equal(res.valid, true);
    assert.equal(res.data.full_name, 'Новиков Сергей Алексеевич');
    assert.equal(res.data.department_id, 1);
    assert.equal(res.data.position_id, 2);
    assert.equal(res.data.salary, 150000.56);
  });

  it('отклоняет пустой payload и возвращает ошибки по всем обязательным полям', () => {
    const res = validateEmployeePayload({});
    assert.equal(res.valid, false);
    for (const key of [
      'full_name',
      'birth_date',
      'passport',
      'phone',
      'address',
      'department_id',
      'position_id',
      'salary',
      'hire_date'
    ]) {
      assert.ok(res.fields[key], `ожидалась ошибка для ${key}`);
    }
  });

  it('отклоняет неверный формат паспорта и телефона', () => {
    const res = validateEmployeePayload(
      makeValidPayload({
        passport: '4515112233',
        phone: '+79165551234'
      })
    );
    assert.equal(res.valid, false);
    assert.ok(res.fields.passport);
    assert.ok(res.fields.phone);
  });

  it('отклоняет некорректные даты и отрицательную/нулевую зарплату', () => {
    assert.equal(isValidIsoDate('2024-02-30'), false);
    assert.equal(isValidIsoDate('2024-02-29'), true);

    const res = validateEmployeePayload(
      makeValidPayload({
        birth_date: '2024-02-30',
        hire_date: '01.03.2024',
        salary: -500
      })
    );
    assert.equal(res.valid, false);
    assert.ok(res.fields.birth_date);
    assert.ok(res.fields.hire_date);
    assert.ok(res.fields.salary);
  });
});

describe('POST /api/employees', () => {
  it('создаёт сотрудника и возвращает 201 с созданной записью', async () => {
    const payload = makeValidPayload();
    const createdRow = {
      id: 42,
      ...payload,
      department_name: 'Разработка',
      position_name: 'Frontend-разработчик',
      is_fired: 0,
      fired_at: null
    };

    const mockPool = {
      async query(sql) {
        if (sql.includes('FROM departments WHERE id = ?')) return [[{ id: 1 }]];
        if (sql.includes('FROM positions WHERE id = ?')) return [[{ id: 2 }]];
        if (sql.startsWith('INSERT INTO employees')) return [{ insertId: 42 }];
        if (sql.includes('WHERE e.id = ?')) return [[createdRow]];
        throw new Error(`Unexpected SQL: ${sql}`);
      }
    };

    await withServer(mockPool, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/employees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 201);
      const data = await res.json();
      assert.equal(data.id, 42);
      assert.equal(data.birth_date, '1992-05-14');
      assert.equal(data.hire_date, '2024-03-01');
      assert.equal(data.department_name, 'Разработка');
    });
  });

  it('возвращает 400 при невалидных масках паспорта/телефона и отрицательной зарплате', async () => {
    const mockPool = {
      async query() {
        throw new Error('БД не должна вызываться при ошибке валидации');
      }
    };

    await withServer(mockPool, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/employees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          makeValidPayload({
            passport: '1234',
            phone: '89165551234',
            salary: -1000
          })
        )
      });
      assert.equal(res.status, 400);
      const data = await res.json();
      assert.ok(data.error);
      assert.ok(data.fields.passport);
      assert.ok(data.fields.phone);
      assert.ok(data.fields.salary);
    });
  });

  it('возвращает 400, если отдел или должность не найдены в БД', async () => {
    const mockPool = {
      async query(sql) {
        if (sql.includes('FROM departments WHERE id = ?')) return [[]];
        if (sql.includes('FROM positions WHERE id = ?')) return [[{ id: 2 }]];
        throw new Error(`Unexpected SQL: ${sql}`);
      }
    };

    await withServer(mockPool, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/employees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(makeValidPayload({ department_id: 999 }))
      });
      assert.equal(res.status, 400);
      const data = await res.json();
      assert.ok(data.fields.department_id);
    });
  });

  it('возвращает 409 при дубликате паспорта (ER_DUP_ENTRY)', async () => {
    const mockPool = {
      async query(sql) {
        if (sql.includes('FROM departments WHERE id = ?')) return [[{ id: 1 }]];
        if (sql.includes('FROM positions WHERE id = ?')) return [[{ id: 2 }]];
        if (sql.startsWith('INSERT INTO employees')) {
          const err = new Error('Duplicate entry');
          err.code = 'ER_DUP_ENTRY';
          err.errno = 1062;
          throw err;
        }
        throw new Error(`Unexpected SQL: ${sql}`);
      }
    };

    await withServer(mockPool, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/employees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(makeValidPayload())
      });
      assert.equal(res.status, 409);
      const data = await res.json();
      assert.ok(data.error);
      assert.ok(data.fields.passport);
    });
  });
});

describe('PUT /api/employees/:id и PATCH /api/employees/:id/fire (интеграция с БД)', () => {
  const createdIds = [];

  async function createTestEmployee(baseUrl, overrides = {}) {
    const metaRes = await fetch(`${baseUrl}/api/meta`);
    const meta = await metaRes.json();
    const departmentId = meta.departments[0].id;
    const positionId = meta.positions[0].id;

    const payload = makeValidPayload({
      department_id: departmentId,
      position_id: positionId,
      ...overrides
    });

    const res = await fetch(`${baseUrl}/api/employees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    assert.equal(res.status, 201);
    const created = await res.json();
    createdIds.push(created.id);
    return { created, meta };
  }

  after(async () => {
    try {
      if (createdIds.length > 0) {
        const placeholders = createdIds.map(() => '?').join(', ');
        await pool.query(`DELETE FROM employees WHERE id IN (${placeholders})`, createdIds);
      }
    } finally {
      await pool.end();
    }
  });

  it('успешно редактирует активного сотрудника и сохраняет изменения в БД', async () => {
    await withServer(pool, async (baseUrl) => {
      const { created, meta } = await createTestEmployee(baseUrl, {
        full_name: 'Тестов Пётр Иванович',
        passport: '9901 111111'
      });

      const nextDeptId = meta.departments[meta.departments.length - 1].id;
      const nextPosId = meta.positions[meta.positions.length - 1].id;

      const updatedPayload = makeValidPayload({
        full_name: 'Тестов Пётр Сергеевич',
        birth_date: '1991-07-20',
        passport: '9901 111111',
        phone: '+7 (999) 123-45-67',
        address: 'г. Казань, ул. Баумана, д. 5',
        department_id: nextDeptId,
        position_id: nextPosId,
        salary: 215000,
        hire_date: '2024-04-10'
      });

      const putRes = await fetch(`${baseUrl}/api/employees/${created.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedPayload)
      });
      assert.equal(putRes.status, 200);
      const updated = await putRes.json();
      assert.equal(updated.full_name, 'Тестов Пётр Сергеевич');
      assert.equal(updated.phone, '+7 (999) 123-45-67');
      assert.equal(updated.salary, 215000);
      assert.equal(updated.birth_date, '1991-07-20');
      assert.equal(updated.hire_date, '2024-04-10');

      const listRes = await fetch(`${baseUrl}/api/employees?q=${encodeURIComponent('9901 111111')}`);
      assert.equal(listRes.status, 200);
      const list = await listRes.json();
      assert.equal(list.length, 1);
      assert.equal(list[0].full_name, 'Тестов Пётр Сергеевич');
      assert.equal(list[0].address, 'г. Казань, ул. Баумана, д. 5');
      assert.equal(list[0].department_id, nextDeptId);
      assert.equal(list[0].position_id, nextPosId);
    });
  });

  it('возвращает 400 при невалидных полях, 404 при несуществующем id и 409 при дубликате паспорта', async () => {
    await withServer(pool, async (baseUrl) => {
      const { created: emp1 } = await createTestEmployee(baseUrl, {
        full_name: 'Тестова Анна Сергеевна',
        passport: '9902 222222'
      });
      const { created: emp2 } = await createTestEmployee(baseUrl, {
        full_name: 'Тестов Олег Николаевич',
        passport: '9903 333333'
      });

      const badRes = await fetch(`${baseUrl}/api/employees/${emp1.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          makeValidPayload({
            passport: 'bad',
            phone: '89990001122',
            salary: 0
          })
        )
      });
      assert.equal(badRes.status, 400);
      const badBody = await badRes.json();
      assert.ok(badBody.fields.passport);
      assert.ok(badBody.fields.phone);
      assert.ok(badBody.fields.salary);

      const notFoundRes = await fetch(`${baseUrl}/api/employees/99999999`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(makeValidPayload({ passport: '9904 444444' }))
      });
      assert.equal(notFoundRes.status, 404);

      const dupRes = await fetch(`${baseUrl}/api/employees/${emp1.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          makeValidPayload({
            department_id: emp1.department_id,
            position_id: emp1.position_id,
            passport: emp2.passport
          })
        )
      });
      assert.equal(dupRes.status, 409);
      const dupBody = await dupRes.json();
      assert.ok(dupBody.fields.passport);
    });
  });

  it('увольняет сотрудника без удаления из БД, блокирует правку уволенного (409) и отклоняет повторное увольнение (409)', async () => {
    await withServer(pool, async (baseUrl) => {
      const { created } = await createTestEmployee(baseUrl, {
        full_name: 'Увольняемый Игорь Викторович',
        passport: '9905 555555'
      });

      const fireRes = await fetch(`${baseUrl}/api/employees/${created.id}/fire`, {
        method: 'PATCH'
      });
      assert.equal(fireRes.status, 200);
      const fired = await fireRes.json();
      assert.equal(Number(fired.is_fired), 1);
      assert.ok(fired.fired_at, 'ожидается непустой fired_at');

      // Запись не удалена из БД и возвращается в GET /api/employees
      const listRes = await fetch(`${baseUrl}/api/employees?q=${encodeURIComponent('9905 555555')}`);
      assert.equal(listRes.status, 200);
      const list = await listRes.json();
      assert.equal(list.length, 1);
      assert.equal(Number(list[0].is_fired), 1);
      assert.ok(list[0].fired_at);

      // Критичный сценарий по ТЗ: попытка редактировать уволенного -> 409
      const editFiredRes = await fetch(`${baseUrl}/api/employees/${created.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          makeValidPayload({
            full_name: 'Попытка Изменить Уволенного',
            passport: '9905 555555',
            department_id: created.department_id,
            position_id: created.position_id,
            salary: 999999
          })
        )
      });
      assert.equal(editFiredRes.status, 409);
      const editFiredBody = await editFiredRes.json();
      assert.equal(editFiredBody.error, 'Редактирование уволенного сотрудника запрещено');

      // Данные в БД не изменились
      const afterCheckRes = await fetch(`${baseUrl}/api/employees?q=${encodeURIComponent('9905 555555')}`);
      const afterCheck = await afterCheckRes.json();
      assert.equal(afterCheck[0].full_name, 'Увольняемый Игорь Викторович');
      assert.equal(afterCheck[0].salary, created.salary);

      // Повторное увольнение -> 409
      const refireRes = await fetch(`${baseUrl}/api/employees/${created.id}/fire`, {
        method: 'PATCH'
      });
      assert.equal(refireRes.status, 409);

      // Увольнение несуществующего сотрудника -> 404, некорректный id -> 400
      const notFoundFire = await fetch(`${baseUrl}/api/employees/99999999/fire`, {
        method: 'PATCH'
      });
      assert.equal(notFoundFire.status, 404);

      const badIdFire = await fetch(`${baseUrl}/api/employees/abc/fire`, {
        method: 'PATCH'
      });
      assert.equal(badIdFire.status, 400);
    });
  });
});
