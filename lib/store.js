'use strict';

// Favorites, disabled sounds, use counts and settings.

const fs = require('node:fs');
const { writeFileAtomic, readJson } = require('./files');

const DEFAULT_SETTINGS = {
    version: null, // null follows the latest release
    sort: 'name',
    onTop: true,
    folders: [], // Sound folders, current one first. Filled in by main.js.
    bounds: null,
    openFromResolve: null, // Standalone app only. null means the user has not been asked yet.
};

class Store {
    constructor(file) {
        this.file = file;
        const saved = readJson(file);
        if (!saved && fs.existsSync(file)) fs.renameSync(file, `${file}.broken`);
        this.favorites = new Set(saved?.favorites);
        this.disabled = new Set(saved?.disabled);
        this.uses = { ...saved?.uses };
        this.settings = { ...DEFAULT_SETTINGS, ...saved?.settings };
    }

    toJSON() {
        return {
            favorites: [...this.favorites],
            disabled: [...this.disabled],
            uses: this.uses,
            settings: this.settings,
        };
    }

    save() {
        writeFileAtomic(this.file, JSON.stringify(this, null, 2));
    }

    /** @param {'favorites' | 'disabled'} list */
    setFlag(list, id, on) {
        if (on) this[list].add(id);
        else this[list].delete(id);
        this.save();
    }

    countUse(key) {
        this.uses[key] = (this.uses[key] ?? 0) + 1;
        this.save();
    }

    updateSettings(changes) {
        Object.assign(this.settings, changes);
        this.save();
    }
}

module.exports = { Store };
