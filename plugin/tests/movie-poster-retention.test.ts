import {afterEach, expect, it, vi} from 'vitest';
import {MarkdownView, type TFile, type WorkspaceLeaf} from 'obsidian';
import {AutoHeader} from '../src/auto-header';
import {registerPlainMarkdown} from '../src/plugin-page-chrome';
import {bindMovieCustomization, defaultMovieCustomization, refreshMovieCustomization} from '../src/movie-customization';
import {collectionPosterSignals} from '../src/movie-status-display';
import {paintPosterSignals} from '../src/poster-signals';
import {mountMoreLikeThis} from '../src/more-like-this-view';
import {HiddenStore} from '../src/hidden-store';
import {createMockApp, installObsidianDom} from './obsidian-mock';

installObsidianDom();
afterEach(() => {document.body.replaceChildren(); vi.unstubAllGlobals();});

it.each([
    ['Library/People/Example.md', 'person', false],
    ['My places/Harbor.md', 'Movie Theater', true],
] as const)('refreshes an existing poster header at %s, including a parked reading pane', async (path, Type, park) => {
    const h = createMockApp(), file = h.addFile(path, '# Example') as unknown as TFile;
    const config = defaultMovieCustomization(), unbind = bindMovieCustomization(h.app, () => config);
    const containerEl = document.body.createDiv();
    const sizer = containerEl.createDiv({cls: 'markdown-reading-view'}).createDiv({cls: 'markdown-preview-sizer'});
    const home = sizer.createDiv({cls: 'mod-header'});
    const view = Object.assign(new MarkdownView({} as WorkspaceLeaf), {containerEl, file, getMode: () => 'preview',
        getState: () => ({source: false}), previewMode: {rerender: vi.fn()}});
    Object.assign(h.app.workspace, {getLeavesOfType: () => [{view}], onLayoutReady: () => {}});
    Object.assign(h.raw.metadataCache, {on: h.raw.vault.on, offref: h.raw.vault.offref, getFileCache: () => ({frontmatter: {Type}})});
    const mount = vi.fn(async (root: HTMLElement) => {
        root.addClass('library-header');
        root.createEl('h1', {cls: 'library-header-title', text: 'Example'});
        paintPosterSignals(root.createDiv(), collectionPosterSignals(h.app, {Type: 'movie', Status: 'Queue'}, 'movie'));
    });
    const header = new AutoHeader({app: h.app, likely: () => true, eligible: () => true, ready: () => true, mount});
    const cleanup: Array<() => void> = [];
    const plugin = {app: h.app, settings: {productionHeader: true, renderBlocks: true, plainMarkdown: false}, runtimeReady: true,
        register: (release: () => void) => cleanup.push(release), readMediaFolderRevision: () => ({revision: 1}),
        refreshMediaPages: undefined as (() => void) | undefined};
    const text = () => sizer.querySelector('.library-cover-word')?.textContent;
    const change = (label: string) => {
        config.labels.Queue = label;
        refreshMovieCustomization(h.app);
        plugin.refreshMediaPages?.();
    };
    try {
        header.load();
        registerPlainMarkdown(plugin as never, header, vi.fn());
        await header.refresh();
        await vi.waitFor(() => expect(text()).toBe('Queue'));
        const host = home.querySelector('.library-auto-header');
        config.widgets.stills = false;
        plugin.refreshMediaPages?.();
        await header.refresh();
        expect(mount).toHaveBeenCalledOnce();
        if (park) {
            home.remove();
            await Promise.resolve();
            await header.refresh();
        }
        change('Tonight');
        if (park) {
            await header.refresh();
            expect(mount).toHaveBeenCalledOnce();
            sizer.createDiv({cls: 'mod-header'});
        }
        await vi.waitFor(() => expect(text()).toBe('Tonight'));
        expect(sizer.querySelector('.library-auto-header')).toBe(host);
        change('Queue');
        await vi.waitFor(() => expect(text()).toBe('Queue'));
        change('Tonight');
        await vi.waitFor(() => expect(text()).toBe('Tonight'));
        cleanup.splice(0).forEach(release => release());
        expect(plugin.refreshMediaPages).toBeUndefined();
    } finally {cleanup.forEach(release => release()); header.unload(); unbind();}
});

it('repaints cached Movie recommendations on label changes only and stops on destroy', () => {
    const h = createMockApp(), config = defaultMovieCustomization(), unbind = bindMovieCustomization(h.app, () => config);
    const file = h.addFile('Library/Movies/Start.md', '') as unknown as TFile;
    const next = h.addFile('Library/Movies/Next.md', '') as unknown as TFile;
    Object.assign(h.raw.metadataCache, {getFileCache: () => ({frontmatter: {Type: 'movie', tmdb_id: 2}})});
    const host = document.body.createDiv(), recommendations = vi.fn();
    const rows = vi.fn(() => [{file: next, title: 'Next', year: '1980', frontmatter: {Type: 'movie', Status: 'Queue', tmdb_id: 3}}]);
    const hidden = new HiddenStore({read: () => ({}), write: async () => {}});
    const handle = mountMoreLikeThis(host, file, {app: h.app, kindOf: () => 'movie', hidden, rows,
        providers: {tmdb: {recommendations}} as never, openAdd: vi.fn(), cover: () => '',
        session: {sources: new Map([['movie:2', [{title: 'Next', year: '1980', cover: '', id: 3}]]]),
            pending: new Map(), empty: new Set(), painted: new Set()}});
    const text = () => host.querySelector('.library-cover-word')?.textContent;
    try {
        expect(text()).toBe('Queue');
        config.widgets.release = false;
        refreshMovieCustomization(h.app);
        expect(rows).toHaveBeenCalledOnce();
        for (const label of ['Tonight', 'Queue', 'Tonight']) {
            config.labels.Queue = label;
            refreshMovieCustomization(h.app);
            expect(text()).toBe(label);
        }
        handle.destroy();
        config.labels.Queue = 'After close';
        refreshMovieCustomization(h.app);
        hidden.changed();
        expect(text()).toBe('Tonight');
        expect(rows).toHaveBeenCalledTimes(4);
        expect(recommendations).not.toHaveBeenCalled();
    } finally {handle.destroy(); unbind();}
});
