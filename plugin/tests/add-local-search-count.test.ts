import {afterEach, expect, it, vi} from 'vitest';
import {fixture, load} from './playlist-add-script-fixture';
import {installObsidianDom} from './obsidian-mock';

afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

it.each([
    ['gameAddLens', 'game'],
    ['bookAddLens', 'book'],
    ['scopedTvAddLens', 'show'],
] as const)('%s uses the local count and singular only for one result', async (script, noun) => {
    installObsidianDom();
    for (const count of [0, 1, 2, 1234]) {
        const {tp} = fixture(noun === 'book' ? 'book' : 'game', false);
        const picker = tp.user.JackPicker();
        tp.user.JackPicker = () => picker;
        const open = vi.spyOn(picker, 'openSheet');
        const rows = vi.fn(() => Array.from({length: count}, (_, i) => ({file: {path: i + '.md'}})));
        const scope = () => ({check() {}, destinations: ['Queue', 'Backlog', 'Index'], rows});
        await load(script)(tp, {}, scope, {});
        const spec = open.mock.calls[0][1] as {sources: {local: {placeholder(): string}}};
        const {placeholder} = spec.sources.local;
        rows.mockClear();
        const expected = 'Search ' + count.toLocaleString() + ' ' + noun + (count === 1 ? '' : 's');
        expect(placeholder()).toBe(expected);
        expect(placeholder()).toBe(expected);
        expect(rows).toHaveBeenCalledTimes(noun === 'show' ? 2 : 1);
    }
});
