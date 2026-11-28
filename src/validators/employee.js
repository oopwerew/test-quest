const PASSPORT_REGEX = /^\d{4} \d{6}$/;
const PHONE_REGEX = /^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Проверяет, что строка является корректной календарной датой в формате YYYY-MM-DD.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !DATE_REGEX.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Валидирует и нормализует входные данные сотрудника для создания или редактирования.
 * @param {Record<string, unknown>} payload
 * @returns {{
 *   valid: boolean,
 *   data?: {
 *     full_name: string,
 *     birth_date: string,
 *     passport: string,
 *     phone: string,
 *     address: string,
 *     department_id: number,
 *     position_id: number,
 *     salary: number,
 *     hire_date: string
 *   },
 *   fields?: Record<string, string>,
 *   error?: string
 * }}
 */
export function validateEmployeePayload(payload) {
  const body = payload && typeof payload === 'object' ? payload : {};
  const fields = {};

  const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
  if (!fullName) {
    fields.full_name = 'Укажите ФИО сотрудника';
  } else if (fullName.length > 150) {
    fields.full_name = 'ФИО не должно превышать 150 символов';
  }

  const birthDate = typeof body.birth_date === 'string' ? body.birth_date.trim() : '';
  if (!birthDate) {
    fields.birth_date = 'Укажите дату рождения';
  } else if (!isValidIsoDate(birthDate)) {
    fields.birth_date = 'Дата рождения должна быть в формате ГГГГ-ММ-ДД';
  }

  const passport = typeof body.passport === 'string' ? body.passport.trim() : '';
  if (!passport) {
    fields.passport = 'Укажите серию и номер паспорта';
  } else if (!PASSPORT_REGEX.test(passport)) {
    fields.passport = 'Паспорт должен быть в формате 0000 000000';
  }

  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  if (!phone) {
    fields.phone = 'Укажите контактный телефон';
  } else if (!PHONE_REGEX.test(phone)) {
    fields.phone = 'Телефон должен быть в формате +7 (000) 000-00-00';
  }

  const address = typeof body.address === 'string' ? body.address.trim() : '';
  if (!address) {
    fields.address = 'Укажите адрес проживания';
  } else if (address.length > 255) {
    fields.address = 'Адрес не должен превышать 255 символов';
  }

  const departmentId = Number(body.department_id);
  if (!Number.isInteger(departmentId) || departmentId <= 0) {
    fields.department_id = 'Выберите корректный отдел';
  }

  const positionId = Number(body.position_id);
  if (!Number.isInteger(positionId) || positionId <= 0) {
    fields.position_id = 'Выберите корректную должность';
  }

  const rawSalary = body.salary;
  const salary =
    rawSalary === '' || rawSalary === null || rawSalary === undefined
      ? NaN
      : Number(rawSalary);
  if (!Number.isFinite(salary) || salary <= 0) {
    fields.salary = 'Зарплата должна быть положительным числом';
  }

  const hireDate = typeof body.hire_date === 'string' ? body.hire_date.trim() : '';
  if (!hireDate) {
    fields.hire_date = 'Укажите дату приёма на работу';
  } else if (!isValidIsoDate(hireDate)) {
    fields.hire_date = 'Дата приёма должна быть в формате ГГГГ-ММ-ДД';
  }

  if (Object.keys(fields).length > 0) {
    return {
      valid: false,
      error: 'Проверьте корректность заполнения полей',
      fields
    };
  }

  return {
    valid: true,
    data: {
      full_name: fullName,
      birth_date: birthDate,
      passport,
      phone,
      address,
      department_id: departmentId,
      position_id: positionId,
      salary: Math.round(salary * 100) / 100,
      hire_date: hireDate
    }
  };
}
