import {expect, it, vi} from 'vitest';
import {LibraryIndex} from '../src/lens-index';
import {createMockApp, TFolder} from './obsidian-mock';

function fixture() {
    const h = createMockApp();
    Object.assign(h.raw.metadataCache, {on: h.raw.vault.on, offref: h.raw.vault.offref});
    const index = new LibraryIndex(h.app, {autoStart: false});
    return {...h, index};
}

it('handles exact note events without walking folder entries and still removes nested descendants', async () => {
    const h = fixture();
    const notes = Array.from({length: 32}, (_, i) => h.addFile('Shows/' + i + '/Season.md', ''));
    await h.index.start();
    const folders = vi.spyOn(h.index['byFolder'], Symbol.iterator);
    const note = notes[0], old = note.path;
    h.files.delete(old);
    note.path = 'Shows/0/Season.txt';
    h.files.set(note.path, note);
    h.emit('rename', note, old);
    h.files.delete(notes[1].path);
    h.emit('delete', notes[1]);
    expect(h.index.indexedRecords().map(row => row.file)).toEqual(notes.slice(2));
    expect(folders).not.toHaveBeenCalled();
    for (const file of notes) h.files.delete(file.path);
    h.emit('delete', new TFolder('Shows'));
    expect(h.index.indexedRecords()).toEqual([]);
    h.index.dispose();
});

it('retains the live replacement on a delayed delete of an old handle', async () => {
    const h = fixture();
    const old = h.addFile('Shows/A.md', '');
    await h.index.start();
    const fresh = h.addFile(old.path, '');
    h.emit('create', fresh);
    h.emit('delete', old);
    expect(h.index.indexedRecords()[0]?.file).toBe(fresh);
    h.index.dispose();
});
