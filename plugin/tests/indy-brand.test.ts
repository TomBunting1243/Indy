import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';
import {HOME_PATH, isHubContent} from '../src/hub-ownership';
import {hubMarkdown} from '../src/hub-markdown';
import {LEGACY_MEDIA_FOLDERS} from '../src/media-folders';
import {parseLibraryProtocol} from '../src/library-protocol';
import {MEDIA_LIBRARIES} from '../src/library-nav';
import {libraryBasesRegistrations, type BasesServices} from '../src/bases-views';

it('presents Indy under the unchanged Obsidian plugin identity', () => {
    const root = JSON.parse(readFileSync('../manifest.json', 'utf8'));
    const plugin = JSON.parse(readFileSync('manifest.json', 'utf8'));
    expect(root).toEqual(plugin);
    expect(plugin).toMatchObject({name: 'Indy', id: 'jack-library'});
    expect(MEDIA_LIBRARIES[0]).toMatchObject({id: 'open-library', name: 'Open Indy home', label: 'Indy', path: 'Library/Library.md'});
});

it('still opens legacy shortcuts and recognizes the existing Home note without moving files or changing code fences', () => {
    expect(HOME_PATH).toBe('Library/Library.md');
    expect(LEGACY_MEDIA_FOLDERS).toEqual({movie: 'Library/Movies', tv: 'Library/TV', book: 'Library/Books', game: 'Library/Video Games'});
    const note = '# Library\n\n```library\nview library-home\n```\n';
    expect(hubMarkdown('Library', undefined, [])).toBe(note);
    expect(isHubContent(HOME_PATH, note)).toBe(true);
    expect(parseLibraryProtocol('obsidian://jack-library?do=open&file=Library%2FLibrary.md')).toEqual({action: 'open', path: HOME_PATH, prepareOnly: true});
});

it('renames the Bases menu without introducing replacement types for existing Base files', () => {
    const bases = libraryBasesRegistrations({} as BasesServices);
    expect(bases.map(([id, view]) => [id, view.name])).toEqual([
        ['library-posters', 'Indy posters'], ['library-up-next', 'Indy up next'],
        ['library-timeline', 'Indy watch timeline'], ['library-chart', 'Indy chart'],
    ]);
});
