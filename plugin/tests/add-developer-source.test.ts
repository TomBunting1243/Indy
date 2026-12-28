import {afterEach, expect, it, vi} from 'vitest';
import {fixture, load} from './playlist-add-script-fixture';
import {installObsidianDom} from './obsidian-mock';

afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

const studio = {id: 12, name: 'Studio', developed: [7], published: [9]};
async function setup(options = {}) {
    installObsidianDom();
    const {tp, request, details, sheet} = fixture('game', false);
    const developers = vi.fn(async () => [studio, {...studio, id: 13, developed: [8]}]);
    tp.user.addProviders().igdb.developers = developers;
    const picker = tp.user.JackPicker();
    tp.user.JackPicker = () => picker;
    const open = vi.spyOn(picker, 'openSheet');
    const saved = {file: {path: 'Game.md'}, frontmatter: {'IGDB ID': 7, Status: 'Queue'}};
    await load('gameAddLens')(tp, options, () => ({
        check() {}, destinations: ['Queue', 'Backlog'], rows: () => [saved], providerId: String
    }));
    const {sources} = open.mock.calls[0][1] as any;
    return {sheet, sources, search: sources.igdb.creditSearch, request, developers, details, saved};
}

it('keeps namesakes separate, ignores published games and annotates real duplicates without details', async () => {
    const {search, sources, request, developers, details, saved} = await setup();
    expect(search.kind).toBe('game');
    const choices = await search.lookup('Stu');
    expect(developers).toHaveBeenCalledWith('Stu');
    expect(choices.map((c: any) => c.detail)).toEqual(['1 game developed · IGDB #12', '1 game developed · IGDB #13']);
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce([{id: 7, name: 'Game', platforms: [{name: 'PC'}], file: {}, path: '../', manual: true}]);
    const [row] = await search.titles(choices[0]);
    expect(request).toHaveBeenCalledExactlyOnceWith('games', expect.stringContaining('where id = (7); limit 100;'));
    expect(details).not.toHaveBeenCalled();
    expect(row).toMatchObject({existing: saved.file, localGame: saved, existingStatus: 'Queue'});
    for (const key of ['manual', 'path', 'file']) expect(row).not.toHaveProperty(key);
    expect(sources.igdb.item(row)).toMatchObject({meta: 'Developed by Studio · PC', metaShort: 'Developed by Studio', badge: 'Queue'});
});

it('retains the full count but queries only the first 100 IDs once', async () => {
    const {search, developers, request} = await setup();
    const developed = Array.from({length: 101}, (_, i) => i + 1);
    developers.mockResolvedValueOnce([{...studio, developed}]);
    const [choice] = await search.lookup('Studio');
    expect(choice.developed).toHaveLength(101);
    expect(choice.detail).toContain('101 games');
    request.mockResolvedValueOnce([]);
    expect(await search.titles(choice)).toEqual([]);
    expect(request).toHaveBeenCalledExactlyOnceWith('games', expect.stringContaining('where id = (' + developed.slice(0, 100).join(',') + '); limit 100;'));
});

it('rejects invented, cross-sheet and invalid choices before requesting games', async () => {
    const {search, developers, request} = await setup();
    const [choice] = await search.lookup('Studio');
    expect(Object.isFrozen(choice.developed)).toBe(true);
    await expect(search.titles({...choice, developed: [9]})).rejects.toThrow();
    await expect((await setup()).search.titles(choice)).rejects.toThrow();
    for (const invalid of [{id: -1}, {developed: [1.1]}, {developed: []}]) {
        developers.mockResolvedValueOnce([{...studio, ...invalid}]);
        await expect(search.lookup('Studio')).rejects.toThrow();
    }
    expect(request).not.toHaveBeenCalled();
});

it('rejects unrequested games, duplicate identities and malformed display fields', async () => {
    const {search, request} = await setup();
    const [choice] = await search.lookup('Studio');
    const game = {id: 7, name: 'Game'};
    for (const bad of [{id: 9}, {id: '7'}, {name: {}}, {platforms: [null]}, {genres: {}}, {cover: {image_id: '../x'}}, {total_rating: '1'}]) {
        request.mockResolvedValueOnce([{...game, ...bad}]);
        await expect(search.titles(choice)).rejects.toThrow();
    }
    request.mockResolvedValueOnce([game, game]);
    await expect(search.titles(choice)).rejects.toThrow();
});

it('surfaces provider failures without falling back to title search', async () => {
    const {search, developers, request} = await setup();
    developers.mockRejectedValueOnce(new Error('offline'));
    await expect(search.lookup('Studio')).rejects.toThrow('offline');
    const [choice] = await search.lookup('Studio');
    request.mockRejectedValueOnce(new Error('offline'));
    await expect(search.titles(choice)).rejects.toThrow('offline');
    expect(request).toHaveBeenCalledTimes(1);
});

it('only offers developer search on the regular IGDB source', async () => {
    const {sources} = await setup();
    for (const source of [sources.igdb.remote, sources.local, sources.coming, (await setup({target: 'preview'})).sources.igdb,
        (await fixture('game', true).open()).sources.igdb]) expect(source).not.toHaveProperty('creditSearch');
});

it('discards late results after the picker changes and skips requests after closure', async () => {
    const {sheet, search, request} = await setup();
    const [choice] = await search.lookup('Studio');
    request.mockImplementationOnce(async () => {
        sheet.picker = {};
        return [{id: 7, name: 'Game'}];
    });
    expect(await search.titles(choice)).toEqual([]);
    sheet.onClose();
    expect(await search.titles(choice)).toEqual([]);
    expect(request).toHaveBeenCalledTimes(1);
});

it('passes the picker revision check unchanged to the IGDB developer provider', async () => {
    const {search, developers} = await setup();
    const current = vi.fn(() => true);
    await search.lookup('Studio', current);
    expect(developers).toHaveBeenCalledExactlyOnceWith('Studio', current);
});
