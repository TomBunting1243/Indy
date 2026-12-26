import {expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {playlistSorts, type PlaylistState} from '../src/playlist-model';
import {createMockApp} from './obsidian-mock';

it('shares one numeric, base-sensitive collator across title and date ties per playlist sort', () => {
    const mock = createMockApp();
    const file = mock.addFile('Playlists/Series.md', '') as unknown as TFile;
    const titles = ['Part 10', 'The Part 2', 'PART 2', 'Part 1', 'Part 11'];
    const files = titles.map((_, i) => mock.addFile('Books/' + i + '.md', '') as unknown as TFile);
    const state: PlaylistState = {file, title: 'Series', verb: 'read', total: files.length, done: 0, next: null,
        minutesLeft: null, entries: files.map((member, rank) => ({file: member, rank, done: false}))};
    const read = vi.fn((member: TFile) => {
        const i = files.indexOf(member);
        return {frontmatter: {Title: titles[i], Year: i < 3 ? '2000' : undefined, Finished: i === 0 || i === 3 ? '2025-12-01' : undefined}};
    });
    Object.assign(mock.raw.metadataCache, {getFileCache: read});
    const NativeCollator = Intl.Collator;
    let constructions = 0;
    Intl.Collator = new Proxy(NativeCollator, {
        construct(target, args) {
            constructions++;
            return Reflect.construct(target, args);
        },
    });
    try {
        for (let pass = 1; pass <= 2; pass++) {
            const orders = playlistSorts(mock.app, state);
            expect(orders.az).toEqual([files[3], files[1], files[2], files[0], files[4]]);
            expect(orders.release).toEqual([files[1], files[2], files[0], files[3], files[4]]);
            expect(orders.verb).toEqual([files[3], files[0], files[1], files[2], files[4]]);
            expect(read).toHaveBeenCalledTimes(pass * files.length);
            expect(constructions).toBe(pass);
        }
    } finally {
        Intl.Collator = NativeCollator;
    }
});
