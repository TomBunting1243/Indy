import {afterEach, expect, it, vi} from 'vitest';
import * as obsidian from 'obsidian';
import type {TFile} from 'obsidian';
import {homeParts, renderHome, type HomeDeps} from '../src/home-view';
import {createNowRenderer, type NowDependencies, type NowGroup, type NowRow} from '../src/now-view';
import {createMockApp, installObsidianDom} from './obsidian-mock';

installObsidianDom();
Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value(this: HTMLElement, text: string) {this.append(text);}});
afterEach(() => document.body.replaceChildren());

function homeFixture() {
    const mock = createMockApp(), root = document.body.createDiv();
    const file = mock.addFile('Library/Library.md', '') as unknown as TFile;
    const movie = {file: mock.addFile('Library/Movies/Finished.md', '') as unknown as TFile, title: 'Finished film', year: '2024',
        frontmatter: {Type: 'movie', Status: 'Completed', 'Date Completed': '2026-11-10', Runtime: ''}};
    const tv = {file: mock.addFile('Library/TV/Passage.md', '') as unknown as TFile, title: 'Passage', year: '2026',
        frontmatter: {Type: 'tv-show', Status: 'Watching', 'Total Episodes': 8}};
    let checked = 4;
    const deps: HomeDeps = {
        app: mock.app, rows: () => ({movie: [movie], tv: [tv], book: [], game: []}),
        now: () => new Date(2026, 11, 20), cover: () => '', runCommand: async () => {}, heldUntil: () => '',
        openTimeline: () => {},
        tvAiring: {
            fresh: () => [{row: tv, news: {kind: 'episodes', n: 1}, date: '2026-12-18'}],
            upcoming: () => [], checkedDays: () => checked,
        } as unknown as HomeDeps['tvAiring'],
    };
    let release = renderHome(root, file, deps);
    return {root, deps, movie, mock, setChecked: (days: number) => {checked = days;},
        draw: () => {release = renderHome(root, file, deps);}, close: () => release()};
}

it('mirrors actual Home hub, timeline, caption, four/five stats and committed month without stale redraw state', () => {
    const f = homeFixture();
    try {
        const plot = () => f.root.querySelector<HTMLElement>('.lhm-bars')!;
        const month = () => plot().querySelector<HTMLButtonElement>('[data-month="2026-11"]')!;
        const stats = () => f.root.querySelector<HTMLElement>('.lhm-stats')!;
        expect(f.root.querySelector('.library-home.is-home-index > .lhm-hub')).toBeTruthy();
        expect(f.root.querySelector('.fp-hub-actions.has-timeline-action > .lhm-timeline')).toBeTruthy();
        expect(f.root.querySelector('.lhm-list.has-checked-caption + .lhm-checked')).toBeTruthy();
        expect(stats().dataset.statCount).toBe('4');
        expect(stats().children).toHaveLength(4);
        expect(plot().classList.contains('has-committed-month')).toBe(false);
        month().click();
        expect(plot().classList.contains('has-committed-month')).toBe(true);
        expect(month().getAttribute('aria-pressed')).toBe('true');
        f.draw();
        expect(plot().classList.contains('has-committed-month')).toBe(true);
        expect(month().getAttribute('aria-pressed')).toBe('true');
        const choice = f.root.querySelector<HTMLSelectElement>('.lhm-month-choice')!;
        choice.value = '';
        choice.dispatchEvent(new Event('change'));
        expect(plot().classList.contains('has-committed-month')).toBe(false);
        expect(plot().querySelector('[aria-pressed="true"]')).toBeNull();

        f.deps.openTimeline = undefined;
        f.setChecked(1);
        f.movie.frontmatter.Runtime = '120 min';
        f.draw();
        expect(f.root.querySelector('.fp-hub-actions.has-timeline-action, .lhm-list.has-checked-caption, .lhm-checked')).toBeNull();
        expect(stats().dataset.statCount).toBe('5');
        expect(stats().children).toHaveLength(5);
        expect(plot().classList.contains('has-committed-month')).toBe(false);
    } finally {f.close();}
});

function mutedFixture() {
    const mock = createMockApp(), box = document.body.createDiv({cls: 'library-home library-ui'});
    const entry = (title: string, status: string) => ({
        medium: 'movie' as const, row: {file: mock.addFile(`Library/Movies/${title}.md`, '') as unknown as TFile, title, year: '2024',
            frontmatter: {Type: 'movie', Status: status, Rating: 'B', Favorite: true}},
    });
    const {shelf} = homeParts(box, {app: mock.app, cover: () => 'data:image/png;base64,invalid'});
    shelf('Continue', [entry('Custom', 'Custom'), entry('Queue', 'Queue')], 2, true, false, {continueSignals: true});
    return box;
}

it('marks only the rendered muted pill, including a cover fallback repaint', () => {
    const box = mutedFixture();
    const marks = () => [...box.querySelectorAll('.library-cover-signals')].map(row => ({
        marker: row.classList.contains('has-muted-status'), muted: Boolean(row.querySelector(':scope > .library-status-muted'))
    }));
    expect(marks()).toEqual([{marker: true, muted: true}, {marker: false, muted: false}]);
    box.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(marks()).toEqual([{marker: true, muted: true}, {marker: false, muted: false}]);
    expect(box.classList.contains('is-home-index')).toBe(false);
});

function nowFixture() {
    const root = document.body.createDiv(), mock = createMockApp();
    // The real Obsidian setIcon creates a direct SVG child. Make the test mock
    // reproduce that visible contract rather than marking a row by assumption.
    vi.spyOn(obsidian, 'setIcon').mockImplementation((node, icon) => {
        const svg = node.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('data-icon', icon);
        node.append(svg);
    });
    const deps = {app: mock.app, index: {}, images: {}, openSetup: () => {}} as unknown as NowDependencies;
    const render = createNowRenderer();
    const row: NowRow = {key: 'title', path: 'Library/Movies/Title.md', title: 'Title', year: '2024', meta: 'Movie', cover: '', glyph: 'film'};
    const draw = (cover = '', queue = true, empty = false) => {
        const group: NowGroup<NowRow> = {key: queue ? 'queue' : 'other', title: queue ? 'Up next' : 'Other', rows: empty ? [] : [{...row, cover}],
            queue, total: queue ? (empty ? 0 : 1) : undefined};
        return render(root, deps, [group]);
    };
    return {root, draw};
}

it('keeps Now count and actual fallback glyph markers synchronized with retained rows', () => {
    const f = nowFixture();
    f.draw();
    expect(f.root.querySelector('.library-now-section-title.has-queue-count > .library-now-queue-count')).toBeTruthy();
    const tile = f.root.querySelector<HTMLElement>('.library-now-cover')!;
    expect(tile.matches('.has-svg')).toBe(true);
    expect(tile.querySelector(':scope > svg')).toBeTruthy();

    f.draw('data:image/png;base64,first');
    expect(f.root.querySelector('.library-now-cover')).toBe(tile);
    expect(tile.matches('.has-svg')).toBe(false);
    const old = tile.querySelector('img')!;
    old.dispatchEvent(new Event('error'));
    expect(tile.matches('.has-svg')).toBe(true);
    expect(tile.querySelector(':scope > svg')).toBeTruthy();
    f.draw('data:image/png;base64,second');
    expect(tile.matches('.has-svg')).toBe(false);
    old.dispatchEvent(new Event('error'));
    expect(tile.matches('.has-svg')).toBe(false);
    expect(tile.querySelector('img')).toBeTruthy();

    f.draw('', true, true);
    expect(f.root.querySelector('.library-now-section-title.has-queue-count > .library-now-queue-count')).toBeTruthy();
    expect(f.root.querySelector('.library-now-cover')).toBeNull();
    f.draw('', false);
    expect(f.root.querySelector('.library-now-section-title.has-queue-count')).toBeNull();
});
