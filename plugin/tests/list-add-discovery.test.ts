import {describe, expect, it, vi} from 'vitest';
import {listLines, parseBulkLines, resolveList} from '../src/list-add';
import {ListProviders} from '../src/list-add-providers';
import type {Providers} from '../src/providers';

function gate() {
    let release!: () => void;
    const wait = new Promise<void>(resolve => {release = resolve;});
    return {wait, release};
}

const titles = ['Alpha', 'Bravo', 'Charlie', 'Delta'];
const item = (id: number, name = 'Choice ' + id) => ({id, name, title: name});

describe.each(['movie', 'tv'] as const)('%s list discovery', medium => {
    it.each(['search', 'details', 'live', 'exact'])('bounds four lanes during %s', async stage => {
        const lines = listLines(parseBulkLines(titles.join('\n')));
        const pending = gate(), started = gate();
        let detailStarts = 0;
        const search = vi.fn(async (_kind: string, title: string) => {
            if (stage === 'search') await pending.wait;
            const first = titles.indexOf(title) * 5 + 1;
            return {results: Array.from({length: 5}, (_, i) => item(first + i, stage === 'exact' && !i ? title : undefined))};
        });
        const details = vi.fn(async (_kind: string, id: number) => {
            if (stage === 'details') {
                if (++detailStarts === 4) started.release();
                await pending.wait;
            }
            return item(id, stage === 'exact' ? titles[Math.floor(id / 5)] : undefined);
        });
        const source = new ListProviders({tmdb: {search, details}} as unknown as Providers, medium);
        let active = true;
        const current = () => active;
        const done = resolveList(lines, [], entry => source.lookup(entry, current), undefined, current);
        if (stage === 'details') await started.wait;
        expect(search).toHaveBeenCalledTimes(4);
        if (stage === 'details') expect(details).toHaveBeenCalledTimes(4);
        active = stage === 'live' || stage === 'exact';
        pending.release();
        expect(await done).toBe(false);
        expect(details).toHaveBeenCalledTimes(stage === 'search' ? 0 : stage === 'live' ? 20 : 4);
        for (const [i, line] of lines.entries()) {
            expect(line.state).toBe(!active ? 'looking' : stage === 'exact' ? 'match' : 'ambiguous');
            if (active) expect(line.candidates.map(row => row.id)).toEqual(
                Array.from({length: stage === 'exact' ? 1 : 5}, (_, j) => String(i * 5 + j + 1)));
        }
    });

    it('finishes sibling lookups and retries only the failed row', async () => {
        const lines = listLines(parseBulkLines('Alpha\nBravo'));
        const search = vi.fn(async (_kind: string, title: string) => ({results: [item(title === 'Alpha' ? 1 : 2, title)]}));
        const details = vi.fn(async (_kind: string, id: number) => item(id, titles[id - 1])).mockRejectedValueOnce(new Error('offline'));
        const source = new ListProviders({tmdb: {search, details}} as unknown as Providers, medium);
        const run = () => resolveList(lines, [], entry => source.lookup(entry));
        expect(await run()).toBe(true);
        expect(lines.map(line => line.state)).toEqual(['unchecked', 'match']);
        expect(await run()).toBe(false);
        expect(lines.map(line => line.state)).toEqual(['match', 'match']);
        expect(search.mock.calls.map(([, title]) => title)).toEqual(['Alpha', 'Bravo', 'Alpha']);
    });

    it('lets the new review use a shared IMDb response without starting obsolete details', async () => {
        const pending = gate();
        const shared = pending.wait.then(() => ({movie_results: [item(1)], tv_results: [item(2)]}));
        const details = vi.fn(async (_kind: string, id: number) => item(id));
        const source = new ListProviders({tmdb: {request: () => shared, details}} as unknown as Providers, medium);
        const [entry] = parseBulkLines('tt1234567');
        let active = true;
        const old = expect(source.lookup(entry, () => active)).rejects.toThrow('no longer active');
        active = false;
        const fresh = source.lookup(entry);
        pending.release();
        await old;
        expect((await fresh).map(row => row.id)).toEqual([medium === 'movie' ? '1' : '2']);
        expect(details).toHaveBeenCalledTimes(1);
    });
});

it.each(['https://www.themoviedb.org/tv/7', 'tt1234567', 'Show'])('protects newer TV metadata from a late %s response', async query => {
    const pending = gate(), started = gate();
    const tmdb = {
        search: async () => ({results: [item(7)]}),
        request: async () => ({tv_results: [item(7)]}),
        details: vi.fn().mockImplementationOnce(async () => {
            started.release();
            await pending.wait;
            return item(7, 'Old');
        }).mockResolvedValue(item(7, 'Current')),
    };
    const source = new ListProviders({tmdb} as unknown as Providers, 'tv');
    const [entry] = parseBulkLines(query);
    let active = true;
    const old = expect(source.lookup(entry, () => active)).rejects.toThrow('no longer active');
    await started.wait;
    active = false;
    const fresh = await source.lookup(entry);
    pending.release();
    await old;
    expect(source.tvShows(fresh)[0].name).toBe('Current');
});
