import {mountDashboardView, type DashboardDeps} from '../src/dashboard-views';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {Component, TFile} from 'obsidian';
import {Component as Scope, createMockApp, installObsidianDom, Notice, TFile as File} from './obsidian-mock';
import {mediaDef} from '../src/dashboard-media';
import {builderOutput, renderLibraryLens} from '../src/library-lens';
import {schema} from '../src/media-lens-schemas';
import {SavedViews} from '../src/saved-views';
import type LibraryPlugin from '../src/main';

const openPlaylist = vi.hoisted(() => vi.fn<typeof import('../src/search-playlist-sheet').openSearchPlaylist>());
vi.mock('../src/search-playlist-sheet', () => ({openSearchPlaylist: openPlaylist}));
vi.mock('../src/dashboard-hub', () => ({beginFolio: (root: HTMLElement) => root.createDiv()}));
vi.mock('../src/title-history-data', () => ({captureHistory: () => ({active: () => true})}));
vi.mock('../src/mobile-sheet', () => ({
    MobileSuggestModal: class {},
    MobileModal: class {
        modalEl = document.body.createDiv('modal');
        contentEl = this.modalEl.createDiv('modal-content');
        constructor(public app: unknown) {}
        setTitle() {}
    },
}));
vi.mock('../src/saved-lenses', () => ({
    LENS_STORE: 'synthetic.json',
    savedStore: (app: {store: unknown}) => app.store,
}));

beforeEach(() => {
    installObsidianDom();
    Notice.shown.length = 0;
    openPlaylist.mockClear();
});
afterEach(() => {document.body.replaceChildren();});

function row(title: string, credited = false) {
    return {file: new File('Library/Movies/' + title + '.md') as unknown as TFile, title, year: undefined,
        frontmatter: {Title: title}, bodyCredits: credited ? [{role: 'Starring' as const, name: 'Rivera'}] : []};
}

it('starts Movie credits on text only and refreshes the same input and selection on settlement', () => {
    const scope = new Scope(), root = document.body.createDiv('is-mobile');
    const ensureCredits = vi.fn();
    let refresh!: () => void;
    let pending = true;
    const rows = [row('Weekend')];
    const picker = renderLibraryLens(root, new File('Find.md') as unknown as TFile, mediaDef('movie'), {}, {
        app: createMockApp().app, scope: scope as unknown as Component, rows: () => rows, cover: () => '', runtimeText: String,
        premise: async () => '', saved: {list: () => [], save: vi.fn(), remove: vi.fn()}, opened: vi.fn(),
        ensureCredits, creditsPending: () => pending, watchRows: fn => {refresh = fn;},
    });
    try {
        picker.setLens({text: '', tokens: [{key: 'runtime', op: '<', value: 90, negate: false}]});
        expect(ensureCredits).not.toHaveBeenCalled();
        picker.setLens({text: '', tokens: []});
        const input = picker.input;
        input.value = 'Rivera';
        input.dispatchEvent(new Event('input'));
        expect(ensureCredits).toHaveBeenCalledOnce();
        expect(root.textContent).toContain('Still indexing');
        expect(picker.items).toHaveLength(0);
        input.setSelectionRange(1, 4);
        rows[0] = row('Weekend', true);
        pending = false;
        refresh();
        expect(picker.items).toEqual(rows);
        expect(root.textContent).not.toContain('Still indexing');
        expect(picker.input).toBe(input);
        expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['Rivera', 1, 4]);
    } finally {scope.unload();}
});

it('holds a saved text playlist until the full query settles and rechecks the live results', async () => {
    const queries = [{name: 'Shelf', lens: 'Rivera', at: '1'}];
    const rows = [row('Rivera Lake'), row('Weekend')];
    const subscribe = () => () => undefined;
    const events = {on: () => ({}), offref: () => undefined};
    const ensureSearchCredits = vi.fn();
    let pending = true, changed!: () => void;
    const plugin = {
        app: {
            vault: {...events, getMarkdownFiles: () => []}, metadataCache: events,
            store: {available: true, ready: async () => undefined, subscribe,
                for: (key: string) => ({list: () => key === 'movie-add:local' ? queries : []})},
        },
        playlistActivity: () => () => true,
        readMediaFolderRevision: () => ({revision: 1}), watchMediaFolderRevision: subscribe,
        index: {rows: () => rows, watchRowList: () => () => false, isReady: true, scopedFolderPath: () => undefined,
            on: (_event: string, fn: () => void) => {changed = fn; return () => undefined;},
            ensureSearchCredits, isSearchCreditsPending: () => pending, isMediaPending: () => false},
    } as unknown as LibraryPlugin;
    const sheet = new SavedViews(plugin, () => true, () => undefined);
    const root = sheet.modalEl;
    const create = () => [...root.querySelectorAll('button')].find(item => item.textContent?.includes('Create playlist…'))!.click();
    try {
        sheet.onOpen();
        await vi.waitFor(() => expect(root.querySelector('.saved-query')).toBeTruthy());
        expect(ensureSearchCredits).not.toHaveBeenCalled();
        root.querySelector<HTMLButtonElement>('.saved-query')!.click();
        await vi.waitFor(() => expect(root.querySelectorAll('.saved-title')).toHaveLength(1));
        expect(ensureSearchCredits).toHaveBeenCalledWith('movie');
        expect(root.textContent).toContain('Results may be incomplete');
        create();
        expect(Notice.shown.at(-1)?.message).toContain('Wait for indexing');
        expect(openPlaylist).not.toHaveBeenCalled();
        rows[1] = row('Weekend', true);
        pending = false;
        changed();
        await vi.waitFor(() => expect(root.querySelectorAll('.saved-title')).toHaveLength(2));
        expect(queries[0].lens).toBe('Rivera');
        create();
        await vi.waitFor(() => expect(openPlaylist).toHaveBeenCalledOnce());
        const source = openPlaylist.mock.calls[0][0];
        expect(new Set(source.files)).toEqual(new Set(rows.map(item => item.file)));
        rows[1].bodyCredits = [];
        expect(source.current()).toBe(false);
    } finally {sheet.onClose();}
});

it.each(['movie', 'tv', 'book', 'game'] as const)('explains the Base text limit only when applicable for %s', medium => {
    const output = (text: string) => builderOutput(mediaDef(medium), {text, tokens: []}, schema(medium),
        {layout: 'table', limit: 10, name: 'Shelf'}, (_key, value) => value);
    expect(output('Rivera').baseWarning?.includes('Credits section')).toBe(medium === 'movie' || medium === 'tv');
    expect(output('').baseWarning).not.toContain('Credits section');
});

it('requests credits for embedded TV text, excluding idle, facet-only, unsupported and unavailable widgets', async () => {
    const {app} = createMockApp();
    const ensureSearchCredits = vi.fn();
    const scope = new Scope();
    let unavailable = false;
    const deps = {app, api: {}, index: {
        ready: Promise.resolve(), on: () => () => undefined, rows: () => [], ensureSearchCredits, isSearchCreditsPending: () => true,
        scopedFolderPath: () => unavailable ? null : undefined,
    }} as unknown as DashboardDeps;
    const draw = async (medium: string, lens: string) => {
        const root = document.body.createDiv();
        await mountDashboardView(root, new File('Find.md') as unknown as TFile, 'media-lens',
            {medium, lens}, scope as unknown as Component, deps);
        return root.textContent;
    };
    try {
        await draw('movie', '');
        await draw('movie', 'runtime:<90');
        await draw('book', 'Rivera');
        await draw('unsupported', 'Rivera');
        unavailable = true;
        await draw('tv', 'Rivera');
        expect(ensureSearchCredits).not.toHaveBeenCalled();
        unavailable = false;
        expect(await draw('tv', 'Rivera')).toContain('Indexing');
        expect(ensureSearchCredits).toHaveBeenCalledExactlyOnceWith('tv');
    } finally {scope.unload();}
});
