import {describe, expect, it, vi} from 'vitest';
import {HiddenStore} from '../src/hidden-store';
import {sortedHostHarness} from './sorted-host-harness';

function local(initial: Record<string, string[]> = {}) {
    let marks = initial;
    const write = vi.fn(async (next: typeof marks) => {marks = next;});
    return {store: new HiddenStore({read: () => marks, write}), write, read: () => marks};
}

describe('HiddenStore overlapping Undo notices', () => {
    it('refuses an older hide without writing or notifying and preserves unrelated notes on sequential Undo', async () => {
        const {store, write, read} = local(), changed = vi.fn();
        store.subscribe(changed);
        const first = await store.set('a', 'one', true);
        const second = await store.set('a', 'two', true);
        await store.set('b', 'other', true);
        await expect(first()).rejects.toThrow('newer changes');
        expect(write).toHaveBeenCalledTimes(3);
        expect(changed).toHaveBeenCalledTimes(3);
        expect(read()).toEqual({a: ['one', 'two'], b: ['other']});
        await second(); await first();
        expect(read()).toEqual({b: ['other']});
    });

    it('refuses an article choice after the note is renamed away and back', async () => {
        const {store, read} = local();
        const undo = await store.set('a', 'article', true);
        await store.rename('a', 'b'); await store.rename('b', 'a');
        await expect(undo()).rejects.toThrow('newer changes');
        expect(read()).toEqual({a: ['article']});
    });

    it('distinguishes repeated Follow states and unwinds in reverse order on disk', async () => {
        const h = sortedHostHarness({}), store = new HiddenStore(h.host), before = h.disk();
        const follow = await store.set('a', 'following', true);
        const unfollow = await store.set('a', 'following', false);
        const again = await store.set('a', 'following', true);
        await expect(follow()).rejects.toThrow('newer changes');
        expect(h.writes).toHaveLength(3);
        await again(); await unfollow(); await follow();
        expect(h.disk()).toBe(before);
    });

    it('keeps a shared history across update, setMany and set, including settlement after admission closes', async () => {
        const {store, read} = local();
        const first = await store.update('a', {one: true});
        const second = await store.set('a', 'one', false);
        let active = true;
        const third = await store.setMany(['a', 'b'], 'one', true, () => {if (!active) throw Error('closed');}, () => {});
        await expect(first.checkPersisted()).rejects.toThrow('newer changes');
        await expect(first.cancel()).rejects.toThrow('newer changes');
        active = false;
        await expect(third()).rejects.toThrow('closed');
        await third.cancel(); await second(); await first();
        expect(read()).toEqual({});
    });

    it('blocks an older Undo while a newer matching write is awaiting acknowledgement', async () => {
        const h = sortedHostHarness({}), store = new HiddenStore(h.host);
        const undo = await store.set('a', 'one', true);
        let release!: () => void;
        h.gate(2, new Promise<void>(resolve => {release = resolve;}));
        const saving = store.set('a', 'one', true);
        try {
            await vi.waitFor(() => expect(h.processes()).toBe(2));
            await expect(undo()).rejects.toThrow('newer changes');
        } finally {release();}
        const newest = await saving;
        await newest(); await undo();
        expect(h.memory()).toEqual({});
    });

    it('restores a rejected local publication and permits retry of the previous Undo', async () => {
        const {store, read, write} = local();
        const undo = await store.set('a', 'one', true);
        write.mockImplementationOnce(async next => {Object.assign(read(), next); throw Error('save failed');});
        await expect(store.set('a', 'two', true)).rejects.toThrow('save failed');
        expect(read()).toEqual({a: ['one']});
        await undo();
        expect(read()).toEqual({});
    });
});
