import {createHash} from 'node:crypto';
import type {RequestUrlParam} from 'obsidian';
import {expect, it, vi} from 'vitest';
import {createProviders, MemoryProviderCache, ProviderTransport} from '../src/providers';

const studio = {id: 17, name: 'East, Inc.', developed: [41, 42]};
const endpoint = 'https://api.igdb.com/v4/companies';

function fixture(answer: () => unknown = () => [studio], key: string | null = 'fixture-key') {
    const calls: RequestUrlParam[] = [];
    let now = 0;
    const request = async (params: RequestUrlParam) => {
        calls.push(params);
        const json = new URL(params.url).hostname === 'id.twitch.tv' ? {access_token: 'fixture-token', expires_in: 3600} : await answer();
        return {json, status: 200, headers: {}, text: JSON.stringify(json), arrayBuffer: new ArrayBuffer(0)};
    };
    const options = {request, cache: new MemoryProviderCache(), now: () => now, sleep: async (ms: number) => {now += ms;},
        hash: async (text: string) => createHash('sha256').update(text).digest('hex')};
    const {igdb} = createProviders({get: () => key}, () => ({cacheMinutes: {metadata: 2}}), options);
    return {calls, igdb, options};
}

it('quotes the entire name literally and returns only developed titles, excluding publisher-only companies', async () => {
    const term = String.raw`A, "B" \"; limit 99; *&`;
    const {igdb, calls} = fixture(() => [
        {...studio, name: ' ' + term + ' ', developed: [41, 42, 41], published: [55], slug: 'east'},
        {id: 18, name: 'Publisher', developed: [], published: [41]},
    ]);
    expect(await igdb.developers(term)).toEqual([{...studio, name: term}]);
    expect(calls[1]).toMatchObject({url: endpoint, method: 'POST', headers: {Authorization: 'Bearer fixture-token'},
        body: String.raw`fields id,name,developed; where name ~ *"A, \"B\" \\\"; limit 99; *&"* & developed != null; limit 20;`});
});

it('shares a single in-flight developer lookup even without a cache hit', async () => {
    const {igdb, calls, options} = fixture();
    vi.spyOn(options.cache, 'get').mockResolvedValue(null);
    const [first, second] = await Promise.all([igdb.developers(' EA '), igdb.developers('EA')]);
    first[0].developed.push(93);
    expect(second).toEqual([studio]);
    expect(calls.map(call => call.url)).toEqual(['https://id.twitch.tv/oauth2/token', endpoint]);
});

it('caches by term and shares the IGDB pacing lane with games', async () => {
    const {igdb, calls, options} = fixture();
    await igdb.developers('EA');
    expect(await igdb.developers('EA')).toEqual([studio]);
    await igdb.developers('East');
    await igdb.request('games', 'fields id; limit 1;');
    expect(calls).toHaveLength(4);
    expect(calls[2].body).toContain('name ~ *"East"*');
    expect(options.now()).toBe(500);
});

it('rejects invalid input before OAuth and keeps companies off the generic route', async () => {
    const {igdb, calls, options} = fixture();
    for (const term of ['', '  ', ' A ', '🎲', 'ab\n', 'a\tb', 'a\u007fb', 'a\u2028b', 'x'.repeat(501)]) {
        await expect(igdb.developers(term)).rejects.toMatchObject({code: 'input'});
    }
    // @ts-expect-error Verify the runtime boundary used by JavaScript callers too.
    await expect(igdb.request('companies', 'fields *;')).rejects.toMatchObject({code: 'input'});
    const transport = new ProviderTransport({...options, cacheMinutes: () => 2});
    for (const suffix of ['/', '?query=1', '/other']) {
        await expect(transport.request({provider: 'igdb', identity: 'test', method: 'POST', url: endpoint + suffix})).rejects.toMatchObject({code: 'input'});
    }
    expect(calls).toEqual([]);
    await expect(fixture(undefined, null).igdb.developers('EA')).rejects.toMatchObject({code: 'credentials'});
});

it('refuses malformed data before caching and never substitutes published IDs', async () => {
    for (const invalid of [{id: 0}, {id: '17'}, {id: 2 ** 53}, {name: ' '}, {name: 7}, {name: 'A\nB'},
        {developed: undefined, published: [41]}, {developed: 41}, {developed: [0]}, {developed: [41, '42']},
        {developed: [-1]}, {developed: [1.5]}, {developed: [2 ** 53]}]) {
        let bad = true;
        const {igdb} = fixture(() => [bad ? {...studio, ...invalid} : studio]);
        await expect(igdb.developers('East')).rejects.toMatchObject({provider: 'igdb'});
        bad = false;
        expect(await igdb.developers('East')).toEqual([studio]);
    }
});

it('ranks exact studios before partials and skips duplicates and unrelated results without another lookup', async () => {
    const exact = {id: 2, name: 'EA', developed: [13]};
    const {igdb, calls} = fixture(() => [studio, studio, {...studio, id: 3, name: 'Other'}, exact]);
    expect(await igdb.developers('Ea')).toEqual([exact, studio]);
    expect(calls.filter(call => call.url === endpoint)).toHaveLength(1);
});

it.each([true, false])('makes one bounded exact EA lookup on saturation, even with an existing namesake (%s)', async existing => {
    const a = {id: 1, name: 'EA', developed: [101]}, b = {id: 2, name: 'ea', developed: [102]};
    const broad = Array.from({length: 20}, (_, i) => ({id: 30 + i, name: 'East ' + i, developed: [i + 1]}));
    if (existing) broad[19] = a;
    const exact = [a, b, a, ...broad.slice(0, 17)];
    const answer = vi.fn().mockReturnValueOnce(broad).mockReturnValueOnce(exact);
    const {igdb, calls} = fixture(answer);
    const expected = [a, b, ...broad.slice(0, 18)];
    expect(await igdb.developers('EA')).toEqual(expected);
    expect(await igdb.developers('EA')).toEqual(expected);
    expect(calls.filter(call => call.url === endpoint).map(call => call.body)).toEqual([
        'fields id,name,developed; where name ~ *"EA"* & developed != null; limit 20;',
        'fields id,name,developed; where name ~ "EA" & developed != null; limit 20;',
    ]);
});

function delayPage() {
    let start!: () => void, release!: () => void;
    const started = new Promise<void>(resolve => {start = resolve;});
    const pending = new Promise<void>(resolve => {release = resolve;});
    return {started, release, wait: () => {start(); return pending;}};
}

it('skips OAuth and company lookup for an already stale revision', async () => {
    const {igdb, calls} = fixture();
    expect(await igdb.developers('EA', () => false)).toEqual([]);
    expect(calls).toEqual([]);
});

it('stops after a delayed full page when stale and reuses that page on a current lookup', async () => {
    const page = delayPage();
    const broad = Array.from({length: 20}, (_, i) => ({...studio, id: 30 + i}));
    const exact = {...studio, name: 'EA'};
    const {igdb, calls} = fixture(vi.fn().mockImplementationOnce(async () => {await page.wait(); return broad;}).mockReturnValue([exact]));
    let current = true;
    const prior = igdb.developers('EA', () => current);
    await page.started;
    current = false;
    page.release();
    const rows = await prior;
    expect(calls.filter(call => call.url === endpoint)).toHaveLength(1);
    expect(rows).toEqual([]);
    expect(await igdb.developers('EA', () => true)).toEqual([exact, ...broad.slice(0, 19)]);
    expect(calls.filter(call => call.url === endpoint)).toHaveLength(2);
});

it('applies liveness separately to callers sharing the same ordinary page', async () => {
    const page = delayPage();
    const {igdb, calls} = fixture(async () => {await page.wait(); return [studio];});
    let current = true;
    const prior = igdb.developers('EA', () => current);
    const active = igdb.developers('EA', () => true);
    await page.started;
    current = false;
    page.release();
    expect(await Promise.all([prior, active])).toEqual([[], [studio]]);
    expect(calls.filter(call => call.url === endpoint)).toHaveLength(1);
});

it('discards an exact response that becomes stale without poisoning the next search', async () => {
    const page = delayPage();
    const exact = {...studio, name: 'EA'};
    const {igdb, calls} = fixture(vi.fn().mockReturnValueOnce(Array(20).fill(studio))
        .mockImplementationOnce(async () => {await page.wait(); return [exact];}));
    let current = true;
    const prior = igdb.developers('EA', () => current);
    await page.started;
    current = false;
    page.release();
    expect(await prior).toEqual([]);
    expect(await igdb.developers('EA')).toEqual([exact]);
    expect(calls.filter(call => call.url === endpoint)).toHaveLength(2);
});
