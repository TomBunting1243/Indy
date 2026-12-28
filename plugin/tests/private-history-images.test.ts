import {expect, it} from 'vitest';
import type {TFile} from 'obsidian';
import {createMockApp, TFolder} from './obsidian-mock';
import {captureMovieCreationScope} from '../src/media-folders';
import {openMovieFolderLog} from '../src/movie-folder-log';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {imageSection} from '../src/image-section';
import {historyPlacement} from '../src/history-placement';
import {movieWritingSlot, movieWritingStamp} from '../src/movie-writing-marker';
import {planMovieFolderLog} from '../src/movie-folder-log-plan';

const stamp = movieWritingStamp + '0123456789abcdef -->';
const front = '---\nType: movie\nStatus: Completed\nDate Completed: 2026-01-01\nRating: A\nTitle: Harbor\n---\n';
const table = '## Rewatches\n\n| Date | Grade | Notes |\n| --- | --- | --- |\n| 2026-01-01 | A | Mine |\n';
const writing = (text: string, edges = true) => [
    edges ? '<!-- folio-slot:' + movieWritingSlot + ' -->' : '', '', text, '', stamp, '',
    edges ? '<!-- /folio-slot:' + movieWritingSlot + ' -->' : '', ''
].join('\r\n');
const log = (body: string) => planMovieFolderLog(front + body, 'Library/Movies/Harbor.md', '2026-12-26')
    .render({date: '2026-12-26', rating: 'B+', viewingNotes: 'A new log.'});

it('never adopts a private watch table or a private generated placement after losing both comments', () => {
    expect(() => log(writing(table + '\n## Also private\n\nTail.', false))).toThrow(/writing|review/iu);
    for (const name of ['reading-log', 'history'] as const) {
        const fence = '```library\nview document-block {"block":"' + name + '"}\n```';
        expect(() => historyPlacement(writing(fence, false), name).replace(table)).toThrow(/writing|review/iu);
    }
});

it.each(['Stills', 'Screenshots'] as const)('refuses ambiguous private %s before preparing any attachments', title => {
    const text = '## ' + title + '\n\nKeep my image.\n\n## Also private\n\nTail.';
    for (const edges of [false, true]) expect(() => imageSection(writing(text, edges), title, '\n')).toThrow(/check/iu);
});

for (const first of [true, false]) {
    const own = writing('💬 My text.  \n\n## Also private\r\n\r\nTail.');
    const around = (real: string) => first ? own + '\n' + real : real + '\n' + own;
    it('logs only in the real table with mixed endings and personal writing ' + (first ? 'before' : 'after'), () => {
        const body = around(table), result = log(body);
        expect(result).toContain(own);
        expect(result).toContain('| 2026-12-26 | B+ | A new log. |\n| 2026-01-01 | A | Mine |');
        expect(result.slice(result.indexOf('---\n', 4) + 4).replace('| 2026-12-26 | B+ | A new log. |\n', '')).toBe(body);
    });
    it.each(['Stills', 'Screenshots'] as const)('targets the real %s slot with private writing ' + (first ? 'before' : 'after'), title => {
        const name = title.toLowerCase(), close = '<!-- /folio-slot:' + name + ' -->';
        const body = around('<!-- folio-slot:' + name + ' -->\n\n' + close + '\n');
        const result = imageSection(body, title, '\n')('![[new.jpg]]');
        expect(result).toBe(body.replace(close, '## ' + title + '\n\n![[new.jpg]]\n\n' + close));
    });
}

it('ignores a stamp in a fenced example and preserves its bytes', () => {
    const example = '~~~md\n' + stamp + '\n~~~\n\n';
    expect(log(example + table)).toContain(example);
    expect(imageSection(example, 'Stills', '\n')('![[still.jpg]]')).toBe(example + '## Stills\n\n![[still.jpg]]\n');
});

it('saves and undoes a watch exactly beside personal writing, then refuses damaged markers before a write', async () => {
    const h = createMockApp(), movie = 'Library/Screenings', folder = new TFolder(movie);
    h.files.set(movie, folder);
    const own = writing('My screening diary.  '), before = front + own + '\n' + table;
    const note = h.addFile(movie + '/Harbor.md', before);
    folder.children.push(note);
    Object.assign(h.app.vault, {
        configDir: '.obsidian', getFolderByPath: (path: string) => path === movie ? folder : null,
        readBinary: async (file: TFile) => new TextEncoder().encode(h.texts.get(file.path)).buffer
    });
    Object.assign(h.app.metadataCache, {getFileCache: (file: TFile) => ({frontmatter: splitMediaFrontmatter(h.texts.get(file.path)!).fm})});
    const scope = captureMovieCreationScope(h.app.vault, () => ({revision: 1, selection: {version: 1, paths: {movie}}}));
    const open = () => openMovieFolderLog(h.app, note as unknown as TFile, scope, () => true, '2026-12-26');
    const session = await open();
    const undo = await session.save({date: '2026-12-26', rating: 'B+', viewingNotes: 'New log.'});
    expect(h.texts.get(note.path)).toContain(own);
    expect(h.texts.get(note.path)).toContain('New log.');
    await undo();
    expect(h.texts.get(note.path)).toBe(before);
    expect(h.writes).toHaveLength(2);
    const damaged = front + writing(table + '\n## Also private\n\nTail.', false);
    h.texts.set(note.path, damaged);
    await expect(open()).rejects.toThrow(/writing|review/iu);
    expect(h.texts.get(note.path)).toBe(damaged);
    expect(h.writes).toHaveLength(2);
});
