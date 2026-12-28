import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Component, type TFile} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {mountPageHeader, type HeaderDeps} from '../src/page-header';
import {mountTheaterHeader} from '../src/theater';
import {mountReferenceHeader} from '../src/reference-header';
import {isPublicReferenceFile} from '../src/reference-eligibility';
import {supportFixture} from './support-widget-fixture';

const credits = vi.hoisted(() => new Set<TFile>());
vi.mock('../src/person-links', async original => ({
    ...await original<object>(), indexedCredits: () => credits, personShelfRoots: () => ({movie: 'Library/Movies'})
}));

beforeEach(() => {
    installObsidianDom();
    Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value(this: HTMLElement, text: string) {this.append(text);}});
});
afterEach(() => {document.body.empty(); credits.clear();});

function playlistFixture(folder = 'Movies', type = 'movie', statuses = ['Queue', 'Queue']) {
    const h = createMockApp(), prefs = supportFixture(h.app);
    const playlist = h.addFile('Library/Movies/Playlists/Work.md', '---\nType: Playlist\n---\n') as unknown as TFile;
    const films = ['Aster', 'Bee'].map(name => h.addFile('Library/' + folder + '/' + name + '.md', '') as unknown as TFile);
    const fm = (file: TFile) => file === playlist ? {Type: 'Playlist'} :
        {Type: type, Playlists: '[[Work]]', Year: file === films[0] ? 2000 : 2001, Runtime: 22, Status: statuses[films.indexOf(file)]};
    Object.assign(h.app.metadataCache, {on: h.app.vault.on, resolvedLinks: Object.fromEntries(films.map(f => [f.path, {[playlist.path]: 1}])),
        getFileCache: (file: TFile) => ({frontmatter: fm(file)})});
    const quickSheet = vi.fn();
    const pages = {kindOf: () => 'playlist', fmOf: fm, sourceOf: () => playlist, coverCandidates: () => [], runtimeText: () => '22 min'};
    const deps = {app: h.app, pages: async () => pages, actions: {}, playlist: {active: () => true, sorted: {keys: () => new Set(), subscribe: () => () => {}}, ready: () => {}, edits: {}, quickSheet}} as unknown as HeaderDeps;
    const mount = async () => {
        const root = document.body.createDiv(), scope = new Component(); scope.load();
        await mountPageHeader(root, playlist, scope, deps);
        return {root, scope};
    };
    return {h, prefs, mount, films, quickSheet};
}

it('keeps playlist totals, Next, actions and membership order without time, year or runtime', async () => {
    const {h, prefs, mount, films, quickSheet} = playlistFixture();
    const before = await mount();
    expect(before.root.textContent).toContain('44 min left');
    expect(before.root.querySelector('.library-playlist-meta')?.textContent).toBe('Next · 22 min');
    expect(before.root.querySelectorAll('.library-playlist-year')).toHaveLength(2);
    before.scope.unload();
    prefs.set('playlist', {'playlist-header.remaining': false, 'playlist-members.runtime': false, 'playlist-members.year': false});
    prefs.label('movie', 'Queue', 'Tonight');
    const {root, scope} = await mount();
    expect(root.querySelector('.library-header-facts')?.textContent).toBe('0 of 2 watched');
    expect(root.querySelector('.library-playlist-meta')?.textContent).toBe('Next');
    expect(root.querySelector('.library-playlist-year')).toBeNull();
    expect(root.querySelector('.library-status')?.textContent).toBe('Tonight');
    expect(Array.from(root.querySelectorAll<HTMLElement>('.library-playlist-row'), row => row.dataset.path)).toEqual(films.map(f => f.path));
    root.querySelector<HTMLButtonElement>('.library-header-primary')!.click();
    expect(quickSheet).toHaveBeenCalledWith(films[0]);
    expect(root.querySelector('.library-header-more')).not.toBeNull();
    expect(h.writes).toEqual([]);
    scope.unload();
});

it.each([
    ['Video Games', 'game', 'game', 'In Progress', 'Playing', 'Playing now', 'Backlog'],
    ['TV', 'TV', 'tv-show', 'Watching', 'Watching', 'Following', 'Backlog'],
    ['Books', 'book', 'book', 'Completed', 'Read', 'Finished reading', 'Read']
] as const)('resolves %s labels from stored values and leaves other words unchanged', async (folder, type, kind, state, stock, alias, other) => {
    const {h, prefs, mount} = playlistFixture(folder, type, [state, other]);
    const labels = (root: HTMLElement) => Array.from(root.querySelectorAll('.library-status'), pill => pill.textContent);
    const before = await mount();
    expect(labels(before.root)).toEqual([stock, other]);
    before.scope.unload();
    prefs.label(kind, state, alias);
    const after = await mount();
    expect(labels(after.root)).toEqual([alias, other]);
    expect(h.writes).toEqual([]);
    after.scope.unload();
});

it('keeps person profile links and expands the same eligible library titles in date order', () => {
    const h = createMockApp(), prefs = supportFixture(h.app), root = document.body.createDiv();
    const person = h.addFile('Library/People/Dara.md', '') as unknown as TFile;
    const films = Array.from({length: 18}, (_, i) => h.addFile('Library/Movies/Film ' + i + '.md', '') as unknown as TFile);
    films.slice(1).forEach(file => credits.add(file));
    Object.assign(h.app.metadataCache, {
        resolvedLinks: Object.fromEntries(films.map(file => [file.path, {[person.path]: 1}])),
        getFileCache: (file: TFile) => ({frontmatter: file === person ? {Type: 'Person', KnownFor: 'Editing', imdb_id: 'nm001'} : {Type: 'movie', Year: 2000 + films.indexOf(file)}})
    });
    expect(isPublicReferenceFile(h.app, person)).toBe(true);
    const mount = () => mountReferenceHeader(root, person, {app: h.app, kindOf: () => 'movie', images: {display: () => null}, deleteNote: vi.fn()});
    const links = () => {
        h.opened.length = 0;
        for (const link of root.querySelectorAll<HTMLAnchorElement>('a.library-poster')) link.click();
        return h.opened.map(({file}) => file.path);
    };
    mount();
    expect(root.textContent).toContain('Editing');
    const all = links();
    expect(all).toEqual(films.slice(1).reverse().map(f => f.path));
    prefs.set('library', {'person-profile.description': false, 'person-shelf.limit': '8'});
    mount();
    expect(root.textContent).not.toContain('Editing');
    expect(root.textContent).toContain('17 titles');
    expect(root.textContent).toContain('IMDb');
    expect(links()).toEqual(all.slice(0, 8));
    root.querySelector<HTMLButtonElement>('.library-reference-all')!.click();
    expect(links()).toEqual(all);
    prefs.set('library', {'person-shelf.limit': '16'});
    mount();
    expect(links()).toEqual(all);
    expect(h.writes).toEqual([]);
});

it('keeps the venue, visit count, film and log action when map and dates are hidden', async () => {
    const h = createMockApp(), prefs = supportFixture(h.app), root = document.body.createDiv();
    const venue = h.addFile('Areas/Places/Movie Theaters/Vista.md', 'My map') as unknown as TFile;
    const film = h.addFile('Library/Movies/Clover.md', '---\nType: Movie\n---\n');
    Object.assign(h.app.vault, {configDir: '.obsidian'});
    Object.assign(h.app.metadataCache, {getFileCache: (file: TFile) => ({frontmatter: file === venue
        ? {Type: 'Movie Theater', City: 'Cork', Address: '1 High Street'}
        : {Type: 'Movie', Theater: ['[[Vista]]'], 'Date Completed': '2023-04-05'}})});
    const logWatch = vi.fn(), mount = () => mountTheaterHeader(root, venue, new Component(), {app: h.app, logWatch});
    await mount();
    expect(root.textContent).toContain('1 High Street');
    expect(root.querySelector('.library-poster-fact')?.textContent).toBeTruthy();
    prefs.set('library', {'theater-header.address': false, 'theater-visits.date': false});
    await mount();
    expect(root.querySelector('.library-theater-location,.library-poster-fact')).toBeNull();
    expect(root.textContent).toContain('Cork · 1 visit · 1 film');
    const openLinkText = vi.fn();
    Object.assign(h.app.workspace, {openLinkText});
    root.querySelector<HTMLAnchorElement>('a.library-poster')!.click();
    expect(openLinkText).toHaveBeenCalledWith(film.path, venue.path);
    expect(root.querySelector('.library-theater-log')).not.toBeNull();
    expect(logWatch).not.toHaveBeenCalled();
    expect(h.texts.get(venue.path)).toBe('My map');
    expect(h.writes).toEqual([]);
});
