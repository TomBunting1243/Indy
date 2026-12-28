import {createHash} from 'node:crypto';
import type {RequestUrlParam, RequestUrlResponse} from 'obsidian';
import {expect, it} from 'vitest';
import {createProviders, MemoryProviderCache} from '../src/providers';

function fixture(docs: unknown[]) {
    const urls: URL[] = [];
    const request = async ({url}: RequestUrlParam): Promise<RequestUrlResponse> => {
        urls.push(new URL(url));
        const json = {docs};
        return {json, status: 200, headers: {}, text: JSON.stringify(json), arrayBuffer: new ArrayBuffer(0)};
    };
    const {openLibrary} = createProviders({get: () => {throw new Error('Unexpected credential lookup');}},
        () => ({cacheMinutes: {metadata: 2}}), {
            request, cache: new MemoryProviderCache(), now: () => 0,
            hash: async text => createHash('sha256').update(text).digest('hex'),
        });
    return {urls, search: openLibrary.searchCovers};
}

it('requests only cover IDs and shares normalized concurrent and cached lookups', async () => {
    const {urls, search} = fixture([{cover_i: 8}, {}, {cover_i: 3}, {cover_i: 8}]);
    const results = await Promise.all([search(' A & B ', ' Writer '), search('A & B', 'Writer')]);
    expect(results).toEqual([[8, 3, 8], [8, 3, 8]]);
    expect(await search('A & B', 'Writer')).toEqual([8, 3, 8]);
    expect(urls).toHaveLength(1);
    expect(urls[0].origin + urls[0].pathname).toBe('https://openlibrary.org/search.json');
    expect(Object.fromEntries(urls[0].searchParams)).toEqual({
        title: 'A & B', author: 'Writer', limit: '12', fields: 'cover_i',
    });
});

it('keeps blank author searches distinct and accepts empty results', async () => {
    const {urls, search} = fixture([]);
    expect(await search('Book', 'Writer')).toEqual([]);
    expect(await search('Book', '  ')).toEqual([]);
    expect(await search('Book', '')).toEqual([]);
    expect(urls.map(url => url.searchParams.get('author'))).toEqual(['Writer', '']);
});

it('skips invalid IDs but rejects malformed documents', async () => {
    const {search} = fixture([0, -1, 1.5, '7', null, Number.MAX_SAFE_INTEGER + 1, 6].map(cover_i => ({cover_i})));
    expect(await search('Book', '')).toEqual([6]);
    await expect(fixture([null]).search('Book', '')).rejects.toMatchObject({code: 'payload'});
});
