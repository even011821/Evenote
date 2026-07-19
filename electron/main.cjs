const { app, BrowserWindow, Menu, dialog, globalShortcut, ipcMain, net, protocol, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const initSqlJs = require('sql.js');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'evennote-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

const NOTE_EXTENSIONS = new Set(['.md', '.markdown', '.txt']);
const IMAGE_EXTENSIONS = [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }];
const LEGACY_DEFAULT_TAG_IDS = ['tag-work', 'tag-product', 'tag-design', 'tag-study', 'tag-inspiration'];
const LEGACY_UNCATEGORIZED_TAG_ID = 'tag-uncategorized';
const APP_NAME = 'Evenote';
const EMPTY_NOTE_TITLE = '未命名笔记';
const TITLE_MAX_LENGTH = 36;

let mainWindow;
let store;

function nowIso() {
  return new Date().toISOString();
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function toPosixPath(filePath) {
  return filePath.split(path.sep).join('/');
}

function stripMarkdown(markdown) {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[[^\]]+\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`~|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTitle(input) {
  const title = stripMarkdown(input).replace(/^#+\s*/, '').trim();
  return title ? title.slice(0, TITLE_MAX_LENGTH) : '';
}

function extractTitle(markdown, fallbackPath) {
  const heading = markdown.match(/^#\s+(.+)$/m);
  const headingTitle = normalizeTitle(heading?.[1] || '');
  if (headingTitle) {
    return headingTitle;
  }

  const firstLineTitle = markdown
    .split(/\r?\n/)
    .map((line) => normalizeTitle(line))
    .find(Boolean);

  if (firstLineTitle) {
    return firstLineTitle;
  }

  return EMPTY_NOTE_TITLE;
}

function makeNoteId(relativePath) {
  return crypto.createHash('sha1').update(relativePath).digest('hex');
}

function makeTagId(name) {
  return crypto.createHash('sha1').update(`tag:${name}`).digest('hex');
}

function safeFileName(input) {
  return (
    input
      .normalize('NFKD')
      .replace(/[\\/:*?"<>|#]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 70) || 'untitled'
  );
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function resolveSqlWasmPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'sql-wasm.wasm');
  }

  return path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
}

function resolveAppIconPath() {
  const iconName = process.platform === 'win32' ? 'icon.ico' : 'icon.icns';
  if (app.isPackaged) {
    return path.join(process.resourcesPath, iconName);
  }

  return path.join(__dirname, '..', 'build', iconName);
}

function makeAssetUrl(relativePath) {
  return `evennote-asset:///${encodeURIComponent(toPosixPath(relativePath))}`;
}

function isInside(parentPath, childPath) {
  const relative = path.relative(parentPath, childPath);
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

class NoteStore {
  constructor() {
    this.userDataPath = app.getPath('userData');
    this.configPath = path.join(this.userDataPath, 'evennote-config.json');
    this.dbPath = path.join(this.userDataPath, 'evennote-index.sqlite');
    this.SQL = null;
    this.db = null;
    this.vaultPath = null;
  }

  get notesDir() {
    return path.join(this.vaultPath, 'notes');
  }

  async init() {
    ensureDir(this.userDataPath);
    this.SQL = await initSqlJs({ locateFile: () => resolveSqlWasmPath() });

    const dbBytes = fs.existsSync(this.dbPath) ? fs.readFileSync(this.dbPath) : null;
    this.db = dbBytes ? new this.SQL.Database(dbBytes) : new this.SQL.Database();
    this.setupSchema();

    const config = readJson(this.configPath, {});
    this.vaultPath = config.vaultPath || path.join(app.getPath('documents'), 'EvenNoteData');
    ensureDir(this.notesDir);
    ensureDir(path.join(this.vaultPath, 'assets'));
    this.writeConfig();
    this.scanVault();
  }

  setupSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        file_path TEXT NOT NULL UNIQUE,
        created_time TEXT NOT NULL,
        updated_time TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        color TEXT NOT NULL DEFAULT '',
        created_time TEXT NOT NULL,
        updated_time TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS note_tags (
        note_id TEXT NOT NULL,
        tag_id TEXT NOT NULL,
        PRIMARY KEY (note_id, tag_id)
      );

      CREATE INDEX IF NOT EXISTS idx_notes_updated_time ON notes(updated_time);
      CREATE INDEX IF NOT EXISTS idx_note_tags_tag_id ON note_tags(tag_id);
    `);

    this.ensureColumn('notes', 'created_time', 'TEXT');
    this.ensureColumn('notes', 'updated_time', 'TEXT');
    this.ensureColumn('tags', 'color', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('tags', 'created_time', 'TEXT');
    this.ensureColumn('tags', 'updated_time', 'TEXT');
    this.migrateLegacyTagJson();
    this.cleanupLegacyDefaultTags();
    this.persist();
  }

  getColumns(tableName) {
    const stmt = this.db.prepare(`PRAGMA table_info(${tableName})`);
    const columns = [];

    while (stmt.step()) {
      columns.push(stmt.getAsObject().name);
    }

    stmt.free();
    return columns;
  }

  ensureColumn(tableName, columnName, definition) {
    if (!this.getColumns(tableName).includes(columnName)) {
      this.db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
    }
  }

  writeConfig() {
    fs.writeFileSync(this.configPath, JSON.stringify({ vaultPath: this.vaultPath }, null, 2));
  }

  persist() {
    fs.writeFileSync(this.dbPath, Buffer.from(this.db.export()));
  }

  run(sql, params = []) {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    stmt.step();
    stmt.free();
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows = [];

    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }

    stmt.free();
    return rows;
  }

  one(sql, params = []) {
    return this.all(sql, params)[0] || null;
  }

  migrateLegacyTagJson() {
    const columns = this.getColumns('notes');
    const timestamp = nowIso();

    if (columns.includes('created_at')) {
      this.run('UPDATE notes SET created_time = COALESCE(created_time, created_at, ?) WHERE created_time IS NULL', [
        timestamp
      ]);
    } else {
      this.run('UPDATE notes SET created_time = COALESCE(created_time, ?) WHERE created_time IS NULL', [timestamp]);
    }

    if (columns.includes('updated_at')) {
      this.run('UPDATE notes SET updated_time = COALESCE(updated_time, updated_at, ?) WHERE updated_time IS NULL', [
        timestamp
      ]);
    } else {
      this.run('UPDATE notes SET updated_time = COALESCE(updated_time, ?) WHERE updated_time IS NULL', [timestamp]);
    }

    if (!columns.includes('tags')) {
      return;
    }

    for (const row of this.all('SELECT id, tags FROM notes')) {
      if (this.all('SELECT tag_id FROM note_tags WHERE note_id = ?', [row.id]).length > 0) {
        continue;
      }

      let legacyTags = [];
      try {
        legacyTags = JSON.parse(row.tags || '[]');
      } catch {
        legacyTags = [];
      }

      const tagIds = legacyTags.map((name) => this.ensureTagByName(String(name))).filter(Boolean);
      this.setNoteTags(row.id, tagIds);
    }
  }

  cleanupLegacyDefaultTags() {
    this.run('DELETE FROM note_tags WHERE tag_id = ?', [LEGACY_UNCATEGORIZED_TAG_ID]);
    this.run('DELETE FROM tags WHERE id = ?', [LEGACY_UNCATEGORIZED_TAG_ID]);

    for (const id of LEGACY_DEFAULT_TAG_IDS) {
      const count = this.one('SELECT COUNT(*) AS count FROM note_tags WHERE tag_id = ?', [id]);
      if (Number(count?.count || 0) === 0) {
        this.run('DELETE FROM tags WHERE id = ?', [id]);
      }
    }
  }

  ensureTagByName(name) {
    const cleanName = name.trim();
    if (!cleanName) {
      return null;
    }

    const existing = this.one('SELECT id FROM tags WHERE name = ?', [cleanName]);
    if (existing?.id) {
      return existing.id;
    }

    const timestamp = nowIso();
    const id = makeTagId(cleanName);
    this.run('INSERT INTO tags (id, name, color, created_time, updated_time) VALUES (?, ?, ?, ?, ?)', [
      id,
      cleanName,
      '',
      timestamp,
      timestamp
    ]);
    return id;
  }

  getState() {
    return {
      vaultPath: this.vaultPath,
      notes: this.listNotes(),
      tags: this.listTags()
    };
  }

  setVault(vaultPath) {
    this.vaultPath = vaultPath;
    ensureDir(this.notesDir);
    ensureDir(path.join(this.vaultPath, 'assets'));
    this.writeConfig();
    this.scanVault();
    return this.getState();
  }

  listNotes() {
    return this.all(
      `SELECT id, title, file_path, created_time, updated_time
       FROM notes
       ORDER BY datetime(updated_time) DESC`
    ).map((note) => this.hydrateNote(note));
  }

  hydrateNote(row) {
    return {
      id: row.id,
      title: row.title,
      file_path: row.file_path,
      created_time: row.created_time,
      updated_time: row.updated_time,
      tags: this.getTagsForNote(row.id)
    };
  }

  listTags() {
    return this.all(
      `SELECT tags.id, tags.name, COUNT(note_tags.note_id) AS count
       FROM tags
       LEFT JOIN note_tags ON tags.id = note_tags.tag_id
       GROUP BY tags.id
       ORDER BY lower(tags.name), tags.name`
    ).map((tag) => ({
      id: tag.id,
      name: tag.name,
      count: Number(tag.count || 0)
    }));
  }

  getTagsForNote(noteId) {
    return this.all(
      `SELECT tags.id, tags.name
       FROM tags
       INNER JOIN note_tags ON tags.id = note_tags.tag_id
       WHERE note_tags.note_id = ?
       ORDER BY tags.name`,
      [noteId]
    );
  }

  getById(id) {
    const note = this.one('SELECT id, title, file_path, created_time, updated_time FROM notes WHERE id = ?', [id]);
    return note ? this.hydrateNote(note) : null;
  }

  readNote(id) {
    const note = this.getById(id);
    if (!note) {
      throw new Error('Note not found.');
    }

    const markdown = fs.existsSync(note.file_path) ? fs.readFileSync(note.file_path, 'utf8') : '';
    return { note, markdown };
  }

  createNote(payload = {}) {
    const title = (payload.title || EMPTY_NOTE_TITLE).trim() || EMPTY_NOTE_TITLE;
    const createdTime = nowIso();
    const fileStem = safeFileName(`${new Date().toISOString().replace(/[:.]/g, '-')}-${title}`);
    const filePath = this.uniqueNotePath(fileStem);
    const markdown = typeof payload.markdown === 'string' ? payload.markdown : '';

    fs.writeFileSync(filePath, markdown, 'utf8');
    const note = this.upsertNoteFromFile(filePath, createdTime);
    this.setNoteTags(note.id, payload.tagIds || []);
    this.persist();

    return {
      note: this.getById(note.id),
      markdown
    };
  }

  uniqueNotePath(fileStem) {
    let suffix = 0;

    while (true) {
      const fileName = suffix === 0 ? `${fileStem}.md` : `${fileStem}-${suffix}.md`;
      const filePath = path.join(this.notesDir, fileName);

      if (!fs.existsSync(filePath)) {
        return filePath;
      }

      suffix += 1;
    }
  }

  saveNote(id, markdown) {
    const note = this.getById(id);
    if (!note) {
      throw new Error('Note not found.');
    }

    fs.writeFileSync(note.file_path, markdown, 'utf8');
    const updated = this.upsertNoteFromFile(note.file_path, note.created_time);
    this.persist();
    return updated;
  }

  deleteNote(id) {
    const note = this.getById(id);
    if (!note) {
      throw new Error('Note not found.');
    }

    const vaultRoot = path.resolve(this.vaultPath);
    const notePath = path.resolve(note.file_path);
    if (isInside(vaultRoot, notePath) && fs.existsSync(notePath)) {
      fs.unlinkSync(notePath);
    }

    this.run('DELETE FROM note_tags WHERE note_id = ?', [id]);
    this.run('DELETE FROM notes WHERE id = ?', [id]);
    this.persist();
    return this.getState();
  }

  setNoteTags(noteId, tagIds = []) {
    const cleanIds = [...new Set(tagIds)].filter((tagId) => this.one('SELECT id FROM tags WHERE id = ?', [tagId]));

    this.run('DELETE FROM note_tags WHERE note_id = ?', [noteId]);
    for (const tagId of cleanIds) {
      this.run('INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?, ?)', [noteId, tagId]);
    }

    this.persist();
    return this.getById(noteId);
  }

  createTag(payload) {
    const name = (payload.name || '').trim();
    if (!name) {
      throw new Error('Tag name is required.');
    }

    const timestamp = nowIso();
    const id = makeTagId(name);
    this.run('INSERT INTO tags (id, name, color, created_time, updated_time) VALUES (?, ?, ?, ?, ?)', [
      id,
      name,
      '',
      timestamp,
      timestamp
    ]);
    this.persist();
    return this.listTags();
  }

  updateTag(payload) {
    const tag = this.one('SELECT id FROM tags WHERE id = ?', [payload.id]);
    if (!tag) {
      throw new Error('Tag not found.');
    }

    const name = (payload.name || '').trim();
    if (!name) {
      throw new Error('Tag name is required.');
    }

    this.run('UPDATE tags SET name = ?, updated_time = ? WHERE id = ?', [
      name,
      nowIso(),
      payload.id
    ]);
    this.persist();
    return this.listTags();
  }

  deleteTag(id) {
    this.run('DELETE FROM note_tags WHERE tag_id = ?', [id]);
    this.run('DELETE FROM tags WHERE id = ?', [id]);
    this.persist();
    return this.listTags();
  }

  search(query) {
    const keyword = (query || '').trim().toLowerCase();
    if (!keyword) {
      return this.listNotes();
    }

    return this.listNotes().filter((note) => {
      const markdown = fs.existsSync(note.file_path) ? fs.readFileSync(note.file_path, 'utf8') : '';
      const tagText = note.tags.map((tag) => tag.name).join(' ');
      return `${note.title} ${tagText} ${markdown}`.toLowerCase().includes(keyword);
    });
  }

  scanVault() {
    ensureDir(this.notesDir);
    const noteFiles = this.collectNoteFiles(this.vaultPath);
    const seen = new Set();

    for (const filePath of noteFiles) {
      const note = this.upsertNoteFromFile(filePath);
      seen.add(note.id);
    }

    for (const note of this.all('SELECT id, file_path FROM notes')) {
      if (!seen.has(note.id) || !fs.existsSync(note.file_path)) {
        this.run('DELETE FROM note_tags WHERE note_id = ?', [note.id]);
        this.run('DELETE FROM notes WHERE id = ?', [note.id]);
      }
    }

    this.cleanupLegacyDefaultTags();
    this.persist();
    return this.getState();
  }

  collectNoteFiles(dirPath) {
    const files = [];
    const entries = fs.existsSync(dirPath) ? fs.readdirSync(dirPath, { withFileTypes: true }) : [];

    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'assets') {
        continue;
      }

      const childPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        files.push(...this.collectNoteFiles(childPath));
      } else if (NOTE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        files.push(childPath);
      }
    }

    return files;
  }

  upsertNoteFromFile(filePath, createdTimeOverride) {
    const relativePath = toPosixPath(path.relative(this.vaultPath, filePath));
    const id = makeNoteId(relativePath);
    const markdown = fs.readFileSync(filePath, 'utf8');
    const stat = fs.statSync(filePath);
    const existing = this.getById(id);
    const createdTime = createdTimeOverride || existing?.created_time || stat.birthtime.toISOString() || nowIso();
    const updatedTime = stat.mtime.toISOString();
    const title = extractTitle(markdown, filePath);

    this.run(
      `INSERT INTO notes (id, title, file_path, created_time, updated_time)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        file_path = excluded.file_path,
        updated_time = excluded.updated_time`,
      [id, title, filePath, createdTime, updatedTime]
    );

    return this.getById(id);
  }

  importImage(noteId, sourcePath) {
    const note = this.getById(noteId);
    if (!note) {
      throw new Error('Note not found.');
    }

    let chosenPath = sourcePath;
    if (!chosenPath) {
      const selection = dialog.showOpenDialogSync(mainWindow, {
        title: '选择图片',
        properties: ['openFile'],
        filters: IMAGE_EXTENSIONS
      });
      chosenPath = selection?.[0];
    }

    if (!chosenPath) {
      return null;
    }

    const ext = path.extname(chosenPath).toLowerCase() || '.png';
    const imageDir = path.join(this.vaultPath, 'assets', new Date().toISOString().slice(0, 7));
    ensureDir(imageDir);

    const targetPath = path.join(imageDir, `${crypto.randomUUID()}${ext}`);
    fs.copyFileSync(chosenPath, targetPath);

    const relativePath = toPosixPath(path.relative(this.vaultPath, targetPath));
    return {
      markdownPath: relativePath,
      src: makeAssetUrl(relativePath)
    };
  }

  exportNote(id, type) {
    const { note, markdown } = this.readNote(id);
    const ext = type === 'txt' ? 'txt' : 'md';
    const defaultPath = path.join(app.getPath('documents'), `${safeFileName(note.title)}.${ext}`);
    const selection = dialog.showSaveDialogSync(mainWindow, {
      title: type === 'txt' ? '导出为 TXT' : '导出为 Markdown',
      defaultPath,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
    });

    if (!selection) {
      return null;
    }

    fs.writeFileSync(selection, type === 'txt' ? stripMarkdown(markdown) : markdown, 'utf8');
    return selection;
  }
}

function loadRenderer(window, query = {}) {
  if (app.isPackaged) {
    window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { query });
    return;
  }

  const url = new URL(process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5175');
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value);
  }
  window.loadURL(url.toString());
}

function createWindow(options = {}) {
  const noteWindow = Boolean(options.noteId);
  const window = new BrowserWindow({
    width: noteWindow ? 920 : 1280,
    height: noteWindow ? 760 : 820,
    minWidth: noteWindow ? 720 : 940,
    minHeight: 560,
    backgroundColor: '#ffffff',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 18 },
    title: APP_NAME,
    icon: resolveAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  window.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error('Failed to load renderer:', errorCode, errorDescription, validatedURL);
  });

  window.webContents.on('render-process-gone', (_event, details) => {
    console.error('Renderer process gone:', details);
  });

  loadRenderer(window, options.noteId ? { noteId: options.noteId, mode: 'single' } : {});
  return window;
}

function openNoteWindow(noteId) {
  const note = store.getById(noteId);
  if (!note) {
    throw new Error('Note not found.');
  }

  const window = createWindow({ noteId });
  window.setTitle(`${note.title} - ${APP_NAME}`);
}

async function chooseVaultFolder() {
  const parentWindow = BrowserWindow.getFocusedWindow() || mainWindow;
  const dialogOptions = {
    title: '选择自动保存文件夹',
    properties: ['openDirectory', 'createDirectory']
  };
  const selection = parentWindow
    ? await dialog.showOpenDialog(parentWindow, dialogOptions)
    : await dialog.showOpenDialog(dialogOptions);

  if (selection.canceled || !selection.filePaths[0]) {
    return store.getState();
  }

  const state = store.setVault(selection.filePaths[0]);
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send('vault:changed', state);
  }

  return state;
}

function registerAppMenu() {
  const template = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          }
        ]
      : []),
    {
      label: '文件',
      submenu: [
        {
          label: '新建笔记',
          accelerator: 'CmdOrCtrl+N',
          click: () => mainWindow?.webContents.send('app:new-note')
        },
        {
          label: '保存',
          accelerator: 'CmdOrCtrl+S',
          click: () => mainWindow?.webContents.send('app:save-note')
        },
        {
          label: '选择自动保存文件夹...',
          accelerator: 'CmdOrCtrl+O',
          click: () => {
            const targetWindow = BrowserWindow.getFocusedWindow() || mainWindow;
            targetWindow?.webContents.send('app:choose-vault');
          }
        },
        { type: 'separator' },
        { role: process.platform === 'darwin' ? 'close' : 'quit' }
      ]
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        {
          label: '全选',
          accelerator: 'CmdOrCtrl+A',
          click: () => {
            const targetWindow = BrowserWindow.getFocusedWindow() || mainWindow;
            targetWindow?.webContents.send('app:select-all');
          }
        }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerGlobalShortcuts() {
  globalShortcut.register('CommandOrControl+Shift+N', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
      mainWindow.webContents.send('app:new-note');
    }
  });
}

function registerProtocolHandler() {
  protocol.handle('evennote-asset', async (request) => {
    if (!store?.vaultPath) {
      return new Response('Vault unavailable', { status: 404 });
    }

    const url = new URL(request.url);
    const relative = decodeURIComponent(url.pathname.replace(/^\//, ''));
    const fullPath = path.resolve(store.vaultPath, relative);
    const vaultRoot = path.resolve(store.vaultPath);

    if (!isInside(vaultRoot, fullPath) || !fs.existsSync(fullPath)) {
      return new Response('Not found', { status: 404 });
    }

    return net.fetch(pathToFileURL(fullPath).toString());
  });
}

function registerIpc() {
  ipcMain.handle('notes:get-state', () => store.getState());
  ipcMain.handle('vault:rescan', () => store.scanVault());
  ipcMain.handle('vault:choose', () => chooseVaultFolder());
  ipcMain.handle('notes:create', (_event, payload) => store.createNote(payload));
  ipcMain.handle('notes:read', (_event, payload) => store.readNote(payload.id));
  ipcMain.handle('notes:save', (_event, payload) => store.saveNote(payload.id, payload.markdown));
  ipcMain.handle('notes:delete', (_event, payload) => store.deleteNote(payload.id));
  ipcMain.handle('notes:set-tags', (_event, payload) => store.setNoteTags(payload.id, payload.tagIds));
  ipcMain.handle('notes:search', (_event, payload) => store.search(payload.query));
  ipcMain.handle('notes:export', (_event, payload) => store.exportNote(payload.id, payload.type));
  ipcMain.handle('notes:open-window', (_event, payload) => openNoteWindow(payload.id));
  ipcMain.handle('tags:create', (_event, payload) => store.createTag(payload));
  ipcMain.handle('tags:update', (_event, payload) => store.updateTag(payload));
  ipcMain.handle('tags:delete', (_event, payload) => store.deleteTag(payload.id));
  ipcMain.handle('assets:import-image', (_event, payload) => store.importImage(payload.noteId));
  ipcMain.handle('assets:import-image-path', (_event, payload) => store.importImage(payload.noteId, payload.path));
  ipcMain.handle('notes:reveal', (_event, payload) => {
    const note = store.getById(payload.id);
    if (note?.file_path) {
      shell.showItemInFolder(note.file_path);
    }
  });
}

app.whenReady().then(async () => {
  app.setName(APP_NAME);
  store = new NoteStore();
  await store.init();
  registerProtocolHandler();
  registerIpc();
  registerAppMenu();
  registerGlobalShortcuts();
  mainWindow = createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
