'use strict';

// The one folder all imported sounds live in. library.json sits next to the WAVs and
// maps each sound's hash to its file, so the folder still works if it is moved or
// the plugin is reinstalled.

const fs = require('node:fs');
const path = require('node:path');
const { writeFileAtomic, readJson } = require('./files');

const INDEX_NAME = 'library.json';

class Library {
    /** @param {string[]} dirs Current folder first, then folders used before it. */
    constructor(dirs) {
        this.setDirs(dirs);
    }

    setDirs(dirs) {
        this.dirs = dirs;
        this.indexes = new Map(dirs.map((dir) => [dir, readJson(path.join(dir, INDEX_NAME)) ?? {}]));
    }

    /** Full path of an already imported sound, or null if it is missing or damaged. */
    find(hash) {
        for (const dir of this.dirs) {
            const entry = this.indexes.get(dir)[hash];
            if (!entry) continue;
            const file = path.join(dir, entry.file);
            if (fs.statSync(file, { throwIfNoEntry: false })?.size === entry.size) return file;
        }
        return null;
    }

    /** Hashes of every sound that is in the library right now. */
    hashes() {
        const all = new Set([...this.indexes.values()].flatMap((index) => Object.keys(index)));
        return [...all].filter((hash) => this.find(hash));
    }

    /** Stores a WAV under a readable name, e.g. mob/mob_creeper_death.wav. Returns its path. */
    add(hash, soundPath, wav) {
        const dir = this.dirs[0];
        // Read it again: the folder may be on a drive that was unplugged when we started.
        const index = readJson(path.join(dir, INDEX_NAME)) ?? this.indexes.get(dir);
        this.indexes.set(dir, index);
        // A sound that went missing goes back to the same place, which also relinks it in Resolve.
        const file = index[hash]?.file ?? this.freeName(dir, hash, soundPath);
        writeFileAtomic(path.join(dir, file), wav);
        index[hash] = { file, size: wav.length };
        writeFileAtomic(path.join(dir, INDEX_NAME), JSON.stringify(index, null, 2));
        return path.join(dir, file);
    }

    freeName(dir, hash, soundPath) {
        const parts = soundPath.split('/').map((part) => part.replace(/[^\w.-]/g, '_').replace(/^\.+/, '_'));
        const base = path.join(parts[0], parts.join('_'));
        // Mojang sometimes changes a sound between versions. Keep both instead of overwriting.
        return fs.existsSync(path.join(dir, `${base}.wav`)) ? `${base}-${hash.slice(0, 8)}.wav` : `${base}.wav`;
    }
}

module.exports = { Library };
