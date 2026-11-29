const express = require('express');
const session = require('express-session');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const path = require('path');
require('dotenv').config();

const { initializeDatabase, dbPath } = require('./db/init');

const app = express();
const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || 'techstore_dev_secret_key_2026';

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 1000 * 60 * 60 * 24 // 24 години
    }
  })
);

app.use(express.static(path.join(__dirname, 'public')));
app.use('/data', express.static(path.join(__dirname, 'data')));

let db;

function dbRun(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function dbGet(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

function dbAll(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

// Middleware перевірки автентифікації на сервері
function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: 'Необхідно увійти в обліковий запис.' });
  }
  next();
}

// Валідація email та полів завдання на сервері
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

const ALLOWED_PRIORITIES = ['low', 'medium', 'high'];
const ALLOWED_STATUSES = ['active', 'completed'];

// ==================== МАРШРУТИ АВТЕНТИФІКАЦІЇ ====================

// Поточний користувач
app.get('/api/auth/me', (req, res) => {
  if (req.session && req.session.user) {
    return res.json({ user: req.session.user });
  }
  return res.json({ user: null });
});

// Реєстрація
app.post('/api/auth/register', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const confirmPassword = String(req.body.confirmPassword || '');

    if (!name || name.length < 2) {
      return res.status(400).json({ error: "Ім'я повинно містити щонайменше 2 символи." });
    }
    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ error: 'Введіть коректну електронну адресу.' });
    }
    if (!password || password.length < 6) {
      return res.status(400).json({ error: 'Пароль повинен містити щонайменше 6 символів.' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Пароль та підтвердження пароля не збігаються.' });
    }

    const existingUser = await dbGet('SELECT id FROM users WHERE email = ?', [email]);
    if (existingUser) {
      return res.status(409).json({ error: 'Користувач із такою електронною адресою вже зареєстрований.' });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const result = await dbRun(
      'INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)',
      [name, email, passwordHash]
    );

    const userObj = { id: result.id, name, email };
    req.session.user = userObj;

    return res.status(201).json({ message: 'Реєстрація успішна!', user: userObj });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Помилка сервера під час реєстрації.' });
  }
});

// Вхід
app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Заповніть електронну адресу та пароль.' });
    }

    const user = await dbGet('SELECT id, name, email, password_hash FROM users WHERE email = ?', [email]);
    if (!user) {
      return res.status(401).json({ error: 'Неправильна електронна адреса або пароль.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Неправильна електронна адреса або пароль.' });
    }

    const userObj = { id: user.id, name: user.name, email: user.email };
    req.session.user = userObj;

    return res.json({ message: 'Вхід виконано успішно!', user: userObj });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Помилка сервера під час входу.' });
  }
});

// Вихід
app.post('/api/auth/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'Не вдалося завершити сесію.' });
    }
    res.clearCookie('connect.sid');
    return res.json({ message: 'Ви вийшли з облікового запису.' });
  });
});

// ==================== КАТЕГОРІЇ ====================

app.get('/api/categories', requireAuth, async (req, res) => {
  try {
    const categories = await dbAll('SELECT id, name FROM categories ORDER BY id ASC');
    return res.json({ categories });
  } catch (err) {
    console.error('Categories error:', err);
    return res.status(500).json({ error: 'Не вдалося завантажити категорії.' });
  }
});

// ==================== ЗАВДАННЯ / ПОЗИЦІЇ (CRUD + ІЗОЛЯЦІЯ ВЛАСНИКА) ====================

// Отримання власних завдань із пошуком, фільтрацією та сортуванням
app.get('/api/tasks', requireAuth, async (req, res) => {
  try {
    const ownerId = req.session.user.id;
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || 'all');
    const categoryId = String(req.query.category || 'all');
    const priority = String(req.query.priority || 'all');
    const sortBy = String(req.query.sort || 'due_date_asc');

    let sql = `
      SELECT t.id, t.owner_id, t.category_id, c.name AS category_name,
             t.title, t.description, t.due_date, t.priority, t.status, t.created_at
      FROM tasks t
      JOIN categories c ON t.category_id = c.id
      WHERE t.owner_id = ?
    `;
    const params = [ownerId];

    if (search) {
      sql += ' AND LOWER(t.title) LIKE LOWER(?)';
      params.push(`%${search}%`);
    }
    if (status !== 'all' && ALLOWED_STATUSES.includes(status)) {
      sql += ' AND t.status = ?';
      params.push(status);
    }
    if (categoryId !== 'all' && !Number.isNaN(Number(categoryId))) {
      sql += ' AND t.category_id = ?';
      params.push(Number(categoryId));
    }
    if (priority !== 'all' && ALLOWED_PRIORITIES.includes(priority)) {
      sql += ' AND t.priority = ?';
      params.push(priority);
    }

    // Сортування
    switch (sortBy) {
      case 'due_date_desc':
        sql += ' ORDER BY t.due_date DESC, t.id DESC';
        break;
      case 'priority_desc':
        sql += ` ORDER BY CASE t.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 END ASC, t.due_date ASC`;
        break;
      case 'priority_asc':
        sql += ` ORDER BY CASE t.priority WHEN 'low' THEN 1 WHEN 'medium' THEN 2 WHEN 'high' THEN 3 END ASC, t.due_date ASC`;
        break;
      case 'due_date_asc':
      default:
        sql += ' ORDER BY t.due_date ASC, t.id DESC';
        break;
    }

    const tasks = await dbAll(sql, params);
    return res.json({ tasks });
  } catch (err) {
    console.error('Get tasks error:', err);
    return res.status(500).json({ error: 'Помилка завантаження завдань із бази даних.' });
  }
});

// Створення нового завдання
app.post('/api/tasks', requireAuth, async (req, res) => {
  try {
    const ownerId = req.session.user.id;
    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();
    const dueDate = String(req.body.due_date || '').trim();
    const priority = String(req.body.priority || 'medium');
    const categoryId = Number(req.body.category_id);

    if (!title) {
      return res.status(400).json({ error: 'Назва завдання не може бути порожньою або складатися лише з пробілів.' });
    }
    if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      return res.status(400).json({ error: 'Вкажіть коректний термін виконання (дата).' });
    }
    if (!ALLOWED_PRIORITIES.includes(priority)) {
      return res.status(400).json({ error: 'Некоректний пріоритет завдання.' });
    }
    if (!categoryId || Number.isNaN(categoryId)) {
      return res.status(400).json({ error: 'Оберіть категорію завдання.' });
    }

    const categoryExists = await dbGet('SELECT id FROM categories WHERE id = ?', [categoryId]);
    if (!categoryExists) {
      return res.status(400).json({ error: 'Вибрана категорія не існує.' });
    }

    const result = await dbRun(
      `INSERT INTO tasks (owner_id, category_id, title, description, due_date, priority, status)
       VALUES (?, ?, ?, ?, ?, ?, 'active')`,
      [ownerId, categoryId, title, description, dueDate, priority]
    );

    const created = await dbGet(
      `SELECT t.id, t.owner_id, t.category_id, c.name AS category_name,
              t.title, t.description, t.due_date, t.priority, t.status, t.created_at
       FROM tasks t
       JOIN categories c ON t.category_id = c.id
       WHERE t.id = ? AND t.owner_id = ?`,
      [result.id, ownerId]
    );

    return res.status(201).json({ message: 'Завдання успішно створено.', task: created });
  } catch (err) {
    console.error('Create task error:', err);
    return res.status(500).json({ error: 'Помилка збереження завдання у базі даних.' });
  }
});

// Редагування завдання (перевірка owner_id на сервері)
app.put('/api/tasks/:id', requireAuth, async (req, res) => {
  try {
    const ownerId = req.session.user.id;
    const taskId = Number(req.params.id);

    const existing = await dbGet('SELECT * FROM tasks WHERE id = ? AND owner_id = ?', [taskId, ownerId]);
    if (!existing) {
      return res.status(404).json({ error: 'Завдання не знайдено або у вас немає прав доступу до нього.' });
    }

    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();
    const dueDate = String(req.body.due_date || '').trim();
    const priority = String(req.body.priority || existing.priority);
    const categoryId = Number(req.body.category_id || existing.category_id);
    const status = req.body.status && ALLOWED_STATUSES.includes(req.body.status) ? req.body.status : existing.status;

    if (!title) {
      return res.status(400).json({ error: 'Назва завдання не може бути порожньою або складатися лише з пробілів.' });
    }
    if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
      return res.status(400).json({ error: 'Вкажіть коректний термін виконання.' });
    }
    if (!ALLOWED_PRIORITIES.includes(priority)) {
      return res.status(400).json({ error: 'Некоректний пріоритет.' });
    }

    const categoryExists = await dbGet('SELECT id FROM categories WHERE id = ?', [categoryId]);
    if (!categoryExists) {
      return res.status(400).json({ error: 'Вибрана категорія не існує.' });
    }

    await dbRun(
      `UPDATE tasks
       SET title = ?, description = ?, due_date = ?, priority = ?, category_id = ?, status = ?
       WHERE id = ? AND owner_id = ?`,
      [title, description, dueDate, priority, categoryId, status, taskId, ownerId]
    );

    const updated = await dbGet(
      `SELECT t.id, t.owner_id, t.category_id, c.name AS category_name,
              t.title, t.description, t.due_date, t.priority, t.status, t.created_at
       FROM tasks t
       JOIN categories c ON t.category_id = c.id
       WHERE t.id = ? AND t.owner_id = ?`,
      [taskId, ownerId]
    );

    return res.json({ message: 'Зміни збережено.', task: updated });
  } catch (err) {
    console.error('Update task error:', err);
    return res.status(500).json({ error: 'Помилка оновлення завдання.' });
  }
});

// Перемикання стану (active <-> completed)
app.patch('/api/tasks/:id/status', requireAuth, async (req, res) => {
  try {
    const ownerId = req.session.user.id;
    const taskId = Number(req.params.id);

    const existing = await dbGet('SELECT id, status FROM tasks WHERE id = ? AND owner_id = ?', [taskId, ownerId]);
    if (!existing) {
      return res.status(404).json({ error: 'Завдання не знайдено або доступ заборонено.' });
    }

    const newStatus = existing.status === 'active' ? 'completed' : 'active';
    await dbRun('UPDATE tasks SET status = ? WHERE id = ? AND owner_id = ?', [newStatus, taskId, ownerId]);

    return res.json({ message: 'Стан завдання оновлено.', status: newStatus });
  } catch (err) {
    console.error('Patch status error:', err);
    return res.status(500).json({ error: 'Помилка зміни стану завдання.' });
  }
});

// Видалення завдання (перевірка owner_id на сервері)
app.delete('/api/tasks/:id', requireAuth, async (req, res) => {
  try {
    const ownerId = req.session.user.id;
    const taskId = Number(req.params.id);

    const result = await dbRun('DELETE FROM tasks WHERE id = ? AND owner_id = ?', [taskId, ownerId]);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Завдання не знайдено або у вас немає прав на його видалення.' });
    }

    return res.json({ message: 'Завдання видалено.' });
  } catch (err) {
    console.error('Delete task error:', err);
    return res.status(500).json({ error: 'Помилка видалення завдання.' });
  }
});

// Запуск сервера після ініціалізації БД
initializeDatabase()
  .then((resolvedPath) => {
    db = new sqlite3.Database(resolvedPath, (err) => {
      if (err) {
        console.error('Не вдалося підключитися до SQLite:', err);
        process.exit(1);
      }
      db.run('PRAGMA foreign_keys = ON');
      app.listen(PORT, () => {
        console.log(`TechStore Server запущено: http://localhost:${PORT}`);
      });
    });
  })
  .catch((err) => {
    console.error('Помилка підготовки бази даних:', err);
    process.exit(1);
  });
