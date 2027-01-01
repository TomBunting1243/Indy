import {afterEach, expect, it, vi} from 'vitest';
import {Keymap} from 'obsidian';
import type LibraryPlugin from '../src/main';
import {dropTimelineResult, renderPersonalTimeline, type TimelinePosition} from '../src/personal-timeline';
import * as history from '../src/title-history-data';
import {createMockApp, installObsidianDom} from './obsidian-mock';

const clear: (() => void)[] = [];
afterEach(() => {
    for (const dispose of clear.splice(0)) dispose();
    document.body.replaceChildren();
    document.body.classList.remove('is-mobile');
    vi.unstubAllGlobals();
});

async function timeline(width = 900, duplicates = false, limit = 40, singleTitle?: history.HistoryEvent[], movieDetails?: history.HistoryEvent[]) {
    installObsidianDom();
    const mock = createMockApp(), {raw} = mock;
    Object.assign(raw.vault, {getFolderByPath: () => mock.root});
    Object.assign(raw.metadataCache, {on: raw.vault.on, offref: raw.vault.offref});
    const movies = movieDetails && Array.from({length: 13}, (_, i) => String.fromCharCode(65 + i));
    const titles = (movies ?? (singleTitle ? ['A'] : ['A', 'B'])).map(key => ({
        file: mock.addFile(key + '.md', ''), title: duplicates ? 'Twin' : key, year: 2024,
        frontmatter: movies ? {'Date Completed': '2024-01-01'} : {Status: 'In Progress'}
    }));
    if (movies) titles.forEach(({file}, i) => {file.stat.mtime = 100 - i;});
    const events = singleTitle ?? [
        {date: '2026-04-10', label: 'Played', note: 'First'},
        {date: '2026-04-10', label: 'Played', note: 'First'},
        {date: '2025-04-10', label: 'Played', note: 'Earlier'}
    ];
    const read = vi.fn(async () => events);
    let active = true;
    vi.spyOn(history, 'captureHistory').mockImplementation((_plugin, _medium, row) => ({
        active: () => active, invalidate: vi.fn(),
        read: movieDetails ? async () => row.file.path === 'M.md' ? movieDetails : [{date: '2024-01-01', label: 'Watched'}]
            : row.file.path === 'A.md' ? read : async () => [{date: '2024-01-01', label: 'Played'}]
    }));
    const plugin = {
        app: raw, index: {isReady: true, scopedFolderPath: () => undefined,
            rows: (medium: string) => medium === (movies ? 'movie' : 'game') ? titles : [], on: () => () => {}},
        readMediaFolderRevision: () => ({revision: 1}), watchMediaFolderRevision: () => () => {}
    } as unknown as LibraryPlugin;
    const body = document.body.createDiv('library-personal-timeline').createDiv('history-body history-timeline-body fd');
    const host = body.createDiv('history-content');
    Object.defineProperty(host, 'clientWidth', {get: () => width});
    let resize = () => {};
    vi.stubGlobal('ResizeObserver', class {
        constructor(callback: () => void) {resize = callback;}
        observe() {}
        disconnect() {}
    });
    const position: TimelinePosition = {year: '', medium: '', limit};
    const life = new AbortController(), inspect = vi.fn(), close = vi.fn();
    clear.push(() => {life.abort(); dropTimelineResult(position, true);});
    renderPersonalTimeline(plugin, host, position, life.signal, () => true, inspect, close);
    const rows = () => [...host.querySelectorAll<HTMLButtonElement>('.activity-entry')];
    await vi.waitFor(() => expect(rows()).toHaveLength(Math.min(movies?.length ?? singleTitle?.length ?? 4, limit)));
    return {host, mock, read, rows, events, position, inspect, close, titles, plugin, life,
        resize: (value: number) => {width = value; resize();}, expire: () => {active = false;}};
}

it('preserves the exact same-day session through filtering and resizing without more reads', async () => {
    const {host, rows, events, position, inspect, resize, read} = await timeline();
    expect(rows()[0].getAttribute('aria-pressed')).toBe('true');
    expect(rows()[0].textContent).toContain('A (2024)');
    expect(rows()[0].querySelector('.history-path')).toBeNull();
    expect(host.querySelector('.activity-preview .history-path')).toBeNull();
    expect([...host.querySelectorAll('.activity-interval')].map(el => el.textContent)).toEqual(['365 days later']);
    rows()[0].dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown'}));
    expect(document.activeElement).toBe(rows()[1]);
    const year = host.querySelector('select')!;
    year.focus();
    year.value = '2026';
    year.dispatchEvent(new Event('change'));
    expect(document.activeElement).toBe(year);
    expect(rows()).toHaveLength(2);
    resize(899);
    expect(document.activeElement).toBe(year);
    expect(host.querySelector('.history-events')).toBeNull();
    resize(900);
    expect(document.activeElement).toBe(year);
    expect(rows()[1].getAttribute('aria-pressed')).toBe('true');
    expect(rows().map(row => row.tabIndex)).toEqual([-1, 0]);
    expect(host.querySelector('.history-events li:nth-child(2)')?.getAttribute('aria-current')).toBe('true');
    expect(host.querySelector('.activity-preview')?.textContent).toContain('Earlier');
    expect(read).toHaveBeenCalledTimes(1);
    expect(inspect).not.toHaveBeenCalled();
    host.querySelector<HTMLButtonElement>('.activity-full-history')!.click();
    expect(position.resume?.event).toBe(events[1]);
    expect(inspect).toHaveBeenCalledTimes(1);
});

it.each(['.activity-full-history', '.history-open'])('returns %s focus to the selected row when collapsing', async selector => {
    const {host, rows, resize, inspect} = await timeline();
    rows()[1].click();
    host.querySelector<HTMLButtonElement>(selector)!.focus();
    resize(899);
    expect(document.activeElement).toBe(rows()[1]);
    expect(rows().every(row => row.tabIndex === 0)).toBe(true);
    expect(inspect).not.toHaveBeenCalled();
});

it('does not restore focus when a covering dialog owns the foreground', async () => {
    const {host, rows, resize} = await timeline();
    host.querySelector<HTMLButtonElement>('.activity-full-history')!.focus();
    document.body.createDiv('modal');
    resize(899);
    expect(rows()).not.toContain(document.activeElement);
});

it('selects the focused compact row on widening and leaves focus on its sole tab stop', async () => {
    const {host, rows, resize, inspect, read} = await timeline(899);
    rows()[3].focus();
    resize(900);
    expect(document.activeElement).toBe(rows()[3]);
    expect(rows().map(row => row.tabIndex)).toEqual([-1, -1, -1, 0]);
    expect(rows()[3].getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.activity-preview .history-title')?.textContent).toBe('B (2024)');
    expect(inspect).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
});

it('distinguishes namesakes and refuses detached and changed offers', async () => {
    const {host, rows, mock, expire} = await timeline(910, true);
    expect(rows()[0].textContent).toContain('A.md');
    expect(host.querySelector('.activity-preview .history-path')?.textContent).toBe('A.md');
    expect(rows()[3].textContent).toContain('B.md');
    const old = host.querySelector<HTMLButtonElement>('.history-open')!;
    rows()[3].click();
    old.click();
    expect(mock.opened).toHaveLength(0);
    expire();
    host.querySelector<HTMLButtonElement>('.history-open')!.click();
    expect(mock.opened).toHaveLength(0);
    expect(host.textContent).toContain('collection changed');
    expect(host.querySelector('.activity-preview')).toBeNull();
});

it('keeps the selected watch when reading the next group enriches it and changes its position', async () => {
    const {host, rows, mock, titles} = await timeline(900, false, 40, undefined, [
        {date: '2025-01-01', label: 'Rewatched'},
        {date: '2024-01-01', label: 'Watched', note: 'At home'}
    ]);
    rows()[12].click();
    expect(rows()[12].textContent).toContain('M (2024)');
    host.querySelector<HTMLButtonElement>('.activity-more-notes')!.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(14));
    expect(rows()[13].getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.activity-preview [aria-current=true]')?.textContent).toContain('At home');
    host.querySelector<HTMLButtonElement>('.history-open')!.click();
    expect(mock.opened[0].file).toBe(titles[12].file);
});

it('does not infer a selected watch when enrichment reveals two same-day matches', async () => {
    const {host, rows} = await timeline(900, false, 40, undefined, [
        {date: '2024-01-01', label: 'Watched', note: 'Morning'},
        {date: '2024-01-01', label: 'Watched', note: 'Evening'}
    ]);
    rows()[12].click();
    host.querySelector<HTMLButtonElement>('.activity-more-notes')!.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(14));
    expect(rows()[0].getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('.activity-preview .history-title')?.textContent).toBe('A (2024)');
});

it.each([false, true])('opens only the selected file and dismisses after opening (modified %s)', async modified => {
    const {host, rows, mock, titles, close} = await timeline();
    const leaf = vi.spyOn(mock.raw.workspace, 'getLeaf');
    const mod = vi.spyOn(Keymap, 'isModEvent').mockReturnValue(modified ? 'tab' : false);
    rows()[3].click();
    const click = new MouseEvent('click', {metaKey: modified});
    host.querySelector<HTMLButtonElement>('.history-open')!.dispatchEvent(click);
    await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(mod).toHaveBeenCalledWith(click);
    expect(leaf).toHaveBeenCalledWith(modified ? 'tab' : false);
    expect(mock.opened[0].file).toBe(titles[1].file);
});

it.each([390, 1000])('uses direct history in a compact or mobile sheet at %i', async width => {
    if (width > 900) document.body.classList.add('is-mobile');
    const {host, rows, events, position, inspect} = await timeline(width);
    expect(host.classList.contains('is-split')).toBe(false);
    expect(rows()[1].hasAttribute('aria-pressed')).toBe(false);
    expect(rows().every(row => row.tabIndex === 0)).toBe(true);
    rows()[1].click();
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(position.resume?.event).toBe(events[1]);
});

it('moves a single tab stop with Home and End and clears an empty selection', async () => {
    const {rows, host} = await timeline();
    rows()[0].dispatchEvent(new KeyboardEvent('keydown', {key: 'End'}));
    expect(rows().map(row => row.tabIndex)).toEqual([-1, -1, -1, 0]);
    rows()[3].dispatchEvent(new KeyboardEvent('keydown', {key: 'Home'}));
    expect(rows().map(row => row.tabIndex)).toEqual([0, -1, -1, -1]);
    const field = host.querySelectorAll('select')[1];
    field.value = 'movie';
    field.dispatchEvent(new Event('change'));
    expect(host.querySelector('.activity-preview')?.childElementCount).toBe(0);
    expect(host.classList.contains('is-split')).toBe(false);
    expect(host.textContent).toContain('No dated entries');
});

it.each([900, 390])('focuses the first addition and aligns the wide preview after Show more at %i', async width => {
    const {host, rows, inspect, read, titles} = await timeline(width, false, 3);
    host.querySelector<HTMLButtonElement>('.activity-results button.fd-btn')!.click();
    expect(rows()).toHaveLength(4);
    expect(document.activeElement).toBe(rows()[3]);
    expect(inspect).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
    if (width === 900) {
        expect(rows().map(row => row.tabIndex)).toEqual([-1, -1, -1, 0]);
        expect(rows()[3].getAttribute('aria-pressed')).toBe('true');
        expect(host.querySelector('.activity-preview .history-title')?.textContent).toBe('B (2024)');
        host.querySelector<HTMLButtonElement>('.activity-full-history')!.click();
    } else {
        expect(rows().every(row => row.tabIndex === 0)).toBe(true);
        expect(host.querySelector('.activity-full-history')).toBeNull();
        rows()[3].click();
    }
    expect(inspect.mock.calls[0][0].row.file).toBe(titles[1].file);
});

it('bounds arrow navigation in a long same-day history and preserves the exact session for Full history', async () => {
    const sessions = Array.from({length: 4096}, (_, index) => ({
        date: '2026-12-20', label: 'Played', note: index === 6 ? 'Before' : index === 8 ? 'After' : 'Same session'
    }));
    let accesses = 0;
    const observed = new Proxy(sessions, {get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/u.test(key)) accesses++;
        return Reflect.get(target, key, receiver);
    }});
    const {host, rows, read, position, inspect} = await timeline(900, false, 40, observed);
    const choices = rows();
    const preview = host.querySelector<HTMLElement>('.activity-preview')!;
    const browser = host.querySelector<HTMLElement>('.activity-browser')!;
    const caption = () => preview.querySelector('.activity-summary')?.textContent;
    expect(caption()).toContain(sessions.length.toLocaleString() + ' entries');
    expect(caption()).toContain('Showing 1–7');
    browser.scrollTop = 35;
    accesses = 0;
    for (let i = 0; i < 7; i++) {
        choices[i].dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown'}));
        expect(document.activeElement).toBe(choices[i + 1]);
        expect(preview.querySelectorAll('.history-events li')).toHaveLength(7);
    }
    expect(accesses).toBeLessThanOrEqual(7 * 8);
    expect(browser.scrollTop).toBe(35);
    expect(caption()).toContain('Showing 5–11');
    const marker = preview.querySelector('[aria-current=true]')!;
    expect(marker.previousElementSibling?.textContent).toContain('Before');
    expect(marker.nextElementSibling?.textContent).toContain('After');
    expect(preview.querySelector('.activity-interval')).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
    expect(inspect).not.toHaveBeenCalled();
    preview.querySelector<HTMLButtonElement>('.activity-full-history')!.click();
    expect(position.resume?.event).toBe(sessions[7]);
    expect(inspect).toHaveBeenCalledTimes(1);
});

it('keeps durations together in Timeline and History without changing their copyable text', async () => {
    const details = ['Playthrough 1 · 0.01 h', 'Playthrough 1 · 1 h', '15 min', 'Playthrough 1'];
    const {host} = await timeline(900, false, 40, details.map(detail => ({date: '2026-12-20', label: 'Played', detail})));
    for (const selector of ['.activity-entry :is(.activity-extra, .activity-detail)', '.history-events .history-detail']) {
        const elements = [...host.querySelectorAll(selector)];
        expect(elements.map(el => el.textContent)).toEqual(details);
        expect(elements.map(el => el.querySelector('.history-quantity')?.textContent)).toEqual(['0.01 h', '1 h', '15 min', undefined]);
    }
});

it.each(['settled', 'covered', 'interrupted', 'stale', 'detached', 'changed origin'])(
    'waits for the compact Back entrance without taking focus from another owner (%s)', async scenario => {
        const {host, rows, plugin, position, life, read, expire} = await timeline(390, true);
        rows()[1].click();
        life.abort();
        host.parentElement!.remove();

        const sheet = document.body.createDiv('library-personal-timeline library-mobile-sheet');
        const content = sheet.createDiv('history-content');
        let finish!: () => void;
        const finished = new Promise<void>(resolve => {finish = resolve;});
        const effect = {target: sheet, getKeyframes: () => [{transform: 'translateY(100%)'}, {transform: 'none'}]};
        Object.defineProperty(sheet, 'getAnimations', {value: () => [{playState: 'running', effect, finished}]});
        let entering = true;
        vi.spyOn(sheet, 'getBoundingClientRect').mockImplementation(() =>
            new DOMRect(0, entering ? window.innerHeight : 0, 390, 500));
        vi.spyOn(document, 'hasFocus').mockReturnValue(true);
        const prior = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
        Object.defineProperty(document, 'elementFromPoint', {configurable: true, value: () =>
            entering ? null : scenario === 'covered' ? document.body : content});
        const back = new AbortController();
        clear.push(() => {
            back.abort();
            if (prior) Object.defineProperty(document, 'elementFromPoint', prior);
            else Reflect.deleteProperty(document, 'elementFromPoint');
        });
        renderPersonalTimeline(plugin, content, position, back.signal, () => true, vi.fn(), vi.fn());
        const target = () => content.querySelectorAll<HTMLButtonElement>('.activity-entry')[1];
        await vi.waitFor(() => expect(target()).toBeTruthy());
        const returned = target();
        expect(document.activeElement).not.toBe(returned);
        if (scenario === 'interrupted') document.dispatchEvent(new Event('pointerdown'));
        if (scenario === 'stale') expire();
        if (scenario === 'detached') returned.remove();
        if (scenario === 'changed origin') position.limit++;
        entering = false;
        finish();
        await finished;
        expect(document.activeElement).toBe(scenario === 'settled' ? returned : document.body);
        expect(read).toHaveBeenCalledTimes(1);
    });

it('keeps the sheet grid owner in sync with selection, resize, empty and invalidated layouts', async () => {
    const {host, rows, resize, expire, life} = await timeline();
    const body = host.parentElement!;
    const check = (split: boolean) => {
        expect(body.classList.contains('has-split-history')).toBe(split);
        expect(host.classList.contains('is-split')).toBe(split);
    };
    check(true);
    rows()[1].click();
    check(true);
    resize(899);
    check(false);
    resize(900);
    check(true);
    const field = host.querySelectorAll('select')[1];
    field.value = 'movie';
    field.dispatchEvent(new Event('change'));
    check(false);
    field.value = 'game';
    field.dispatchEvent(new Event('change'));
    check(true);
    expire();
    host.querySelector<HTMLButtonElement>('.history-open')!.click();
    check(false);
    expect(host.querySelector('.activity-preview')).toBeNull();
    life.abort();
    body.remove();
    resize(900);
    expect(body.isConnected).toBe(false);
    check(false);
});
