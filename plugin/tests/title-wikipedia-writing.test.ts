import {expect, it, vi} from 'vitest';
import {stockTemplate} from '../src/document-template';
import {appendReview} from '../src/review-order';
import type {TFile} from 'obsidian';
import {createMockApp} from './obsidian-mock';
import {compileMovieCustomization, readMovieWriting} from '../src/movie-custom-document';
import {defaultMovieCustomization} from '../src/movie-customization';
import {movieWritingSlot, movieWritingStamp} from '../src/movie-writing-marker';
import {keptSection, type WikiArticle} from '../src/title-wikipedia';
import type {TitleWikipediaDeps} from '../src/title-wikipedia-row';

const article: WikiArticle = {title:'Friday', url:'https://en.wikipedia.org/wiki/Friday', lead:'A film.', sections:[], fetched:'2026-12-26'};
const open = '<!-- folio-slot:' + movieWritingSlot + ' -->';
const seed = '\uFEFF---\r\nType: movie\r\nTitle: Friday\r\nStatus: Queue # keep\r\nTickets: 0\r\n---\r\n## Details\r\n\r\n| Property | Value |\r\n| --- | --- |\r\n| Runtime (minutes) | 99 |\r\n';
const note = (template:string) => compileMovieCustomization({...defaultMovieCustomization(), after:'details', template}, seed, undefined, false);
const keep = (text:string) => keptSection(text,article,'details');

it.each(['## Film club\n\nMy notes.', 'My notes.', 'My notes.\n\nFilm club\n---------'])('keeps Wikipedia before the complete Movie writing block for %s', template => {
    const original = note(template);
    for (const before of [original, original.replace('My notes.', 'My text.  \r\nMore.')]) {
        const at = before.indexOf(open);
        expect(at).toBeGreaterThan(0);
        const after = keep(before);
        expect(after.startsWith(before.slice(0,at) + '## Wikipedia\r\n')).toBe(true);
        expect(after.endsWith(before.slice(at))).toBe(true);
        if (before === original) expect(readMovieWriting(after)).toBe(readMovieWriting(before));
        else expect(() => readMovieWriting(after)).toThrow(/writing/u);
    }
});

it('refuses incomplete, hidden or forged writing boundaries and a Details anchor inside the writing', () => {
    const before = note('## Film club\n\nMy notes.');
    for (const broken of [
        before.replace(open,''),
        before.replace(open,'<div>\r\n\r\n' + open) + '\r\n</div>',
        before.replace(open,'> ' + open),
        before.replace(movieWritingStamp,'<!-- changed:'),
        before + '\n' + open + '\n',
        before + '\n' + movieWritingStamp + '0123456789abcdef -->\n',
        before + '\n' + before.slice(before.indexOf(open)),
        before.replace('## Details', '## Data').replace('## Film club', '## Details'),
    ]) expect(() => keep(broken)).toThrow(/Wikipedia/u);
});

it('keeps the original heading boundary in an ordinary note', () => {
    expect(keep(seed + '\r\n## Next\r\nText')).toContain('99 |\r\n\r\n## Wikipedia\r\n');
    const example = seed + '\r\n~~~\r\n<!-- folio-slot:example -->\r\n~~~\r\n';
    expect(keep(example).startsWith(example + '\r\n## Wikipedia')).toBe(true);
});

it('saves and undoes the exact note through the Keep writer', async () => {
    vi.stubGlobal('indexedDB',undefined);
    try {
        const {keepArticle} = await import('../src/title-wikipedia-view');
        const h = createMockApp(), path = 'Library/Movies/Friday.md', before = note('## Film club\n\nMy notes.');
        const file = h.addFile(path,before) as unknown as TFile;
        const deps = {app:h.app, kindOf:() => 'movie'} as unknown as TitleWikipediaDeps;
        const undo = await keepArticle(file,deps,article);
        expect(readMovieWriting(h.texts.get(path)!)).toBe(readMovieWriting(before));
        await undo();
        expect(h.texts.get(path)).toBe(before);
        expect(h.writes.map(w => w.operation)).toEqual(['process','process']);

        const broken = before.replace(open,'');
        h.texts.set(path,broken);
        await expect(keepArticle(file,deps,article)).rejects.toThrow(/Wikipedia/u);
        expect(h.writes).toHaveLength(2);
        expect(h.texts.get(path)).toBe(broken);

        h.texts.set(path,before);
        const laterUndo = await keepArticle(file,deps,article);
        const later = h.texts.get(path)!.replace('My notes.', 'A later edit.');
        h.texts.set(path,later);
        await expect(laterUndo()).rejects.toThrow(/changed/u);
        expect(h.texts.get(path)).toBe(later);
        expect(h.writes).toHaveLength(3);
    } finally {vi.unstubAllGlobals();}
});

it.each(['prose','identifier','fenced example'])('leaves a Book with a Movie marker in %s alone outside the Wikipedia insertion', mode => {
    const movie = note('## Film club\n\nMy notes.');
    const example = mode === 'prose' ? 'See library-movie-writing.' : mode === 'identifier' ? movieWritingSlot
        : '~~~markdown\n' + movie.slice(movie.indexOf(open)).replace(/\r\n/gu, '\n') + '\n~~~';
    const book = '---\nType: book\n---\n## Details\n\nEdition one.\n\n';
    const notes = '## Notes\n\n' + example;
    expect(keep(book + notes)).toBe(keep(book) + notes);
});

it('ignores a protected example alongside a real Movie slot but refuses an orphaned stamp', () => {
    const before = note('## Film club\n\nMy notes.');
    const example = '\n~~~markdown\n' + before.slice(before.indexOf(open)) + '\n~~~';
    expect(keep(before + example)).toBe(keep(before) + example);
    expect(() => keep(seed + '\r\n' + movieWritingStamp + '0123456789abcdef -->\r\n')).toThrow(/Wikipedia/u);
});

it.each(['summary','review','notes',''])('keeps the following Review editable when writing follows %s', after => {
    const layout = stockTemplate('movie').replace('{{ block:review }}\n\n','')
        .replace('{{ block:details }}','{{ block:details }}\n\n{{ block:review }}');
    const before = compileMovieCustomization({...defaultMovieCustomization(),after:after || 'summary',
        template:after ? 'Film club.' : ''}, seed, layout, false);
    const editable = appendReview(before, 'An evening.');
    const result = keep(editable);
    expect(appendReview(result, 'Another night.')).toContain('Another night.');
    expect(result.indexOf('## Wikipedia')).toBeLessThan(result.indexOf('<!-- folio-slot:review -->'));
    expect(result.endsWith(editable.slice(editable.indexOf('<!-- folio-slot:review -->')))).toBe(true);
    if(after)expect(readMovieWriting(result)).toBe('Film club.');
});
