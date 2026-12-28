import {afterEach, expect, it, vi} from 'vitest';
import type LibraryPlugin from '../src/main';
import {registerEditorAndCommands, type EditorContext} from '../src/plugin-editor';
import {createMockApp} from './obsidian-mock';

const open = vi.hoisted(() => vi.fn(() => vi.fn()));
vi.mock('../src/title-history', () => ({openTitleHistory: open}));

afterEach(() => {
    document.body.replaceChildren();
    open.mockClear();
});

function setup() {
    const mock = createMockApp();
    const file = mock.addFile('Books/Island.md', '');
    mock.setActive(mock.addFile('Books/Another.md', ''));
    let leaf = {view: {}};
    Object.assign(mock.raw.workspace, {getMostRecentLeaf: () => leaf});
    const cleanup: (() => void)[] = [];
    const registered = new Error('History registered');
    const plugin = {
        app: mock.app, runtimeReady: true, index: {isReady: true}, librarySuggest: {},
        register: (dispose: () => void) => cleanup.push(dispose),
        // Stop before unrelated editor setup.
        addCommand: ({id}: {id: string}) => {if (id === 'view-title-history') throw registered;}
    } as unknown as LibraryPlugin;
    expect(() => registerEditorAndCommands(plugin, {current: () => true} as EditorContext)).toThrow(registered);
    const button = document.createElement('button'), other = document.createElement('input');
    document.body.append(button, other);
    other.focus();
    const target = {file: file as never, medium: 'book' as const, path: file.path, current: () => true};
    const start = () => plugin.showHeaderHistory!(target, button);
    return {button, other, start, target, plugin, changeLeaf: () => {leaf = {view: {}};},
        unload: () => cleanup.forEach(dispose => dispose())};
}

it.each(['pane', 'file', 'focus', 'dialog', 'pointerdown', 'keydown', 'wheel', 'blur', 'unload'])(
    'abandons the pending History import on %s while the header stays mounted', async reason => {
        const {button, other, start, changeLeaf, unload, plugin} = setup();
        button.focus();
        start();
        if (reason === 'pane') changeLeaf();
        else if (reason === 'file') vi.spyOn(plugin.app.workspace, 'getActiveFile').mockReturnValue(null);
        else if (reason === 'focus') other.focus();
        else if (reason === 'dialog') document.body.appendChild(document.createElement('div')).className = 'modal';
        else if (reason === 'blur') window.dispatchEvent(new Event('blur'));
        else if (reason === 'unload') unload();
        else other.dispatchEvent(new Event(reason, {bubbles: true}));
        await vi.dynamicImportSettled();
        expect(document.activeElement).toBe(reason === 'focus' ? other : button);
        expect(open).not.toHaveBeenCalled();
    });

it('keeps the clicked inactive title and gives the sheet its return button before opening', async () => {
    const {start, button, target, plugin} = setup();
    let trigger: Element | null = null;
    open.mockImplementationOnce(() => {
        trigger = document.activeElement;
        return vi.fn();
    });
    start();
    await vi.dynamicImportSettled();
    expect(trigger).toBe(button);
    expect(open).toHaveBeenCalledWith(plugin, expect.any(Function), false, target);
});
