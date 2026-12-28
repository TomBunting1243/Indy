import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {JackLens} from '../src/lens';
import {api as schemas} from '../src/media-lens-schemas';
import {installObsidianDom} from './obsidian-mock';
import {fixture} from './playlist-add-script-fixture';

beforeEach(() => { installObsidianDom(); });
afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

async function open(playlist = false) {
    const f = fixture('book', playlist);
    const google = vi.fn().mockResolvedValue([]), openLibrary = vi.fn().mockResolvedValue({docs: []});
    const isbn = vi.fn().mockResolvedValue(null);
    Object.assign(f.tp.user, {
        JackLens, MediaLensSchemas: () => schemas,
        addProviders: () => ({googleBooks: {configured: async () => true, search: google}, openLibrary: {search: openLibrary, isbn}}),
    });
    const spec = await f.open(), source = spec.sources.search;
    const input = f.sheet.contentEl.createEl('input', {cls: 'jp-input'});
    const lookup = async (value: string) => {
        input.value = value;
        const lens = spec.Lens.parse(value, source.schema);
        expect(source.remote.key(lens)).toBeTruthy();
        const rows = await source.remote.fetch(lens);
        return {lens, rows};
    };
    return {spec, source, google, openLibrary, isbn, lookup};
}

it('offers Author only on the regular Book Add search source', async () => {
    const {source, spec} = await open();
    expect(source.creditSearch).toEqual({kind: 'book'});
    expect(source.remote.creditSearch).toBeUndefined();
    expect(spec.sources.local.creditSearch).toBeUndefined();
    expect((await open(true)).source.creditSearch).toBeUndefined();
});

it.each(['Ursula K. Le Guin', 'O’Connor, Mary "M." \\ Press', 'A" publisher:Other "B'])(
    'preserves one author value and existing refinements in a single request for %s', async name => {
        const {google, openLibrary, lookup} = await open();
        const volume = (id: string) => ({id, source: 'googleBooks', sourceUrl: 'https://books.google.com/books?id=' + id,
            volumeInfo: {title: 'Same title', authors: [name]}});
        google.mockResolvedValue([volume('B'), volume('A')]);
        const {lens, rows} = await lookup('publisher:"First Press" category:History author:' + JSON.stringify(name));
        expect(lens.text).toBe('');
        expect(lens.tokens).toMatchObject([{key: 'publisher'}, {key: 'category'}, {key: 'author', values: [name]}]);
        expect(google).toHaveBeenCalledExactlyOnceWith('inpublisher:"First Press" subject:"History" inauthor:' + JSON.stringify(name), {limit: 40});
        expect(openLibrary).not.toHaveBeenCalled();
        expect(rows.map((row: {googleBooksId: string}) => row.googleBooksId)).toEqual(['B', 'A']);
    });

it('keeps an author-only constraint on permitted fallback and preserves Open Library work identities', async () => {
    const {google, openLibrary, lookup} = await open();
    google.mockRejectedValue({provider: 'googleBooks', code: 'rate-limit', status: 429});
    const work = (key: string) => ({key, title: 'Work', author_name: ['Jane Doe'], isbn: ['9780140328721']});
    openLibrary.mockResolvedValue({docs: [work('/works/OL9W'), work('/works/OL2W')]});
    const {rows} = await lookup('author:"Jane Doe"');
    expect(google).toHaveBeenCalledExactlyOnceWith('inauthor:"Jane Doe"', {limit: 40});
    expect(openLibrary).toHaveBeenCalledExactlyOnceWith('author:"Jane Doe"', {limit: 60, projection: 'work'});
    expect(rows).toMatchObject([{key: '/works/OL9W', isbn: ''}, {key: '/works/OL2W', isbn: ''}]);
});

it('leaves ISBN lookup direct and offers manual creation only for a title, never for the author alone', async () => {
    const {source, google, openLibrary, isbn, lookup} = await open();
    await lookup('isbn:9780140328721');
    expect(isbn).toHaveBeenCalledExactlyOnceWith('9780140328721');
    expect(google).not.toHaveBeenCalled();
    const actions = async (query: string) => {
        const {lens} = await lookup(query);
        return source.empty({lens, total: 0, busy: false}).actions.map((item: {text: string}) => item.text);
    };
    expect(await actions('author:"Jane Doe"')).toEqual(['Search Open Library']);
    expect(await actions('Real Title')).toContain('Add without lookup…');
    expect(openLibrary).not.toHaveBeenCalled();
});
