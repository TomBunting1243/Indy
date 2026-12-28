// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {MobileModal, MobileSuggestModal} from '../src/mobile-sheet';
import {openTitleUpdate, titleMetadataPlan, titleProviderId, type MovieMetadataProvider} from '../src/native-title-metadata';
import {appendMovieStills, browseMovieStills} from '../src/native-title-stills';
import {clearRecentChanges, recentChanges, undoLast} from '../src/undo-toast';
import {ProductionEdits} from '../src/production-edits';
import {createMockApp, installObsidianDom, TFolder} from './obsidian-mock';

vi.mock('obsidian', async load => {
    const api = await load<typeof import('obsidian')>();
    return {...api, Notice: class extends api.Notice {
        containerEl = document.body.createDiv();
        messageEl = this.containerEl.createDiv();
    }};
});
installObsidianDom();

const movieText = '\uFEFF' + [
    '---', 'Type: movie', 'Title: "Sea wall" # authored', 'TMDBId: "17" # bound', 'Favorite: true',
    'Rating: A-', 'display_banner: "[[Original.jpg]]" # personal', 'release_date_region: US', 'Release Date: 2020-03-02',
    'Release Year: "2020"', '---', '> [!quick-note] Quick note', '> Mine.  ', '',
    '## Review', '', 'My review.  ', '', '## Stills', '', '![[Original.jpg]]', '', '## Supporting material',
    '', '| Fact | From my notebook |', '| --- | --- |', '| Genre | Documentary |', '',
].join('\r\n');
const moviePath = 'Library/Movies/Sea wall.md';
const newMovie = {
    id: 17, title: 'Sea Wall', release_date: '2021-06-01', runtime: 93,
    genres: [{id: 20, name: 'Drama'}],
    credits: {cast: [{id: 13, name: 'Actor One'}], crew: [{id: 14, name: 'Director Two', job: 'Director'}]},
};
const image = (file_path: string) => ({file_path, iso_639_1: null, vote_average: 5, width: 1280, height: 720});

function fixture(provider: Partial<MovieMetadataProvider> = {}) {
    const h = createMockApp();
    h.files.set('Library/Movies', new TFolder('Library/Movies'));
    const source = h.addFile(moviePath, movieText), file = source as unknown as TFile;
    h.setActive(source);
    const metadata: MovieMetadataProvider = {
        details: vi.fn(async () => newMovie),
        search: vi.fn(async () => ({page: 1, total_pages: 1, total_results: 0, results: []})),
        images: vi.fn(async () => ({backdrops: [image('/one.jpg'), image('/two.jpg')]})),
        ...provider,
    };
    const notice = vi.fn<(label: string, undo?: () => unknown) => void>();
    const edits = new ProductionEdits(h.app, notice);
    return {...h, metadata, file, notice, edits,
        update: () => openTitleUpdate(h.app, edits, file, () => {}, {kind: 'movie', provider: metadata}),
        stills: () => browseMovieStills(h.app, edits, file, () => {}, metadata)};
}

const button = (text: string) => [...document.querySelectorAll('button')].find(el => el.textContent === text);
beforeEach(() => {
    vi.spyOn(MobileModal.prototype, 'open').mockImplementation(function(this: MobileModal) {
        const modalEl = document.body.createDiv(), contentEl = modalEl.createDiv();
        Object.assign(this, {modalEl, contentEl, setTitle: (title: string) => modalEl.setAttribute('aria-label', title)});
        this.onOpen();
    });
    vi.spyOn(MobileModal.prototype, 'close').mockImplementation(function(this: MobileModal) {
        this.onClose();
        this.modalEl.remove();
    });
});
afterEach(() => {
    clearRecentChanges();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
});
describe('native Movie stills', () => {
    it('adds selected images in order through the sheet and Undoes the original bytes', async () => {
        const f = fixture(), pending = f.stills();
        await vi.waitFor(() => expect(button('Add stills')?.disabled).toBe(true));
        for (const img of document.querySelectorAll('.library-shot-tile img')) img.dispatchEvent(new Event('load'));
        document.querySelector<HTMLButtonElement>('[aria-label="Still 2"]')!.click();
        document.querySelector<HTMLButtonElement>('[aria-label="Still 1"]')!.click();
        expect(f.writes).toEqual([]);
        button('Add 2 stills')!.click();
        await pending;
        expect(f.metadata.images).toHaveBeenCalledExactlyOnceWith(17);
        const after = await f.app.vault.adapter.read(moviePath);
        expect(after).toContain('![[Original.jpg]]\r\n\r\n![](https://image.tmdb.org/t/p/w1280/two.jpg)\r\n\r\n![](https://image.tmdb.org/t/p/w1280/one.jpg)\r\n\r\n## Supporting material');
        expect(f.notice).toHaveBeenCalledOnce();
        await f.notice.mock.calls[0][1]!();
        expect(await f.app.vault.adapter.read(moviePath)).toBe(movieText);
    });

    it('keeps ordered picks separate from the native Modal selection and cancels without writes', async () => {
        const f = fixture(), pending = f.stills();
        await vi.waitFor(() => expect(button('Add stills')?.disabled).toBe(true));
        // Obsidian stores the host selection on the modal when it opens.
        const modal: unknown = vi.mocked(MobileModal.prototype.open).mock.contexts.at(-1);
        if (!(modal instanceof MobileModal)) throw new Error('Expected the stills picker');
        const hostSelection = window.getSelection()!;
        Object.assign(modal, {selection: hostSelection});
        const tiles = [...document.querySelectorAll<HTMLButtonElement>('.library-shot-tile')];
        for (const tile of tiles) tile.querySelector('img')!.dispatchEvent(new Event('load'));
        tiles[1].click();
        expect(button('Add 1 still')?.disabled).toBe(false);
        tiles[0].click();
        expect(button('Add 2 stills')?.disabled).toBe(false);
        expect(tiles.map(tile => tile.textContent)).toEqual(['2', '1']);
        tiles[1].click();
        expect(button('Add 1 still')?.disabled).toBe(false);
        expect(tiles.map(tile => tile.textContent)).toEqual(['1', '']);
        tiles[0].click();
        expect(button('Add stills')?.disabled).toBe(true);
        expect(Reflect.get(modal, 'selection')).toBe(hostSelection);
        button('Cancel')!.click();
        await pending;
        expect(f.writes).toEqual([]);
    });

    it('selects only loaded stills and keeps focus, order and scroll through a partial failure', async () => {
        const f = fixture({images: async () => ({backdrops: ['one','two','three'].map(name => image('/' + name + '.jpg'))})});
        const pending = f.stills();
        await vi.waitFor(() => expect(button('Add stills')?.disabled).toBe(true));
        const [first, second, third] = document.querySelectorAll<HTMLButtonElement>('.library-shot-tile');
        const scroll = first.parentElement!.parentElement!;
        first.click();
        expect(first.disabled).toBe(true);
        expect(first.getAttribute('aria-pressed')).toBe('false');
        expect(button('Add stills')!.disabled).toBe(true);
        for (const tile of [third, second]) {
            const img = tile.querySelector('img')!;
            expect(img.getAttribute('loading')).toBe('lazy');
            img.dispatchEvent(new Event('load'));
            tile.click();
        }
        second.focus();
        scroll.scrollTop = 100;
        first.querySelector('img')!.dispatchEvent(new Event('error'));
        expect(first.isConnected).toBe(false);
        expect(document.querySelector('.library-shots-status')?.textContent).toBe('1 still unavailable');
        expect(document.activeElement).toBe(second);
        expect(scroll.scrollTop).toBe(100);
        expect([third.textContent, second.textContent]).toEqual(['1','2']);
        expect(button('Add 2 stills')?.disabled).toBe(false);
        button('Cancel')!.click();
        await pending;
        expect(f.writes).toEqual([]);
    });

    it('offers only Close once every still has failed', async () => {
        const f = fixture(), pending = f.stills();
        await vi.waitFor(() => expect(button('Add stills')?.disabled).toBe(true));
        const [first, last] = document.querySelectorAll('.library-shot-tile img');
        first.dispatchEvent(new Event('error'));
        expect(button('Add stills')?.disabled).toBe(true);
        expect(button('Cancel')?.disabled).toBe(false);
        last.dispatchEvent(new Event('error'));
        expect(document.querySelector('.library-shot-tile')).toBeNull();
        expect(document.querySelector('.library-shots-status')?.textContent).toBe('Couldn’t load stills. Check your connection and try again.');
        expect(button('Add stills')).toBeUndefined();
        expect(button('Cancel')).toBeUndefined();
        button('Close')!.click();
        await pending;
        expect(f.writes).toEqual([]);
    });

    it('deduplicates already appended stills and refuses invalid image identifiers', () => {
        const after = appendMovieStills(movieText, ['/one.jpg']);
        expect(appendMovieStills(after, ['/one.jpg'])).toBe(after);
        expect(() => appendMovieStills(movieText, ['/../evil.jpg'])).toThrow(/invalid image/u);
    });
});
