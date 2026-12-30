import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Component, type TFile} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {CompanyIndex, renderCompanies} from '../src/credits-widget';
import {renderConnections} from '../src/connections-view';
import {PINNED} from '../src/connections-core';
import {bindMovieCustomization, defaultMovieCustomization, refreshMovieCustomization} from '../src/movie-customization';

const cleanup: Array<() => void> = [];
beforeEach(() => installObsidianDom());
afterEach(() => {cleanup.splice(0).forEach(fn => fn()); document.body.empty();});

function fixture() {
    const h = createMockApp(), scope = new Component(), root = document.body.createDiv();
    scope.load();
    Object.assign(h.raw, {saveLocalStorage: vi.fn()});
    const config = defaultMovieCustomization();
    config.labels.Queue = 'Friday picks';
    cleanup.push(() => scope.unload(), bindMovieCustomization(h.app, () => config));
    const metadata = new Map<string, Record<string, unknown>>();
    h.raw.metadataCache.getFileCache = file => ({frontmatter: metadata.get(file.path) ?? {}});
    const note = (path: string, fm: Record<string, unknown>) => {
        metadata.set(path, fm);
        return h.addFile(path, '') as unknown as TFile;
    };
    const cover = vi.fn(() => 'app://poster');
    const deps = {app: h.app, cover, isMobile: () => false, edits: {} as never,
        search: () => null, productionActions: () => null, canCurate: () => false};
    const refresh = () => refreshMovieCustomization(h.app);
    const texts = (selector: string) => Array.from(root.querySelectorAll(selector), el => el.textContent);
    return {app: h.app, scope, root, config, note, cover, deps, refresh, texts};
}

it.each(['book', 'game', 'tv-show'] as const)('keeps mixed pins in sync across retained %s cards, table and unload', kind => {
    const {scope, root, config, note, cover, deps, refresh, texts} = fixture();
    const folder = {book: 'Books', game: 'Video Games', 'tv-show': 'TV'}[kind];
    const source = note(`Library/${folder}/Source.md`, {Type: kind === 'tv-show' ? 'tv' : kind, Series: kind === 'tv-show',
        [PINNED]: ['[[Other film]]', '[[Novel]]']});
    note('Library/Movies/Other film.md', {Type: 'movie', Status: 'Queue'});
    note('Library/Books/Novel.md', {Type: 'book', Status: 'Queue'});
    renderConnections(root, source, kind, {...deps, index: {rows: () => []} as never, kindOf: () => kind}, scope);
    expect(texts('.library-cover-word')).toEqual(['Friday picks', 'Queue']);
    const image = root.querySelector('img')!, art = image.parentElement!, signals = art.querySelector('.library-cover-signals');
    const book = root.querySelectorAll('.library-company-cover')[1], bookImage = book.querySelector('img');
    expect(bookImage).toBeTruthy();
    config.widgets.stills = false; refresh();
    expect(art.querySelector('.library-cover-signals')).toBe(signals);
    config.labels.Queue = 'Coming soon'; refresh();
    expect(texts('.library-cover-word')).toEqual(['Coming soon', 'Queue']);
    expect(root.querySelector('img')).toBe(image);
    expect(root.querySelectorAll('.library-company-cover')[1]).toBe(book);
    expect(book.querySelector('img')).toBe(bookImage);
    root.querySelector<HTMLButtonElement>('[data-layout=table]')!.click();
    expect(texts('tbody .is-status')).toEqual(['Coming soon', 'Queue']);
    const cell = root.querySelector('tbody .is-status'), bookRow = root.querySelectorAll('tbody tr')[1];
    config.labels.Queue = 'Friday picks'; refresh();
    expect(texts('tbody .is-status')).toEqual(['Friday picks', 'Queue']);
    expect(root.querySelector('tbody .is-status')).toBe(cell);
    expect(root.querySelectorAll('tbody tr')[1]).toBe(bookRow);
    expect(art.textContent).toContain('Coming soon');
    scope.unload();
    config.labels.Queue = 'After close'; refresh();
    expect(cell?.textContent).toBe('Friday picks');
    expect(cover).toHaveBeenCalledTimes(2);
});

it('updates scoped Movie cards without requesting artwork and stops on unload', () => {
    const {scope, root, config, note, cover, deps, refresh, texts} = fixture();
    const rows = [{Type: 'movie', [PINNED]: ['[[Other film]]']}, {Type: 'movie', Status: 'Queue'}].map((frontmatter, i) => {
        const file = note(i ? 'Cinema/Other film.md' : 'Cinema/Source.md', frontmatter);
        return {file, frontmatter, title: file.basename, year: ''};
    });
    const index = {rows: () => rows, scopedFolderPath: () => 'Cinema', isScopedMember: () => true};
    renderConnections(root, rows[0].file, 'movie', {...deps, index: index as never, kindOf: () => 'movie'}, scope);
    expect(texts('.library-cover-word')).toEqual(['Friday picks']);
    config.labels.Queue = 'Soon'; refresh();
    expect(texts('.library-cover-word')).toEqual(['Soon']);
    scope.unload();
    config.labels.Queue = 'After close'; refresh();
    expect(texts('.library-cover-word')).toEqual(['Soon']);
    expect(cover).not.toHaveBeenCalled();
});

it('keeps graded Crew posters accessible after rename and Undo and releases the watcher', () => {
    const {app, scope, root, config, note, cover, refresh, texts} = fixture();
    const studio = {Type: 'movie', 'Production Companies': ['Studio']};
    const source = note('Library/Movies/Source.md', studio);
    note('Library/Movies/Other film.md', {...studio, Status: 'Completed', Rating: 'A', Favorite: true});
    renderCompanies(root, source, {app, index: new CompanyIndex(app), cover, compact: false, register: cb => scope.register(cb)}, 'movie');
    const label = '.library-status .library-visually-hidden';
    expect(texts(label)).toEqual(['Watched']);
    config.labels.Completed = 'Seen'; refresh();
    expect(texts(label)).toEqual(['Seen']);
    expect(texts('.library-cover-grade')).toEqual(['A']);
    expect(root.querySelector('.is-favorite')).toBeTruthy();
    config.labels.Completed = 'Watched'; refresh();
    expect(texts(label)).toEqual(['Watched']);
    scope.unload();
    config.labels.Completed = 'After close'; refresh();
    expect(texts(label)).toEqual(['Watched']);
    expect(cover).toHaveBeenCalledTimes(1);
});
