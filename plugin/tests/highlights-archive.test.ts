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
vi.mock('../src/slotbox-sheet', () => ({openSlotboxSheet: vi.fn()}));
import {renderHighlights} from '../src/highlights-view';
import {openSlotboxSheet} from '../src/slotbox-sheet';
import type {HighlightEntry} from '../src/highlights-model';
import type {HighlightsIndex, HighlightsSnapshot} from '../src/highlights-index';
import type {SlotboxIndex} from '../src/slotbox-note';
import {mountDashboardView} from '../src/dashboard-views';
import {Component, createMockApp, installObsidianDom, TFolder} from './obsidian-mock';
beforeEach(() => {
    vi.mocked(openSlotboxSheet).mockClear();
    installObsidianDom();
    Object.defineProperty(HTMLElement.prototype, 'win', {get: () => window, configurable: true});
    Object.defineProperty(window.performance, 'measure', {value: vi.fn(), configurable: true});
});
afterEach(() => {document.body.empty(); vi.restoreAllMocks();});

async function archive(size: number) {
    const mock = createMockApp(), file = mock.addFile('Books/Little Women.md', '');
    const entries: HighlightEntry[] = Array.from({length: size}, (_, i) => ({
        title: 'Little Women', path: file.path, line: i + 1, date: '2026-10-12', outlet: '', topic: '', book: true,
        note: i === 3 ? 'A short question?' : `Thought ${i} on this book`, quote: 'A longer quotation with several words ' + i,
        highlight: {quote: 'Original ' + i, readwise: null, lineStart: i, lineEnd: i}
    }));
    let changed = () => {}, status: HighlightsSnapshot['status'] = 'partial';
    const scan = vi.fn(async (hooks: {pick?(values: HighlightEntry[]): void}) => {hooks.pick?.(entries);});
    const index = {watch() {}, scan, invalidate() {status = 'stale';changed();}, refresh: async () => {status = 'complete';changed();}, subscribe(fn: () => void) {changed = fn; return () => {};},
        snapshot: () => ({sources: [{path: file.path, entries: [...entries].reverse()}], status, eligible: status === 'partial' ? 2 : 1, read: 1, failed: status === 'partial' ? ['bad.md'] : []})};
    const slotbox = {subscribe: () => () => {}, forSource: vi.fn(async () => new Map()), linked: () => true};
    const root = document.body.createDiv(), scope = new Component(), failed = vi.fn(); scope.load();
    const view = renderHighlights(root, file as unknown as import('obsidian').TFile, {
        app: mock.app, scope: scope as unknown as import('obsidian').Component, failed,
        index: index as unknown as HighlightsIndex, slotbox: slotbox as unknown as SlotboxIndex
    });
    await view.ready;
    const count = () => root.querySelector('.lhm-head .lhm-count')?.textContent;
    const pick = () => root.querySelector<HTMLElement>('.is-pick');
    const another = () => root.querySelector<HTMLButtonElement>('.lmg-another');
    const rows = () => [...root.querySelectorAll('.lmg-row:not(.is-pick)')];
    const search = root.querySelector('input')!;
    function filter(value: string) {search.value = value; search.dispatchEvent(new Event('input'));}
    return {root, scope, entries, scan, slotbox, failed, file, mock, pick, count, another, rows, filter, view,
        publish(next: HighlightsSnapshot['status'] = 'complete') {status = next; changed();}};
}

describe('Highlights archive', () => {
    it.each([1, 2, 4, 5])('counts %i notes independently of sources and skips recent and short notes', async n => {
        const s = await archive(n);
        expect(s.count()).toBe(`${n} ${n === 1 ? 'note' : 'notes'} · 1 source · 1 couldn't be read`);
        expect(s.rows()).toHaveLength(n);
        expect(s.pick()?.dataset.line).toBe(n === 5 ? '5' : undefined);
        expect(s.another()).toBeNull();
        s.filter('Thought 0');
        expect(s.count()).toBe(`1 of ${n} ${n === 1 ? 'note' : 'notes'} · 1 couldn't be read`);
        expect(s.pick()).toBeNull();
    });
    it('switches same-book notes without replacing dated rows or losing focus and restores on clear', async () => {
        const s = await archive(6), first = s.pick()!, control = s.another()!, before = s.rows();
        expect(control.textContent).toBe('Another highlight');
        control.focus();control.click();
        const next = s.pick()!, line = Number(next.dataset.line);
        expect([first.dataset.line, next.dataset.line].sort()).toEqual(['5', '6']);
        expect(document.activeElement).toBe(control);
        expect(s.root.querySelector('[role=status]')?.textContent).toBe('Little Women · ' + s.entries[line - 1].note);
        expect(s.rows().every((row, i) => row === before[i])).toBe(true);
        next.querySelector<HTMLElement>('.lmg-source-link')!.click();
        expect(s.mock.opened).toEqual([{file: s.file, options: {eState: {line}}}]);
        s.root.querySelector<HTMLButtonElement>('.lrv-toggle button')!.click();
        expect(s.pick()).toBeNull();
        s.root.querySelector<HTMLButtonElement>('.lrv-toggle button')!.click();
        await vi.waitFor(() => expect(s.pick()?.dataset.line).toBe(String(line)));
        expect(s.scan).toHaveBeenCalledTimes(1);
        expect(s.failed).not.toHaveBeenCalled();
    });
    it('reconciles a moved annotation and removes an ineligible selection after a loading snapshot', async () => {
        const s = await archive(6);
        const chosen = s.entries[Number(s.pick()!.dataset.line) - 1];
        s.publish('loading');
        expect(s.pick()).toBeNull();
        s.entries[chosen.line - 1] = {...chosen, line: 9};
        s.publish();
        await vi.waitFor(() => expect(s.pick()?.dataset.line).toBe('9'));
        s.entries[chosen.line - 1] = {...chosen, line: 9, note: 'Short'};
        s.publish();
        await vi.waitFor(() => expect(s.pick()?.querySelector('.lmg-note')?.textContent).toBe(s.entries[chosen.line === 5 ? 5 : 4].note));
        expect(s.another()).toBeNull();
    });
    it('updates the quotation and text after an edit at the same line and removes a deleted pick', async () => {
        const s = await archive(5);
        const old = s.rows()[4];
        s.entries[4] = {...s.entries[4], note: 'An entirely different note today', quote: 'New quotation',
            highlight: {...s.entries[4].highlight!, quote: 'New quotation'}};
        s.publish();
        await vi.waitFor(() => expect(s.pick()?.querySelector('.lmg-note')?.textContent).toBe(s.entries[4].note));
        expect(s.pick()?.querySelector('.lmg-quote')?.textContent).toBe('New quotation');
        await vi.waitFor(() => expect(s.rows()[4]?.querySelector('.lmg-note')?.textContent).toBe(s.entries[4].note));
        expect(s.rows()).toHaveLength(5);
        s.entries[4] = {...s.entries[4], note: 'Another change to this annotation'};
        s.publish();
        await vi.waitFor(() => expect(s.rows().map(row => row.querySelector('.lmg-note')?.textContent)).toEqual(s.entries.map(entry => entry.note)));
        old.querySelector<HTMLElement>('.lmg-link')!.click();
        old.querySelector<HTMLElement>('.lmg-source-link')!.click();
        old.querySelector<HTMLElement>('.lmg-add')!.click();
        expect(s.mock.opened).toEqual([]);
        expect(openSlotboxSheet).not.toHaveBeenCalled();
        s.entries.pop();
        s.publish();
        expect(s.root.querySelector('[data-year=pick]')).toBeNull();
    });
    it('retires moved lines and reconciles evicted nodes after an explicit refresh', async () => {
        const s = await archive(5), old = s.rows()[0];
        s.entries[0] = {...s.entries[0], line: 10};
        s.publish();
        await vi.waitFor(() => expect(s.rows().map(row => row.getAttribute('data-line'))).toEqual(['2', '3', '4', '5', '10']));
        old.querySelector<HTMLElement>('.lmg-add')!.click();
        old.querySelector<HTMLElement>('.lmg-link')!.click();
        expect(s.mock.opened).toEqual([]);
        expect(openSlotboxSheet).not.toHaveBeenCalled();
        const previous = s.rows()[0];
        s.view.refresh([s.file.path]);
        await vi.waitFor(() => expect(s.rows()[0]).not.toBe(previous));
        await vi.waitFor(() => expect(s.rows().map(row => row.getAttribute('data-line'))).toEqual(['2', '3', '4', '5', '10']));
        expect(previous.isConnected).toBe(false);
    });
    it('blocks retained actions and rotation while stale and resumes on a settled snapshot', async () => {
        const s = await archive(6), pick = s.pick()!, old = s.rows()[0], another = s.another()!;
        s.publish('stale');
        old.querySelector<HTMLElement>('.lmg-link')!.click();
        old.querySelector<HTMLElement>('.lmg-source-link')!.click();
        old.querySelector<HTMLElement>('.lmg-add')!.click();
        another.click();
        expect(s.mock.opened).toEqual([]);
        expect(openSlotboxSheet).not.toHaveBeenCalled();
        expect(s.pick()).toBeNull();
        s.entries[0] = {...s.entries[0], note: 'Edited first entry in the archive'};
        s.publish('complete');
        await vi.waitFor(() => expect(s.rows()[0]?.querySelector('.lmg-note')?.textContent).toBe(s.entries[0].note));
        expect(s.count()).toBe('6 notes · 1 source');
        expect(s.pick()?.dataset.line).toBe(pick.dataset.line);
        s.rows()[0].querySelector<HTMLElement>('.lmg-link')!.click();
        expect(s.mock.opened).toEqual([{file: s.file, options: {eState: {line: 1}}}]);
    });
    it('preserves an open draft across unchanged reprojections, rejecting a replaced file', async () => {
        const s = await archive(5);
        s.rows()[4].querySelector<HTMLElement>('.lmg-add')!.click();
        const canSave = vi.mocked(openSlotboxSheet).mock.calls[0][5]!;
        expect(canSave()).toBe(true);
        s.entries[4] = {...s.entries[4], highlight: {...s.entries[4].highlight!}};
        s.publish();
        expect(canSave()).toBe(true);
        s.mock.addFile(s.file.path, 'Another edition');
        expect(canSave()).toBe(false);
    });
    it('ignores retired controls and late actions after switching or closing', async () => {
        const s = await archive(6), control = s.another()!;
        const old = s.pick()!.querySelector<HTMLAnchorElement>('.lmg-source-link')!;
        let finish!: (value: Map<string, unknown>) => void;
        s.slotbox.forSource.mockReturnValueOnce(new Promise(resolve => {finish = resolve;}));
        control.click();
        old.click();
        expect(s.mock.opened).toEqual([]);
        const pending = s.pick()!;
        control.click();
        finish(new Map());
        await vi.waitFor(() => expect(s.pick()?.querySelector('.lmg-add')).toBeTruthy());
        expect(pending.querySelector('.lmg-add')).toBeNull();
        const last = s.pick();
        s.scope.unload();
        control.click();
        expect(s.pick()).toBe(last);
        expect(s.failed).not.toHaveBeenCalled();
    });
    it('keeps the expanded year and scroller when switching', async () => {
        const s = await archive(22);
        s.root.addClass('cm-scroller');
        s.root.querySelector<HTMLButtonElement>('.library-see-all')!.click();
        await vi.waitFor(() => expect(s.rows()).toHaveLength(22));
        s.root.scrollTop = 99;
        s.another()!.click();
        expect(s.root.scrollTop).toBe(99);
        expect(s.rows()).toHaveLength(22);
        expect(s.root.querySelector('.library-see-all')?.getAttribute('aria-expanded')).toBe('true');
    });
});

async function mountedArchive() {
    const mock = createMockApp(), root = document.body.createDiv(), scope = new Component();
    const folder = new TFolder('Library/Books'), page = mock.addFile('Highlights.md', '');
    mock.files.set(folder.path, folder);
    Object.assign(mock.app.vault, {getFolderByPath: (path: string) => path === folder.path ? folder : null});
    Object.assign(mock.app.metadataCache, {on: mock.raw.vault.on, offref: mock.raw.vault.offref,
        getFileCache: () => ({frontmatter: {Type: 'book'}})});
    const add = (title: string) => {
        const file = mock.addFile(folder.path + '/' + title + '.md', [
            '---', 'Type: book', '---', '## Highlights', '> Passage', '', '**Note: ' + title + ' annotation**'
        ].join('\n'));
        folder.children.push(file);
        return file;
    };
    const original = add('Original');
    const slotbox = {subscribe: () => () => {}, forSource: async () => new Map()};
    const row = (path: string) => root.querySelector<HTMLElement>(`.lmg-row[data-path="${path}"]`);
    scope.load();
    try {
        await mountDashboardView(root, page as never, 'library-highlights', {}, scope as never, {
            app: mock.app, api: {} as never, slotbox: slotbox as never, readBookFolders: () => ({revision: 1, selection: undefined}),
            index: {ready: Promise.resolve(), rows: () => [], premiseOf: async () => ''}
        });
        await vi.waitFor(() => expect(root.querySelector('.library-highlights[aria-busy=false]')).toBeTruthy());
        expect(row(original.path)).toBeTruthy();
        const results = root.querySelector<HTMLElement>('.lmg-results')!;
        return {mock, root, scope, folder, add, original, row, results};
    } catch (error) {
        scope.unload();
        throw error;
    }
}

it('reconciles a newly indexed book across a detached Reading block and its metadata debounce', async () => {
    const {mock, root, scope, add, original, row, results} = await mountedArchive();
    try {
        root.remove();
        const added = add('Added');
        mock.emit('create', added);
        mock.emit('changed', added);
        mock.emit('resolved');
        expect(results.inert).toBe(true);
        // Reading can reattach this very same block after the 600 ms debounce,
        // without a further metadata event or a new mount.
        await new Promise(resolve => window.setTimeout(resolve, 650));
        document.body.append(root);
        await vi.waitFor(() => expect(results.inert).toBe(false));
        await vi.waitFor(() => expect(row(added.path)).toBeTruthy());
        expect(root.querySelector('.lhm-count')?.textContent).toBe('2 notes · 2 sources');
        for (const file of [original, added]) {
            const current = row(file.path)!;
            expect(current.querySelector('.lmg-note')?.textContent).toBe(file.basename + ' annotation');
            current.querySelector<HTMLElement>('.lmg-link')!.click();
            current.querySelector<HTMLElement>('.lmg-add')!.click();
        }
        expect(mock.opened.map(entry => entry.file)).toEqual([original, added]);
        expect(vi.mocked(openSlotboxSheet).mock.calls.map(call => call[1])).toEqual([original, added]);
        expect(mock.writes).toEqual([]);
    } finally {
        scope.unload();
    }
});

it('keeps the archive active through cover creation and modification without reading the image', async () => {
    const {mock, scope, folder, original, row, results} = await mountedArchive();
    try {
        const read = vi.spyOn(mock.app.vault, 'cachedRead');
        const image = mock.addFile(folder.path + '/cover.png', '');
        folder.children.push(image);
        for (const event of ['create', 'modify']) {
            mock.emit(event, image);
            expect(results.inert).toBe(false);
        }
        row(original.path)!.querySelector<HTMLElement>('.lmg-link')!.click();
        expect(mock.opened.map(entry => entry.file)).toEqual([original]);
        expect(read).not.toHaveBeenCalled();
    } finally {
        scope.unload();
    }
});

it('reconciles a newly created book subfolder without waiting for a metadata event', async () => {
    const {mock, scope, folder, original, row, results} = await mountedArchive();
    try {
        const nested = new TFolder(folder.path + '/Novels');
        mock.files.set(nested.path, nested);
        folder.children.push(nested);
        const added = mock.addFile(nested.path + '/Another.md', mock.texts.get(original.path)!);
        nested.children.push(added);
        mock.emit('create', nested);
        await vi.waitFor(() => expect(results.inert).toBe(false));
        await vi.waitFor(() => expect(row(added.path)).toBeTruthy());
        row(added.path)!.querySelector<HTMLElement>('.lmg-link')!.click();
        expect(mock.opened.map(entry => entry.file)).toEqual([added]);
    } finally {
        scope.unload();
    }
});
