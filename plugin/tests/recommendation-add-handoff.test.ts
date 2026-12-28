import {beforeEach, expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {EditorSurfaces} from '../src/editor-surfaces';
import {DEFAULT_SETTINGS} from '../src/settings';

beforeEach(() => {installObsidianDom();});

function setup() {
    const {app, writes} = createMockApp();
    const entry = vi.fn(), ready = vi.fn(async () => true);
    const create = vi.fn(async () => ({app, user: {mediaAddLens: entry}}));
    const host = new EditorSurfaces(app, {} as never, {create} as never, ready, () => DEFAULT_SETTINGS);
    host.load();
    const hint = {medium: 'movie', provider: 'tmdb', id: 9587, current: vi.fn(() => true)} as const;
    return {host, hint, entry, ready, create, writes};
}

it.each(['movie', 'tv', 'game'] as const)('preserves editable search plus exact %s identity without paste or selection', async medium => {
    const {host, hint, entry, writes} = setup();
    const provider = medium === 'game' ? 'igdb' : 'tmdb';
    await host.openAdd(medium, 'Little Women', {...hint, medium, provider});
    expect(entry).toHaveBeenCalledExactlyOnceWith(expect.anything(), {medium, initialSearch: 'Little Women',
        initialRecommendation: {medium, provider, id: hint.id, current: expect.any(Function)}});
    const pending = entry.mock.calls[0][1].initialRecommendation;
    expect(pending.current()).toBe(true);
    host.unload();
    expect(pending.current()).toBe(false);
    expect(writes).toEqual([]);
});

it('leaves an ordinary title search unchanged', async () => {
    const {host, entry} = setup();
    await host.openMovieAdd('Little Women');
    expect(entry).toHaveBeenCalledExactlyOnceWith(expect.anything(), {medium: 'movie', initialSearch: 'Little Women'});
});

it.each(['ready', 'compat'])('refuses a retired recommendation while waiting for %s', async step => {
    const {host, hint, entry, ready, create} = setup();
    if (step === 'ready') ready.mockImplementationOnce(async () => {hint.current.mockReturnValue(false);return true;});
    else {
        const original = create.getMockImplementation()!;
        create.mockImplementationOnce(async () => {hint.current.mockReturnValue(false);return original();});
    }
    await host.openAdd('movie', 'Little Women', hint);
    expect(entry).not.toHaveBeenCalled();
});

it('rejects a malformed ID, provider or medium before dispatch', async () => {
    const {host, hint, entry} = setup();
    await host.openAdd('movie', 'Little Women', {...hint, id: -1});
    await host.openAdd('movie', 'Little Women', {...hint, id: 1.5});
    await host.openAdd('movie', 'Little Women', {...hint, provider: 'igdb'});
    await host.openAdd('tv', 'Little Women', hint);
    expect(entry).not.toHaveBeenCalled();
});
