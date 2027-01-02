import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {Modal} from 'obsidian';
import {followQuickNote} from '../src/quick-note-obstruction';
import {MobileSheetPresentation} from '../src/mobile-sheet';

vi.mock('obsidian', () => ({
    Modal: class {}, SuggestModal: class {}, FuzzySuggestModal: class {}, Platform: {isMobile: true},
}));
vi.mock('../src/sheet-swipe', () => ({attachSheetSwipe: () => () => {}}));

const split = 'library-note-beside-actions';
const edge = '--library-note-obstruction';
const upper = 'library-note-above-notices';
const upperTop = '--library-note-upper-top';
const closeSpace = '--library-note-close-space';
const cap = '--library-sheet-field-max-height';
const frame = async () => {
    await Promise.resolve();
    await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
};
const opened: MobileSheetPresentation[] = [];
let viewport: EventTarget & {width: number; height: number; offsetTop: number; offsetLeft: number};
beforeEach(async () => {
    const {installObsidianDom}=await vi.importActual<typeof import('./obsidian-mock')>('./obsidian-mock');
    installObsidianDom();
    viewport = Object.assign(new EventTarget(), {width: 852, height: 208, offsetTop: 10, offsetLeft: 0});
    vi.stubGlobal('visualViewport', viewport);
    document.documentElement.setAttribute('data-library-reduced-motion', 'true');
});
afterEach(async () => {
    for (const sheet of opened.reverse()) await sheet.close(() => {});
    opened.length = 0;
    document.documentElement.removeAttribute('data-library-reduced-motion');
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function fixture(seen = false) {
    const containerEl = document.createElement('div'), modalEl = document.createElement('div');
    document.body.append(containerEl);
    containerEl.append(modalEl);
    modalEl.className = 'modal library-ui library-finish-modal ' + (seen ? 'library-seen' : 'library-quick-sheet');
    modalEl.innerHTML = '<div class="modal-header"></div><div class="modal-content">' +
        '<div class="setting-item library-qs-note"><label>Quick note</label><textarea class="library-quick-note-input"></textarea></div>' +
        '<div class="library-finish-actions"><button>Done</button></div></div>';
    const contentEl = modalEl.querySelector<HTMLElement>('.modal-content')!;
    const area = contentEl.querySelector('textarea')!, row = area.parentElement!;
    const footer = contentEl.querySelector<HTMLElement>('.library-finish-actions')!, button = footer.querySelector('button')!;
    const body = seen ? document.createElement('div') : contentEl;
    if (seen) {body.className = 'library-one-page'; contentEl.prepend(body);body.append(row);}
    body.style.overflowY = 'auto';
    const beside = () => modalEl.classList.contains(split);
    const above = () => modalEl.classList.contains(upper);
    const top = () => above() ? 10 + parseFloat(modalEl.style.getPropertyValue(upperTop))
        : beside() ? Math.min(174, 14 + parseFloat(modalEl.style.getPropertyValue(edge))) : seen ? 79 : 66;
    const close = document.createElement('div');
    close.className = 'modal-header-button mod-raised';
    modalEl.append(close);
    modalEl.style.borderRight = '59px solid transparent';
    vi.spyOn(close, 'getBoundingClientRect').mockReturnValue(new DOMRect(733, 22, 44, 44));
    vi.spyOn(modalEl, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 10, 852, 208));
    vi.spyOn(body, 'getBoundingClientRect').mockImplementation(() => new DOMRect(75, top(), beside() ? 410 : 702, above() ? 44 : beside() ? 218 - top() : seen ? 64 : 73));
    vi.spyOn(footer, 'getBoundingClientRect').mockImplementation(() => new DOMRect(beside() ? 497 : 59, beside() ? top() : 151, 280, 67));
    vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => new DOMRect(75, top() + 200 - body.scrollTop, beside() ? 410 : 702, above() ? 44 : seen ? 64 : 72));
    vi.spyOn(area, 'getBoundingClientRect').mockImplementation(() => new DOMRect(181, row.getBoundingClientRect().top + (above() ? 0 : seen ? 4 : 8), beside() ? 280 : 580, area.style.getPropertyValue(cap) === '44px' ? 44 : 56));
    Object.assign(modalEl, {createDiv: () => document.createElement('div')});
    const sheet = new MobileSheetPresentation({containerEl, modalEl, contentEl} as unknown as Modal, 'task');
    opened.push(sheet);
    sheet.present();
    area.value = 'A note to keep';
    area.focus();
    area.setSelectionRange(2, 6, 'backward');
    return {sheet, modalEl, area, button, beside, body};
}

function notice(bottom = 123) {
    const stack = document.createElement('div'), box = document.createElement('div');
    stack.className = 'notice-container';
    box.className = 'notice';
    box.textContent = 'A different title';
    stack.append(box);
    document.body.append(stack);
    const bounds = vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(new DOMRect(71, 69, 710, bottom - 69));
    return {box, stack, bounds};
}

it.each([false, true])('uses the measured obstruction and the full left scrollport, Seen=%s', async seen => {
    const {modalEl, area, beside, body} = fixture(seen);
    await frame();await frame();
    expect(beside()).toBe(false);
    const {box, stack, bounds} = notice(111.9);
    await frame();await frame();
    expect(beside()).toBe(true);
    expect(modalEl.style.getPropertyValue(edge)).toBe('102px');
    expect(area.style.getPropertyValue(cap)).toBe('56px');
    const at = body.scrollTop;
    document.dispatchEvent(new Event('selectionchange'));
    await frame();
    expect(body.scrollTop).toBe(at);
    expect(beside()).toBe(true);
    bounds.mockReturnValue(new DOMRect(71, 69, 710, 54));
    box.classList.add('library-toast');
    await frame();
    expect(modalEl.style.getPropertyValue(edge)).toBe('113px');
    expect(area.getBoundingClientRect().top).toBeGreaterThanOrEqual(127);
    expect(area.getBoundingClientRect().bottom).toBeLessThanOrEqual(218);
    const lower = notice();
    lower.bounds.mockReturnValue(new DOMRect(71, 130, 710, 45));
    await frame();
    expect(modalEl.style.getPropertyValue(edge)).toBe('165px');
    expect(modalEl.classList.contains(upper)).toBe(true);
    expect(modalEl.style.getPropertyValue(upperTop)).toBe('8px');
    expect(modalEl.style.getPropertyValue(closeSpace)).toBe('70px');
    expect(area.getBoundingClientRect().top).toBe(18);
    expect(area.style.getPropertyValue(cap)).toBe('44px');
    lower.stack.remove();
    stack.remove();
    await frame();
    expect(beside()).toBe(false);
    expect(modalEl.style.getPropertyValue(edge)).toBe('');
    expect(modalEl.style.getPropertyValue(upperTop)).toBe('');
    expect(modalEl.style.getPropertyValue(closeSpace)).toBe('');
    expect(document.activeElement).toBe(area);
    expect([area.value, area.selectionStart, area.selectionEnd, area.selectionDirection]).toEqual(['A note to keep', 2, 6, 'backward']);
});

it('ignores internal and nonoverlapping notices and releases on rotation or suspension', async () => {
    const {box, bounds} = notice();
    box.classList.add('library-one-receipt');
    const {modalEl, beside, area} = fixture();
    await frame();await frame();
    expect(beside()).toBe(false);
    bounds.mockReturnValue(new DOMRect(0, 69, 40, 50));
    box.classList.remove('library-one-receipt');
    await frame();
    expect(beside()).toBe(false);
    bounds.mockReturnValue(new DOMRect(75, 69, 700, 50));
    viewport.dispatchEvent(new Event('resize'));
    await frame();
    expect(beside()).toBe(true);
    viewport.height = 393;
    viewport.dispatchEvent(new Event('resize'));
    await frame();
    expect(beside()).toBe(false);
    viewport.height = 208;
    viewport.dispatchEvent(new Event('resize'));
    await frame();
    expect(beside()).toBe(true);
    area.blur();await frame();
    expect(beside()).toBe(false);
    area.focus();await frame();
    expect(beside()).toBe(true);
    fixture();
    expect(modalEl.style.getPropertyValue(edge)).toBe('');
    expect(beside()).toBe(false);
});

it.each(['click', 'pointercancel'])('holds the same footer through blur and expiry until %s', async end => {
    const {stack} = notice();
    const {sheet, modalEl, button, area, beside} = fixture();
    await frame();await frame();
    expect(beside()).toBe(true);
    const pointer = (type: string) => button.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerId: 7, isPrimary: true}));
    pointer('pointerdown');
    area.blur();stack.remove();
    await frame();
    expect(beside()).toBe(true);
    if (end === 'click') {
        pointer('pointerup');
        expect(beside()).toBe(true);
        button.addEventListener('click', () => expect(beside()).toBe(true));
        button.click();
    } else pointer(end);
    await frame();
    expect(beside()).toBe(false);
    notice();area.focus();await frame();
    expect(beside()).toBe(true);
    await sheet.close(() => {});
    expect(modalEl.style.getPropertyValue(edge)).toBe('');
    expect(beside()).toBe(false);
});

function observeSizes() {
    const callbacks = new Map<Element, () => void>();
    vi.stubGlobal('ResizeObserver', class {
        constructor(readonly cb: () => void) {}
        observe(el: Element) {callbacks.set(el, this.cb);}
        disconnect() {for (const [el, cb] of callbacks) if (cb === this.cb) callbacks.delete(el);}
    });
    return callbacks;
}

it.each([
    {direction: 'none', scroll: 0, expected: 0},
    {direction: 'none', scroll: 120, expected: 120},
    // At 56px with 4px padding the old line ends at 100. Using the new
    // 10px padding would incorrectly put its bottom at 106.
    {direction: 'none', scroll: 102, expected: 102, shrink: true},
    {direction: 'none', scroll: 79, expected: 184, shrink: true},
    {direction: 'none', scroll: 60, expected: 166},
    {direction: 'forward', scroll: 60, expected: 166},
    {direction: 'backward', scroll: 60, expected: 166},
] as const)('follows a $direction selection only if visible before splitting at scroll $scroll', async testCase => {
    const {direction, scroll, expected} = testCase;
    const shrink = 'shrink' in testCase && testCase.shrink;
    const callbacks = observeSizes();
    const {area, beside} = fixture();
    area.style.lineHeight = '24px';
    area.style.padding = '4px 8px';
    area.value = 'A draft with enough text to wrap across several lines. '.repeat(12);
    const end = direction === 'none' ? 210 : 214;
    area.setSelectionRange(210, end, direction);
    Object.defineProperties(area, {
        clientHeight: {get: () => shrink && beside() ? 44 : 56}, clientWidth: {get: () => beside() ? 280 : 580}, scrollHeight: {value: 480},
    });
    await frame();await frame();
    area.dispatchEvent(new WheelEvent('wheel'));
    area.scrollTop = scroll;
    area.dispatchEvent(new Event('scroll'));
    const create = document.createRange.bind(document);
    const glyph = vi.fn(function(this: Range) {
        expect(this.startOffset).toBe(direction === 'forward' ? end - 1 : 210);
        const style = this.startContainer.parentElement!.style;
        return new DOMRect(8, (style.width === '580px' ? 76 : 196) + parseFloat(style.paddingTop), 8, 16);
    });
    vi.spyOn(document, 'createRange').mockImplementation(() => Object.assign(create(), {getBoundingClientRect: glyph}));
    notice(shrink ? 175 : 123);
    await frame();
    expect(beside()).toBe(true);
    if (shrink) area.style.padding = '10px 8px';
    callbacks.get(area)!();
    await frame();
    expect(glyph).toHaveBeenCalled();
    expect(area.scrollTop).toBe(expected);
    expect([area.selectionStart, area.selectionEnd, area.selectionDirection]).toEqual([210, end, direction]);
});

it.each([{scroll: 102, expected: 102}, {scroll: 56, expected: 64}])(
    'checks the old line at scroll $scroll when a late inset shrinks only the height', async ({scroll, expected}) => {
        const callbacks = observeSizes();
        const {area, beside} = fixture();
        area.style.lineHeight = '24px';
        area.style.padding = '4px 8px';
        area.value = 'A longer draft. '.repeat(50);
        area.setSelectionRange(210, 210);
        let height = 56;
        Object.defineProperties(area, {
            clientHeight: {get: () => height}, clientWidth: {get: () => beside() ? 280 : 580}, scrollHeight: {value: 480},
        });
        notice(143);
        await frame();await frame();
        expect(beside()).toBe(true);
        callbacks.get(area)!();await frame();
        area.scrollTop = scroll;
        area.dispatchEvent(new Event('scroll'));
        const create = document.createRange.bind(document);
        const glyph = vi.fn(function(this: Range) {
            const style = this.startContainer.parentElement!.style;
            expect(style.width).toBe('280px');
            return new DOMRect(8, 76 + parseFloat(style.paddingTop), 8, 16);
        });
        vi.spyOn(document, 'createRange').mockImplementation(() => Object.assign(create(), {getBoundingClientRect: glyph}));
        height = 44;
        area.style.padding = '10px 8px';
        callbacks.get(area)!();await frame();
        expect(glyph).toHaveBeenCalled();
        expect(area.scrollTop).toBe(expected);
        expect([area.selectionStart, area.selectionEnd]).toEqual([210, 210]);
    });

it('keeps an end caret visible when splitting wraps text without changing the field height', async () => {
    const callbacks = observeSizes();
    const {area, beside, sheet} = fixture(true);
    area.value = 'A longer draft that wraps onto a third line when the field gets narrower. '.repeat(2);
    area.setSelectionRange(area.value.length, area.value.length);
    Object.defineProperties(area, {
        clientHeight: {value: 56}, clientWidth: {get: () => beside() ? 280 : 580},
        scrollHeight: {get: () => beside() ? 104 : 56},
    });
    await frame();await frame();
    const {box} = notice();
    await frame();
    expect(beside()).toBe(true);
    callbacks.get(area)!();
    await frame();
    expect(area.scrollTop).toBe(48);
    expect(area.selectionStart).toBe(area.value.length);
    expect(callbacks.has(box)).toBe(true);
    await sheet.close(() => {});
    expect(callbacks.size).toBe(0);
    box.classList.add('is-closing');
    await frame();
    expect(beside()).toBe(false);
});

it('leaves Seen Review and the internal receipt in their ordinary flow', async () => {
    const {area, beside, body} = fixture(true);
    area.parentElement!.className = 'setting-item library-qs-review';
    area.className = '';
    const internal = document.createElement('div');
    internal.className = 'notice library-one-receipt';
    body.prepend(internal);
    notice();
    await frame();await frame();
    expect(beside()).toBe(false);
});

it('reacts to a late bottom inset even in the upper band and prefers a lower 44px with no gap', async () => {
    const callbacks = observeSizes();
    const {modalEl, area, beside, button} = fixture(true);
    const {stack} = notice(174);
    await frame();await frame();
    expect(beside()).toBe(true);
    expect(modalEl.classList.contains(upper)).toBe(false);
    const probe = modalEl.querySelector<HTMLElement>('.library-note-safe-inset')!;
    const inset = vi.spyOn(probe, 'getBoundingClientRect').mockReturnValue(new DOMRect(793, 197, 0, 21));
    callbacks.get(probe)!();await frame();
    expect(modalEl.classList.contains(upper)).toBe(true);
    expect(modalEl.style.getPropertyValue(upperTop)).toBe('8px');
    const press = (type: string) => button.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerId: 7, isPrimary: true}));
    press('pointerdown');
    inset.mockReturnValue(new DOMRect(793, 218, 0, 0));
    callbacks.get(probe)!();await frame();
    expect(modalEl.classList.contains(upper)).toBe(true);
    press('pointercancel');await frame();
    expect(modalEl.classList.contains(upper)).toBe(false);
    expect(beside()).toBe(true);
    stack.remove();await frame();
    expect(beside()).toBe(false);
    area.blur();await frame();
    expect(probe.isConnected).toBe(false);
    expect(callbacks.has(probe)).toBe(false);
});

it('includes notices above the original editor when choosing the less obstructed 44px band', async () => {
    const {modalEl, beside, area} = fixture();
    const first = notice();
    first.bounds.mockReturnValue(new DOMRect(71, 22, 710, 42));
    await frame();await frame();
    expect(beside()).toBe(false);
    const second = notice(191);
    await frame();
    expect(beside()).toBe(true);
    expect(modalEl.classList.contains(upper)).toBe(false); // 27px below, only 12px above.
    second.bounds.mockReturnValue(new DOMRect(71, 69, 710, 143));
    second.box.classList.add('library-toast');
    await frame();
    expect(modalEl.classList.contains(upper)).toBe(true); // 6px below.
    expect(modalEl.style.getPropertyValue(upperTop)).toBe('0px');
    expect(area.style.getPropertyValue(cap)).toBe('44px');
    first.stack.remove();await frame();
    expect(modalEl.style.getPropertyValue(upperTop)).toBe('8px');
    second.stack.remove();await frame();
    expect(beside()).toBe(false);
});

it.each([{seen: false, minimum: 167}, {seen: true, minimum: 188}])(
    'uses a lower row only below the unsplit floor, including a late inset without notices, Seen=$seen', async ({seen, minimum}) => {
        const callbacks = observeSizes();
        const {modalEl, beside, area} = fixture(seen);
        const setHeight = (height: number) => {
            viewport.height = height;
            vi.mocked(modalEl.getBoundingClientRect).mockReturnValue(new DOMRect(0, 10, 852, height));
            viewport.dispatchEvent(new Event('resize'));
        };
        setHeight(minimum);
        await frame();await frame();
        expect(beside()).toBe(false);
        const probe = modalEl.querySelector<HTMLElement>('.library-note-safe-inset')!;
        vi.spyOn(probe, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, 21));
        callbacks.get(probe)!();await frame();
        expect(beside()).toBe(true);
        expect(modalEl.style.getPropertyValue(edge)).toBe('56px');
        expect(modalEl.classList.contains(upper)).toBe(false);
        const {stack} = notice(145);
        await frame();
        expect(modalEl.classList.contains(upper)).toBe(true);
        stack.remove();await frame();
        expect(beside()).toBe(true);
        expect(modalEl.classList.contains(upper)).toBe(false);
        setHeight(minimum + 21);await frame();
        expect(beside()).toBe(false);
        expect(document.activeElement).toBe(area);
        expect([area.selectionStart, area.selectionEnd]).toEqual([2, 6]);
    });

it.each(['insertText', 'insertFromPaste', 'compositionend', 'wheel', 'touchstart', 'pointerdown', 'scroll', 'save only', 'return to bottom'])(
    'follows only an active end edit through the first split and a narrower upper row, %s', async kind => {
        const callbacks = observeSizes();
        const {area, modalEl, beside} = fixture();
        const above = () => modalEl.classList.contains(upper);
        area.style.lineHeight = '24px';
        area.style.padding = '4px 12px';
        Object.defineProperties(area, {
            clientHeight: {get: () => beside() ? 44 : 56},
            clientWidth: {get: () => above() ? 358 : beside() ? 412 : 580},
            scrollHeight: {get: () => above() ? 1172 : beside() ? 596 : 584},
        });
        await frame();await frame();
        if (kind === 'compositionend') area.dispatchEvent(new Event('compositionstart'));
        area.value = Array.from({length: 24}, (_, i) => (i + 1) + '. Check the old buoy at the edge of the harbor.').join('\n');
        const end = area.value.length;
        area.setSelectionRange(end, end);
        area.scrollTop = 521 + 1 / 3;
        if (kind === 'compositionend') area.dispatchEvent(new Event('compositionend'));
        else if (kind !== 'save only') area.dispatchEvent(new InputEvent('input', {inputType: kind === 'insertFromPaste' ? kind : 'insertText'}));
        area.dispatchEvent(new Event('scroll'));
        if (kind === 'wheel' || kind === 'touchstart' || kind === 'pointerdown') area.dispatchEvent(new Event(kind));
        if (kind === 'scroll' || kind === 'return to bottom') {
            area.scrollTop = 518;area.dispatchEvent(new Event('scroll'));
            if (kind === 'return to bottom') {area.scrollTop = 528;area.dispatchEvent(new Event('scroll'));}
        }
        const prior = area.scrollTop;
        document.dispatchEvent(new Event('selectionchange'));
        await frame();
        expect(area.scrollTop).toBe(prior);
        const follow = ['insertText', 'insertFromPaste', 'compositionend', 'return to bottom'].includes(kind);
        const {bounds, box} = notice(145);
        await frame();
        expect(beside()).toBe(true);
        area.style.padding = '10px 12px';
        callbacks.get(area)!();await frame();
        expect(area.scrollTop).toBe(follow ? 552 : prior);
        bounds.mockReturnValue(new DOMRect(71, 69, 710, 110));
        box.classList.add('library-toast');
        await frame();expect(above()).toBe(true);
        callbacks.get(area)!();await frame();
        expect(area.scrollTop).toBe(follow ? 1128 : prior);
        expect([area.selectionStart, area.selectionEnd]).toEqual([end, end]);
    });

it.each(['unchanged', 'changed selection', 'replaced text', 'resumed input'])(
    'keeps the active last line across 412×56 → 412×44 → 358×44, %s', async kind => {
        const callbacks = observeSizes();
        const {area, modalEl, beside} = fixture();
        const above = () => modalEl.classList.contains(upper);
        const short = () => area.style.getPropertyValue(cap) === '44px';
        area.style.lineHeight = '24px';
        area.style.padding = '4px 12px';
        Object.defineProperties(area, {
            clientHeight: {get: () => short() ? 44 : 56},
            clientWidth: {get: () => above() ? 358 : beside() ? 412 : 580},
            scrollHeight: {get: () => above() ? 1172 : short() ? 596 : 584},
        });
        const {box, bounds} = notice(137);
        await frame();await frame();
        callbacks.get(area)!();await frame();
        expect([area.clientWidth, area.clientHeight]).toEqual([412, 56]);
        area.value = 'A line of text.\n'.repeat(23) + 'Last line.';
        area.setSelectionRange(area.value.length, area.value.length);
        area.dispatchEvent(new InputEvent('input', {inputType: 'insertFromPaste'}));
        area.scrollTop = 521 + 1 / 3;
        area.dispatchEvent(new Event('scroll'));
        if (kind === 'resumed input') {
            area.dispatchEvent(new WheelEvent('wheel', {deltaY: -10}));
            area.value += '!';
            area.dispatchEvent(new InputEvent('input', {inputType: 'insertText'}));
        }
        const oldTop = area.scrollTop;
        bounds.mockReturnValue(new DOMRect(71, 69, 710, 76));
        box.classList.add('library-toast');
        await frame();
        expect([area.clientWidth, area.clientHeight]).toEqual([412, 44]);
        area.style.padding = '10px 12px';
        if (kind === 'changed selection') area.setSelectionRange(4, 8, 'backward');
        if (kind === 'replaced text') area.value = area.value.replace('Last', 'Next');
        const follow = kind === 'unchanged' || kind === 'resumed input';
        callbacks.get(area)!();await frame();
        expect(area.scrollTop).toBe(follow ? 552 : oldTop);
        viewport.height = 168;
        vi.mocked(modalEl.getBoundingClientRect).mockReturnValue(new DOMRect(0, 10, 852, 168));
        viewport.dispatchEvent(new Event('resize'));await frame();
        callbacks.get(area)!();await frame();
        expect([area.clientWidth, area.clientHeight]).toEqual([358, 44]);
        expect(area.scrollTop).toBe(follow ? 1128 : oldTop);
    });

it.each([
    {seen: true, height: 188, port: 44.2},
    {seen: true, height: 195, port: 51.2},
    {seen: false, height: 167, port: 44},
    {seen: false, height: 174, port: 51},
])('fits the inline field from either edge without fractional jitter at $height px, Seen=$seen', async ({seen, height, port}) => {
    viewport.height = height;
    const {modalEl, area, body, beside} = fixture(seen);
    vi.mocked(modalEl.getBoundingClientRect).mockReturnValue(new DOMRect(0, 10, 852, height));
    const top = seen ? 79 : 66;
    vi.mocked(body.getBoundingClientRect).mockReturnValue(new DOMRect(75, top, 702, port));
    await frame();await frame();
    expect(beside()).toBe(false);
    const reveal = async () => {document.dispatchEvent(new Event('selectionchange'));await frame();};
    for (const side of [-1, 1]) {
        body.scrollTop = 200 + side * 80;
        await reveal();
        const field = area.getBoundingClientRect();
        expect(field.height).toBe(44);
        expect(field.top - top).toBeCloseTo((port - 44) / 2);
        expect(top + port - field.bottom).toBeCloseTo((port - 44) / 2);
        // Simulate a fractional scroll offset at either edge after native rounding.
        body.scrollTop += side * ((port - 44) / 2 + 0.25);
        const settled = body.scrollTop;
        await reveal();await reveal();
        expect(body.scrollTop).toBe(settled);
    }
});

it('creates the measurement inset detached in the modal owner realm', async () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const doc = frame.contentDocument!, win = doc.defaultView!;
    const {installObsidianDom}=await vi.importActual<typeof import('./obsidian-mock')>('./obsidian-mock');
    installObsidianDom(win);
    const mainFactory=vi.spyOn(window,'createDiv'), factory=vi.spyOn(win,'createDiv');
    const modal = doc.body.appendChild(doc.createElement('div'));
    const tracker = followQuickNote(modal, () => {}, () => () => {});
    try {
        expect(mainFactory).not.toHaveBeenCalled();
        expect(factory).toHaveBeenCalledTimes(1);
        const inset=factory.mock.results[0].value;
        expect(inset.ownerDocument).toBe(doc);
        expect(inset.parentNode).toBeNull();
        expect(inset.className).toBe('library-note-safe-inset');
    } finally {tracker.dispose(); frame.remove();}
});
