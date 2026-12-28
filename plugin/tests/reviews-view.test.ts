import {renderHighlights} from '../src/highlights-view';
import {keyOf} from '../src/slotbox-note';
import {checkReadingLink} from './reading-navigation';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
vi.mock('obsidian', async original => {
    const actual = await original<Record<string, unknown>>();
    class SearchComponent {
        inputEl: HTMLInputElement;
        constructor(parent: HTMLElement) {this.inputEl = parent.appendChild(document.createElement('input'));}
        setPlaceholder(value: string) {this.inputEl.placeholder = value; return this;}
        setValue(value: string) {this.inputEl.value = value; return this;}
        onChange(fn: (value: string) => void) {this.inputEl.addEventListener('input', () => fn(this.inputEl.value)); return this;}
    }
    class DropdownComponent {
        selectEl: HTMLSelectElement;
        constructor(parent: HTMLElement) {this.selectEl = parent.appendChild(document.createElement('select'));}
        addOption(value: string, label: string) {this.selectEl.add(new Option(label, value)); return this;}
        setValue(value: string) {this.selectEl.value = value; return this;}
        onChange(fn: (value: string) => void) {this.selectEl.addEventListener('change', () => fn(this.selectEl.value)); return this;}
    }
    class ToggleComponent {
        toggleEl: HTMLElement;
        constructor(parent: HTMLElement) {this.toggleEl = parent.appendChild(document.createElement('button'));}
        private value = false;
        setValue(value: boolean) {this.value = value; return this;}
        onChange(fn: (value: boolean) => void) {
            this.toggleEl.addEventListener('click', () => {this.value = !this.value; fn(this.value);});
            return this;
        }
    }
    return {...actual, SearchComponent, DropdownComponent, ToggleComponent};
});
vi.mock('../src/dashboard-hub', () => ({beginFolio: (root: HTMLElement, cls: string) => {root.empty(); return root.createDiv({cls});}}));
vi.mock('../src/file-menu', () => ({attachFileMenu: vi.fn()}));
vi.mock('../src/tv-page-widgets', () => ({arrive: vi.fn()}));
import type {DashboardApi} from '../src/dashboard-views';
import {MarkdownRenderer} from 'obsidian';
import {renderReviews} from '../src/reviews-view';
import {ProductionEdits} from '../src/production-edits';
import {reviewScope} from '../src/reviews-scope';
import {Component, createMockApp, installObsidianDom, TFolder} from './obsidian-mock';
const observers: Array<{targets: Set<Element>; fire(): void}> = [];
beforeEach(() => {
    installObsidianDom();
    Object.defineProperty(HTMLElement.prototype, 'win', {get: () => window, configurable: true});
    Object.defineProperty(HTMLElement.prototype, 'setCssProps', {value(this: HTMLElement, props: Record<string, string>) {for (const [key, value] of Object.entries(props)) this.style.setProperty(key, value);}, configurable: true});
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {return {height: this.classList.contains('lrv-row') ? 153 : 0, width: 600} as DOMRect;});
    vi.stubGlobal('IntersectionObserver', class {
        targets = new Set<Element>();
        constructor(private callback: IntersectionObserverCallback) {observers.push(this);}
        observe(el: Element) {this.targets.add(el);} unobserve(el: Element) {this.targets.delete(el);} disconnect() {this.targets.clear();}
        fire() {this.callback([...this.targets].map(target => ({target, isIntersecting: true})) as IntersectionObserverEntry[], this as unknown as IntersectionObserver);}
    });
});
afterEach(() => {document.body.empty(); observers.length = 0; vi.unstubAllGlobals();});
function setup(n = 2) {
    const mock = createMockApp();
    const movies = new TFolder('Library/Movies');
    mock.files.set(movies.path, movies);
    Object.assign(mock.app.vault, {getFolderByPath: (path: string) => path === movies.path ? movies : null});
    Object.assign(mock.app.metadataCache, {getFileCache: () => ({frontmatter: {Type: 'movie'}})});
    const files = Array.from({length: n}, (_, i) => mock.addFile(`Library/Movies/Film ${i}.md`, '---\nType: movie\n---\n## Review\nA fine review.'));
    movies.children.push(...files);
    const api = {pages: {kindOf: () => 'movie'}, props: {frontmatter: () => ({'Date Watched': '2026-10-01', Rating: 'A'})}} as unknown as DashboardApi;
    const root = document.body.createDiv(), scope = new Component(); scope.load();
    const read = vi.spyOn(mock.app.vault, 'cachedRead'), failed = vi.fn();
    const mount = () => renderReviews(root, files[0] as unknown as import('obsidian').TFile, {app: mock.app, api, collection: reviewScope(mock.app, () => ({revision: 1, selection: undefined})), scope: scope as unknown as import('obsidian').Component, cover: () => '', failed});
    return {...mock, root, scope, files, read, failed, mount};
}
describe('Rediscovering older reviews', () => {
    async function archive(n: number) {
        const s = setup(n);
        for (const [index, file] of s.files.entries()) {
            // The first three count towards recency even when too short to feature.
            if (index < 3 && index !== 1) continue;
            s.texts.set(file.path, s.texts.get(file.path)!.replace('A fine review.', 'word '.repeat(30)));
        }
        const view = s.mount();
        await view.ready;
        const pick = () => s.root.querySelector<HTMLElement>('.lrv-archive .is-archive')?.dataset.path;
        const switcher = () => s.root.querySelector<HTMLButtonElement>('.lrv-another');
        const rows = () => [...s.root.querySelectorAll<HTMLElement>('.lrv-year .lrv-row')];
        return {...s, view, pick, switcher, rows};
    }
    it.each([2, 3, 4])('keeps all %i reviews in the year and only features older writing', async n => {
        const s = await archive(n);
        expect(s.rows().map(item => item.dataset.path)).toEqual(s.files.map(file => file.path));
        expect(s.pick()).toBe(s.files[3]?.path);
        expect(s.switcher()).toBeNull();
        expect(s.root.querySelector('.lrv-year .lhm-count')?.textContent).toBe(String(n));
        s.scope.unload();
    });
    it('changes only the featured entry, keeps the selection through filters and retires stale controls', async () => {
        const s = await archive(5);
        const initial = s.pick(), another = s.switcher()!, annual = s.rows()[1];
        expect(s.files.slice(3).map(file => file.path)).toContain(initial);
        const expand = annual.querySelector<HTMLButtonElement>('.lrv-expand')!;
        expand.click();
        another.focus();
        another.click();
        expect(document.activeElement).toBe(another);
        expect(s.rows()[1]).toBe(annual);
        expect(expand.getAttribute('aria-expanded')).toBe('true');
        const selected = s.pick()!;
        expect(selected).not.toBe(initial);
        expect(s.root.querySelector('.lrv-archive [role="status"]')?.textContent).toBe(s.files.find(file => file.path === selected)?.basename);
        const search = s.root.querySelector('input')!;
        search.value = 'word'; search.dispatchEvent(new Event('input'));
        expect(s.pick()).toBeUndefined();
        search.value = ''; search.dispatchEvent(new Event('input'));
        another.click();
        expect(s.pick()).toBe(selected);
        const toggle = s.root.querySelector<HTMLButtonElement>('.lrv-toggle button')!;
        toggle.click(); expect(s.pick()).toBeUndefined();
        toggle.click(); expect(s.pick()).toBe(selected);
        expect(s.read).toHaveBeenCalledTimes(5);
        s.texts.set(selected, '---\nType: movie\n---\n## Review\nShorter.');
        s.view.refresh([selected]);
        await vi.waitFor(() => expect(s.pick()).toBe(initial));
        expect(s.switcher()).toBeNull();
        expect(s.rows()).toHaveLength(5);
        s.texts.set(initial!, '---\nType: movie\n---\n## Review\n');
        s.view.refresh([initial!]);
        await vi.waitFor(() => expect(s.root.querySelector('.lrv-archive')).toBeNull());
        expect(s.rows()).toHaveLength(4);
        expect(s.writes).toEqual([]);
        expect(s.failed).not.toHaveBeenCalled();
        s.scope.unload();
    });
    it('ignores a detached Markdown response after a switch and preserves the choice through refresh', async () => {
        const s = await archive(5);
        let release!: () => void;
        const pending = new Promise<void>(resolve => {release = resolve;});
        vi.spyOn(MarkdownRenderer, 'render').mockImplementationOnce(async (_app, _text, target) => {
            await pending;
            target.textContent = 'Late result';
        });
        const prior = s.root.querySelector<HTMLElement>('.lrv-archive .lrv-row')!;
        prior.querySelector<HTMLButtonElement>('.lrv-expand')!.click();
        s.switcher()!.click();
        const selected = s.pick()!;
        release();
        await pending;
        await Promise.resolve();
        expect(prior.textContent).not.toContain('Late result');
        expect(s.root.textContent).not.toContain('Late result');
        s.texts.set(selected, s.texts.get(selected)! + 'Edited words.');
        s.view.refresh([selected]);
        await vi.waitFor(() => expect(s.root.querySelector('.lrv-archive')?.textContent).toContain('Edited words.'));
        expect(s.pick()).toBe(selected);
        const stale = s.switcher()!;
        s.scope.unload();
        stale.click();
        expect(s.pick()).toBe(selected);
    });
});
describe('Reviews collection boundaries', () => {
    it('ignores a delayed return to Reviews after leaving Highlights', async () => {
        const s = setup(0);
        const page = s.addFile('Library/Highlights.md', '');
        const subscribe = () => () => {};
        const index = {watch: vi.fn(), scan: vi.fn(), subscribe, snapshot: () => ({sources: [], failed: [], status: 'ready'})};
        await renderHighlights(s.root, page as never, {
            app: s.app, scope: s.scope as never, index: index as never, slotbox: {subscribe} as never, failed: s.failed
        }).ready;
        expect(s.failed).not.toHaveBeenCalled();
        const text = '```library\nview library-reviews {}\n```\n';
        s.addFile('Library/Reviews.md', text);
        let release!: (text: string) => void;
        const read = vi.spyOn(s.raw.vault, 'read').mockReturnValueOnce(new Promise(resolve => {release = resolve;}));
        const button = s.root.querySelector<HTMLButtonElement>('.lhm-head button')!;
        expect(button.textContent).toBe('Reviews');
        button.click();
        expect(read).toHaveBeenCalledOnce();
        s.scope.unload();
        release(text);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(s.opened).toEqual([]);
        button.click();
        expect(read).toHaveBeenCalledOnce();
        expect(s.writes).toEqual([]);
    });
    it.each([[8, '8 reviews', '1 of 8 reviews', '0 of 8 reviews'], [1, '1 review', '1 of 1 review', '0 of 1 review']] as const)(
        'uses the denominator for the review noun with %i available', async (n, initial, one, none) => {
            const s = setup(n);
            s.texts.set(s.files[0].path, '---\nType: movie\n---\n## Review\nA striking conclusion.');
            await s.mount().ready;
            const count = () => s.root.querySelector('.lhm-head .lhm-count')?.textContent;
            const search = s.root.querySelector('input')!;
            expect(count()).toBe(initial);
            search.value = 'striking'; search.dispatchEvent(new Event('input'));
            expect(count()).toBe(one);
            search.value = 'missing'; search.dispatchEvent(new Event('input'));
            expect(count()).toBe(none);
            expect(s.writes).toEqual([]);
            s.scope.unload();
        }
    );
    it.each(['view unload', 'plugin reload'])('retires a deferred Highlights shortcut across %s', async reason => {
        const s = setup(0);
        await s.mount().ready;
        const text = '```library\nview library-margins {}\n```\n';
        s.addFile('Library/Margins.md', text);
        let release!: (text: string) => void;
        const read = vi.spyOn(s.raw.vault, 'read').mockReturnValueOnce(new Promise(resolve => {release = resolve;}));
        const button = s.root.querySelector<HTMLButtonElement>('.lhm-head button')!;
        expect(button.textContent).toBe('Highlights');
        button.click();
        expect(read).toHaveBeenCalledOnce();
        if (reason === 'view unload') s.scope.unload();
        else {ProductionEdits.dispose(s.app); ProductionEdits.beginSession(s.app);}
        release(text);
        await new Promise(resolve => setTimeout(resolve, 0));
        button.click();
        expect(read).toHaveBeenCalledOnce();
        expect(s.opened).toEqual([]);
        expect(s.writes).toEqual([]);
        s.scope.unload();
    });
    async function fixture() {
        const {mountDashboardView} = await import('../src/dashboard-views');
        const s = setup(0);
        const fields = new Map<string, Record<string, unknown>>();
        const folders = new Map<string, InstanceType<typeof TFolder>>();
        function dir(path: string) {
            let value = folders.get(path);
            if (!value) {
                value = new TFolder(path); folders.set(path, value);
                if (path.includes('/')) dir(path.slice(0, path.lastIndexOf('/'))).children.push(value);
            }
            return value;
        }
        function add(path: string, type: string, text = 'Review text') {
            const file = s.addFile(path, '---\nType: ' + type + '\nStatus: Completed\n---\n## Review\n' + text);
            file.parent = dir(path.slice(0, path.lastIndexOf('/'))); file.parent.children.push(file);
            fields.set(path, {Type: type, Status: 'Completed'});
            return file;
        }
        const page = s.addFile('Library/Reviews.md', '');
        Object.assign(s.app.vault, {configDir: '.obsidian', getFolderByPath: (path: string) => folders.get(path) ?? null});
        const metadata = vi.fn((file: {path: string}) => ({frontmatter: fields.get(file.path) ?? {}}));
        Object.assign(s.app.metadataCache, {getFileCache: metadata, on: s.app.vault.on});
        const listeners = new Set<() => void>(), indexListeners = new Set<() => void>();
        let state: import('../src/media-folders').MediaFolderRevision | null = null;
        let revision = 0;
        function select(paths?: Record<string, string> | null) {
            state = paths === null ? null : {revision: ++revision, selection: paths ? {version: 1, paths} : undefined};
            for (const listener of listeners) listener();
        }
        const mount = () => mountDashboardView(s.root, page as never, 'library-reviews', {}, s.scope as never, {
            app: s.app, index: {ready: Promise.resolve(), rows: () => [], premiseOf: async () => '', on: (_event, cb) => {
                const fn = () => cb([]); indexListeners.add(fn); return () => {indexListeners.delete(fn);};
            }},
            api: {commands: {run: async () => {}}, images: {display: () => ''},
                props: {frontmatter: f => fields.get(f?.path ?? '') ?? {}},
                pages: {kindOf: f => String(fields.get(f.path)?.Type ?? ''), sourceOf: f => f, isPreview: () => false}},
            readBookFolders: () => {if (!state) throw Error('Pending'); return state;},
            watchBookFolders: fn => {listeners.add(fn); return () => {listeners.delete(fn);};}
        });
        const paths = () => [...s.root.querySelectorAll<HTMLElement>('.lrv-year .lrv-row')].map(el => el.dataset.path).sort();
        return {...s, add, select, mount, paths, listeners, folders, metadata, indexListeners};
    }
    it('includes selected titles, seasons and optional episodes only', async () => {
        const s = await fixture();
        const chosen = ['Films/New.md','Games/New.md','Reading/History/New.md','Shows/A/A.md','Shows/A/A (Season 1).md'];
        chosen.forEach((path,i) => s.add(path, ['movie','game','book','tv','tv-season'][i]));
        const episode = 'Shows/A/A - S01E01.md'; s.add(episode, 'tv-episode');
        for (const path of ['Films/Sub/Extra.md','Library/Movies/Old.md','Library/Other/Extra.md','Reading/Extra.md']) s.add(path,'movie');
        s.add('Shows/Playlists/X - S01E02.md','tv-episode');
        s.add('Shows/X - S01E03.md','article');
        s.add('Games/A/Extra.md','game');
        s.select({movie:'Films', game:'Games', book:'Reading', tv:'Shows'});
        await s.mount();
        await vi.waitFor(() => expect(s.paths()).toEqual([...chosen].sort()));
        s.root.querySelector<HTMLButtonElement>('.lrv-toggle button')!.click();
        await vi.waitFor(() => expect(s.paths()).toEqual([...chosen,episode].sort()));
        expect(s.read.mock.calls.map(([file]) => file.path).sort()).toEqual([...chosen,episode].sort());
        s.scope.unload();
    });
    it('revokes old links and refreshes a replacement with the same path, timestamp and size', async () => {
        const s = await fixture(), path = 'Library/My films/Title.md';
        s.add(path, 'movie', 'Old prose');
        s.select({movie: 'Library/My films'}); await s.mount();
        await vi.waitFor(() => expect(s.root.textContent).toContain('Old prose'));
        const old = s.root.querySelector<HTMLAnchorElement>('.lrv-title')!;
        s.folders.set('Library/My films', new TFolder('Library/My films'));
        s.add(path, 'movie', 'New prose');
        for (const listener of s.indexListeners) listener();
        old.click(); expect(s.opened).toEqual([]);
        expect(s.root.textContent).not.toContain('Old prose');
        await vi.waitFor(() => expect(s.root.textContent).toContain('New prose'));
        s.scope.unload();
    });
    it('refuses conflicting source bytes and renders later edits in the selected collection', async () => {
        const s = await fixture(), path = 'Books/Example.md';
        const book = s.add(path, 'book');
        const body = s.texts.get(path)!;
        s.texts.set(path, body.replace('Type: book', 'Type: article'));
        s.select({book:'Books'}); await s.mount();
        await vi.waitFor(() => expect(s.root.textContent).toContain('No reviews yet'));
        s.texts.set(path, body); book.stat.mtime++;
        Object.assign(s.root, {checkVisibility: () => true});
        s.emit('changed', book);
        await vi.waitFor(() => expect(s.paths()).toEqual([path]), {timeout: 2000});
        s.scope.unload();
    });
    it('distinguishes empty, hidden and filtered results and clears only the search filters', async () => {
        const s = await fixture();
        s.add('Shows/A - S01E01.md','tv-episode');
        s.select({}); await s.mount();
        await vi.waitFor(() => expect(s.root.textContent).toContain('No reviews yet'));
        s.select({tv:'Shows'});
        await vi.waitFor(() => expect(s.root.textContent).toContain('Turn on Quick notes and episodes to see these entries.'));
        expect(s.root.querySelector('.lrv-empty button')).toBeNull();
        s.root.querySelector<HTMLButtonElement>('.lrv-toggle button')!.click();
        const search = s.root.querySelector('input')!;
        search.value = 'absent'; search.dispatchEvent(new Event('input'));
        await vi.waitFor(() => expect(s.root.textContent).toContain('Nothing matches'));
        s.root.querySelector<HTMLButtonElement>('.lrv-empty button')!.click();
        await vi.waitFor(() => expect(s.paths()).toEqual(['Shows/A - S01E01.md']));
        s.scope.unload();
    });
    it('invalidates mounted links and pending reads when reassigned or unconfirmed', async () => {
        const s = await fixture(), old = s.add('Library/Movies/Old.md','movie'), fresh = s.add('Films/Fresh.md','movie');
        s.select(); await s.mount();
        await vi.waitFor(() => expect(s.paths()).toEqual([old.path]));
        const link = s.root.querySelector<HTMLAnchorElement>('.lrv-title')!;
        let release!: () => void;
        const blocked = new Promise<void>(resolve => {release = resolve;});
        s.read.mockImplementationOnce(async () => {await blocked; return s.texts.get(fresh.path)!;});
        s.select({movie:'Films'});
        expect(s.paths()).toEqual([]); link.click(); expect(s.opened).toEqual([]);
        await vi.waitFor(() => expect(s.read.mock.calls.at(-1)?.[0]).toBe(fresh));
        s.select(null); release();
        await vi.waitFor(() => expect(s.root.querySelector('.library-reviews')?.getAttribute('aria-busy')).toBe('false'));
        expect(s.paths()).toEqual([]);
        s.select({}); expect(s.paths()).toEqual([]);
        s.select({movie:'Films'}); await vi.waitFor(() => expect(s.paths()).toEqual([fresh.path]));
        s.scope.unload(); expect(s.listeners.size + s.indexListeners.size).toBe(0);
    });
});

it('opens a review title in the pane selected by Obsidian', async () => {
    const s = setup(1);
    await s.mount().ready;
    checkReadingLink(s.app, s.root.querySelector('.lrv-title')!);
    expect(s.opened.at(-1)?.file).toBe(s.files[0]);
    s.scope.unload();
});

it('keeps the source line and linked note separate when navigating Highlights', async () => {
    const s = setup(0);
    const file = s.addFile('Book.md', ''), note = s.addFile('Thought.md', '');
    const highlight = {quote: 'Passage', lineStart: 3, lineEnd: 4, readwise: null};
    const entry = {path: file.path, line: 5, title: 'Book', date: '2026-03-08', book: true, note: 'Thought', quote: 'Passage', highlight};
    const entries = [entry, {...entry, highlight: null, line: 8}];
    const subscribe = () => () => {};
    const index = {watch: vi.fn(), scan: vi.fn(), subscribe, snapshot: () => ({sources: [{path: file.path, entries}], failed: [], status: 'ready'})};
    const slotbox = {subscribe, forSource: async () => new Map([[keyOf(highlight), note]]), linked: () => true};
    await renderHighlights(s.root, file as never, {app: s.app, scope: s.scope as never, index: index as never, slotbox: slotbox as never, failed: s.failed}).ready;
    expect(s.failed).not.toHaveBeenCalled();
    for (const {line} of entries) {
        const row = s.root.querySelector(`.lmg-row[data-line="${line}"]`)!;
        for (const selector of ['.lmg-link', '.lmg-source-link']) {
            checkReadingLink(s.app, row.querySelector(selector)!);
            expect(s.opened.at(-1)).toEqual({file, options: {eState: {line}}});
        }
    }
    const kept = s.root.querySelector<HTMLButtonElement>('.lmg-in-slotbox')!;
    checkReadingLink(s.app, kept);
    expect(s.opened.at(-1)?.file).toBe(note);
    s.scope.unload();
    s.opened.length = 0;
    kept.click();
    expect(s.opened).toEqual([]);
});
