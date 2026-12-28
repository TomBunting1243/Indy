import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {createMockApp, installObsidianDom, TFolder} from './obsidian-mock';
import {chooseArt, type ArtSources} from '../src/art-chooser';
import type {ProductionEdits} from '../src/production-edits';
import type {ArtOption} from '../src/art-model';
let mobile = false;
vi.mock('../src/mobile-sheet', () => ({MobileModal: class {
    modalEl = document.createElement('div'); contentEl = document.createElement('div');
    constructor() {this.modalEl.append(this.contentEl);}
    setTitle(text: string) {this.modalEl.dataset.heading = text;}
    open() {this.modalEl.classList.toggle('library-mobile-sheet', mobile); document.body.append(this.modalEl); this.onOpen();}
    close() {this.onClose(); this.modalEl.remove();}
    onOpen() {} onClose() {}
}}));
const {app, files, addFile} = createMockApp();
files.set('Library/Movies', new TFolder('Library/Movies'));
const file = addFile('Library/Movies/Sample.md', '---\nTitle: Sample\n---\n') as unknown as TFile;
Object.assign(app.vault, {getFolderByPath: (path: string) => files.get(path) ?? null});
const edits = {replace: vi.fn()} as unknown as ProductionEdits;
const options: ArtOption[] = Array.from({length: 30}, (_, i) => ({id: String(i), thumb: `https://image.tmdb.org/t/p/w342/thumb-${i}.jpg`, full: `https://image.tmdb.org/t/p/w500/full-${i}.jpg`, group: i < 18 ? 'English' : 'Other'}));
const sources = (load: ArtSources['load']): ArtSources => ({load, fetch: vi.fn()});
const primary = () => document.querySelector<HTMLButtonElement>('.mod-cta')!;
const tiles = () => [...document.querySelectorAll<HTMLButtonElement>('button[data-id]')];
const preview = (tile: HTMLButtonElement) => tile.querySelector('img')!.dispatchEvent(new Event('load'));
const dismiss = () => document.querySelector<HTMLButtonElement>('.modal-button-container button:not(.mod-cta)')!;
const download = () => document.querySelector<HTMLButtonElement>('.library-art-download')!;
const destination = () => document.querySelector<HTMLElement>('.library-document-path')!;
const more = () => document.querySelector<HTMLButtonElement>('.library-art-more')!;
function cancel() {
    expect(dismiss().textContent).toBe('Cancel');
    dismiss().click();
}
function closeOnly() {
    expect(primary().hidden).toBe(true);
    expect(primary().disabled).toBe(true);
    expect(download().hidden).toBe(true);
    expect(destination().hidden).toBe(true);
    expect(dismiss().textContent).toBe('Close');
    expect(dismiss().classList.contains('library-art-close')).toBe(true);
    expect(dismiss().disabled).toBe(false);
    dismiss().click();
}
beforeEach(() => {
    mobile = false;
    document.body.replaceChildren(); installObsidianDom(); vi.clearAllMocks();
    Object.defineProperty(HTMLElement.prototype, 'addClasses', {configurable: true, value(this: HTMLElement, names: string[]) {this.classList.add(...names);}});
});
describe('art sheet behavior', () => {
    it('shows mobile poster groups only once mounted, retaining undrawn options after failures', async () => {
        mobile = true;
        const posters = Array.from({length: 197}, (_, i): ArtOption => ({
            id: String(i), thumb: `https://image.tmdb.org/t/p/w342/t${i}.jpg`, full: `https://image.tmdb.org/t/p/w500/f${i}.jpg`,
            group: i < 46 ? 'English' : 'Other',
        }));
        const result = chooseArt(app, file, 'movie', 'poster', sources(async () => posters), edits);
        await vi.waitFor(() => expect(tiles()).toHaveLength(24));
        const headings = () => [...document.querySelectorAll('.library-art-heading:not([hidden])')].map(el => el.textContent);
        const grids = () => document.querySelectorAll('.library-art-grid:not([hidden])');
        expect(headings()).toEqual(['English  46']);
        expect(grids()).toHaveLength(1);
        expect(more().textContent).toBe('Show all 197');
        for (const tile of tiles()) tile.querySelector('img')!.dispatchEvent(new Event('error'));
        expect(headings()).toEqual([]);
        expect(grids()).toHaveLength(0);
        expect(more().textContent).toBe('Show all 173');
        expect(more().hidden).toBe(false);
        more().click();
        expect(headings()).toEqual(['English  22', 'Other  151']);
        expect(grids()).toHaveLength(2);
        expect(tiles().map(el => el.dataset.id)).toEqual(posters.slice(24).map(option => option.id));
        expect(more().hidden).toBe(true);
        cancel(); expect(await result).toBe(false);
    });
    it('keeps one mobile Download before alternatives across retries and current preview failure', async () => {
        mobile = true;
        const note = addFile('Library/Movies/Mobile.md', '---\nTitle: Mobile\nCover: https://image.tmdb.org/t/p/original/current.jpg\n---\n') as unknown as TFile;
        const load = vi.fn<ArtSources['load']>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(options);
        const result = chooseArt(app, note, 'movie', 'poster', sources(load), edits);
        const button = download();
        await vi.waitFor(() => expect(document.querySelector('.library-shots-empty')?.textContent).toContain('try again'));
        expect(destination().nextElementSibling).toBe(button);
        expect(button.parentElement?.nextElementSibling).toBe(document.querySelector('.library-art-body'));
        document.querySelector<HTMLButtonElement>('.library-art-body button')!.click();
        await vi.waitFor(() => expect(tiles()).toHaveLength(24));
        document.querySelector('.library-art-current img')!.dispatchEvent(new Event('error'));
        expect(document.querySelector('.library-art-reference [role=status]')?.textContent).toBe('Current poster preview unavailable.');
        expect(document.querySelectorAll('.library-art-download')).toHaveLength(1);
        expect(download()).toBe(button);
        expect(button.hidden || button.disabled).toBe(false);
        cancel(); expect(await result).toBe(false);
    });
    it.each(['poster', 'banner'] as const)('keeps the current %s neutral and offers only distinct replacements', async role => {
        const current = 'https://image.tmdb.org/t/p/original/current.jpg';
        const note = addFile(`Library/Movies/Current-${role}.md`, `---\nTitle: Sample\n${role === 'poster' ? 'display_cover' : 'display_banner'}: ${current}\n---\n`) as unknown as TFile;
        const same = {...options[0], full: current.replace('original', 'w500')};
        const result = chooseArt(app, note, 'movie', role, sources(async () => [same, ...options.slice(1, 3)]), edits);
        await vi.waitFor(() => expect(tiles()).toHaveLength(2));
        expect(document.querySelector('.library-art-modal')?.textContent).toContain('Save in Library/Movies/Artwork');
        expect(destination().hidden).toBe(false);
        expect(primary().hidden).toBe(false);
        expect(download().hidden).toBe(role === 'banner');
        expect(more().hidden).toBe(true);
        const reference = document.querySelector('.library-art-current')!;
        expect(reference.matches('button, [aria-pressed], .is-picked')).toBe(false);
        expect(reference.querySelector('.library-shot-check')).toBeNull();
        expect(reference.querySelector('img')?.alt).toBe('Current');
        expect(primary().disabled).toBe(true);
        for (const tile of tiles()) {
            expect(tile.disabled).toBe(true);
            preview(tile);
            expect(tile.disabled).toBe(false);
            tile.click();
            expect([...document.querySelectorAll('.is-picked')]).toEqual([tile]);
            expect(tile.getAttribute('aria-pressed')).toBe('true');
            expect(primary().disabled).toBe(false);
        }
        tiles()[1].click();
        expect(primary().disabled).toBe(true);
        expect(document.querySelector('.is-picked')).toBeNull();
        cancel(); await result;
        const only = chooseArt(app, note, 'movie', role, sources(async () => [{...same, full: current}]), edits);
        await vi.waitFor(() => expect(document.querySelector('.library-art-current')).toBeTruthy());
        expect(tiles()).toHaveLength(0);
        expect(primary().disabled).toBe(true);
        expect(edits.replace).not.toHaveBeenCalled();
        expect(primary().hidden).toBe(true);
        if (role === 'poster') {
            expect(download().hidden).toBe(false);
            expect(download().disabled).toBe(false);
            expect(destination().hidden).toBe(false);
            cancel();
        } else closeOnly();
        expect(await only).toBe(false);
    });
    it('loads eight placeholders, shows 24 picks, expands without replacing earlier tiles, and never writes on pick', async () => {
        let loaded!: (options: ArtOption[]) => void;
        const result = chooseArt(app, file, 'movie', 'poster', sources(() => new Promise(resolve => {loaded = resolve;})), edits);
        expect(document.querySelectorAll('.is-placeholder')).toHaveLength(8); expect(primary().disabled).toBe(true);
        await vi.waitFor(() => expect(loaded).toBeTypeOf('function'));
        expect(primary().hidden).toBe(true);
        expect(download().hidden).toBe(true);
        loaded(options); await vi.waitFor(() => expect(tiles()).toHaveLength(24));
        expect([...document.querySelectorAll('.library-art-heading')].map(h => h.textContent)).toEqual(['English  18', 'Other  12']);
        const first = tiles()[0]; preview(first); first.click(); expect(first.getAttribute('aria-pressed')).toBe('true'); expect(primary().disabled).toBe(false);
        expect(tiles()[1].disabled).toBe(true);
        tiles()[1].dispatchEvent(new MouseEvent('click', {bubbles: true}));
        expect(first.getAttribute('aria-pressed')).toBe('true');
        preview(tiles()[1]);
        tiles()[1].click(); expect(first.getAttribute('aria-pressed')).toBe('false'); expect(tiles()[1].getAttribute('aria-pressed')).toBe('true');
        tiles()[1].click(); expect(primary().disabled).toBe(true); expect(edits.replace).not.toHaveBeenCalled();
        expect(more().hidden).toBe(false);
        more().click(); expect(tiles()).toHaveLength(30); expect(tiles()[0]).toBe(first);
        expect(more().hidden).toBe(true);
        expect(tiles().every(t => t.querySelector('img')?.getAttribute('loading') === 'lazy')).toBe(true);
        cancel(); expect(await result).toBe(false);
    });
    it('accepts a cached preview and keeps it selected when another image fails', async () => {
        const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
        const width = vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValueOnce(160).mockReturnValue(0);
        try {
            const result = chooseArt(app, file, 'movie', 'poster', sources(async () => options.slice(0, 2)), edits);
            await vi.waitFor(() => expect(tiles()).toHaveLength(2));
            const [first, second] = tiles();
            expect(first.disabled).toBe(false);
            expect(second.disabled).toBe(true);
            first.click();
            second.querySelector('img')!.dispatchEvent(new Event('error'));
            expect(tiles()).toEqual([first]);
            expect(first.getAttribute('aria-pressed')).toBe('true');
            expect(primary().disabled).toBe(false);
            cancel(); await result;
        } finally {complete.mockRestore(); width.mockRestore();}
    });
    it('removes a failed image and updates its count and selection', async () => {
        const result = chooseArt(app, file, 'movie', 'poster', sources(async () => options), edits);
        await vi.waitFor(() => expect(tiles()).toHaveLength(24));
        const first = tiles()[0]; preview(first); first.click(); first.querySelector('img')!.dispatchEvent(new Event('error'));
        expect(tiles()).toHaveLength(23); expect(first.isConnected).toBe(false); expect(primary().disabled).toBe(true);
        expect(document.querySelector('.library-art-heading')!.textContent).toBe('English  17');
        expect(document.querySelector('.library-art-more')!.textContent).toBe('Show all 29'); cancel(); await result;
    });
    it('keeps undrawn candidates available and closes cleanly when the last preview fails', async () => {
        const result = chooseArt(app, file, 'movie', 'poster', sources(async () => options.slice(0, 25)), edits);
        await vi.waitFor(() => expect(tiles()).toHaveLength(24));
        const fail = (tile: HTMLButtonElement) => tile.querySelector('img')!.dispatchEvent(new Event('error'));
        tiles().forEach(fail);
        expect(primary().hidden).toBe(true);
        expect(more().hidden).toBe(false);
        expect(dismiss().textContent).toBe('Cancel');
        expect(document.querySelector<HTMLElement>('.library-art-heading')!.hidden).toBe(true);
        more().click();
        expect(tiles()).toHaveLength(1);
        expect(more().hidden).toBe(true);
        expect(primary().hidden).toBe(false);
        expect(primary().disabled).toBe(true);
        expect(tiles()[0].disabled).toBe(true);
        tiles()[0].dispatchEvent(new MouseEvent('click', {bubbles: true}));
        expect(primary().disabled).toBe(true);
        fail(tiles()[0]);
        expect(document.querySelector('.library-shots-empty')?.textContent).toContain('Couldn’t load poster previews');
        expect(document.querySelectorAll('.library-art-heading:not([hidden])')).toHaveLength(0);
        closeOnly();
        expect(await result).toBe(false);
        expect(edits.replace).not.toHaveBeenCalled();
    });
    it('has no Current for missing art, no heading for one group, and only Close when empty', async () => {
        const result = chooseArt(app, file, 'movie', 'banner', sources(async () => options.slice(0, 1)), edits);
        await vi.waitFor(() => expect(tiles()).toHaveLength(1)); expect(document.querySelector('.library-art-heading')).toBeNull(); cancel(); await result;
        const empty = chooseArt(app, file, 'movie', 'banner', sources(async () => []), edits);
        await vi.waitFor(() => expect(document.querySelector('.library-shots-empty')?.textContent).toBe('No banners found for this title'));
        closeOnly(); expect(await empty).toBe(false);
    });
    it('uses the exact failure words and retries the same source', async () => {
        const load = vi.fn<ArtSources['load']>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(options);
        const result = chooseArt(app, file, 'movie', 'poster', sources(load), edits);
        await vi.waitFor(() => expect(document.querySelector('.library-shots-empty')?.textContent).toBe('Couldn’t load posters · try again'));
        expect(dismiss().textContent).toBe('Cancel');
        expect(primary().hidden).toBe(true);
        expect(download().hidden).toBe(true);
        [...document.querySelectorAll('button')].find(b => b.textContent === 'Try again')!.click();
        await vi.waitFor(() => expect(tiles()).toHaveLength(24)); expect(load).toHaveBeenCalledTimes(2); cancel(); await result;
    });
});

it('does not give unknown hosts to the image element or downloader', async () => {
    const unsafe = 'https://localhost/private.jpg';
    const note = addFile('Library/Movies/Untrusted.md', '---\nTitle: Film\nCover: ' + unsafe + '\n---\n') as unknown as TFile;
    const source = sources(async () => [{...options[0], full: unsafe}, {...options[1], thumb: unsafe}, options[2]]);
    const result = chooseArt(app, note, 'movie', 'poster', source, edits);
    await vi.waitFor(() => expect(tiles()).toHaveLength(1));
    expect(Array.from(document.images).map(img => img.src)).toEqual([options[2].thumb]);
    expect(source.fetch).not.toHaveBeenCalled();
    cancel(); await result;
});
