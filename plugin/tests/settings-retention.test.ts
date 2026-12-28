import type {DataAdapter} from 'obsidian';
import {describe, expect, it, vi} from 'vitest';
import LibraryPlugin from '../src/main';
import {SettingsEdit} from '../src/settings-edit';
import {DEFAULT_SETTINGS} from '../src/settings';
import {normalizeSettings, persistedSettings} from '../src/settings-model';
import {createMockApp, TFolder} from './obsidian-mock';
import {bindMediaCustomization, customizationDraft, defaultCustomizationDraft, mediaStatusLabel, watchMediaCustomization} from '../src/media-customization';
import {mediaReviewContext,previewTitleCustomization,saveCustomizationDraft} from '../src/media-custom-actions';
import {setWidgetPreference,widgetValue} from '../src/widget-settings';
import {movieReviewContext, saveMovieCustomization} from '../src/movie-custom-actions';
import {
    assertMovieCustomization, bindMovieCustomization, defaultMovieCustomization, movieStatusLabel,
    readMovieCustomization, refreshMovieCustomization, storedMovieCustomization, watchMovieCustomization,
} from '../src/movie-customization';

const path = 'test-config/plugins/jack-library/data.json';
const selection = {version: 1, paths: {movie: 'Cinema'}};
const active = () => true;

async function fixture(raw: object | null) {
    const {app, files} = createMockApp();
    files.set('Cinema', new TFolder('Cinema'));
    files.set('Books', new TFolder('Books'));
    let text = raw === null ? undefined : JSON.stringify(raw, null, '\t') + '\n';
    const writes: string[] = [];
    const replace = (value: string | undefined) => { text = value; };
    const existing = (file: string) => {
        if (file !== path || text === undefined) throw Error('Missing synthetic settings');
        return text;
    };
    const read = vi.fn(async (file: string) => existing(file));
    const exists = vi.fn(async (file: string) => file === path && text !== undefined);
    const swap: DataAdapter['process'] = async (file, transform) => {
        const next = transform(existing(file));
        writes.push(next);
        text = next;
        return next;
    };
    const process = vi.fn(swap);
    Object.assign(app.vault, {
        configDir: 'test-config', adapter: {read, process, exists},
        getFolderByPath: (name: string) => files.get(name) ?? null,
    });
    const plugin = new LibraryPlugin(app, {
        id: 'jack-library', name: 'Library', version: '0.0.0', minAppVersion: '1.11.4', description: '', author: '',
    });
    const data = () => JSON.parse(existing(path));
    const saveData = vi.fn(async (value: unknown) => { text = JSON.stringify(value, null, 2); writes.push(text); });
    Object.assign(plugin, {loadData: async () => text === undefined ? null : data(), saveData,
        runtimeReady: true, readyPromise: Promise.resolve(true)});
    plugin.settings = normalizeSettings(raw);
    await plugin.beginStartupMediaFolderSnapshot()(raw);
    const ordinary = async () => { plugin.settings.hoverCards = !plugin.settings.hoverCards; await plugin.saveSettings(); };
    const folders = () => plugin.saveMediaFolders(plugin.settings.mediaFolders, selection, active);
    return {plugin, read, exists, process, swap, saveData, writes, replace, text: () => text, data, ordinary, folders};
}

const opaque = {unrecognized: [null, 0, '古い', false, {nested: 'keep'}], shortcut: 'Mod+F'};
const previous = {
    ...persistedSettings({...structuredClone(DEFAULT_SETTINGS), productionHeader: false, productionHeaderChosen: true,
        renderBlocks: false, hoverCards: false, liveDecorations: {desktop: false, mobile: true},
        hidden: {'Token.md': ['row']}, sorted: {'A.md': ['date-unknown']}, moreLikeHidden: {'B.md': ['choice']},
        titleWikipedia: {'C.md': ['none']}}),
    plexMarkWatched: false, systemNotifications: true, researchQaPlans: true,
    servers: {plexUrl: 'https://example.invalid', radarrUrl: 'http://radarr.invalid/library', sonarrUrl: ''},
    cacheMinutes: {metadata: 54, plex: 17, next: opaque},
    layouts: {...structuredClone(DEFAULT_SETTINGS.layouts), article: [{id: 'notes', on: false, extra: 7},
        {id: 'future-block', on: true}, {id: 'hero', on: true}], anotherKind: opaque},
    hideSpoilers: false, readerFavouriteTag: true, futurePreference: opaque,
};

const fridayNight = () => {
    const movie = defaultMovieCustomization();
    movie.fields.push({id: 'watched_with', key: 'Watched with', type: 'text', ask: true, show: true});
    movie.labels.Queue = 'Up next';
    movie.template = '## Friday night\n\n{{title}} {{field.watched_with}}';
    movie.widgets.stills = false;
    return movie;
};

describe('the Movie editors use the production settings queue', () => {
    it.each([null, {futurePreferences: opaque, sorted: {'Test.md': ['v']}}])('saves, reloads and reverses both edits over %j', async raw => {
        const h = await fixture(raw);
        const {plugin} = h, stock = defaultMovieCustomization(), first = fridayNight();
        const second = structuredClone(first);
        second.fields[0].key = 'Company';
        second.fields.push({id: 'count', key: 'Snacks', type: 'number', ask: false, show: true});
        const reviewed = movieReviewContext(plugin);
        await saveMovieCustomization(plugin, stock, first, reviewed);
        expect(h.data().movieCustomization).toStrictEqual(storedMovieCustomization(first));
        expect(h.data().movieCustomization.fields[0]).not.toHaveProperty('key');
        expect(h.data().movieCustomization.fields[0].propertyName).toBe('Watched with');
        await plugin.onExternalSettingsChange();
        expect(plugin.settings.movieCustomization).toStrictEqual(first);
        await saveMovieCustomization(plugin, first, second, reviewed);
        await h.ordinary();
        expect(readMovieCustomization(h.data().movieCustomization)).toStrictEqual(second);
        expect(h.data().futurePreferences).toStrictEqual(raw?.futurePreferences);
        expect(h.data().sorted).toStrictEqual(raw?.sorted);
        await saveMovieCustomization(plugin, second, first, reviewed);
        await saveMovieCustomization(plugin, first, stock, reviewed);
        expect(h.data()).not.toHaveProperty('movieCustomization');
        expect(h.data()).not.toHaveProperty('movieCustomizationInvalid');
        expect(h.data().hoverCards).toBe(plugin.settings.hoverCards);
    });

    it('seeds listeners on hydration and refreshes the very first reset in this app only', async () => {
        const movie = fridayNight(), stock = defaultMovieCustomization();
        const h = await fixture({movieCustomization: storedMovieCustomization(movie)});
        const {plugin} = h, other = await fixture({});
        const raw = h.data();
        plugin.settings = normalizeSettings({});
        const unbind = bindMovieCustomization(plugin.app, () => plugin.settings.movieCustomization);
        const changed = vi.fn();
        watchMovieCustomization(plugin.app, changed);
        await plugin.onExternalSettingsChange();
        expect(movieStatusLabel(plugin.app, 'Queue')).toBe('Up next');
        expect(movieStatusLabel(other.plugin.app, 'Queue')).toBe('Queue');
        expect(refreshMovieCustomization(plugin.app)).toBe(false);
        await saveMovieCustomization(plugin, movie, stock, movieReviewContext(plugin));
        expect(movieStatusLabel(plugin.app, 'Queue')).toBe('Queue');
        expect(changed).toHaveBeenCalledTimes(2);
        h.replace(JSON.stringify(raw));
        await plugin.onExternalSettingsChange();
        expect(changed).toHaveBeenCalledTimes(3);
        h.replace('{}');
        await plugin.onExternalSettingsChange();
        expect(changed).toHaveBeenCalledTimes(4);
        unbind();
        expect(refreshMovieCustomization(plugin.app)).toBe(false);
    });

    it.each([{version: 2, future: 'hold'}, {...fridayNight(), fields: [] as unknown[], extra: 1}, null])(
        'keeps unknown configuration intact and refuses to replace it when saving another setting', async movieCustomization => {
            const h = await fixture({movieCustomization, futurePreferences: opaque});
            const {plugin} = h;
            const unbind = bindMovieCustomization(plugin.app, () => plugin.settings.movieCustomization,
                () => !!plugin.settings.movieCustomizationInvalid);
            expect(() => assertMovieCustomization(plugin.app)).toThrow(/safely/u);
            await h.ordinary();
            expect(h.data().movieCustomization).toStrictEqual(movieCustomization);
            await expect(saveMovieCustomization(plugin, defaultMovieCustomization(), fridayNight(), movieReviewContext(plugin))).rejects.toThrow();
            expect(h.writes).toHaveLength(1);
            expect(h.data().futurePreferences).toStrictEqual(opaque);
            unbind();
        });

    it.each([{markdownOnlyNewNotes: true}, {writeMarkdownGrade: false},
        {documentTemplates: {movie: {revision: 1, body: 'different'}}}])('refuses layout dependencies changed after review %j', async change => {
        const h = await fixture({}), reviewed = movieReviewContext(h.plugin);
        h.replace(JSON.stringify(change));
        await h.plugin.onExternalSettingsChange();
        await expect(saveMovieCustomization(h.plugin, defaultMovieCustomization(), fridayNight(), reviewed)).rejects.toThrow();
        expect(h.writes).toEqual([]);
    });

    it('refuses a stale review and Undo when disk or local edits got there first', async () => {
        const h = await fixture({}), stock = defaultMovieCustomization(), first = fridayNight();
        const reviewed = movieReviewContext(h.plugin), later = {...first, template: 'Changed elsewhere.'};
        await saveMovieCustomization(h.plugin, stock, first, reviewed);
        await expect(saveMovieCustomization(h.plugin, stock, later, reviewed)).rejects.toThrow();
        h.replace(JSON.stringify({movieCustomization: storedMovieCustomization(later)}));
        await expect(saveMovieCustomization(h.plugin, first, stock, reviewed)).rejects.toThrow();
        expect(h.writes).toHaveLength(1);
        expect(h.plugin.settings.movieCustomization).toStrictEqual(later);
        expect(h.data().movieCustomization).toStrictEqual(storedMovieCustomization(later));
    });
});

describe('the saved document is separate from active settings', () => {
    it('defaults to body grades, persists a real opt-out, and restores the default without changing other settings', async () => {
        for (const raw of [undefined, null, 0, 'false', {}, true]) {
            expect(normalizeSettings({writeMarkdownGrade: raw}).writeMarkdownGrade).toBe(true);
        }
        const raw = {markdownOnlyNewNotes: true, unrecognized: opaque};
        const h = await fixture(raw);
        expect(h.plugin.settings.writeMarkdownGrade).toBe(true);
        expect(persistedSettings(h.plugin.settings)).not.toHaveProperty('writeMarkdownGrade');
        expect(h.writes).toEqual([]);
        h.plugin.settings.writeMarkdownGrade = false;
        await h.plugin.saveSettings();
        expect(h.data()).toStrictEqual({...raw, writeMarkdownGrade: false});
        await h.plugin.onExternalSettingsChange();
        expect(h.plugin.settings.writeMarkdownGrade).toBe(false);
        expect(persistedSettings(h.plugin.settings).writeMarkdownGrade).toBe(false);
        h.plugin.settings.writeMarkdownGrade = true;
        await h.plugin.saveSettings();
        expect(h.data()).toStrictEqual(raw);
    });

    it('leaves safe retired settings on disk without activating them on upgrade', async () => {
        const h = await fixture(previous);
        await h.plugin.onExternalSettingsChange();
        for (const field of ['servers', 'plexMarkWatched', 'systemNotifications', 'researchQaPlans']) {
            expect(DEFAULT_SETTINGS).not.toHaveProperty(field);
            expect(h.plugin.settings).not.toHaveProperty(field);
            expect(persistedSettings(h.plugin.settings)).not.toHaveProperty(field);
        }
        expect(h.plugin.settings.cacheMinutes).toEqual({metadata: 54, plex: 17});
        expect(h.writes).toEqual([]);
        await h.ordinary();
        expect(h.data()).toStrictEqual({...previous, hoverCards: true});
        expect(await h.folders()).toEqual({kind: 'saved'});
        expect(h.data()).toStrictEqual({...previous, hoverCards: true, mediaFolders: selection});
    });

    it.each([true, false, undefined])('never activates or migrates a retired episode preference (%s)', async flag => {
        const original = {...previous, hideSpoilers: flag};
        const h = await fixture(original), before = h.text();
        await h.plugin.onExternalSettingsChange();
        expect(h.plugin.settings).not.toHaveProperty('hideSpoilers');
        expect(persistedSettings(h.plugin.settings)).not.toHaveProperty('hideSpoilers');
        expect(h.text()).toBe(before);
        expect(h.writes).toEqual([]);
        await h.ordinary();
        expect(h.data()).toStrictEqual({...JSON.parse(before!), hoverCards: true});
    });

    it.each([true, false])('retains the old flag %s and non-secret fields through save, refresh and reopen', async flag => {
        const original = {...previous, readerFavouriteTag: flag};
        const h = await fixture(original);
        await h.plugin.onExternalSettingsChange();
        expect(h.writes).toEqual([]);
        expect(h.plugin.settings).not.toHaveProperty('readerFavouriteTag');
        expect(h.plugin.settings).not.toHaveProperty('futurePreference');
        expect(h.plugin.settings.layouts.article).toEqual([{id: 'notes', on: false}, {id: 'hero', on: true}]);
        await h.ordinary();
        expect(h.data()).toEqual({...original, hoverCards: true});
        expect(await h.folders()).toEqual({kind: 'saved'});
        const saved = {...original, hoverCards: true, mediaFolders: selection};
        expect(h.data()).toEqual(saved);
        const reopened = await fixture(h.data());
        await reopened.plugin.onExternalSettingsChange();
        expect(reopened.plugin.settings).toEqual(normalizeSettings(saved));
        expect(reopened.writes).toEqual([]);
        expect(reopened.text()).toBe(JSON.stringify(saved, null, '\t') + '\n');
    });

    it('retains opaque siblings when a nested preference, layout order and folder assignments change', async () => {
        const rawFolders = {version: 1, paths: {book: 'Books', future: 'Something else'}, metadata: opaque};
        const h = await fixture({...previous, mediaFolders: rawFolders});
        h.plugin.settings.cacheMinutes.metadata = 90;
        h.plugin.settings.layouts.article.reverse();
        h.plugin.settings.layouts.article[0].on = false;
        await h.plugin.saveSettings();
        const saved = h.data();
        expect(saved.cacheMinutes).toEqual({...previous.cacheMinutes, metadata: 90});
        expect(saved.layouts.anotherKind).toEqual(opaque);
        expect(saved.layouts.article).toEqual([{id: 'hero', on: false}, previous.layouts.article[1], previous.layouts.article[0]]);
        expect(saved.mediaFolders).toEqual(rawFolders);
        expect(await h.folders()).toEqual({kind: 'saved'});
        expect(h.data()).toEqual({...saved, mediaFolders: {version: 1, paths: {movie: 'Cinema', future: 'Something else'}, metadata: opaque}});
    });

    it('does not let duplicate known blocks shadow a user edit when moving a layout', async () => {
        const article = [{id: 'notes', on: false}, {id: 'notes', on: false}, {id: 'hero', on: true}];
        const h = await fixture({layouts: {article}});
        h.plugin.settings.layouts.article.reverse();
        h.plugin.settings.layouts.article[1].on = true;
        await h.plugin.saveSettings();
        expect(normalizeSettings(h.data()).layouts.article).toEqual(h.plugin.settings.layouts.article);
    });

    it('never promotes an invented runtime field or materializes the retired default on first save', async () => {
        const h = await fixture(null);
        Object.assign(h.plugin.settings, {readerFavouriteTag: true, futurePreference: opaque});
        expect(h.writes).toEqual([]);
        await h.ordinary();
        expect(h.data()).not.toHaveProperty('readerFavouriteTag');
        expect(h.data()).not.toHaveProperty('futurePreference');
        await h.folders();
        expect(h.data()).not.toHaveProperty('readerFavouriteTag');
    });

    it.each(['ordinary', 'folders'] as const)('refuses unsafe values in an otherwise supported field on first %s save', async save => {
        const h = await fixture(null);
        h.plugin.settings.hidden = {'A.md': ['https://private.invalid/?access_token=drop-me']};
        if (save === 'folders') {
            // A new session has no selected folders, but the original disk document is absent.
            const expected = await h.plugin.readMediaFolders();
            expect(expected).toBeUndefined();
            expect(await h.plugin.saveMediaFolders(expected, selection, active)).toEqual({kind: 'failed'});
        }
        else await expect(h.ordinary()).rejects.toThrow(/settings/iu);
        expect(h.writes).toEqual([]);
        expect(h.saveData).not.toHaveBeenCalled();
    });

    it.each(['ordinary', 'folders'] as const)('filters unsafe disk-only data recursively on %s saves', async save => {
        const unsafe = JSON.parse('{"__proto__":{"tainted":true},"constructor":"drop-me","prototype":"drop-me","toString":"drop-me"}');
        const privateNames = ['token', 'TMDB_API_KEY', 'jack-library-radarr', 'X-Plex-Token', 'auth-header', 'access_key',
            'AppPassword', 'IGDBClientID', 'basicAuth', 'legacyProviderConfig', 'MediaSyncConfig', 'provider-config.js'];
        const sensitive = Object.fromEntries(privateNames.map(name => [name, 'drop-me']));
        const raw = {
            ...previous, ...unsafe, ...sensitive,
            providerConfig: {lost: 'drop-me'}, 'media-sync.json': {user: 'drop-me'}, legacyConfig: {other: 'drop-me'},
            servers: {plexUrl: 'https://example.invalid/?token=drop-me', sonarrUrl: 'http://user:drop-me@example.invalid',
                radarrUrl: 'https://safe.invalid', accessToken: 'drop-me'},
            items: [{...unsafe, value: 0, nested: {apiKey: 'drop-me', client_id: 'drop-me', clientSecret: 'drop-me',
                credentials: {old: 'drop-me'}, password: 'drop-me', Authorization: 'drop-me',
                url: 'https://user:drop-me@example.invalid', embedded: 'Bearer drop-me', preserve: true}}],
        };
        const h = await fixture(raw);
        if (save === 'folders') expect(await h.folders()).toEqual({kind: 'saved'});
        else await h.ordinary();
        expect(h.writes).toHaveLength(1);
        expect(h.text()).not.toMatch(/drop-me|__proto__|tainted|constructor|prototype|toString/u);
        expect(h.data().items).toEqual([{value: 0, nested: {preserve: true}}]);
        expect(h.data().servers.radarrUrl).toBe('https://safe.invalid');
        expect(h.data().readerFavouriteTag).toBe(true);
        expect(h.data().cacheMinutes.plex).toBe(17);
        expect(h.data().hidden).toEqual({'Token.md': ['row']});
        expect(h.data().futurePreference).toEqual(opaque);
        expect(Object.prototype).not.toHaveProperty('tainted');
        expect(h.plugin.settings).not.toHaveProperty('items');
    });
});

describe('current storage guards', () => {
    it.each(['{bad', 'null', '[]', '"private-data"', 'true', '1'])('refuses a malformed root %s without repairing it', async text => {
        const h = await fixture(previous);
        h.replace(text);
        await expect(h.ordinary()).rejects.toThrow(/invalid library settings/iu);
        expect(await h.folders()).toEqual({kind: 'failed'});
        expect(h.text()).toBe(text);
        expect(h.writes).toEqual([]);
        expect(h.saveData).not.toHaveBeenCalled();
    });

    it('refuses an unseen changed active preference until the new document has been loaded', async () => {
        const h = await fixture(previous);
        const changed = {...previous, renderBlocks: true, futurePreference: {version: 2}};
        const arrived = JSON.stringify(changed);
        h.replace(arrived);
        await expect(h.ordinary()).rejects.toThrow(/changed/iu);
        expect(h.text()).toBe(arrived);
        expect(h.writes).toEqual([]);
        await h.plugin.onExternalSettingsChange();
        await h.ordinary();
        expect(h.data()).toEqual({...changed, hoverCards: true});
    });

    it('uses current opaque data, including deletions, never a startup copy', async () => {
        const h = await fixture(previous);
        const changed = {...previous, readerFavouriteTag: undefined, futurePreference: {version: 2}};
        h.replace(JSON.stringify(changed));
        await h.ordinary();
        expect(h.data()).not.toHaveProperty('readerFavouriteTag');
        expect(h.data().futurePreference).toEqual({version: 2});
    });

    it('rejects a replacement between read and transform, including changed opaque data', async () => {
        const h = await fixture(previous);
        const next = JSON.stringify({...previous, futurePreference: {arrived: true}});
        h.process.mockImplementationOnce(async (file, transform) => {
            h.replace(next);
            return h.swap(file, transform);
        });
        await expect(h.ordinary()).rejects.toThrow(/changed/iu);
        expect(h.text()).toBe(next);
        expect(h.writes).toEqual([]);
    });

    it('refuses a reformat between read and publication instead of overwriting the newly observed bytes', async () => {
        const h = await fixture(previous);
        const arrived = JSON.stringify(previous);
        h.process.mockImplementationOnce(async (file, transform) => {
            h.replace(arrived);
            return h.swap(file, transform);
        });
        await expect(h.ordinary()).rejects.toThrow(/changed/iu);
        expect(h.text()).toBe(arrived);
        expect(h.writes).toEqual([]);
    });

    it('keeps a concurrently refreshed model from rolling the previous edit back on the next save', async () => {
        const h = await fixture(previous);
        h.process.mockImplementationOnce(async (file, transform) => {
            await h.plugin.onExternalSettingsChange();
            return h.swap(file, transform);
        });
        await h.ordinary();
        expect(h.data().hoverCards).toBe(true);
        expect(h.plugin.settings.hoverCards).toBe(false);
        h.plugin.settings.renderBlocks = true;
        await expect(h.plugin.saveSettings()).rejects.toThrow(/changed/iu);
        expect(h.data()).toEqual({...previous, hoverCards: true});
        expect(h.writes).toHaveLength(1);
    });

    it('blocks an old model delivered after an intervening folder save and ordinary edit', async () => {
        const h = await fixture(previous);
        let captured!: () => void, resume!: () => void;
        const started = new Promise<void>(resolve => {captured = resolve;});
        const wait = new Promise<void>(resolve => {resume = resolve;});
        vi.spyOn(h.plugin, 'loadData').mockImplementationOnce(async () => {
            const model = h.data();
            captured();
            await wait;
            return model;
        });
        const refresh = h.plugin.onExternalSettingsChange();
        await started;
        try {
            expect(await h.folders()).toEqual({kind: 'saved'});
            await h.ordinary();
        } finally {
            resume();
            await refresh;
        }
        expect(h.plugin.settings.hoverCards).toBe(false);
        expect(h.data().hoverCards).toBe(true);
        h.plugin.settings.renderBlocks = true;
        await expect(h.plugin.saveSettings()).rejects.toThrow(/changed/iu);
        expect(h.data()).toEqual({...previous, mediaFolders: selection, hoverCards: true});
        await h.plugin.onExternalSettingsChange();
        h.plugin.settings.renderBlocks = true;
        await h.plugin.saveSettings();
        expect(h.data()).toEqual({...previous, mediaFolders: selection, hoverCards: true, renderBlocks: true});
    });

    it('requires a new confirmed model after a null load of an existing document', async () => {
        const h = await fixture(previous);
        await h.plugin.beginStartupMediaFolderSnapshot()(null);
        const changed = JSON.stringify({...previous, renderBlocks: true});
        h.replace(changed);
        await expect(h.ordinary()).rejects.toThrow(/changed/iu);
        expect(h.text()).toBe(changed);
        expect(h.writes).toEqual([]);
    });

    it('preserves current unrelated edits inside a folder-only callback and refuses a stale selection', async () => {
        const h = await fixture(previous);
        const updated = {...previous, renderBlocks: true, futurePreference: {newer: true}};
        h.process.mockImplementationOnce(async (file, transform) => {
            h.replace(JSON.stringify(updated));
            return h.swap(file, transform);
        });
        expect(await h.folders()).toEqual({kind: 'saved'});
        expect(h.data()).toEqual({...updated, mediaFolders: selection});
        const newer = {version: 1, paths: {book: 'Books'}};
        const foreign = JSON.stringify({...updated, mediaFolders: newer});
        h.replace(foreign);
        expect(await h.folders()).toEqual({kind: 'conflict', current: newer});
        expect(h.text()).toBe(foreign);
        expect(h.writes).toHaveLength(1);
    });

    it('does not recreate a document removed since opening, including on a folder-only save', async () => {
        const h = await fixture(previous);
        h.replace(undefined);
        await expect(h.ordinary()).rejects.toThrow(/changed/iu);
        expect(await h.folders()).toEqual({kind: 'failed'});
        expect(h.saveData).not.toHaveBeenCalled();
        expect(h.text()).toBeUndefined();
    });

    it('refuses ordinary initialization if Sync supplies a document during the absence checks', async () => {
        const h = await fixture(null);
        const arrived = JSON.stringify(previous);
        h.exists.mockImplementationOnce(async () => {h.replace(arrived); return false;});
        await expect(h.ordinary()).rejects.toThrow(/changed/iu);
        expect(h.text()).toBe(arrived);
        expect(h.writes).toEqual([]);
    });

    it('checks a confirmed first save without rolling back a replacement after initialization', async () => {
        const h = await fixture(null);
        const arrived = JSON.stringify(previous);
        h.saveData.mockImplementationOnce(async () => { h.replace(arrived); });
        await expect(h.ordinary()).rejects.toThrow(/changed/iu);
        expect(h.saveData).toHaveBeenCalledOnce();
        expect(h.text()).toBe(arrived);
    });

    it('recognizes replacement after publication and never restores over the newer image', async () => {
        const h = await fixture(previous);
        const arrived = JSON.stringify({...previous, futurePreference: 'latest'});
        h.process.mockImplementationOnce(async (file, transform) => {
            const result = await h.swap(file, transform);
            h.replace(arrived);
            return result;
        });
        await expect(h.ordinary()).rejects.toThrow(/changed/iu);
        expect(h.writes).toHaveLength(1);
        expect(h.text()).toBe(arrived);
    });

    it('serializes ordinary edits without accepting a newer full refresh as the first edit’s preimage', async () => {
        const h = await fixture(previous);
        const first = h.ordinary();
        h.plugin.settings.renderBlocks = true;
        await Promise.all([first, h.plugin.saveSettings()]);
        expect(h.data()).toEqual({...previous, hoverCards: true, renderBlocks: true});
        const arrived = JSON.stringify({...previous, futurePreference: {latest: true}, cacheMinutes: {metadata: 99}});
        h.process.mockImplementationOnce(async (file, transform) => {
            h.replace(arrived);
            await h.plugin.onExternalSettingsChange();
            return h.swap(file, transform);
        });
        await expect(h.ordinary()).rejects.toThrow(/changed/iu);
        expect(h.text()).toBe(arrived);
    });
});

describe('Movie settings across a full external refresh', () => {
    it.each(['read', 'process'])('admits an identical refresh before the Undo %s finishes', async phase => {
        const h = await fixture({futurePreference: opaque}), stock = defaultMovieCustomization(), first = fridayNight();
        const reviewed = movieReviewContext(h.plugin);
        await saveMovieCustomization(h.plugin, stock, first, reviewed);
        const before = h.plugin.settings;
        if (phase === 'read') h.read.mockImplementationOnce(async () => {
            const text = h.text()!;
            await h.plugin.onExternalSettingsChange();
            return text;
        });
        else h.process.mockImplementationOnce(async (file, transform) => {
            await h.plugin.onExternalSettingsChange();
            return h.swap(file, transform);
        });
        await saveMovieCustomization(h.plugin, first, stock, reviewed);
        expect(h.plugin.settings).not.toBe(before);
        expect(h.plugin.settings.movieCustomization).toBeUndefined();
        expect(h.data()).toStrictEqual({futurePreference: opaque});
        expect(h.writes).toHaveLength(2);
        expect(h.process).toHaveBeenCalledTimes(2);
        await h.ordinary();
        expect(h.data().movieCustomization).toBeUndefined();
        expect(h.data().futurePreference).toStrictEqual(opaque);
        await h.plugin.onExternalSettingsChange();
        expect(h.plugin.settings.movieCustomization).toBeUndefined();
    });
});

it.each(['preference', 'layout', 'movie', 'unknown', 'disposal', 'local'])('preserves a real %s conflict during a Movie Undo refresh', async kind => {
    const h = await fixture({futurePreference: opaque}), stock = defaultMovieCustomization(), first = fridayNight();
    const reviewed = movieReviewContext(h.plugin);
    await saveMovieCustomization(h.plugin, stock, first, reviewed);
    const disk = h.data();
    h.process.mockImplementationOnce(async (file, transform) => {
        if (kind === 'preference') disk.hoverCards = !h.plugin.settings.hoverCards;
        if (kind === 'layout') disk.documentTemplates = {movie: {revision: 1, body: 'Changed'}};
        if (kind === 'movie') disk.movieCustomization.labels.Queue = 'Different';
        if (kind === 'unknown') disk.futurePreference = {later: 1};
        if (kind === 'local') h.plugin.settings.hoverCards = !h.plugin.settings.hoverCards;
        if (kind !== 'local' && kind !== 'disposal') h.replace(JSON.stringify(disk));
        await h.plugin.onExternalSettingsChange();
        if (kind === 'disposal') h.plugin.disposed = true;
        return h.swap(file, transform);
    });
    await expect(saveMovieCustomization(h.plugin, first, stock, reviewed)).rejects.toThrow();
    expect(h.data()).toStrictEqual(disk);
    expect(h.writes).toHaveLength(1);
    expect(h.process).toHaveBeenCalledTimes(2);
});

it.each(['lost reply', 'readback change', 'late refresh'])('never resubmits a Movie Undo after a %s', async kind => {
    const h = await fixture({futurePreference: opaque}), stock = defaultMovieCustomization(), first = fridayNight();
    const reviewed = movieReviewContext(h.plugin);
    await saveMovieCustomization(h.plugin, stock, first, reviewed);
    h.process.mockImplementationOnce(async (file, transform) => {
        await h.plugin.onExternalSettingsChange();
        const result = await h.swap(file, transform);
        if (kind === 'lost reply') throw new Error('Lost acknowledgment');
        if (kind === 'readback change') h.replace(JSON.stringify({...h.data(), later: true}));
        if (kind === 'late refresh') await h.plugin.onExternalSettingsChange();
        return result;
    });
    await expect(saveMovieCustomization(h.plugin, first, stock, reviewed)).rejects.toThrow();
    expect(h.data()).toStrictEqual({futurePreference: opaque, ...(kind === 'readback change' ? {later: true} : {})});
    expect(h.writes).toHaveLength(2);
    expect(h.process).toHaveBeenCalledTimes(2);
});

it('does not admit a replaced settings model for other panel edits', async () => {
    const h = await fixture({futurePreference: opaque});
    h.process.mockImplementationOnce(async (file, transform) => {
        await h.plugin.onExternalSettingsChange();
        return h.swap(file, transform);
    });
    const edit = new SettingsEdit(settings => {settings.hoverCards = !settings.hoverCards;});
    await expect(edit.save(h.plugin)).rejects.toThrow(/settings changed/u);
    expect(h.writes).toEqual([]);
    expect(edit.confirmed).toBe(false);
});

it('admits the same snapshot during Movie Save exactly once and allows the next Undo', async () => {
    const h = await fixture({futurePreference: opaque}), stock = defaultMovieCustomization(), first = fridayNight();
    const reviewed = movieReviewContext(h.plugin);
    h.exists.mockImplementationOnce(async () => {
        await h.plugin.onExternalSettingsChange();
        return true;
    });
    await saveMovieCustomization(h.plugin, stock, first, reviewed);
    expect(h.plugin.settings.movieCustomization).toStrictEqual(first);
    expect(h.data().movieCustomization).toStrictEqual(storedMovieCustomization(first));
    await saveMovieCustomization(h.plugin, first, stock, reviewed);
    expect(h.writes).toHaveLength(2);
    expect(h.process).toHaveBeenCalledTimes(2);
    expect(h.data()).toStrictEqual({futurePreference: opaque});
});

describe('the shared customization editor uses one guarded settings write',()=>{
    async function setup(raw:Record<string,unknown>) {
        const h=await fixture(raw),{plugin}=h;
        bindMovieCustomization(plugin.app,()=>plugin.settings.movieCustomization);
        bindMediaCustomization(plugin.app,()=>plugin.settings);
        return {...h,reviewed:mediaReviewContext(plugin)};
    }

    it.each(['Planning','Waiting','Not started'])('keeps a legacy Movie name %s readable during a Book edit',async name=>{
        const c=fridayNight();
        c.labels.Queue=name;
        c.template='{{status.label}}';
        const old=storedMovieCustomization(c);
        const {plugin,data,reviewed}=await setup({movieCustomization:old});
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        expect(previewTitleCustomization(plugin,before.profiles.movie).writing).toBe(name);
        setWidgetPreference(next.options,'book','header.cover',false);
        await saveCustomizationDraft(plugin,before,next,reviewed);
        expect(data().movieCustomization).toEqual(old);
        expect(widgetValue(plugin.app,'book','header.cover')).toBe(false);
        const repaired=structuredClone(next);
        repaired.profiles.movie.labels.Queue='Weekend';
        await saveCustomizationDraft(plugin,next,repaired,reviewed);
        expect(data().movieCustomization.labels.Queue).toBe('Weekend');
        await saveCustomizationDraft(plugin,repaired,next,reviewed);
        expect(data().movieCustomization).toEqual(old);
    });

    it.each(['mediaCustomization','movieCustomization'])('does not sanitize a future %s into a different unreadable document',async key=>{
        for(const future of [{key:'Author',show:true},{template:'My reading token: {{title}}'}]){
            const raw={[key]:{version:2,titles:{book:{future}}}};
            const {ordinary,data,writes}=await fixture(raw);
            await expect(ordinary()).rejects.toThrow();
            expect(data()).toEqual(raw);
            expect(writes).toHaveLength(0);
        }
    });

    it('can keep a future schema over a safe unrelated preference save',async()=>{
        const future={version:8,titles:{game:{futureFeature:'About this game'}}};
        const {ordinary,data}=await fixture({mediaCustomization:future});
        await ordinary();
        expect(data().mediaCustomization).toEqual(future);
    });

    it('saves all four areas and six types, reloads, rejects a stale proposal and restores only its own keys',async()=>{
        const raw={futurePreference:opaque,sorted:{'One.md':['v']},hidden:{'Two.md':['p']},mediaFolders:selection};
        const {plugin,writes,reviewed,data,ordinary}=await setup(raw);
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        expect(before).toEqual(defaultCustomizationDraft());
        Object.assign(next.profiles.movie,fridayNight());
        next.profiles.book.facts=['author','pages'];
        next.profiles.book.template='In {{title}} by {{author | first}}';
        next.profiles.game.template='Playing {{title}} on {{primary_platform}}';
        next.profiles.game.labels['In Progress']='Playing now';
        next.profiles['tv-show'].template='On {{network}}';
        next.profiles['tv-show'].labels.Watching='Ongoing';
        next.profiles['tv-season'].template='{{season}}';
        next.profiles['tv-episode'].template='{{code}}';
        setWidgetPreference(next.options,'all','header.cover',false);
        setWidgetPreference(next.options,'game','header.cover',true);
        setWidgetPreference(next.options,'library','home.log',false);
        const notified=vi.fn();
        watchMediaCustomization(plugin.app,notified);
        await saveCustomizationDraft(plugin,before,next,reviewed);
        expect(writes).toHaveLength(1);
        expect(notified).toHaveBeenCalledTimes(1);
        expect(data()).toMatchObject(raw);
        expect(data().movieCustomization.fields[0].propertyName).toBe('Watched with');
        expect(data().mediaCustomization.titles['tv-episode']).toEqual({template:'{{code}}'});
        await plugin.onExternalSettingsChange();
        expect(notified).toHaveBeenCalledTimes(1);
        expect(customizationDraft(plugin.app)).toEqual(next);
        expect(mediaStatusLabel(plugin.app,'tv-season','Watching')).toBe('Ongoing');
        await expect(saveCustomizationDraft(plugin,before,next,reviewed)).rejects.toThrow();
        expect(writes).toHaveLength(1);
        await ordinary();
        await saveCustomizationDraft(plugin,next,before,reviewed);
        expect(notified).toHaveBeenCalledTimes(2);
        expect(data()).toMatchObject({...raw,hoverCards:false});
        expect(data().mediaCustomization).toBeUndefined();
        expect(data().movieCustomization).toBeUndefined();
    });

    it.each(['ordinary','panel'])('carries Save and Undo into a queued %s preference write',async writer=>{
        const h=await setup({hoverCards:true,futurePreference:opaque}),{plugin,reviewed}=h;
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        next.profiles.book.template='{{title}}';
        for(const [from,to,hoverCards] of [[before,next,false],[next,before,true]] as const) {
            let queued!:Promise<void>;
            h.process.mockImplementationOnce(async (file,transform)=>{
                // Capture the previous settings while the customization is still unconfirmed.
                queued=writer==='ordinary'?h.ordinary():new SettingsEdit(s=>{s.hoverCards=hoverCards;}).save(plugin);
                return h.swap(file,transform);
            });
            await saveCustomizationDraft(plugin,from,to,reviewed);
            await queued;
            expect(h.writes).toHaveLength(to===next?2:4);
            expect(h.data()).toMatchObject({hoverCards,futurePreference:opaque});
            expect(h.data().mediaCustomization?.titles.book.template).toBe(to===next?'{{title}}':undefined);
            await plugin.onExternalSettingsChange();
            expect(plugin.settings.hoverCards).toBe(hoverCards);
            expect(customizationDraft(plugin.app)).toEqual(to);
        }
    });

    it('refuses a competing queued draft based on the same Book template',async()=>{
        const h=await setup({}),{plugin,reviewed}=h;
        const before=customizationDraft(plugin.app),next=structuredClone(before),other=structuredClone(before);
        next.profiles.book.template='{{title}}';
        other.profiles.book.template='Reading {{title}}';
        let queued!:Promise<void>;
        h.process.mockImplementationOnce(async (file,transform)=>{
            queued=saveCustomizationDraft(plugin,before,other,reviewed);
            return h.swap(file,transform);
        });
        await saveCustomizationDraft(plugin,before,next,reviewed);
        await expect(queued).rejects.toThrow(/settings changed/u);
        expect(h.writes).toHaveLength(1);
        expect(h.data().mediaCustomization.titles.book.template).toBe('{{title}}');
        expect(customizationDraft(plugin.app)).toEqual(next);
    });

    it('checks live review context again while the first save is pending',async()=>{
        const h=await setup({}),{plugin,reviewed}=h;
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        next.profiles.book.template='{{title}}';
        h.exists.mockImplementationOnce(async ()=>{
            plugin.settings.markdownOnlyNewNotes=!plugin.settings.markdownOnlyNewNotes;
            return true;
        });
        await expect(saveCustomizationDraft(plugin,before,next,reviewed)).rejects.toThrow(/settings changed/u);
        expect(h.writes).toHaveLength(0);
    });

    it('refuses Undo if the live model diverges before the queued write',async()=>{
        const {plugin,writes,reviewed,data}=await setup({});
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        next.profiles.book.template='{{title}}';
        await saveCustomizationDraft(plugin,before,next,reviewed);
        const old=data();
        plugin.settings.mediaCustomization!.titles!.book!.template='Other';
        await expect(saveCustomizationDraft(plugin,next,before,reviewed)).rejects.toThrow();
        expect(writes).toHaveLength(1);
        expect(data()).toEqual(old);
    });

    it('does not publish any kind if another layout changed or one example cannot be written',async()=>{
        const {plugin,reviewed,writes}=await setup({});
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        next.profiles.book.template='{{title}}';
        next.profiles['tv-episode'].template='{{not_a_field}}';
        await expect(saveCustomizationDraft(plugin,before,next,reviewed)).rejects.toThrow();
        next.profiles['tv-episode'].template='{{code}}';
        plugin.settings.markdownOnlyNewNotes=!plugin.settings.markdownOnlyNewNotes;
        await expect(saveCustomizationDraft(plugin,before,next,reviewed)).rejects.toThrow();
        expect(writes).toHaveLength(0);
    });
});
