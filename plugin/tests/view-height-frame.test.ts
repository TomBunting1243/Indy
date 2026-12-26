import {expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {BlockHeights, blockHeightKey, ViewHost, type ViewRunner} from '../src/view-shim';

async function startView() {
    const frames: FrameRequestCallback[] = [];
    const disconnect = vi.fn();
    const owner = {
        requestAnimationFrame: (fn: FrameRequestCallback) => frames.push(fn) - 1,
        cancelAnimationFrame: vi.fn(),
        setTimeout: vi.fn(() => 42),
        clearTimeout: vi.fn(),
        ResizeObserver: class {
            observe() {}
            disconnect = disconnect;
        }
    };
    const measure = vi.fn(() => ({height: 180}));
    let reserved = false;
    const el = {
        ownerDocument: {defaultView: owner},
        contains: () => false,
        empty() {},
        setAttribute() {},
        setCssProps() {},
        addClass() { reserved = true; },
        removeClass() { reserved = false; },
        createDiv: () => ({getBoundingClientRect: measure})
    };
    const save = vi.fn();
    const key = blockHeightKey('test.md', 'fixture', {});
    const heights = new BlockHeights({load: () => ({[key]: 400}), save});
    const runner = {run: async () => true} as unknown as ViewRunner;
    const host = new ViewHost(el as unknown as HTMLElement, runner, {path: 'test.md'} as TFile,
        'fixture', {}, undefined, undefined, heights);
    host.load();
    await Promise.resolve();
    expect(frames).toHaveLength(1);
    expect(reserved).toBe(true);
    return {host, owner, frames, measure, save, key, disconnect, reserved: () => reserved};
}

it('cancels frame zero on its owner window and ignores late delivery after unload', async () => {
    const {host, owner, frames, measure, save, disconnect, reserved} = await startView();
    host.unload();
    expect(owner.cancelAnimationFrame).toHaveBeenCalledWith(0);
    expect(owner.clearTimeout).toHaveBeenCalledWith(42);
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(reserved()).toBe(false);
    frames[0](0);
    expect(measure).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
});

it('keeps the replacement reservation until its own frame and persists only the live height', async () => {
    const {host, owner, frames, measure, save, key, disconnect, reserved} = await startView();
    await host.paint();
    expect(frames).toHaveLength(2);
    frames[0](0);
    expect(measure).not.toHaveBeenCalled();
    expect(reserved()).toBe(true);
    expect(save).not.toHaveBeenCalled();
    frames[1](1);
    expect(measure).toHaveBeenCalledTimes(1);
    expect(reserved()).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({[key]: 180});
    host.unload();
    expect(owner.cancelAnimationFrame.mock.calls).toEqual([[0]]);
    expect(disconnect).toHaveBeenCalledTimes(2);
    expect(owner.clearTimeout).toHaveBeenCalledTimes(2);
});
