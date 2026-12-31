import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom, Notice, TFolder} from './obsidian-mock';
import {EditorSurfaces} from '../src/editor-surfaces';
import {DEFAULT_SETTINGS} from '../src/settings';
import {parseLibraryProtocol} from '../src/library-protocol';
import {preparePlaylistLink} from '../src/playlist-link';
import {hubMarkdown} from '../src/hub-markdown';
import {hubSectionForKey, type HubKey} from '../src/hub-sections';
import {LEGACY_MEDIA_FOLDERS, type MediaFolderRevision} from '../src/media-folders';
import * as native from '../src/native-hub-actions';

beforeEach(() => {installObsidianDom(); Notice.shown.length = 0;});
afterEach(() => {document.body.replaceChildren();});

const keys = ['movie', 'tv', 'book', 'game'] as const;
it.each(keys)('parses the explicit %s link and accepts only a matching vault', hub => {
    const input = 'obsidian://jack-library?do=new-playlist&hub=' + hub;
    const expected = {action: 'new-playlist', hub, prepareOnly: true};
    expect(parseLibraryProtocol(input)).toEqual(expected);
    expect(parseLibraryProtocol(input + '&vault=Test', 'Test')).toEqual(expected);
    expect(() => parseLibraryProtocol(input + '&vault=Wrong', 'Test')).toThrow('invalid deep link');
});

it.each(['', '&hub=game', '&file=Other.md', '&section=playlists', '&name=Favorites', '&unknown=1', '&hub=',
    '&hub=library', '&hub=TV', '&hub=%20movie', '&hub=movie%0A'])('rejects missing, duplicate, unknown and smuggled parameters: %s', suffix => {
    const input = suffix === '' || suffix.startsWith('&hub=') && suffix !== '&hub=game'
        ? 'obsidian://jack-library?do=new-playlist' + suffix
        : 'obsidian://jack-library?do=new-playlist&hub=movie' + suffix;
    expect(() => parseLibraryProtocol(input)).toThrow('invalid deep link');
});

function fixture(hub: HubKey = 'movie', customFolder?: string) {
    const h = createMockApp();
    const path = hubSectionForKey(hub, 'index')!.path, folder = customFolder ?? LEGACY_MEDIA_FOLDERS[hub];
    const source = hubMarkdown('Media', hub, []) + '\n## Playlists\n\n[+ New playlist](obsidian://jack-library?do=new-playlist&hub=' + hub + ')\n';
    const selected = new TFolder(folder);
    h.files.set(folder, selected);
    const file = h.addFile(path, source);
    const view = {file, getViewData: () => source};
    const leaf = {view};
    Object.assign(h.app.vault, {configDir: '.obsidian', getFolderByPath: (name: string) => h.files.get(name) instanceof TFolder ? h.files.get(name) : null});
    Object.assign(h.app.workspace, {getActiveViewOfType: () => view, getLeavesOfType: () => [leaf]});
    h.setActive(file);
    let revision: MediaFolderRevision = {revision: 1, selection: customFolder ? {version: 1, paths: {[hub]: customFolder}} : undefined};
    const bumpRevision = () => {revision = {...revision, revision: revision.revision + 1};};
    const session = {ready: true};
    const open = vi.spyOn(native, 'openNativeHubAction').mockImplementation(() => {});
    const handoff = vi.fn();
    const host = new EditorSurfaces(h.app, {} as never, {} as never, async () => session.ready, () => DEFAULT_SETTINGS);
    host.openNewPlaylist = (key, active) => preparePlaylistLink(h.app, key, () => revision, () => session.ready && active(), handoff);
    const dispatch = (key: string = hub, extra: Record<string, string> = {}) => host.dispatch({do: 'new-playlist', hub: key, ...extra}, () => 'Test');
    return {...h, host, file, path, folder, selected, source, view, bumpRevision, session, open, handoff, dispatch};
}
it.each(keys)('dispatches only a prepare dialog, passing the captured %s destination and existing handoff', async hub => {
    const h = fixture(hub);
    await h.dispatch(hub, {vault: 'Test'});
    expect(h.open).toHaveBeenCalledExactlyOnceWith('playlist', expect.objectContaining({file: h.file, path: h.path, medium: hub, openCreatedPlaylist: h.handoff}));
    const [, context] = h.open.mock.calls[0]!;
    expect(context.destination?.parent).toBe(h.selected);
    expect(context.active()).toBe(true);
    expect(context.session()).toBe(true);
    expect(h.writes).toEqual([]);
    expect(h.texts.get(h.path)).toBe(h.source);
    h.host.unload();
    expect(context.active()).toBe(false);
    expect(context.session()).toBe(false);
});

it('uses the selected custom folder without treating it as a reserved index path', async () => {
    const h = fixture('movie', 'Collections/Cinema');
    await h.dispatch();
    const [, context] = h.open.mock.calls[0]!;
    expect(context.path).toBe('Library/Movies/Movies.md');
    expect(context.destination?.directory).toBe('Collections/Cinema/Playlists');
    expect(context.destination?.parent).toBe(h.selected);
    expect(h.writes).toEqual([]);
    h.host.unload();
});

it.each(['wrong hub', 'extra params', 'wrong vault', 'missing index', 'not active', 'not ready', 'missing folder', 'wrong saved type', 'unsaved source'] as const)('refuses %s without opening or writing', async why => {
    const h = fixture();
    if (why === 'missing index') h.files.delete(h.path);
    if (why === 'not active') h.setActive(null);
    if (why === 'not ready') h.session.ready = false;
    if (why === 'missing folder') h.files.delete(h.folder);
    if (why === 'wrong saved type') h.texts.set(h.path, hubMarkdown('Books', 'book', []));
    if (why === 'unsaved source') h.view.getViewData = () => '# My other note';
    await h.dispatch(why === 'wrong hub' ? 'tv' : 'movie',
        why === 'extra params' ? {name: 'Unsafe'} : why === 'wrong vault' ? {vault: 'Wrong'} : {});
    expect(h.open).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
    h.host.unload();
});

it.each(['replaced index', 'moved index', 'changed source', 'changed folder', 'folder replacement', 'closed page', 'unloaded'] as const)('rechecks %s after async saved-page reading', async why => {
    const h = fixture();
    let finish!: (value: string) => void;
    vi.spyOn(h.app.vault, 'read').mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
    const work = h.dispatch();
    expect(finish).toBeTypeOf('function');
    if (why === 'replaced index') h.addFile(h.path, h.source);
    if (why === 'moved index') h.file.path += '.old';
    if (why === 'changed source') h.view.getViewData = () => '# Something else';
    if (why === 'changed folder') h.bumpRevision();
    if (why === 'folder replacement') h.files.set(h.folder, new TFolder(h.folder));
    if (why === 'closed page') h.setActive(null);
    if (why === 'unloaded') h.host.unload();
    finish(h.source);
    await work;
    expect(h.open).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
    h.host.unload();
});

it.each(['selection', 'active note', 'active view', 'source bytes', 'open editor', 'runtime'] as const)('invalidates the prepared native confirmation on %s change', async why => {
    const h = fixture();
    await h.dispatch();
    const [, context] = h.open.mock.calls[0]!;
    expect(context.active()).toBe(true);
    if (why === 'selection') h.bumpRevision();
    if (why === 'active note') h.setActive(null);
    if (why === 'active view') h.view.file = h.addFile('Other.md', h.source);
    if (why === 'source bytes') h.file.stat.mtime++;
    if (why === 'open editor') h.view.getViewData = () => '# No longer this hub';
    if (why === 'runtime') h.session.ready = false;
    expect(context.active()).toBe(false);
    expect(h.writes).toEqual([]);
    h.host.unload();
});
