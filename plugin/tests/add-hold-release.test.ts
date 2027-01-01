import {readFileSync} from 'node:fs';
import {afterEach, expect, it, vi} from 'vitest';
import JackPicker from '../vendor/add-media/JackPicker.js';
import {JackLens, defineSchema} from '../src/lens';
import {installObsidianDom, setIcon} from './obsidian-mock';

let release: () => void;
afterEach(() => {release?.(); vi.useRealTimers(); vi.unstubAllGlobals();});

function pointer(target: Element, type: string, id = 7, x = 197) {
    const event = new MouseEvent(type, {bubbles: true, cancelable: true, clientX: x, clientY: 347});
    return target.dispatchEvent(Object.assign(event, {pointerType: 'touch', pointerId: id}));
}
function touch(target: Element, type: string, identifier = 42) {
    return target.dispatchEvent(Object.assign(new Event(type, {bubbles: true, cancelable: true}), {
        touches: type === 'touchstart' ? [{identifier}] : [],
        changedTouches: [{identifier, clientX: 197, clientY: 347}],
    }));
}
function mouse(target: Element, type: string, x = 197) {
    return target.dispatchEvent(new MouseEvent(type, {bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: 347}));
}

function setup(selected = false) {
    installObsidianDom();
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', {getItem: () => null, setItem: vi.fn()});
    const host = document.body.createDiv('modal library-mobile-sheet jp-modal jp-sheet');
    const row = {title: 'Highlights'};
    const pick = vi.fn(), swipe = vi.fn();
    const picker = JackPicker().mount(host, {
        obsidian: {setIcon}, Lens: JackLens, schema: defineSchema({text: ['title']}),
        id: 'book-add:local', mediaKind: 'book', title: 'Add book', compact: true,
        rows: [row], item: () => row, preview: async () => ({}),
        swipe: {right: {label: 'Add', run: swipe}}, isSelected: () => selected, onPick: pick,
    });
    release = () => {picker.destroy(); host.remove();};
    const find = (selector: string) => host.querySelector<HTMLElement>(selector)!;
    const origin = find('.jp-row .jp-name');
    pointer(origin, 'pointerdown');
    touch(origin, 'touchstart');
    const hold = () => {
        vi.advanceTimersByTime(449);
        expect(find('.jp-peek')).toBeNull();
        vi.advanceTimersByTime(1);
        expect(document.activeElement).toBe(find('.jp-peek-actions button'));
    };
    return {picker, origin, find, pick, swipe, hold};
}

it.each(['backdrop', 'heading', 'link', 'Close', 'Select', 'Deselect'])('consumes a held release over %s, then accepts a fresh tap', action => {
    const f = setup(action === 'Deselect');
    f.hold();
    const layer = f.find('.jp-peek');
    const close = f.find('.jp-peek-actions button');
    const link = f.find('.jp-peek-body').appendChild(document.createElement('a'));
    link.href = '#highlights';
    const target = action === 'link' ? link : action === 'backdrop' ? layer : action === 'heading' ? f.find('.jp-peek-head')
        : action === 'Close' ? close : f.find('.jp-peek-actions button:last-child');
    const activate = vi.fn();
    target.addEventListener('click', activate);
    pointer(f.origin, 'pointerup');
    const allowed = touch(f.origin, 'touchend');
    const compatibility = ['mousedown','mouseup','click'].map(type => mouse(target, type));
    expect(activate).not.toHaveBeenCalled();
    expect(allowed).toBe(false);
    expect(compatibility).toEqual([false, false, false]);
    expect(f.pick).not.toHaveBeenCalled();
    expect(layer.isConnected).toBe(true);
    expect(document.activeElement).toBe(close);

    pointer(target, 'pointerdown', 8);
    pointer(target, 'pointerup', 8);
    mouse(target, 'mousedown');
    mouse(target, 'mouseup');
    mouse(target, 'click');
    expect(activate).toHaveBeenCalledOnce();
    expect(f.pick).toHaveBeenCalledTimes(['Select', 'Deselect'].includes(action) ? 1 : 0);
    expect(layer.isConnected).toBe(['heading', 'link'].includes(action));
});

it('ignores unrelated identifiers and leaves the next backdrop tap usable', () => {
    const f = setup();
    f.hold();
    expect(pointer(f.origin, 'pointerup', 8)).toBe(true);
    expect(touch(f.origin, 'touchend', 88)).toBe(true);
    pointer(f.origin, 'pointerup');
    expect(touch(f.origin, 'touchend')).toBe(false);
    const layer = f.find('.jp-peek');
    expect(mouse(layer, 'mousedown', 280)).toBe(true);
    pointer(layer, 'pointerdown', 9);
    expect(mouse(layer, 'click')).toBe(true);
    expect(layer.isConnected).toBe(false);
});

it.each(['pointercancel', 'touchcancel', 'blur', 'Escape', 'destroy'])('retires the hold on %s', action => {
    const f = setup();
    f.hold();
    const layer = f.find('.jp-peek');
    if (action === 'pointercancel') pointer(f.origin, action);
    if (action === 'touchcancel') touch(f.origin, action);
    if (action === 'blur') window.dispatchEvent(new Event('blur'));
    if (action === 'Escape') f.find('.jp-peek-actions button').dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    if (action === 'destroy') f.picker.destroy();
    expect(pointer(document.body, 'pointerup')).toBe(true);
    expect(touch(document.body, 'touchend')).toBe(true);
    if (action !== 'Escape' && action !== 'destroy') expect(mouse(layer, 'click')).toBe(true);
    expect(layer.isConnected).toBe(false);
    expect(f.pick).not.toHaveBeenCalled();
});

it('allows keyboard activation immediately after the held release', () => {
    const f = setup();
    f.hold();
    pointer(f.origin, 'pointerup');
    touch(f.origin, 'touchend');
    f.find('.jp-peek-actions button').dispatchEvent(new MouseEvent('click', {
        bubbles: true, cancelable: true, detail: 0, clientX: 197, clientY: 347,
    }));
    expect(f.find('.jp-peek')).toBeNull();
    expect(f.pick).not.toHaveBeenCalled();
});

it('preserves swipe and suppresses its old row click without opening a preview', () => {
    const f = setup();
    pointer(f.origin, 'pointermove', 7, 300);
    vi.advanceTimersByTime(500);
    pointer(f.origin, 'pointerup', 7, 300);
    mouse(f.origin, 'click', 300);
    expect(f.swipe).toHaveBeenCalledOnce();
    expect(f.pick).not.toHaveBeenCalled();
    expect(f.find('.jp-peek')).toBeNull();
});

it('uses CSS-owned swipe displacement and return timing without leaving a stale offset on the row', () => {
    const f = setup(), row = f.origin.closest<HTMLElement>('.jp-row')!;
    const css = new CSSStyleSheet();
    css.replaceSync(readFileSync('src/compat/picker.css', 'utf8'));
    const rule = (selector: string) => [...css.cssRules].find(r => (r as CSSStyleRule).selectorText === selector) as CSSStyleRule;
    const offset = rule('.jp-swipe > .jp-row.jp-swipe-offset');
    const returning = rule('.jp-swipe > .jp-row.jp-swipe-returning');
    expect(offset.style.transform).toBe('translateX(var(--jp-swipe-offset))');
    expect(returning.style.transition).toMatch(/^transform (?:0?\.18s) ease$/u);
    pointer(f.origin, 'pointermove', 7, 350);
    expect(row.matches(offset.selectorText)).toBe(true);
    expect(row.style.getPropertyValue('--jp-swipe-offset')).toBe('132px');
    expect(row.style.transform).toBe('');
    expect(row.style.transition).toBe('');
    pointer(f.origin, 'pointercancel', 7, 350);
    expect(row.matches(offset.selectorText)).toBe(false);
    expect(row.style.getPropertyValue('--jp-swipe-offset')).toBe('');
    expect(row.matches(returning.selectorText)).toBe(true);
    expect(f.swipe).not.toHaveBeenCalled();
    pointer(f.origin, 'pointerdown', 8);
    expect(row.matches(returning.selectorText)).toBe(false);
    pointer(f.origin, 'pointermove', 8, 65);
    expect(row.matches(offset.selectorText)).toBe(true);
    expect(row.style.getPropertyValue('--jp-swipe-offset')).toBe('-33px');
    pointer(f.origin, 'pointerup', 8, 65);
    expect(row.matches(offset.selectorText)).toBe(false);
    expect(row.style.getPropertyValue('--jp-swipe-offset')).toBe('');
    expect(row.matches(returning.selectorText)).toBe(true);
    expect(f.swipe).not.toHaveBeenCalled();
});
