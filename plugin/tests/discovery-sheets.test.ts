import {afterEach, expect, it, vi} from 'vitest';
import {installObsidianDom} from './obsidian-mock';
import {LibrarySearchModal} from '../src/library-search';
import {MonthJumpPicker, setLiveJump} from '../src/timeline-month-jump';
import {bindHistoryDismiss} from '../src/history-dismiss';

vi.mock('obsidian', async original => {
    const host = await original<typeof import('./obsidian-mock')>();
    return {...host, SuggestModal: class extends host.SuggestModal<unknown> {
        scope = new host.Scope();
        setPlaceholder(value: string) { this.inputEl.placeholder = value; }
        onClose() {}
    }};
});

installObsidianDom();
afterEach(() => {
    document.body.replaceChildren();
    document.body.className = '';
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('keeps the desktop example and shortens only the handheld search placeholder', () => {
    const search = () => new LibrarySearchModal({} as never, {} as never).inputEl.placeholder;
    expect(search()).toContain('kind:movie director:');
    document.body.classList.add('is-mobile');
    expect(search()).toBe('Search your library');
});

it.each(['choice first','close first','escape'])('returns month focus after native close (%s)', phase => {
    vi.useFakeTimers();
    const container = document.body.createDiv();
    const trigger = container.createEl('button'), heading = container.createEl('button');
    const january = {key:'2026-01', label:'January 2026', count:3};
    const picker = new MonthJumpPicker({} as never, container, [january], trigger);
    expect(picker.getSuggestions('jan 2026')).toEqual([january]);
    const jump = vi.fn(() => { heading.focus(); return true; });
    setLiveJump(container, jump);
    if (phase === 'choice first') picker.onChooseSuggestion(january);
    vi.runOnlyPendingTimers();
    expect(jump).not.toHaveBeenCalled();
    picker.onClose();
    if (phase === 'close first') picker.onChooseSuggestion(january);
    expect(jump).not.toHaveBeenCalled();
    vi.runOnlyPendingTimers();
    if (phase === 'escape') expect(jump).not.toHaveBeenCalled();
    else expect(jump).toHaveBeenCalledExactlyOnceWith('2026-01');
    expect(document.activeElement).toBe(phase === 'escape' ? trigger : heading);
});

it.each([false, true])('keeps Done available when the host close disappears (saved root %s)', async saved => {
    const owner = document.body.createDiv('library-mobile-sheet');
    const nav = owner.createDiv(), done = nav.createEl('button');
    const target = saved ? nav : done;
    const name = saved ? 'saved-keyboard-dismiss' : 'history-keyboard-dismiss';
    const life = new AbortController();
    bindHistoryDismiss(owner, done, life.signal, saved);
    expect(target.classList.contains(name)).toBe(false);
    const close = owner.createDiv('modal-header-button');
    close.innerHTML = '<svg class="lucide-x"></svg>';
    vi.spyOn(close.querySelector('svg')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 18, 18));
    vi.spyOn(close, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 44, 44));
    await Promise.resolve();
    expect(target.classList.contains(name)).toBe(true);
    expect(done.tabIndex).toBe(0);
    close.hidden = true;
    await Promise.resolve();
    expect(target.classList.contains(name)).toBe(false);
    life.abort();
    close.hidden = false;
    await Promise.resolve();
    expect(target.classList.contains(name)).toBe(false);
});

it.each([false, true])('tracks a changing host glyph without moving keyboard focus (saved root %s)', async saved => {
    const owner = document.body.createDiv('library-mobile-sheet');
    const nav = owner.createDiv('history-nav');
    const leading = saved ? null : nav.createEl('button', {text: 'Find a title'});
    const done = nav.createEl('button', {text: 'Done'});
    const target = saved ? nav : done;
    const name = saved ? 'saved-keyboard-dismiss' : 'history-keyboard-dismiss';
    const close = owner.createEl('button', {cls: 'modal-header-button'});
    vi.spyOn(close, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 44, 44));
    const wrapper = close.createSpan();
    wrapper.innerHTML = '<svg aria-hidden="true" class="lucide-menu" style="pointer-events:none"></svg>';
    const icon = wrapper.querySelector('svg')!;
    vi.spyOn(icon, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 18, 18));
    const life = new AbortController();
    done.focus();
    bindHistoryDismiss(owner, done, life.signal, saved);
    const check = async (collapsed: boolean) => {
        await Promise.resolve();
        expect(target.classList.contains(name)).toBe(collapsed);
        expect(nav.classList.contains('saved-keyboard-dismiss')).toBe(saved && collapsed);
        expect(leading?.classList.contains(name)).toBeFalsy();
        expect(done.tabIndex).toBe(0);
        expect(document.activeElement).toBe(done);
    };
    await check(false);
    for (const glyph of ['lucide-x', 'lucide-menu', 'lucide-x']) {
        icon.setAttribute('class', glyph);
        await check(glyph === 'lucide-x');
    }
    for (const el of [icon, wrapper, close]) {
        el.style.opacity = '0'; await check(false);
        el.style.opacity = ''; await check(true);
        el.style.visibility = 'hidden'; await check(false);
        el.style.visibility = ''; await check(true);
        el.setAttribute('hidden', ''); await check(false);
        el.removeAttribute('hidden'); await check(true);
    }
    for (const attr of ['disabled', 'inert', 'aria-disabled']) {
        close.setAttribute(attr, 'true'); await check(false);
        close.removeAttribute(attr); await check(true);
    }
    close.style.pointerEvents = 'none'; await check(false);
    close.style.pointerEvents = ''; await check(true);
    life.abort();
});

it('rebinds the size observer when a nested X is replaced and releases it on abort', async () => {
    const observed = new Set<Element>();
    let resize!: () => void;
    vi.stubGlobal('ResizeObserver', class {
        constructor(callback: () => void) {resize = callback;}
        observe(el: Element) {observed.add(el);}
        disconnect() {observed.clear();}
    });
    const owner = document.body.createDiv('library-mobile-sheet');
    const done = owner.createDiv().createEl('button');
    const close = owner.createDiv('modal-header-button');
    vi.spyOn(close, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 44, 44));
    const wrapper = close.createSpan();
    const replace = () => {
        wrapper.innerHTML = '<span><svg class="lucide-x"></svg></span>';
        return wrapper.querySelector('svg')!;
    };
    const first = replace();
    const life = new AbortController();
    bindHistoryDismiss(owner, done, life.signal);
    const collapsed = () => done.classList.contains('history-keyboard-dismiss');
    expect(collapsed()).toBe(false);
    const second = replace();
    const bounds = vi.spyOn(second, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 18, 18));
    await Promise.resolve();
    expect(observed.has(first)).toBe(false);
    expect(observed.has(second)).toBe(true);
    expect(collapsed()).toBe(true);
    bounds.mockReturnValue(new DOMRect(0, 0, 0, 18));
    resize();
    expect(collapsed()).toBe(false);
    life.abort();
    expect(observed.size).toBe(0);
    bounds.mockReturnValue(new DOMRect(0, 0, 18, 18));
    second.setAttribute('class', 'lucide-x muted');
    owner.createDiv('modal-close-button');
    await Promise.resolve();
    expect(observed.size).toBe(0);
    expect(collapsed()).toBe(false);
});

it('accepts a dedicated host close without an SVG only as a direct child', async () => {
    const owner = document.body.createDiv('library-mobile-sheet');
    const nav = owner.createDiv(), back = nav.createEl('button', {text: 'Back'}), done = nav.createEl('button');
    const close = nav.createDiv('modal-close-button');
    vi.spyOn(close, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 44, 44));
    const life = new AbortController();
    bindHistoryDismiss(owner, done, life.signal);
    expect(done.classList.contains('history-keyboard-dismiss')).toBe(false);
    owner.append(close);
    await Promise.resolve();
    expect(done.classList.contains('history-keyboard-dismiss')).toBe(true);
    expect(nav.classList.contains('saved-keyboard-dismiss')).toBe(false);
    expect(back.hidden).toBe(false);
    close.remove();
    await Promise.resolve();
    expect(done.classList.contains('history-keyboard-dismiss')).toBe(false);
    life.abort();
});
