'use strict';

const { contextBridge, ipcRenderer } = require('electron/renderer');

const METHODS = [
    'state',
    'versions',
    'events',
    'ogg',
    'isImported',
    'saveWav',
    'drag',
    'setFlag',
    'setVersion',
    'setSort',
    'setOnTop',
    'showFile',
    'openFolder',
    'chooseFolder',
];

async function call(method, ...args) {
    const { value, error } = await ipcRenderer.invoke(method, ...args);
    if (error) throw new Error(error);
    return value;
}

contextBridge.exposeInMainWorld(
    'api',
    Object.fromEntries(METHODS.map((method) => [method, (...args) => call(method, ...args)]))
);
