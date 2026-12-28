import {Keymap, type App} from 'obsidian';
import {expect, vi} from 'vitest';

/** The host decides which modifier is primary and which pane to use. */
export function checkReadingLink(app: App, link: Element) {
    const leaf = vi.spyOn(app.workspace, 'getLeaf');
    const keymap = vi.spyOn(Keymap, 'isModEvent');
    const cases = [
        [{}, false],
        [{metaKey: true}, 'tab'],
        [{metaKey: true, altKey: true}, 'split'],
        [{metaKey: true, altKey: true, shiftKey: true}, 'window'],
        [{ctrlKey: true}, true],
    ] as const;
    try {
        for (const [modifiers, pane] of cases) {
            const event = new MouseEvent('click', {cancelable: true, bubbles: true, ...modifiers});
            keymap.mockReturnValueOnce(pane);
            link.dispatchEvent(event);
            expect(keymap.mock.lastCall?.[0]).toBe(event);
            expect(leaf).toHaveBeenLastCalledWith(pane);
        }
        expect(leaf).toHaveBeenCalledTimes(cases.length);
    } finally {
        keymap.mockRestore();
        leaf.mockRestore();
    }
}
