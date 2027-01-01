import {afterEach, expect, it, vi} from 'vitest';
import bookHelpers from '../vendor/add-media/bookHelpers.js';
import {fixture, load} from './playlist-add-script-fixture';
import {installObsidianDom} from './obsidian-mock';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

it('keeps Book cover resource resolution and the empty fallback when its adapter fails', () => {
    const resource = vi.fn((path: string) => {
        if (path === 'Missing.jpg') throw new Error('Fixture adapter error');
        return 'app://fixture/' + path;
    });
    const helpers = bookHelpers({vault: {adapter: {getResourcePath: resource}}});
    expect(helpers.coverToSrc('')).toBe('');
    expect(helpers.coverToSrc('https://example.invalid/cover.jpg')).toBe('https://example.invalid/cover.jpg');
    expect(helpers.coverToSrc('/Attachments/Cover.jpg')).toBe('app://fixture/Attachments/Cover.jpg');
    expect(helpers.coverToSrc('/Missing.jpg')).toBe('');
    expect(resource.mock.calls).toEqual([['Attachments/Cover.jpg'], ['Missing.jpg']]);
});

it.each(['scope throw', 'saved state rejection'] as const)('keeps the outer Game Add failure Notice for %s without offering a writer', async mode => {
    installObsidianDom();
    const f = fixture('game', true);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ready = vi.spyOn(f.services.saved, 'ready');
    if (mode === 'saved state rejection') ready.mockRejectedValue(Error('Fixture saved state failure'));
    const open = mode === 'scope throw' ? () => {throw Error('Fixture scope failure');} : undefined;
    const count = f.tp.obsidian.Notice.shown.length;
    expect(await load('gameAddLens')(f.tp, {playlist: f.handoff}, open)).toBeNull();
    expect(f.tp.obsidian.Notice.shown.slice(count)).toEqual([{message: 'Couldn’t open Add game. Check the Games folder in Indy settings.', duration: undefined}]);
    expect(errors.mock.calls).toEqual([['Library: Add game failed']]);
    expect(f.jobs).toHaveLength(0);
    expect(f.plugin.productionAdd).not.toHaveBeenCalled();
    expect(f.add).not.toHaveBeenCalled();
    expect(ready).toHaveBeenCalledTimes(mode === 'saved state rejection' ? 1 : 0);
});

it('reads the actual Movie Setting and SettingGroup bindings, never the three unused constructors', async () => {
    installObsidianDom();
    const f = fixture('movie', true);
    const setting = vi.fn(() => class Setting {});
    const group = vi.fn(() => class SettingGroup {});
    Object.defineProperty(f.tp.obsidian, 'Setting', {get: setting});
    Object.defineProperty(f.tp.obsidian, 'SettingGroup', {get: group});
    const unused = ['DropdownComponent', 'ToggleComponent', 'TextAreaComponent'].map(key => {
        const get = vi.fn(() => class Unused {});
        Object.defineProperty(f.tp.obsidian, key, {get});
        return get;
    });
    const spec = await f.open();
    expect(spec.id).toBe('movie-add');
    expect(setting).toHaveBeenCalledOnce();
    expect(group).toHaveBeenCalledOnce();
    for (const get of unused) expect(get).not.toHaveBeenCalled();
    f.sheet.close();
});
