import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Component, type TFile, type WorkspaceLeaf} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {supportFixture} from './support-widget-fixture';
import {renderReviews} from '../src/reviews-view';
import {renderHighlights} from '../src/highlights-view';
import {NowView, type NowDependencies} from '../src/now-view';
import * as history from '../src/undo-toast';

vi.mock('obsidian', async original => {
    class SearchComponent {
        inputEl: HTMLInputElement;
        constructor(parent: HTMLElement) {this.inputEl = parent.createEl('input');}
        setPlaceholder(value: string) {this.inputEl.placeholder = value; return this;}
        setValue(value: string) {this.inputEl.value = value; return this;}
        onChange(fn: (value: string) => void) {this.inputEl.oninput = () => fn(this.inputEl.value); return this;}
    }
    class DropdownComponent {
        selectEl: HTMLSelectElement;
        constructor(parent: HTMLElement) {this.selectEl = parent.createEl('select');}
        setValue(value: string) {this.selectEl.value = value; return this;}
        onChange(fn: (value: string) => void) {this.selectEl.onchange = () => fn(this.selectEl.value); return this;}
    }
    class ToggleComponent {
        toggleEl: HTMLElement;
        constructor(parent: HTMLElement) {this.toggleEl = parent.createEl('button');}
        setValue(value: boolean) {this.toggleEl.setAttr('aria-pressed', String(value)); return this;}
        onChange(fn: (value: boolean) => void) {this.toggleEl.onclick = () => {const on = this.toggleEl.getAttr('aria-pressed') !== 'true'; this.setValue(on); fn(on);}; return this;}
    }
    return {...await original<object>(), SearchComponent, DropdownComponent, ToggleComponent};
});
vi.mock('../src/dashboard-hub', () => ({beginFolio: (root: HTMLElement, cls: string) => root.createDiv({cls})}));
vi.mock('../src/file-menu', () => ({attachFileMenu: vi.fn()}));
vi.mock('../src/tv-page-widgets', () => ({arrive: vi.fn()}));

beforeEach(() => {
    installObsidianDom();
    Object.defineProperty(HTMLElement.prototype, 'win', {get: () => window, configurable: true});
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {value: vi.fn(), configurable: true});
});
afterEach(() => {document.body.empty(); vi.unstubAllGlobals();});

it('changes queue and recent limits in the same pane and keeps both full lists accessible', async () => {
    const h = createMockApp(), prefs = supportFixture(h.app), root = document.body.createDiv();
    const rows = Array.from({length: 6}, (_, i) => ({file: h.addFile('Library/Books/Title ' + i + '.md', ''), title: 'Title ' + i,
        frontmatter: {Status: 'Queue', 'Queue Position': 6 - i, 'Next Step': 'Chapter 4'}}));
    const recent = [1, 2, 3].map(id => ({id, at: Date.now(), label: 'Edit ' + id, action: 'Undo', stale: false, busy: false}));
    vi.spyOn(history, 'recentChanges').mockReturnValue(recent);
    const openQueue = vi.fn(), openRecent = vi.fn();
    const deps = {app: h.app, index: {on: () => () => {}, rows: (key: string) => key === 'book' ? rows : []}, images: {display: () => null}, openQueue, openRecent} as unknown as NowDependencies;
    const active = () => root.querySelectorAll('.library-recent-row:not(.is-leaving)');
    const view = new NowView({} as WorkspaceLeaf, async () => deps);
    root.append(view.contentEl);
    await view.onOpen();
    const first = root.querySelector<HTMLButtonElement>('.library-now-row')!;
    expect(first.textContent).toContain('Title 5Book · Chapter 4');
    expect(root.querySelectorAll('.library-now-row')).toHaveLength(5);
    expect(active()).toHaveLength(3);
    first.focus();
    prefs.set('library', {'now.queue': '3', 'now.step': false, 'recent-changes.limit': '1'});
    await vi.waitFor(() => expect(active()).toHaveLength(1));
    expect(document.activeElement).toBe(first);
    expect(first.textContent).toBe('Title 5Book');
    expect(root.querySelectorAll('.library-now-row')).toHaveLength(3);
    expect(active()).toHaveLength(1);
    root.querySelector<HTMLButtonElement>('[data-fd-control="now-expand"]')!.click();
    expect(root.querySelectorAll('.library-now-row')).toHaveLength(6);
    root.querySelector<HTMLButtonElement>('[data-fd-control="now-collapse"]')!.click();
    expect(root.querySelectorAll('.library-now-row')).toHaveLength(3);
    root.querySelector<HTMLButtonElement>('.library-now-see:not(.library-kit)')!.click();
    root.querySelector<HTMLButtonElement>('.library-now-recent .library-now-see')!.click();
    expect(openQueue).toHaveBeenCalledOnce(); expect(openRecent).toHaveBeenCalledOnce();
    prefs.set('library', {'recent-changes.limit': undefined});
    await vi.waitFor(() => expect(active()).toHaveLength(3));
    expect(root.querySelector('.library-now-recent .library-now-see')).toBeNull();
    expect(h.writes).toEqual([]);
    await view.onClose();
    expect(root.querySelector('.library-now')).toBeNull();
});

it('updates cached, expanded, archive and deferred review rows without reading again or losing the filter', async () => {
    let showDeferred = () => {};
    vi.stubGlobal('IntersectionObserver', class {
        readonly targets = new Set<Element>();
        constructor(callback: IntersectionObserverCallback) {
            showDeferred = () => callback(Array.from(this.targets, target => ({target, isIntersecting: true})) as IntersectionObserverEntry[], this as unknown as IntersectionObserver);
        }
        observe(el: Element) {this.targets.add(el);}
        unobserve(el: Element) {this.targets.delete(el);}
        disconnect() {this.targets.clear();}
    });
    const h = createMockApp(), prefs = supportFixture(h.app), root = document.body.createDiv(), scope = new Component(); scope.load();
    const files = Array.from({length: 42}, (_, i) => h.addFile('Library/Movies/Film ' + i + '.md', '---\nType: movie\n---\n## Review\n' + 'A memorable ending. '.repeat(11)));
    const read = vi.spyOn(h.app.vault, 'cachedRead'), failed = vi.fn();
    const deps = {app: h.app, scope, cover: () => '', failed, collection: {files: () => files, kind: () => 'movie'},
        api: {props: {frontmatter: () => ({Rating: 'A', 'Date Watched': '2023-10-01'})}}} as unknown as Parameters<typeof renderReviews>[2];
    await renderReviews(root, files[0] as unknown as TFile, deps).ready;
    const count = read.mock.calls.length;
    expect(root.querySelector('.lrv-archive .library-review-grade')).not.toBeNull();
    expect(root.querySelector('.lrv-year .lrv-date')).not.toBeNull();
    const expand = root.querySelector<HTMLButtonElement>('.lrv-year .lrv-expand')!;
    expand.click();
    await vi.waitFor(() => expect(root.querySelector('.lrv-markdown')?.textContent).toContain('A memorable ending.'));
    prefs.set('library', {'reviews.grade': false});
    expect(root.querySelector('.library-review-grade')).toBeNull();
    expect(root.querySelector('.lrv-date')).not.toBeNull();
    prefs.set('library', {'reviews.date': false});
    showDeferred();
    await vi.waitFor(() => expect(root.querySelectorAll('.lrv-year .lrv-row')).toHaveLength(42));
    expect(root.querySelector('.library-review-grade,.lrv-date')).toBeNull();
    expect(expand.isConnected).toBe(true);
    expect(expand.getAttribute('aria-expanded')).toBe('true');
    const input = root.querySelector('input')!;
    input.value = 'memorable'; input.dispatchEvent(new Event('input'));
    prefs.set('library', {'reviews.date': undefined, 'reviews.grade': undefined});
    expect(input.value).toBe('memorable');
    expect(root.querySelector('.lrv-year .lrv-date')).not.toBeNull();
    expect(root.querySelector('.lrv-year .library-review-grade')).not.toBeNull();
    expect(read).toHaveBeenCalledTimes(count);
    expect(failed).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
    scope.unload();
});

it('limits Highlights by year while keeping the featured passage, filters, expansion and source links', async () => {
    const h = createMockApp(), prefs = supportFixture(h.app), root = document.body.createDiv(), scope = new Component(); scope.load();
    const file = h.addFile('Library/Books/Sample.md', '') as unknown as TFile;
    const entries = Array.from({length: 22}, (_, line) => ({path: file.path, line, note: 'A long passage in chapter ' + line, quote: 'Quoted text', title: 'Sample', book: true, highlight: null, outlet: '', topic: '', date: '2022-10-01'}));
    const scan = vi.fn(async () => {}), failed = vi.fn();
    const deps = {app: h.app, scope, failed, index: {watch: vi.fn(), scan, subscribe: () => () => {},
        snapshot: () => ({sources: [{path: file.path, entries}], failed: [], eligible: 1, status: 'ready'})}, slotbox: {subscribe: () => () => {}}} as unknown as Parameters<typeof renderHighlights>[2];
    await renderHighlights(root, file, deps).ready;
    const visible = () => root.querySelectorAll('[data-year="2022"] .lmg-row');
    expect(visible()).toHaveLength(20);
    const featured = root.querySelector('.is-pick .lmg-source-link');
    expect(featured?.getAttribute('href')).toBe(file.path);
    prefs.set('library', {'highlights.limit': '5'});
    await vi.waitFor(() => expect(visible()).toHaveLength(5));
    const more = root.querySelector<HTMLButtonElement>('.library-see-all')!;
    more.click();
    await vi.waitFor(() => expect(visible()).toHaveLength(22));
    prefs.set('library', {'highlights.limit': '10'});
    expect(more.getAttribute('aria-expanded')).toBe('true');
    more.click();
    await vi.waitFor(() => expect(visible()).toHaveLength(10));
    expect(featured?.isConnected).toBe(true);
    const input = root.querySelector('input')!;
    input.value = 'chapter'; input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(root.querySelectorAll('[data-year="filtered"] .lmg-row')).toHaveLength(22));
    prefs.set('library', {'highlights.limit': undefined});
    expect(input.value).toBe('chapter');
    root.querySelector<HTMLAnchorElement>('.lmg-source-link')!.click();
    expect(h.opened[0]?.file).toBe(file);
    expect(scan).toHaveBeenCalledOnce();
    expect(failed).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
    scope.unload();
});
