'use strict';

// Lets the standalone app be opened from inside Resolve, for people without Resolve Studio.
// A script in Resolve's Workspace > Scripts menu leaves a note in Fusion's preferences file
// (see open-from-resolve.lua) and this side waits for it. The idea comes from AutoSubs.

const fs = require('node:fs');
const path = require('node:path');

const SCRIPT_NAME = 'MCSounds Importer.lua';
const POLL_MS = 500;
const MAX_AGE_SECONDS = 30; // The note stays in the file, so older ones are not a click.

/** Resolve's per-user Fusion folder. */
function fusionDir({ platform, appData, home }) {
    if (platform === 'win32') {
        return path.join(appData, 'Blackmagic Design', 'DaVinci Resolve', 'Support', 'Fusion');
    }
    if (platform === 'darwin') {
        return path.join(appData, 'Blackmagic Design', 'DaVinci Resolve', 'Fusion');
    }
    return path.join(home, '.local', 'share', 'DaVinciResolve', 'Fusion');
}

const scriptPath = (dir) => path.join(dir, 'Scripts', 'Utility', SCRIPT_NAME);

/** Adds the menu entry. Returns false when Resolve has never run for this user. */
function installScript(dir) {
    if (!fs.existsSync(dir)) return false;
    const source = fs.readFileSync(path.join(__dirname, 'open-from-resolve.lua'));
    const target = scriptPath(dir);
    if (!fs.existsSync(target) || !fs.readFileSync(target).equals(source)) {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, source);
    }
    return true;
}

const removeScript = (dir) => fs.rmSync(scriptPath(dir), { force: true });

/** The note in a Fusion.prefs file, e.g. "1766200000 12.5", or null. */
const readRequest = (prefs) => /\bOpenMCSounds = "([^"]*)"/.exec(prefs)?.[1] ?? null;

/** Calls onRequest each time the menu entry is clicked. Returns a function that stops it. */
function watchRequests(dir, onRequest, pollMs = POLL_MS) {
    const profiles = path.join(dir, 'Profiles');
    const changedAt = new Map();
    let lastRequest = null;

    const check = () => {
        let names = [];
        try {
            names = fs.readdirSync(profiles);
        } catch {
            return; // Resolve is not installed, or has not run yet.
        }
        for (const name of names) {
            const file = path.join(profiles, name, 'Fusion.prefs');
            try {
                const { mtimeMs } = fs.statSync(file);
                if (changedAt.get(file) === mtimeMs) continue;
                const request = readRequest(fs.readFileSync(file, 'latin1'));
                changedAt.set(file, mtimeMs);
                if (!request || request === lastRequest) continue;
                const age = Date.now() / 1000 - parseInt(request, 10);
                if (Math.abs(age) > MAX_AGE_SECONDS) continue;
                lastRequest = request;
                onRequest();
            } catch {
                // Missing, or Resolve is writing it right now. The next check tries again.
            }
        }
    };
    check();
    const timer = setInterval(check, pollMs);
    return () => clearInterval(timer);
}

module.exports = { fusionDir, installScript, readRequest, removeScript, scriptPath, watchRequests };
