import {afterEach, expect, it, vi} from 'vitest';
import {JackLens} from '../src/lens';
import {MediaLensSchemas} from '../src/media-lens-schemas';
import {fixture, load} from './playlist-add-script-fixture';
import {installObsidianDom} from './obsidian-mock';

afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

const choice = {id: 7, name: 'A. Reed', detail: 'Acting'};
const score = {vote_count: 40, vote_average: 8};
const credits = {
    cast: [{media_type: 'movie', id: 3, title: 'North', ...score}, {media_type: 'tv', id: 3, name: 'South', ...score}],
    crew: [],
};

async function open(kind: 'movie' | 'tv', options = {}) {
    installObsidianDom();
    const f = fixture('movie', false);
    const picker = f.tp.user.JackPicker();
    const spy = vi.spyOn(picker, 'openSheet');
    f.tp.user.JackPicker = () => picker;
    f.tp.user.JackLens = () => JackLens;
    f.tp.user.MediaLensSchemas = MediaLensSchemas;
    const local = {file: {path: 'Title.md'}, frontmatter: {tmdb_id: 3, Status: 'Queue'}, status: 'Queue'};
    f.tp.user.MovieLibraryUtils = () => ({buildMovieLibraryIndex: () => ({entries: [local]})});
    const check = vi.fn();
    const scope = () => ({check, rows: () => [local], files: () => [local.file], providerIds: () => [3],
        movieProviderMatcher: ([entry]: {row: typeof local; ids: number[]}[]) =>
            ({id}: {id: number}) => entry.ids.includes(id) ? {kind: 'match', row: entry.row} : {kind: 'none'}});
    const searchPeople = vi.fn(async () => [{id: 6, name: choice.name}, {...choice, known_for_department: 'Acting'}]);
    const person = vi.fn(async () => ({...choice, combined_credits: credits}));
    const providers = f.tp.user.addProviders();
    Object.assign(providers.tmdb, {searchPeople, person});
    const read = f.tp.user.addProviders = vi.fn(() => providers);
    await load(kind === 'movie' ? 'movieAddLens' : 'scopedTvAddLens')(f.tp, options, scope, {});
    expect(spy).toHaveBeenCalledOnce();
    const {sources, secondary} = spy.mock.calls[0][1] as Record<string, any>;
    return {...f, sources, secondary, searchPeople, person, read, check};
}

for (const kind of ['movie', 'tv'] as const) {
    it(kind + ' looks up the chosen person once and uses ordinary duplicate markers and captions', async () => {
        const f = await open(kind);
        const {tmdb, local, coming} = f.sources;
        expect(f.read).not.toHaveBeenCalled();
        for (const other of [local, coming, tmdb.remote]) expect(other).not.toHaveProperty('creditSearch');
        const search = tmdb.creditSearch;
        expect(search.kind).toBe(kind);
        f.sheet.step = {};
        const people = await search.lookup(choice.name);
        f.sheet.step = null;
        expect(f.searchPeople).toHaveBeenCalledWith(choice.name);
        expect(people[1]).toEqual(choice);
        expect(f.person).not.toHaveBeenCalled();
        const rows = await search.titles(people[1]);
        expect(f.person).toHaveBeenCalledExactlyOnceWith(7);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({id: 3, existingStatus: 'Queue'});
        const label = kind === 'movie' ? 'Starring A. Reed' : 'Cast · A. Reed';
        expect(tmdb.item(rows[0])).toMatchObject({title: kind === 'movie' ? 'North' : 'South',
            meta: label + (kind === 'movie' ? ' · TMDB 8.0' : ' · ★ 8.0'), metaShort: label, badge: 'Queue'});
        expect(f.request).not.toHaveBeenCalled();
        expect(f.details).not.toHaveBeenCalled();
        expect(f.jobs).toHaveLength(0);
    });

    it(kind + ' propagates failures, refuses wrong IDs and rechecks scope after a reply', async () => {
        const f = await open(kind);
        const search = f.sources.tmdb.creditSearch;
        f.searchPeople.mockRejectedValueOnce(new Error('offline'));
        await expect(search.lookup(choice.name)).rejects.toThrow('offline');
        f.person.mockResolvedValueOnce({...choice, id: 6, combined_credits: credits});
        await expect(search.titles(choice)).rejects.toThrow();
        f.person.mockImplementationOnce(async () => {
            f.check.mockImplementation(() => {throw new Error('stale');});
            return {...choice, combined_credits: credits};
        });
        await expect(search.titles(choice)).rejects.toThrow('stale');
        await expect(search.lookup(choice.name)).rejects.toThrow('stale');
        expect(f.searchPeople).toHaveBeenCalledOnce();
        expect(f.request).not.toHaveBeenCalled();
    });

    it(kind + ' rejects a closed sheet and a missing service without fallback', async () => {
        const f = await open(kind);
        const search = f.sources.tmdb.creditSearch;
        f.read.mockReturnValueOnce(undefined);
        await expect(search.lookup(choice.name)).rejects.toThrow('unavailable');
        f.sheet.modalEl.remove();
        await expect(search.titles(choice)).rejects.toThrow('closed');
        expect(f.read).toHaveBeenCalledOnce();
        expect(f.request).not.toHaveBeenCalled();
    });

    it(kind + ' leaves batch mode alone', async () => {
        expect((await open(kind, {enableBulkSelection: true})).sources.tmdb).not.toHaveProperty('creditSearch');
    });
}

it('restores Movie manual entry when late person matches replace the empty title actions', async () => {
    const {sources, secondary} = await open('movie');
    const current = {source: 'tmdb', selectedRows: () => [], picker: {hasCreditMatches: false}};
    const empty = sources.tmdb.empty({lens: {text: choice.name, tokens: []}});
    expect(empty.actions).toContainEqual(expect.objectContaining({text: 'Add without lookup…'}));
    expect(secondary(current)).toBeNull();
    current.picker.hasCreditMatches = true;
    expect(secondary(current)).toMatchObject({text: 'Add without lookup', enabled: true});
    current.source = 'local';
    expect(secondary(current)).toBeNull();
});
