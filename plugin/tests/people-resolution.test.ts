import type {App} from 'obsidian';
import {expect, it, vi} from 'vitest';
import {PeopleIndex} from '../src/people-history';

it('keeps the first successful author path while aggregating every book in vault order', () => {
    const books = ['Z', 'B', 'A'].map((name, i) => ({
        name: name + '.md', path: 'Library/Books/' + name + '.md',
        frontmatter: {
            Type: 'book', Author: [`[[${name}/Writer.md|Alias ${i}]]`, 'Unlinked'],
            Status: i === 1 ? 'Reading' : 'Completed', Rating: ['B', 'C', 'A'][i],
        },
    }));
    let firstAvailable = false;
    const getFirstLinkpathDest = vi.fn((target: string, from: string) =>
        target === 'Unlinked' || (!firstAvailable && from === books[0].path) ? null : {path: target + '.md'});
    const index = new PeopleIndex({
        vault: {getMarkdownFiles: () => books},
        metadataCache: {getFileCache: (file: unknown) => file, getFirstLinkpathDest},
    } as unknown as App);

    const history = index.of('WRITER', 'book');
    expect(history).toMatchObject({name: 'Alias 0', path: 'B/Writer.md', titles: books, seen: 2, grades: ['B', 'A']});
    expect(index.of('writer', 'book')).toBe(history);
    expect(index.of('unlinked', 'book')).toMatchObject({path: '', titles: books});
    expect(getFirstLinkpathDest.mock.calls).toEqual([
        ['Z/Writer', books[0].path], ['Unlinked', books[0].path],
        ['B/Writer', books[1].path], ['Unlinked', books[1].path],
        ['Unlinked', books[2].path],
    ]);

    firstAvailable = true;
    index.invalidate();
    getFirstLinkpathDest.mockClear();
    expect(index.of('writer', 'book')?.path).toBe('Z/Writer.md');
    expect(history?.path).toBe('B/Writer.md');
    expect(getFirstLinkpathDest).toHaveBeenCalledTimes(4);
});

it('resolves the same key separately for directors and series creators', () => {
    const movie = {name: 'Film.md', path: 'Library/Movies/Film.md', frontmatter: {Type: 'movie', Director: 'Pat', Status: 'Completed'}};
    const show = {name: 'Show.md', path: 'Library/TV/Show.md', frontmatter: {Type: 'tv', Series: true, 'Created By': 'Pat'}};
    const index = new PeopleIndex({
        vault: {getMarkdownFiles: () => [movie, show]},
        metadataCache: {
            getFileCache: (file: unknown) => file,
            getFirstLinkpathDest: (_target: string, from: string) => ({path: from === movie.path ? 'Directors/Pat.md' : 'Creators/Pat.md'}),
        },
    } as unknown as App);
    expect(index.of('pat', 'movie')).toMatchObject({path: 'Directors/Pat.md', titles: [movie], seen: 1});
    expect(index.of('pat', 'tv')).toMatchObject({path: 'Creators/Pat.md', titles: [show], seen: 0});
});
