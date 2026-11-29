document.addEventListener('DOMContentLoaded', () => {
  const tbody = document.getElementById('employeesTbody');
  const statusMessage = document.getElementById('statusMessage');
  const tableCard = document.getElementById('tableCard');
  const statTotal = document.getElementById('statTotal');
  const statActive = document.getElementById('statActive');
  const statFired = document.getElementById('statFired');

  const searchInput = document.getElementById('searchInput');
  const departmentFilter = document.getElementById('departmentFilter');
  const positionFilter = document.getElementById('positionFilter');
  const statusFilter = document.getElementById('statusFilter');
  const resetFiltersBtn = document.getElementById('resetFiltersBtn');
  const filterCount = document.getElementById('filterCount');
  const addEmployeeBtn = document.getElementById('addEmployeeBtn');

  const employeeModal = document.getElementById('employeeModal');
  const employeeModalTitle = document.getElementById('employeeModalTitle');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const cancelModalBtn = document.getElementById('cancelModalBtn');
  const employeeForm = document.getElementById('employeeForm');
  const formError = document.getElementById('formError');
  const saveEmployeeBtn = document.getElementById('saveEmployeeBtn');

  const fieldPassport = document.getElementById('fieldPassport');
  const fieldPhone = document.getElementById('fieldPhone');
  const fieldDepartmentId = document.getElementById('fieldDepartmentId');
  const fieldPositionId = document.getElementById('fieldPositionId');

  const fireConfirmModal = document.getElementById('fireConfirmModal');
  const closeFireModalBtn = document.getElementById('closeFireModalBtn');
  const cancelFireBtn = document.getElementById('cancelFireBtn');
  const confirmFireBtn = document.getElementById('confirmFireBtn');
  const fireEmployeeName = document.getElementById('fireEmployeeName');
  const fireConfirmError = document.getElementById('fireConfirmError');

  let searchTimer = null;
  let hasLoadedOverallStats = false;
  let editingEmployeeId = null;
  let firingEmployeeId = null;
  let employeesById = new Map();

  function formatDate(isoDateStr) {
    if (!isoDateStr) return '—';
    const parts = String(isoDateStr).slice(0, 10).split('-');
    if (parts.length === 3) {
      const [year, month, day] = parts;
      return `${day}.${month}.${year}`;
    }
    return String(isoDateStr);
  }

  function formatSalary(amount) {
    const num = Number(amount);
    if (Number.isNaN(num)) return '—';
    return new Intl.NumberFormat('ru-RU', {
      maximumFractionDigits: 0
    }).format(num) + ' ₽';
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatPassportMask(value) {
    const digits = String(value).replace(/\D/g, '').slice(0, 10);
    if (digits.length <= 4) return digits;
    return `${digits.slice(0, 4)} ${digits.slice(4)}`;
  }

  function formatPhoneMask(value) {
    const raw = String(value);
    if (!raw || raw === '+' || raw === '+7' || raw === '+7 ') {
      return '';
    }
    if (raw === '+7 (') {
      return '+7 (';
    }

    let digits = raw.replace(/\D/g, '');
    if (!digits) return '';
    if (digits === '7' || digits === '8') {
      return '+7 (';
    }
    if (digits.length === 12 && digits[0] === '7' && (digits[1] === '7' || digits[1] === '8')) {
      digits = digits.slice(2);
    } else if (digits[0] === '7' || digits[0] === '8') {
      digits = digits.slice(1);
    }
    digits = digits.slice(0, 10);
    if (!digits) return '';

    let formatted = `+7 (${digits.slice(0, 3)}`;
    if (digits.length > 3) formatted += `) ${digits.slice(3, 6)}`;
    if (digits.length > 6) formatted += `-${digits.slice(6, 8)}`;
    if (digits.length > 8) formatted += `-${digits.slice(8, 10)}`;
    return formatted;
  }

  function applyPassportInputMask() {
    const pos = fieldPassport.selectionStart ?? fieldPassport.value.length;
    const digitsBeforeCursor = fieldPassport.value.slice(0, pos).replace(/\D/g, '').length;
    const formatted = formatPassportMask(fieldPassport.value);
    fieldPassport.value = formatted;

    let cursorPos = 0;
    let seenDigits = 0;
    while (cursorPos < formatted.length && seenDigits < digitsBeforeCursor) {
      if (/\d/.test(formatted[cursorPos])) {
        seenDigits += 1;
      }
      cursorPos += 1;
    }
    fieldPassport.setSelectionRange(cursorPos, cursorPos);
  }

  function applyPhoneInputMask() {
    const raw = fieldPhone.value;
    const pos = fieldPhone.selectionStart ?? raw.length;
    const isAtEnd = pos >= raw.length;
    const formatted = formatPhoneMask(raw);
    fieldPhone.value = formatted;

    if (isAtEnd) {
      fieldPhone.setSelectionRange(formatted.length, formatted.length);
      return;
    }

    const digitsBeforeCursor = raw.slice(0, pos).replace(/\D/g, '').length;
    let cursorPos = 0;
    let seenDigits = 0;
    while (cursorPos < formatted.length && seenDigits < digitsBeforeCursor) {
      if (/\d/.test(formatted[cursorPos])) {
        seenDigits += 1;
      }
      cursorPos += 1;
    }
    fieldPhone.setSelectionRange(Math.max(cursorPos, formatted ? 4 : 0), Math.max(cursorPos, formatted ? 4 : 0));
  }

  function showStatus(text, type = 'loading') {
    statusMessage.textContent = text;
    statusMessage.className = `status-box status-box--${type}`;
    statusMessage.hidden = false;
  }

  function hideStatus() {
    statusMessage.hidden = true;
    statusMessage.textContent = '';
  }

  function updateStats(employees) {
    const total = employees.length;
    const fired = employees.filter((e) => Number(e.is_fired) === 1).length;
    const active = total - fired;

    statTotal.textContent = total;
    statActive.textContent = active;
    statFired.textContent = fired;
    hasLoadedOverallStats = true;
  }

  async function refreshOverallStats() {
    try {
      const response = await fetch('/api/employees');
      if (!response.ok) return;
      const employees = await response.json();
      if (Array.isArray(employees)) {
        updateStats(employees);
      }
    } catch (err) {
      console.error('Ошибка обновления статистики:', err);
    }
  }

  function getActiveFilters() {
    return {
      q: searchInput.value.trim(),
      department_id: departmentFilter.value,
      position_id: positionFilter.value,
      status: statusFilter.value
    };
  }

  function hasActiveFilters(filters) {
    return Boolean(
      filters.q ||
      filters.department_id ||
      filters.position_id ||
      filters.status
    );
  }

  function buildEmployeesUrl(filters) {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.department_id) params.set('department_id', filters.department_id);
    if (filters.position_id) params.set('position_id', filters.position_id);
    if (filters.status) params.set('status', filters.status);

    const qs = params.toString();
    return qs ? `/api/employees?${qs}` : '/api/employees';
  }

  function populateSelect(selectEl, items) {
    items.forEach((item) => {
      const option = document.createElement('option');
      option.value = String(item.id);
      option.textContent = item.name;
      selectEl.appendChild(option);
    });
  }

  async function loadMeta() {
    try {
      const response = await fetch('/api/meta');
      if (!response.ok) return;
      const meta = await response.json();
      if (Array.isArray(meta.departments)) {
        populateSelect(departmentFilter, meta.departments);
        populateSelect(fieldDepartmentId, meta.departments);
      }
      if (Array.isArray(meta.positions)) {
        populateSelect(positionFilter, meta.positions);
        populateSelect(fieldPositionId, meta.positions);
      }
    } catch (err) {
      console.error('Ошибка загрузки справочников:', err);
    }
  }

  function clearFormErrors() {
    formError.hidden = true;
    formError.textContent = '';

    employeeForm.querySelectorAll('.form-control.is-invalid').forEach((el) => {
      el.classList.remove('is-invalid');
    });
    employeeForm.querySelectorAll('.field-error').forEach((el) => {
      el.textContent = '';
    });
  }

  function clearFieldError(name) {
    const input = employeeForm.elements.namedItem(name);
    if (input instanceof HTMLElement) {
      input.classList.remove('is-invalid');
    }
    const errEl = employeeForm.querySelector(`.field-error[data-error-for="${name}"]`);
    if (errEl) {
      errEl.textContent = '';
    }
  }

  function showFormErrors(message, fields) {
    if (message) {
      formError.textContent = message;
      formError.hidden = false;
    }

    if (fields && typeof fields === 'object') {
      Object.entries(fields).forEach(([name, text]) => {
        const input = employeeForm.elements.namedItem(name);
        if (input instanceof HTMLElement) {
          input.classList.add('is-invalid');
        }
        const errEl = employeeForm.querySelector(`.field-error[data-error-for="${name}"]`);
        if (errEl) {
          errEl.textContent = text;
        }
      });
    }
  }

  function fillFormFromEmployee(employee) {
    employeeForm.elements.full_name.value = employee.full_name || '';
    employeeForm.elements.birth_date.value = String(employee.birth_date || '').slice(0, 10);
    employeeForm.elements.hire_date.value = String(employee.hire_date || '').slice(0, 10);
    employeeForm.elements.passport.value = formatPassportMask(employee.passport || '');
    employeeForm.elements.phone.value = formatPhoneMask(employee.phone || '');
    employeeForm.elements.address.value = employee.address || '';
    employeeForm.elements.department_id.value = employee.department_id ? String(employee.department_id) : '';
    employeeForm.elements.position_id.value = employee.position_id ? String(employee.position_id) : '';
    employeeForm.elements.salary.value = employee.salary !== undefined && employee.salary !== null ? String(employee.salary) : '';
  }

  function openEmployeeModal(employee = null) {
    if (employee && Number(employee.is_fired) === 1) {
      return;
    }

    clearFormErrors();
    employeeForm.reset();

    if (employee) {
      editingEmployeeId = employee.id;
      employeeModalTitle.textContent = 'Редактировать сотрудника';
      fillFormFromEmployee(employee);
    } else {
      editingEmployeeId = null;
      employeeModalTitle.textContent = 'Новый сотрудник';
    }

    employeeModal.hidden = false;
    employeeForm.elements.full_name.focus();
  }

  function closeEmployeeModal() {
    employeeModal.hidden = true;
    editingEmployeeId = null;
    employeeForm.reset();
    clearFormErrors();
  }

  function openFireModal(employee) {
    if (!employee || Number(employee.is_fired) === 1) {
      return;
    }
    firingEmployeeId = employee.id;
    fireEmployeeName.textContent = employee.full_name || '';
    fireConfirmError.hidden = true;
    fireConfirmError.textContent = '';
    fireConfirmModal.hidden = false;
    confirmFireBtn.focus();
  }

  function closeFireModal() {
    fireConfirmModal.hidden = true;
    firingEmployeeId = null;
    fireEmployeeName.textContent = '';
    fireConfirmError.hidden = true;
    fireConfirmError.textContent = '';
  }

  async function handleFireConfirm() {
    if (firingEmployeeId === null) {
      return;
    }

    fireConfirmError.hidden = true;
    fireConfirmError.textContent = '';
    confirmFireBtn.disabled = true;
    confirmFireBtn.textContent = 'Сохранение...';

    try {
      const response = await fetch(`/api/employees/${firingEmployeeId}/fire`, {
        method: 'PATCH'
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        fireConfirmError.textContent = data.error || 'Ошибка увольнения';
        fireConfirmError.hidden = false;
        return;
      }

      const filtersActive = hasActiveFilters(getActiveFilters());
      closeFireModal();
      await loadEmployees();
      if (filtersActive) {
        await refreshOverallStats();
      }
    } catch (err) {
      console.error('Ошибка увольнения сотрудника:', err);
      fireConfirmError.textContent = 'Ошибка сохранения. Проверьте соединение с сервером.';
      fireConfirmError.hidden = false;
    } finally {
      confirmFireBtn.disabled = false;
      confirmFireBtn.textContent = 'Уволить';
    }
  }

  function readEmployeePayload() {
    return {
      full_name: employeeForm.elements.full_name.value.trim(),
      birth_date: employeeForm.elements.birth_date.value,
      passport: employeeForm.elements.passport.value.trim(),
      phone: employeeForm.elements.phone.value.trim(),
      address: employeeForm.elements.address.value.trim(),
      department_id: employeeForm.elements.department_id.value,
      position_id: employeeForm.elements.position_id.value,
      salary: employeeForm.elements.salary.value,
      hire_date: employeeForm.elements.hire_date.value
    };
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    clearFormErrors();

    const payload = readEmployeePayload();
    const isEdit = editingEmployeeId !== null;
    const url = isEdit ? `/api/employees/${editingEmployeeId}` : '/api/employees';
    const method = isEdit ? 'PUT' : 'POST';

    saveEmployeeBtn.disabled = true;
    saveEmployeeBtn.textContent = 'Сохранение...';

    try {
      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        showFormErrors(data.error || 'Ошибка сохранения', data.fields);
        return;
      }

      const filtersActive = hasActiveFilters(getActiveFilters());
      closeEmployeeModal();
      await loadEmployees();
      if (filtersActive) {
        await refreshOverallStats();
      }
    } catch (err) {
      console.error('Ошибка сохранения сотрудника:', err);
      showFormErrors('Ошибка сохранения. Проверьте соединение с сервером.');
    } finally {
      saveEmployeeBtn.disabled = false;
      saveEmployeeBtn.textContent = 'Сохранить';
    }
  }

  function renderTable(employees) {
    tbody.innerHTML = '';
    employeesById = new Map();

    employees.forEach((emp) => {
      const empId = Number(emp.id);
      employeesById.set(empId, emp);

      const isFired = Number(emp.is_fired) === 1;
      const tr = document.createElement('tr');
      if (isFired) {
        tr.className = 'row-fired';
      }

      const actionsHtml = isFired
        ? `
          <div class="actions-group">
            <button type="button" class="btn-action" disabled title="Редактирование уволенного сотрудника заблокировано">Редактировать</button>
            <span class="action-muted">—</span>
          </div>
        `
        : `
          <div class="actions-group">
            <button type="button" class="btn-action" data-action="edit" data-id="${empId}">Редактировать</button>
            <button type="button" class="btn-action btn-action--fire" data-action="fire" data-id="${empId}">Уволить</button>
          </div>
        `;

      tr.innerHTML = `
        <td class="cell-name">${escapeHtml(emp.full_name)}</td>
        <td class="cell-date num-tabular">${formatDate(emp.birth_date)}</td>
        <td class="cell-passport num-tabular">${escapeHtml(emp.passport)}</td>
        <td class="cell-phone num-tabular">${escapeHtml(emp.phone)}</td>
        <td class="cell-address">${escapeHtml(emp.address)}</td>
        <td class="cell-dept">${escapeHtml(emp.department_name)}</td>
        <td class="cell-pos">${escapeHtml(emp.position_name)}</td>
        <td class="cell-salary num-tabular">${formatSalary(emp.salary)}</td>
        <td class="cell-hire num-tabular">${formatDate(emp.hire_date)}</td>
        <td class="cell-status">
          <span class="badge ${isFired ? 'badge-fired' : 'badge-active'}">
            ${isFired ? 'Уволен' : 'Работает'}
          </span>
        </td>
        <td class="cell-actions">${actionsHtml}</td>
      `;

      tbody.appendChild(tr);
    });
  }

  async function loadEmployees() {
    const filters = getActiveFilters();
    const filtered = hasActiveFilters(filters);
    resetFiltersBtn.hidden = !filtered;

    showStatus('Загрузка списка сотрудников...', 'loading');
    tableCard.style.display = 'none';

    try {
      const response = await fetch(buildEmployeesUrl(filters));
      if (!response.ok) {
        throw new Error(`Ошибка сервера: ${response.status}`);
      }

      const employees = await response.json();

      if (!filtered || !hasLoadedOverallStats) {
        updateStats(employees);
      }

      const count = Array.isArray(employees) ? employees.length : 0;
      filterCount.textContent = filtered ? `Найдено: ${count}` : `Всего записей: ${count}`;

      if (!Array.isArray(employees) || employees.length === 0) {
        const emptyText = filtered
          ? 'Сотрудники по заданным фильтрам не найдены.'
          : 'В базе данных пока нет сотрудников.';
        showStatus(emptyText, 'empty');
        tableCard.style.display = 'none';
        return;
      }

      hideStatus();
      renderTable(employees);
      tableCard.style.display = '';
    } catch (err) {
      console.error('Ошибка загрузки сотрудников:', err);
      filterCount.textContent = '';
      showStatus('Не удалось загрузить данные сотрудников. Проверьте соединение с сервером.', 'error');
      tableCard.style.display = 'none';
    }
  }

  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadEmployees, 250);
  });

  departmentFilter.addEventListener('change', loadEmployees);
  positionFilter.addEventListener('change', loadEmployees);
  statusFilter.addEventListener('change', loadEmployees);

  resetFiltersBtn.addEventListener('click', () => {
    clearTimeout(searchTimer);
    searchInput.value = '';
    departmentFilter.value = '';
    positionFilter.value = '';
    statusFilter.value = '';
    loadEmployees();
  });

  addEmployeeBtn.addEventListener('click', () => openEmployeeModal(null));
  closeModalBtn.addEventListener('click', closeEmployeeModal);
  cancelModalBtn.addEventListener('click', closeEmployeeModal);
  employeeModal.addEventListener('click', (event) => {
    if (event.target instanceof HTMLElement && event.target.dataset.closeModal === 'true') {
      closeEmployeeModal();
    }
  });

  closeFireModalBtn.addEventListener('click', closeFireModal);
  cancelFireBtn.addEventListener('click', closeFireModal);
  confirmFireBtn.addEventListener('click', handleFireConfirm);
  fireConfirmModal.addEventListener('click', (event) => {
    if (event.target instanceof HTMLElement && event.target.dataset.closeFireModal === 'true') {
      closeFireModal();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!fireConfirmModal.hidden) {
      closeFireModal();
    } else if (!employeeModal.hidden) {
      closeEmployeeModal();
    }
  });

  tbody.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('button[data-action]');
    if (!(button instanceof HTMLButtonElement) || button.disabled) return;

    const emp = employeesById.get(Number(button.dataset.id));
    if (!emp || Number(emp.is_fired) === 1) return;

    if (button.dataset.action === 'edit') {
      openEmployeeModal(emp);
    } else if (button.dataset.action === 'fire') {
      openFireModal(emp);
    }
  });

  fieldPassport.addEventListener('input', applyPassportInputMask);
  fieldPhone.addEventListener('input', applyPhoneInputMask);
  employeeForm.addEventListener('input', (event) => {
    if (event.target instanceof HTMLElement && event.target.getAttribute('name')) {
      clearFieldError(event.target.getAttribute('name'));
    }
  });
  employeeForm.addEventListener('change', (event) => {
    if (event.target instanceof HTMLElement && event.target.getAttribute('name')) {
      clearFieldError(event.target.getAttribute('name'));
    }
  });
  employeeForm.addEventListener('submit', handleFormSubmit);

  loadMeta();
  loadEmployees();
});
