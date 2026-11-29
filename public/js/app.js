// Стан клієнтського застосунку
let currentUser = null;
let categories = [];
let editingTaskId = null;
let allTasksCount = 0;

// DOM-елементи
const loadingBanner = document.getElementById('loading-banner');
const globalAlert = document.getElementById('global-alert');
const authSection = document.getElementById('auth-section');
const appSection = document.getElementById('app-section');
const userPanel = document.getElementById('user-panel');
const userGreeting = document.getElementById('user-greeting');
const logoutBtn = document.getElementById('logout-btn');

// Вкладки та форми автентифікації
const authTabs = document.querySelectorAll('.auth-tab');
const loginForm = document.getElementById('login-form');
const registerForm = document.getElementById('register-form');
const loginError = document.getElementById('login-error');
const registerError = document.getElementById('register-error');

// Форма завдання
const taskForm = document.getElementById('task-form');
const taskFormHeading = document.getElementById('task-form-heading');
const taskTitleInput = document.getElementById('task-title');
const taskDescInput = document.getElementById('task-desc');
const taskDueInput = document.getElementById('task-due');
const taskPrioritySelect = document.getElementById('task-priority');
const taskCategorySelect = document.getElementById('task-category');
const taskFormError = document.getElementById('task-form-error');
const saveTaskBtn = document.getElementById('save-task-btn');
const cancelEditBtn = document.getElementById('cancel-edit-btn');

// Фільтри та список
const filterSearch = document.getElementById('filter-search');
const filterStatus = document.getElementById('filter-status');
const filterCategory = document.getElementById('filter-category');
const filterPriority = document.getElementById('filter-priority');
const sortSelect = document.getElementById('sort-select');
const resetFiltersBtn = document.getElementById('reset-filters-btn');
const tasksList = document.getElementById('tasks-list');
const tasksEmpty = document.getElementById('tasks-empty');
const tasksLoading = document.getElementById('tasks-loading');
const tasksStats = document.getElementById('tasks-stats');

// Відображення повідомлень
function showGlobalAlert(message, type = 'success') {
  globalAlert.textContent = message;
  globalAlert.className = 'banner ' + (type === 'error' ? 'banner-error' : 'banner-success');
  globalAlert.classList.remove('hidden');
  setTimeout(() => {
    globalAlert.classList.add('hidden');
  }, 4500);
}

function getTodayISO() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now - offset).toISOString().split('T')[0];
}

// Універсальний запит до API
async function apiRequest(url, options = {}) {
  try {
    const response = await fetch(url, {
      headers: { 'Content-Type': 'application/json' },
      ...options
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && currentUser) {
        handleUnauthorized();
      }
      throw new Error(data.error || `Помилка сервера (${response.status})`);
    }
    return data;
  } catch (err) {
    if (err.name === 'TypeError') {
      throw new Error('Сервер або база даних недоступні. Перевірте запуск сервера.');
    }
    throw err;
  }
}

function handleUnauthorized() {
  currentUser = null;
  userPanel.classList.add('hidden');
  appSection.classList.add('hidden');
  authSection.classList.remove('hidden');
}

// Перемикання вкладок Вхід / Реєстрація
authTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    authTabs.forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    loginError.textContent = '';
    registerError.textContent = '';
    if (tab.dataset.tab === 'login') {
      loginForm.classList.remove('hidden');
      registerForm.classList.add('hidden');
    } else {
      registerForm.classList.remove('hidden');
      loginForm.classList.add('hidden');
    }
  });
});

// Обробка входу
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.textContent = '';
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;

  if (!email || !password) {
    loginError.textContent = 'Введіть електронну адресу та пароль.';
    return;
  }

  try {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    loginForm.reset();
    await enterApp(res.user);
    showGlobalAlert(`Вітаємо, ${res.user.name}! Вхід виконано.`);
  } catch (err) {
    loginError.textContent = err.message;
  }
});

// Обробка реєстрації
registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  registerError.textContent = '';
  const name = document.getElementById('reg-name').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;
  const confirmPassword = document.getElementById('reg-confirm').value;

  if (name.length < 2) {
    registerError.textContent = "Ім'я повинно містити щонайменше 2 символи.";
    return;
  }
  if (!email.includes('@')) {
    registerError.textContent = 'Введіть коректну електронну адресу.';
    return;
  }
  if (password.length < 6) {
    registerError.textContent = 'Пароль повинен містити щонайменше 6 символів.';
    return;
  }
  if (password !== confirmPassword) {
    registerError.textContent = 'Пароль та підтвердження пароля не збігаються.';
    return;
  }

  try {
    const res = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, confirmPassword })
    });
    registerForm.reset();
    await enterApp(res.user);
    showGlobalAlert(`Обліковий запис створено! Вітаємо, ${res.user.name}.`);
  } catch (err) {
    registerError.textContent = err.message;
  }
});

// Вихід
logoutBtn.addEventListener('click', async () => {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    resetTaskForm();
    handleUnauthorized();
    showGlobalAlert('Ви вийшли з облікового запису.');
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
});

// Завантаження категорій
async function loadCategories() {
  const data = await apiRequest('/api/categories');
  categories = data.categories || [];

  taskCategorySelect.innerHTML = '';
  filterCategory.innerHTML = '<option value="all">Усі категорії</option>';

  categories.forEach((cat) => {
    const opt1 = document.createElement('option');
    opt1.value = cat.id;
    opt1.textContent = cat.name;
    taskCategorySelect.appendChild(opt1);

    const opt2 = document.createElement('option');
    opt2.value = cat.id;
    opt2.textContent = cat.name;
    filterCategory.appendChild(opt2);
  });
}

// Завантаження каталогу товарів TechStore для швидкого додавання
async function loadMiniCatalog() {
  const container = document.getElementById('mini-products-list');
  try {
    const res = await fetch('/data/products.json');
    const products = await res.json();
    container.innerHTML = '';
    products.slice(0, 4).forEach((prod) => {
      const row = document.createElement('div');
      row.className = 'mini-prod-item';

      const info = document.createElement('span');
      info.textContent = `${prod.name} — ${prod.price.toLocaleString('uk-UA')} грн`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm';
      btn.textContent = 'В роботу';
      btn.addEventListener('click', () => {
        resetTaskForm();
        taskTitleInput.value = `Опрацювати товар: ${prod.name}`;
        taskDescInput.value = `${prod.description} Орієнтовна вартість: ${prod.price} грн.`;
        taskCategorySelect.value = '2';
        taskTitleInput.focus();
      });

      row.appendChild(info);
      row.appendChild(btn);
      container.appendChild(row);
    });
  } catch (_) {
    container.innerHTML = '<p class="form-hint">Каталог тимчасово недоступний.</p>';
  }
}

// Скидання форми завдання
function resetTaskForm() {
  editingTaskId = null;
  taskFormHeading.textContent = 'Нове завдання';
  saveTaskBtn.textContent = 'Створити завдання';
  cancelEditBtn.classList.add('hidden');
  taskForm.reset();
  taskDueInput.value = getTodayISO();
  taskPrioritySelect.value = 'medium';
  if (categories.length > 0) {
    taskCategorySelect.value = String(categories[0].id);
  }
  taskFormError.textContent = '';
}

cancelEditBtn.addEventListener('click', resetTaskForm);

// Початок редагування завдання
function startEditTask(task) {
  editingTaskId = task.id;
  taskFormHeading.textContent = 'Редагування завдання';
  saveTaskBtn.textContent = 'Зберегти зміни';
  cancelEditBtn.classList.remove('hidden');
  taskFormError.textContent = '';

  taskTitleInput.value = task.title;
  taskDescInput.value = task.description || '';
  taskDueInput.value = task.due_date;
  taskPrioritySelect.value = task.priority;
  taskCategorySelect.value = String(task.category_id);

  taskTitleInput.focus();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Збереження (створення або редагування) завдання
taskForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  taskFormError.textContent = '';

  const title = taskTitleInput.value.trim();
  const description = taskDescInput.value.trim();
  const due_date = taskDueInput.value;
  const priority = taskPrioritySelect.value;
  const category_id = Number(taskCategorySelect.value);

  if (!title) {
    taskFormError.textContent = 'Обов’язкове поле: назва не може бути порожньою або лише з пробілів.';
    return;
  }
  if (!due_date) {
    taskFormError.textContent = 'Обов’язкове поле: вкажіть термін виконання.';
    return;
  }

  try {
    if (editingTaskId !== null) {
      await apiRequest(`/api/tasks/${editingTaskId}`, {
        method: 'PUT',
        body: JSON.stringify({ title, description, due_date, priority, category_id })
      });
      showGlobalAlert('Завдання успішно оновлено.');
    } else {
      await apiRequest('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({ title, description, due_date, priority, category_id })
      });
      showGlobalAlert('Нове завдання додано до бази даних.');
    }
    resetTaskForm();
    await loadTasks();
  } catch (err) {
    taskFormError.textContent = err.message;
  }
});

// Перемикання стану завдання
async function toggleTaskStatus(taskId) {
  try {
    await apiRequest(`/api/tasks/${taskId}/status`, { method: 'PATCH' });
    await loadTasks();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

// Видалення завдання
async function deleteTask(taskId) {
  try {
    await apiRequest(`/api/tasks/${taskId}`, { method: 'DELETE' });
    if (editingTaskId === taskId) {
      resetTaskForm();
    }
    showGlobalAlert('Завдання видалено.');
    await loadTasks();
  } catch (err) {
    showGlobalAlert(err.message, 'error');
  }
}

function getPriorityLabel(priority) {
  if (priority === 'high') return 'Високий пріоритет';
  if (priority === 'low') return 'Низький пріоритет';
  return 'Середній пріоритет';
}

// Завантаження та відображення списку завдань
async function loadTasks() {
  tasksLoading.classList.remove('hidden');
  tasksEmpty.classList.add('hidden');

  const params = new URLSearchParams({
    search: filterSearch.value.trim(),
    status: filterStatus.value,
    category: filterCategory.value,
    priority: filterPriority.value,
    sort: sortSelect.value
  });

  try {
    const data = await apiRequest(`/api/tasks?${params.toString()}`);
    const tasks = data.tasks || [];

    // Загальна статистика користувача без фільтрів
    const allData = await apiRequest('/api/tasks');
    const allUserTasks = allData.tasks || [];
    allTasksCount = allUserTasks.length;
    const doneCount = allUserTasks.filter((t) => t.status === 'completed').length;
    const activeCount = allTasksCount - doneCount;
    tasksStats.textContent = `Усього: ${allTasksCount} | Активних: ${activeCount} | Виконаних: ${doneCount}`;

    tasksLoading.classList.add('hidden');
    tasksList.innerHTML = '';

    if (allTasksCount === 0) {
      tasksEmpty.textContent = 'Завдань ще немає. Створіть перше завдання за допомогою форми ліворуч.';
      tasksEmpty.classList.remove('hidden');
      return;
    }

    if (tasks.length === 0) {
      tasksEmpty.textContent = 'Пошук або вибрані фільтри не дали результатів.';
      tasksEmpty.classList.remove('hidden');
      return;
    }

    const todayStr = getTodayISO();

    tasks.forEach((task) => {
      const isCompleted = task.status === 'completed';
      const isOverdue = !isCompleted && task.due_date < todayStr;

      const li = document.createElement('li');
      li.className = `task-card priority-${task.priority}` +
        (isCompleted ? ' completed' : '') +
        (isOverdue ? ' overdue' : '');

      const leftDiv = document.createElement('div');
      leftDiv.className = 'task-left';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'task-checkbox';
      checkbox.checked = isCompleted;
      checkbox.setAttribute('aria-label', 'Позначити завдання виконаним');
      checkbox.addEventListener('change', () => toggleTaskStatus(task.id));

      const bodyDiv = document.createElement('div');
      bodyDiv.className = 'task-body';

      const titleRow = document.createElement('div');
      titleRow.className = 'task-title-row';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'task-title';
      titleSpan.textContent = task.title;
      titleRow.appendChild(titleSpan);

      if (isCompleted) {
        const doneTag = document.createElement('span');
        doneTag.className = 'tag tag-status-done';
        doneTag.textContent = 'Виконано';
        titleRow.appendChild(doneTag);
      } else if (isOverdue) {
        const overdueTag = document.createElement('span');
        overdueTag.className = 'tag tag-overdue';
        overdueTag.textContent = 'Прострочено!';
        titleRow.appendChild(overdueTag);
      }

      bodyDiv.appendChild(titleRow);

      if (task.description) {
        const descP = document.createElement('p');
        descP.className = 'task-desc';
        descP.textContent = task.description;
        bodyDiv.appendChild(descP);
      }

      const metaDiv = document.createElement('div');
      metaDiv.className = 'task-meta';

      const catTag = document.createElement('span');
      catTag.className = 'tag tag-category';
      catTag.textContent = task.category_name;

      const prioTag = document.createElement('span');
      prioTag.className = `tag tag-priority-${task.priority}`;
      prioTag.textContent = getPriorityLabel(task.priority);

      const dateTag = document.createElement('span');
      dateTag.className = 'tag tag-date';
      dateTag.textContent = `Термін: ${task.due_date}`;

      metaDiv.appendChild(catTag);
      metaDiv.appendChild(prioTag);
      metaDiv.appendChild(dateTag);
      bodyDiv.appendChild(metaDiv);

      leftDiv.appendChild(checkbox);
      leftDiv.appendChild(bodyDiv);

      const actionsDiv = document.createElement('div');
      actionsDiv.className = 'task-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-edit btn-sm';
      editBtn.textContent = 'Редагувати';
      editBtn.addEventListener('click', () => startEditTask(task));

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn btn-delete btn-sm';
      deleteBtn.textContent = 'Видалити';
      deleteBtn.addEventListener('click', () => deleteTask(task.id));

      actionsDiv.appendChild(editBtn);
      actionsDiv.appendChild(deleteBtn);

      li.appendChild(leftDiv);
      li.appendChild(actionsDiv);
      tasksList.appendChild(li);
    });
  } catch (err) {
    tasksLoading.classList.add('hidden');
    tasksEmpty.textContent = err.message;
    tasksEmpty.classList.remove('hidden');
  }
}

// Події фільтрації, пошуку та сортування
filterSearch.addEventListener('input', loadTasks);
filterStatus.addEventListener('change', loadTasks);
filterCategory.addEventListener('change', loadTasks);
filterPriority.addEventListener('change', loadTasks);
sortSelect.addEventListener('change', loadTasks);

resetFiltersBtn.addEventListener('click', () => {
  filterSearch.value = '';
  filterStatus.value = 'all';
  filterCategory.value = 'all';
  filterPriority.value = 'all';
  sortSelect.value = 'due_date_asc';
  loadTasks();
});

// Вхід в основний інтерфейс після успішної перевірки сесії
async function enterApp(user) {
  currentUser = user;
  userGreeting.textContent = `${user.name} (${user.email})`;
  userPanel.classList.remove('hidden');
  authSection.classList.add('hidden');
  appSection.classList.remove('hidden');

  await loadCategories();
  resetTaskForm();
  await loadMiniCatalog();
  await loadTasks();
}

// Ініціалізація при завантаженні сторінки
(async function init() {
  try {
    const data = await apiRequest('/api/auth/me');
    loadingBanner.classList.add('hidden');
    if (data.user) {
      await enterApp(data.user);
    } else {
      authSection.classList.remove('hidden');
    }
  } catch (err) {
    loadingBanner.className = 'banner banner-error';
    loadingBanner.textContent = err.message;
  }
})();
