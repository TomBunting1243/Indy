import {expect, it} from 'vitest';
import {captureHighlightNote, withHighlightNote} from '../src/highlight-note-transform';
import {filteredHighlights, highlightNotesIn} from '../src/highlights-model';
import {highlightsIn, keyOf} from '../src/slotbox-note';

it('keeps the imported source while searching only the reader’s words', () => {
    const text = [
        '## Highlights', '> Lighthouse [View Highlight](https://read.readwise.io/read/abc-12)',
        '', '**Note: Why return', 'after midnight?**', '', '## Review', '**Note: Outside**',
    ].join('\n');
    const sources = highlightsIn(text);
    const notes = highlightNotesIn(text, sources);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({line: 3, quote: 'Lighthouse', note: 'Why return\nafter midnight?'});
    expect(notes[0].highlight).toBe(sources[0]);
    expect(keyOf(sources[0])).toBe('abc-12');
    const entries = [{...notes[0], path: 'Sea.md', title: 'Sea', outlet: '', topic: '', date: '', book: true}];
    const search = (query: string) => filteredHighlights(entries, {query, year: '', outlet: '', topic: '', questions: true});
    expect(search('MIDNIGHT return')).toEqual(entries);
    expect(search('return lighthouse')).toEqual([]);
});

const book = [
    '## Highlights', '> Same passage', '', '**Note: First**', '',
    '> Same passage', '', '**Note: Second**', '', '## Review', 'Keep this.',
].join('\r\n');

it('edits only the selected occurrence of identical passages and preserves CRLF', () => {
    const second = captureHighlightNote(book, highlightsIn(book)[1], 7);
    expect(withHighlightNote(book, second, 'New\nthought')).toEqual({
        kind: 'saved', text: book.replace('Second', 'New\r\nthought'),
    });
    const removed = withHighlightNote(book, second, '');
    expect(removed).toEqual({kind: 'removed', text: book.replace('\r\n\r\n**Note: Second**', '')});
    const bare = captureHighlightNote(removed.text, highlightsIn(removed.text)[1], null);
    expect(withHighlightNote(removed.text, bare, 'Second')).toEqual({kind: 'added', text: book});
});

it.each(['> Same passage', 'Second', 'continuation'])('refuses a competing change to %s', part => {
    const before = book.replace('Second', 'Second\r\ncontinuation');
    const selection = captureHighlightNote(before, highlightsIn(before)[1], 7);
    const at = before.lastIndexOf(part);
    const newer = before.slice(0, at) + part + ' changed' + before.slice(at + part.length);
    let current = newer;
    expect(() => {current = withHighlightNote(current, selection, 'Draft').text;}).toThrow(/newer edits/u);
    expect(current).toBe(newer);
});
