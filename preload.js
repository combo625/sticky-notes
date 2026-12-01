const { contextBridge, ipcRenderer } = require('electron');

// 安全管理地暴露 API 给渲染进程
contextBridge.exposeInMainWorld('api', {
  // 获取所有便签
  getNotes: () => {
    ipcRenderer.send('get-notes');
  },

  // 便签加载完成回调
  onNotesLoaded: (callback) => {
    ipcRenderer.on('notes-loaded', (event, notes) => callback(notes));
  },

  // 便签数据发生变化（新增/删除），可能携带新便签的 id
  onNotesUpdated: (callback) => {
    ipcRenderer.on('notes-updated', (event, newId) => callback(newId));
  },

  // 保存便签内容
  saveNote: (id, content) => {
    ipcRenderer.send('save-note', id, content);
  },

  // 保存便签标题
  saveNoteTitle: (id, title) => {
    ipcRenderer.send('save-note-title', id, title);
  },

  // 删除便签
  deleteNote: (id) => {
    ipcRenderer.send('delete-note', id);
  },

  // 新建便签
  createNewNote: () => {
    ipcRenderer.send('create-new-note');
  },

  // 新建任务便签
  createNewTask: () => {
    ipcRenderer.send('create-new-task');
  },

  // 保存任务列表
  saveTasks: (id, tasks) => {
    ipcRenderer.send('save-tasks', id, tasks);
  },

  // 将某日任务便签的未完成任务转入今日清单
  regenerateTodayTasks: (id) => {
    ipcRenderer.send('regenerate-today-tasks', id);
  },

  // 置顶/取消置顶
  toggleNotePin: (id) => {
    ipcRenderer.send('toggle-note-pin', id);
  },

  // 隐藏主窗口（最小化到托盘）
  hideMainWindow: () => {
    ipcRenderer.send('hide-main-window');
  },

  // 切换窗口置顶
  togglePin: (pinned) => {
    return ipcRenderer.invoke('toggle-pin', pinned);
  },

  // 窗口即将关闭时同步刷盘内容和标题
  flushSync: (id, content, title) => {
    ipcRenderer.sendSync('flush-sync', id, content, title);
  },

  // 复制文本到剪贴板
  copyText: (text) => {
    ipcRenderer.send('copy-text', text);
  },

  // 保存报告到文件
  saveReport: (rangeLabel, text) => {
    ipcRenderer.send('save-report', rangeLabel, text);
  }
});
