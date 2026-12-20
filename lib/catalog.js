'use strict';

// Builds the searchable sound list straight from Mojang's own asset servers.
// Every sound file there is addressed by its SHA-1, which is also what lets the
// library recognise a sound it already has, even across Minecraft versions.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { writeFileAtomic, readJson } = require('./files');

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const OBJECTS_URL = 'https://resources.download.minecraft.net';
const OLDEST_VERSION = '1.7.10'; // Older versions store their sounds differently.
const CATALOG_FORMAT = 1; // Bump to rebuild catalogs cached by an older plugin version.
const TIMEOUT_MS = 60_000;

const sha1 = (buffer) => crypto.createHash('sha1').update(buffer).digest('hex');
const titleCase = (text) => text.replace(/(^|[\s_])(\w)/g, (_, gap, c) => (gap ? ' ' : '') + c.toUpperCase());

/** "entity.creeper.death" -> "Creeper Death" */
function displayName(key) {
    const parts = key.split('.');
    return (parts.length > 1 ? parts.slice(1) : parts).map(titleCase).join(' ');
}

/** Releases from 1.7.10 onwards, newest first. */
function supportedReleases(manifest) {
    const oldest = manifest.versions.find((v) => v.id === OLDEST_VERSION);
    const since = oldest ? Date.parse(oldest.releaseTime) : 0;
    return manifest.versions.filter((v) => v.type === 'release' && Date.parse(v.releaseTime) >= since);
}

/**
 * Joins sounds.json (which sounds exist) with the asset index (where each file lives).
 * Returns [{ key, name, category, files: [{ path, hash, size }] }].
 */
function buildCatalog(soundsJson, objects) {
    // Some entries point at another sound event instead of a file, so follow those.
    const pathsOf = (key, seen) => {
        if (seen.has(key)) return [];
        seen.add(key);
        return (soundsJson[key]?.sounds ?? []).flatMap((entry) => {
            const name = (typeof entry === 'string' ? entry : entry.name).replace(/^minecraft:/, '');
            return entry.type === 'event' ? pathsOf(name, seen) : [name];
        });
    };

    const events = [];
    for (const key of Object.keys(soundsJson)) {
        const files = [];
        for (const soundPath of new Set(pathsOf(key, new Set()))) {
            const object = objects[`minecraft/sounds/${soundPath}.ogg`];
            if (object) files.push({ path: soundPath, hash: object.hash, size: object.size });
        }
        if (files.length) events.push({ key, name: displayName(key), category: key.split('.')[0], files });
    }
    return events;
}

class Catalog {
    /** @param {{ cacheDir: string, fetch: typeof fetch }} options */
    constructor({ cacheDir, fetch }) {
        this.cacheDir = cacheDir;
        this.fetch = fetch;
        this.manifest = null;
        this.oggInFlight = new Map();
    }

    async download(url, expectedSha1) {
        const response = await this.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!response.ok) throw new Error(`Minecraft's servers answered ${response.status} for ${url}`);
        const buffer = Buffer.from(await response.arrayBuffer());
        if (expectedSha1 && sha1(buffer) !== expectedSha1) throw new Error(`Download was corrupted: ${url}`);
        return buffer;
    }

    downloadObject(hash) {
        return this.download(`${OBJECTS_URL}/${hash.slice(0, 2)}/${hash}`, hash);
    }

    /** Version ids, newest first. Uses the last known list when offline. */
    async versions() {
        const cacheFile = path.join(this.cacheDir, 'versions.json');
        try {
            const manifest = JSON.parse(await this.download(MANIFEST_URL));
            this.manifest = supportedReleases(manifest);
            writeFileAtomic(cacheFile, JSON.stringify(this.manifest));
        } catch (error) {
            this.manifest ??= readJson(cacheFile);
            if (!this.manifest) throw error;
        }
        return this.manifest.map((v) => v.id);
    }

    /** Sound events for one version. Downloaded once, then read from disk. */
    async events(versionId) {
        if (!this.manifest) await this.versions();
        const version = this.manifest.find((v) => v.id === versionId);
        if (!version) throw new Error(`Unknown Minecraft version: ${versionId}`);

        const cacheFile = path.join(this.cacheDir, `catalog-${CATALOG_FORMAT}-${version.sha1}.json`);
        const cached = readJson(cacheFile);
        if (cached) return cached;

        const details = JSON.parse(await this.download(version.url, version.sha1));
        const { objects } = JSON.parse(await this.download(details.assetIndex.url, details.assetIndex.sha1));
        const soundsJson = JSON.parse(await this.downloadObject(objects['minecraft/sounds.json'].hash));
        const events = buildCatalog(soundsJson, objects);
        writeFileAtomic(cacheFile, JSON.stringify(events));
        return events;
    }

    /** The original .ogg for a sound. Kept on disk, so previews only download once. */
    ogg(hash) {
        const file = path.join(this.cacheDir, 'ogg', `${hash}.ogg`);
        if (fs.existsSync(file)) return fs.promises.readFile(file);

        let pending = this.oggInFlight.get(hash);
        if (!pending) {
            pending = this.downloadObject(hash)
                .then((buffer) => {
                    writeFileAtomic(file, buffer);
                    return buffer;
                })
                .finally(() => this.oggInFlight.delete(hash));
            this.oggInFlight.set(hash, pending);
        }
        return pending;
    }
}

module.exports = { Catalog, buildCatalog, displayName, supportedReleases };
