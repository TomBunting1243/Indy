import {checkReadingLink} from './reading-navigation';
import {afterEach, expect, it, vi} from 'vitest';
import type {Component as ObsidianComponent, TFile as ObsidianFile} from 'obsidian';
import {parse as parseYaml} from 'yaml';
import {mountDashboardView, type DashboardDeps} from '../src/dashboard-views';
import {renderLensWidget, type ShelfState} from '../src/dashboard-lens';
import {createTvAddHost} from '../src/tv-add-host';
import {lensFilters, lensToBase} from '../src/dashboard-media';
import {LibraryEditorSuggest} from '../src/editor-suggest';
import {LibraryIndex, type Frontmatter} from '../src/lens-index';
import type {MediaFolderRevision} from '../src/media-folders';
import {bindMediaReadScopes} from '../src/movie-read-scope';
import {Component, createMockApp, installObsidianDom, TFile, TFolder} from './obsidian-mock';

installObsidianDom();
Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value(this: HTMLElement, text: string) { this.append(text); }});
const cleanup: Array<() => void> = [];
const hostFile = (file: TFile): ObsidianFile => file as unknown as ObsidianFile;
afterEach(() => {
    cleanup.splice(0).reverse().forEach(dispose => dispose());
    document.body.replaceChildren();
});

async function setup(extraReading = false) {
    const h = createMockApp();
    const fm = new Map<ObsidianFile, Frontmatter>();
    const folder = (path: string) => {
        const created = new TFolder(path);
        h.files.set(path, created);
        return created;
    };
    const note = (path: string, frontmatter: Frontmatter) => {
        const file = h.addFile(path, '# Personal notes\n');
        fm.set(hostFile(file), frontmatter);
        file.parent?.children.push(file);
        return file;
    };
    const getFolderByPath = vi.fn((path: string) => {
        const found = h.files.get(path);
        return found instanceof TFolder ? found : null;
    });
    Object.assign(h.raw.vault, {configDir: 'fixture-config', getFolderByPath});
    Object.assign(h.raw.metadataCache, {on: h.raw.vault.on, offref: h.raw.vault.offref,
        getFileCache: (file: ObsidianFile) => ({frontmatter: fm.get(file) ?? {}})});
    const paths = {tv: 'Media/Shows', book: 'Shelves/Books', game: 'Play/Games'};
    for (const path of [...Object.values(paths), 'Library/TV', 'Library/Books', 'Library/Video Games',
        `${paths.tv}/An Orbit`, `${paths.tv}/An Orbit/Season 1`, `${paths.tv}/Playlists`, `${paths.book}/Essays`,
        `${paths.book} Archive`, `${paths.game}/Archive`, 'Library/Podcast']) folder(path);

    const tv = note(`${paths.tv}/An Orbit/An Orbit.md`, {Type: 'tv', Series: true});
    const season = note(`${paths.tv}/An Orbit/Season 1/An Orbit (Season 1).md`, {Season: 1, Series: true, Show: 'An Orbit', Episodes: 6});
    note(`${paths.tv}/An Orbit/Season 1/Episode.md`, {Episode: 1, Series: true});
    note(`${paths.tv}/An Orbit/Season 1/Imported.md`, {Type: 'tv', Code: ' S01E02 ', Series: true});
    note(`${paths.tv}/Playlists/Old Shows.md`, {Series: true});
    note(`${paths.tv}/Wrong Role.md`, {Type: 'book', Series: true});
    const book = note(`${paths.book}/Essays/An Orbit.md`, {Type: 'Book', Status: 'Reading', 'Date Added': '2026-12-01'});
    if (extraReading) {
        for (const title of ['North', 'South']) note(`${paths.book}/${title}.md`, {Type: 'Book', Status: 'Reading'});
    }
    note(`${paths.book}/Wrong Role.md`, {Type: 'game'});
    note(`${paths.book} Archive/An Orbit.md`, {Type: 'book'});
    const game = note(`${paths.game}/An Orbit.md`, {Type: 'game', status: 'Queue'});
    note(`${paths.game}/Wrong Role.md`, {Type: 'book', Status: 'Queue'});
    note(`${paths.game}/Unclassified.md`, {Status: 'Queue'});
    note(`${paths.game}/Archive/An Orbit.md`, {Type: 'game', Status: 'Queue'});
    const legacy = {
        tv: note('Library/TV/An Orbit.md', {Series: true}),
        book: note('Library/Books/An Orbit.md', {Type: 'book'}),
        game: note('Library/Video Games/An Orbit.md', {Type: 'game', Status: 'Queue'}),
    };

    const index = new LibraryIndex(h.app);
    cleanup.push(() => index.dispose());
    let revision: MediaFolderRevision = {selection: {version: 1, paths}, revision: 1};
    let refresh = () => {};
    cleanup.push(bindMediaReadScopes({app: h.app, index, readMediaFolderRevision: () => revision,
        watchMediaFolderRevision(listener) { refresh = listener; return () => { refresh = () => {}; }; }}));
    await index.ready;
    const suggest = new LibraryEditorSuggest(h.app, index);
    cleanup.push(() => suggest.dispose());
    const quickSheet = vi.fn();
    const deps: DashboardDeps = {app: h.app, index, quickSheet,
        api: {commands: {run: vi.fn()}, pages: {kindOf: file => String(fm.get(file)?.Type ?? ''), sourceOf: file => file, isPreview: () => false},
            props: {frontmatter: file => file ? fm.get(file) ?? {} : {}}, images: {display: () => ''}}};
    async function mount(view: string, input: object) {
        const root = document.body.createDiv();
        Object.defineProperty(root, 'checkVisibility', {value: () => true});
        const component = new Component();
        component.load();
        cleanup.push(() => component.unload());
        await mountDashboardView(root, hostFile(note('Dashboard.md', {})), view, input, component as unknown as ObsidianComponent, deps);
        return root;
    }
    return {h, index, suggest, paths, tv, season, book, game, legacy, folder, note, getFolderByPath, mount, quickSheet,
        change(selection: MediaFolderRevision['selection']) { revision = {selection, revision: revision.revision + 1}; refresh(); }};
}

it('discovers only eligible TV, Book and Game notes under the configured roots', async () => {
    const f = await setup();
    for (const kind of ['tv', 'book', 'game'] as const) {
        expect(f.index.rows(kind).map(row => row.file.path)).toEqual([f[kind].path]);
        expect(f.suggest.searchAll(`kind:${kind}`).map(result => result.row.file)).toEqual([f[kind]]);
    }
    expect(f.suggest.searchAll('An Orbit').map(result => result.row.file.path).sort()).toEqual([f.tv.path, f.book.path, f.game.path].sort());
    await f.index.whenSearchReady();
    expect(f.index.readwise().map(row => row.file)).toEqual([f.book]);
    expect(f.h.writes).toEqual([]);
});

it('clears a warm result, reprojects remaining selections and refuses a replaced file', async () => {
    const f = await setup();
    const previous = f.suggest.searchAll('kind:game')[0];
    const observe = vi.fn();
    cleanup.push(f.suggest.watchLibraryScope(observe));
    f.change({version: 1, paths: {book: f.paths.book, tv: f.paths.tv}});
    expect(f.suggest.canChooseSearchResult(previous)).toBe(false);
    expect(f.suggest.searchAll('kind:game')).toEqual([]);
    expect(f.suggest.searchAll('An Orbit').map(result => result.row.file.path).sort()).toEqual([f.book.path, f.tv.path].sort());
    await vi.waitFor(() => expect(observe).toHaveBeenCalledWith(false));

    f.change(undefined);
    expect(f.index.rows('game').map(row => row.file)).toEqual([f.legacy.game]);
    expect(f.index.rows('book').map(row => row.file)).toEqual([f.legacy.book]);
    expect(f.index.rows('tv').map(row => row.file)).toEqual([f.legacy.tv]);
    await f.index.whenSearchReady();
    expect(f.index.readwise().map(row => row.file)).toEqual([f.legacy.book]);
    const oldBook = f.suggest.searchAll('kind:book')[0];
    const replacement = f.note(f.legacy.book.path, {Type: 'book'});
    expect(f.suggest.canChooseSearchResult(oldBook)).toBe(false);
    f.h.emit('changed', replacement);
    await vi.waitFor(() => expect(f.suggest.searchAll('kind:book')[0]?.row.file).toBe(replacement));
});

it('refreshes mounted Home, hubs and saved lenses as the selected folder changes', async () => {
    const f = await setup();
    const home = await f.mount('library-home', {});
    const hub = await f.mount('media-hub', {medium: 'book'});
    const lens = await f.mount('media-lens', {medium: 'book', layout: 'list'});
    const homeCount = () => home.querySelector('.fp-identity')?.textContent;
    const lensPaths = () => Array.from(lens.querySelectorAll('.media-lens-item'), row => row.getAttribute('data-href'));
    expect(homeCount()).toBe('3 titles');
    expect(lensPaths()).toEqual([f.book.path]);
    const stale = lens.querySelector<HTMLAnchorElement>('.media-lens-item')!;
    const staleHome = home.querySelector<HTMLAnchorElement>(`[data-href="${f.book.path}"]`)!;
    const staleHub = hub.querySelector<HTMLAnchorElement>(`[data-href="${f.book.path}"]`)!;
    const more = staleHub.querySelector<HTMLButtonElement>('button')!;
    f.change({version: 1, paths: {tv: f.paths.tv}});
    stale.click();
    staleHome.click();
    staleHub.click();
    more.click();
    expect(f.quickSheet).not.toHaveBeenCalled();
    expect(f.h.opened).toEqual([]);
    await vi.waitFor(() => {
        expect(homeCount()).toBe('1 title');
        expect(hub.querySelector('.library-hub-empty')?.textContent).toContain('No books yet');
        expect(lensPaths()).toEqual([]);
    });
    expect(f.h.writes).toEqual([]);
});

it('keeps a short stock shelf actionable and refuses a Quick action after a scope switch', async () => {
    const f = await setup();
    const input = {medium: 'book', hubStatus: 'Reading'};
    const shelf = await f.mount('media-lens', input);
    const action = shelf.querySelector<HTMLButtonElement>('.library-hub-quick')!;
    expect(shelf.querySelector('.library-hub-detail')).toBeNull();
    expect(action.closest('a')).toBeNull();
    action.click();
    expect(f.quickSheet.mock.calls[0][0]).toBe(f.book);
    const custom = await f.mount('media-lens', {...input, layout: 'posters'});
    expect(custom.querySelector('.library-hub-shelf')).toBeNull();
    expect(custom.querySelector('.media-lens-posters > a')?.getAttribute('data-href')).toBe(f.book.path);
    f.change({version: 1, paths: {tv: f.paths.tv}});
    action.click();
    expect(f.quickSheet).toHaveBeenCalledTimes(1);
    expect(f.h.opened).toEqual([]);
    expect(f.h.writes).toEqual([]);
});

it.each(['unrelated', 'same'] as const)('recovers a detached stock shelf after a folder change (%s medium)', async change => {
    const f = await setup(true);
    const root = await f.mount('media-lens', {medium: 'book', hubStatus: 'Reading'});
    const old = root.querySelector<HTMLButtonElement>('.library-hub-detail-quick')!;
    const choices = () => root.querySelectorAll<HTMLButtonElement>('.library-hub-choice');
    expect(choices()).toHaveLength(3);
    root.remove();
    const changed = new Promise<void>(resolve => {
        const off = f.index.on('changed', () => {off(); resolve();});
        cleanup.push(off);
    });
    f.change({version: 1, paths: change === 'same' ? {tv: f.paths.tv} : {tv: f.paths.tv, book: f.paths.book}});
    await changed;
    // Simulate a virtualized Reading block remaining detached past the debounce.
    await new Promise(resolve => window.setTimeout(resolve, 750));
    document.body.append(root);
    old.click();
    expect(f.quickSheet).not.toHaveBeenCalled();
    if (change === 'same') {
        expect(root.querySelector('.media-lens-item')).toBeNull();
        expect(root.querySelector('.media-lens-empty')).not.toBeNull();
    } else {
        choices()[1].click();
        expect(choices()[1].getAttribute('aria-pressed')).toBe('true');
        const title = root.querySelector<HTMLAnchorElement>('.library-hub-title')!;
        const file = f.h.files.get(title.getAttribute('data-href')!);
        root.querySelector<HTMLButtonElement>('.library-hub-detail-quick')!.click();
        expect(f.quickSheet.mock.calls[0][0]).toBe(file);
        title.click();
        expect(f.h.opened[0].file).toBe(file);
    }
    expect(f.h.writes).toEqual([]);
});

it('inspects the selected file and keeps the adjacent title and expansion through a redraw', async () => {
    const h = createMockApp(), quickSheet = vi.fn(), shelf: ShelfState = {};
    const root = document.body.createDiv();
    h.addFile('Artwork/test.jpg', '');
    Object.assign(h.raw.vault, {getResourcePath: () => 'app://local/test.jpg'});
    const rows = Array.from({length: 14}, (_, i) => ({
        file: hostFile(h.addFile(`Library/Movies/Film ${i}.md`, '')),
        title: 'Film', year: 2000 + i,
        frontmatter: {Status: 'Queue', Director: `[[People/Director ${i}]]`, Runtime: 90, Cover: i === 0 ? 'Artwork/test.jpg' : ''},
    }));
    const render = () => renderLensWidget(root, {medium: 'movie', hubStatus: 'Queue'}, {app: h.app, quickSheet, shelf, rows: () => rows});
    const choices = () => root.querySelectorAll<HTMLButtonElement>('.library-hub-choice');
    const quick = () => root.querySelector<HTMLButtonElement>('.library-hub-detail-quick')!;
    const more = () => root.querySelector<HTMLButtonElement>('.library-see-all')!;
    await render();
    expect(choices()).toHaveLength(12);
    const cover = root.querySelector('.media-lens-cover')!;
    cover.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(cover.querySelector('img')).toBeNull();
    expect(cover.querySelector('.jui-glyph')?.getAttribute('data-icon')).toBe('film');
    expect(cover.querySelector('.library-cover-word')?.textContent).toBe('Queue');
    const stale = quick();
    const inspector = root.querySelector<HTMLElement>('.library-hub-detail')!;
    inspector.scrollTop = 120;
    choices()[0].dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
    expect(inspector.scrollTop).toBe(0);
    expect(choices()[1].getAttribute('aria-pressed')).toBe('true');
    expect([...choices()].filter(button => button.tabIndex === 0)).toEqual([choices()[1]]);
    const tileLink = choices()[1].nextElementSibling as HTMLAnchorElement;
    expect(tileLink.tabIndex).toBe(0);
    expect(tileLink.querySelector('button')).toBeNull();
    expect(root.querySelector('.library-hub-facts')?.textContent).toContain('Director 1');
    stale.click();
    expect(quickSheet).not.toHaveBeenCalled();
    quick().click();
    expect(quickSheet.mock.calls[0][0]).toBe(rows[1].file);
    expect(h.opened).toEqual([]);
    choices()[1].dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter'}));
    expect(h.opened[0].file).toBe(rows[1].file);
    more().click();
    choices()[12].click();
    await render();
    expect(more().getAttribute('aria-expanded')).toBe('true');
    expect(choices()[12].getAttribute('aria-pressed')).toBe('true');
    rows.splice(12, 1);
    await render();
    expect(root.querySelector('.library-hub-title')?.getAttribute('data-href')).toBe(rows[12].file.path);
    Object.assign(more(), {scrollIntoView: vi.fn()});
    more().click();
    expect(choices()[11].getAttribute('aria-pressed')).toBe('true');
    h.addFile(rows[11].file.path, 'replacement');
    quick().click();
    expect(quickSheet).toHaveBeenCalledTimes(1);
    expect(h.writes).toEqual([]);
});

it('restores stock shelf focus by file and role without handing a Quick action to a neighbour', async () => {
    const h = createMockApp(), root = document.body.createDiv(), shelf: ShelfState = {}, quickSheet = vi.fn();
    const rows = Array.from({length: 14}, (_, i) => ({
        file: hostFile(h.addFile(`Library/Movies/Copy ${i}.md`, '')),
        title: 'One title', year: 1994, frontmatter: {Status: 'Queue'},
    }));
    const render = () => renderLensWidget(root, {medium: 'movie', hubStatus: 'Queue'}, {app: h.app, quickSheet, shelf, rows: () => rows});
    const control = (selector: string, index = 0) => root.querySelectorAll<HTMLElement>(selector)[index];
    await render();
    for (const selector of ['.library-hub-title', '.library-hub-detail-quick', '.library-see-all']) {
        control(selector).focus();
        await render();
        expect(document.activeElement).toBe(control(selector));
    }
    control('.media-lens-item', 1).focus();
    rows.unshift(rows.pop()!);
    await render();
    expect(document.activeElement).toBe(control('.media-lens-item', 2));
    control('.library-hub-detail-quick').focus();
    rows.splice(1, 1);
    await render();
    expect(document.activeElement).toBe(control('.library-hub-choice', 1));
    rows.splice(2);
    await render();
    control('.library-hub-quick', 1).focus();
    rows.reverse();
    await render();
    expect(document.activeElement).toBe(control('.library-hub-quick'));
    rows[0] = {...rows[0], file: hostFile(h.addFile(rows[0].file.path, 'replacement'))};
    await render();
    expect(root.contains(document.activeElement)).toBe(false);
    const modal = document.body.createEl('button');
    modal.focus();
    await render();
    expect(document.activeElement).toBe(modal);
    expect(quickSheet).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});

it('shows only validated stored shelf facts, including partial indexes and sparse game rows', async () => {
    const h = createMockApp(), root = document.body.createDiv();
    const files = [0, 1, 2].map(i => hostFile(h.addFile(`Library/Test ${i}.md`, '')));
    const inspect = async (medium: string, frontmatter: Frontmatter) => {
        const rows = files.map((file, i) => ({file, title: `Test ${i}`, year: 1994, frontmatter}));
        await renderLensWidget(root, {medium, hubStatus: String(frontmatter.Status)},
            {app: h.app, rows: () => rows, pending: () => true});
        return [...root.querySelectorAll('.library-hub-facts span')].map(span => span.textContent);
    };
    const queued = {Status: 'Queue', 'Queue Position': '17', 'Date Added': '2026-09-03'};
    expect(await inspect('movie', queued)).toEqual(['Queue position', '17', 'Added', '3 Sep 2026']);
    expect(await inspect('movie', {...queued, Director: 'Pat', Runtime: 95}))
        .toEqual(['Queue position', '17', 'Director', 'Pat', 'Runtime', '1h 35m']);
    expect(await inspect('book', {...queued, Author: ['[[People/A|Sam]]'], Pages: 100}))
        .toEqual(['Queue position', '17', 'Author', 'Sam', 'Pages', '100']);
    for (const invalid of [undefined, null, false, true, [1], 0, -1, 1.5, '2x', '1e3', Number.MAX_SAFE_INTEGER + 1]) {
        expect(await inspect('movie', {...queued, 'Queue Position': invalid, 'Date Added': '2026-02-29'})).toEqual([]);
    }
    expect(await inspect('movie', {...queued, Status: 'Completed', 'Date Added': '2026-02-01junk'})).toEqual([]);
    const game = {Status: 'Backlog', Platforms: ['PC', '[[Systems/Nintendo Switch|Switch]]', 'PC', null], 'HLTB Main': 12};
    expect(await inspect('game', game)).toEqual(['Platforms', 'PC, Switch', 'Main story', '~12 h']);
    expect(await inspect('game', {...game, 'Primary Platform': ['PC'], 'Hours Played': 2, 'HLTB Main': '12.5'}))
        .toEqual(['Platform', 'PC', 'Main story', '~12.5 h', 'Hours played', '2']);
    for (const invalid of [0, 'unknown', false, true, [12], -3, Infinity]) {
        expect(await inspect('game', {...game, Platforms: ['N/A', {}], 'HLTB Main': invalid})).toEqual([]);
    }
    expect(h.writes).toEqual([]);
});

it('reprojects a replaced Game folder and rejects a tracking root before lookup', async () => {
    const f = await setup();
    const old = f.suggest.searchAll('kind:game')[0];
    f.h.files.delete(f.paths.game);
    f.h.emit('delete', f.game.parent);
    expect(f.index.rows('game')).toEqual([]);
    const replacement = f.folder(f.paths.game);
    const game = f.note(f.game.path, {Type: 'game', Status: 'Queue'});
    f.h.emit('create', replacement);
    expect(f.index.rows('game').map(row => row.file)).toEqual([game]);
    expect(f.suggest.canChooseSearchResult(old)).toBe(false);
    f.getFolderByPath.mockClear();
    f.change({version: 1, paths: {game: 'Library/Podcast'}});
    expect(f.index.rows('game')).toEqual([]);
    expect(f.getFolderByPath).not.toHaveBeenCalledWith('Library/Podcast');
});

it('keeps season progress inside its show folder, even for a show at the selected root', async () => {
    const f = await setup();
    const direct = f.note(`${f.paths.tv}/Direct Show.md`, {Type: 'tv', Series: true});
    const nested = f.h.files.get(`${f.paths.tv}/An Orbit`) as TFolder;
    const parent = f.h.files.get(`${f.paths.tv}/An Orbit/Season 1`) as TFolder;
    direct.parent?.children.push(nested);
    nested.children.push(parent);
    Object.assign(parent, {parent: nested});
    // A bare wikilink can resolve to the same title in another root. The selected hierarchy owns this season.
    Object.assign(f.h.raw.metadataCache, {getFirstLinkpathDest: () => f.legacy.tv});
    expect((await f.index.showProgress(hostFile(f.tv))).seasons.map(item => item.season)).toEqual([f.season]);
    expect((await f.index.showProgress(hostFile(direct))).seasons).toEqual([]);
});

it('serializes selected folders and role filters into new native Bases', async () => {
    const f = await setup();
    for (const medium of ['tv', 'book', 'game'] as const) {
        const folder = f.index.scopedFolderPath(medium);
        const emitted = lensToBase(medium, {tokens: [], text: ''}, {folder, layout: 'table'}).text;
        const native = parseYaml(emitted.slice('```base\n'.length, -'\n```'.length));
        expect(native.filters.and).toContain(medium === 'game' ? `file.folder == "${folder}"` : `file.path.startsWith("${folder}/")`);
        expect(emitted).not.toContain('Library/');
        expect(emitted).toContain(medium === 'tv' ? 'playlists/' : 'note.Type');
        if (medium === 'game') expect(emitted).toContain('note.status');
    }
    expect(lensToBase('book', {tokens: [], text: ''}, {folder: null}).text).toContain('file.path == ""');
});

it('uses the same TV eligibility in Search and Add for typed series, Playlists and aliased non-TV types', async () => {
    const f = await setup();
    const folder = f.paths.tv;
    f.folder(folder + '/pLaYlIsTs');
    const typed = f.note(folder + '/Typed Series.md', {type: 'tv'});
    const collection = f.note(folder + '/pLaYlIsTs/Collection.md', {Series: true});
    const book = f.note(folder + '/Reading.md', {type: 'book', Series: true});
    for (const file of [typed, collection, book]) f.h.emit('create', file);
    const picker = createTvAddHost(f.h.app, f.h.app, () => ({selection: {version: 1, paths: {tv: folder}}, revision: 1}), () => true);
    const search = () => f.suggest.searchAll('kind:tv').map(result => result.row.file.path).sort();
    const expected = [f.tv.path, typed.path].sort();
    await vi.waitFor(() => expect(search()).toEqual(expected));
    expect(picker.rows().map(row => row.file.path).sort()).toEqual(expected);
    const filters = JSON.stringify(lensFilters('tv', {text: '', tokens: []}, undefined, folder).filters);
    expect(filters).toContain('file.path.lower().startsWith');
    expect(filters).toContain('TV/Series');
});

it('opens Lens and Home book cards in the pane selected by Obsidian', async () => {
    const f = await setup();
    const lens = await f.mount('media-lens', {medium: 'book', layout: 'list'});
    const home = await f.mount('library-home', {});
    checkReadingLink(f.h.app, lens.querySelector('.media-lens-item')!);
    checkReadingLink(f.h.app, home.querySelector(`[data-href="${f.book.path}"]`)!);
    expect(f.h.opened.every(open => open.file === f.book)).toBe(true);
});
