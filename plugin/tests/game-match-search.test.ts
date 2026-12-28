import {createHash} from 'node:crypto';
import type {RequestUrlParam, TFile} from 'obsidian';
import {describe, expect, it, vi} from 'vitest';
import type LibraryPlugin from '../src/main';
import type {FolderPersonal} from '../src/folder-personal';
import type {GameMetadataProvider} from '../src/native-title-metadata';
import {scopedTitleActions} from '../src/scoped-title-actions';
import {matchLine} from '../src/list-add';
import {ListProviders} from '../src/list-add-providers';
import {createProviders, MemoryProviderCache} from '../src/providers';

const openTitleUpdate = vi.hoisted(() => vi.fn());
vi.mock('../src/native-title-metadata', () => ({openTitleUpdate}));

const title = 'Game "one"\\two';
const entry = {title, line: title, link: null, year: null};
const sparse = {id: 8, name: title};
const game = {id: 7, name: title, first_release_date: 1609459200, cover: {id: 4, image_id: 'abc'}, platforms: [{id: 5, name: 'PC'}]};
const full = {...game, summary: 'Story', websites: [{id: 3, url: 'https://example.org/', category: 3}]};

function fixture(answer = (body: string): unknown => [body.includes('summary') ? full : game, sparse]) {
    const bodies: string[] = [];
    let now = 0;
    const request = async ({url, body}: RequestUrlParam) => {
        const token = new URL(url).hostname === 'id.twitch.tv';
        if (!token) bodies.push(String(body));
        const json = token ? {access_token: 'fixture-token', expires_in: 3600} : answer(String(body));
        return {json, status: 200, headers: {}, text: JSON.stringify(json), arrayBuffer: new ArrayBuffer(0)};
    };
    const providers = createProviders({get: () => 'fixture-key'}, () => ({cacheMinutes: {metadata: 2}}), {
        request, cache: new MemoryProviderCache(), now: () => now, sleep: async ms => {now += ms;},
        hash: async text => createHash('sha256').update(text).digest('hex')
    });
    return {bodies, providers, igdb: providers.igdb, list: new ListProviders(providers, 'game')};
}

describe('IGDB game matching', () => {
    it('shares only match fields with Update Info and fetches full details on selection', async () => {
        const {bodies, list, igdb} = fixture();
        const [matches, rows] = await Promise.all([list.lookup(entry), igdb.search(title, {projection: 'match'})]);
        expect(bodies).toEqual([String.raw`search "Game \"one\"\\two"; fields id,name,first_release_date,cover.image_id,platforms.name; limit 20; offset 0;`]);
        expect(rows).toEqual([game, sparse]);
        expect(matches).toEqual([
            {id: '7', title, year: '2021', fact: 'PC', cover: 'https://images.igdb.com/igdb/image/upload/t_cover_big/abc.jpg'},
            {id: '8', title, year: '', fact: '', cover: ''}
        ]);
        expect(matchLine(entry, matches)).toEqual({state: 'ambiguous', candidates: matches});
        expect((await list.details(matches[0], 'Queue', '2026-01-01', true)).metadata).toEqual(full);
        expect(bodies[1]).toContain('where id = 7; limit 1;');
    });

    it('shares list results with scoped Update Info while keeping full details and the original provider', async () => {
        const {bodies, list, providers} = fixture();
        const file = {name: 'Game.md'} as TFile;
        const plugin = {api: {providers}, runtimeReady: true, index: {isReady: true, isScopedMember: () => true}};
        const personal = {kind: 'game', active: () => true, saveReviewedTitle: vi.fn()} as unknown as FolderPersonal;
        const actions = scopedTitleActions(plugin as unknown as LibraryPlugin, file, personal);
        await list.lookup(entry);
        await actions.updateInfo!(file);
        const {provider} = openTitleUpdate.mock.calls[0][4] as {provider: GameMetadataProvider};
        const rows = await provider.search(title);
        expect(bodies).toHaveLength(1);
        expect(rows).toEqual([game, sparse]);
        expect(await provider.details(7)).toEqual(full);
        expect(bodies).toHaveLength(2);
        plugin.api.providers = fixture().providers;
        await expect(actions.updateInfo!(file)).rejects.toThrow('The title changed');
        expect(openTitleUpdate).toHaveBeenCalledOnce();
        expect(personal.saveReviewedTitle).not.toHaveBeenCalled();
    });

    it.each([true, false])('isolates full and match caches in either order (full first %s)', async fullFirst => {
        const {bodies, list, igdb} = fixture();
        if (fullFirst) await igdb.search(title);
        await list.lookup(entry);
        expect((await igdb.search(title))[0]).toEqual(full);
        await list.lookup(entry);
        expect(bodies).toHaveLength(2);
    });

    it.each([{id: '7', name: title}, {id: 7, name: 4}])('rejects malformed rows before caching %j', async bad => {
        let result: unknown = bad;
        const {list, bodies} = fixture(() => [result]);
        await expect(list.lookup(entry)).rejects.toMatchObject({code: 'payload'});
        result = game;
        expect(await list.lookup(entry)).toHaveLength(1);
        expect(bodies).toHaveLength(2);
    });

    it('preserves pagination and input checks', async () => {
        const {igdb, bodies} = fixture();
        await expect(igdb.search(' ', {projection: 'match'})).rejects.toMatchObject({code: 'input'});
        await expect(igdb.search(title, {projection: 'match', limit: 51})).rejects.toMatchObject({code: 'input'});
        await igdb.search(title, {projection: 'match', limit: 4, offset: 8});
        expect(bodies).toHaveLength(1);
        expect(bodies[0]).toContain('limit 4; offset 8;');
    });
});
