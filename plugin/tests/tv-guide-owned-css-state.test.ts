import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {episodeRow, EpisodeWatch, mountSeasonGrid, type EpisodeActions, type SeasonActions, type TvPageDeps} from '../src/tv-page-widgets';
import type {Episode} from '../src/tv-model';
import {createMockApp, installObsidianDom} from './obsidian-mock';

beforeEach(() => installObsidianDom());
afterEach(() => document.body.replaceChildren());

it('marks only an actually created Up next label and personal-review action', () => {
    const m = createMockApp(), root = document.body.createDiv();
    const season = m.addFile('Series/Season (Season 1).md', '') as unknown as TFile;
    const review = vi.fn(async () => undefined);
    const actions: EpisodeActions = {onSeason: {review, watched: vi.fn(async () => undefined)}};
    const base = {n: 1, title: 'First', aired: '2025-03-01', note: null, code: '', still: '', runtime: '', summary: 'Plot',
        reviewText: 'My review', grade: '', favorite: false, watched: false, watchedDate: '', plays: 0} as Episode;
    const draw = (change: Partial<Episode>, next: boolean, access: EpisodeActions | null = actions) =>
        episodeRow(root, m.app, {...base, ...change}, '2026-12-31', access, false, season, next);
    const check = (row: HTMLElement, expectedNext: boolean, expectedReview: boolean | null) => {
        expect(Boolean(row.querySelector('.library-ep-next'))).toBe(expectedNext);
        expect(row.classList.contains('has-up-next')).toBe(expectedNext);
        const control = row.querySelector<HTMLButtonElement>('.library-ep-review');
        expect(control?.classList.contains('has-review-text') ?? null).toBe(expectedReview);
        expect(control?.querySelector('.library-guide-extra')?.textContent ?? null).toBe(expectedReview ? 'Edit review…' : null);
        return control;
    };
    const marked = draw({}, true), edit = check(marked, true, true)!;
    edit.click();
    expect(review).toHaveBeenCalledExactlyOnceWith(season, 1, expect.objectContaining({reviewText: 'My review'}), expect.any(Function));
    check(draw({reviewText: '   '}, false), false, false);
    // Up-next argument by itself is not enough; no metadata line means no label exists.
    check(draw({aired: '', runtime: ''}, true), false, true);
    check(draw({watched: true, watchedDate: '2026-01-01'}, true), false, true);
    check(draw({aired: '2099-12-31'}, false), false, null);
    check(draw({}, true, null), true, null);
    expect(m.writes).toEqual([]);
});

it('keeps Season menu state on its owned card and rebuilds only the actual named grade across refetch and reversal', async () => {
    const m = createMockApp(), grid = document.body.createDiv(), watch = new EpisodeWatch();
    const show = m.addFile('Series/Example.md', '') as unknown as TFile;
    const first = m.addFile('Series/Example (Season 1).md', 'Personal bytes one') as unknown as TFile;
    const second = m.addFile('Series/Example (Season 2).md', 'Personal bytes two') as unknown as TFile;
    const initial = new Map(m.texts);
    let grade: unknown = 'B+';
    m.raw.metadataCache.getFileCache = file => ({frontmatter: {Rating: file.path === first.path ? grade : 'invalid'}});
    const rate = vi.fn(async () => undefined), dates = vi.fn(async () => undefined);
    const access = (file: TFile): SeasonActions => file === first ? {rate, dates} : {rate};
    const deps: TvPageDeps = {app: m.app, watch, seasons: access, episodes: async () => [], cover: () => '', isMobile: () => false,
        progress: async () => ({seasons: [first, second].map(season => ({season, episodes: [], watched: 0, total: 1, done: false})), next: null, watched: 0, total: 2})};
    await mountSeasonGrid(grid, show, deps, 0);
    const cards = [...grid.querySelectorAll<HTMLElement>('.library-season-card')];
    expect(cards).toHaveLength(2);
    const [a, b] = cards;
    expect(a.classList.contains('has-season-menu')).toBe(true);
    expect(a.querySelector('.library-card-more')).not.toBeNull();
    expect(b.classList.contains('has-season-menu')).toBe(false);
    expect(b.querySelector('.library-card-more')).toBeNull();
    const gradeControl = (card: HTMLElement) => card.querySelector<HTMLButtonElement>('.library-season-grade')!;
    const check = (card: HTMLElement, named: boolean) => {
        const pill = gradeControl(card);
        expect(pill.classList.contains('has-season-grade')).toBe(named);
        expect(Boolean(pill.querySelector('.library-visually-hidden'))).toBe(named);
        return pill;
    };
    const old = check(a, true), peer = check(b, false), more = a.querySelector('.library-card-more');
    old.focus();
    grade = ''; watch.changed(first);
    await vi.waitFor(() => expect(gradeControl(a)).not.toBe(old));
    const empty = check(a, false);
    expect(old.isConnected).toBe(false);
    expect(document.activeElement).toBe(empty);
    expect(a.querySelector('.library-card-more')).toBe(more);
    expect(gradeControl(b)).toBe(peer);
    expect(a.classList.contains('has-season-menu')).toBe(true);
    grade = 'B+'; watch.changed(first);
    await vi.waitFor(() => expect(gradeControl(a)).not.toBe(empty));
    expect(check(a, true).textContent).toContain('B+');
    expect(document.activeElement).toBe(gradeControl(a));
    expect(gradeControl(b)).toBe(peer);
    expect(a.querySelector('.library-card-more')).toBe(more);
    expect([...grid.querySelectorAll('.library-season-card')]).toEqual(cards);
    expect(rate).not.toHaveBeenCalled(); expect(dates).not.toHaveBeenCalled();
    expect(m.texts).toEqual(initial); expect(m.writes).toEqual([]);
    grid.remove();
    const latest = gradeControl(a); grade = 'A'; watch.changed(first); await Promise.resolve();
    expect(gradeControl(a)).toBe(latest);
});
