const express = require("express");
const multer = require("multer");
const cors = require("cors");
const sqlite3 = require("sqlite3").verbose();
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
app.use(express.static(path.join(__dirname, "public")));

if (!fs.existsSync("uploads")) fs.mkdirSync("uploads");

const db = new sqlite3.Database("db.sqlite");

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS accounts (
    code TEXT PRIMARY KEY,
    id INTEGER UNIQUE,
    name TEXT,
    role TEXT,
    tag TEXT,
    rights TEXT,
    ageDays INTEGER DEFAULT 0,
    avatar TEXT DEFAULT ''
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS nicks (
    account_id INTEGER PRIMARY KEY,
    nick TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER,
    author_name TEXT,
    author_role TEXT,
    text TEXT,
    attachments TEXT,
    time TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS dms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    from_id INTEGER,
    to_id INTEGER,
    text TEXT,
    attachments TEXT,
    time TEXT
  )`);

  const base = [
    ["1045", 1, "Аккаунт #1", "ordinary", "—", "Обычный пользователь", 0],
    ["3455", 2, "Аккаунт #2", "ordinary", "—", "Обычный пользователь", 0],
    ["7893", 3, "Аккаунт #3", "ordinary", "—", "Обычный пользователь", 2],
    ["6754", 4, "Аккаунт #4", "ordinary", "—", "Обычный пользователь", 2],
    ["3213", 5, "Аккаунт #5", "ordinary", "—", "Обычный пользователь", 5],
    ["7734", 6, "Аккаунт #6", "ordinary", "—", "Обычный пользователь", 5],
    ["9934", 7, "Аккаунт #7", "moderator", "—", "Модератор", 10],
    ["12)1", 8, "Аккаунт #8", "creator", "—", "Создатель (все права)", 120],
    ["11!2", 9, "Аккаунт #9", "ordinary", "—", "Обычный пользователь", 3],
    ["herov", 10, "Аккаунт #10", "hero", "cfg creator", "Привилегия HEROV", 45]
  ];
  const stmt = db.prepare(`INSERT OR IGNORE INTO accounts
    (code,id,name,role,tag,rights,ageDays) VALUES (?,?,?,?,?,?,?)`);
  base.forEach(b => stmt.run(b));
  stmt.finalize();
});

const upload = multer({
  storage: multer.diskStorage({
    destination: "uploads/",
    filename: (req, file, cb) => {
      const safe = Date.now() + "_" + file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_");
      cb(null, safe);
    }
  }),
  limits: { fileSize: 5 * 1024 * 1024 }
});

const ROLE_LABELS = {
  ordinary: "Обычный",
  moderator: "МОДЕРАТОР",
  creator: "СОЗДАТЕЛЬ",
  hero: "HEROV ⭐"
};

const PERMISSIONS = {
  ordinary:  { invite: false, assign: false, delete: false, privilege: false, tag: false },
  moderator: { invite: true,  assign: true,  delete: false, privilege: false, tag: false },
  hero:      { invite: false, assign: false, delete: true,  privilege: true,  tag: false },
  creator:   { invite: true,  assign: true,  delete: true,  privilege: true,  tag: true  }
};

function normalizeCode(s) {
  return String(s || "").replace(/\s+/g, "").toLowerCase();
}
function getAccountByCode(code, cb) {
  db.get("SELECT * FROM accounts WHERE code = ?", [normalizeCode(code)], cb);
}
function getAccountById(id, cb) {
  db.get("SELECT * FROM accounts WHERE id = ?", [id], cb);
}
function getNick(id, cb) {
  db.get("SELECT nick FROM nicks WHERE account_id = ?", [id], (e, r) => cb(r ? r.nick : null));
}
function setNick(id, nick, cb) {
  db.run("INSERT INTO nicks(account_id, nick) VALUES(?,?) ON CONFLICT(account_id) DO UPDATE SET nick=excluded.nick", [id, nick], cb);
}

// ===== ВХОД =====
app.post("/api/login", (req, res) => {
  const code = normalizeCode(req.body.code);
  if (!code) return res.status(400).json({ error: "Введите код" });
  getAccountByCode(code, (err, acc) => {
    if (!acc) return res.status(401).json({ error: "Неверный код" });
    getNick(acc.id, nick => {
      res.json({ account: { ...acc, displayName: nick || acc.name }, permissions: PERMISSIONS[acc.role] });
    });
  });
});

// ===== АККАУНТЫ =====
app.get("/api/accounts", (req, res) => {
  db.all("SELECT * FROM accounts ORDER BY id", (e, rows) => {
    if (e) return res.status(500).json({ error: e.message });
    res.json(rows);
  });
});

app.get("/api/accounts/:id", (req, res) => {
  getAccountById(Number(req.params.id), (e, acc) => {
    if (!acc) return res.status(404).json({ error: "Не найден" });
    getNick(acc.id, nick => res.json({ ...acc, displayName: nick || acc.name }));
  });
});

// ===== НИК =====
app.post("/api/nick", (req, res) => {
  const { accountId, nick } = req.body;
  const val = String(nick || "").trim();
  if (!val) return res.status(400).json({ error: "Пустой ник" });
  if (val.length > 24) return res.status(400).json({ error: "Максимум 24 символа" });
  setNick(accountId, val, () => res.json({ ok: true, nick: val }));
});

// ===== АВАТАР =====
app.post("/api/avatar", upload.single("avatar"), (req, res) => {
  const { accountId } = req.body;
  if (!req.file) return res.status(400).json({ error: "Файл не загружен" });
  const url = "/uploads/" + req.file.filename;
  db.run("UPDATE accounts SET avatar = ? WHERE id = ?", [url, accountId], err => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ ok: true, url });
  });
});

// ===== ПОСТЫ =====
app.get("/api/posts", (req, res) => {
  db.all("SELECT * FROM posts ORDER BY id DESC", (e, rows) => {
    if (e) return res.status(500).json({ error: e.message });
    rows.forEach(r => { try { r.attachments = JSON.parse(r.attachments || "[]"); } catch { r.attachments = []; } });
    res.json(rows);
  });
});

app.post("/api/posts", upload.array("attachments"), (req, res) => {
  const { authorId, text } = req.body;
  const files = (req.files || []).map(f => ({
    name: f.originalname,
    type: f.mimetype,
    isImage: f.mimetype.startsWith("image/"),
    url: "/uploads/" + f.filename
  }));
  if (!text && files.length === 0) return res.status(400).json({ error: "Пустой пост" });
  getAccountById(authorId, (e, acc) => {
    if (!acc) return res.status(404).json({ error: "Аккаунт не найден" });
    getNick(acc.id, nick => {
      const time = new Date().toLocaleString("ru-RU");
      db.run("INSERT INTO posts(author_id, author_name, author_role, text, attachments, time) VALUES(?,?,?,?,?,?)",
        [acc.id, nick || acc.name, acc.role, text || "", JSON.stringify(files), time],
        function (err) {
          if (err) return res.status(500).json({ error: err.message });
          res.json({ ok: true, id: this.lastID });
        });
    });
  });
});

app.delete("/api/posts/:id", (req, res) => {
  db.run("DELETE FROM posts WHERE id = ?", [req.params.id], () => res.json({ ok: true }));
});

// ===== ЛС =====
app.get("/api/dm/:meId/:otherId", (req, res) => {
  const { meId, otherId } = req.params;
  db.all(
    "SELECT * FROM dms WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?) ORDER BY id ASC",
    [meId, otherId, otherId, meId],
    (e, rows) => {
      if (e) return res.status(500).json({ error: e.message });
      rows.forEach(r => { try { r.attachments = JSON.parse(r.attachments || "[]"); } catch { r.attachments = []; } });
      res.json(rows);
    }
  );
});

app.post("/api/dm", upload.array("attachments"), (req, res) => {
  const { fromId, toId, text } = req.body;
  const files = (req.files || []).map(f => ({
    name: f.originalname,
    type: f.mimetype,
    isImage: f.mimetype.startsWith("image/"),
    url: "/uploads/" + f.filename
  }));
  const time = new Date().toLocaleString("ru-RU");
  db.run("INSERT INTO dms(from_id, to_id, text, attachments, time) VALUES(?,?,?,?,?)",
    [fromId, toId, text || "", JSON.stringify(files), time],
    function (err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ ok: true, id: this.lastID });
    });
});

// ===== ПАНЕЛЬ (упрощённо, проверка роли на сервере) =====
app.post("/api/admin/invite", (req, res) => {
  const { adminId, code } = req.body;
  getAccountById(adminId, (e, acc) => {
    if (!acc || !PERMISSIONS[acc.role].invite) return res.status(403).json({ error: "Нет прав" });
    const norm = normalizeCode(code);
    if (!norm) return res.status(400).json({ error: "Пустой код" });
    db.get("SELECT id FROM accounts WHERE code=?", [norm], (err, row) => {
      if (row) return res.status(400).json({ error: "Код уже существует" });
      db.get("SELECT MAX(id) as m FROM accounts", (e2, r) => {
        const newId = (r && r.m ? r.m : 10) + 1;
        db.run("INSERT INTO accounts(code,id,name,role,tag,rights,ageDays) VALUES(?,?,?,?,?,?,?)",
          [norm, newId, "Аккаунт #" + newId, "ordinary", "—", "Обычный пользователь", 0],
          err2 => err2 ? res.status(500).json({ error: err2.message }) : res.json({ ok: true, id: newId }));
      });
    });
  });
});

app.post("/api/admin/role", (req, res) => {
  const { adminId, targetId, role } = req.body;
  getAccountById(adminId, (e, acc) => {
    if (!acc || !PERMISSIONS[acc.role].assign) return res.status(403).json({ error: "Нет прав" });
    if (!ROLE_LABELS[role]) return res.status(400).json({ error: "Неверная роль" });
    db.run("UPDATE accounts SET role=?, rights=? WHERE id=?",
      [role, ROLE_LABELS[role], targetId],
      err => err ? res.status(500).json({ error: err.message }) : res.json({ ok: true }));
  });
});

app.post("/api/admin/tag", (req, res) => {
  const { adminId, targetId, tag } = req.body;
  getAccountById(adminId, (e, acc) => {
    if (!acc || !PERMISSIONS[acc.role].tag) return res.status(403).json({ error: "Нет прав" });
    db.run("UPDATE accounts SET tag=? WHERE id=?", [tag || "—", targetId],
      err => err ? res.status(500).json({ error: err.message }) : res.json({ ok: true }));
  });
});

app.listen(PORT, () => console.log("Server started on http://localhost:" + PORT));