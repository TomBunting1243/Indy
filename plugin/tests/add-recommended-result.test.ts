import {afterEach, expect, it, vi} from 'vitest';
import JackPicker from '../vendor/add-media/JackPicker.js';
import {JackLens, defineSchema, type Lens} from '../src/lens';
import {installObsidianDom, Notice, setIcon} from './obsidian-mock';
import {fixture, load} from './playlist-add-script-fixture';

type Medium = 'movie' | 'tv' | 'game';
const title = 'Little Women';
const films = [
    {id: 331482, title, year: '2019', meta: 'Drama', badge: 'Completed'},
    {id: 9587, title, year: '1994', meta: 'Period drama'},
    {id: 43436, title, year: '1949', meta: 'Romance'},
];
type Row = typeof films[number];
const recommendation = (medium: Medium = 'movie') => ({
    medium, provider: medium === 'game' ? 'igdb' : 'tmdb', id: films[1].id, current: (): boolean => true,
});
const cleanup: Array<() => void> = [];
afterEach(() => {
    while (cleanup.length) cleanup.pop()!();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

function open({medium = 'movie', hint = recommendation(medium), compact = true, pages = [films],
    source, first, lens}: {medium?: Medium; hint?: ReturnType<typeof recommendation> | null; compact?: boolean;
        pages?: Row[][]; source?: string; first?: Promise<Row[]>; lens?: Lens} = {}) {
    installObsidianDom();
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'appendText');
    Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value: HTMLElement.prototype.append});
    cleanup.push(() => {
        if (original) Object.defineProperty(HTMLElement.prototype, 'appendText', original);
        else Reflect.deleteProperty(HTMLElement.prototype, 'appendText');
    });
    vi.stubGlobal('localStorage', {getItem: () => null, setItem: vi.fn()});
    class Modal {
        modalEl = document.createElement('div');
        contentEl = this.modalEl.createDiv();
        open() {document.body.append(this.modalEl); this.onOpen();}
        close() {this.onClose(); this.modalEl.remove();}
        onOpen() {}
        onClose() {}
    }
    const provider = medium === 'game' ? 'igdb' : 'tmdb';
    const schema = defineSchema<Row>({text: ['title'], fields: {year: {type: 'enum', get: row => row.year}, genre: {type: 'enum', get: () => 'Drama'}},
        groups: [{key: 'year', label: 'Year', get: row => row.year}],
        sorts: [{key: '', label: 'Relevance', get: null}, {key: 'year', label: 'Year', get: row => row.year}]});
    const item = (row: Row) => ({...row});
    const commit = vi.fn();
    const preview = vi.fn(async (row: Row) => ({facts: [['Year', row.year]]}));
    const fetch = vi.fn(async (query: Lens, page: number) => page === 1 && query.text === title && first ? first : pages[page - 1]);
    let append!: () => void;
    vi.stubGlobal('IntersectionObserver', class {
        constructor(callback: (entries: {isIntersecting: boolean}[]) => void) {append = () => callback([{isIntersecting: true}]);}
        observe() {}
        disconnect() {}
    });
    const remote = {delay: 0, cached: () => true, key: (query: Lens) => query.text, fetch, pageSize: pages.length > 1 ? 2 : 50};
    const sheet = JackPicker().openSheet({}, {
        id: medium + '-add', compact, title: 'Add', Lens: JackLens, obsidian: {Modal, Notice, setIcon},
        initialSearch: title, initialRecommendation: hint ?? undefined, source: source ?? provider,
        destinations: ['Queue', 'Index'], multi: false, keyOf: (row: Row) => provider + ':' + row.id,
        sources: {
            [provider]: {label: provider, schema, item, remote, lens, preview},
            local: {label: 'Library', schema, item, rows: () => films},
        }, commit,
    });
    cleanup.push(() => sheet.close());
    const root = (): HTMLElement => sheet.picker.root;
    const rows = () => [...root().querySelectorAll<HTMLButtonElement>('.jp-results [role="option"]')];
    const years = () => (sheet.picker.items as Row[]).map(row => row.year);
    const ready = async (n = films.length) => vi.waitFor(() => expect(rows()).toHaveLength(n), {timeout: 3000});
    const input = (): HTMLInputElement => sheet.picker.input;
    const type = (value: string) => {input().value = value; input().dispatchEvent(new Event('input', {bubbles: true}));};
    return {sheet, root, rows, years, ready, input, type, fetch, preview, commit, more: () => append()};
}

it('shows the exact 1994 recommendation without picking the watched 2019 edition or committing', async () => {
    const f = open();
    await f.ready();
    expect(f.years()).toEqual(['1994', '2019', '1949']);
    expect(f.input().value).toBe(title);
    expect(f.fetch).toHaveBeenCalledWith(expect.objectContaining({text: title}), 1);
    expect(f.sheet.destination).toBe('Queue');
    expect(f.rows().map(row => row.querySelector('small')?.textContent)).toEqual(f.years());
    expect(f.rows()[0].querySelector('.jp-meta')?.textContent).toBe('Recommended · Period drama');
    expect(f.rows()[1].querySelector('.jp-badge')?.textContent).toBe('Watched');
    expect(f.sheet.selected.size).toBe(0);
    expect(f.root().querySelector<HTMLButtonElement>('.jp-foot .mod-cta')?.disabled).toBe(true);
    expect(f.commit).not.toHaveBeenCalled();
});

const key = (target: HTMLElement, value: string) => target.dispatchEvent(new KeyboardEvent('keydown', {key: value, bubbles: true, cancelable: true}));

it.each(['input Enter', 'results Enter', 'row click', 'desktop double-click', 'existing pick'] as const)(
    'protects selection through a pending remote search after a recommendation (%s)', async action => {
        const f = open({compact: action !== 'desktop double-click', pages: [[films[1]]]});
        await f.ready(1);
        expect(f.rows()[0].textContent).toContain('Recommended');
        const prior = f.rows()[0];
        const picked = action === 'existing pick';
        if (picked) prior.click();
        const add = () => f.root().querySelector<HTMLButtonElement>('.jp-foot .mod-cta')!;
        expect(add().disabled).toBe(!picked);

        const fresh = {...films[2], id: 391698, title: 'Lady Bird', year: '2017'};
        let resolve!: (rows: Row[]) => void;
        const pending = new Promise<Row[]>(done => {resolve = done;});
        f.fetch.mockImplementation(() => pending);
        const writes = vi.mocked(localStorage.setItem).mock.calls.length;
        f.type(fresh.title);
        // The next timer cannot run between the input event and this keystroke.
        if (action === 'input Enter' || picked) key(f.input(), 'Enter');
        await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledWith(expect.objectContaining({text: fresh.title}), 1));
        const stale = f.rows()[0] ?? prior;
        if (action === 'results Enter') {
            key(f.input(), 'ArrowDown');
            key(f.root().querySelector<HTMLElement>('.jp-results')!, 'Enter');
        } else if (action === 'row click') stale.click();
        else if (action === 'desktop double-click') stale.dispatchEvent(new MouseEvent('dblclick', {bubbles: true}));

        const expected = picked ? [films[1]] : [];
        expect(f.commit).not.toHaveBeenCalled();
        expect(f.sheet.selectedRows()).toEqual(expected);
        expect(add().disabled).toBe(!picked);
        expect(localStorage.setItem).toHaveBeenCalledTimes(writes);
        expect(f.rows()).toHaveLength(0);
        expect(f.root().querySelector('.jp-skeleton')).not.toBeNull();
        expect(f.sheet.destination).toBe('Queue');
        resolve([fresh]);
        await vi.waitFor(() => expect(f.rows()[0]?.textContent).toContain(fresh.title));
        expect(f.sheet.selectedRows()).toEqual(expected);
        expect(f.rows()[0].textContent).not.toContain('Recommended');
        f.rows()[0].click();
        expect(f.sheet.selectedRows()).toEqual([fresh]);
        expect(add().disabled).toBe(false);
        expect(f.commit).not.toHaveBeenCalled();
    },
);

it('picks a settled same-key remote match once on Enter, including through its refresh', async () => {
    const f = open({pages: [[films[1]]]});
    await f.ready(1);
    key(f.input(), 'Enter');
    expect(f.sheet.selectedRows()).toEqual([films[1]]);
    await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledTimes(2));
    expect(f.sheet.selectedRows()).toEqual([films[1]]);
    expect(f.commit).not.toHaveBeenCalled();
});

it.each(['closed', 'query changed'] as const)('refuses a held Select button from a %s preview', async reason => {
    const f = open({pages: [[films[1]]]});
    await f.ready(1);
    f.sheet.picker.peek(films[1]);
    const select = f.root().querySelector<HTMLButtonElement>('.jp-peek-actions .mod-cta')!;
    expect(select.textContent).toBe('Select');
    if (reason === 'closed') f.sheet.picker.dismissPreview();
    else f.type('Lady Bird');
    select.click();
    expect(f.sheet.selectedRows()).toEqual([]);
    expect(select.isConnected).toBe(false);
    expect(f.commit).not.toHaveBeenCalled();
});

it('keeps Deselect for the checked footer preview outside the new results', async () => {
    const f = open({pages: [[films[1]]]});
    await f.ready(1);
    f.rows()[0].click();
    f.fetch.mockResolvedValue([]);
    f.type('Lady Bird');
    await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledTimes(2));
    expect(f.rows()).toHaveLength(0);
    f.root().querySelector<HTMLButtonElement>('.jp-show-detail')!.click();
    const deselect = f.root().querySelector<HTMLButtonElement>('.jp-peek-actions button:last-child')!;
    expect(deselect.textContent).toBe('Deselect');
    deselect.click();
    expect(f.sheet.selectedRows()).toEqual([]);
    expect(f.commit).not.toHaveBeenCalled();
});

it.each(['resolves', 'rejects'])('keeps new pagination available when the previous query page %s late', async outcome => {
    const f = open({pages: [films.slice(0, 2), [films[2]]]});
    await f.ready(2);
    let finish!: () => void;
    const stale = new Promise<Row[]>((resolve, reject) => {
        finish = () => outcome === 'resolves' ? resolve([films[2]]) : reject(new Error('previous provider request'));
    });
    const fresh = [{...films[0], id: 10}, {...films[1], id: 11}];
    f.fetch.mockReturnValueOnce(stale).mockResolvedValueOnce(fresh);
    f.more();
    expect(f.fetch).toHaveBeenCalledTimes(2);
    f.type('Lady Bird');
    await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledTimes(3));
    await f.ready(2);
    finish();
    await stale.catch(() => {});
    expect(f.sheet.picker.items).toEqual(fresh);
    f.more();
    expect(f.fetch).toHaveBeenLastCalledWith(expect.objectContaining({text: 'Lady Bird'}), 2);
    await f.ready(3);
    expect(f.sheet.selectedRows()).toEqual([]);
});

it('keeps keyboard, preview and rendered order aligned, including after a layout change', async () => {
    const f = open({compact: false});
    const aside = f.root().querySelector<HTMLElement>('.jp-aside')!;
    Object.defineProperty(aside, 'offsetWidth', {value: 440});
    await f.ready();
    expect(f.rows()[0].querySelector('.jp-meta')?.textContent).toBe('Recommended · 1994 · Period drama');
    expect(f.root().querySelector('.jp-match-count')?.textContent).toBe('3 matches');
    await vi.waitFor(() => expect(f.preview).toHaveBeenCalled(), {timeout: 3000});
    expect(f.preview.mock.calls[0][0]).toBe(films[1]);
    expect(f.sheet.selected.size).toBe(0);
    f.root().querySelector<HTMLButtonElement>('.jp-view button:first-of-type')!.click();
    expect(f.rows()[0].querySelector('.jp-meta')?.textContent).toBe('Recommended · Period drama');
    key(f.input(), 'ArrowDown');
    const results = f.root().querySelector<HTMLElement>('.jp-results')!;
    key(results, 'Enter');
    expect(f.sheet.selectedRows()[0]).toBe(films[1]);
    key(results, 'ArrowDown');
    key(results, 'Enter');
    expect(f.sheet.selectedRows()[0]).toBe(films[0]);
    expect(f.commit).not.toHaveBeenCalled();
    expect(f.fetch).toHaveBeenCalledOnce();
});

it.each(['movie', 'tv', 'game'] as const)('keeps %s first-result identity and all cached provider rows unchanged through redraw and append', async medium => {
    const page = films.slice(0, 2);
    const f = open({medium, pages: [page, [films[1], films[2]]]});
    await f.ready(2);
    f.sheet.picker.refresh();
    expect(f.years()).toEqual(['1994', '2019']);
    f.more();
    await f.ready();
    expect(f.years()).toEqual(['1994', '2019', '1949']);
    expect(f.rows().filter(row => row.textContent?.includes('Recommended'))).toHaveLength(1);
    expect(page.map(row => row.year)).toEqual(['2019', '1994']);
    expect(f.fetch.mock.calls.map(([, page]) => page)).toEqual([1, 2]);
    f.rows()[0].click();
    expect(f.sheet.selectedRows()[0]).toBe(films[1]);
    expect(f.commit).not.toHaveBeenCalled();
});

it('does not promote a match that first appears on a later page', async () => {
    const f = open({pages: [[films[0], films[2]], [films[1]]]});
    await f.ready(2);
    f.more();
    await f.ready();
    expect(f.years()).toEqual(['2019', '1949', '1994']);
    expect(f.root().textContent).not.toContain('Recommended');
});

it('shows only the cue when a list row has no secondary facts', async () => {
    const f = open({pages: [[films[0], {...films[1], meta: ''}]]});
    await f.ready(2);
    expect(f.rows()[0].querySelector('.jp-meta')?.textContent).toBe('Recommended');
});

it.each([
    ['ordinary search', null],
    ['missing', {...recommendation(), id: 12345678}],
    ['zero', {...recommendation(), id: 0}],
    ['different medium', recommendation('tv')],
    ['different provider', {...recommendation(), provider: 'igdb'}],
    ['unavailable owner', {...recommendation(), current: () => {throw Error('Owner closed');}}],
    ['stale owner', {...recommendation(), current: (): boolean => false}],
] as const)('preserves the original order and omits the cue for %s', async (_reason, hint) => {
    const f = open({hint});
    await f.ready();
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    expect(f.root().textContent).not.toContain('Recommended');
    expect(f.fetch).toHaveBeenCalledOnce();
});

it.each([
    {media_type: 'tv'}, {medium: 'game'}, {provider: 'igdb'}, {manual: true}, {source: 'local'}, {source: 'igdb'}, {file: {path: 'Local.md'}},
])('ignores an ineligible matching ID %j', async fields => {
    const f = open({pages: [[films[0], {...films[1], ...fields}, films[2]]]});
    await f.ready();
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    expect(f.root().textContent).not.toContain('Recommended');
});

it.each([
    ['movie', 'googleBooks'], ['tv', 'googleBooks'], ['game', 'steam'],
] as const)('does not promote a matching %s ID from %s without a provider field', async (medium, source) => {
    const foreign = {...films[1], source};
    const f = open({medium, pages: [[films[0], foreign, films[2]]]});
    await f.ready();
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    expect(f.root().textContent).not.toContain('Recommended');
});

it.each([
    ['movie', 'tmdb'], ['tv', 'tmdb'], ['tv', 'search'], ['game', 'igdb'],
] as const)('recognizes a matching %s ID with source %s', async (medium, source) => {
    const match = {...films[1], source};
    const f = open({medium, pages: [[films[0], match, films[2]]]});
    await f.ready();
    expect(f.years()).toEqual(['1994', '2019', '1949']);
    expect(f.rows()[0].textContent).toContain('Recommended');
});

it('does not guess between duplicate provider IDs', async () => {
    const f = open({pages: [[films[0], films[1], {...films[2], id: films[1].id}]]});
    await f.ready();
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    expect(f.root().textContent).not.toContain('Recommended');
});

it('retires the cue on a source change even after returning to the originating provider', async () => {
    const f = open();
    await f.ready();
    const source = (i: number) => f.root().querySelectorAll<HTMLButtonElement>('.jp-seg-source button')[i].click();
    source(1);
    await f.ready();
    expect(f.root().textContent).not.toContain('Recommended');
    source(0);
    await f.ready();
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    expect(f.root().textContent).not.toContain('Recommended');
});

it('does not resurrect a late first response after an edit and return to the same title', async () => {
    let resolve!: (rows: Row[]) => void;
    const first = new Promise<Row[]>(done => {resolve = done;});
    const f = open({first});
    await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledOnce());
    f.type('Another film');
    await f.ready();
    resolve(films);
    f.type(title);
    await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledTimes(3));
    await f.ready();
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    expect(f.root().textContent).not.toContain('Recommended');
    expect(f.commit).not.toHaveBeenCalled();
});

it.each<Partial<Lens>>([
    {sort: 'year', direction: 'asc'}, {group: 'year'}, {tokens: [{key: 'year', op: 'is', values: ['1994'], negate: false}]},
])('does not override a filtered, sorted or grouped lens %j or restore the cue on clear', async change => {
    const f = open();
    await f.ready();
    f.sheet.picker.setLens(change);
    expect(f.root().textContent).not.toContain('Recommended');
    f.sheet.picker.setLens({text: title, tokens: [], sort: '', direction: '', group: ''});
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    expect(f.root().textContent).not.toContain('Recommended');
});

it.each(['movie', 'tv', 'game'] as const)('forwards the separate hint and editable initial text through the %s Add script', async medium => {
    installObsidianDom();
    const f = fixture(medium === 'game' ? 'game' : 'movie', false);
    cleanup.push(() => f.unload());
    const picker = f.tp.user.JackPicker();
    const spy = vi.spyOn(picker, 'openSheet');
    f.tp.user.JackPicker = () => picker;
    const scope = () => ({check() {}, rows: () => [], localRows: () => [], providerId: String, destinations: ['Queue', 'Backlog', 'Index']});
    const script = load(medium === 'tv' ? 'scopedTvAddLens' : medium + 'AddLens');
    const hint = recommendation(medium);
    await script(f.tp, {initialSearch: title, initialRecommendation: hint}, medium === 'movie' ? undefined : scope);
    expect(spy).toHaveBeenCalledOnce();
    expect(spy.mock.calls[0][1]).toMatchObject({id: medium + '-add', initialSearch: title, initialRecommendation: hint});
    expect(f.details).not.toHaveBeenCalled();
    expect(f.add).not.toHaveBeenCalled();
});

it('does not reorder a local launch or initiate any remote work', async () => {
    const f = open({source: 'local'});
    await f.ready();
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    expect(f.root().textContent).not.toContain('Recommended');
    expect(f.fetch).not.toHaveBeenCalled();
});

it('keeps a saved genre search in provider order even after its filter is cleared', async () => {
    const f = open({lens: {text: title, tokens: [{key: 'genre', op: 'is', values: ['Drama'], negate: false}]}});
    await f.ready();
    expect(f.root().querySelector('.jp-token')?.textContent).toContain('Drama');
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    f.sheet.picker.setLens({tokens: []});
    expect(f.root().textContent).not.toContain('Recommended');
    expect(f.years()).toEqual(['2019', '1994', '1949']);
});

it('checks the owner again after an in-flight provider request', async () => {
    let resolve!: (rows: Row[]) => void;
    const first = new Promise<Row[]>(done => {resolve = done;});
    let current = true;
    const f = open({first, hint: {...recommendation(), current: () => current}});
    await vi.waitFor(() => expect(f.fetch).toHaveBeenCalledOnce());
    current = false;
    resolve(films);
    await f.ready();
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    expect(f.root().textContent).not.toContain('Recommended');
});

it('retires the cue on paste before native text insertion, including a subsequent pinned result', async () => {
    const f = open();
    await f.ready();
    f.input().dispatchEvent(new Event('paste', {bubbles: true, cancelable: true}));
    expect(f.years()).toEqual(['2019', '1994', '1949']);
    f.sheet.picker.pin([films[1]], {text: title});
    expect(f.root().textContent).not.toContain('Recommended');
    expect(f.sheet.selected.size).toBe(0);
    expect(f.commit).not.toHaveBeenCalled();
});

it('drops the initial recommendation when switching from a movie to TV through the Add title menu', async () => {
    installObsidianDom();
    const movieAddLens = vi.fn(async (_tp: unknown, _options: {titleMenu: Array<{label: string; onClick(): void}>}) => ({}));
    const tvAddLens = vi.fn(async () => ({}));
    const tp = {user: {movieAddLens, tvAddLens}};
    const hint = recommendation();
    await load('mediaAddLens')(tp, {medium: 'movie', initialSearch: title, initialRecommendation: hint});
    const options = movieAddLens.mock.calls[0][1];
    expect(options).toMatchObject({initialRecommendation: hint});
    options.titleMenu.find(entry => entry.label === 'TV')!.onClick();
    await vi.waitFor(() => expect(tvAddLens).toHaveBeenCalledOnce());
    expect(tvAddLens).toHaveBeenCalledWith(tp, expect.objectContaining({medium: 'tv', initialSearch: title}));
    expect(tvAddLens).not.toHaveBeenCalledWith(tp, expect.objectContaining({initialRecommendation: expect.anything()}));
});
