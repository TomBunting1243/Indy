import {afterEach, describe, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {renderHub} from '../src/dashboard-hub';
import {MEDIA, type ActivityRow} from '../src/dashboard-media';
import {dayStamp} from '../src/engaged';

installObsidianDom();
afterEach(() => document.body.replaceChildren());

function entry(status: string, fields: Record<string, unknown>, count?: number): ActivityRow {
    const latest = dayStamp(Date.now());
    return {
        title: 'Test title', file: {path: 'Test title.md'} as TFile, year: 2020, status,
        frontmatter: {Status: status, 'Last Engaged': latest, ...fields},
        episodeActivity: count === undefined ? undefined : {latest, count}
    };
}

function draw(medium: keyof typeof MEDIA, rows: ActivityRow[], section = 'now') {
    const {app} = createMockApp(), root = document.body.createDiv(), openLens = vi.fn();
    const def = MEDIA[medium];
    renderHub(root, {path: def.hubNote} as TFile, def, {
        app, rows, openLens, cover: () => '', isPreview: () => true, runCommand: async () => {}
    }, section);
    return {root, openLens};
}

describe('Active collection progress', () => {
    it.each([
        ['book', 'Reading', 'Continue'], ['game', 'In Progress', 'Continue'], ['tv', 'Watching', 'Continue'],
        ['movie', 'Queue', 'Up next'], ['book', 'Queue', 'Up next']
    ] as const)('shows the real shelf cap for %s %s', (medium, status, heading) => {
        const entries = Array.from({length: 23}, (_, index) => ({
            ...entry(status, {}), title: String(index), file: {path: `${index}.md`} as TFile
        }));
        const {root} = draw(medium, entries);
        expect(root.querySelector('.fp-hub-now-head .fp-card-title')?.textContent).toBe(heading);
        expect(root.querySelector('.fp-hub-now-head .fp-card-sub')?.textContent).toBe('16 of 23');
        expect(root.querySelectorAll('a.fp-flow-item')).toHaveLength(16);
    });

    it.each([
        ['book', entry('Reading', {Author: '[[Authors/Writer|Ada]]', 'Current Page': '114', Pages: 245}), 'Page 114 of 245', 'Ada'],
        ['tv', entry('Watching', {'Total Episodes': 50, Network: 'NBC'}, 2), '2 of 50 watched', 'NBC'],
        ['tv', entry('Watching', {'Total Episodes': 50, 'Created By': ['[[Writer]]']}, 2), '2 of 50 watched', 'Writer'],
        ['game', entry('In Progress', {'Time Played': 0.5, 'Primary Platform': 'Nintendo Switch'}), '0.5 h played', 'Nintendo Switch'],
    ] as const)('keeps the %s note and context beside its recorded progress', (medium, row, progress, context) => {
        const {root} = draw(medium, [row]);
        const link = root.querySelector<HTMLAnchorElement>('a.fp-flow-item')!;
        expect(link.getAttribute('href')).toBe(row.file.path);
        expect(link.querySelector('.fp-hub-progress')?.textContent).toBe(progress);
        expect(link.querySelector('.fp-season-meta')?.textContent).toBe(context);
        expect(link.querySelector('.lhm-identity')).toBeNull();
    });

    it.each([
        ['book', entry('Reading', {'Current Page': 10, Pages: 8}), 'Book'],
        ['tv', entry('Watching', {'Total Episodes': 50}), 'Show'],
        ['game', entry('In Progress', {'Time Played': false}), 'Game'],
        ['game', entry('Queue', {'Time Played': 3}), 'Game'],
        ['movie', entry('Queue', {}), 'Movie'],
    ] as const)('keeps %s release identity when inactive or progress is unavailable', (medium, row, noun) => {
        const {root} = draw(medium, [row]);
        expect(root.querySelector('.fp-hub-progress')).toBeNull();
        expect(root.querySelector('.fp-cover-bar')).toBeNull();
        expect(root.querySelector('.lhm-identity')?.textContent).toBe(noun + ' · 2020');
    });
});

it('shows cumulative backlog cutoffs and dispatches the exact filters after reopening', () => {
    const {root, openLens} = draw('game', [5, 15, 40, 41, 0].map(hours => entry('Backlog', {'HLTB Main': hours})), 'lengths');
    const disclosure = root.querySelector<HTMLButtonElement>('[data-hub-section="lengths"]')!;
    expect(disclosure.querySelector('.fp-hub-length-total')?.textContent).toBe('4 of 5');
    disclosure.click();
    expect(root.querySelector<HTMLElement>('.fp-hub-lengths')!.hidden).toBe(true);
    disclosure.click();
    expect(openLens).not.toHaveBeenCalled();
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('.fp-hub-lengths button')];
    expect(buttons.map(button => [...button.children].map(child => child.textContent))).toEqual([
        ['1', 'Evening', 'Up to 5 h'], ['2', 'Weekend', 'Up to 15 h'],
        ['3', 'A few weeks', 'Up to 40 h'], ['1', 'Long', 'Over 40 h']
    ]);
    for (const button of buttons) button.click();
    expect(openLens.mock.calls).toEqual(['<=5', '<=15', '<=40', '>40'].map(token => ['kind:game status:Backlog length:' + token, 'length']));
    root.remove();
    buttons[1].click();
    expect(openLens).toHaveBeenCalledTimes(4);
});
