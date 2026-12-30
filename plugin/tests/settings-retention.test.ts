import {addStatusLabels} from '../src/movie-add-fields';
import {SettingsEdit} from '../src/settings-edit';
import {bindMediaCustomization,customizationDraft,defaultCustomizationDraft,mediaStatusLabel,watchMediaCustomization} from '../src/media-customization';
import {mediaReviewContext,saveCustomizationDraft} from '../src/media-custom-actions';
import {setWidgetPreference,widgetValue} from '../src/widget-settings';
import {bindMovieCustomization,defaultMovieCustomization,storedMovieCustomization} from '../src/movie-customization';
import {capturePreset} from '../src/customization-presets';
import type {DataAdapter} from 'obsidian';
import {describe, expect, it, vi} from 'vitest';
import LibraryPlugin from '../src/main';
import {DEFAULT_SETTINGS} from '../src/settings';
import {normalizeSettings, persistedSettings} from '../src/settings-model';
import {createMockApp, TFolder} from './obsidian-mock';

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

const fridayNight = () => {
    const movie = defaultMovieCustomization();
    movie.fields.push({id: 'watched_with', key: 'Watched with', type: 'text', ask: true, show: true});
    movie.labels.Queue = 'Up next';
    movie.widgets.stills = false;
    return movie;
};

describe('the shared customization editor uses one guarded settings write',()=>{
    async function setup(raw:Record<string,unknown>) {
        const h=await fixture(raw),{plugin}=h;
        bindMovieCustomization(plugin.app,()=>plugin.settings.movieCustomization);
        bindMediaCustomization(plugin.app,()=>plugin.settings);
        return {...h,reviewed:mediaReviewContext(plugin)};
    }

    it.each([null,{}])('initializes from %j, reloads and restores absent customization keys',async raw=>{
        const h=await fixture(raw),{plugin}=h;
        bindMediaCustomization(plugin.app,()=>plugin.settings);
        const before=customizationDraft(plugin.app),next=structuredClone(before),reviewed=mediaReviewContext(plugin);
        next.profiles.book.facts=['pages'];
        await saveCustomizationDraft(plugin,before,next,reviewed);
        await plugin.onExternalSettingsChange();
        expect(customizationDraft(plugin.app)).toEqual(next);
        await saveCustomizationDraft(plugin,next,before,reviewed);
        expect(h.data()).toEqual(raw??{mediaFolders:{version:1}});
    });

    it.each(['Planning','Waiting','Not started'])('keeps a legacy Movie name %s readable during a Book edit',async name=>{
        const c=fridayNight();
        c.labels.Queue=name;
        const old=storedMovieCustomization(c);
        const {plugin,data,reviewed}=await setup({movieCustomization:old});
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        expect(mediaStatusLabel(plugin.app,'movie','Queue')).toBe(name);
        setWidgetPreference(next.options,'book','header.cover',false);
        await saveCustomizationDraft(plugin,before,next,reviewed);
        expect(data().movieCustomization).toEqual(old);
        expect(widgetValue(plugin.app,'book','header.cover')).toBe(false);
        const repaired=structuredClone(next);
        repaired.profiles.movie.labels.Queue='Weekend';
        await saveCustomizationDraft(plugin,next,repaired,reviewed);
        expect(data().movieCustomization.labels.Queue).toBe('Weekend');
        await saveCustomizationDraft(plugin,repaired,next,reviewed,undefined,undefined,next);
        expect(data().movieCustomization).toEqual(old);
    });

    it.each(['mediaCustomization','movieCustomization','customizationPresets'])('does not sanitize a future %s into a different unreadable document',async key=>{
        for(const future of [{key:'Author',show:true},{label:'token: example'}]){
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

    it('saves all three areas and six types, reloads, rejects a stale proposal and restores only its own keys',async()=>{
        const raw={futurePreference:opaque,sorted:{'One.md':['v']},hidden:{'Two.md':['p']},mediaFolders:selection};
        const {plugin,writes,reviewed,data,ordinary}=await setup(raw);
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        expect(before).toEqual(defaultCustomizationDraft());
        Object.assign(next.profiles.movie,fridayNight());
        next.profiles.book.facts=['author','pages'];
        next.profiles.game.labels['In Progress']='Playing now';
        next.profiles['tv-show'].labels.Watching='Ongoing';
        next.devices={mobile:{movie:{playlist:false}}};
        next.profiles['tv-episode'].facts=['code'];
        setWidgetPreference(next.options,'all','header.cover',false);
        setWidgetPreference(next.options,'game','header.cover',true);
        setWidgetPreference(next.options,'library','home.log',false);
        next.shelf={version:1,items:[{name:'Test',id:crypto.randomUUID(),image:capturePreset(next)}]};
        const notified=vi.fn();
        watchMediaCustomization(plugin.app,notified);
        await saveCustomizationDraft(plugin,before,next,reviewed);
        expect(writes).toHaveLength(1);
        expect(notified).toHaveBeenCalledTimes(1);
        expect(data()).toMatchObject(raw);
        expect(data().movieCustomization.fields[0].propertyName).toBe('Watched with');
        expect(data().mediaCustomization.titles['tv-episode']).toEqual({facts:['code']});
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
        expect(data().customizationPresets).toBeUndefined();
        expect(data().mediaCustomization).toBeUndefined();
        expect(data().movieCustomization).toBeUndefined();
    });

    it.each(['ordinary','panel'])('carries Save and Undo into a queued %s preference write',async writer=>{
        const h=await setup({hoverCards:true,futurePreference:opaque}),{plugin,reviewed}=h;
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        next.profiles.book.facts=['author'];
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
            expect(h.data().mediaCustomization?.titles.book.facts).toEqual(to===next?['author']:undefined);
            await plugin.onExternalSettingsChange();
            expect(plugin.settings.hoverCards).toBe(hoverCards);
            expect(customizationDraft(plugin.app)).toEqual(to);
        }
    });

    it('refuses a competing queued draft based on the same Book settings',async()=>{
        const h=await setup({}),{plugin,reviewed}=h;
        const before=customizationDraft(plugin.app),next=structuredClone(before),other=structuredClone(before);
        next.profiles.book.facts=['author'];
        other.profiles.book.facts=['pages'];
        let queued!:Promise<void>;
        h.process.mockImplementationOnce(async (file,transform)=>{
            queued=saveCustomizationDraft(plugin,before,other,reviewed);
            return h.swap(file,transform);
        });
        await saveCustomizationDraft(plugin,before,next,reviewed);
        await expect(queued).rejects.toThrow(/settings changed/u);
        expect(h.writes).toHaveLength(1);
        expect(h.data().mediaCustomization.titles.book.facts).toEqual(['author']);
        expect(customizationDraft(plugin.app)).toEqual(next);
    });

    it('checks live review context again while the first save is pending',async()=>{
        const h=await setup({}),{plugin,reviewed}=h;
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        next.profiles.book.facts=['author'];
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
        next.profiles.book.facts=['author'];
        await saveCustomizationDraft(plugin,before,next,reviewed);
        const old=data();
        plugin.settings.mediaCustomization!.titles!.book!.facts=['pages'];
        await expect(saveCustomizationDraft(plugin,next,before,reviewed)).rejects.toThrow();
        expect(writes).toHaveLength(1);
        expect(data()).toEqual(old);
    });

    it('does not publish any kind if another layout changed or one field is invalid',async()=>{
        const {plugin,reviewed,writes}=await setup({});
        const before=customizationDraft(plugin.app),next=structuredClone(before);
        next.profiles.book.facts=['author'];
        next.profiles['tv-episode'].facts=['bogus'];
        await expect(saveCustomizationDraft(plugin,before,next,reviewed)).rejects.toThrow();
        next.profiles['tv-episode'].facts=['code'];
        plugin.settings.markdownOnlyNewNotes=!plugin.settings.markdownOnlyNewNotes;
        await expect(saveCustomizationDraft(plugin,before,next,reviewed)).rejects.toThrow();
        expect(writes).toHaveLength(0);
    });

    describe('customization readback across a host refresh',()=>{
        async function session(withLabels=false) {
            const h=await setup({futurePreference:opaque,hoverCards:false}),{plugin,reviewed}=h;
            const stock=customizationDraft(plugin.app),first=structuredClone(stock);
            first.profiles.book.facts=['author'];
            if(withLabels) first.profiles.book.labels.Reading='Open now';
            await saveCustomizationDraft(plugin,stock,first,reviewed);
            await plugin.onExternalSettingsChange();
            const before=h.text(),saved=customizationDraft(plugin.app),edited=structuredClone(saved);
            edited.profiles.book.facts=['pages'];
            if(withLabels) edited.profiles.book.labels.Reading='In hand';
            const save=()=>saveCustomizationDraft(plugin,saved,edited,reviewed,undefined,active);
            const undo=()=>{
                const target=structuredClone(saved);
                return saveCustomizationDraft(plugin,edited,target,reviewed,undefined,active,target);
            };
            return {...h,before,saved,edited,save,undo};
        }

        it.each(['prior Save before Undo','Save','Undo'])('accepts a completed, exact %s echo',async phase=>{
            const h=await session(),{plugin}=h;
            if(phase!=='Save') await h.save();
            const original=plugin.settings;
            h.process.mockImplementationOnce(async(file,transform)=>{
                if(phase==='prior Save before Undo') await plugin.onExternalSettingsChange();
                const result=await h.swap(file,transform);
                if(phase!=='prior Save before Undo') await plugin.onExternalSettingsChange();
                return result;
            });
            const result=phase==='Save'?h.save():h.undo();
            await expect(result).resolves.toBeUndefined();
            expect(plugin.settings).not.toBe(original);
            expect(customizationDraft(plugin.app)).toEqual(phase==='Save'?h.edited:h.saved);
            if(phase==='Save') await h.undo();
            expect(h.text()).toBe(h.before);
            expect(h.data()).toMatchObject({futurePreference:opaque,hoverCards:false});
            expect(h.writes).toHaveLength(3);
            await plugin.onExternalSettingsChange();
            expect(customizationDraft(plugin.app)).toEqual(h.saved);
        });

        it.each(['Save','Undo'])('accepts one exact %s echo during adapter readback',async phase=>{
            const h=await session(),{plugin}=h;
            if(phase==='Undo') await h.save();
            const notified=vi.fn();
            watchMediaCustomization(plugin.app,notified);
            h.process.mockImplementationOnce(async(file,transform)=>{
                const text=await h.swap(file,transform);
                h.read.mockImplementationOnce(async()=>{
                    await plugin.onExternalSettingsChange();
                    return h.text()!;
                });
                return text;
            });
            await (phase==='Save'?h.save():h.undo());
            const draft=phase==='Save'?h.edited:h.saved;
            expect(customizationDraft(plugin.app)).toEqual(draft);
            if(phase==='Undo') expect(h.text()).toBe(h.before);
            const offered=h.text();
            // An ordinary writer after edit cleanup still cannot publish stale roots.
            plugin.settings.mediaCustomization!.titles!.book!.facts=phase==='Save'?['author']:['pages'];
            await expect(h.ordinary()).rejects.toThrow(/settings changed/iu);
            expect(h.text()).toBe(offered);
            await plugin.onExternalSettingsChange();
            expect(customizationDraft(plugin.app)).toEqual(draft);
            expect(notified).toHaveBeenCalledTimes(1);
            expect(h.writes).toHaveLength(phase==='Save'?2:3);
        });

        it.each([
            ['Save','before'],['Undo','before'],['Save','after'],['Undo','after'],
        ])('protects %s from an ordinary write queued %s model replacement',async (phase,timing)=>{
            const h=await session(),{plugin}=h;
            if(phase==='Undo') await h.save();
            let queued!:Promise<void>;
            h.process.mockImplementationOnce(async(file,transform)=>{
                const text=await h.swap(file,transform);
                if(timing==='before') queued=h.ordinary();
                await plugin.onExternalSettingsChange();
                if(timing==='after') queued=h.ordinary();
                return text;
            });
            // The ordinary call mutates either the original or replacement model.
            await expect(phase==='Save'?h.save():h.undo()).rejects.toThrow(/settings changed|confirm the save/u);
            if(timing==='before') await expect(queued).rejects.toThrow(/settings changed/iu);
            else await expect(queued).resolves.toBeUndefined();
            const index=phase==='Save'?1:2;
            const expected=JSON.parse(h.before!);
            expected.mediaCustomization.titles.book.facts=phase==='Save'?['pages']:['author'];
            expect(JSON.parse(h.writes[index])).toStrictEqual(expected);
            expect(h.writes).toHaveLength(index+(timing==='after'?2:1));
            expect(h.data()).toStrictEqual({...expected,hoverCards:timing==='after'});
            await plugin.onExternalSettingsChange();
            expect(customizationDraft(plugin.app)).toEqual(phase==='Save'?h.edited:h.saved);
            expect(plugin.settings.hoverCards).toBe(timing==='after');
        });

        const unconfirmed='Library couldn’t confirm the save. Keep a copy of your draft and reopen Customize Library to check.';
        it.each([
            ['late load','exact'],['late load','external'],['late load','failed'],
            ['prior admission','exact'],['exact admission','exact'],['opaque admission','exact'],
            ['exact admission','external'],['opaque admission','failed'],['failed load','exact'],
        ])('refuses Undo crossing a %s and checks %s recovery',async (phase,recovery)=>{
            const h=await session(),{plugin}=h;
            await h.save();
            const old=plugin.settings,take=vi.spyOn(SettingsEdit,'take');
            const disk=JSON.parse(h.before!),expected=structuredClone(h.saved);
            const recover=vi.fn(async()=>{
                if(recovery==='failed') throw Error('Recovery unavailable');
                if(recovery==='external') {
                    expected.profiles.book.facts=['author','pages'];
                    disk.mediaCustomization.titles.book.facts=expected.profiles.book.facts;
                    h.replace(JSON.stringify(disk));
                }
                return h.data();
            });
            const load=vi.spyOn(plugin,'loadData');
            let pause!:()=>void,resume!:()=>void,refresh:Promise<void>|undefined;
            const paused=new Promise<void>(resolve=>{pause=resolve;});
            const wait=new Promise<void>(resolve=>{resume=resolve;});
            // Hold only the first refresh. Recovery must be free to publish a fresh model.
            async function beginRefresh() {
                const snapshot=h.data();
                if(phase==='opaque admission') snapshot.extra=opaque;
                if(phase==='late load') {
                    load.mockImplementationOnce(async()=>{pause();await wait;return snapshot;});
                } else {
                    const storage=plugin['mediaFolderSettings'],apply=storage.applySnapshot.bind(storage);
                    vi.spyOn(storage,'applySnapshot').mockImplementationOnce(async(token,saved)=>{
                        await apply(token,saved);
                        pause();
                        await wait;
                    });
                    load.mockResolvedValueOnce(snapshot);
                }
                load.mockImplementationOnce(recover);
                refresh=plugin.onExternalSettingsChange();
                await Promise.race([paused,refresh]);
            }
            if(phase==='late load'||phase==='prior admission') await beginRefresh();
            else h.process.mockImplementationOnce(async(file,transform)=>{
                const text=await h.swap(file,transform);
                h.read.mockImplementationOnce(async()=>{
                    if(phase==='failed load') {
                        load.mockRejectedValueOnce(Error('Unavailable')).mockImplementationOnce(recover);
                        await expect(plugin.onExternalSettingsChange()).rejects.toThrow('Unavailable');
                    } else await beginRefresh();
                    return text;
                });
                return text;
            });
            try {await expect(h.undo()).rejects.toThrow(unconfirmed);}
            finally {resume();await refresh;}
            expect(take.mock.results[0].value).toMatchObject({confirmed:false,confirmedByReload:false});
            expect(recover).toHaveBeenCalledOnce();
            expect(h.writes).toHaveLength(3);
            expect(h.writes[2]).toBe(h.before);
            expect(h.data()).toStrictEqual(disk);
            if(recovery==='failed') {
                expect(plugin.settings).toBe(old);
                expect(customizationDraft(plugin.app)).toEqual(h.edited);
                await expect(h.ordinary()).rejects.toThrow(/settings changed/iu);
            } else {
                expect(plugin.settings).not.toBe(old);
                expect(customizationDraft(plugin.app)).toEqual(expected);
            }
            expect(h.process).toHaveBeenCalledTimes(3);
            await plugin.onExternalSettingsChange();
            expect(customizationDraft(plugin.app)).toEqual(expected);
            expect(h.data()).toStrictEqual(disk);
        });

        it.each(['exact','external','failed','local edit'])('handles a completed older load during Undo with %s recovery',async phase=>{
            const h=await session(true),{plugin}=h;
            await h.save();
            const addLabel=()=>addStatusLabels(plugin.app,'book')?.label('Reading');
            const take=vi.spyOn(SettingsEdit,'take'),expected=structuredClone(h.saved),disk=JSON.parse(h.before!);
            if(phase==='external') {
                expected.profiles.book.labels.Reading='On my desk';
                disk.mediaCustomization.titles.book.labels.Reading='On my desk';
            }
            let captured!:()=>void,resume!:()=>void;
            const started=new Promise<void>(resolve=>{captured=resolve;});
            const wait=new Promise<void>(resolve=>{resume=resolve;});
            const load=vi.spyOn(plugin,'loadData').mockImplementationOnce(async()=>{
                const saved=h.data();
                captured();
                await wait;
                return saved;
            }).mockImplementationOnce(async()=>{
                if(phase==='failed') throw Error('Recovery unavailable');
                if(phase==='external') h.replace(JSON.stringify(disk));
                return h.data();
            });
            const refresh=plugin.onExternalSettingsChange();
            await Promise.race([started,refresh]);
            let published,priorLabel;
            h.process.mockImplementationOnce(async(file,transform)=>{
                const result=await h.swap(file,transform);
                resume();
                await refresh;
                published=customizationDraft(plugin.app);
                priorLabel=addLabel();
                if(phase==='local edit') plugin.settings.hoverCards=true;
                return result;
            });
            try {await expect.soft(h.undo()).rejects.toThrow(phase==='local edit'?/settings changed/u:unconfirmed);}
            finally {resume();await refresh;}
            expect(published).toEqual(h.edited);
            expect(priorLabel).toBe('In hand');
            expect(take.mock.results[0].value).toMatchObject({confirmed:false,confirmedByReload:false});
            expect.soft(load).toHaveBeenCalledTimes(phase==='local edit'?1:2);
            expect(h.process).toHaveBeenCalledTimes(3);
            expect(h.writes).toHaveLength(3);
            expect(h.writes[2]).toBe(h.before);
            expect.soft(h.data()).toStrictEqual(disk);
            const live=phase==='failed'||phase==='local edit'?h.edited:expected;
            expect.soft(customizationDraft(plugin.app)).toEqual(live);
            expect(addLabel()).toBe(live.profiles.book.labels.Reading);
            if(phase==='local edit') {
                expect(plugin.settings.hoverCards).toBe(true);
                return;
            }
            if(phase==='failed') {
                await expect(h.ordinary()).rejects.toThrow(/settings changed/iu);
                expect(h.process).toHaveBeenCalledTimes(3);
                expect(h.text()).toBe(h.before);
            }
            await plugin.onExternalSettingsChange();
            expect(customizationDraft(plugin.app)).toEqual(expected);
            expect(addLabel()).toBe(expected.profiles.book.labels.Reading);
            expect(h.data()).toStrictEqual(disk);
        });

        it.each(['other preference','lost reply','changed readback','local edit','opaque mismatch','superseded echo','failed refresh'])('refuses Undo with %s',async phase=>{
            const h=await session(),{plugin}=h;
            await h.save();
            h.process.mockImplementationOnce(async(file,transform)=>{
                const result=await h.swap(file,transform);
                if(phase==='opaque mismatch') vi.spyOn(plugin,'loadData').mockResolvedValueOnce({...h.data(),futurePreference:null});
                if(phase==='other preference') h.replace(JSON.stringify({...h.data(),hoverCards:true}));
                await plugin.onExternalSettingsChange();
                if(phase==='superseded echo') await plugin.onExternalSettingsChange();
                if(phase==='failed refresh') {
                    vi.spyOn(plugin,'loadData').mockRejectedValueOnce(Error('Unavailable'));
                    await expect(plugin.onExternalSettingsChange()).rejects.toThrow('Unavailable');
                }
                if(phase==='lost reply') throw Error('Interrupted after write');
                if(phase==='changed readback') h.replace(JSON.stringify({...h.data(),extension:opaque}));
                if(phase==='local edit') plugin.settings.hoverCards=true;
                return result;
            });
            await expect(h.undo()).rejects.toThrow(/settings changed|confirm the save/u);
            expect(h.process).toHaveBeenCalledTimes(3);
            expect(h.writes).toHaveLength(3);
            expect(h.data()).toStrictEqual({...JSON.parse(h.before!),hoverCards:phase==='other preference',
                ...phase==='changed readback'?{extension:opaque}:{}});
        });
    });
});
