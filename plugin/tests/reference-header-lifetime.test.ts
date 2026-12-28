import {afterEach, expect, it, vi} from 'vitest';
import {registerPageChrome} from '../src/plugin-page-chrome';
import {undoNotice} from '../src/production-edits';
import {wikipediaRequest} from '../src/wikipedia-request';
import {MarkdownView, Notice, Plugin, createMockApp, installObsidianDom} from './obsidian-mock';

const actions = new Map<string, () => void>();
const opened = vi.fn();
vi.mock('../src/wikipedia-request', () => ({wikipediaRequest: vi.fn()}));
vi.mock('../src/production-edits', async original => ({...await original<object>(), undoNotice: vi.fn()}));
vi.mock('obsidian', async original => {
    const actual = await original<typeof import('./obsidian-mock')>();
    class Item {
        title = '';
        setTitle(title: string) {this.title = title; return this;}
        setIcon() {return this;}
        setWarning() {return this;}
        onClick(run: () => void) {actions.set(this.title, run); return this;}
    }
    class Menu {
        addItem(configure: (item: Item) => void) {configure(new Item()); return this;}
        addSeparator() {return this;}
        showAtPosition() {}
    }
    class SuggestModal extends actual.SuggestModal<unknown> {
        constructor(public app: unknown) {super();}
        open() {opened(this);}
    }
    return {...actual, Menu, SuggestModal};
});

const original = '\uFEFF---\r\nType: person\r\nCustom: "keep" # as written\r\n---\r\n## Notes\r\nMy prose\r\n';
const summary = {title: 'Rowan North', description: 'Writer', extract: 'A profile.'};
const wiki = vi.mocked(wikipediaRequest);
const tick = () => new Promise<void>(resolve => window.setTimeout(resolve, 0));
function deferred() {
    let release!: () => void;
    const pending = new Promise<void>(resolve => {release = resolve;});
    return {pending, release};
}
let cleanup: () => void;
afterEach(() => {
    cleanup?.();
    actions.clear();
    Notice.shown.length = 0;
    document.body.replaceChildren();
    vi.clearAllMocks();
    wiki.mockReset();
});

async function page() {
    installObsidianDom();
    const mock = createMockApp(), file = mock.addFile('Library/People/Rowan North.md', original);
    const containerEl = document.body.createDiv();
    containerEl.createDiv({cls: 'markdown-reading-view'}).createDiv({cls: 'markdown-preview-sizer'}).createDiv({cls: 'mod-header'});
    const view = Object.assign(new MarkdownView(), {containerEl, file, getMode: () => 'preview'});
    const leaf = {view};
    Object.assign(mock.raw.workspace, {getLeavesOfType: () => [leaf], onLayoutReady: () => {}});
    Object.assign(mock.raw.metadataCache, {on: mock.raw.vault.on, resolvedLinks: {}, getFileCache: () => ({frontmatter: {Type: 'person'}})});
    Object.assign(mock.raw.vault, {getAllFolders: () => [], getFolderByPath: () => null});
    let generation = 1;
    const tmdb = {searchPeople: vi.fn(async () => [{id: 7}]), person: vi.fn(async () => ({id: 7, combined_credits: {cast: [], crew: []}}))};
    const plugin = Object.assign(new Plugin(mock.app), {
        settings: {productionHeader: true}, runtimeReady: true, disposed: false, api: {providers: {tmdb}},
        headerDeps: () => ({images: {display: () => null}, actions: {deleteNote: vi.fn()}}),
        watchMediaFolderRevision: () => () => {}, readMediaFolderRevision: () => ({revision: 1, selection: {version: 1, paths: {}}}),
        playlistActivity: () => {
            const session = generation;
            return () => !plugin.disposed && session === generation;
        },
    });
    Object.assign(mock.raw, {plugins: {getPlugin: () => plugin}});
    const {autoHeader} = registerPageChrome(plugin as never);
    cleanup = () => plugin.unload();
    await autoHeader.refresh();
    await tick();
    const more = containerEl.querySelector<HTMLButtonElement>('.library-header-more')!;
    expect(more.textContent).toBe('Page actions');
    more.click();
    wiki.mockResolvedValue(summary);
    const leave = () => {view.file = mock.addFile('Other.md', 'Other');};
    const start = (action: string) => {
        actions.get(action)!();
        if (action === 'Also known as…') opened.mock.calls[0][0].onChooseSuggestion('R. North');
    };
    return {...mock, file, view, tmdb, plugin, leave, start, retire: () => autoHeader.unload(), restart: () => {generation++;}};
}

it.each(['leave', 'retire', 'restart'] as const)('refuses a delayed Wikipedia match after %s', async event => {
    const h = await page(), wait = deferred();
    wiki.mockImplementationOnce(async () => {await wait.pending; return summary;});
    h.start('Add from Wikipedia');
    await tick();
    expect(wiki).toHaveBeenCalledOnce();
    h[event]();
    wait.release();
    await tick();
    expect(h.writes).toHaveLength(0);
    expect(wiki).toHaveBeenCalledOnce();
    expect(h.texts.get(h.file.path)).toBe(original);
    expect(undoNotice).not.toHaveBeenCalled();
});

it('rejects a held alias picker once the original header is unloaded', async () => {
    const h = await page();
    actions.get('Also known as…')!();
    h.retire();
    opened.mock.calls[0][0].onChooseSuggestion('R. North');
    await tick();
    expect(h.writes).toHaveLength(0);
    expect(h.texts.get(h.file.path)).toBe(original);
});

it('stops an open Wikipedia chooser after the plugin session ends', async () => {
    const h = await page();
    wiki.mockResolvedValueOnce({type: 'disambiguation', ...summary}).mockResolvedValueOnce({pages: [summary]});
    h.start('Add from Wikipedia');
    await tick();
    h.restart();
    opened.mock.calls[0][0].onChooseSuggestion(summary);
    await tick();
    expect(wiki).toHaveBeenCalledTimes(2);
    expect(h.writes).toHaveLength(0);
});

const edits = ['Also known as…', 'Add from Wikipedia', 'Refresh from TMDB'];
it.each(edits)('refuses %s inside the lock when the originating header closed in the queue', async action => {
    const h = await page(), wait = deferred(), process = h.raw.vault.process;
    const queued = vi.spyOn(h.raw.vault, 'process').mockImplementationOnce(async (...args) => {
        await wait.pending;
        return process(...args);
    });
    h.start(action);
    await tick();
    expect(queued).toHaveBeenCalledOnce();
    h.retire();
    wait.release();
    await tick();
    expect(h.writes).toHaveLength(0);
    expect(h.texts.get(h.file.path)).toBe(original);
    expect(vi.mocked(undoNotice).mock.calls.some(([, undo]) => undo)).toBeFalsy();
});

it.each(edits)('refuses %s if only a legacy ID remains while the cache still says person', async action => {
    const h = await page(), changed = original.replace('Type: person', 'tmdb_id: 7');
    h.texts.set(h.file.path, changed);
    h.start(action);
    await tick();
    expect(h.writes).toHaveLength(0);
    expect(h.texts.get(h.file.path)).toBe(changed);
    expect(wiki).not.toHaveBeenCalled();
    expect(h.tmdb.person).not.toHaveBeenCalled();
});

it('refuses an alias if Sync retypes the same file while it waits for the lock', async () => {
    const h = await page(), process = h.raw.vault.process, synced = original.replace('Type: person', 'Type: movie');
    vi.spyOn(h.raw.vault, 'process').mockImplementationOnce((...args) => {
        h.texts.set(h.file.path, synced);
        return process(...args);
    });
    h.start('Also known as…');
    await tick();
    expect(h.writes).toHaveLength(0);
    expect(h.texts.get(h.file.path)).toBe(synced);
    expect(Notice.shown[0]?.message).toBe('The page changed. Check it and try again.');
});

it('refuses unreadable properties before Wikipedia lookup and reports the note problem', async () => {
    const h = await page();
    h.texts.set(h.file.path, '---\nType: [person\n---\n');
    h.start('Add from Wikipedia');
    await tick();
    expect(wiki).not.toHaveBeenCalled();
    expect(h.writes).toHaveLength(0);
    expect(Notice.shown[0]?.message).toContain('properties');
});

it.each(edits)('keeps exact Undo for %s even if the header retires before the receipt', async action => {
    const h = await page(), process = h.raw.vault.process;
    const read = vi.spyOn(h.raw.vault, 'read'), adapterRead = vi.spyOn(h.raw.vault.adapter, 'read');
    const cachedRead = vi.spyOn(h.raw.vault, 'cachedRead');
    vi.spyOn(h.raw.vault, 'process').mockImplementationOnce(async (...args) => {
        const result = await process(...args);
        h.retire();
        return result;
    });
    h.start(action);
    await tick();
    expect(h.writes.map(w => w.path)).toEqual([h.file.path]);
    const saved = h.texts.get(h.file.path)!;
    expect(saved).not.toBe(original);
    expect(saved).toContain('Custom: "keep" # as written\r\n');
    expect(saved.endsWith('## Notes\r\nMy prose\r\n')).toBe(true);
    h.leave();
    await vi.mocked(undoNotice).mock.calls[0][1]!();
    expect(h.texts.get(h.file.path)).toBe(original);
    expect(read.mock.calls.map(([file]) => file.path)).toEqual(action === 'Add from Wikipedia' ? [h.file.path] : []);
    expect(adapterRead.mock.calls).toEqual(action === 'Refresh from TMDB' ? [[h.file.path]] : []);
    expect(cachedRead).not.toHaveBeenCalled();
});
