import {describe, expect, it, vi} from 'vitest';
import {NativeSettingsRowOwner, type SettingsRenderGeneration} from '../src/native-settings-row-owner';

type Chunk = {name: string};
type Id = 'a' | 'b';
const loaded = {name: 'settings'};
function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<T>((res, rej) => {resolve = res; reject = rej;});
    return {promise, resolve, reject};
}
const flush = async () => {await Promise.resolve(); await Promise.resolve(); await Promise.resolve();};
function fixture(hot: Chunk | null = null) {
    const request = deferred<Chunk>();
    const read = vi.fn(() => hot);
    const load = vi.fn(() => request.promise);
    const failedCleanup = vi.fn();
    const retired = vi.fn();
    const owner = new NativeSettingsRowOwner<Chunk, Id>(read, load, failedCleanup, retired);
    return {owner, request, read, load, failedCleanup, retired};
}
function row() {
    const release = vi.fn();
    const render = vi.fn((_chunk: Chunk, _current: () => boolean, _generation: SettingsRenderGeneration) => release);
    return {release, render, ownsSlot: vi.fn(() => true), unavailable: vi.fn()};
}

describe('native settings row ownership (not yet installed as PluginSettingTab)', () => {
    it('indexing cycles are inert and one rendered cold cycle shares one load', async () => {
        const {owner, request, read, load, retired} = fixture();
        const token = owner.definitionCycle();
        owner.definitionCycle(); // indexing can ask for metadata while an earlier cycle is rendered later
        expect(read).not.toHaveBeenCalled();
        expect(load).not.toHaveBeenCalled();
        const a = row(), b = row();
        const cleanA = owner.mount(token, 'a', a);
        owner.mount(token, 'b', b);
        await flush();
        expect(load).toHaveBeenCalledOnce();
        request.resolve(loaded);
        await flush();
        expect(a.render).toHaveBeenCalledOnce();
        expect(b.render).toHaveBeenCalledOnce();
        expect(a.render.mock.calls[0][0]).toBe(loaded);
        const generation = a.render.mock.calls[0][2];
        expect(b.render.mock.calls[0][2]).toBe(generation);
        expect(a.render.mock.calls[0][1]()).toBe(true);
        owner.definitionCycle(); // constructing a new index does not tear down current UI
        expect(a.release).not.toHaveBeenCalled();
        cleanA(); cleanA();
        expect(a.release).toHaveBeenCalledOnce();
        expect(a.render.mock.calls[0][1]()).toBe(false);
        expect(b.render.mock.calls[0][1]()).toBe(true);
        owner.hide();
        expect(b.release).toHaveBeenCalledOnce();
        expect(retired).toHaveBeenCalledExactlyOnceWith(generation);
    });

    it('does not load a chunk after teardown before the cold request starts', async () => {
        const {owner, load} = fixture();
        const a = row();
        owner.mount(owner.definitionCycle(), 'a', a)();
        await flush();
        expect(load).not.toHaveBeenCalled();
        expect(a.render).not.toHaveBeenCalled();
        expect(a.unavailable).not.toHaveBeenCalled();
    });

    it('reuses hot chunk synchronously while rejecting stale row cleanup/presentation', () => {
        const {owner, load} = fixture(loaded);
        const first = owner.definitionCycle(), second = owner.definitionCycle();
        const a = row(), b = row(), late = row(), duplicate = row();
        const oldCleanup = owner.mount(first, 'a', a);
        const newCleanup = owner.mount(second, 'a', b);
        expect(a.release).toHaveBeenCalledOnce();
        owner.mount(first, 'b', late);
        expect(late.render).not.toHaveBeenCalled();
        owner.mount(second, 'a', duplicate);
        expect(b.release).toHaveBeenCalledOnce();
        oldCleanup(); newCleanup();
        expect(duplicate.release).not.toHaveBeenCalled();
        expect(load).not.toHaveBeenCalled();
        owner.hide();
        expect(duplicate.release).toHaveBeenCalledOnce();
    });

    it('does not let a detached host supersede live rows or a retired older generation return', () => {
        const {owner} = fixture(loaded);
        const earlier = owner.definitionCycle(), later = owner.definitionCycle();
        const live = row(), detached = row(), next = row(), stale = row();
        owner.mount(earlier, 'a', live);
        detached.ownsSlot.mockReturnValue(false);
        owner.mount(later, 'a', detached);
        expect(live.release).not.toHaveBeenCalled();
        owner.mount(later, 'a', next)();
        expect(live.release).toHaveBeenCalledOnce();
        owner.mount(earlier, 'a', stale);
        expect(stale.render).not.toHaveBeenCalled();
    });

    it('drops callbacks from a replaced or detached generation while leaving other rows alone', async () => {
        const {owner, request, load} = fixture();
        const first = row(), newer = row(), detached = row();
        owner.mount(owner.definitionCycle(), 'a', first);
        await flush();
        const next = owner.definitionCycle();
        owner.mount(next, 'a', newer);
        owner.mount(next, 'b', detached);
        detached.ownsSlot.mockReturnValue(false);
        await flush();
        request.resolve(loaded);
        await flush();
        expect(load).toHaveBeenCalledTimes(2);
        expect(first.render).not.toHaveBeenCalled();
        expect(detached.render).not.toHaveBeenCalled();
        expect(newer.render).toHaveBeenCalledOnce();
    });

    it('hides, reopens the same native definitions and never revives the first render', async () => {
        const {owner, request} = fixture();
        const token = owner.definitionCycle();
        const old = row(), fresh = row();
        owner.mount(token, 'a', old);
        await flush();
        owner.hide();
        owner.mount(token, 'a', fresh);
        await flush();
        request.resolve(loaded);
        await flush();
        expect(old.render).not.toHaveBeenCalled();
        expect(fresh.render).toHaveBeenCalledOnce();
        owner.dispose();
        const after = row(); owner.mount(owner.definitionCycle(), 'b', after);
        expect(fresh.release).toHaveBeenCalledOnce();
        expect(after.render).not.toHaveBeenCalled();
    });

    it('only reports a live failure and permits a new cycle to retry', async () => {
        const first = deferred<Chunk>(), second = deferred<Chunk>();
        const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        const owner = new NativeSettingsRowOwner<Chunk, Id>(() => null, load);
        const old = row(), live = row();
        const token = owner.definitionCycle();
        owner.mount(token, 'a', old)();
        owner.mount(owner.definitionCycle(), 'b', live);
        await flush();
        first.reject(Error('failed'));
        await flush();
        expect(old.unavailable).not.toHaveBeenCalled();
        expect(live.unavailable).toHaveBeenCalledOnce();
        const recovered = row();
        owner.mount(owner.definitionCycle(), 'a', recovered);
        await flush();
        second.resolve(loaded);
        await flush();
        expect(recovered.render).toHaveBeenCalledOnce();
    });

    it('retires shared session resources exactly once on last cleanup or hide, with a fresh generation on reopen', () => {
        const {owner, retired} = fixture(loaded);
        const token = owner.definitionCycle();
        const a = row(), b = row(), c = row();
        const releaseA = owner.mount(token, 'a', a), releaseB = owner.mount(token, 'b', b);
        const generation = a.render.mock.calls[0][2];
        releaseA();
        expect(retired).not.toHaveBeenCalled();
        releaseB(); releaseB(); owner.hide();
        expect(retired).toHaveBeenCalledExactlyOnceWith(generation);
        owner.mount(token, 'a', c);
        const newer = c.render.mock.calls[0][2];
        expect(newer).not.toBe(generation);
        owner.dispose();
        expect(retired.mock.calls).toEqual([[generation], [newer]]);
    });

    it('cleans a reentrant mount and continues retiring other rows after a throwing disposer', () => {
        const {owner, failedCleanup} = fixture(loaded);
        const token = owner.definitionCycle();
        const a = row(), b = row(), c = row();
        a.release.mockImplementation(() => {throw Error('cleanup');});
        owner.mount(token, 'a', a);
        owner.mount(token, 'b', b);
        owner.hide();
        expect(failedCleanup).toHaveBeenCalledOnce();
        expect(b.release).toHaveBeenCalledOnce();
        c.render.mockImplementation(() => {owner.hide(); return c.release;});
        owner.mount(token, 'a', c);
        expect(c.release).toHaveBeenCalledOnce();
    });
});
