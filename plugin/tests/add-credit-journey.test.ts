import {afterEach, expect, it, vi} from 'vitest';
import {JackLens} from '../src/lens';
import {api} from '../src/media-lens-schemas';
import * as coming from '../src/media-coming-soon';
import JackPicker from '../vendor/add-media/JackPicker.js';
import scopedTvAddLens from '../vendor/add-media/scopedTvAddLens.js';
import {createMockApp, installObsidianDom, Notice, setIcon} from './obsidian-mock';

class Modal {
    modalEl = document.createElement('div');
    contentEl = this.modalEl.createDiv();
    open() {document.body.append(this.modalEl); this.onOpen();}
    close() {this.onClose(); this.modalEl.remove();}
    onOpen() {}
    onClose() {}
}

const appendText = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'appendText');
let close: (() => void) | undefined;
afterEach(() => {
    close?.();
    if (appendText) Object.defineProperty(HTMLElement.prototype, 'appendText', appendText);
    else Reflect.deleteProperty(HTMLElement.prototype, 'appendText');
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

async function open(state: 'settled' | 'pending' | 'unique' | 'partial') {
    installObsidianDom();
    Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value: HTMLElement.prototype.append});
    vi.stubGlobal('localStorage', {getItem: () => null, setItem: vi.fn()});
    vi.useFakeTimers();
    const name = state === 'partial' ? 'Christopher Nolan' : 'Morgan Lee';
    const query = state === 'partial' ? 'Nolan' : name;
    const actor = {id: 11, name, known_for_department: 'Acting'};
    const writer = {id: 12, name, known_for_department: 'Writing'};
    const show = {id: 41, name: 'Northern Lights', first_air_date: '2020-01-01', media_type: 'tv', adult: false};
    const other = {...show, id: 42, name: 'Southern Cross'};
    const searchPeople = vi.fn(async () => state === 'unique' ? [writer] : state === 'partial' ? [writer, {...actor, name: 'Nolan Smith'}] : [actor, writer]);
    const person = vi.fn(async () => ({...writer, combined_credits: {
        cast: [{...show, character: 'Guest'}, {id: 43, media_type: 'movie', title: 'Film'}],
        crew: [{...show, job: 'Writer'}, {...other, job: state === 'partial' ? 'Story' : 'Writer'}],
    }}));
    let release!: () => void;
    const pending = new Promise<void>(done => {release = done;});
    if (state !== 'pending') release();
    const request = vi.fn(async (endpoint: string, _params: unknown) => {
        if (endpoint === 'genre/tv/list') return {genres: []};
        if (endpoint === 'search/tv') {
            await pending;
            const match = {...show, id: 50, name: 'A title match'};
            return {results: state === 'unique' ? [match, show] : [match]};
        }
        if (endpoint === 'tv/41') return {...show, overview: 'A winter journey.'};
        throw new Error(endpoint);
    });
    const enqueue = vi.fn();
    const {app} = createMockApp();
    const sheet = await scopedTvAddLens({app, obsidian: {Modal, Notice, setIcon}, user: {
        JackPicker, JackLens, MediaLensSchemas: () => ({...api, ...coming}),
        JackMediaServices: () => ({saved: {ready: async () => {}, for: () => ({list: () => []})}, cache: new Map(), queue: {enqueue}}),
        addProviders: () => ({tmdb: {request, searchPeople, person}}),
    }}, {compact: true, targetStatus: 'Backlog'}, () => ({rows: () => [], check() {}}), {});
    close = () => sheet.close();
    const root: HTMLElement = sheet.modalEl;
    const rows = () => [...root.querySelectorAll<HTMLElement>('.jp-results [role="option"]')];
    const type = async (query: string, elapsed = 500) => {
        const input: HTMLInputElement = sheet.picker.input;
        input.value = query;
        input.dispatchEvent(new Event('input', {bubbles: true}));
        await vi.advanceTimersByTimeAsync(elapsed);
    };
    await type(query.slice(0, 2), 120);
    await type(query.slice(0, 4), 120);
    await type(query, 499);
    expect(request).toHaveBeenCalledWith('search/tv', expect.objectContaining({query}));
    expect(searchPeople).not.toHaveBeenCalled();
    expect(root.querySelector('.jp-credit-action, .jp-credit-input')).toBeNull();
    if (state === 'pending') expect(rows()).toHaveLength(0);
    else expect(rows()[0]?.textContent).toContain('A title match');
    await vi.advanceTimersByTimeAsync(1);
    expect(searchPeople).toHaveBeenCalledExactlyOnceWith(query);
    return {root, rows, type, name, writer, show, other, release, sheet, request, searchPeople, person, enqueue};
}

it('mixes unique exact TV credits into the same title results once per show ID', async () => {
    const {root, rows, name, writer, show, other, sheet, person, enqueue} = await open('unique');
    expect(person).toHaveBeenCalledExactlyOnceWith(writer.id);
    expect(sheet.picker.input.value).toBe(name);
    expect(root.querySelector('.jp-credit-choice .jp-credit-name')?.textContent).toBe(name);
    expect(root.querySelector('.jp-credit-choice')?.getAttribute('aria-label')).toBe('Show only shows with ' + name);
    expect(root.querySelector('.jp-credit-more')).toBeNull();
    expect(rows()).toHaveLength(3);
    for (const title of ['A title match', show.name, other.name]) {
        expect(rows().filter(row => row.textContent?.includes(title))).toHaveLength(1);
    }
    expect(rows().find(row => row.textContent?.includes(other.name))?.textContent).toContain('Writer · ' + name);
    expect(sheet.selectedRows()).toEqual([]);
    expect(enqueue).not.toHaveBeenCalled();
});

it('mixes the leading surname match’s TV jobs while keeping other choices available', async () => {
    const {root, rows, name, writer, show, other, sheet, person, enqueue} = await open('partial');
    expect(person).toHaveBeenCalledExactlyOnceWith(writer.id);
    expect(sheet.picker.input.value).toBe('Nolan');
    expect(rows()).toHaveLength(3);
    expect(rows()[0].textContent).toContain('A title match');
    expect(rows().find(row => row.textContent?.includes(show.name))?.textContent).toContain(name + ' · Cast, writer');
    expect(rows().find(row => row.textContent?.includes(other.name))?.textContent).toContain('Story · ' + name);
    root.querySelector<HTMLButtonElement>('.jp-credit-more')!.click();
    expect([...root.querySelectorAll('.jp-credit-name')].map(el => el.textContent)).toEqual([name, 'Nolan Smith']);
    expect(sheet.selectedRows()).toEqual([]);
    expect(enqueue).not.toHaveBeenCalled();
});

it.each(['settled', 'pending'] as const)('keeps the chosen namesake’s TV credits and checked preview with a %s title search', async state => {
    const {root, rows, type, name, writer, show, other, release, sheet, request, searchPeople, person, enqueue} = await open(state);
    expect(person).not.toHaveBeenCalled();
    expect(root.querySelectorAll('.jp-credit-choice')).toHaveLength(1);
    expect(root.querySelector('.jp-credit-choice .jp-credit-detail')?.textContent).toBe('Acting');
    const more = root.querySelector<HTMLButtonElement>('.jp-credit-more')!;
    expect(more.textContent).toBe('More people');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    more.click();
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(person).not.toHaveBeenCalled();
    const choices = [...root.querySelectorAll<HTMLButtonElement>('.jp-credit-choice')];
    expect(choices).toHaveLength(2);
    choices.find(button => button.textContent?.includes('Writing'))!.click();
    await vi.advanceTimersByTimeAsync(500);
    expect(person).toHaveBeenCalledWith(writer.id);
    expect(sheet.picker.input.value).toBe('');
    expect(rows()).toHaveLength(2);
    expect(rows().some(row => row.textContent?.includes(other.name))).toBe(true);
    rows().find(row => row.textContent?.includes(show.name))!.click();
    // A late title response must neither replace credit results nor detach the pick.
    release();
    await type('Southern');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain(other.name);
    expect(rows()[0].textContent).toContain('Writer · ' + name);
    expect(request.mock.calls.map(([endpoint]) => endpoint)).toEqual(['genre/tv/list', 'search/tv']);
    expect(searchPeople).toHaveBeenCalledTimes(1);
    expect(person).toHaveBeenCalledTimes(1);
    expect(sheet.selectedRows()).toMatchObject([{id: show.id}]);
    expect(sheet.destination).toBe('Backlog');
    root.querySelector<HTMLButtonElement>('.jp-show-detail')!.click();
    await vi.advanceTimersByTimeAsync(500);
    expect(root.querySelector('.jp-peek-overview')?.textContent).toContain('A winter journey.');
    expect(enqueue).not.toHaveBeenCalled();
});
