import {beforeEach, expect, it, vi} from 'vitest';
import type {Plugin} from 'obsidian';
import {confirmAction} from '../src/confirm-action';
import {dashboardViewName, isDashboardView} from '../src/dashboard-names';
import {mountDashboardView} from '../src/dashboard-views';
import {registerLibraryBlocks} from '../src/library-blocks';
import {BlockHeights, type ViewHost} from '../src/view-shim';
import {libraryPageBytes, matchesLibraryPage, openLibraryPage} from '../src/library-pages';
import {ProductionEdits} from '../src/production-edits';
import {createPageApp} from './library-page-fixture';
import {Component, installObsidianDom, Notice, TFolder} from './obsidian-mock';

const toast = vi.hoisted(() => vi.fn());
vi.mock('../src/confirm-action', () => ({confirmAction: vi.fn(async () => true)}));
vi.mock('../src/production-edits', async original => ({...await original<Record<string, unknown>>(), undoNotice: toast}));
vi.mock('../src/highlights-view', () => ({renderHighlights: () => ({ready: Promise.reject(new Error('Private detail'))})}));
const path = 'Library/Highlights.md', legacy = 'Library/Margins.md';
const block = (route: string) => '```library\nview ' + route + ' {}\n```\n';
const oldPage = '\uFEFF' + (block('Resources/Views/library-margins/view.js') + '\nMy notes.\n').replaceAll('\n', '\r\n');
const open = (m: ReturnType<typeof createPageApp>, active?: () => boolean) => openLibraryPage(m.app, 'Highlights', new MouseEvent('click'), active);
const reload = ({app}: ReturnType<typeof createPageApp>) => {ProductionEdits.dispose(app); ProductionEdits.beginSession(app);};
function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => {resolve = done;});
    return {promise, resolve};
}
beforeEach(() => {vi.clearAllMocks(); Notice.shown.length = 0;});

it.each(['library-highlights', 'library-margins'])('normalizes every supported spelling of %s for routing and ownership', name => {
    for (const route of [name, name + '/', name + '/view.js', 'Resources/Views/' + name, 'Resources/Views/' + name + '/', 'Resources/Views/' + name + '/view.js']) {
        expect(isDashboardView(route)).toBe(true);
        expect(dashboardViewName(route)).toBe('library-highlights');
        expect(matchesLibraryPage(block(route), 'Highlights')).toBe(true);
        expect(matchesLibraryPage(block(route), 'Reviews')).toBe(false);
    }
    expect(dashboardViewName(name + '-copy')).toBeNull();
});

it('dispatches only recognized Highlights paths through the registered library fence processor', async () => {
    installObsidianDom();
    const m = createPageApp(), root = document.createElement('div'), hosts = new Set<ViewHost>();
    const register = vi.fn<Plugin['registerMarkdownCodeBlockProcessor']>(), run = vi.fn();
    registerLibraryBlocks({app: m.app, registerMarkdownCodeBlockProcessor: register} as unknown as Plugin, () => true, {
        disposed: () => false, ready: async () => true, enabled: () => true, runner: {run} as never,
        heights: new BlockHeights(), hosts, timings: []
    });
    const [language, process] = register.mock.calls[0];
    expect(language).toBe('library');
    const render = (source: string) => process(source, root, {
        docId: 'test', sourcePath: 'Library/Library.md', frontmatter: {}, getSectionInfo: () => null, addChild: child => child.load()
    });
    for (const name of ['library-highlights', 'library-margins']) {
        for (const view of [name, name + '/', name + '/view.js', 'Resources/Views/' + name, 'Resources/Views/' + name + '/', 'Resources/Views/' + name + '/view.js']) {
            run.mockClear();
            await render('view\t' + view + ' {\n  "option": true\n}\n');
            expect(run.mock.calls.map(call => call.slice(2, 4))).toEqual([['library-highlights', {option: true}]]);
            for (const child of hosts) child.unload();
        }
    }
    run.mockClear();
    for (const view of ['Resources/Views/library-reviews/view.js', 'Resources/Views/library-wrap', 'library-margins/other.js', '../library-highlights', 'library-highlights//view.js']) {
        const source = 'view ' + view + ' {}';
        await render(source);
        expect(root.querySelector('pre > code')?.textContent).toBe(source);
    }
    expect(run).not.toHaveBeenCalled();
});

it.each(['library-highlights', 'Resources/Views/library-margins/view.js'])('dispatches %s with safe Highlights error copy', async route => {
    installObsidianDom();
    const m = createPageApp(), root = document.createElement('div'), scope = new Component();
    const file = m.addFile('An embed.md', block(route));
    scope.load();
    await mountDashboardView(root, file as never, route, {}, scope as never, {
        app: m.app, api: {} as never, slotbox: {} as never,
        index: {ready: Promise.resolve(), rows: () => [], premiseOf: async () => ''}
    });
    expect(root.textContent).toBe('Couldn’t load Highlights. Reopen the page.');
    expect(m.writes).toEqual([]);
    scope.unload();
});

it('creates only Highlights after one confirmation across concurrent taps, with exact Undo', async () => {
    const m = createPageApp();
    m.addFile(legacy, 'An unrelated note.\r\n');
    const before = new Map(m.texts);
    m.app.fileManager.trashFile = async file => {m.files.delete(file.path); m.texts.delete(file.path);};
    await Promise.all([open(m), open(m)]);
    expect(confirmAction).toHaveBeenCalledExactlyOnceWith(m.app, {
        title: 'Create Highlights?', body: 'Library will create Library/Highlights.md and open it.', cta: 'Create page'
    });
    expect(m.writes).toEqual([{operation: 'create', path, content: libraryPageBytes('Highlights')}]);
    expect(m.texts.get(path)).toBe('---\ncssclasses:\n  - folio-page\n  - folio-hub\n  - NoProps\n  - max\n---\n\n' + block('library-highlights'));
    expect(m.opened.map(o => o.file.path)).toEqual([path, path]);
    expect(toast).toHaveBeenCalledExactlyOnceWith('Highlights page added', expect.any(Function));
    await toast.mock.calls[0][1]();
    expect(m.texts).toEqual(before);
});

it('leaves no file after cancellation and refuses Undo after a later edit', async () => {
    const m = createPageApp();
    vi.mocked(confirmAction).mockResolvedValueOnce(false);
    await open(m);
    expect(m.writes).toEqual([]);
    expect(m.opened).toEqual([]);
    await open(m);
    m.app.fileManager.trashFile = vi.fn();
    m.texts.set(path, 'New writing');
    await expect(toast.mock.calls[0][1]()).rejects.toThrow('Newer edits prevent Undo');
    expect(m.app.fileManager.trashFile).not.toHaveBeenCalled();
    expect(m.texts.get(path)).toBe('New writing');
});

it('reuses a valid old page without requiring Home, then prefers Highlights when both exist', async () => {
    const m = createPageApp();
    m.files.delete('Library/Library.md');
    m.addFile(legacy, oldPage);
    await open(m);
    m.addFile(path, block('library-margins'));
    await open(m);
    expect(m.opened.map(o => o.file.path)).toEqual([legacy, path]);
    expect(m.texts.get(legacy)).toBe(oldPage);
    expect(m.writes).toEqual([]);
    expect(confirmAction).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
});

it.each(['view  library-margins', 'view\tlibrary-margins {}', '\n  view Resources/Views/library-margins/view.js {\n  "option": true\n}\n'])
('reuses a rendered legacy declaration with whitespace or multiline JSON', async source => {
    const m = createPageApp(), text = '```library\n' + source + '\n```\n';
    m.addFile(legacy, text);
    await open(m);
    expect(m.opened.map(o => o.file.path)).toEqual([legacy]);
    expect(m.texts.get(legacy)).toBe(text);
    expect(m.writes).toEqual([]);
    expect(confirmAction).not.toHaveBeenCalled();
});

it('keeps Reviews and annual page ownership strict', () => {
    for (const page of ['Reviews', 2026] as const) {
        expect(matchesLibraryPage(libraryPageBytes(page).replace('view ', 'view  '), page)).toBe(false);
    }
});

it.each(['~~~library', '````library', '  ~~~~ library  ', '> ````library', '- ~~~library'])
('refuses mixed page ownership with a second visible %s block', async opener => {
    const marker = /[~`]+/u.exec(opener)![0];
    const indent = opener.startsWith('>') ? '> ' : opener.startsWith('-') ? '  ' : '';
    const second = opener + '\n' + indent + 'view library-reviews {}\n' + indent + marker + '\n';
    for (const target of [path, legacy]) {
        const m = createPageApp(), text = block('library-margins') + second;
        m.addFile(target, text);
        await open(m);
        expect(m.opened).toEqual([]);
        expect(m.writes).toEqual([]);
        expect(m.texts.get(target)).toBe(text);
        expect(confirmAction).not.toHaveBeenCalled();
    }
    expect(matchesLibraryPage(second + block('library-highlights'), 'Highlights')).toBe(false);
});

it('accepts pages with long decorative rules and distinguishes deeply nested Library fences', () => {
    const rule = '*    '.repeat(80) + '*\n';
    const lists = '-    '.repeat(80);
    const page = block('library-highlights');
    expect(matchesLibraryPage(rule + lists + 'library reading\n\n' + page, 'Highlights')).toBe(true);
    expect(matchesLibraryPage(page + lists + '> 1. ~~~library\nview library-reviews {}\n~~~\n', 'Highlights')).toBe(false);
});

it('ignores literal fenced examples when identifying or ruling out a saved page', async () => {
    const examples = '`````markdown\n' + block('library-margins') + '~~~library\nview library-reviews {}\n~~~\n`````\n';
    expect(matchesLibraryPage(examples + oldPage.slice(1), 'Highlights')).toBe(true);
    const m = createPageApp();
    m.addFile(legacy, examples);
    await open(m);
    expect(m.opened.map(o => o.file.path)).toEqual([path]);
    expect(m.texts.get(legacy)).toBe(examples);
    expect(m.writes.map(write => write.path)).toEqual([path]);
});

it.each([oldPage + block('library-reviews'), block('library-margins').replace('{}', '[]'), block('library-margins').replace('{}', '{"x":1,"x":2}')])
('refuses to duplicate an ambiguous old page', async text => {
    const m = createPageApp();
    m.addFile(legacy, text);
    await open(m);
    expect(m.opened).toEqual([]);
    expect(m.writes).toEqual([]);
    expect(confirmAction).not.toHaveBeenCalled();
});

it.each([
    ['> ', 'view library-margins {}'],
    ['> > ', 'view Resources/Views/library-margins/view.js {}'],
    ['>> ', 'view\tResources/Views/library-highlights {}'],
    ['>\t> ', 'view\nResources/Views/library-margins {}']
])('refuses duplicate creation for a quoted declaration in a callout', async (prefix, source) => {
    const m = createPageApp();
    const text = '> [!note]\r\n' + ['```library', ...source.split('\n'), '```'].map(line => prefix + line).join('\r\n');
    m.addFile(legacy, text);
    await open(m);
    expect(m.opened).toEqual([]);
    expect(m.writes).toEqual([]);
    expect(confirmAction).not.toHaveBeenCalled();
    expect(m.texts.get(legacy)).toBe(text);
});

it('leaves unrelated callouts alone and still offers creation', async () => {
    const m = createPageApp();
    const text = '> [!note]\n> ```library\n> view library-reviews {}\n> ```\n> view library-margins {}\n';
    m.addFile(legacy, text);
    await open(m);
    expect(confirmAction).toHaveBeenCalledOnce();
    expect(m.opened.map(o => o.file.path)).toEqual([path]);
    expect(m.texts.get(legacy)).toBe(text);
});

it.each(['folder', 'disk-only file'])('refuses a canonical %s before reusing a valid old page', async kind => {
    const m = createPageApp();
    m.addFile(legacy, oldPage);
    if (kind === 'folder') m.files.set(path, new TFolder(path));
    else vi.spyOn(m.raw.vault.adapter, 'exists').mockResolvedValue(true);
    await open(m);
    expect(m.opened).toEqual([]);
    expect(m.writes).toEqual([]);
    expect(confirmAction).not.toHaveBeenCalled();
    expect(m.texts.get(legacy)).toBe(oldPage);
});

it.each(['mtime', 'size'] as const)('refuses older page bytes after an in-place %s change on the final read', async field => {
    const m = createPageApp(), file = m.addFile(legacy, oldPage);
    vi.spyOn(m.raw.vault, 'read').mockResolvedValueOnce(oldPage).mockImplementationOnce(async () => {
        file.stat[field]++;
        m.texts.set(legacy, 'Personal notes');
        return oldPage;
    });
    await open(m);
    expect(m.opened).toEqual([]);
    expect(m.writes).toEqual([]);
    expect(m.texts.get(legacy)).toBe('Personal notes');
});

it.each(['Library/margins.md', 'Library/Ｍargins.md'])('refuses an alias-only old page at %s, including a late arrival', async alias => {
    for (const late of [false, true]) {
        const m = createPageApp();
        if (late) vi.mocked(confirmAction).mockImplementationOnce(async () => {m.addFile(alias, oldPage); return true;});
        else m.addFile(alias, oldPage);
        await open(m);
        expect(m.opened).toEqual([]);
        expect(m.writes).toEqual([]);
        expect(m.texts.get(alias)).toBe(oldPage);
    }
});

it.each(['My writing', '---\nType: Book\n---\n' + block('library-margins'), block('library-reviews'),
    block('library-highlights') + block('library-margins'), block('library-highlights').replace('{}', '{"a":1,"a":2}')])
('does not open or replace a conflicting Highlights note, even with an available old page', async content => {
    const m = createPageApp();
    m.addFile(path, content);
    m.addFile(legacy, oldPage);
    await open(m);
    expect(m.opened).toEqual([]);
    expect(m.writes).toEqual([]);
    expect(confirmAction).not.toHaveBeenCalled();
    expect(Notice.shown.at(-1)?.message).toContain(path);
});

it('refuses a case alias at either destination and a folder at the creation path', async () => {
    for (const target of [legacy, path]) {
        const m = createPageApp();
        m.addFile(target, oldPage);
        m.addFile(target.toLowerCase(), 'A different note');
        await open(m);
        expect(m.opened).toEqual([]);
        expect(m.writes).toEqual([]);
    }
    const m = createPageApp();
    m.files.set(path, new TFolder(path));
    await open(m);
    expect(m.opened).toEqual([]);
    expect(m.writes).toEqual([]);
});

it.each([path, legacy])('reuses a saved page arriving at %s during confirmation without offering Undo', async target => {
    const m = createPageApp();
    vi.mocked(confirmAction).mockImplementationOnce(async () => {m.addFile(target, oldPage); return true;});
    await open(m);
    expect(m.opened.map(o => o.file.path)).toEqual([target]);
    expect(m.writes).toEqual([]);
    expect(toast).not.toHaveBeenCalled();
});

it('does not create or open a replacement when the old note changes identity during the read', async () => {
    const m = createPageApp();
    m.addFile(legacy, oldPage);
    vi.spyOn(m.raw.vault, 'read').mockImplementationOnce(async () => {m.addFile(legacy, 'New writing'); return oldPage;});
    await open(m);
    expect(m.opened).toEqual([]);
    expect(m.writes).toEqual([]);
    expect(m.texts.get(legacy)).toBe('New writing');
});

it('refuses a stale read when Sync changes an unrelated note into a valid old page in place', async () => {
    const m = createPageApp(), file = m.addFile(legacy, 'Personal notes');
    vi.spyOn(m.raw.vault, 'read').mockImplementationOnce(async () => {
        m.texts.set(legacy, oldPage);
        file.stat.mtime++;
        return 'Personal notes';
    });
    await open(m);
    expect(m.writes).toEqual([]);
    expect(m.opened).toEqual([]);
    expect(confirmAction).not.toHaveBeenCalled();
    await open(m);
    expect(m.opened.map(o => o.file.path)).toEqual([legacy]);
});

it('does not claim or undo an unrelated note winning the create race', async () => {
    const m = createPageApp();
    vi.spyOn(m.raw.vault, 'create').mockImplementationOnce(async () => {
        m.addFile(path, 'New writing');
        throw new Error('Occupied');
    });
    await open(m);
    expect(m.opened).toEqual([]);
    expect(m.texts.get(path)).toBe('New writing');
    expect(toast).not.toHaveBeenCalled();
});

it.each([path, legacy])('refuses creation if %s exists on disk but has not loaded', async target => {
    const m = createPageApp();
    vi.spyOn(m.raw.vault.adapter, 'exists').mockImplementation(async candidate => candidate === target);
    await open(m);
    expect(m.opened).toEqual([]);
    expect(m.writes).toEqual([]);
    expect(toast).not.toHaveBeenCalled();
});

it.each([['Library/Library.md', path], [legacy, path], ['Library/Library.md', legacy]])
('protects a disk-only arrival during the final read of %s before creating at %s', async (reading, arriving) => {
    const m = createPageApp(), paused = deferred<void>(), resume = deferred<void>();
    if (reading === legacy) m.addFile(legacy, 'My notes');
    const read = m.raw.vault.read;
    vi.spyOn(m.raw.vault, 'read').mockImplementation(async file => {
        const text = await read(file);
        if (vi.mocked(confirmAction).mock.calls.length && file.path === reading) {
            paused.resolve();
            await resume.promise;
        }
        return text;
    });
    vi.spyOn(m.raw.vault.adapter, 'exists').mockImplementation(async candidate => m.texts.has(candidate));
    const action = open(m);
    await paused.promise;
    m.texts.set(arriving, 'New writing\r\n');
    resume.resolve();
    await action;
    expect(m.writes).toEqual([]);
    expect(m.opened).toEqual([]);
    expect(m.texts.get(arriving)).toBe('New writing\r\n');
    expect(toast).not.toHaveBeenCalled();
});

it.each(['Home changed', 'legacy replaced', 'legacy changed', 'alias arrived', 'session ended', 'Highlights synced'])
('revalidates state across the last disk check when %s', async change => {
    const m = createPageApp(), file = m.addFile(legacy, 'My notes');
    const home = m.raw.vault.getFileByPath('Library/Library.md')!;
    const read = vi.spyOn(m.raw.vault, 'read');
    vi.spyOn(m.raw.vault.adapter, 'exists').mockImplementation(async candidate => {
        if (candidate === path && read.mock.calls.at(-1)?.[0] === file) {
            if (change === 'Home changed') home.stat.size++;
            if (change === 'legacy replaced') m.addFile(legacy, oldPage);
            if (change === 'legacy changed') file.stat.ctime++;
            if (change === 'alias arrived') m.addFile(path.toLowerCase(), 'My writing');
            if (change === 'session ended') reload(m);
            if (change === 'Highlights synced') m.addFile(path, oldPage);
        }
        return m.files.has(candidate);
    });
    await open(m);
    expect(m.writes).toEqual([]);
    expect(m.opened.map(o => o.file.path)).toEqual(change === 'Highlights synced' ? [path] : []);
    expect(toast).not.toHaveBeenCalled();
});

it('does not prompt after a reload interrupts the legacy lookup or block a live retry', async () => {
    const m = createPageApp(), lookup = deferred<string>();
    m.addFile(legacy, 'Personal notes');
    const read = vi.spyOn(m.raw.vault, 'read').mockReturnValueOnce(lookup.promise);
    const stale = open(m);
    reload(m);
    const current = open(m);
    lookup.resolve('Personal notes');
    await Promise.all([stale, current]);
    expect(read.mock.calls.filter(([f]) => f.path === legacy)).toHaveLength(3);
    expect(confirmAction).toHaveBeenCalledTimes(1);
    expect(m.writes).toHaveLength(1);
    expect(m.opened.map(o => o.file.path)).toEqual([path]);
});

it('drops a pending confirmation when Reviews closes', async () => {
    const m = createPageApp(), approval = deferred<boolean>();
    let active = true;
    vi.mocked(confirmAction).mockReturnValueOnce(approval.promise);
    const action = open(m, () => active);
    await vi.waitFor(() => expect(confirmAction).toHaveBeenCalledOnce());
    active = false;
    approval.resolve(true);
    await action;
    expect(m.writes).toEqual([]);
    expect(m.opened).toEqual([]);
    expect(toast).not.toHaveBeenCalled();
});

it('does not navigate to an existing page after its last read outlives the session', async () => {
    const m = createPageApp(), lookup = deferred<string>();
    m.addFile(path, libraryPageBytes('Highlights'));
    vi.spyOn(m.raw.vault, 'read').mockReturnValueOnce(lookup.promise);
    const action = open(m);
    reload(m);
    lookup.resolve(libraryPageBytes('Highlights'));
    await action;
    expect(m.opened).toEqual([]);
    expect(m.writes).toEqual([]);
    expect(Notice.shown).toEqual([]);
});

it('rechecks session ownership after the final legacy read before creating', async () => {
    const m = createPageApp(), lookup = deferred<string>();
    vi.mocked(confirmAction).mockImplementationOnce(async () => {m.addFile(legacy, 'Personal notes'); return true;});
    const read = vi.spyOn(m.raw.vault, 'read').mockImplementation(async file =>
        file.path === legacy ? lookup.promise : m.texts.get(file.path)!);
    const action = open(m);
    await vi.waitFor(() => expect(read.mock.calls.at(-1)?.[0].path).toBe(legacy));
    reload(m);
    lookup.resolve('Personal notes');
    await action;
    expect(m.writes).toEqual([]);
    expect(m.opened).toEqual([]);
    expect(toast).not.toHaveBeenCalled();
});

it('keeps Undo available after leaving Reviews', async () => {
    const m = createPageApp();
    let active = true;
    m.app.fileManager.trashFile = vi.fn();
    await open(m, () => active);
    active = false;
    await toast.mock.calls[0][1]();
    expect(m.app.fileManager.trashFile).toHaveBeenCalledExactlyOnceWith(m.files.get(path));
});

it.each(['before', 'during'])('expires Undo on reload %s its byte check', async when => {
    const m = createPageApp(), bytes = deferred<ArrayBuffer>();
    m.app.fileManager.trashFile = vi.fn();
    await open(m);
    const read = vi.spyOn(m.app.vault, 'readBinary').mockReturnValueOnce(bytes.promise);
    if (when === 'before') reload(m);
    const undo = toast.mock.calls[0][1]();
    if (when === 'during') reload(m);
    bytes.resolve(new TextEncoder().encode(m.texts.get(path)!).buffer);
    await expect(undo).rejects.toThrow('Undo unavailable');
    expect(read).toHaveBeenCalledTimes(when === 'before' ? 0 : 1);
    expect(m.app.fileManager.trashFile).not.toHaveBeenCalled();
    expect(m.texts.get(path)).toBe(libraryPageBytes('Highlights'));
});
