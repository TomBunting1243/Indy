import {describe, expect, it, vi} from 'vitest';
import {pageGroups} from '../src/note-page-actions';

type Options = Parameters<typeof pageGroups>[0];

describe.each([{surface: 'Page actions', picker: true}, {surface: 'More', picker: false}])('$surface heading navigation', ({picker}) => {
    function groups(stills?: string, kind = 'movie', jump = vi.fn()) {
        const browse = vi.fn();
        const file = {} as Options['file'];
        const actions = {stills: browse} as unknown as Options['actions'];
        const rows = pageGroups({file, actions, kind, status: 'Queue', fm: {'IGDB ID': 18}, picker,
            gameScreenshots: true, stills, jump, current: () => true, reread: false, art: vi.fn()}).flat();
        return {rows, browse, file, jump};
    }

    it.each([['Stills', 'Jump to stills'], ['Screenshots', 'Jump to screenshots']])('jumps to the original %s heading', (heading, label) => {
        const {rows, browse, file, jump} = groups(heading);
        expect(rows.map(row => row.id)).toEqual(['poster', 'banner', ...(picker ? ['choose-stills'] : []), 'stills']);
        expect(rows.at(-1)).toMatchObject({label, icon: 'image'});
        rows.at(-1)!.run();
        expect(jump).toHaveBeenCalledExactlyOnceWith(heading);
        expect(browse).not.toHaveBeenCalled();
        if (picker) {
            expect(rows[2].label).toBe('Browse stills…');
            rows[2].run();
            expect(browse).toHaveBeenCalledExactlyOnceWith(file);
        }
    });

    it('adds no jump without a heading or for games', () => {
        expect(groups().rows.map(row => row.id)).toEqual(['poster', 'banner', ...(picker ? ['choose-stills'] : [])]);
        expect(groups('Screenshots', 'game').rows.map(row => row.label)).toEqual(['Change poster…', 'Choose screenshots…']);
    });
});
