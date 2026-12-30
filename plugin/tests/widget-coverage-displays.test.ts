import {widgetFixture} from './widget-coverage-fixtures';
import {expect, it, vi} from 'vitest';
import {LibraryBasesRenderer} from '../src/bases-renderer';
import {createYearView} from '../src/year-views';
import {bindMediaCustomization, refreshMediaCustomization} from '../src/media-customization';
import {DEFAULT_SETTINGS} from '../src/settings';
import type {ChartUi} from '../src/bases-chart';

import type {BasesView, QueryController} from 'obsidian';
import type {BasesServices} from '../src/bases-views';
import type {YearServices} from '../src/year-views';
type Kind = 'posters' | 'up-next' | 'chart' | 'ranking' | 'calendar';
// Only the host, index, and third-party chart adapter are simulated. Every
// option flows from app-bound settings through a mounted production listener.
async function mount(kind: Kind, width = 760) {
    const mock = widgetFixture(), {app, file: addFile, scope} = mock;
    const settings = structuredClone(DEFAULT_SETTINGS);
    const release = bindMediaCustomization(app, () => settings);
    scope.register(release);
    const root = document.body.createDiv(), scroll = root.createDiv();
    for (const node of [root, scroll]) Object.defineProperty(node, 'clientWidth', {value: width});
    const native: Record<string, string> = {};
    const fields = new Map<string, Record<string, unknown>>();
    const entries = ['Alder', 'Birch', 'Cedar'].map((title, i) => {
        const fm = {
            Type: 'movie', Title: title, Year: 2000 + i, Director: 'Director ' + title,
            Status: kind === 'ranking' ? 'Completed' : kind === 'chart' && i === 2 ? 'Backlog' : 'Queue',
            'Year Rank': i + 1, 'Queue Position': i + 1, Rating: 'B', 'Date Completed': '2026-03-0' + (i + 1),
            'Release Date': i === 2 ? '' : '2027-02-0' + (i + 1)
        };
        const file = addFile('Library/Movies/' + title + '.md', 'Original ' + title);
        fields.set(file.path, fm);
        return {file, getValue: (key: string) => fields.get(file.path)?.[key.replace(/^note\./u, '')]};
    });
    const before = JSON.stringify([...fields]);
    Object.assign(app.metadataCache, {getFileCache: (file: {path: string}) => ({frontmatter: fields.get(file.path)}), on: () => ({dispose() {} })});
    const view = Object.assign(scope, {
        app, config: {name: 'Titles', get: (key: string) => native[key]},
        allProperties: [], data: {data: entries, groupedData: [{entries, hasKey: () => false, key: null}]}
    });

    const renderRaw = vi.fn<(config: Record<string, unknown>, host: HTMLElement) => void>();
    const edit = vi.fn(async () => {throw new Error('Unexpected edit during presentation change');});
    const more = vi.fn();
    const chartUi: ChartUi = {
        card(parent) {
            const element = parent.createDiv();
            return {
                element, legend: element.createDiv(), host: element.createDiv(), readout: element.createDiv(),
                readoutDay: element.createDiv(), readoutValue: element.createDiv(), readoutDetail: element.createDiv()
            };
        },
        theme: () => ({accent: 'blue', muted: 'gray', font: 'system-ui'}),
        render: (config, host, paint) => paint(config, host)
    };
    Object.assign(app, {plugins: {getPlugin: (id: string) => id === 'obsidian-charts' ? {renderer: {renderRaw}} : null}});
    const services: YearServices = {app, images: {display: () => '', local: () => null}, editMany: edit, quickSheet: more, today: () => '2027-01-01'};
    const host = view as unknown as BasesView;
    let renderer: LibraryBasesRenderer | undefined;
    let redraw: () => void;
    if (kind === 'calendar' || kind === 'ranking') {
        const year = createYearView(kind, host, root, services);
        scope.register(() => year.unload());
        redraw = () => year.update();
        redraw();
    } else {
        const index: Pick<BasesServices['index'], 'isReady' | 'on' | 'isScopedMember'> = {
            isReady: true, on: () => () => {}, isScopedMember: () => true
        };
        const journal: Pick<BasesServices['journal'], 'setPositions' | 'setYearRanks' | 'undo'> = {
            setPositions: edit, setYearRanks: edit, undo: edit
        };
        const bases: BasesServices = {
            app, quickSheet: more, ready: async () => true,
            images: services.images as BasesServices['images'],
            index: index as BasesServices['index'],
            modules: {chunk: async () => ({chartUi})} as unknown as BasesServices['modules'],
            journal: journal as BasesServices['journal']
        };
        renderer = new LibraryBasesRenderer(host, {} as QueryController, root, scroll, kind, bases);
        redraw = () => renderer!.onDataUpdated();
    }
    const settle = async () => {
        await Promise.resolve();
        await renderer?.settled();
        expect(JSON.stringify([...fields])).toBe(before);
        expect(mock.writes).toEqual([]);
        expect(edit).not.toHaveBeenCalled();
        expect(more).not.toHaveBeenCalled();
        expect(document.activeElement?.closest('[hidden],[inert],[aria-hidden=true],details:not([open]) > :not(summary)')).toBeNull();
    };
    const apply = async (library: Record<string, string | boolean>) => {
        settings.mediaCustomization = {version: 1, options: {library}};
        expect(refreshMediaCustomization(app)).toBe(true);
        await settle();
    };
    await settle();
    return {
        root, native, apply, renderRaw, update: async () => {
            redraw();
            await settle();
        },
        text: (selector: string) => [...root.querySelectorAll(selector)].map(node => node.textContent)
    };
}

it.each([390, 760])('library-posters.size and library-posters.details change columns and secondary facts at %i px', async width => {
    const {root, native, apply, text, update} = await mount('posters', width);
    const columns = () => Number(root.style.getPropertyValue('--library-columns'));
    const standard = width === 390 ? 3 : 5;
    const titles = ['Alder', 'Birch', 'Cedar'];
    expect(columns()).toBe(standard);
    expect(text('.library-poster-title')).toEqual(titles);
    expect(text('.library-poster-fact')[0]).toBe('2000 · Director Alder');
    await apply({'library-posters.size': 'small', 'library-posters.details': false});
    expect(columns()).toBe(standard + 1);
    expect(text('.library-poster-fact')).toEqual([]);
    expect(text('.library-poster-title')).toEqual(titles);
    await apply({'library-posters.size': 'large', 'library-posters.details': false});
    expect(columns()).toBe(standard - 1);
    native['meta-fact-property'] = 'note.Director';
    native['library-size'] = 'auto';
    await update();
    expect(columns()).toBe(standard);
    expect(text('.library-poster-fact')[0]).toBe('2000 · Director Alder');
});

it('library-up-next.rank, library-up-next.details and library-up-next.move preserve queue order and read-only limits', async () => {
    const {root, native, apply, text, update} = await mount('up-next', 390);
    const rows = () => [...root.querySelectorAll<HTMLElement>('.library-queue-row')];
    const handles = () => rows().map(row => row.querySelector('.library-queue-handle'));
    const expected = ['Alder', 'Birch', 'Cedar'].map(name => 'Library/Movies/' + name + '.md');
    expect(rows().map(row => row.dataset.path)).toEqual(expected);
    expect(text('.library-queue-position')).toEqual(['1', '2', '3']);
    expect(text('.library-queue-meta')).toEqual(['Director Alder', 'Director Birch', 'Director Cedar']);
    expect(handles().every((handle, i) => handle && handle === rows()[i].lastElementChild)).toBe(true);
    await apply({'library-up-next.rank': false, 'library-up-next.details': false, 'library-up-next.move': 'start'});
    expect(rows().map(row => row.dataset.path)).toEqual(expected);
    expect(text('.library-queue-position')).toEqual(['', '', '']);
    expect(text('.library-queue-meta')).toEqual([]);
    expect(handles().every((handle, i) => handle && handle === rows()[i].firstElementChild)).toBe(true);
    expect(text('.library-queue-handle')[0]).toBe('Move Alder');
    expect(root.querySelectorAll('.library-card-more')).toHaveLength(3);
    native.limit = '3';
    await update();
    expect(root.querySelector('.library-queue-handle')).toBeNull();
    expect(rows().map(row => row.dataset.path)).toEqual(expected);
});

it('library-chart.legend and library-chart.values preserve plotted counts through disclosure and reset', async () => {
    const {root, apply, text, renderRaw} = await mount('chart');
    const labels = () => text('.jc-legend-item').sort();
    const points = () => {
        const data = renderRaw.mock.calls.at(-1)?.[0].data as {datasets: {data: number[]}[]};
        return [...data.datasets[0].data].sort();
    };
    expect(root.querySelector('details')).toBeNull();
    expect(labels()).toEqual(['Backlog 1', 'Queue 2']);
    expect(points()).toEqual([1, 2]);
    await apply({'library-chart.legend': false});
    const disclosure = root.querySelector('details')!;
    expect(disclosure.open).toBe(false);
    expect(disclosure.querySelectorAll('.jc-legend-item')).toHaveLength(2);
    const toggle = disclosure.querySelector('summary')!;
    toggle.focus();
    toggle.click();
    expect(disclosure.open).toBe(true);
    expect(labels()).toEqual(['Backlog 1', 'Queue 2']);
    await apply({'library-chart.values': false});
    expect(root.querySelector('details')).toBeNull();
    expect(labels()).toEqual(['Backlog', 'Queue']);
    expect(points()).toEqual([1, 2]);
    await apply({});
    expect(labels()).toEqual(['Backlog 1', 'Queue 2']);
});

it('library-year-ranking.details hides completion dates without changing grade, order or focused handle', async () => {
    const {root, apply, text} = await mount('ranking');
    const handles = () => root.querySelectorAll<HTMLButtonElement>('.library-year-row .library-queue-handle');
    expect(text('.library-year-row .library-queue-meta')[0]).toMatch(/^Seen /u);
    handles()[1].focus();
    await apply({'library-year-ranking.details': false});
    expect(text('.library-year-row .library-queue-meta')).toEqual([]);
    expect(text('.library-year-grade')).toEqual(['B', 'B', 'B']);
    expect(text('.library-queue-title')).toEqual(['Alder', 'Birch', 'Cedar']);
    expect(document.activeElement).toBe(handles()[1]);
    await apply({});
    expect(text('.library-year-row .library-queue-meta')).toHaveLength(3);
});

it('library-year-calendar.status hides next, dated and undated statuses while keeping focus and disclosure', async () => {
    const {root, apply, text} = await mount('calendar');
    const day = () => root.querySelector<HTMLButtonElement>('button.library-year-day')!;
    const undated = () => root.querySelector<HTMLButtonElement>('.library-timeline-undated')!;
    expect(text('.library-year-next-meta')).toEqual(['Queue · Director Alder']);
    expect(text('.library-year-pill')).toEqual(['Queue', 'Queue', 'Queue']);
    undated().click();
    day().focus();
    day().click();
    await apply({'library-year-calendar.status': false});
    expect(text('.library-year-next-meta')).toEqual(['Director Alder']);
    expect(text('.library-year-pill')).toEqual([]);
    expect(root.textContent).not.toContain('Queue');
    expect(undated().getAttribute('aria-expanded')).toBe('true');
    expect(day().getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(day());
    await apply({});
    expect(text('.library-year-pill')).toEqual(['Queue', 'Queue', 'Queue']);
});
