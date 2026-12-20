'use strict';

const { query, usableFiles, isDisabled } = window.soundQuery;
const { encodeWav } = window.wav;

const ROW_HEIGHT = 40; // Keep in sync with --row-height in style.css.
const OVERSCAN = 6;
const SAMPLE_RATE = 48_000; // What Resolve timelines use.
const QUICK_RESULTS = 7;

const $ = (id) => document.getElementById(id);

const state = { favorites: new Set(), disabled: new Set(), downloaded: new Set(), uses: {}, settings: {} };
const view = { text: '', category: '', show: 'all', sort: 'name' };
const expanded = new Set(); // Keys of sounds whose variations are showing.
const chosen = new Map(); // Key -> path of the variation last picked for that sound.

let version = null;
let events = [];
let rows = []; // What the list shows: { event, file, isVariation }
let playing = null; // { audio, url, path }
let preparing = null; // Path of the sound being readied for a drag.

// ---------- Helpers ----------
// Event handlers below use braces on purpose: an on… handler that returns false cancels the event.

/** h('button', { className: 'x', onclick }, child, 'text') */
function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
        if (name in node) node[name] = value;
        else node.setAttribute(name, value);
    }
    node.append(...children.filter((child) => child != null));
    return node;
}

function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
}

let toastTimer;
function toast(message, isError = false) {
    $('toast').textContent = message;
    $('toast').classList.toggle('error', isError);
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($('toast').hidden = true), isError ? 6000 : 3000);
}

/** Runs an action and shows its error, if any, instead of losing it. */
async function attempt(action) {
    try {
        return await action();
    } catch (error) {
        toast(error.message, true);
    }
}

const fileLabel = (file) => file.path.split('/').pop();
const refTo = (event, file) => ({ version, key: event.key, path: file.path });

/** The variation a sound plays and drags: the one last picked, if it can still be used. */
function currentFile(event) {
    const files = usableFiles(event, state.disabled);
    return files.find((file) => file.path === chosen.get(event.key)) ?? files[0] ?? event.files[0];
}

// ---------- Preview ----------

function stopPreview() {
    if (!playing) return;
    playing.audio.pause();
    URL.revokeObjectURL(playing.url);
    playing = null;
    updatePlayButtons();
}

let previewRequest = 0;
async function togglePreview(event, file) {
    const wasPlaying = playing?.path === file.path;
    const request = ++previewRequest;
    stopPreview();
    if (wasPlaying) return;
    chosen.set(event.key, file.path);

    const ogg = await window.api.ogg(refTo(event, file));
    if (request !== previewRequest) return; // Another sound was clicked meanwhile.
    const url = URL.createObjectURL(new Blob([ogg], { type: 'audio/ogg' }));
    const audio = new Audio(url);
    playing = { audio, url, path: file.path };
    audio.onended = stopPreview;
    updatePlayButtons();
    await audio.play().catch((error) => {
        if (error.name !== 'AbortError') throw error; // Stopped before it started.
    });
}

function updatePlayButtons() {
    for (const button of document.querySelectorAll('button.play')) {
        const on = playing?.path === button.dataset.path;
        button.querySelector('use').setAttribute('href', on ? '#i-stop' : '#i-play');
        button.setAttribute('aria-label', `${on ? 'Stop' : 'Play'} ${button.dataset.label}`);
        button.classList.toggle('on', on);
    }
}

// ---------- Drag and drop ----------

const importing = new Map(); // Hash -> promise, so one sound is never converted twice at once.

/** Makes sure the sound is in the library as a WAV. Resolve cannot read Minecraft's Ogg files. */
function importSound(event, file) {
    if (!importing.has(file.hash)) {
        const work = async () => {
            const ref = refTo(event, file);
            if (await window.api.isImported(ref)) return;
            const ogg = await window.api.ogg(ref);
            const bytes = ogg.buffer.slice(ogg.byteOffset, ogg.byteOffset + ogg.byteLength);
            const audio = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(bytes);
            const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
            await window.api.saveWav(ref, encodeWav(channels, SAMPLE_RATE));
            state.downloaded.add(file.hash);
        };
        importing.set(file.hash, work().finally(() => importing.delete(file.hash)));
    }
    return importing.get(file.hash);
}

let mouseIsDown = false;
addEventListener('mousedown', () => (mouseIsDown = true), true);
addEventListener('mouseup', () => (mouseIsDown = false), true);

async function dragSound(event, file) {
    preparing = file.path;
    document.body.classList.add('preparing');
    try {
        await importSound(event, file);
    } finally {
        preparing = null;
        document.body.classList.remove('preparing');
    }
    if (!mouseIsDown) {
        toast(`${event.name} is downloaded. Drag it again to place it.`);
        render();
        return;
    }
    closeMenu();
    stopPreview();
    const counted = await window.api.drag(refTo(event, file));
    mouseIsDown = false; // The system handled the mouse release, so we never saw it.
    if (counted) state.uses[event.key] = (state.uses[event.key] ?? 0) + 1;
    render();
}

// ---------- Rows ----------

function soundRow({ event, file, isVariation = false, inMenu = false }) {
    const off = isVariation
        ? state.disabled.has(event.key) || state.disabled.has(file.path)
        : isDisabled(event, state.disabled);
    const name = isVariation ? fileLabel(file) : event.name;
    const uses = state.uses[event.key] ?? 0;
    const favorite = state.favorites.has(event.key);

    const row = h('div', {
        className: `row${isVariation ? ' variation' : ''}${off ? ' off' : ''}`,
        draggable: !off,
        role: inMenu ? 'group' : 'listitem',
        title: off ? 'Disabled. Right-click to enable it again.' : '',
        onclick: () => {
            if (!off) attempt(() => togglePreview(event, file));
        },
        // Start downloading on press, so the file is usually ready once the drag begins.
        onmousedown: (e) => {
            if (e.button === 0 && !off) window.api.ogg(refTo(event, file)).catch(() => {});
        },
        ondragstart: (e) => {
            e.preventDefault();
            if (!off && !preparing) attempt(() => dragSound(event, file));
        },
        oncontextmenu: (e) => {
            e.preventDefault();
            e.stopPropagation();
            openMenu(e.clientX, e.clientY, { event, file, isVariation });
        },
    });

    const play = h('button', { className: 'icon play', disabled: off }, icon('play'));
    play.dataset.path = file.path;
    play.dataset.label = name;

    const text = h(
        'div',
        { className: 'text' },
        h('span', { className: 'name' }, name),
        h('span', { className: 'key' }, isVariation ? file.path : event.key)
    );
    row.append(play, text);
    if (isVariation) return row;

    play.classList.add(`cat-${event.category}`);
    if (uses) row.append(h('span', { className: 'uses', title: `Used ${uses} times` }, `${uses}×`));
    if (inMenu) return row;

    if (event.files.length > 1) {
        const open = expanded.has(event.key);
        row.append(
            h(
                'button',
                {
                    className: `variations${open ? ' open' : ''}`,
                    title: 'Show variations',
                    'aria-expanded': String(open),
                    'aria-label': `${event.files.length} variations of ${event.name}`,
                    onclick: (e) => {
                        e.stopPropagation();
                        if (!expanded.delete(event.key)) expanded.add(event.key);
                        render();
                    },
                },
                String(event.files.length),
                icon('chevron')
            )
        );
    }
    row.append(
        h(
            'button',
            {
                className: `icon star${favorite ? ' on' : ''}`,
                title: favorite ? 'Remove from favorites' : 'Add to favorites',
                'aria-label': `Favorite ${event.name}`,
                'aria-pressed': String(favorite),
                onclick: (e) => {
                    e.stopPropagation();
                    attempt(() => setFlag('favorites', event.key, !favorite));
                },
            },
            icon('star')
        )
    );
    return row;
}

async function setFlag(list, id, on) {
    await window.api.setFlag(list, id, on);
    if (on) state[list].add(id);
    else state[list].delete(id);
    if (list === 'disabled' && on && playing) stopPreview();
    render();
}

// ---------- List ----------

const EMPTY = {
    all: 'No sounds match. Try a shorter word, or another category.',
    favorites: 'No favorites here. Click the star on a sound to add it.',
    downloaded: 'Nothing here yet. Sounds you drag into Resolve show up here.',
    disabled: 'No disabled sounds here. Right-click a sound to disable it.',
};

function render() {
    const found = query(events, view, state);
    rows = found.flatMap((event) => [
        { event, file: currentFile(event) },
        ...(expanded.has(event.key) ? event.files.map((file) => ({ event, file, isVariation: true })) : []),
    ]);
    $('count').textContent = `${found.length.toLocaleString()} ${found.length === 1 ? 'sound' : 'sounds'}`;
    if (events.length) showMessage(found.length ? null : EMPTY[view.show]);
    $('rows').style.height = `${rows.length * ROW_HEIGHT}px`;
    renderVisibleRows();
}

/** Thousands of rows, so only the ones in view exist in the page. */
function renderVisibleRows() {
    const list = $('list');
    const first = Math.max(0, Math.floor(list.scrollTop / ROW_HEIGHT) - OVERSCAN);
    const last = Math.ceil((list.scrollTop + list.clientHeight) / ROW_HEIGHT) + OVERSCAN;
    $('rows').replaceChildren(
        ...rows.slice(first, last).map((row, i) => {
            const node = soundRow(row);
            node.style.top = `${(first + i) * ROW_HEIGHT}px`;
            return node;
        })
    );
    updatePlayButtons();
}

function showMessage(text, action) {
    $('message').hidden = !text;
    $('message-text').textContent = text ?? '';
    $('message-action').hidden = !action;
    if (action) {
        $('message-action').textContent = action.label;
        $('message-action').onclick = action.run;
    }
}

function changeView(changes) {
    Object.assign(view, changes);
    $('list').scrollTop = 0;
    render();
}

// ---------- Right-click menu ----------

function openMenu(x, y, target) {
    const menu = $('menu');
    const results = h('div', { className: 'results' });
    const input = h('input', {
        type: 'search',
        placeholder: 'Search sounds',
        'aria-label': 'Search sounds',
        spellcheck: false,
    });
    const actions = h('div', { className: 'actions' }, ...(target ? soundActions(target) : []));

    const update = () => {
        const text = input.value.trim();
        const found = query(events, { text, sort: 'used' }, state).filter((event) => !isDisabled(event, state.disabled));
        const shown = (text ? found : target ? [] : found.filter((event) => state.uses[event.key])).slice(0, QUICK_RESULTS);
        actions.hidden = !target || Boolean(text);
        results.replaceChildren(...shown.map((event) => soundRow({ event, file: currentFile(event), inMenu: true })));
        if (text && !shown.length) results.append(h('p', {}, 'No sounds match.'));
        if (text && found.length > shown.length) {
            results.append(
                h('button', { className: 'action', onclick: () => showAll(text) }, `Show all ${found.length.toLocaleString()}`)
            );
        }
        if (!text && !target) {
            results.prepend(h('p', {}, shown.length ? 'Most used' : 'Type to find a sound, then drag it out.'));
        }
        updatePlayButtons();
        placeMenu(x, y);
    };
    input.oninput = update;
    input.onkeydown = (e) => {
        if (e.key === 'Enter' && input.value.trim()) showAll(input.value.trim());
    };

    menu.replaceChildren(h('label', { className: 'search' }, icon('search'), input), actions, results);
    menu.hidden = false;
    update();
    input.focus();
}

function showAll(text) {
    closeMenu();
    $('search').value = text;
    $('category').value = '';
    selectTab('all');
    changeView({ text, category: '' });
}

function soundActions({ event, file, isVariation }) {
    const favorite = state.favorites.has(event.key);
    const soundOff = state.disabled.has(event.key);
    const fileOff = state.disabled.has(file.path);
    const flip = (list, id, on) => () => setFlag(list, id, on);
    const several = event.files.length > 1;

    const items = [
        [favorite ? 'Remove from favorites' : 'Add to favorites', flip('favorites', event.key, !favorite)],
        // A variation of a disabled sound can't be enabled alone, so offer the whole sound there.
        !isVariation || soundOff
            ? [soundOff ? 'Enable sound' : 'Disable sound', flip('disabled', event.key, !soundOff)]
            : [fileOff ? 'Enable this variation' : 'Disable this variation', flip('disabled', file.path, !fileOff)],
    ];
    if (!isVariation && !soundOff && several && isDisabled(event, state.disabled)) {
        items[1] = [
            'Enable all variations',
            async () => {
                for (const { path } of event.files) await setFlag('disabled', path, false);
            },
        ];
    } else if (!isVariation && !soundOff && !several && fileOff) {
        items[1] = ['Enable sound', flip('disabled', file.path, false)];
    }
    if (state.downloaded.has(file.hash)) {
        items.push(['Show file in folder', () => window.api.showFile(file.hash)]);
    }
    return [
        h('p', {}, isVariation ? `${event.name}: ${fileLabel(file)}` : event.name),
        ...items.map(([label, run]) => menuAction(label, run)),
    ];
}

function menuAction(label, run) {
    return h(
        'button',
        {
            className: 'action',
            onclick: () => {
                closeMenu();
                attempt(run);
            },
        },
        label
    );
}

function placeMenu(x, y) {
    const menu = $('menu');
    const margin = 6;
    menu.style.left = `${Math.max(margin, Math.min(x, innerWidth - menu.offsetWidth - margin))}px`;
    menu.style.top = `${Math.max(margin, Math.min(y, innerHeight - menu.offsetHeight - margin))}px`;
}

function closeMenu() {
    $('menu').hidden = true;
    $('menu').replaceChildren();
}

function openFolderMenu() {
    $('menu').replaceChildren(
        menuAction('Open sound folder', () => window.api.openFolder()),
        menuAction('Keep new sounds in another folder…', async () => {
            const next = await window.api.chooseFolder();
            if (!next) return;
            applyState(next);
            render();
            toast(`New sounds will be saved in ${next.settings.folders[0]}`);
        })
    );
    $('menu').hidden = false;
    const button = $('folder').getBoundingClientRect();
    placeMenu(button.right - $('menu').offsetWidth, button.top - $('menu').offsetHeight - 4);
}

// ---------- Loading ----------

function applyState(next) {
    state.favorites = new Set(next.favorites);
    state.disabled = new Set(next.disabled);
    state.downloaded = new Set(next.downloaded);
    state.uses = next.uses;
    state.settings = next.settings;
}

let loadRequest = 0;
async function loadEvents(id) {
    const request = ++loadRequest;
    stopPreview();
    events = [];
    render();
    showMessage(`Loading Minecraft ${id} sounds…`);
    try {
        const loaded = await window.api.events(id);
        if (request !== loadRequest) return; // Another version was picked meanwhile.
        version = id;
        events = loaded;
        const categories = [...new Set(events.map((event) => event.category))].sort();
        if (!categories.includes(view.category)) view.category = '';
        $('category').replaceChildren(
            h('option', { value: '' }, 'All categories'),
            ...categories.map((name) => h('option', { value: name }, name.replace(/_/g, ' ')))
        );
        $('category').value = view.category;
        changeView({});
    } catch (error) {
        if (request !== loadRequest) return;
        showMessage(`Could not load the sound list. ${error.message}`, { label: 'Try again', run: () => loadEvents(id) });
    }
}

async function loadVersions() {
    showMessage('Loading Minecraft versions…');
    try {
        const ids = await window.api.versions();
        $('version').replaceChildren(
            h('option', { value: '' }, `Latest (${ids[0]})`),
            ...ids.map((id) => h('option', { value: id }, id))
        );
        const saved = ids.includes(state.settings.version) ? state.settings.version : '';
        $('version').value = saved;
        await loadEvents(saved || ids[0]);
    } catch (error) {
        showMessage(`Could not reach Minecraft's servers. ${error.message}`, { label: 'Try again', run: loadVersions });
    }
}

// ---------- Wiring ----------

function selectTab(show) {
    view.show = show;
    for (const tab of $('show').children) tab.setAttribute('aria-pressed', String(tab.dataset.show === show));
}

function showOnTop(on) {
    $('on-top').classList.toggle('on', on);
    $('on-top').setAttribute('aria-pressed', String(on));
}

$('search').oninput = (e) => changeView({ text: e.target.value });
$('show').onclick = (e) => {
    if (!e.target.dataset.show) return;
    selectTab(e.target.dataset.show);
    changeView({});
};
$('sort').onchange = (e) => {
    changeView({ sort: e.target.value });
    attempt(() => window.api.setSort(view.sort));
};
$('category').onchange = (e) => changeView({ category: e.target.value });
$('version').onchange = (e) => {
    attempt(() => window.api.setVersion(e.target.value || null));
    loadEvents(e.target.value || e.target.options[1].value);
};
$('folder').onclick = openFolderMenu;
$('on-top').onclick = () =>
    attempt(async () => {
        const on = !state.settings.onTop;
        await window.api.setOnTop(on);
        state.settings.onTop = on;
        showOnTop(on);
    });

$('list').addEventListener('scroll', renderVisibleRows, { passive: true });
addEventListener('resize', renderVisibleRows);
addEventListener('mousedown', (e) => !$('menu').contains(e.target) && closeMenu());
addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!$('menu').contains(e.target)) openMenu(e.clientX, e.clientY);
});
addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenu();
    if (e.key === 'f' && (e.ctrlKey || e.metaKey)) $('search').select();
});
// Without this, dropping a file on the panel would try to open it.
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());

attempt(async () => {
    applyState(await window.api.state());
    view.sort = state.settings.sort;
    $('sort').value = view.sort;
    showOnTop(state.settings.onTop);
    await loadVersions();
});
