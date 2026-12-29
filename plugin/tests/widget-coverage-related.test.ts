import {widgetFixture, hostMethod} from './widget-coverage-fixtures';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Menu, type MenuItem, type TFile} from 'obsidian';
import {bindMediaCustomization, defaultCustomizationDraft, refreshMediaCustomization, storedMediaCustomization} from '../src/media-customization';
import {normalizeSettings} from '../src/settings-model';
import {setWidgetPreference, type WidgetScope, type WidgetValue} from '../src/widget-settings';
import {ProductionEdits} from '../src/production-edits';
import {PINNED, type ConnectionsDeps} from '../src/connections-core';
import {renderConnections} from '../src/connections-view';
import {HiddenStore} from '../src/hidden-store';
import {mountMoreLikeThis, type MoreLikeDeps} from '../src/more-like-this-view';
import {mountChartCard} from '../src/chart-card';
import {renderHome, type HomeDeps} from '../src/home-view';
import type {HomeRows} from '../src/home-model';

beforeEach(() => {
    hostMethod(HTMLElement.prototype, 'appendText', HTMLElement.prototype.append);
    hostMethod(HTMLElement.prototype, 'scrollIntoView', vi.fn());
    hostMethod(Menu.prototype, 'showAtMouseEvent', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

function fixture() {
    const h = widgetFixture(), {app, scope} = h, draft = defaultCustomizationDraft();
    let settings = normalizeSettings({});
    scope.register(bindMediaCustomization(app, () => settings));
    const apply = (key: string, value?: WidgetValue, kind: WidgetScope = 'movie') => {
        setWidgetPreference(draft.options, kind, key, value);
        settings = normalizeSettings(JSON.parse(JSON.stringify({mediaCustomization: storedMediaCustomization(draft)})));
        expect(settings.mediaCustomizationInvalid).toBeFalsy();
        refreshMediaCustomization(app);
    };
    const fields = new Map<string, Record<string, unknown>>();
    h.raw.metadataCache.getFileCache = file => ({frontmatter: fields.get(file.path) ?? {}});
    const note = (title: string, extras: Record<string, unknown> = {}) => {
        const file = h.file('Library/Movies/' + title + '.md', 'Original ' + title);
        const frontmatter = {Type: 'movie', Title: title, Status: 'Queue', Year: 1989, ...extras};
        fields.set(file.path, frontmatter);
        return {file, frontmatter, title, status: frontmatter.Status, year: '1989'};
    };
    const local = new Map<string, unknown>();
    Object.assign(app, {loadLocalStorage: (key: string) => local.get(key), saveLocalStorage: (key: string, value: unknown) => local.set(key, value)});
    return {h, app, scope, note, apply};
}

it.each([
    ['connections.year', 'year', 'Year', '1989'],
    ['connections.status', 'status', 'Status', 'Queue'],
    ['connections.count', 'count', 'Views', '3']
])('%s removes only its header and cells while preserving local Table and ordered pins', (key, cls, heading, cell) => {
    const {app, h, note, scope, apply} = fixture();
    note('West', {TimesCompleted: 3});
    note('East');
    const {file} = note('Center', {[PINNED]: ['[[West]]', '[[East]]']});
    const index: Pick<ConnectionsDeps['index'], 'rows'> = {rows: () => []};
    const mount = (stock = false) => {
        const root = document.body.createDiv();
        renderConnections(root, file, 'movie', {
            app, kindOf: () => 'movie', index: index as ConnectionsDeps['index'],
            search: () => null, edits: new ProductionEdits(app), productionActions: () => null,
            canCurate: () => false, cover: () => '', isMobile: () => false
        }, scope);
        if (stock) root.querySelector<HTMLButtonElement>('[data-layout="table"]')!.click();
        expect([...root.querySelectorAll('tbody a')].map(a => a.textContent)).toEqual(['West', 'East']);
        return root;
    };
    const stock = mount(true);
    const headers = (root: HTMLElement) => [...root.querySelectorAll('th')].map(el => el.textContent);
    const all = headers(stock);
    expect(all).toContain(heading);
    expect(stock.querySelector('td.is-' + cls)?.textContent).toBe(cell);
    apply(key, false, 'all');
    const hidden = mount();
    expect(headers(hidden)).toEqual(all.filter(text => text !== heading));
    expect(hidden.querySelectorAll('td.is-' + cls)).toHaveLength(0);
    for (const row of hidden.querySelectorAll('tbody tr')) expect(row.children.length).toBe(all.length - 1);
    apply(key, true);
    expect(headers(mount())).toEqual(all);
    apply(key);
    expect(headers(mount())).not.toContain(heading);
    apply(key, undefined, 'all');
    expect(mount().querySelector('td.is-' + cls)?.textContent).toBe(cell);
    expect(h.writes).toEqual([]);
});

function recommendations() {
    const f = fixture(), {note, scope, app} = f;
    const {file} = note('Start', {Status: 'Completed', Rating: 'A', tmdb_id: 1});
    const local = note('Local', {tmdb_id: 3}), rejected = note('Rejected', {tmdb_id: 4, Rating: 'F'});
    const sources = Array.from({length: 18}, (_, i) => ({id: i + 1, title: 'Title ' + (i + 1), year: String(1980 + i), cover: ''}));
    const write = vi.fn(), request = vi.fn(), openAdd = vi.fn();
    const hidden = new HiddenStore({read: () => ({[file.path]: ['tmdb:2']}), write});
    const deps: MoreLikeDeps = {
        app, kindOf: () => 'movie', providers: {tmdb: {recommendations: request}} as unknown as MoreLikeDeps['providers'],
        hidden, rows: () => [local, rejected], openAdd, cover: () => '',
        session: {sources: new Map([['movie:1', sources]]), empty: new Set(), painted: new Set(), pending: new Map()}
    };
    const mount = () => {
        const root = document.body.createDiv();
        scope.register(mountMoreLikeThis(root, file, deps).destroy);
        expect(request).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
        const cards = [...root.querySelectorAll<HTMLButtonElement>('.library-more-like-card')];
        const names = cards.map(card => card.querySelector('.library-more-like-name')?.textContent);
        expect(names[0]).toBe('Title 3');
        expect(names).not.toContain('Title 4');
        expect(root.querySelector('.library-more-like-count')?.textContent).toBe('Show all '+cards.length);
        return {root, cards, names};
    };
    return {...f, mount, local, openAdd, write, request};
}

it('more-like-this.limit counts eligible titles only and resets to twelve', () => {
    const {mount, apply} = recommendations();
    const stock = mount().names;
    expect(stock).toHaveLength(12);
    for (const n of [6, 9]) {
        apply('more-like-this.limit', String(n));
        expect(mount().names).toEqual(stock.slice(0, n));
    }
    apply('more-like-this.limit');
    expect(mount().names).toEqual(stock);
});

it.each([['more-like-this.year', '.library-more-like-year', '1982'], ['more-like-this.badges', '.library-cover-word', 'Queue']])(
    '%s preserves the other signal and distinct local and Add actions', (key, selector, text) => {
        const {mount, apply, h, local, openAdd} = recommendations();
        expect(mount().cards[0].querySelector(selector)?.textContent).toBe(text);
        apply(key, false);
        const {cards, root} = mount();
        expect(root.querySelector(selector)).toBeNull();
        expect(cards[0].querySelector(key.endsWith('year') ? '.library-cover-word' : '.library-more-like-year')).not.toBeNull();
        expect(cards[0].querySelector('.library-more-like-add')).toBeNull();
        expect(cards[1].querySelector('.library-more-like-add')).not.toBeNull();
        cards[0].click();
        cards[1].click();
        expect(h.opened.at(-1)?.file).toBe(local.file);
        expect(openAdd).toHaveBeenCalledWith('movie', 'Title 5',expect.objectContaining({medium:'movie',provider:'tmdb',id:5,current:expect.any(Function)}));
        apply(key);
        expect(mount().cards[0].querySelector(selector)?.textContent).toBe(text);
        expect(h.writes).toEqual([]);
    });

it('more-like-this.hide removes card Hide while retaining the More menu and per-note restoration', () => {
    const {mount, apply, write} = recommendations();
    const labels: string[] = [];
    vi.spyOn(Menu.prototype, 'addItem').mockImplementation(function(this: Menu, fn) {
        const item: MenuItem = {
            setTitle(name) {
                labels.push(String(name));
                return this;
            },
            setIcon() {return this;},
            setChecked() {return this;},
            setDisabled() {return this;},
            setWarning() {return this;},
            setIsLabel() {return this;},
            setSection() {return this;},
            onClick() {return this;}
        };
        fn(item);
        return this;
    });
    hostMethod(Menu.prototype, 'addSeparator', function(this: Menu) {return this;});
    for (const mode of [undefined, 'more', undefined]) {
        apply('more-like-this.hide', mode);
        const {cards, root} = mount();
        labels.length = 0;
        const normal = cards[0].dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}));
        expect(normal).toBe(mode === 'more');
        expect(labels).toEqual(mode ? [] : ['Hide here']);
        labels.length = 0;
        root.querySelector<HTMLButtonElement>('.library-more-like-options')!.click();
        expect(labels).toContain('Hide Title 3 (1982)');
        expect(labels).toContain('Show 1 hidden');
        expect(labels).not.toContain('Hide Title 2 (1981)');
    }
    expect(write).not.toHaveBeenCalled();
});

it('media-chart.totals hides only totals above a graph and retains a totals-only fallback', async () => {
    const {app, scope, note, apply, h} = fixture();
    vi.stubGlobal('ResizeObserver', class {observe() {} disconnect() {} });
    const graph = note('Graph', {box_office_data: 'numbers.json'}), only = note('Only', {worldwide_gross_usd: 718});
    const readJson = vi.fn(async () => ({
        totals: {domestic: 718}, weekly: [
            {weekend_ending: '2022-01-01', domestic_cumulative: 300},
            {weekend_ending: '2022-01-08', domestic_cumulative: 718}]
    }));
    const mount = async (file: TFile) => {
        const root = document.body.createDiv();
        expect(await mountChartCard(root, file, {app, readJson}, fn => scope.register(fn))).toBe(true);
        return root;
    };
    const stat = '.library-chart-stat-value';
    expect((await mount(graph.file)).querySelector(stat)?.textContent).toBe('$718');
    apply('media-chart.totals', false);
    const hidden = await mount(graph.file);
    expect(hidden.querySelector(stat)).toBeNull();
    expect(hidden.querySelector('.library-chart-plot')).not.toBeNull();
    hidden.querySelector('summary')!.click();
    await vi.waitFor(() => expect(hidden.querySelector('details')?.textContent).toContain('$718'));
    expect((await mount(only.file)).querySelector(stat)?.textContent).toBe('$718');
    apply('media-chart.totals');
    expect((await mount(graph.file)).querySelector(stat)?.textContent).toBe('$718');
    expect(readJson).toHaveBeenCalledTimes(3);
    expect(h.writes).toEqual([]);
});

it('coming-up.limit changes the initial list only, expanding and collapsing retains date order and destinations', () => {
    const {app, scope, h, note, apply} = fixture();
    const rows: HomeRows = {book: [], tv: [], game: [], movie: []};
    for (let i = 18; i >= 1; i--)rows.movie.push(note('Opening ' + i, {'Release Date': '2026-03-' + String(i + 1).padStart(2, '0')}));
    rows.movie.push(note('Outside range', {'Release Date': '2026-05-01'}));
    const home = h.file('Library/Library.md', '');
    const deps: HomeDeps = {app, rows: () => rows, cover: () => '', now: () => new Date(2026, 2, 1), heldUntil: () => '', runCommand: vi.fn()};
    for (const limit of [undefined, '4', '16', undefined]) {
        apply('coming-up.limit', limit, 'library');
        const root = document.body.createDiv();
        scope.register(renderHome(root, home, deps));
        const section = [...root.querySelectorAll('.lhm-section')].find(el => el.querySelector('.lhm-title')?.textContent === 'Coming up')!;
        const more = section.querySelector<HTMLButtonElement>('button.library-see-all')!;
        const shown = () => [...section.querySelectorAll<HTMLElement>('.lhm-row:not(.is-hidden)')];
        expect(shown()).toHaveLength(Number(limit ?? 8));
        expect(section.textContent).not.toContain('Outside range');
        more.click();
        expect(shown()).toHaveLength(18);
        expect(shown()[0].textContent).toContain('Opening 1');
        expect(shown()[17].textContent).toContain('Opening 18');
        more.click();
        expect(shown()).toHaveLength(Number(limit ?? 8));
    }
    expect(h.writes).toEqual([]);
});
