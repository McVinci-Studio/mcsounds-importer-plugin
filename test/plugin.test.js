'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Catalog, buildCatalog, displayName, supportedReleases } = require('../lib/catalog');
const companion = require('../lib/companion');
const { Library } = require('../lib/library');
const { Store } = require('../lib/store');
const { query, isDisabled, usableFiles } = require('../ui/query');
const { encodeWav } = require('../ui/wav');

const tempDir = (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcsounds-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
};
const sha1 = (data) => crypto.createHash('sha1').update(data).digest('hex');

test('display names drop the category', () => {
    assert.equal(displayName('entity.creeper.death'), 'Creeper Death');
    assert.equal(displayName('ambient.basalt_deltas.loop'), 'Basalt Deltas Loop');
});

test('only releases since 1.7.10 are offered', () => {
    const versions = [
        { id: '26.1', type: 'release', releaseTime: '2026-03-01T00:00:00Z' },
        { id: '26w01a', type: 'snapshot', releaseTime: '2026-01-01T00:00:00Z' },
        { id: '1.7.10', type: 'release', releaseTime: '2014-05-14T00:00:00Z' },
        { id: '1.7.9', type: 'release', releaseTime: '2014-04-14T00:00:00Z' },
    ];
    assert.deepEqual(supportedReleases({ versions }).map((v) => v.id), ['26.1', '1.7.10']);
});

test('catalog follows event references, drops repeats and missing files, survives loops', () => {
    const objects = { 'minecraft/sounds/mob/say1.ogg': { hash: 'a', size: 1 } };
    const events = buildCatalog(
        {
            'entity.x.say': { sounds: ['mob/say1', { name: 'minecraft:mob/say1', pitch: 0.5 }, 'mob/gone'] },
            'block.y.imitate': { sounds: [{ name: 'entity.x.say', type: 'event' }] },
            'loop.a.b': { sounds: [{ name: 'loop.a.b', type: 'event' }] },
            'empty.a.b': { sounds: [] },
        },
        objects
    );
    assert.deepEqual(events.map((e) => [e.key, e.files.map((f) => f.path)]), [
        ['entity.x.say', ['mob/say1']],
        ['block.y.imitate', ['mob/say1']],
    ]);
});

test('an ogg is downloaded once, checked, and then read from disk', async (t) => {
    const body = Buffer.from('ogg');
    let requests = 0;
    const fetch = async () => (requests++, new Response(body));
    const cacheDir = tempDir(t);
    const catalog = new Catalog({ cacheDir, fetch });
    await Promise.all([catalog.ogg(sha1(body)), catalog.ogg(sha1(body))]);
    await new Catalog({ cacheDir, fetch }).ogg(sha1(body));
    assert.equal(requests, 1);
    await assert.rejects(catalog.ogg(sha1('other')), /corrupted/);
});

test('the version list still works offline', async (t) => {
    const cacheDir = tempDir(t);
    const manifest = { versions: [{ id: '1.21', type: 'release', releaseTime: '2024-06-13T00:00:00Z' }] };
    await new Catalog({ cacheDir, fetch: async () => Response.json(manifest) }).versions();
    const offline = async () => Promise.reject(new Error('offline'));
    assert.deepEqual(await new Catalog({ cacheDir, fetch: offline }).versions(), ['1.21']);
    await assert.rejects(new Catalog({ cacheDir: tempDir(t), fetch: offline }).versions(), /offline/);
});

test('library finds sounds again and restores deleted ones to the same path', (t) => {
    const dir = tempDir(t);
    const library = new Library([dir]);
    const file = library.add('aaaaaaaaaa', 'mob/creeper/death', Buffer.from('wav'));
    assert.equal(file, path.join(dir, 'mob', 'mob_creeper_death.wav'));
    assert.equal(new Library([dir]).find('aaaaaaaaaa'), file);

    fs.rmSync(file);
    assert.equal(library.find('aaaaaaaaaa'), null);
    assert.deepEqual(library.hashes(), []);
    assert.equal(library.add('aaaaaaaaaa', 'mob/creeper/death', Buffer.from('wav')), file);
});

test('a sound changed by Mojang gets its own file', (t) => {
    const library = new Library([tempDir(t)]);
    const before = library.add('aaaaaaaaaa', 'mob/death', Buffer.from('old'));
    const after = library.add('bbbbbbbbbb', 'mob/death', Buffer.from('new'));
    assert.notEqual(before, after);
    assert.equal(fs.readFileSync(before, 'utf8'), 'old');
});

test('after switching folders, old sounds are still found and new ones go to the new folder', (t) => {
    const [first, second] = [tempDir(t), tempDir(t)];
    const library = new Library([first]);
    const old = library.add('aaaaaaaaaa', 'a/b', Buffer.from('1'));
    library.setDirs([second, first]);
    assert.equal(library.find('aaaaaaaaaa'), old);
    assert.ok(library.add('bbbbbbbbbb', 'a/c', Buffer.from('2')).startsWith(second));
});

test('sound paths cannot leave the library folder', (t) => {
    const dir = tempDir(t);
    const file = new Library([dir]).add('aaaaaaaaaa', '../../evil', Buffer.from('1'));
    assert.ok(file.startsWith(dir + path.sep));
});

test('store keeps its data, and sets a damaged file aside', (t) => {
    const file = path.join(tempDir(t), 'state.json');
    const store = new Store(file);
    store.setFlag('favorites', 'a.b', true);
    store.setFlag('disabled', 'c.d', true);
    store.setFlag('disabled', 'c.d', false);
    store.countUse('a.b');
    store.countUse('a.b');
    const again = new Store(file);
    assert.deepEqual([...again.favorites], ['a.b']);
    assert.equal(again.disabled.size, 0);
    assert.equal(again.uses['a.b'], 2);

    fs.writeFileSync(file, '{ broken');
    assert.equal(new Store(file).favorites.size, 0);
    assert.ok(fs.existsSync(`${file}.broken`));
});

const event = (key, ...paths) => ({
    key,
    name: displayName(key),
    category: key.split('.')[0],
    files: paths.map((p) => ({ path: p, hash: p, size: 1 })),
});
const events = [event('entity.creeper.primed', 'fuse'), event('entity.creeper.death', 'd1', 'd2'), event('block.anvil.land', 'land')];
const state = (changes) => ({ favorites: new Set(), disabled: new Set(), downloaded: new Set(), uses: {}, ...changes });
const keys = (list) => list.map((e) => e.key);

test('search needs every word, in any order, and also looks at keys and file names', () => {
    assert.deepEqual(keys(query(events, { text: 'death creeper' }, state())), ['entity.creeper.death']);
    assert.deepEqual(keys(query(events, { text: 'entity.creeper' }, state())), ['entity.creeper.death', 'entity.creeper.primed']);
    assert.deepEqual(keys(query(events, { text: 'fuse' }, state())), ['entity.creeper.primed']);
});

test('sorting by most used and favorites, then by name', () => {
    const used = state({ uses: { 'entity.creeper.primed': 3 } });
    assert.deepEqual(keys(query(events, { sort: 'used' }, used)), ['entity.creeper.primed', 'block.anvil.land', 'entity.creeper.death']);
    const favorites = state({ favorites: new Set(['entity.creeper.death']) });
    assert.equal(query(events, { sort: 'favorites' }, favorites)[0].key, 'entity.creeper.death');
});

test('a sound is disabled by its key, or once all its variations are', () => {
    const death = events[1];
    assert.deepEqual(usableFiles(death, new Set(['d1'])).map((f) => f.path), ['d2']);
    assert.equal(isDisabled(death, new Set(['d1'])), false);
    assert.equal(isDisabled(death, new Set(['d1', 'd2'])), true);
    assert.equal(isDisabled(death, new Set([death.key])), true);
});

test('wav has a correct header, interleaves channels, clips, and pads very short sounds', () => {
    const wav = Buffer.from(encodeWav([new Float32Array([1, 2]), new Float32Array([-1, 0])], 48000));
    assert.equal(wav.toString('latin1', 0, 4), 'RIFF');
    assert.equal(wav.readUInt32LE(4), wav.length - 8);
    assert.equal(wav.readUInt16LE(22), 2);
    assert.equal(wav.readUInt32LE(24), 48000);
    assert.equal(wav.readUInt32LE(40), 4800 * 4);
    assert.deepEqual([44, 46, 48, 50].map((o) => wav.readInt16LE(o)), [32767, -32767, 32767, 0]);
});

test('the Resolve menu entry is added only where Resolve exists, and can be removed', (t) => {
    const dir = tempDir(t);
    assert.equal(companion.installScript(path.join(dir, 'missing')), false);
    assert.equal(companion.installScript(dir), true);
    assert.ok(fs.existsSync(companion.scriptPath(dir)));
    companion.removeScript(dir);
    assert.equal(fs.existsSync(companion.scriptPath(dir)), false);
});

test('the Resolve menu entry avoids everything the free version blocks', () => {
    const code = fs
        .readFileSync(path.join(__dirname, '../lib/open-from-resolve.lua'), 'utf8')
        .replace(/--.*$/gm, '');
    assert.doesNotMatch(code, /\bio\.|os\.execute|require|UIManager|dofile|loadfile|ffi/);
});

test('a click in Resolve is noticed once, and old or unrelated changes are ignored', async (t) => {
    const dir = tempDir(t);
    const file = path.join(dir, 'Profiles', 'Default', 'Fusion.prefs');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let changes = 0;
    const write = (request, extra = '') => {
        fs.writeFileSync(file, `{\n\tGlobal = {\n\t\tMcVinciStudio = { OpenMCSounds = "${request}" }${extra}\n\t}\n}`);
        const time = new Date(Date.now() + ++changes * 1000); // Make every write a visible change.
        fs.utimesSync(file, time, time);
    };
    const now = () => Math.floor(Date.now() / 1000);
    const pause = () => new Promise((resolve) => setTimeout(resolve, 60));

    write(`${now() - 3600} 1.5`);
    let opened = 0;
    const stop = companion.watchRequests(dir, () => opened++, 10);
    t.after(stop);
    await pause();
    assert.equal(opened, 0, 'a click from an hour ago');
    const click = `${now()} 2.5`;
    write(click);
    await pause();
    assert.equal(opened, 1, 'a new click');
    write(click, ', Other = 1');
    await pause();
    assert.equal(opened, 1, 'Resolve saved something else');
    write(`${now()} 3.5`);
    await pause();
    assert.equal(opened, 2, 'a second click');
});
