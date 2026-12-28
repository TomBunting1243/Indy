import {expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {Thumbnails} from '../src/thumbnails';
import * as mock from './obsidian-mock';

const turn = () => new Promise<void>(resolve => setImmediate(resolve));
const remote = (i: number) => `https://image.tmdb.org/t/p/w342/${i}.jpg`;

function fixture() {
    const {app, addFile} = mock.createMockApp();
    const starts: string[] = [], releases: Array<() => void> = [];
    // Hold each worker at the read, then fail one read at a time to free a slot.
    function hold(name: string) {
        starts.push(name);
        return new Promise<never>((_, reject) => releases.push(() => reject(new Error('offline'))));
    }
    vi.spyOn(mock, 'requestUrl').mockImplementation(request => {
        const response = hold(typeof request === 'string' ? request : request.url);
        return Object.assign(response, {arrayBuffer: response, json: response, text: response});
    });
    app.vault.readBinary = file => hold(file.path);
    const thumbs = new Thumbnails(app, {
        createImageBitmap: vi.fn(), OffscreenCanvas: class {},
        indexedDB: {open() {throw new Error('no cache');}}, setTimeout: vi.fn(),
    } as unknown as Window);
    const local = (name: string) => addFile(name, '') as unknown as TFile;
    const release = async () => {releases.shift()!(); await turn();};
    return {thumbs, local, starts, release};
}

it('gives a queued local cover the next slot, then alternates while both kinds wait', async () => {
    const {thumbs, local, starts, release} = fixture();
    const jobs = [0, 1, 2, 3, 4].map(i => thumbs.get(remote(i), 240));
    const a = local('a.jpg');
    jobs.push(thumbs.get(a, 240), thumbs.get(local('b.jpg'), 240));
    await turn();
    expect(starts).toEqual([remote(0), remote(1)]);
    expect(thumbs.get(a, 240)).toBe(jobs[5]);
    await release();
    expect(starts[2]).toBe(a.path);
    jobs.push(thumbs.get(local('c.jpg'), 240));
    await turn();
    for (const name of [remote(2), 'b.jpg', remote(3), 'c.jpg', remote(4)]) {
        await release();
        expect(starts.at(-1)).toBe(name);
    }
    await release();
    await release();
    expect(await Promise.all(jobs)).toEqual(jobs.map(() => null));
    thumbs.dispose();
});

it('counts both kinds of waiting covers for remote admission and discards both queues on disposal', async () => {
    const {thumbs, local, starts, release} = fixture();
    const active = [thumbs.get(remote(0), 240), thumbs.get(remote(1), 240)];
    for (let i = 0; i < 9; i++) void thumbs.get(i < 5 ? remote(i + 2) : local(`${i}.jpg`), 240);
    await turn();
    await expect(thumbs.get(remote(10), 240)).resolves.toBeNull();
    thumbs.dispose();
    await release();
    await release();
    expect(await Promise.all(active)).toEqual([null, null]);
    expect(starts).toEqual([remote(0), remote(1)]);
});

it.each(['queued', 'late cache miss'])('settles %s local and remote covers on disposal while both workers are busy', async phase => {
    const {thumbs, local, starts, release} = fixture();
    const active = [thumbs.get(remote(0)), thumbs.get(remote(1))];
    await turn();
    expect(starts).toEqual([remote(0), remote(1)]);
    const waiting = [thumbs.get(local('waiting.jpg')), thumbs.get(remote(2))];
    // Without the extra turn the cache awaits resume only after disposal.
    if (phase === 'queued') await turn();
    thumbs.dispose();
    const settled = await Promise.all(waiting.map(job => Promise.race([job, turn().then(() => 'still waiting')])));
    await release();
    await release();
    expect(await Promise.all(active)).toEqual([null, null]);
    expect(starts).toEqual([remote(0), remote(1)]);
    expect(settled).toEqual([null, null]);
});
