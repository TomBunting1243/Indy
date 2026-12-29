import {widgetFixture, hostMethod} from './widget-coverage-fixtures';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Keymap,type TFile} from 'obsidian';
import {mountPageHeader, type HeaderDeps} from '../src/page-header';
import {bindWidgetSettings, type WidgetSettings} from '../src/widget-settings';
import {names} from '../src/media-lens-schemas';

beforeEach(() => {
    hostMethod(HTMLElement.prototype, 'appendText', HTMLElement.prototype.append);
    vi.stubGlobal('createSvg', () => Object.assign(document.createElement('svg'), {createSvg: () => document.createElement('path')}));
    vi.stubGlobal('matchMedia', () => Object.assign(new window.EventTarget(), {matches: false, addListener() {}, removeListener() {} }));
});
afterEach(() => vi.unstubAllGlobals());

async function mount(options: WidgetSettings = {}, kind: 'movie' | 'tv-episode' = 'movie') {
    const h = widgetFixture(), owner = h.scope, root = document.body.createDiv();
    const movie = kind === 'movie', text = '## Notes\nA sentence.  \n';
    const file = h.file(movie ? 'Library/Movies/Passage.md' : 'Library/TV/Island/Island - S01E02 - Passage.md', text);
    const show = h.file('Library/TV/Island/Island.md', '');
    h.file('People/Rae.md', '');
    const fm = movie ? {
        Type: kind, Title: 'Passage', Status: 'Completed', Director: ['[[People/Rae|Rae West]]'], Year: 1999,
        Runtime: 97, Genres: ['Drama', 'Comedy'], Rating: 'B', imdb_id: 'tt1234567', tmdb_id: 123
    }
        : {Type: kind, Title: 'Passage', Season: 1, Episode: 2, Code: 'S01E02', Completed: true, Rating: 'B'};
    const pages = {
        kindOf: () => kind, sourceOf: () => file, isPreview: () => false, previewIndex: () => new Map(),
        fmOf: (f: TFile) => f === show ? {Title: 'Island', Series: true} : fm, year: () => movie ? '1999' : '', coverCandidates: () => [],
        showOf: () => show, seasonOfEpisode: () => null, episodeNumberOf: () => 2, names, runtimeText: () => movie ? '1h 37m' : '48m',
        seasonsOf: () => [], seasonNumber: () => 1, episodesOf: async () => [], showProgress: async () => null, isAired: () => false,
        clean: String, open: vi.fn(), formatDate: String
    };
    Object.assign(h.raw.metadataCache, {getFileCache: (f: TFile) => ({frontmatter: pages.fmOf(f)})});
    const openLinkText = vi.fn(), openLens = vi.fn(), genre = vi.fn();
    Object.assign(h.app.workspace, {openLinkText});
    owner.register(bindWidgetSettings(h.app, {read: () => options, revision: () => ''}));
    const unused = vi.fn(async () => {throw Error('Unexpected header action');});
    const deps: HeaderDeps = {
        app: h.app, pages: async () => pages, images: {display: () => null}, openLens, movieGenre: () => genre,
        bindAppearance: (el: HTMLElement) => {el.dataset.folioAppearance = 'apple'; return () => {delete el.dataset.folioAppearance;};},
        actions: {
            supports: () => true, setStatus: unused, rate: unused, log: unused, tv: unused, change: unused,
            addToPlaylist: unused, deleteNote: unused, noteControls: unused, game: unused
        }
    };
    await mountPageHeader(root, file, owner, deps);
    const read = (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)].map(el => el.textContent!.trim());
    const unchanged = () => {
        expect(h.writes).toHaveLength(0);
        expect(h.texts.get(file.path)).toBe(text);
    };
    return {file, root, owner, openLinkText, openLens, genre, read, unchanged};
}

it('header.crumbs hides TV navigation only when requested and preserves the episode actions', async () => {
    const stock = await mount({}, 'tv-episode'), changed = await mount({'tv-episode': {'header.crumbs': false}}, 'tv-episode');
    hostMethod(Keymap,'isModEvent',(e:MouseEvent)=>e.metaKey);
    const link = stock.root.querySelector<HTMLAnchorElement>('.library-header-crumbs a')!;
    expect(link.textContent).toBe('Island');
    link.dispatchEvent(new MouseEvent('click', {metaKey: true, cancelable: true}));
    expect(stock.openLinkText).toHaveBeenCalledWith('Library/TV/Island/Island', stock.file.path, true);
    expect(changed.root.querySelector('.library-header-crumbs')).toBeNull();
    for (const h of [stock, changed]) {
        expect(h.root.querySelector('button.library-header-more')?.getAttribute('aria-label')).toContain('Passage');
        h.unchanged();
    }
});

it('header.reverse reverses the secondary facts, preserving the director link and runtime lookup', async () => {
    const stock = await mount(), change = await mount({movie: {'header.reverse': true}});
    const facts = stock.read('.lh-fact');
    expect(facts).toEqual(expect.arrayContaining(['1h 37m', 'Drama, Comedy']));
    expect(change.read('.lh-fact')).toEqual([...facts].reverse());
    for (const h of [stock, change]) {
        h.root.querySelector<HTMLAnchorElement>('a[data-href="People/Rae"]')!.click();
        expect(h.openLinkText).toHaveBeenCalledWith('People/Rae', h.file.path, false);
        const runtime = h.root.querySelector<HTMLButtonElement>('button.lh-find[title*="minutes long"]')!;
        runtime.click();
        expect(document.activeElement).toBe(runtime);
        expect(h.openLens).toHaveBeenCalledWith('kind:movie runtime:82..112', h.file);
        h.unchanged();
    }
});

it('title-badges.grade-label changes the visible grade without doubling its accessible name', async () => {
    for (const [h, label] of [[await mount(), 'B'], [await mount({movie: {'title-badges.grade-label': true}}), 'Grade B']] as const) {
        const button = h.root.querySelector<HTMLButtonElement>('button.is-grade')!;
        expect(button.hidden).toBe(false);
        expect(button.textContent?.trim()).toBe(label);
        expect(button.getAttribute('aria-label')).toBe('Grade B');
        expect(button.getAttribute('aria-haspopup')).toBe('menu');
        expect(button.disabled).toBe(false);
        h.unchanged();
    }
});

it('header-links.alphabetical reorders links with identical destinations and safe anchors', async () => {
    const stock = await mount(), change = await mount({movie: {'header-links.alphabetical': true}});
    const links = (h: typeof stock) => [...h.root.querySelectorAll<HTMLAnchorElement>('.library-header-links a.external-link')].map(a => {
        expect(a.target).toBe('_blank');
        expect(a.relList.contains('noopener')).toBe(true);
        return {label: a.textContent!.trim(), href: a.href};
    });
    const before = links(stock), after = links(change);
    expect(before.slice(0, 3).map(item => item.label)).toEqual(['TMDB', 'Letterboxd', 'IMDb']);
    expect(after).not.toEqual(before);
    expect(after).toEqual([...before].sort((a, b) => a.label.localeCompare(b.label)));
    stock.unchanged(); change.unchanged();
});

it('linked-facts.genres removes genre actions without losing genre text or search', async () => {
    const stock = await mount(), change = await mount({movie: {'linked-facts.genres': false}});
    const buttons = stock.root.querySelectorAll<HTMLButtonElement>('.lh-fact button.library-movie-genre');
    expect([...buttons].map(el => el.textContent)).toEqual(['Drama', 'Comedy']);
    buttons[1].click();
    expect(stock.genre).toHaveBeenCalledWith('Comedy', expect.any(Function));
    const current = stock.genre.mock.calls[0][1];
    expect(current()).toBe(true);
    stock.owner.unload();
    expect(current()).toBe(false);
    buttons[1].click();
    expect(stock.genre).toHaveBeenCalledTimes(1);
    expect(change.root.querySelector('.library-movie-genre')).toBeNull();
    expect(change.read('.lh-fact')).toContain('Drama, Comedy');
    expect(change.root.querySelector('.lh-find')).not.toBeNull();
    stock.unchanged(); change.unchanged();
});

it('linked-facts.search removes lookup controls while preserving navigation and genre controls', async () => {
    const stock = await mount(), change = await mount({movie: {'linked-facts.search': false}});
    const find = stock.root.querySelector<HTMLButtonElement>('button.lh-find[title*="minutes long"]')!;
    expect(find.getAttribute('aria-label')).toBe('Find movies 82–112 minutes long');
    find.click();
    expect(document.activeElement).toBe(find);
    expect(stock.openLens).toHaveBeenCalledWith('kind:movie runtime:82..112', stock.file);
    expect(change.root.querySelector('.lh-find')).toBeNull();
    expect(change.read('.lh-fact')).toContain('1h 37m');
    change.root.querySelector<HTMLAnchorElement>('a[data-href="People/Rae"]')!.click();
    expect(change.openLinkText).toHaveBeenCalledWith('People/Rae', change.file.path, false);
    change.root.querySelector<HTMLButtonElement>('.library-movie-genre')!.click();
    expect(change.genre).toHaveBeenCalledWith('Drama', expect.any(Function));
    expect(change.openLens).not.toHaveBeenCalled();
    stock.unchanged(); change.unchanged();
});
