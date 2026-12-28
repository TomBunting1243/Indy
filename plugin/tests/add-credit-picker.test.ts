import {afterEach, expect, it, vi} from 'vitest';
import {JackLens, defineSchema, type Lens} from '../src/lens';
import {bookSearchSchema, movieTmdbSchema} from '../src/media-lens-schemas';
import JackPicker from '../vendor/add-media/JackPicker.js';
import {installObsidianDom, Notice, setIcon} from './obsidian-mock';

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
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const flush = () => vi.advanceTimersByTimeAsync(510);
function setup(kind = 'movie', compact = true, groupMovies = false) {
    installObsidianDom();
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', {getItem: () => null, setItem: vi.fn()});
    const book = kind === 'book';
    const choice = {id: 7, name: 'Morgan Lee', detail: 'Writing · 7',
        ...(kind === 'game' && {developed: Array.from({length: 101}, (_, i) => i + 1)})};
    const lookup = vi.fn(async () => [choice]);
    const titles = vi.fn(async (_choice: typeof choice) => [{id: 2, title: 'North'}, {id: 3, title: 'South'}]);
    const fetch = vi.fn(async (): Promise<{id: number; title: string; authors?: string[]}[]> => [{id: 1, title: 'Regular'}]);
    const common = {schema: book ? bookSearchSchema() : defineSchema({text: ['title'], fields: {
        year: {type: 'number', label: 'Year', presets: [{label: 'Since 2000', token: 'year:>=2000'}]}
    }}), item: (row: unknown) => row};
    const sheet = JackPicker().openSheet({}, {
        id: kind + '-add', compact, title: 'Add', Lens: JackLens, obsidian: {Modal, Notice, setIcon},
        destinations: ['Queue'], keyOf: (row: {title: string}) => row.title,
        sources: {
            search: {...common, label: 'Search',
                ...(groupMovies && {schema: movieTmdbSchema(), lens: {text: '', tokens: [], group: 'decade'},
                    view: 'list', preview: async (row: {id: number}) => ({overview: 'Movie ' + row.id})}),
                empty: ({error, retry}: {error?: Error; retry: () => void}) => error
                    ? {title: 'Title search failed', actions: [{text: 'Retry titles', onClick: retry}]} : {title: 'No titles', actions: [{text: 'Add without lookup', onClick: () => {}}]},
                bookSearch: book, creditSearch: book ? {kind} : {kind, lookup, titles},
                remote: {key: (lens: Lens) => lens.text || (lens.tokens.length ? JSON.stringify(lens.tokens) : null),
                    delay: 1, pageSize: 2, fetch}},
            local: {...common, label: 'Library', rows: () => []}
        },
    });
    close = () => sheet.close();
    const root: HTMLElement = sheet.modalEl;
    const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!;
    const type = (value: string, selector = '.jp-input') => {
        const field = root.querySelector<HTMLInputElement>(selector)!;
        field.value = value;
        field.dispatchEvent(new Event('input', {bubbles: true}));
        return field;
    };
    return {sheet, root, choice, lookup, titles, fetch, button, type};
}

it('keeps one search box, protects the ordinary hit, and reuses automatic results in Only', async () => {
    const f = setup();
    const input = f.type(f.choice.name);
    expect(input.placeholder).toBe('Title or person');
    expect(f.root.querySelectorAll('input')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(499);
    expect(f.lookup).not.toHaveBeenCalled();
    expect(f.sheet.picker.items).toEqual([{id: 1, title: 'Regular'}]);
    await flush();
    expect(f.sheet.picker.items.map((row: {title: string}) => row.title)).toEqual(['Regular', 'North', 'South']);
    expect(f.button('.jp-credit-choice').closest('[role=listbox]')).toBeNull();
    expect(f.sheet.picker.manualInput).toBe('');
    f.button('.jp-credit-choice').click();
    expect(input.placeholder).toBe('Filter titles');
    expect(input.value).toBe('');
    expect(f.sheet.picker.items).toHaveLength(2);
    f.type('Absent');
    f.button('.jp-state-actions button').click();
    f.type('South');
    await flush();
    expect(f.sheet.picker.items).toEqual([{id: 3, title: 'South'}]);
    expect(f.titles).toHaveBeenCalledTimes(1);
    expect(f.fetch).toHaveBeenCalledTimes(1);
    f.button('.jp-credit-remove').click();
    expect(input.value).toBe(f.choice.name);
    await flush();
    expect(f.sheet.picker.items).toHaveLength(3);
});

it.each([
    ['movie', 'Nolan', 'Christopher Nolan', 'Jonathan Nolan'],
    ['tv', 'Nolan', 'Jonathan Nolan', 'Christopher Nolan'],
    ['game', 'Superg', 'Supergiant Games', 'Supermassive Games']
])('mixes %s titles for the first matching name without a click and reuses them on selection', async (kind, query, name, other) => {
    const f = setup(kind);
    const first = {...f.choice, name};
    f.lookup.mockResolvedValueOnce([first, {...f.choice, id: 8, name: other}]);
    const input = f.type(query);
    await flush();
    expect(f.button('.jp-credit-choice').textContent).toContain(name);
    expect(f.sheet.picker.items.map((row: {title: string}) => row.title)).toEqual(['Regular', 'North', 'South']);
    expect(input.value).toBe(query);
    expect(f.sheet.picker.manualInput).toBe(query);
    expect(f.button('.jp-credit-remove')).toBeNull();
    f.button('.jp-credit-choice').click();
    await flush();
    expect(f.sheet.picker.items).toHaveLength(2);
    expect(f.sheet.picker.manualInput).toBe('');
    expect(f.titles).toHaveBeenCalledOnce();
    expect(f.titles.mock.calls[0][0]).toBe(first);
    f.button('.jp-credit-remove').click();
    expect(input.value).toBe(query);
});

it.each(['empty', 'mixed'])('can switch while partial credits load and ignores the late rows (%s)', async mode => {
    const f = setup('tv');
    const other = {...f.choice, id: 8, name: 'Morgan Jones'};
    f.lookup.mockResolvedValueOnce([f.choice, other]);
    if (mode === 'empty') f.fetch.mockResolvedValueOnce([]);
    let finish!: (rows: {id: number; title: string}[]) => void;
    f.titles.mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
    f.type('Morgan');
    await flush();
    expect(f.titles).toHaveBeenCalledOnce();
    expect(f.button('.jp-credit-choice').disabled).toBe(true);
    if (mode === 'mixed') f.button('.jp-credit-more').click();
    else expect(f.button('.jp-credit-status').textContent).toBe('Loading credits…');
    f.root.querySelectorAll<HTMLButtonElement>('.jp-credit-choice')[1].click();
    await flush();
    expect(f.titles.mock.calls[1][0]).toBe(other);
    finish([{id: 10, title: 'Stale'}]);
    await flush();
    expect(f.button('.jp-credit-remove').textContent).toContain(other.name);
    expect(f.sheet.picker.items).toEqual([{id: 2, title: 'North'}, {id: 3, title: 'South'}]);
});

it('keeps a normalized full name out of Manual even when punctuation differs', async () => {
    const f = setup();
    f.lookup.mockResolvedValueOnce([{...f.choice, name: 'Morgan O’Neill'}]);
    f.type("Morgan O'Neill");
    await flush();
    expect(f.titles).toHaveBeenCalledOnce();
    expect(f.sheet.picker.manualInput).toBe('');
});

it.each(['edit', 'step', 'close', 'pin', 'switch'])('discards stale candidate results after %s', async action => {
    const f = setup();
    let resolve!: (rows: typeof f.choice[]) => void;
    f.lookup.mockImplementationOnce(() => new Promise(done => {resolve = done;}));
    f.type(f.choice.name);
    await flush();
    expect(f.lookup).toHaveBeenCalledTimes(1);
    if (action === 'edit') f.type('');
    if (action === 'step') f.sheet.showStep({title: 'Manual'});
    if (action === 'close') { f.sheet.close(); close = undefined; }
    if (action === 'pin') f.sheet.picker.pin([{id: 5, title: 'Pinned'}], {text: f.choice.name});
    if (action === 'switch') f.button('.jp-seg-source button:last-child').click();
    resolve([f.choice]);
    await flush();
    expect(f.button('.jp-credit-choice')).toBeNull();
    expect(f.titles).not.toHaveBeenCalled();
    if (action === 'pin') expect(f.sheet.picker.items).toEqual([{id: 5, title: 'Pinned'}]);
    if (action === 'step') {
        f.button('.jp-back').click();
        await flush();
        expect(f.titles).toHaveBeenCalledTimes(1);
    }
});

it('keeps lookup and title errors independent and each retry targets its own request', async () => {
    const f = setup();
    f.lookup.mockRejectedValueOnce(new Error());
    f.titles.mockRejectedValueOnce(new Error()).mockResolvedValueOnce([]);
    f.type(f.choice.name);
    await flush();
    expect(f.button('.jp-credit-status').textContent).toContain('unavailable');
    expect(f.sheet.picker.items).toHaveLength(1);
    f.button('.jp-credit-retry').click();
    await flush();
    expect(f.button('.jp-credit-status').textContent).toContain('Credits unavailable');
    f.button('.jp-credit-retry').click();
    await flush();
    expect(f.button('.jp-credit-status').textContent).toContain('No credits');
    expect(f.fetch).toHaveBeenCalledTimes(1);
    expect(f.lookup).toHaveBeenCalledTimes(2);
    expect(f.titles).toHaveBeenCalledTimes(2);
});

it('retains the exact developer object across sources and never merges namesakes', async () => {
    const f = setup('game');
    f.lookup.mockResolvedValueOnce([{...f.choice, id: 3}, f.choice]);
    const input = f.type(f.choice.name);
    expect(input.placeholder).toBe('Title or developer');
    await flush();
    expect(f.titles).not.toHaveBeenCalled();
    f.button('.jp-credit-more')?.click();
    f.root.querySelectorAll<HTMLButtonElement>('.jp-credit-choice')[1].click();
    await flush();
    expect(f.titles.mock.calls[0][0]).toBe(f.choice);
    expect(f.button('.jp-credit-status').textContent).toContain('First 100 games');
    f.button('.jp-seg-source button:last-child').click();
    expect(f.button('.jp-credit')).toBeNull();
    f.button('.jp-seg-source button:first-of-type').click();
    await flush();
    expect(f.titles.mock.calls[1][0]).toBe(f.choice);
    expect(f.sheet.picker.items).toHaveLength(2);
    expect(f.button('.jp-more')).toBeNull();
    f.button('.jp-credit-remove').click();
    expect(f.sheet.picker.input.value).toBe(f.choice.name);
});

it('uses real matching book authors, preserves unrelated constraints and avoids a second lookup until requested', async () => {
    const f = setup('book');
    f.fetch.mockResolvedValueOnce([{id: 1, title: 'Book', authors: [f.choice.name]}]);
    const input = f.type('Morgan Lee -author:Other publisher:Press category:History');
    await flush();
    expect(input.placeholder).toBe('Title, author or ISBN');
    expect(f.button('.jp-credit-author').textContent).toBe('Books by Morgan Lee');
    expect(f.sheet.picker.manualInput).toBe('');
    expect(f.fetch).toHaveBeenCalledTimes(1);
    f.button('.jp-credit-author').click();
    await flush();
    expect(f.fetch).toHaveBeenCalledTimes(2);
    expect(f.sheet.picker.lens).toMatchObject({text: '', tokens: [
        {key: 'author', negate: true, values: ['Other']}, {key: 'publisher', values: ['Press']},
        {key: 'category', values: ['History']}, {key: 'author', values: [f.choice.name]}
    ]});
    expect(f.button('.jp-credit-author')).toBeNull();
    expect(input.placeholder).toBe('');
    expect(document.getElementById(input.getAttribute('aria-labelledby')!)?.textContent).toBe('Title, author or ISBN');
    expect(f.lookup).not.toHaveBeenCalled();
});

it('suppresses partial filters, IDs, links and one-character input', async () => {
    const f = setup('game');
    for (const text of ['🌙', 'x', 'Morgan unknown:bad', 'Lee "unfinished', 'https://example.org/123', 'tt1234567']) {
        f.type(text);
        await flush();
    }
    expect(f.lookup).not.toHaveBeenCalled();
    expect(f.fetch).toHaveBeenCalled();
});

it('keeps the title retry reachable beside available credits', async () => {
    const f = setup();
    f.fetch.mockRejectedValueOnce(new Error());
    f.type(f.choice.name);
    await flush();
    expect(f.sheet.picker.items).toHaveLength(2);
    expect(f.button('.jp-state-actions button').textContent).toBe('Retry titles');
    f.button('.jp-state-actions button').click();
    await flush();
    expect(f.sheet.picker.items).toHaveLength(3);
    expect(f.fetch).toHaveBeenCalledTimes(2);
    expect(f.lookup).toHaveBeenCalledTimes(1);
    expect(f.titles).toHaveBeenCalledTimes(1);
});

it('retains the active ordinary ID and provider pagination as mixed results arrive', async () => {
    let more!: () => void;
    const f = setup();
    vi.stubGlobal('IntersectionObserver', class {
        constructor(callback: IntersectionObserverCallback) {
            more = () => callback([{isIntersecting: true} as IntersectionObserverEntry], this as unknown as IntersectionObserver);
        }
        observe() {}
        disconnect() {}
    });
    f.fetch.mockResolvedValueOnce([{id: 1, title: 'Regular'}, {id: 4, title: 'Last'}])
        .mockResolvedValueOnce([{id: 2, title: 'North (title match)'}]);
    const field = f.type(f.choice.name);
    await vi.advanceTimersByTimeAsync(5);
    field.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}));
    f.button('.jp-results [role=listbox]').dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}));
    await flush();
    expect(f.button('.jp-results .is-active').textContent).toContain('Last');
    expect(f.button('.jp-more')).not.toBeNull();
    more();
    await flush();
    expect(f.button('.jp-results .is-active').textContent).toContain('Last');
    expect(f.sheet.picker.items).toHaveLength(4);
    expect(f.sheet.picker.items).toContainEqual({id: 2, title: 'North (title match)'});
    expect(f.button('.jp-more')).toBeNull();
    expect(f.fetch).toHaveBeenCalledTimes(2);
    expect(f.titles).toHaveBeenCalledTimes(1);
});

it('keeps Remove reachable after Clear filters and still suggests typed filters on desktop', async () => {
    const f = setup('movie', false);
    const suggestions = f.button('.jp-suggest');
    expect(suggestions.textContent).toContain('Since 2000');
    expect(suggestions.hidden).toBe(false);
    const input = f.type(f.choice.name);
    await flush();
    f.button('.jp-credit-choice').click();
    f.type('Absent');
    const clear = f.button('.jp-state-actions button');
    clear.focus();
    clear.click();
    expect(document.activeElement).toBe(input);
    expect(suggestions.hidden).toBe(true);
    input.blur();
    input.focus();
    expect(suggestions.hidden).toBe(true);
    f.type('year:');
    expect(suggestions.hidden).toBe(false);
    f.type('');
    expect(suggestions.hidden).toBe(true);
    f.button('.jp-credit-remove').click();
    expect(input.value).toBe(f.choice.name);
});

it.each(['movie', 'game'])('prompts for a matching %s name when ordinary titles are empty', async kind => {
    const f = setup(kind);
    f.fetch.mockResolvedValueOnce([]);
    f.lookup.mockResolvedValueOnce([f.choice, {...f.choice, id: 23}]);
    f.type(f.choice.name);
    await flush();
    expect(f.sheet.picker.hasCreditMatches).toBe(true);
    expect(f.sheet.picker.manualInput).toBe('');
    expect(f.button('.jp-credit.is-choices-only .jp-credit-label')?.textContent).toBe(kind === 'game' ? 'Choose a developer' : 'Choose a person');
    expect(f.button('.jp-state')).toBeNull();
    expect(f.titles).not.toHaveBeenCalled();
});

it('keeps manual entry available alongside Retry when a chosen identity fails', async () => {
    const f = setup();
    f.fetch.mockResolvedValueOnce([]);
    f.lookup.mockResolvedValueOnce([f.choice, {...f.choice, id: 23}]);
    f.titles.mockRejectedValueOnce(new Error());
    f.type(f.choice.name);
    await flush();
    f.button('.jp-credit-choice').click();
    await flush();
    expect(f.button('.jp-state-actions button').textContent).toBe('Retry');
    expect(f.sheet.picker.hasCreditMatches).toBe(true);
    expect(f.button('.jp-credit.is-choices-only')).toBeNull();
});

it('keeps a failed ordinary title request actionable beside ambiguous names', async () => {
    const f = setup();
    f.fetch.mockRejectedValueOnce(new Error());
    f.lookup.mockResolvedValueOnce([f.choice, {...f.choice, id: 23}]);
    f.type(f.choice.name);
    await flush();
    expect(f.button('.jp-credit-choice')).not.toBeNull();
    expect(f.button('.jp-credit.is-choices-only')).toBeNull();
    expect(f.button('.jp-state-actions button').textContent).toBe('Retry titles');
    expect(f.sheet.picker.hasCreditMatches).toBe(false);
});

it.each(['movie', 'game'])('waits for both %s name and credit responses before declaring no hits', async kind => {
    const f = setup(kind);
    let people!: (rows: typeof f.choice[]) => void;
    let titles!: (rows: {id: number; title: string}[]) => void;
    f.fetch.mockResolvedValueOnce([]);
    f.lookup.mockImplementationOnce(() => new Promise(resolve => {people = resolve;}));
    f.titles.mockImplementationOnce(() => new Promise(resolve => {titles = resolve;}));
    f.type(f.choice.name);
    const waiting = (message: string) => {
        expect(f.button('.jp-results .jp-state')).toBeNull();
        expect(f.button('.jp-results').textContent).not.toContain('Add without lookup');
        expect(f.button('.jp-results .jp-credit-choice')).toBeNull();
        expect(f.button('.jp-results [role=status]')?.textContent).toBe(message);
    };
    await vi.advanceTimersByTimeAsync(100);
    expect(f.fetch).toHaveBeenCalledTimes(1);
    expect(f.lookup).not.toHaveBeenCalled();
    const lookup = kind === 'game' ? 'Looking up developers…' : 'Looking up people…';
    waiting(lookup);
    await flush();
    expect(f.lookup).toHaveBeenCalledTimes(1);
    waiting(lookup);
    people([f.choice]);
    await flush();
    expect(f.titles).toHaveBeenCalledTimes(1);
    waiting(kind === 'game' ? 'Loading games…' : 'Loading credits…');
    titles([{id: 16, title: 'North'}]);
    await flush();
    expect(f.sheet.picker.items).toEqual([{id: 16, title: 'North'}]);
    expect(f.button('.jp-credit-choice').disabled).toBe(false);
    expect(f.button('.jp-results .jp-state')).toBeNull();
});

it('keeps title retry actionable during a pending name lookup', async () => {
    const f = setup();
    f.fetch.mockRejectedValueOnce(new Error());
    f.type(f.choice.name);
    await vi.advanceTimersByTimeAsync(100);
    expect(f.button('.jp-state-actions button').textContent).toBe('Retry titles');
    f.button('.jp-state-actions button').click();
    await vi.advanceTimersByTimeAsync(100);
    expect(f.sheet.picker.items).toEqual([{id: 1, title: 'Regular'}]);
    expect(f.lookup).not.toHaveBeenCalled();
});

it.each(['empty', 'success'])('restores the same exact match after repeated credit failures then %s', async result => {
    const f = setup();
    f.fetch.mockResolvedValueOnce([]);
    const rows = result === 'empty' ? [] : [{id: 16, title: 'North'}];
    f.titles.mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(rows);
    f.type(f.choice.name);
    await flush();
    for (let attempt = 0; attempt < 2; attempt++) {
        expect(f.button('.jp-credit-status').textContent).toBe('Credits unavailable.');
        expect(f.button('.jp-credit-choice').disabled).toBe(false);
        f.button('.jp-credit-retry').click();
        expect(f.button('.jp-credit-status').textContent).toBe('Loading credits…');
        expect(f.button('.jp-credit-choice')).toBeNull();
        await flush();
    }
    expect(f.button('.jp-credit-retry')).toBeNull();
    expect(f.button('.jp-credit-choice').disabled).toBe(false);
    if (!rows.length) expect(f.button('.jp-credit-status').textContent).toBe('No credits found.');
    f.button('.jp-credit-choice').click();
    expect(f.button('.jp-credit-remove')).not.toBeNull();
    expect(f.sheet.picker.items).toEqual(rows);
    expect(f.fetch).toHaveBeenCalledTimes(1);
    expect(f.lookup).toHaveBeenCalledTimes(1);
    expect(f.titles).toHaveBeenCalledTimes(3);
});

it('waits through an empty title retry while the exact match is still loading', async () => {
    const f = setup();
    f.fetch.mockRejectedValueOnce(new Error()).mockResolvedValueOnce([]);
    let finish!: (rows: {id: number; title: string}[]) => void;
    f.titles.mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
    f.type(f.choice.name);
    await flush();
    f.button('.jp-state-actions button').click();
    await flush();
    expect(f.button('.jp-credit-status').textContent).toBe('Loading credits…');
    expect(f.button('.jp-state')).toBeNull();
    finish([]);
    await flush();
    expect(f.button('.jp-credit-choice').disabled).toBe(false);
    expect(f.button('.jp-credit-status').textContent).toBe('No credits found.');
    expect(f.fetch).toHaveBeenCalledTimes(2);
    expect(f.titles).toHaveBeenCalledTimes(1);
});

it('keeps the highlighted movie, preview and Enter aligned when a late credit sorts into a newer decade', async () => {
    const f = setup('movie', false, true);
    const old = {id: 1, title: f.choice.name, release_date: '1997-04-01'};
    const recent = {id: 2, title: 'North', release_date: '2024-05-01'};
    f.fetch.mockResolvedValueOnce([old]);
    f.titles.mockResolvedValueOnce([recent]);
    const input = f.type(f.choice.name);
    const key = (target: HTMLElement, key: string) => target.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true}));
    const list = () => f.button('.jp-results [role=listbox]');
    const active = () => document.getElementById(list().getAttribute('aria-activedescendant')!)?.querySelector('.jp-name')?.textContent;
    await vi.advanceTimersByTimeAsync(10);
    key(input, 'ArrowDown');
    await vi.advanceTimersByTimeAsync(150);
    expect(active()).toBe(old.title);
    expect(f.button('.jp-aside .jp-peek-overview')?.textContent).toBe('Movie 1');
    await flush();
    expect([...list().querySelectorAll('.jp-name')].map(node => node.textContent)).toEqual([recent.title, old.title]);
    expect(active()).toBe(old.title);
    expect(f.sheet.picker.rows).toEqual([old]);
    expect(f.sheet.picker.items).toEqual([recent, old]);
    key(list(), 'ArrowUp');
    await vi.advanceTimersByTimeAsync(150);
    expect(active()).toBe(recent.title);
    expect(f.button('.jp-aside .jp-peek-overview')?.textContent).toBe('Movie 2');
    key(list(), 'Enter');
    expect(f.sheet.selectedRows()).toEqual([recent]);
    expect(f.button('.jp-results [aria-selected=true] .jp-name').textContent).toBe(recent.title);
    key(list(), 'ArrowDown');
    await vi.advanceTimersByTimeAsync(150);
    expect(active()).toBe(old.title);
    expect(f.button('.jp-aside .jp-peek-overview')?.textContent).toBe('Movie 2');
    expect(f.sheet.selectedRows()).toEqual([recent]);
});

it.each(['settled', 'pending'])('restores %s automatic credits after Back releases an inert search picker', async phase => {
    const f = setup(phase === 'settled' ? 'movie' : 'game');
    f.fetch.mockResolvedValueOnce([]);
    let release!: (rows: {id: number; title: string}[]) => void;
    if (phase === 'pending') f.titles.mockImplementationOnce(() => new Promise(resolve => {release = resolve;}));
    const input = f.type(f.choice.name);
    await flush();
    const picker = f.sheet.picker;
    if (phase === 'settled') expect(picker.items).toHaveLength(2);
    // Reflect HTMLElement.inert as the browser does when entering manual Add.
    picker.root.setAttribute('inert', '');
    input.disabled = true;
    f.sheet.showStep({title: 'Add without lookup', onBack() {
        picker.root.removeAttribute('inert');
        input.disabled = false;
        if (phase === 'settled') picker.refresh();
    }});
    if (phase === 'pending') {
        release([{id: 88, title: 'Stale'}]);
        await flush();
    }
    f.button('.jp-back').click();
    await flush();
    expect(input.value).toBe(f.choice.name);
    expect(picker.items).toEqual([{id: 2, title: 'North'}, {id: 3, title: 'South'}]);
    expect(f.button('.jp-credit-choice').textContent).toContain(f.choice.name);
    expect(f.fetch).toHaveBeenCalledTimes(1);
    expect(f.titles).toHaveBeenCalledTimes(phase === 'pending' ? 2 : 1);
});

it.each(['visible', 'scrolled away', 'moved focus', 'moved scroll'] as const)('follows a regrouped keyboard option only while owned and visible (%s)', async mode => {
    const f = setup('movie', false, true);
    const old = {id: 1, title: f.choice.name, release_date: '1997-04-01'};
    const recent = {id: 2, title: 'North', release_date: '2024-05-01'};
    f.fetch.mockResolvedValueOnce([old]);
    f.titles.mockResolvedValueOnce([recent]);
    const input = f.type(f.choice.name);
    await vi.advanceTimersByTimeAsync(100);
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}));
    const results = f.button('.jp-results');
    const card = f.button('.jp-results [role=option].is-active');
    Object.defineProperties(results, {clientHeight: {value: 200}, scrollHeight: {value: 600}});
    results.getBoundingClientRect = () => new DOMRect(0, 0, 300, 200);
    results.scrollTop = mode === 'scrolled away' ? 100 : 0;
    card.getBoundingClientRect = () => new DOMRect(0, (card.dataset.index === '0' ? 20 : 268) - results.scrollTop, 100, 80);
    await vi.advanceTimersByTimeAsync(400);
    expect(card.dataset.index).toBe('1');
    if (mode === 'moved focus') input.focus();
    if (mode === 'moved scroll') results.scrollTop = 22;
    await vi.advanceTimersByTimeAsync(30);
    expect(results.scrollTop).toBe({'visible': 148, 'scrolled away': 100, 'moved focus': 0, 'moved scroll': 22}[mode]);
    if (mode === 'moved focus') expect(document.activeElement).toBe(input);
});
