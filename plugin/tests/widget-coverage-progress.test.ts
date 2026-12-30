import {widgetFixture} from './widget-coverage-fixtures';
import {expect, it, vi} from 'vitest';
import {Keymap,type TFile} from 'obsidian';
import {bindWidgetSettings, checkedWidgetSettings, type WidgetSettings} from '../src/widget-settings';
import {mountGameNoteBody} from '../src/game-note-body';
import {START, END} from '../src/game-edits-core';
import {mountTitleNoteBody} from '../src/title-note-body';
import {mountArticleBookUi} from '../src/article-book-ui';
import {highlightRefresh} from '../src/highlight-presentation';
import {highlightsIn, SlotboxIndex} from '../src/slotbox-note';
import {episodeRow} from '../src/tv-page-widgets';
import {mountTvNoteBody} from '../src/tv-note-body';
import type {Episode} from '../src/tv-model';

// The common host double has no SearchComponent. No search or native menus are invoked.
vi.mock('obsidian', async original => ({
    ...await original<typeof import('obsidian')>(), SearchComponent: class {
        setPlaceholder() {return this;}
        setValue() {return this;}
        onChange() {return this;}
    }
}));

function fixture(kind: string, path: string, text: string, fm: Record<string, unknown>) {
    const m = widgetFixture(), root = document.body.createDiv(), {scope} = m;
    const file = m.file(path, text);
    m.raw.metadataCache.getFileCache = () => ({frontmatter: fm});
    let saved: WidgetSettings = {};
    scope.register(bindWidgetSettings(m.app, {read: () => saved, revision: () => JSON.stringify(saved)}));
    const set = (options: WidgetSettings) => {saved = checkedWidgetSettings(structuredClone(options));};
    const intact = async () => {
        expect(await m.app.vault.read(file)).toBe(text);
        expect(m.writes).toHaveLength(0);
    };
    return {m, root, set, intact, options: {kind, file, text, scope, fm, app: m.app, current: () => true}};
}

const day = '2026-12-11';
const heading = 'Playthrough 1 · ' + day + ' · Session · 1.5 h';
const gameText = ['## Playthroughs', '', START, '| # | Outcome | Started | Finished | Days | Hours | Grade |',
    '| --- | --- | --- | --- | --- | --- | --- |', '| 1 | In Progress | 2026-12-11 | — | 0 | 3 | — |', END,
    '', '#### ' + heading, '', 'My journal.'].join('\n');
function game() {
    const f = fixture('game', 'Library/Games/Fog.md', gameText, {
        Type: 'game', Status: 'In Progress', 'Completion Percentage': 45,
        'Time Played': 3, 'In Progress Count': 1, 'Date Started': day, 'Played On': [day], 'Last Session Date': day
    });
    const paint = () => {
        mountGameNoteBody(f.root, f.options);
        return Object.fromEntries([...f.root.querySelectorAll('dt')].map(dt => [dt.textContent, dt.nextElementSibling?.textContent]));
    };
    return {...f, paint};
}

it.each([
    ['game-progress.completion', 'Completion', '45%'],
    ['game-progress.run', 'Playthrough 1', '3 h'],
    ['game-progress.last', 'Last session', '11 Dec 2026'],
])('removes just the requested game fact for %s, retaining total hours', async (key, label, value) => {
    const f = game(), stock = f.paint();
    expect(stock[label]).toBe(value);
    f.set({game: {[key]: false}});
    const expected = {...stock};
    delete expected[label];
    if (key === 'game-progress.run') expected['Time played'] = '3 h in all';
    expect(f.paint()).toEqual(expected);
    f.set({});
    expect(f.paint()).toEqual(stock);
    await f.intact();
});

it('playthroughs.jump follows the unique session heading and becomes plain text when disabled', async () => {
    const f = game(), open = vi.fn();
    Object.assign(f.m.raw.workspace, {openLinkText: open});
    f.paint();
    expect(f.root.textContent).not.toContain('Recent sessions');
    f.set({game: {'playthroughs.recent': '3'}});
    f.paint();
    const button = f.root.querySelector('button')!;
    const caption = button.textContent;
    expect(caption).toContain('1.5 h');
    button.click();
    expect(open).toHaveBeenCalledWith('#' + heading, f.options.file.path, false);
    f.set({game: {'playthroughs.recent': '3', 'playthroughs.jump': false}});
    f.paint();
    expect(f.root.querySelector('button')).toBeNull();
    expect(f.root.textContent).toContain(caption);
    button.click();
    expect(open).toHaveBeenCalledTimes(1);
    await f.intact();
});

it('reading-log.grade hides only the proven finish grade', async () => {
    const f = fixture('book', 'Library/Books/Ferry.md', '## Notes\n\nReading notes.', {
        Type: 'book', Status: 'Completed',
        'Date Started': '2026-12-01', 'Date Completed': day, Rating: 'B', TimesCompleted: 1
    });
    const paint = () => {
        mountTitleNoteBody(f.root, f.options);
        return [...f.root.querySelectorAll('.title-reading')].map(el => [el.querySelector('span')?.textContent, el.querySelector('time')?.dateTime]);
    };
    const stock = paint();
    expect(stock).toEqual([['Finished reading · B', day], ['Started', '2026-12-01']]);
    f.set({book: {'reading-log.grade': false}});
    expect(paint()).toEqual([['Finished reading', day], stock[1]]);
    f.set({});
    expect(paint()).toEqual(stock);
    await f.intact();
});

it('refreshes Highlight source and annotation visibility independently without losing either', async () => {
    const url = 'https://read.readwise.io/read/fictional-id';
    const text = '## Highlights\n> Low tide (Location 24) [View Highlight](' + url + ')\n\n**Note: Return at dawn.**\n';
    const f = fixture('book', 'Library/Books/Tide.md', text, {Type: 'book'}), {app, file, scope} = f.options;
    const highlights = highlightsIn(text);
    const slotbox = new SlotboxIndex(app);
    vi.spyOn(slotbox, 'forSource').mockResolvedValue(new Map());
    vi.spyOn(slotbox, 'subscribe').mockReturnValue(() => {});
    const stop = mountArticleBookUi(f.root, file, scope, 'highlights', {app, slotbox, source: () => ({path: file.path, text, highlights})});
    scope.register(stop);
    const check = (source: boolean, expanded: boolean) => {
        expect(f.root.querySelector('.library-ab-quote')?.textContent).toContain('Low tide (Location 24)');
        expect(f.root.querySelector('a.library-view-highlight')?.getAttribute('href')).toBe(source ? url : undefined);
        const note = f.root.querySelector('.library-ab-note')!;
        expect(note.textContent).toBe('Return at dawn.');
        expect(!!note.closest('details:not([open])')).toBe(!expanded);
    };
    check(true, true);
    for (const [source, expanded] of [[false, true], [true, false], [false, false], [true, true]]) {
        f.set({book: {'book-highlights.source': source, 'book-highlights.notes': expanded}});
        highlightRefresh.get(f.root)!();
        check(source, expanded);
        if (!expanded) {
            f.root.querySelector('summary')!.click();
            expect(f.root.querySelector('.library-ab-note')?.closest('details')?.open).toBe(true);
        }
    }

    expect(highlights).toEqual(highlightsIn(text));
    await f.intact();
});

const ep = (n: number, title: string, note: TFile | null): Episode => ({
    n, title, note, code: 'S01E0' + n, aired: '2025-01-01', runtime: '44m',
    favorite: true, grade: 'B', watched: true, watchedDate: day, summary: '', reviewText: 'A reaction', plays: 1, still: ''
});

it('keeps episode favourite and watched visibility independent, preserving dates, actions and grade', async () => {
    const f = fixture('tv-episode', 'Library/TV/Coast/Coast - S01E02 - Dock.md', 'Personal reaction.', {Type: 'tv-episode'});
    const episode = ep(2, 'Dock', f.options.file), before = {...episode};
    const actions = {watched: vi.fn(async () => {}), favorite: vi.fn(async () => {})};
    for (const [watch, star] of [[true, true], [false, true], [true, false], [false, false]]) {
        if (!watch || !star) f.set({'tv-season': {'tv-episodes.watched': watch}, 'tv-episode': {'episode-review.favorite': star}});
        const row = episodeRow(f.root, f.m.app, episode, '2026-12-26', actions);
        expect(!!row.querySelector('button.library-ep-check.is-on')).toBe(watch);
        expect(row.querySelector('.library-ep-watched time')?.getAttribute('datetime')).toBe(watch ? day : undefined);
        expect(!!row.querySelector('button.library-ep-favorite.is-on')).toBe(star);
        expect(row.querySelector('.library-ep-grade')?.textContent).toContain('B');
        if (!watch || !star) expect(row.querySelector('button.library-ep-more')).not.toBeNull();
    }
    expect(episode).toEqual(before);
    expect(actions.watched).not.toHaveBeenCalled();
    expect(actions.favorite).not.toHaveBeenCalled();
    await f.intact();
});

function adjacent() {
    const folder = 'Library/TV/Coast/Season 1/';
    const f = fixture('tv-episode', folder + 'Coast - S01E02 - Dock.md', 'Episode notes.', {Type: 'tv-episode', Title: 'Dock', Season: 1, Episode: 2});
    const season = f.m.file(folder + 'Coast (Season 1).md');
    f.m.raw.metadataCache.getFileCache = () => ({frontmatter: {Type: 'tv-season', Season: 1, Episodes: 3}});
    const rows = [ep(1, 'Arrival', null), ep(2, 'Dock', f.options.file), ep(3, 'Departure', null)];
    const paint = async () => {
        await mountTvNoteBody(f.root, {
            ...f.options, seasonOfEpisode: () => season, includes: id => id === 'in-season',
            tv: {app: f.m.app, episodes: async () => rows, progress: vi.fn(), actions: vi.fn(), seasons: vi.fn(), isMobile: () => false, cover: () => ''}
        });
        return [...f.root.querySelectorAll('.tvb-adjacent .fd-row__body')].map(el => el.textContent);
    };
    return {f, paint};
}

it('in-season.names keeps adjacent episode codes and directions when titles are hidden', async () => {
    const {f, paint} = adjacent();
    const stock = await paint();
    expect(stock).toHaveLength(2);
    expect(stock[0]).toContain('Arrival');
    expect(stock[1]).toContain('Departure');
    f.set({'tv-episode': {'in-season.names': false}});
    const codes = await paint();
    expect(codes).toHaveLength(2);
    expect(codes[0]).toContain('S1 E1');
    expect(codes[0]).toContain('Previous episode');
    expect(codes[1]).toContain('S1 E3');
    expect(codes[1]).toContain('Next episode');
    expect(codes.join('')).not.toMatch(/Arrival|Departure/u);
    f.set({});
    expect(await paint()).toEqual(stock);
    await f.intact();
});
