import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Component, type TFile} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {bindWidgetSettings, checkedWidgetSettings, widgetValue, type WidgetSettings} from '../src/widget-settings';
import {specialWidgets} from '../src/special-widget-options';
import {mountTitleNoteBody} from '../src/title-note-body';
import {mountArticleBookUi} from '../src/article-book-ui';
import {highlightRefresh} from '../src/highlight-presentation';
import {highlightsIn, type SlotboxIndex} from '../src/slotbox-note';
import {enhanceGameSessions, mountGameNoteBody} from '../src/game-note-body';
import {START, END} from '../src/game-edits-core';
import {enhancePlaythroughs} from '../src/dossier-view';
import {episodeRow} from '../src/tv-page-widgets';
import type {Episode} from '../src/tv-model';

const menuActions = vi.hoisted(() => new Map<string, () => void>());
vi.mock('obsidian', async original => ({
    ...await original<typeof import('obsidian')>(),
    Menu: class {
        addItem(draw: (item: unknown) => void) {
            let label = '';
            draw({
                setTitle(text: string) {label = text; return this;},
                setIcon() {return this;},
                onClick(action: () => void) {menuActions.set(label, action); return this;}
            });
            return this;
        }
        addSeparator() {return this;}
        showAtPosition() {}
    },
    SearchComponent: class {
        setPlaceholder() {return this;}
        setValue() {return this;}
        onChange() {return this;}
    }
}));
beforeEach(() => installObsidianDom());
afterEach(() => {document.body.empty(); vi.restoreAllMocks();});

function fixture(settings: WidgetSettings, text = '', kind = 'book') {
    const m = createMockApp(), root = document.body.createDiv(), scope = new Component();
    const file = m.addFile('Library/' + (kind === 'book' ? 'Books' : 'Games') + '/Example.md', text) as unknown as TFile;
    const fm = {Type: kind};
    m.raw.metadataCache.getFileCache = () => ({frontmatter: fm});
    const reset = bindWidgetSettings(m.app, {read: () => checkedWidgetSettings(settings), revision: () => 'test'});
    const options = {app: m.app, file, text, kind, fm, scope, current: () => true};
    return {app: m.app, file, root, scope, options, reset};
}

it('resolves each specialised option against its registered kind and restores defaults independently', () => {
    for (const spec of specialWidgets) for (const option of spec.options) for (const kind of spec.kinds) {
        const key = spec.id + '.' + option.id;
        const value = option.choices ? Object.keys(option.choices).find(v => v !== option.default)! : !option.default;
        const {app, reset} = fixture({[kind]: {[key]: value}});
        expect(widgetValue(app, kind, key)).toBe(value);
        reset();
        expect(widgetValue(app, kind, key)).toBe(option.default);
    }
});

it('expands verified reading progress without projecting authored notes into the summary', () => {
    const text = ['## Reading log', '| Date | Page | Note |', '| --- | --- | --- |',
        ...[1, 2, 3, 4].map(n => '| 2025-01-0' + n + ' | ' + n + ' | My prose |')].join('\n');
    const {root, options, reset} = fixture({book: {'reading-log.progress': true, 'reading-log.newest': false,
        'reading-log.rows': '3', 'reading-log.date': false}}, text);
    mountTitleNoteBody(root, options);
    expect(root.querySelector('.title-reading')?.textContent).toBe('Page 1');
    expect(root.querySelector('details .title-reading')?.textContent).toBe('Page 4');
    expect(root.querySelector('time')).toBeNull();
    expect(root.textContent).not.toContain('My prose');
    reset();
    mountTitleNoteBody(root, options);
    expect(root.querySelector('.title-reading')).toBeNull();
    expect(options.text).toBe(text);
});

it('keeps each complete Highlight, including Unicode, attached to the original note action', async () => {
    const passage = '🌿'.repeat(121) + ' end';
    const text = '## Highlights\n> First\n\n> ' + passage + ' (Location 24)';
    const choices: Record<string, string | boolean> = {'book-highlights.reverse': true, 'book-highlights.location': false,
        'book-highlights.excerpt': '120', 'highlight-actions.style': 'icon', 'highlight-actions.below': true};
    const {app, root, file, scope} = fixture({book: choices}, text);
    const highlights = highlightsIn(text);
    const slotbox = {forSource: vi.fn(async () => new Map()), subscribe: () => () => {}} as unknown as SlotboxIndex;
    mountArticleBookUi(root, file, scope, 'highlights', {app, slotbox, source: () => ({path: file.path, text, highlights})});
    const first = root.querySelector('.library-ab-entry')!;
    expect(first.querySelector('summary')?.textContent).toBe('Full passage · ' + '🌿'.repeat(120) + '…');
    expect(first.querySelector('details > div')?.textContent).toBe(passage);
    expect(first.querySelector('div > button.library-slotbox-control')?.getAttribute('aria-label')).toBe('Make a note');
    choices['reading-log.date'] = false;
    highlightRefresh.get(root)!();
    expect(root.querySelector('.library-ab-entry')).toBe(first);
    first.querySelector<HTMLButtonElement>('.library-ab-add-note')!.click();
    const input = first.querySelector('textarea')!;
    input.value = 'Unfinished draft';
    choices['book-highlights.excerpt'] = 'all';
    highlightRefresh.get(root)!();
    expect(root.querySelector('textarea')).toBe(input);
    expect(input.value).toBe('Unfinished draft');
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    expect(root.querySelector('textarea, .library-excerpt')).toBeNull();
    expect(root.querySelector('.library-ab-quote')?.textContent).toBe(passage);
    expect(highlights).toEqual(highlightsIn(text));
    expect(await app.vault.read(file)).toBe(text);
});

it('keeps the game heading and prose intact and refuses an ambiguous jump', () => {
    const key = 'Playthrough 1 · 2026-12-11 · Session · 1.5 h';
    const text = ['## Playthroughs', '', START, '| # | Outcome | Started | Finished | Days | Hours | Grade |',
        '| --- | --- | --- | --- | --- | --- | --- |', '| 1 | In Progress | 2026-12-11 | — | 0 | 3 | — |', END,
        '', '#### ' + key, '', 'first', '', '#### ' + key, '', 'second'].join('\n');
    const {app, options, root} = fixture({game: {'playthroughs.detail': false, 'playthroughs.dates': false,
        'playthroughs.recent': '3', 'game-progress.platform': true, 'game-progress.hours': false}}, text, 'game');
    const fm = {Type: 'game', Status: 'In Progress', 'Primary Platform': 'Handheld', 'Time Played': 3,
        'In Progress Count': 1, 'Date Started': '2026-12-11', 'Played On': ['2026-12-11'], 'Last Session Date': '2026-12-11'};
    const heading = root.createEl('h4', {text: key}), writing = root.createEl('p', {text: 'first'});
    enhanceGameSessions(root, text, fm, undefined, app);
    expect(heading.querySelector('.game-session-source')?.textContent).toBe(key);
    expect(heading.querySelector('time')?.textContent).toBe('2026-12-11');
    expect(heading.querySelector('small')).toBeNull();
    expect(writing.textContent).toBe('first');
    const summary = root.createDiv();
    mountGameNoteBody(summary, {...options, fm});
    expect(summary.textContent).toContain('Handheld');
    expect(summary.textContent).toContain('2026-12-11 × 2');
    expect(summary.querySelector('button')).toBeNull();
});

it('keeps the review expandable, suppresses artwork and preserves the future-airing guard', () => {
    const {app, root, file} = fixture({'tv-season': {'tv-episodes.date': false, 'tv-episodes.art': false,
        'tv-episodes.runtime': false, 'tv-episodes.menu': true}, 'tv-episode': {'episode-review.excerpt': '100'}});
    const ep: Episode = {n: 2, title: 'Two', code: 'S01E02', aired: '2026-05-12', note: file, runtime: '41m',
        favorite: false, grade: '', watched: false, watchedDate: '', summary: '', reviewText: 'x'.repeat(180), plays: 0, still: ''};
    const actions = {review: vi.fn(async () => {}), watched: vi.fn(async () => {}), favorite: vi.fn(async () => {})};
    const row = episodeRow(root, app, ep, '2026-04-10', actions);
    expect(row.textContent).toContain('Airs');
    expect(row.querySelector('.library-ep-runtime,.library-ep-still,button.library-ep-check,button.library-ep-review')).toBeNull();
    expect(row.querySelector('details > div')?.textContent).toBe(ep.reviewText);
    expect(row.querySelector('button.library-ep-more')).not.toBeNull();
    row.querySelector<HTMLButtonElement>('button.library-ep-more')!.click();
    expect(menuActions.has('Mark watched')).toBe(false);
    expect(menuActions.has('Review…')).toBe(false);
    const aired = episodeRow(root, app, ep, '2026-06-10', actions);
    aired.querySelector<HTMLButtonElement>('button.library-ep-more')!.click();
    menuActions.get('Mark watched')!();
    menuActions.get('Add to favourites')!();
    menuActions.get('Review…')!();
    expect(actions.watched).toHaveBeenCalledWith(file, true);
    expect(actions.favorite).toHaveBeenCalledWith(file, true);
    expect(actions.review).toHaveBeenCalledWith(file, expect.any(Function));
    expect(aired.querySelector('.library-ep-check')?.textContent).toBe('Watched');
    expect(aired.querySelector('.library-ep-favorite.is-on')).not.toBeNull();
});

it('leaves every ledger row readable with the added gap and statistics turned off', () => {
    const {root, app} = fixture({game: {'playthroughs.stats': false, 'playthroughs.gap': false, 'playthroughs.dates': false}});
    const table = root.createEl('table'), head = table.createEl('thead').createEl('tr'), body = table.createEl('tbody');
    for (const text of ['#', 'Outcome', 'Started', 'Finished']) head.createEl('th', {text});
    for (const n of [1, 2]) {
        const row = body.createEl('tr');
        for (const text of [String(n), 'Completed', '2025-02-0' + n, '2025-02-0' + n]) row.createEl('td', {text});
    }
    expect(enhancePlaythroughs(root, {count: 2, completed: 2, finished: 2, hours: 4, gaps: [null, 1], meanGap: 1}, app)).toBe(1);
    expect(root.querySelector('.library-plays-stats')).toBeNull();
    expect(head.children).toHaveLength(4);
    expect(body.children).toHaveLength(2);
    expect(body.textContent).toContain('2025-02-02');
});
