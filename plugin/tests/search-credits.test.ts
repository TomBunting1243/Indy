import {expect, it} from 'vitest';
import {lensFilters} from '../src/dashboard-media';
import {parse, prepare, run} from '../src/lens';
import {schema, type LibrarySchemaRow, type Medium} from '../src/media-lens-schemas';
import {searchCredits} from '../src/search-credits';

function matches(medium: Medium, row: LibrarySchemaRow, query: string) {
    const spec = schema(medium);
    return run([row], parse(query, spec), spec).items.length === 1;
}

it('keeps every movie credit, preserving list commas, linked aliases and roles without duplicates', () => {
    const row: LibrarySchemaRow = {
        director: 'Unused',
        frontmatter: {
            Director: '[[People/Fran]], [[People/Two|Lee, Jr.]]',
            Writer: ['Fran', 'FRAN', 'Pat, Sr.', '[[People/X|Casey]]'],
            Starring: ['One', 'Two', 'Three', 'Four', 'Five'],
            Producer: 'Excluded',
        },
        bodyCredits: [{role: 'Starring', name: 'Five'}, {role: 'Starring', name: 'Six'}, {role: 'Writer', name: 'Excluded'}],
    };
    expect(searchCredits('movie', row)).toEqual([
        {role: 'Director', name: 'Fran'}, {role: 'Director', name: 'Lee, Jr.'},
        {role: 'Writer', name: 'Fran'}, {role: 'Writer', name: 'Pat, Sr.'}, {role: 'Writer', name: 'Casey'},
        ...['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map(name => ({role: 'Starring', name})),
    ]);
    expect(searchCredits('movie', {director: 'Legacy'})).toEqual([{role: 'Director', name: 'Legacy'}]);
});

it('ignores missing and non-string credits, nested lists, placeholders and unrelated properties', () => {
    const frontmatter = {
        Director: 42, Writer: [true, null, {name: 'No'}, ['Nested'], '', '  ', 'n/a', 'Unknown', '[[x|N/A]]'],
        Starring: false, Author: {}, Developer: null, Publisher: 'Other', Network: 'Other', Franchise: 'Other',
    };
    for (const medium of ['movie', 'tv', 'book', 'game'] as const) {
        expect(searchCredits(medium, {frontmatter})).toEqual([]);
        expect(searchCredits(medium, {})).toEqual([]);
    }
});

it('combines movie title and credits in prepared text while preserving filters and facets', () => {
    const row: LibrarySchemaRow = {
        title: 'Night Train', frontmatter: {Director: 'Anne', Writer: 'Renée', Starring: 'Sol'},
        bodyCredits: [{role: 'Starring', name: 'Ash'}],
    };
    const spec = schema('movie');
    const result = run([row], parse('train renee ash by:Anne actor:Sol', spec), spec,
        {prepared: prepare([row], spec), facets: ['cast', 'director']});
    expect(result.items).toEqual([row]);
    expect(result.facets.cast.map(item => item.value)).toEqual(['Sol']);
    expect(result.facets.director.map(item => item.value)).toEqual(['Anne']);
    for (const query of ['train renee missing', 'dir:Renée', 'cast:Ash', 'with:Renée']) expect(matches('movie', row, query)).toBe(false);
    expect(spec.byName.has('writer')).toBe(false);
});

it('matches TV network, title, all stored roles and saved body names without extending creator filters', () => {
    const row: LibrarySchemaRow = {
        frontmatter: {Title: 'Blue', Network: 'ABC', 'Created By': 'Kim', Director: 'Jan', Writer: 'Max', Starring: 'Val'},
        bodyCredits: [{role: 'Director', name: 'Jan'}, {role: 'Writer', name: 'Eve'}, {role: 'Starring', name: 'Ray'},
            {role: 'Developer', name: 'Excluded'}],
    };
    expect(searchCredits('tv', row)).toEqual([
        {role: 'Created By', name: 'Kim'}, {role: 'Director', name: 'Jan'}, {role: 'Writer', name: 'Max'},
        {role: 'Starring', name: 'Val'}, {role: 'Writer', name: 'Eve'}, {role: 'Starring', name: 'Ray'},
    ]);
    expect(matches('tv', row, 'blue abc kim jan max val eve ray created:Kim')).toBe(true);
    expect(matches('tv', row, 'by:Eve')).toBe(false);
    for (const key of ['writer', 'director', 'cast']) expect(schema('tv').byName.has(key)).toBe(false);
});

it('keeps author fallback, franchise text and existing book and game aliases', () => {
    const book = {file: {basename: 'Snow'}, frontmatter: {Authors: ['[[People/Tom]]'], Writer: 'Other'}};
    expect(matches('book', book, 'snow tom writer:Tom')).toBe(true);
    expect(searchCredits('book', {...book, frontmatter: {...book.frontmatter, Author: 'Pat'}})).toEqual([{role: 'Author', name: 'Pat'}]);
    const game = {frontmatter: {Title: 'Dawn', Franchise: 'Horizon', Developer: '[[Studios/A|East]]', Publisher: 'Other'}};
    expect(matches('game', game, 'dawn horizon east studio:East')).toBe(true);
    expect(searchCredits('game', game)).toEqual([{role: 'Developer', name: 'East'}]);
});

it.each(['movie', 'tv'] as const)('exports null-safe %s stored credit checks per word in Bases', medium => {
    const {filters} = lensFilters(medium, {text: 'night train', tokens: []});
    for (const [index, word] of ['night', 'train'].entries()) {
        const group = JSON.stringify(filters.slice(-2)[index]);
        for (const field of ['Director', 'Writer', 'Starring']) {
            expect(group).toContain(JSON.stringify(`if(note.${field} != null, note.${field}.toString().lower().contains("${word}"), false)`));
        }
        expect(group).not.toContain('bodyCredits');
    }
});

it('keeps a scalar game studio with a comma intact for display and title plus credit search', () => {
    const game = {frontmatter: {Title: 'Night Sky', Developer: 'A, Inc.'}};
    expect(searchCredits('game', game)).toEqual([{role: 'Developer', name: 'A, Inc.'}]);
    expect(matches('game', game, 'Night Sky A, Inc.')).toBe(true);
    expect(searchCredits('game', {frontmatter: {Developer: ['A, Inc.', '[[Studios/B|B, Ltd.]]']}})).toEqual([
        {role: 'Developer', name: 'A, Inc.'}, {role: 'Developer', name: 'B, Ltd.'},
    ]);
});
