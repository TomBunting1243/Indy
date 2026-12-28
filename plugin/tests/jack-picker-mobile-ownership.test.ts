import {afterEach, expect, it, vi} from 'vitest';
import JackPicker from '../vendor/add-media/JackPicker.js';
import {JackLens, defineSchema} from '../src/lens';
import {installObsidianDom, setIcon} from './obsidian-mock';

installObsidianDom();
const row = {id: 1, title: 'Kite'};
type Row = typeof row;
let dispose: (() => void) | undefined;
afterEach(() => {
    dispose?.();
    dispose = undefined;
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

function mount(options: Record<string, unknown> = {}, api = JackPicker()) {
    const host = document.body.createDiv('modal library-mobile-sheet jp-modal jp-sheet');
    const checked = new Set<Row>();
    const pick = vi.fn((item: Row) => {
        if (!checked.delete(item)) checked.add(item);
    });
    const picker = api.mount(host, {
        id: 'game-add:local', mediaKind: 'game', compact: true, title: 'Add game',
        obsidian: {setIcon}, Lens: JackLens, schema: defineSchema({text: ['title']}),
        rows: [row], item: (item: Row) => item, preview: async () => ({overview: 'Sample description'}),
        isSelected: (item: Row) => checked.has(item), checkedPreview: () => checked.values().next().value,
        onPick: pick, footer: {summary: () => checked.values().next().value?.title ?? ''}, ...options,
    });
    dispose = () => picker.destroy();
    const action = () => host.querySelector<HTMLButtonElement>('.jp-peek-actions button:last-child')!;
    return {host, picker, pick, action, checked};
}

it('retires a preview when a delayed same-query refresh replaces the row, even with the same ID', async () => {
    let resolve!: (rows: Row[]) => void;
    const pending = new Promise<Row[]>(done => {resolve = done;});
    const fetch = vi.fn(async () => [row]).mockReturnValueOnce(Promise.resolve([row])).mockReturnValueOnce(pending);
    const {host, picker, pick, action} = mount({remote: {key: () => 'kite', fetch, delay: 0}});
    await vi.waitFor(() => expect(picker.items[0]).toBe(row));
    picker.peek(row);
    const stale = action();
    picker.reload();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(stale.isConnected).toBe(true);
    const replacement = {...row};
    resolve([replacement]);
    await vi.waitFor(() => expect(picker.items[0]).toBe(replacement));
    expect(stale.isConnected).toBe(false);
    expect(host.querySelector('.jp-main[inert]')).toBeNull();
    picker.peek(replacement);
    stale.click();
    expect(pick).not.toHaveBeenCalled();
    action().click();
    expect(pick).toHaveBeenCalledTimes(1);
    expect(pick.mock.calls[0][0]).toBe(replacement);
});

it('keeps the checked preview across result replacement and only permits the current Deselect', () => {
    const {picker, pick, action, checked} = mount();
    checked.add(row);
    picker.peek(row);
    const deselect = action();
    picker.setRows([]);
    expect(deselect.isConnected).toBe(true);
    expect(deselect.textContent).toBe('Deselect');
    checked.clear();
    deselect.click();
    expect(pick).not.toHaveBeenCalled();
    checked.add(row);
    deselect.click();
    expect(checked.size).toBe(0);
    expect(pick).toHaveBeenCalledExactlyOnceWith(row);
});

it('leaves a replacement naming prompt open when the former preview row disappears', () => {
    const {picker, pick, action} = mount();
    picker.peek(row);
    const stale = action();
    const save = vi.fn();
    picker.askName('Save search', 'Saved', save);
    picker.setRows([]);
    stale.click();
    expect(pick).not.toHaveBeenCalled();
    expect(picker.naming).toBe(true);
    action().click();
    expect(save).toHaveBeenCalledExactlyOnceWith('Saved');
    expect(picker.naming).toBe(false);
    picker.refresh();
});

it('refuses Select while the picker is inert, disconnected or showing a row outside results', () => {
    const {host, picker, pick, action} = mount();
    picker.peek(row);
    host.setAttribute('inert', '');
    action().click();
    host.removeAttribute('inert');
    host.remove();
    action().click();
    document.body.append(host);
    picker.peek({...row});
    action().click();
    expect(pick).not.toHaveBeenCalled();
});

it('uses only Practice covers and compact preferences and skips link and paste handling offline', async () => {
    const forbidden = vi.fn(() => {throw new Error('Unexpected storage or network access');});
    vi.stubGlobal('localStorage', {getItem: forbidden, setItem: forbidden});
    vi.stubGlobal('fetch', forbidden);
    vi.stubGlobal('XMLHttpRequest', forbidden);
    const preferences = new Map([['game-add:local:compact', {view: 'grid'}]]);
    const drawCover = vi.fn((parent: HTMLElement) => parent.createSpan({text: 'Bundled art'}));
    const factory = JackPicker as unknown as (options: {practice: {preferences: typeof preferences;
        drawCover: typeof drawCover}}) => ReturnType<typeof JackPicker>;
    const api = factory({practice: {preferences, drawCover}});
    const onPaste = vi.fn();
    const {host, picker} = mount({onPaste, item: (item: Row) => ({
        ...item, cover: 'https://example.invalid/image.jpg', metaShort: '★ 8',
    })}, api);
    expect(host.querySelector('.jp-card .jp-meta')?.textContent).toBe('★\u00a08');
    const paste = new Event('paste', {cancelable: true});
    Object.defineProperty(paste, 'clipboardData', {value: {getData: () => 'https://example.invalid/game'}});
    picker.input.dispatchEvent(paste);
    expect(onPaste).not.toHaveBeenCalled();
    expect(paste.defaultPrevented).toBe(false);
    picker.peek(row);
    await vi.waitFor(() => expect(host.querySelector('.jp-peek-body')?.textContent).toContain('Sample description'));
    expect(host.querySelector('.jp-peek-cover')?.textContent).toContain('Bundled art');
    expect(host.querySelector('img, a[href], .jp-peek-links')).toBeNull();
    expect(forbidden).not.toHaveBeenCalled();
});
