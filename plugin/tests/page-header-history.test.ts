import {afterEach, expect, it, vi} from 'vitest';
import {Component, MarkdownView} from 'obsidian';
import type LibraryPlugin from '../src/main';
import {mountPageHeader, type HeaderDeps, type HeaderHistory} from '../src/page-header';
import {headerDeps} from '../src/plugin-deps';
import {createMockApp, installObsidianDom, Notice} from './obsidian-mock';

afterEach(() => {
    document.body.replaceChildren();
    Notice.shown.length = 0;
    vi.unstubAllGlobals();
});

async function book() {
    installObsidianDom();
    vi.stubGlobal('createSvg', () => Object.assign(document.createElement('svg'), {createSvg: () => document.createElement('path')}));
    const vault = createMockApp(), path = 'Books/Island.md';
    const folder = await vault.raw.vault.createFolder('Books');
    Object.assign(vault.raw.vault, {configDir: '.obsidian', getFolderByPath: (name: string) => name === folder.path ? folder : null});
    vault.writes.length = 0;
    const file = vault.addFile(path, '## Reading log\n');
    Object.assign(vault.raw.metadataCache, {getFileCache: () => ({frontmatter: {}, headings: [
        {heading: 'Reading log', level: 2, position: {start: {line: 0}}}
    ]})});
    vault.setActive(vault.addFile('Movies/Island.md', ''));
    const root = document.body.createDiv();
    const view = Object.assign(Object.create(MarkdownView.prototype), {file, containerEl: document.body});
    Object.assign(vault.raw.workspace, {getLeavesOfType: () => [{view}]});
    const show = vi.fn((_target: HeaderHistory, _invoker: HTMLButtonElement) => {});
    const index = {isReady: true, mediaScopeRevision: 1, scopedFolderPath: () => 'Books', isScopedMember: () => true};
    const plugin = {
        app: vault.app, runtimeReady: true, librarySuggest: {}, api: {}, playlistActivity: () => () => true,
        readMediaFolderRevision: () => ({revision: 1, selection: {version: 1, paths: {book: 'Books'}}}),
        showHeaderHistory: show, index
    } as unknown as LibraryPlugin;
    const pages = {kindOf: () => 'book', fmOf: () => ({Type: 'book', Title: 'Island', Status: 'Reading',
        Pages: 200, 'Current Page': 100, Author: []}), sourceOf: () => file,
        year: () => '', names: () => [], coverCandidates: () => [], formatDate: () => ''};
    const deps = {app: vault.app, bindHistory: headerDeps(plugin).bindHistory, bindAppearance: () => () => {},
        pages: async () => pages, images: {display: () => null}, actions: {supports: () => true, plexOnline: () => null}} as unknown as HeaderDeps;
    const scope = new Component();
    scope.load();
    await mountPageHeader(root, file as never, scope, deps);
    const link = root.querySelector<HTMLButtonElement>('button.lh-title-history')!;
    return {vault, file, root, link, show, scope, index, view, pages};
}

it('opens only the owning book, independently of the active title and progress meter', async () => {
    const {vault, file, root, link, show, scope} = await book();
    expect(root.querySelectorAll('button.lh-title-history')).toHaveLength(1);
    expect(link.textContent).toBe('History');
    expect(link.nextElementSibling?.textContent).toBe('50%');
    root.querySelector<HTMLElement>('.lh-bar')!.click();
    expect(show).not.toHaveBeenCalled();
    link.click();
    const [target, invoker] = show.mock.calls[0];
    expect(invoker).toBe(link);
    expect(target.file).toBe(file);
    expect(target.medium).toBe('book');
    expect(target.path).toBe(file.path);
    expect(target.current()).toBe(true);
    scope.unload();
    expect(target.current()).toBe(false);
    link.click();
    expect(show).toHaveBeenCalledTimes(1);
    expect(vault.writes).toEqual([]);
});

it.each(['replacement', 'owner', 'scope', 'kind'])('refuses a changed %s on click and at delayed handoff', async change => {
    const {vault, file, link, show, index, scope, view, pages} = await book();
    link.click();
    const [target] = show.mock.calls[0];
    if (change === 'replacement') vault.addFile(file.path, '');
    if (change === 'owner') view.file = null;
    if (change === 'scope') index.mediaScopeRevision++;
    if (change === 'kind') pages.kindOf = () => 'game';
    expect(target.current()).toBe(false);
    link.click();
    expect(show).toHaveBeenCalledTimes(1);
    expect(vault.writes).toEqual([]);
    scope.unload();
});

it('keeps the same History control with Reading in a compact pane and the page count on wide layouts', async () => {
    const callbacks = new Map<Element, ResizeObserverCallback>();
    vi.stubGlobal('ResizeObserver', class {
        constructor(private callback: ResizeObserverCallback) {}
        observe(target: Element) {callbacks.set(target, this.callback);}
        disconnect() {}
    });
    const {root, link, scope, show} = await book();
    const line = root.querySelector('.library-header-progress')!;
    const resize = (width: number) => callbacks.get(line)!([{contentRect: {width}} as ResizeObserverEntry], {} as ResizeObserver);
    expect(link.querySelector('[data-icon="history"]')).toBeTruthy();
    expect(root.querySelector('[data-tool="Reading log"] [data-icon="list"]')).toBeTruthy();
    link.focus();
    resize(318);
    expect(link.parentElement).toBe(line.querySelector('.library-header-chips'));
    expect(line.querySelector('.lh-progress-label')?.nextElementSibling?.textContent).toBe('50%');
    expect(document.activeElement).toBe(link);
    link.click();
    expect(show).toHaveBeenCalledTimes(1);
    resize(540);
    expect(link.previousElementSibling?.textContent).toBe('Page 100 of 200');
    expect(link.nextElementSibling?.textContent).toBe('50%');
    expect(document.activeElement).toBe(link);
    scope.unload();
});
