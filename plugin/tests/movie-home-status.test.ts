import {afterEach, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {mountDashboardView, type DashboardDeps} from '../src/dashboard-views';
import {DEFAULT_SETTINGS} from '../src/settings';
import {bindMediaCustomization, defaultCustomizationDraft, moviePart, refreshMediaCustomization, storedMediaCustomization} from '../src/media-customization';
import * as display from '../src/movie-status-display';
import {Component, createMockApp, installObsidianDom} from './obsidian-mock';

installObsidianDom();
Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value(this: HTMLElement, text: string) {this.append(text);}});
afterEach(() => {vi.restoreAllMocks(); document.body.replaceChildren();});

async function home(withMovies = true) {
    const {app, addFile, writes} = createMockApp();
    const root = document.body.createDiv(), scope = new Component();
    scope.load();
    const saved = structuredClone(DEFAULT_SETTINGS), draft = defaultCustomizationDraft(), settings = draft.profiles.movie;
    scope.register(bindMediaCustomization(app, () => saved));
    const refresh = () => {
        saved.movieCustomization = moviePart(settings);
        saved.mediaCustomization = storedMediaCustomization(draft);
        refreshMediaCustomization(app);
    };
    const file = addFile('Library/Library.md', '# Home') as unknown as TFile;
    const row = (title: string, Type: string, Status: string, Rating = '') => ({
        file: addFile(title + '.md', ''), title, year: '2026',
        frontmatter: {Type, Status, Rating, Favorite:true, 'Date Added':'2026-12-01'},
    });
    const movies = withMovies ? [row('Friday', 'movie', 'Queue'), row('Sunday', 'movie', 'Completed', 'A')] : [];
    const books = [row('Novel', 'book', 'Queue')];
    const rows = vi.fn((kind:string) => kind === 'book' ? books : kind === 'movie' ? movies : []);
    const cover = vi.fn(() => 'app://test/poster.jpg');
    let redraw!: () => void;
    const deps = {
        app,
        api: {pages: {sourceOf: (target:TFile) => target}, props: {frontmatter: () => ({display_cover:'poster.jpg'})}, images: {display: cover}},
        index: {ready: Promise.resolve(), rows, on: () => () => {}},
        sorted: {keys: () => new Set(), followingPaths: () => [], subscribe: (draw: () => void) => {redraw = draw; return () => {};}},
    } as unknown as DashboardDeps;
    await mountDashboardView(root, file, 'library-home', {}, scope as never, deps);
    const poster = (title: string) => [...root.querySelectorAll('.lhm-section')]
        .find(card => card.querySelector('.lhm-title')?.textContent === 'Recently added')!
        .querySelector<HTMLElement>(`a[data-href="${title}.md"]`)!;
    return {scope, settings, refresh, bookSettings: draft.profiles.book, poster, cover, rows, root, redraw, writes};
}

it('updates only affected Recently added Movie statuses through a label change and Undo', async () => {
    const f = await home();
    try {
        const film = f.poster('Friday'), book = f.poster('Novel'), graded = f.poster('Sunday');
        const image = film.querySelector('img')!, strip = film.parentElement!;
        const word = (el: HTMLElement) => el.querySelector('.library-cover-word');
        const original = word(film), bookWord = word(book), gradedPill = graded.querySelector('.library-status');
        expect(original?.textContent).toBe('Queue');
        expect(gradedPill?.querySelector('.library-visually-hidden')?.textContent).toBe('Watched');
        const filter = f.root.querySelectorAll<HTMLButtonElement>('.lhm-view button')[1];
        filter.click();
        filter.focus();
        strip.scrollLeft = 64;
        f.rows.mockClear();
        f.cover.mockClear();

        f.settings.widgets.stills = false;
        f.refresh();
        f.settings.labels.Backlog = 'Later';
        f.refresh();
        expect(word(film)).toBe(original);
        f.settings.labels.Queue = 'Up next';
        f.refresh();
        expect(word(film)?.textContent).toBe('Up next');
        expect(word(book)).toBe(bookWord);
        expect(word(book)?.textContent).toBe('Queue');
        expect(graded.querySelector('.library-status')).toBe(gradedPill);
        expect(f.poster('Friday')).toBe(film);
        expect(film.querySelector('img')).toBe(image);
        expect(strip.scrollLeft).toBe(64);
        expect(document.activeElement).toBe(filter);
        expect(filter.getAttribute('aria-checked')).toBe('true');

        f.settings.labels.Completed = 'Seen';
        f.refresh();
        expect(graded.querySelector('.library-status .library-visually-hidden')?.textContent).toBe('Seen');
        expect(graded.querySelector('.library-cover-grade')?.textContent).toBe('A');
        image.dispatchEvent(new Event('error'));
        expect(word(film)?.textContent).toBe('Up next');
        // The host can retain the same tree while another tab is active.
        f.root.remove();
        f.settings.labels = defaultCustomizationDraft().profiles.movie.labels;
        f.refresh();
        document.body.append(f.root);
        expect(f.poster('Friday')).toBe(film);
        expect(word(film)?.textContent).toBe('Queue');
        expect(graded.querySelector('.library-status .library-visually-hidden')?.textContent).toBe('Watched');
        expect(f.rows).not.toHaveBeenCalled();
        expect(f.cover).not.toHaveBeenCalled();
        expect(f.writes).toEqual([]);
    } finally { f.scope.unload(); }
});

it('subscribes to all media labels once per Home and releases on replacement and unload', async () => {
    const watch = display.watchMediaLabels, released = vi.fn();
    const subscriptions = vi.spyOn(display, 'watchMediaLabels').mockImplementation((app, change, medium) => {
        const stop = watch(app, change, medium);
        return () => {stop(); released();};
    });
    const books = await home(false);
    try {
        expect(subscriptions).toHaveBeenCalledTimes(1);
        expect(subscriptions.mock.calls[0][2]).toBeUndefined();
        const novel = books.poster('Novel');
        books.bookSettings.labels.Queue = 'To read';
        books.refresh();
        expect(novel.querySelector('.library-cover-word')?.textContent).toBe('To read');
        expect(books.poster('Novel')).toBe(novel);
    } finally { books.scope.unload(); }
    expect(released).toHaveBeenCalledTimes(1);
    subscriptions.mockClear();
    released.mockClear();
    const f = await home();
    try {
        expect(subscriptions).toHaveBeenCalledTimes(1);
        expect(subscriptions.mock.calls[0][2]).toBeUndefined();
        const old = f.poster('Friday');
        f.redraw();
        expect(released).toHaveBeenCalledTimes(1);
        expect(subscriptions).toHaveBeenCalledTimes(2);
        f.settings.labels.Queue = 'Friday picks';
        f.refresh();
        expect(old.querySelector('.library-cover-word')?.textContent).toBe('Queue');
        expect(f.poster('Friday').querySelector('.library-cover-word')?.textContent).toBe('Friday picks');
        f.scope.unload();
        expect(released).toHaveBeenCalledTimes(2);
    } finally { f.scope.unload(); }
});

it('preserves unaffected list details during a Movie label change', async () => {
    const f = await home();
    try {
        const film = f.poster('Friday');
        film.closest('.lhm-section')!.querySelector<HTMLButtonElement>('[data-fd-value="list"]')!.click();
        const detail = (title:string) => f.poster(title).querySelector('.lhm-shelf-detail');
        const book = detail('Novel'), graded = detail('Sunday');
        expect(book?.textContent).toContain('Queue');
        expect(graded?.textContent).toContain('Watched');
        f.settings.labels.Queue = 'Up next';
        f.refresh();
        expect(detail('Friday')?.textContent).toContain('Up next');
        expect(detail('Novel')).toBe(book);
        expect(detail('Sunday')).toBe(graded);
        f.settings.labels = defaultCustomizationDraft().profiles.movie.labels;
        f.refresh();
        expect(detail('Friday')?.textContent).toContain('Queue');
        expect(detail('Novel')).toBe(book);
        expect(detail('Sunday')).toBe(graded);
    } finally { f.scope.unload(); }
});
