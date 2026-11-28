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

  let searchTimer = null;
  let hasLoadedOverallStats = false;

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
      }
      if (Array.isArray(meta.positions)) {
        populateSelect(positionFilter, meta.positions);
      }
    } catch (err) {
      console.error('Ошибка загрузки справочников:', err);
    }
  }

  function renderTable(employees) {
    tbody.innerHTML = '';

    employees.forEach((emp) => {
      const isFired = Number(emp.is_fired) === 1;
      const tr = document.createElement('tr');
      if (isFired) {
        tr.className = 'row-fired';
      }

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

  loadMeta();
  loadEmployees();
});
