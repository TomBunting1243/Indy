import {afterEach, expect, it, vi} from 'vitest';
import JackPicker from '../vendor/add-media/JackPicker.js';
import {JackLens, defineSchema} from '../src/lens';
import {installObsidianDom, setIcon} from './obsidian-mock';

let release: () => void;
afterEach(() => {release?.(); vi.unstubAllGlobals();});

function setup(twoRows = false) {
    installObsidianDom();
    vi.stubGlobal('localStorage', {getItem: () => null, setItem: vi.fn()});
    const host = document.body.createDiv('modal library-mobile-sheet jp-modal jp-sheet');
    const row = {title: 'Highlights'};
    const second = {title: 'Highlights II'};
    const selected = new Set([row]);
    const picker = JackPicker().mount(host, {
        obsidian: {setIcon}, Lens: JackLens, schema: defineSchema({text: ['title']}),
        id: 'book-add:local', mediaKind: 'book', title: 'Add book', compact: true,
        rows: twoRows ? [row, second] : [row], item: (item: typeof row) => item, preview: async () => ({}),
        checkedPreview: () => selected.values().next().value, isSelected: (item: typeof row) => selected.has(item),
        onPick: (item: typeof row) => {if (!selected.delete(item)) selected.add(item); picker.refresh();},
        footer: {summary: () => selected.values().next().value?.title ?? ''},
    });
    release = () => {picker.destroy(); host.remove();};
    const root: HTMLElement = picker.root;
    const find = (selector: string) => root.querySelector<HTMLElement>(selector)!;
    // JSDOM does not measure scrollports. Model a keyboard-height sheet at its end.
    let height = 208, content = 334;
    Object.defineProperties(root, {clientHeight: {get: () => height}, scrollHeight: {get: () => content}});
    root.scrollTop = 126;
    find('.jp-results').scrollTop = 22;
    find('.jp-foot').insertAdjacentHTML('afterbegin', '<div class="jp-receipts"></div>');
    find('.jp-receipts').scrollTop = 45;
    find('.jp-head').setAttribute('inert', '');
    const frozen = () => {
        expect(root.scrollTop).toBe(0);
        expect(root.classList.contains('is-peeking')).toBe(true);
        expect(find('.jp-main').hasAttribute('inert')).toBe(true);
        expect(find('.jp-foot').hasAttribute('inert')).toBe(true);
        expect(find('.jp-peek').closest('[inert]')).toBeNull();
    };
    const restored = (offset = 126) => {
        expect(root.scrollTop).toBe(offset);
        expect(root.classList.contains('is-peeking')).toBe(false);
        expect(find('.jp-head').hasAttribute('inert')).toBe(true);
        expect(find('.jp-main').hasAttribute('inert')).toBe(false);
        expect(find('.jp-foot').hasAttribute('inert')).toBe(false);
        expect(find('.jp-results').scrollTop).toBe(22);
        expect(find('.jp-receipts').scrollTop).toBe(45);
    };
    return {picker, root, find, frozen, restored, resize(nextHeight = 260, nextContent = 299) {height = nextHeight; content = nextContent;}};
}

it.each(['Cancel','Escape','Save'])('restores the outer picker after naming via %s', action => {
    const f = setup();
    const save = vi.fn();
    const tool = f.find('.jp-tool');
    const focus = vi.spyOn(tool, 'focus');
    f.picker.askName('Save search', 'Highlights', save);
    f.frozen();
    if (action === 'Escape') f.picker.dismissPreview();
    else f.find(action === 'Save' ? '.jp-peek-actions .mod-cta' : '.jp-peek-actions button').click();
    f.restored();
    expect(document.activeElement).toBe(tool);
    expect(focus).toHaveBeenCalledWith({preventScroll: true});
    expect(save).toHaveBeenCalledTimes(action === 'Save' ? 1 : 0);
});

it('returns to a replacement preview opener after resize and receipt expiry', () => {
    const f = setup();
    const opener = f.find('.jp-show-detail');
    opener.click();
    f.frozen();
    f.picker.refreshFooter();
    expect(opener.isConnected).toBe(false);
    f.resize();
    f.find('.jp-peek').click();
    f.restored(39);
    expect(document.activeElement).toBe(f.find('.jp-show-detail'));
});

it('resolves the live result after Deselect and does not reopen the keyboard', () => {
    const f = setup();
    f.picker.input.focus();
    const focus = vi.spyOn(f.picker.input, 'focus');
    f.find('.jp-show-detail').click();
    f.frozen();
    const deselect = f.find('.jp-peek-actions button:last-child');
    expect(deselect.textContent).toBe('Deselect');
    deselect.click();
    f.restored();
    expect(f.root.querySelector('.jp-show-detail')).toBeNull();
    expect(f.find('[role=option]').getAttribute('aria-selected')).toBe('false');
    expect(f.find('.jp-results').contains(document.activeElement)).toBe(true);
    expect(focus).not.toHaveBeenCalled();
});

it('returns to the held result on Escape and ignores a detached preview during teardown', () => {
    const f = setup();
    const result = f.find('.jp-results [role=option]');
    f.picker.peek(f.picker.rows[0]);
    f.frozen();
    f.find('.jp-peek-actions button').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    f.restored();
    const list = f.find('.jp-results [role=listbox]');
    expect(document.activeElement).toBe(list);
    expect(list.getAttribute('aria-activedescendant')).toBe(result.id);
    f.picker.peek(f.picker.rows[0]);
    const stale = f.find('.jp-peek-actions button:last-child');
    const focus = vi.spyOn(list, 'focus');
    f.picker.destroy();
    stale.click();
    expect(focus).not.toHaveBeenCalled();
    expect(result.getAttribute('aria-selected')).toBe('true');
    expect(f.root.classList.contains('is-peeking')).toBe(false);
    expect(f.find('.jp-head').hasAttribute('inert')).toBe(true);
    expect(f.find('.jp-main').hasAttribute('inert')).toBe(false);
});

it.each(['Enter', ' '])('targets the previewed second row with %j after Escape while the first was active', key => {
    const f = setup(true);
    const list = f.find('.jp-results [role=listbox]');
    const first = f.find('[data-index="0"]');
    const second = f.find('[data-index="1"]');
    list.focus();
    expect(list.getAttribute('aria-activedescendant')).toBe(first.id);
    f.picker.peek(f.picker.rows[1]);
    f.find('.jp-peek-actions button').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    f.restored();
    expect(document.activeElement).toBe(list);
    expect(second.classList.contains('is-active')).toBe(true);
    const active = list.getAttribute('aria-activedescendant');
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
    expect(second.getAttribute('aria-selected')).toBe('true');
    expect(first.getAttribute('aria-selected')).toBe('true');
    expect(active).toBe(second.id);
});

it('uses the live index after reordering without an initial keyboard cursor', () => {
    const f = setup(true);
    const [first, second] = f.picker.rows;
    expect(f.find('.jp-results [role=listbox]').hasAttribute('aria-activedescendant')).toBe(false);
    f.picker.peek(second);
    f.picker.setRows([second, first]);
    f.picker.dismissPreview();
    f.restored();
    const list = f.find('.jp-results [role=listbox]');
    const option = f.find('[data-index="0"]');
    expect(option.querySelector('.jp-name')?.textContent).toBe(second.title);
    expect(document.activeElement).toBe(list);
    expect(list.getAttribute('aria-activedescendant')).toBe(option.id);
    list.dispatchEvent(new KeyboardEvent('keydown', {key: ' ', bubbles: true, cancelable: true}));
    expect(option.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).not.toBe(f.picker.input);
});


const afterLayout = () => new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));

function shortPreview(twoRows = false) {
    const f = setup(twoRows);
    f.root.style.scrollPaddingTop = '58px';
    const results = f.find('.jp-results');
    Object.defineProperties(results, {clientHeight: {value: 78}, scrollHeight: {value: 192}});
    const rect = (top: number, height: number) => ({top, height, bottom: top + height}) as DOMRect;
    vi.spyOn(results, 'getBoundingClientRect').mockImplementation(() => rect(109 - f.root.scrollTop, 78));
    const target = f.find(twoRows ? '[data-index="1"]' : '[data-index="0"]');
    vi.spyOn(target, 'getBoundingClientRect').mockImplementation(() =>
        rect(109 + (twoRows ? 100 : 22) - f.root.scrollTop - results.scrollTop, 64));
    return {...f, results, target};
}

it('reveals the active option below the sticky band after Deselect reduces the maximum offset to 81', async () => {
    const f = shortPreview();
    f.find('.jp-show-detail').click();
    f.resize(208, 289);
    f.find('.jp-peek-actions button:last-child').click();
    f.restored(81);
    expect(f.target.getBoundingClientRect().top).toBe(28);
    await afterLayout();
    f.restored(51);
    expect(f.target.getBoundingClientRect().top).toBe(58);
    expect(document.activeElement).toBe(f.find('.jp-results [role=listbox]'));
    expect(document.activeElement?.getAttribute('aria-activedescendant')).toBe(f.target.id);
});

it.each(['Enter', ' '])('reveals only held B from the inner list after Escape, then accepts %j on B', async key => {
    const f = shortPreview(true);
    const list = f.find('.jp-results [role=listbox]');
    list.focus();
    const touch = (type: string) => Object.assign(new MouseEvent(type, {bubbles: true, button: 0}),
        {pointerId: 7, pointerType: 'touch', isPrimary: true});
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    try {
        f.target.dispatchEvent(touch('pointerdown'));
        vi.advanceTimersByTime(500);
        f.target.dispatchEvent(touch('pointerup'));
    } finally {
        vi.useRealTimers();
    }
    expect(f.find('.jp-peek-title').textContent).toBe('Highlights II');
    f.find('.jp-peek-actions button').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    await afterLayout();
    expect(f.results.scrollTop).toBe(86);
    expect(f.root.scrollTop).toBe(65);
    expect(f.target.getBoundingClientRect().top).toBe(58);
    expect(document.activeElement).toBe(list);
    expect(list.getAttribute('aria-activedescendant')).toBe(f.target.id);
    list.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
    expect(f.target.getAttribute('aria-selected')).toBe('true');
    expect(f.find('[data-index="0"]').getAttribute('aria-selected')).toBe('true');
});

it.each(['visible','outer','inner','overlay','focus','cursor','destroy'])('honours %s before the preview return frame', async reason => {
    const f = shortPreview(true);
    const list = f.find('.jp-results [role=listbox]');
    if (reason === 'visible') {
        f.results.scrollTop = 100;
        f.root.scrollTop = 22;
    }
    f.picker.peek(f.picker.rows[1]);
    f.picker.dismissPreview();
    if (reason === 'outer') f.root.scrollTop = 95;
    if (reason === 'inner') f.results.scrollTop = 32;
    if (reason === 'overlay') f.picker.peek(f.picker.rows[0]);
    if (reason === 'focus') f.picker.input.focus();
    if (reason === 'cursor') list.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowUp', bubbles: true}));
    if (reason === 'destroy') f.picker.destroy();
    const offsets = [f.root.scrollTop, f.results.scrollTop];
    await afterLayout();
    expect([f.root.scrollTop, f.results.scrollTop]).toEqual(offsets);
});
