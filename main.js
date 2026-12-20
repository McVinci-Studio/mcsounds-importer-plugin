'use strict';

const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, net, screen, shell, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { Catalog } = require('./lib/catalog');
const companion = require('./lib/companion');
const { Library } = require('./lib/library');
const { Store } = require('./lib/store');
const { usableFiles } = require('./ui/query');

// Resolve runs every plugin in the same Electron app, so give this one its own data folder.
app.setPath(
    'userData',
    process.env.MCSOUNDS_DATA_DIR || path.join(app.getPath('appData'), 'McVinci Studio', 'mcsounds-importer')
);

// This code runs in two ways: loaded by Resolve Studio as a plugin, or as its own app for
// the free version. Only the app is packaged.
const standalone = app.isPackaged;
const BACKGROUND_FLAG = '--background';

const dragIcon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'drag.png'));
let win = null;
let store, catalog, library, tray, stopWatching;

function start() {
    const dataDir = app.getPath('userData');
    store = new Store(path.join(dataDir, 'state.json'));
    if (!store.settings.folders.length) {
        store.updateSettings({ folders: [path.join(app.getPath('home'), 'McVinci Studio', 'Minecraft Sounds')] });
    }
    catalog = new Catalog({ cacheDir: path.join(dataDir, 'cache'), fetch: net.fetch });
    library = new Library(store.settings.folders);
    registerHandlers();
    if (standalone) startStandalone();
    else createWindow();
}

// ---------- Standalone app ----------

function startStandalone() {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 32 }));
    tray.setToolTip('MCSounds Importer');
    tray.on('click', showPanel);
    updateTrayMenu();
    if (store.settings.openFromResolve) applyOpenFromResolve();
    if (process.argv.includes(BACKGROUND_FLAG)) return;
    showPanel();
    if (store.settings.openFromResolve === null) askOpenFromResolve();
}

async function askOpenFromResolve() {
    const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        title: 'MCSounds Importer',
        message: 'Open this panel from inside Resolve?',
        detail:
            'This adds Workspace > Scripts > MCSounds Importer to Resolve. For that to work, the app ' +
            'starts with your computer and waits in the system tray. You can change this from its tray icon.',
        buttons: ['Yes, set it up', 'No'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
    });
    setOpenFromResolve(response === 0);
}

function setOpenFromResolve(on) {
    store.updateSettings({ openFromResolve: on });
    try {
        applyOpenFromResolve();
    } catch (error) {
        dialog.showErrorBox('MCSounds Importer', `Could not change Resolve's Scripts menu. ${error.message}`);
    }
    updateTrayMenu();
}

/** Makes the menu entry, the login item and the watcher match the setting. */
function applyOpenFromResolve() {
    const on = store.settings.openFromResolve;
    const dir = companion.fusionDir({
        platform: process.platform,
        appData: app.getPath('appData'),
        home: app.getPath('home'),
    });
    stopWatching?.();
    stopWatching = on ? companion.watchRequests(dir, showPanel) : null;
    // build/installer.nsh removes this login item by name when the app is uninstalled.
    app.setLoginItemSettings({ openAtLogin: on, name: 'MCSounds Importer', args: [BACKGROUND_FLAG] });
    if (on) companion.installScript(dir);
    else companion.removeScript(dir);
}

function updateTrayMenu() {
    tray.setContextMenu(
        Menu.buildFromTemplate([
            { label: 'Open MCSounds Importer', click: showPanel },
            {
                label: "Open from Resolve's Scripts menu",
                type: 'checkbox',
                checked: Boolean(store.settings.openFromResolve),
                click: (item) => setOpenFromResolve(item.checked),
            },
            { type: 'separator' },
            { label: 'Quit', click: () => app.quit() },
        ])
    );
}

// ---------- Panel ----------

function showPanel() {
    if (!win) return createWindow();
    if (win.isMinimized()) win.restore();
    win.moveTop();
    win.focus();
}

function createWindow() {
    const { bounds, onTop } = store.settings;
    const onScreen =
        bounds &&
        screen.getAllDisplays().some(({ workArea: area }) => {
            const x = bounds.x + bounds.width / 2;
            return x > area.x && x < area.x + area.width && bounds.y >= area.y && bounds.y < area.y + area.height;
        });
    win = new BrowserWindow({
        width: 440,
        height: 760,
        ...(onScreen && bounds),
        minWidth: 340,
        minHeight: 360,
        title: 'MCSounds Importer',
        icon: path.join(__dirname, 'assets', 'icon.png'),
        backgroundColor: '#1f1f23',
        alwaysOnTop: onTop,
        webPreferences: { preload: path.join(__dirname, 'preload.js') },
    });
    win.setMenu(null);
    win.on('close', () => store.updateSettings({ bounds: win.getNormalBounds() }));
    win.on('closed', () => (win = null));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

/** Looks up the file a panel request points at. Refuses disabled sounds, whatever the panel shows. */
async function usableFile({ version, key, path: soundPath }) {
    const event = (await catalog.events(version)).find((e) => e.key === key);
    const file = event && usableFiles(event, store.disabled).find((f) => f.path === soundPath);
    if (!file) throw new Error('This sound is disabled or no longer exists.');
    return file;
}

function cursorIsOverPanel() {
    const { x, y } = screen.getCursorScreenPoint();
    const b = win.getBounds();
    return x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
}

const handlers = {
    state: () => ({ ...store.toJSON(), downloaded: library.hashes() }),
    versions: () => catalog.versions(),
    events: (version) => catalog.events(version),

    ogg: async (ref) => catalog.ogg((await usableFile(ref)).hash),
    isImported: async (ref) => library.find((await usableFile(ref)).hash) !== null,
    saveWav: async (ref, wav) => {
        const file = await usableFile(ref);
        library.add(file.hash, file.path, wav);
    },

    /** Hands the WAV to the system's drag and drop. Returns whether it counts as a use. */
    async drag(ref) {
        const wavPath = library.find((await usableFile(ref)).hash);
        if (!wavPath) throw new Error('The sound is not in the library yet.');
        win.webContents.startDrag({ file: wavPath, icon: dragIcon });
        // On Windows startDrag returns after the drop, so a drop back on the panel can be
        // ignored. On macOS it returns at once and the drop target is unknown.
        if (process.platform !== 'darwin' && cursorIsOverPanel()) return false;
        store.countUse(ref.key);
        return true;
    },

    setFlag: (list, id, on) => {
        if (list !== 'favorites' && list !== 'disabled') throw new Error(`Unknown list: ${list}`);
        store.setFlag(list, String(id), Boolean(on));
    },
    setVersion: (version) => store.updateSettings({ version }),
    setSort: (sort) => store.updateSettings({ sort }),
    setOnTop: (onTop) => {
        win.setAlwaysOnTop(onTop);
        store.updateSettings({ onTop });
    },

    showFile: async (hash) => {
        const file = library.find(hash);
        if (!file) throw new Error('That file is no longer in the sound folder.');
        shell.showItemInFolder(file);
    },
    openFolder: async () => {
        const [folder] = store.settings.folders;
        fs.mkdirSync(folder, { recursive: true });
        const error = await shell.openPath(folder);
        if (error) throw new Error(error);
    },
    /** New sounds go to the chosen folder. Old ones stay put, so existing projects keep working. */
    chooseFolder: async () => {
        const { filePaths } = await dialog.showOpenDialog(win, {
            title: 'Choose where to keep Minecraft sounds',
            defaultPath: store.settings.folders[0],
            properties: ['openDirectory', 'createDirectory'],
        });
        if (!filePaths.length) return null;
        const folders = [filePaths[0], ...store.settings.folders.filter((dir) => dir !== filePaths[0])];
        store.updateSettings({ folders });
        library.setDirs(folders);
        return handlers.state();
    },
};

function registerHandlers() {
    for (const [name, handler] of Object.entries(handlers)) {
        // Return errors as data. Electron would otherwise wrap the message in IPC noise.
        ipcMain.handle(name, async (_event, ...args) => {
            try {
                return { value: await handler(...args) };
            } catch (error) {
                console.error(`${name}:`, error);
                return { error: error.message };
            }
        });
    }
}

if (app.requestSingleInstanceLock()) {
    app.on('second-instance', (_event, argv) => {
        if (store && !argv.includes(BACKGROUND_FLAG)) showPanel();
    });
    app.on('window-all-closed', () => {
        if (!stopWatching) app.quit(); // Otherwise stay in the tray, waiting for Resolve.
    });
    app.whenReady().then(start);
} else {
    app.quit();
}
