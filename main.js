const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, screen } = require('electron');
const path = require('path');
const fs = require('fs');

// 数据存储目录（便携式设计：数据跟随 exe，便于项目整体迁移）
// 开发环境：源码目录/data
// 打包环境：exe 所在目录/data（app.asar 只读，不能存里面）
const isPackaged = app.isPackaged;
const dataDir = isPackaged
  ? path.join(path.dirname(process.execPath), 'data')
  : path.join(__dirname, 'data');
const notesFile = path.join(dataDir, 'notes.json');

let tray = null;
let notes = [];

// ---------- 数据读写 ----------
function loadNotes() {
  try {
    if (fs.existsSync(notesFile)) {
      notes = JSON.parse(fs.readFileSync(notesFile, 'utf-8'));
    }
  } catch (err) {
    console.error('加载便签失败:', err);
    notes = [];
  }
  return notes;
}

function saveNotes() {
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    // 写前备份上一版，损坏可回滚
    if (fs.existsSync(notesFile)) {
      fs.copyFileSync(notesFile, path.join(dataDir, 'notes.json.bak'));
    }
    fs.writeFileSync(notesFile, JSON.stringify(notes, null, 2));
  } catch (err) {
    console.error('保存便签失败:', err);
  }
}

function getRandomColor() {
  const colors = ['#ffd44d', '#85e3ff', '#a8ffa8', '#ff9ecb', '#d8b4fe', '#ffb3b3'];
  return colors[Math.floor(Math.random() * colors.length)];
}

// ---------- 主窗口 ----------
let mainWindow = null;

function createMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    return mainWindow;
  }

  const win = new BrowserWindow({
    width: 820,
    height: 560,
    transparent: true,
    frame: false,
    resizable: true,
    minWidth: 560,
    minHeight: 380,
    hasShadow: true,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile('renderer/index.html');
  win.setVisibleOnAllWorkspaces(true);

  // 捕获渲染进程错误和 console 消息（保留，便于排查）
  win.webContents.on('console-message', (e, level, message, line, sourceId) => {
    console.log('[renderer]', message);
  });
  win.webContents.on('render-process-gone', (e, details) => {
    console.log('[renderer-gone]', JSON.stringify(details));
  });
  win.webContents.on('did-fail-load', (e, code, desc) => {
    console.log('[did-fail-load]', code, desc);
  });

  let pos = notes.find(n => n.id === '__main__')?.position;
  if (pos && pos.x !== null) {
    win.setPosition(pos.x, pos.y);
  } else {
    const { workArea } = screen.getPrimaryDisplay();
    win.setPosition(
      workArea.x + workArea.width - 860,
      workArea.y + 40
    );
  }

  // 记忆窗口位置
  win.on('moved', () => {
    if (win.isDestroyed()) return;
    const [x, y] = win.getPosition();
    let mp = notes.find(n => n.id === '__main__');
    if (!mp) {
      mp = { id: '__main__', position: {} };
      notes.push(mp);
    }
    mp.position = { x, y };
    saveNotes();
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  mainWindow = win;
  return win;
}

function createNewNote() {
  const now = new Date();
  const note = {
    id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
    title: '新建便签',
    content: '',
    color: getRandomColor(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    position: { x: null, y: null }
  };
  notes.push(note);
  saveNotes();
  createMainWindow();
  // 通知界面刷新，并携带新便签 id 以便自动选中
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('notes-updated', note.id);
  }
  return note;
}

// 创建任务便签
function createNewTask() {
  const now = new Date();
  const defaultTitle = now.getFullYear() + '-' +
    String(now.getMonth() + 1).padStart(2, '0') + '-' +
    String(now.getDate()).padStart(2, '0');
  const note = {
    id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
    type: 'task',
    title: defaultTitle,
    tasks: [],
    color: getRandomColor(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    position: { x: null, y: null }
  };
  notes.push(note);
  saveNotes();
  createMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('notes-updated', note.id);
  }
  return note;
}

// ---------- 托盘 ----------
function createTray() {
  // 使用 assets 目录下生成的便签图标
  tray = new Tray(path.join(__dirname, 'assets', 'tray-icon.png'));

  const contextMenu = Menu.buildFromTemplate([
    { label: '📝 新建便签', click: () => createNewNote() },
    { label: '✅ 新建任务', click: () => createNewTask() },
    { label: '👀 显示所有便签', click: () => showAllNotes() },
    { type: 'separator' },
    { label: '❌ 退出', click: () => app.quit() }
  ]);

  tray.setToolTip('便签');
  tray.setContextMenu(contextMenu);

  // 左键点击托盘图标即可重新显示主窗口
  tray.on('click', () => showAllNotes());
}

function showAllNotes() {
  createMainWindow();
}

// ---------- IPC ----------
ipcMain.on('get-notes', (event) => {
  event.reply('notes-loaded', loadNotes());
});

ipcMain.on('save-note', (event, id, content) => {
  const note = notes.find(n => n.id === id);
  if (note) {
    note.content = content;
    note.updatedAt = new Date().toISOString();
    saveNotes();
  }
});

ipcMain.on('save-note-title', (event, id, title) => {
  const note = notes.find(n => n.id === id);
  if (note) {
    note.title = title;
    note.updatedAt = new Date().toISOString();
    saveNotes();
  }
});

ipcMain.on('delete-note', (event, id) => {
  notes = notes.filter(n => n.id !== id);
  saveNotes();
  // 通知界面刷新
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('notes-updated');
  }
});

// 窗口关闭前同步保存，防止最后 500ms 内的输入丢失
ipcMain.on('flush-sync', (event, id, content, title) => {
  const note = notes.find(n => n.id === id);
  if (note) {
    if (typeof content === 'string' && content) note.content = content;
    if (typeof title === 'string' && title) note.title = title;
    note.updatedAt = new Date().toISOString();
    saveNotes();
  }
  event.returnValue = true;
});

ipcMain.on('create-new-note', () => {
  createNewNote();
});

ipcMain.on('create-new-task', () => {
  createNewTask();
});

ipcMain.on('save-tasks', (event, id, tasks) => {
  const note = notes.find(n => n.id === id);
  if (note) {
    note.tasks = Array.isArray(tasks) ? tasks : [];
    note.updatedAt = new Date().toISOString();
    saveNotes();
  }
});

// 将某日任务便签中未完成的任务转入今日清单（今日清单已存在则追加，否则新建）
ipcMain.on('regenerate-today-tasks', (event, id) => {
  const src = notes.find(n => n.id === id);
  if (!src || src.type !== 'task' || !Array.isArray(src.tasks)) return;
  const unfinished = src.tasks.filter(t => !t.done);
  if (unfinished.length === 0) return;

  const now = new Date();
  const todayKey = now.getFullYear() + '-' +
    String(now.getMonth() + 1).padStart(2, '0') + '-' +
    String(now.getDate()).padStart(2, '0');

  // 查找今日已创建的任务便签（取最新一个）
  const todayNotes = notes.filter(n =>
    n.type === 'task' &&
    new Date(n.createdAt).toDateString() === now.toDateString()
  );
  let target;
  if (todayNotes.length > 0) {
    target = todayNotes.reduce((a, b) =>
      (new Date(a.createdAt) > new Date(b.createdAt) ? a : b));
  } else {
    target = {
      id: Date.now().toString() + Math.random().toString(36).slice(2, 6),
      type: 'task',
      title: todayKey,
      tasks: [],
      color: getRandomColor(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      position: { x: null, y: null }
    };
    notes.push(target);
  }

  // 拷贝未完成任务：保留文本和详细说明，重置完成状态与时间戳
  unfinished.forEach(t => {
    target.tasks.push({
      text: t.text,
      detail: t.detail || '',
      done: false,
      createdAt: now.toISOString(),
      completedAt: null
    });
  });
  target.updatedAt = now.toISOString();
  saveNotes();

  createMainWindow();
  // 携带目标便签 id，界面自动切换到今日清单
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('notes-updated', target.id);
  }
});

ipcMain.on('toggle-note-pin', (event, id) => {
  const note = notes.find(n => n.id === id);
  if (note) {
    note.pinned = !note.pinned;
    saveNotes();
    // 通知界面刷新
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('notes-updated');
    }
  }
});

ipcMain.on('hide-main-window', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
  }
});

// 切换主窗口置顶
ipcMain.handle('toggle-pin', (event, pinned) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(!!pinned, 'floating');
  }
  return !!pinned;
});

// ---------- 导出报告 ----------
const { clipboard, dialog } = require('electron');

ipcMain.on('copy-text', (event, text) => {
  clipboard.writeText(String(text || ''));
});

ipcMain.on('save-report', async (event, rangeLabel, text) => {
  const defaultName = '工作日志_' + rangeLabel + '.txt';
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: '保存工作日志',
    defaultPath: path.join(app.getPath('documents'), defaultName),
    filters: [{ name: '文本文件', extensions: ['txt'] }]
  });
  if (canceled || !filePath) return;
  try {
    fs.writeFileSync(filePath, text, 'utf-8');
  } catch (err) {
    console.error('保存报告失败:', err);
  }
});

// ---------- 生命周期 ----------
app.whenReady().then(() => {
  loadNotes();
  createTray();

  // 全局快捷键：Ctrl+Alt+N 新建便签
  globalShortcut.register('Ctrl+Alt+N', () => {
    createNewNote();
  });

  // 首次启动，自动打开主窗口
  createMainWindow();
});

app.on('window-all-closed', () => {
  // 保持在托盘运行，不退出
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
