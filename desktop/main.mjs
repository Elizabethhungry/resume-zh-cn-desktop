import { randomUUID } from 'node:crypto';
import { mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, net, protocol } from 'electron';
import { normalizeDraft } from './model.mjs';
import { createDraftStore } from './store.mjs';
import { compilePdf } from './tex.mjs';

const root = import.meta.dirname;
const resources = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), '.build');
const require = createRequire(import.meta.url);
const pdfRoot = dirname(require.resolve('pdfjs-dist/package.json'));
const entry = 'resume://app/index.html';
protocol.registerSchemesAsPrivileged([{ scheme: 'resume', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true,
} }]);

const userData = app.commandLine.getSwitchValue('user-data-dir');
if (userData) app.setPath('userData', resolve(userData));

function serve(request) {
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.hostname !== 'app') return new Response(null, { status: 404 });
  const name = decodeURIComponent(url.pathname).slice(1);
  const pages = ['index.html', 'style.css', 'app.mjs', 'preview.mjs', 'icon.png'];
  if (pages.includes(name)) return net.fetch(pathToFileURL(join(root, 'ui', name)).href);
  if (name === 'model.mjs') return net.fetch(pathToFileURL(join(root, name)).href);
  if (/^vendor\/(build\/(pdf|pdf\.worker)\.mjs|(?:cmaps|standard_fonts|wasm)\/[a-zA-Z0-9_.-]+)$/.test(name)) {
    const path = resolve(pdfRoot, name.slice('vendor/'.length));
    if (path.startsWith(pdfRoot + sep)) return net.fetch(pathToFileURL(path).href);
  }
  return new Response(null, { status: 404 });
}

function fileName(name) {
  const safe = name.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/, '').slice(0, 70);
  return `${safe ? `${safe}-` : ''}简历.pdf`;
}

async function savePdf(target, bytes) {
  const folder = await mkdtemp(join(dirname(target), '.resume-'));
  const temp = join(folder, 'resume.pdf');
  try {
    await writeFile(temp, bytes, { flush: true });
    await rename(temp, target);
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

async function openEditor() {
  const engine = join(resources, 'texlive', 'bin', 'windows', 'xelatex.exe');
  const template = join(resources, 'template');
  const store = createDraftStore(join(app.getPath('userData'), 'draft.json'));
  let window;
  let lastPdf;

  function handle(name, callback) {
    ipcMain.handle(name, (event, ...args) => {
      if (event.sender !== window?.webContents || event.senderFrame?.url !== entry) throw new Error('无效的应用请求。');
      return callback(...args);
    });
  }

  function showWindow() {
    window = new BrowserWindow({
      title: '简历编辑器', width: 1440, height: 960, minWidth: 780, minHeight: 580,
      backgroundColor: '#f6f8fb', icon: join(root, 'ui', 'icon.png'), show: false,
      autoHideMenuBar: true,
      webPreferences: { preload: join(root, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.once('ready-to-show', () => window?.show());
    let closing = false;
    window.on('close', event => {
      event.preventDefault();
      if (closing) return;
      closing = true;
      const openWindow = window;
      void (async () => {
        try {
          await store.flush();
        } catch {
          const { response } = await dialog.showMessageBox(openWindow, {
            type: 'warning', message: '最近的修改尚未保存。',
            detail: '返回编辑后可以重试保存。', buttons: ['返回编辑', '放弃修改并退出'],
            defaultId: 0, cancelId: 0,
          });
          if (response === 0) {
            closing = false;
            return;
          }
        }
        if (!openWindow.isDestroyed()) openWindow.destroy();
      })();
    });
    window.on('closed', () => { window = null; });
    void window.loadURL(entry);
  }

  handle('draft:load', () => store.load());
  handle('draft:save', draft => store.save(draft));

  handle('pdf:preview', async value => {
    const draft = normalizeDraft(value);
    const key = JSON.stringify(draft);
    if (lastPdf?.key === key) return { id: lastPdf.id, bytes: new Uint8Array(lastPdf.bytes) };
    try {
      await stat(engine);
    } catch {
      return { error: '缺少 PDF 编译组件。请使用完整的离线安装包重新安装。' };
    }
    try {
      const bytes = await compilePdf(draft, { engine, template });
      const id = randomUUID();
      lastPdf = { key, id, bytes };
      return { id, bytes: new Uint8Array(bytes) };
    } catch (error) {
      console.error('PDF compilation failed', error.code || error.name);
      return { error: '暂时无法生成 PDF。草稿仍可编辑，请重试预览。' };
    }
  });

  handle('pdf:export', async (id, value) => {
    const draft = normalizeDraft(value);
    const current = lastPdf;
    if (!current || current.id !== id || current.key !== JSON.stringify(draft)) return { error: '请先更新当前草稿的 PDF 预览。' };
    const result = await dialog.showSaveDialog(window, {
      title: '导出 PDF', defaultPath: join(app.getPath('documents'), fileName(draft.contact.name)),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    try {
      await savePdf(result.filePath, current.bytes);
      return { saved: true };
    } catch {
      return { error: '无法写入 PDF。请选择一个可写入的文件夹再试。' };
    }
  });

  app.on('second-instance', () => {
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  showWindow();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('window-all-closed', () => app.quit());
  // Electron signals readiness after its entry module finishes evaluating.
  void app.whenReady().then(() => {
    protocol.handle('resume', serve);
    return openEditor();
  }).catch(error => {
    dialog.showErrorBox('简历编辑器无法打开', error.message);
    app.quit();
  });
}
