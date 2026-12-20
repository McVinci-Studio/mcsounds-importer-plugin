'use strict';

// Filtering and sorting. Loaded as a plain script by the panel and with require() elsewhere.
// A whole sound is disabled by its key, a single variation by its file path.

(function (exports) {
    const usableFiles = (event, disabled) =>
        disabled.has(event.key) ? [] : event.files.filter((file) => !disabled.has(file.path));

    const isDisabled = (event, disabled) => usableFiles(event, disabled).length === 0;

    const matches = (event, words) => {
        const text = `${event.name} ${event.key} ${event.files.map((f) => f.path).join(' ')}`.toLowerCase();
        return words.every((word) => text.includes(word));
    };

    const SORTS = {
        name: () => 0,
        used: (a, b, state) => (state.uses[b.key] ?? 0) - (state.uses[a.key] ?? 0),
        favorites: (a, b, state) => state.favorites.has(b.key) - state.favorites.has(a.key),
    };

    const SHOWS = {
        all: () => true,
        favorites: (event, state) => state.favorites.has(event.key),
        downloaded: (event, state) => event.files.some((file) => state.downloaded.has(file.hash)),
        disabled: (event, state) =>
            state.disabled.has(event.key) || event.files.some((file) => state.disabled.has(file.path)),
    };

    /** state: { favorites: Set, disabled: Set, downloaded: Set, uses: { [key]: number } } */
    function query(events, { text = '', category = '', show = 'all', sort = 'name' }, state) {
        const words = text.toLowerCase().split(/[\s._/]+/).filter(Boolean);
        return events
            .filter(
                (event) =>
                    (!category || event.category === category) && SHOWS[show](event, state) && matches(event, words)
            )
            .sort(
                (a, b) => SORTS[sort](a, b, state) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key)
            );
    }

    Object.assign(exports, { query, usableFiles, isDisabled });
})(typeof module === 'undefined' ? (window.soundQuery = {}) : module.exports);
