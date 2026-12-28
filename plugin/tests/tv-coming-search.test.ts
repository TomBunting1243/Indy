import {afterEach, beforeAll, expect, it, vi} from 'vitest';
import {withAddSheetClass} from '../src/add-sheet-class';
import {withMovieHistoryPicker} from '../src/people-history';
import {JackLens} from '../src/lens';
import {api} from '../src/media-lens-schemas';
import * as coming from '../src/media-coming-soon';
import JackPicker from '../vendor/add-media/JackPicker.js';
import scopedTvAddLens from '../vendor/add-media/scopedTvAddLens.js';
import {createMockApp, installObsidianDom, Notice, setIcon} from './obsidian-mock';

beforeAll(() => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'appendText');
    Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value: HTMLElement.prototype.append});
    return () => {
        if (original) Object.defineProperty(HTMLElement.prototype, 'appendText', original);
        else Reflect.deleteProperty(HTMLElement.prototype, 'appendText');
    };
});

class Modal {
    modalEl = document.createElement('div');
    contentEl = this.modalEl.createDiv();
    open() {document.body.append(this.modalEl); this.onOpen();}
    close() {this.onClose(); this.modalEl.remove();}
    onOpen() {}
    onClose() {}
}

let close: (() => void) | undefined;
afterEach(() => {
    close?.();
    close = undefined;
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function gate() {
    let release!: () => void;
    const pending = new Promise<void>(resolve => {release = resolve;});
    return {pending, release};
}

const tick = (ms = 260) => vi.advanceTimersByTimeAsync(ms);
async function setup(initialSearch = 'Alpha', targetStatus = '') {
    installObsidianDom();
    vi.stubGlobal('localStorage', {getItem: () => null, setItem: vi.fn()});
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-10T12:00:00Z'));
    const genres = gate(), first = gate();
    const saved = gate(), save = vi.fn(() => saved.pending);
    const actions = new Map<string, () => void>();
    class Menu {
        addSeparator() {}
        showAtPosition() {}
        addItem(build: (item: unknown) => void) {
            let title = '';
            build({
                setTitle(value: string) {title = value; return this;},
                setIcon() {return this;}, setChecked() {return this;},
                onClick(run: () => void) {actions.set(title, run); return this;},
            });
        }
    }
    const state = {valid: true, failGenres: false, failSearch: false};
    const pages: string[] = [];
    const request = vi.fn(async (endpoint: string, {query, page}: Record<string, string>) => {
        if (endpoint === 'genre/tv/list') {
            await genres.pending;
            if (state.failGenres) throw new Error('Genres unavailable');
            return {genres: [{id: 1, name: 'Drama'}]};
        }
        if (endpoint === 'discover/tv') {
            pages.push('discover' + page);
            return {total_results: 94, results: []};
        }
        if (endpoint !== 'search/tv') throw new Error(endpoint);
        pages.push(query + page);
        if (query === 'Alpha') await first.pending;
        if (state.failSearch) throw new Error('Unavailable');
        return {total_results: query === 'Alpha' ? 99 : 71, results: page === '1'
            ? [{id: 42, name: query, first_air_date: '2026-02-01', genre_ids: [1]}] : []};
    });
    const rows = vi.fn(() => []);
    const {app} = createMockApp();
    const sheet = await scopedTvAddLens({app, obsidian: {Modal, Menu, Notice, setIcon}, user: {
        JackPicker: () => withAddSheetClass(withMovieHistoryPicker(app, JackPicker())), JackLens, MediaLensSchemas: () => ({...api, ...coming}),
        JackMediaServices: () => ({saved: {ready: async () => {}, for: () => ({list: () => [], save})}, cache: new Map()}),
        addProviders: () => ({tmdb: {request}}),
    }}, {compact: true, initialSearch, targetStatus}, () => ({rows, check() {
        if (!state.valid) throw new Error('Library: selected TV folder settings changed');
    }}), {});
    close = () => sheet.close();
    const click = (text: string) => {
        const root: HTMLElement = sheet.picker.root;
        [...root.querySelectorAll('button')].find(button => button.textContent === text)!.click();
    };
    const type = (text: string) => {
        const input: HTMLInputElement = sheet.picker.input;
        input.value = text;
        input.dispatchEvent(new Event('input', {bubbles: true}));
    };
    click('Coming soon');
    await tick();
    expect(request).toHaveBeenCalledWith('genre/tv/list', {});
    return {genres, first, state, pages, request, rows, sheet, click, type, actions, saved, save};
}

it('shares the cold genre request and starts pages only for the latest search', async () => {
    const f = await setup();
    f.type('Bravo');
    await tick();
    f.type('Charlie');
    await tick();
    expect(f.request).toHaveBeenCalledTimes(1);
    f.genres.release();
    await tick(0);
    expect(f.pages).toEqual(['Charlie1', 'Charlie2', 'Charlie3']);
    expect(f.sheet.picker.root.textContent).toContain('Charlie');
});

it('keeps the current rows and summary when dispatched pages finish late', async () => {
    const f = await setup();
    f.genres.release();
    await tick(0);
    f.type('Bravo');
    await tick();
    expect(f.pages).toEqual(['Alpha1', 'Alpha2', 'Alpha3', 'Bravo1', 'Bravo2', 'Bravo3']);
    const reads = f.rows.mock.calls.length;
    f.first.release();
    await tick(0);
    expect(f.sheet.summary()).toBe('60 of 71');
    expect(f.rows).toHaveBeenCalledTimes(reads);
    expect(f.sheet.picker.root.textContent).toContain('Bravo');
});

it('invalidates old work during the replacement debounce and keeps same-key edits', async () => {
    const f = await setup();
    f.type('Bravo');
    f.genres.release();
    await tick(100);
    expect(f.pages).toEqual([]);
    f.type('Bravo year:2026 ');
    await tick(160);
    expect(f.pages).toEqual(['Bravo1', 'Bravo2', 'Bravo3']);
});

it('does not revive a prior picker when switching away and back', async () => {
    const f = await setup();
    const revision = f.sheet.picker.searchRevision;
    f.click('Library');
    f.click('Coming soon');
    expect(f.sheet.picker.searchRevision).toBe(revision);
    await tick();
    f.genres.release();
    f.first.release();
    await tick(0);
    expect(f.pages).toEqual(['Alpha1', 'Alpha2', 'Alpha3']);
});

it('does not dispatch after close', async () => {
    const f = await setup();
    close?.();
    close = undefined;
    f.genres.release();
    await tick(0);
    expect(f.pages).toEqual([]);
});

it('checks the current folder after genres', async () => {
    const f = await setup();
    f.state.valid = false;
    f.genres.release();
    await tick(0);
    expect(f.pages).toEqual([]);
    expect(f.sheet.picker.root.textContent).toContain('The TV folder changed');
});

it('continues without genres and retries a current search error', async () => {
    const f = await setup();
    f.state.failGenres = f.state.failSearch = true;
    f.genres.release();
    f.first.release();
    await tick(0);
    f.state.failSearch = false;
    f.click('Try again');
    await tick();
    expect(f.pages).toEqual(['Alpha1', 'Alpha2', 'Alpha3', 'Alpha1', 'Alpha2', 'Alpha3']);
    expect(f.sheet.summary()).toBe('60 of 99');
});

it('allows an uninterrupted search and coalesces rapid edits with warm genres', async () => {
    const f = await setup();
    f.genres.release();
    f.first.release();
    await tick(0);
    expect(f.sheet.summary()).toBe('60 of 99');
    f.type('Bravo');
    await tick(100);
    f.type('Charlie');
    await tick();
    expect(f.pages).toEqual(['Alpha1', 'Alpha2', 'Alpha3', 'Charlie1', 'Charlie2', 'Charlie3']);
    expect(f.sheet.summary()).toBe('60 of 71');
});

it('rejects a delayed save refresh from a destroyed genre picker after a source round trip', async () => {
    const f = await setup('genre:Drama ', 'Queue');
    f.sheet.picker.root.querySelector('.jp-tool').click();
    f.actions.get('Save search…')!();
    f.sheet.picker.root.querySelector('.jp-prompt-input').value = 'Drama';
    f.click('Save');
    expect(f.save).toHaveBeenCalledOnce();
    f.click('Library');
    f.click('Coming soon');
    f.type('Bravo');
    f.genres.release();
    await tick();
    expect(f.sheet.summary()).toBe('60 of 71');
    f.saved.release();
    await tick(261);
    expect.soft(f.pages).toEqual(['Bravo1', 'Bravo2', 'Bravo3']);
    expect(f.sheet.summary()).toBe('60 of 71');
});

it('skips dispatch during the mobile close animation before detachment', async () => {
    const f = await setup();
    f.sheet.modalEl.inert = true;
    f.genres.release();
    await tick(0);
    expect(f.pages).toEqual([]);
});
