import {afterEach, expect, it, vi} from 'vitest';
import creditSearch from '../vendor/add-media/credit-search.js';

const person = {id: 8, name: 'Alex Doe', detail: 'Writing'};
type Choice = typeof person & {developed?: number[]};
type Row = {id: number};
type Snapshot = {key: string; pending: boolean; rows: Row[]; automatic?: Choice | null};
const advance = () => vi.advanceTimersByTimeAsync(500);

function setup(kind = 'movie') {
    vi.useFakeTimers();
    const host = document.createElement('div');
    document.body.append(host);
    const lookup = vi.fn(async (_text: string, _current?: () => boolean): Promise<Choice[]> => [person]);
    const titles = vi.fn(async (_choice: Choice): Promise<Row[]> => [{id: 34}]);
    const choose = vi.fn(), clearChoice = vi.fn(), applyAuthor = vi.fn();
    let live = true, snapshot: Snapshot;
    const onChange = vi.fn((next: Snapshot) => {
        snapshot = next;
        controller.paint(host, snapshot, undefined);
    });
    const controller = creditSearch({source: {kind, lookup, titles}, win: window,
        isLive: () => live, onChange, choose, clearChoice, applyAuthor});
    return {host, lookup, titles, choose, clearChoice, applyAuthor, controller, onChange,
        pause: (paused: boolean) => { live = !paused; },
        state: () => snapshot,
        update: (text = person.name, eligible = true, chosen?: Choice) => controller.update({text, eligible, chosen}),
        paint: (rows: unknown[] = [], settled = true) => controller.paint(host, snapshot, {rows, settled}),
        button: (name: string) => host.querySelector<HTMLButtonElement>('.jp-credit-' + name)!};
}

afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
});

it('debounces edits, retains object identity and avoids calls from ordinary rerenders', async () => {
    const f = setup('game');
    const studio = Object.freeze({...person, developed: Array.from({length: 101}, (_, i) => i + 1)});
    f.lookup.mockResolvedValue([studio]);
    f.update('Alex');
    await vi.advanceTimersByTimeAsync(300);
    f.update();
    await vi.advanceTimersByTimeAsync(499);
    f.update(' Alex Doe ');
    expect(f.lookup).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    f.update();
    f.paint();
    expect(f.lookup).toHaveBeenCalledTimes(1);
    expect(f.titles).toHaveBeenCalledTimes(1);
    expect(f.titles.mock.calls[0][0]).toBe(studio);
    expect(f.state().rows).toEqual([{id: 34}]);
    expect(f.host.textContent).toContain('First 100 games');
    const only = f.button('choice');
    expect(only.querySelector('.jp-credit-name')?.textContent).toBe('Alex Doe');
    expect(only.getAttribute('aria-label')).toBe('Show only games by Alex Doe');
    only.click();
    expect(f.choose.mock.calls[0][0]).toBe(studio);
    f.update('', false, studio);
    expect(f.button('remove').getAttribute('aria-label')).toBe('Remove Alex Doe');
    expect(f.host.textContent).toContain('First 100 games');
    f.button('remove').click();
    expect(f.clearChoice).toHaveBeenCalledOnce();
    expect(f.state().rows).toEqual([]);
});

it.each(['Alex', person.name])('requires an explicit choice for namesakes matching %s', async query => {
    const f = setup('tv');
    const people = Array.from({length: 5}, (_, i) => ({...person, id: i + 1, detail: 'Writing · ' + i}));
    f.lookup.mockResolvedValue(people);
    f.update(query);
    await advance();
    expect(f.titles).not.toHaveBeenCalled();
    const visible = () => f.host.querySelectorAll<HTMLButtonElement>('.jp-credit-choice:not([hidden])');
    expect(visible()).toHaveLength(1);
    expect(f.button('more').textContent).toBe('More people');
    f.button('more').focus();
    f.button('more').click();
    f.paint();
    expect(document.activeElement).toBe(f.button('more'));
    expect(visible()).toHaveLength(5);
    visible()[4].click();
    expect(f.choose.mock.calls[0][0]).toBe(people[4]);
});

it('drops late choices across an edit away and back and resumes interrupted lookups', async () => {
    const f = setup();
    let resolve!: (rows: Choice[]) => void;
    f.lookup.mockImplementationOnce(() => new Promise(done => {resolve = done;}));
    f.update();
    await advance();
    f.update('Another');
    f.update();
    resolve([person]);
    await vi.advanceTimersByTimeAsync(0);
    expect(f.titles).not.toHaveBeenCalled();
    f.pause(true);
    await advance();
    expect(f.lookup).toHaveBeenCalledOnce();
    f.pause(false);
    f.update();
    await advance();
    expect(f.titles).toHaveBeenCalledOnce();
});

it.each(['close', 'clear', 'pause'])('drops late exact rows on %s', async action => {
    const f = setup();
    let resolve!: (rows: Row[]) => void;
    f.titles.mockImplementationOnce(() => new Promise(done => {resolve = done;}));
    f.update();
    await advance();
    expect(f.button('choice').disabled).toBe(true);
    if (action === 'close') f.controller.destroy();
    if (action === 'clear') f.update(person.name, false);
    if (action === 'pause') f.pause(true);
    f.onChange.mockClear();
    resolve([{id: 4}]);
    await advance();
    expect(f.onChange).not.toHaveBeenCalled();
    expect(f.state().rows).toEqual([]);
});

it('retries only the failed stage and distinguishes zero credits from unavailable', async () => {
    const f = setup();
    f.lookup.mockRejectedValueOnce(new Error());
    f.titles.mockRejectedValueOnce(new Error()).mockResolvedValueOnce([]);
    f.update();
    await advance();
    expect(f.button('status').textContent).toMatch(/People search unavailable/);
    f.button('retry').click();
    await advance();
    expect(f.button('status').textContent).toMatch(/Credits unavailable/);
    f.button('retry').click();
    await advance();
    expect(f.lookup).toHaveBeenCalledTimes(2);
    expect(f.titles).toHaveBeenCalledTimes(2);
    expect(f.button('status').textContent).toMatch(/No credits found/);
    expect(f.button('retry')).toBeNull();
});

it('retries the same partial developer without looking up or fetching alternatives', async () => {
    const f = setup('game');
    const studio = {...person, name: 'Supergiant Games', developed: [34]};
    f.lookup.mockResolvedValue([studio, {...person, id: 9, name: 'Supergiant Studios'}]);
    f.titles.mockRejectedValueOnce(new Error());
    f.update('Supergiant');
    await advance();
    expect(f.state().automatic).toBe(studio);
    expect(f.button('status').textContent).toBe('Games unavailable.');
    f.button('retry').click();
    await advance();
    expect(f.lookup).toHaveBeenCalledOnce();
    expect(f.titles).toHaveBeenCalledTimes(2);
    for (const [choice] of f.titles.mock.calls) expect(choice).toBe(studio);
    expect(f.state().rows).toEqual([{id: 34}]);
});

it('suppresses ineligible and identity lookups and stays quiet for ordinary titles', async () => {
    const f = setup();
    for (const text of ['tt1234567', 'https://example.org/title', 'X', '']) {
        f.update(text);
        await advance();
    }
    expect(f.lookup).not.toHaveBeenCalled();
    f.lookup.mockResolvedValue([]);
    f.update();
    await advance();
    expect(f.host.hidden).toBe(true);
});

it('offers author refinement only on matched authors or settled empty results without sending queries', async () => {
    const f = setup('book');
    f.update();
    await advance();
    f.paint([], false);
    expect(f.host.hidden).toBe(true);
    f.paint([{authors: ['Alex Doe Jr.']}]);
    expect(f.host.hidden).toBe(true);
    expect(f.paint([{authors: ['Other', 'alex doe']}])).toBe(true);
    expect(f.button('author').textContent).toBe('Books by Alex Doe');
    f.button('author').click();
    expect(f.applyAuthor).toHaveBeenCalledWith(person.name);
    expect(f.paint([])).toBe(false);
    expect(f.button('author').textContent).toBe('Search by author');
    expect(f.lookup).not.toHaveBeenCalled();
    expect(f.titles).not.toHaveBeenCalled();
});

it('keeps focus and expanded alternatives when an exact match finishes loading', async () => {
    const f = setup();
    const other = {id: 5, name: 'Alex Reed', detail: 'Acting'};
    f.lookup.mockResolvedValue([person, {...other, id: 2}, {...other, id: 3}, other]);
    let resolve!: (rows: Row[]) => void;
    f.titles.mockImplementationOnce(() => new Promise(done => {resolve = done;}));
    f.update();
    await advance();
    expect(f.host.querySelectorAll('.jp-credit-choice')).toHaveLength(1);
    f.button('more').click();
    const last = f.host.querySelectorAll<HTMLButtonElement>('.jp-credit-choice')[3];
    last.focus();
    resolve([{id: 4}]);
    await advance();
    expect(document.activeElement).toBe(last);
    expect(f.button('choice').disabled).toBe(false);
    last.click();
    expect(f.choose.mock.calls[0][0]).toBe(other);
});

it.each(['game', 'movie'])('switches between a single mixed refinement and stacked %s choices', async kind => {
    const f = setup(kind);
    f.lookup.mockResolvedValue([person, {...person, id: 7, detail: 'Directing'}]);
    f.update();
    await advance();
    expect(f.button('more').textContent).toBe(kind === 'game' ? 'More developers' : 'More people');
    f.controller.paint(f.host, f.state(), undefined, true);
    expect(f.host.classList.contains('is-choices-only')).toBe(true);
    expect(f.button('label').textContent).toBe(kind === 'game' ? 'Choose a developer' : 'Choose a person');
    expect(f.host.querySelectorAll('.jp-credit-choice')).toHaveLength(2);
    expect(f.button('more')).toBeNull();
    f.paint();
    expect(f.host.classList.contains('is-choices-only')).toBe(false);
    expect(f.host.querySelectorAll('.jp-credit-choice')).toHaveLength(1);
    expect(f.lookup).toHaveBeenCalledOnce();
});

it.each(['new query', 'same spelling after edit', 'inactive source', 'close', 'inert sheet'])(
    'invalidates the IGDB fallback while the first request is pending after %s', async action => {
        const f = setup('game');
        let resolve!: (choices: Choice[]) => void;
        f.lookup.mockImplementationOnce(() => new Promise(done => {resolve = done;}));
        f.update();
        await advance();
        const current = f.lookup.mock.calls[0][1]!;
        expect(current()).toBe(true);
        if (action === 'new query') f.update('Another studio');
        if (action === 'same spelling after edit') { f.update('Another studio'); f.update(); }
        if (action === 'inactive source') f.update(person.name, false);
        if (action === 'close') f.controller.destroy();
        if (action === 'inert sheet') f.pause(true);
        expect(current()).toBe(false);
        f.pause(false);
        expect(current()).toBe(false);
        resolve([person]);
        await vi.advanceTimersByTimeAsync(0);
        expect(f.titles).not.toHaveBeenCalled();
    });

it('keeps the single-argument people lookup contract', async () => {
    const f = setup('tv');
    f.update();
    await advance();
    expect(f.lookup).toHaveBeenCalledExactlyOnceWith(person.name);
});
