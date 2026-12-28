import {afterEach, expect, it, vi} from 'vitest';
import {connectLibraryMotion, libraryMotionReduced, onLibraryMotionChange} from '../src/motion-preference';
import {mountMotionSetting} from '../src/motion-setting';
import {ButtonComponent, installObsidianDom, Setting, ToggleComponent} from './obsidian-mock';

const key = 'jack-library.no-animations.v1';
const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const release of cleanup.splice(0).reverse()) release();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

function connect(storage: Parameters<typeof connectLibraryMotion>[0]) {
    const preference = connectLibraryMotion(storage, {
        containerEl: document.body, iterateAllLeaves: vi.fn(), on: vi.fn(), offref: vi.fn(),
    } as never);
    cleanup.push(preference.dispose);
    return preference;
}

it.each([false, true])('clears the local choice without a warning across reload (system reduction %s)', system => {
    const media = Object.assign(new EventTarget(), {matches: system});
    vi.stubGlobal('matchMedia', () => media);
    let stored: unknown = null;
    const storage = {
        loadLocalStorage: () => stored,
        // The host reads a cleared or false entry as null.
        saveLocalStorage: vi.fn((_key: string, value: unknown) => {stored = value === false ? null : value;}),
    };
    const preference = connect(storage);
    expect(preference.enabled).toBe(false);
    expect(libraryMotionReduced(document)).toBe(system);
    expect(storage.saveLocalStorage).not.toHaveBeenCalled();
    const changed = vi.fn();
    cleanup.push(onLibraryMotionChange(document, changed));
    preference.choose(true);
    expect(preference.unsaved).toBe(false);
    expect(libraryMotionReduced(document)).toBe(true);
    preference.choose(false);
    expect(preference.unsaved).toBe(false);
    expect(preference.enabled).toBe(false);
    expect(libraryMotionReduced(document)).toBe(system);
    expect(storage.saveLocalStorage.mock.calls).toEqual([[key, true], [key, null]]);
    expect(changed.mock.calls).toEqual(system ? [] : [[true], [false]]);
    preference.dispose();
    const reopened = connect(storage);
    expect(reopened.enabled).toBe(false);
    expect(reopened.unsaved).toBe(false);
    expect(libraryMotionReduced(document)).toBe(system);
    media.matches = false;
    media.dispatchEvent(new Event('change'));
    expect(libraryMotionReduced(document)).toBe(false);
    expect(changed.mock.calls).toEqual(system ? [] : [[true], [false]]);
});

it.each([true, false, null, undefined, 0, '', 'false', 'true', NaN, {}])('verifies exact motion readback %j', value => {
    const preference = connect({loadLocalStorage: () => value, saveLocalStorage: vi.fn()});
    expect(preference.enabled).toBe(value === true);
    preference.choose(true);
    expect(preference.unsaved).toBe(value !== true);
    preference.choose(false);
    expect(preference.unsaved).toBe(value !== null && value !== false);
});

it.each([
    {loadLocalStorage: () => null},
    {saveLocalStorage: vi.fn()},
    {loadLocalStorage: () => {throw Error('Unavailable');}, saveLocalStorage: vi.fn()},
    {loadLocalStorage: () => null, saveLocalStorage: () => {throw Error('Unavailable');}},
])('retains a session choice and reports unavailable storage ($#)', storage => {
    const preference = connect(storage);
    for (const choice of [true, false]) {
        preference.choose(choice);
        expect(preference.unsaved).toBe(true);
        expect(libraryMotionReduced(document)).toBe(choice);
    }
});

function panel(preference: ReturnType<typeof connect>, parent = document.body) {
    const frames = new Map<number, FrameRequestCallback>();
    let serial = 0;
    const win = parent.ownerDocument.defaultView!;
    vi.spyOn(win, 'requestAnimationFrame').mockImplementation(callback => {frames.set(++serial, callback); return serial;});
    vi.spyOn(win, 'cancelAnimationFrame').mockImplementation(id => {frames.delete(id);});
    const flush = () => {
        const queued = [...frames.values()];
        frames.clear();
        for (const callback of queued) callback(0);
    };
    installObsidianDom();
    vi.spyOn(Setting.prototype, 'addToggle').mockImplementation(function (this: Setting, build) {
        const toggle = new ToggleComponent(this.controlEl);
        toggle.toggleEl.tabIndex = 0;
        // The host owns Space. Its wrapper changes, but native checked can stay at its old value.
        const input = toggle.toggleEl.createEl('input', {attr: {type: 'checkbox'}});
        input.tabIndex = -1;
        toggle.toggleEl.addEventListener('keydown', event => {
            if (event.code === 'Space') toggle.onClick();
        });
        build(toggle as never);
        return this;
    });
    vi.spyOn(Setting.prototype, 'addButton').mockImplementation(function (this: Setting, build) {
        build(new ButtonComponent(this.controlEl) as never);
        return this;
    });
    const release = mountMotionSetting(parent, preference);
    cleanup.push(release);
    const toggle = parent.querySelector<HTMLElement>('[aria-label="No animations"]')!;
    const input = toggle.querySelector('input')!;
    const retry = parent.querySelector<HTMLButtonElement>('[data-library-action="retry-motion"]')!;
    const status = parent.querySelector('[role=status]')!;
    const space = () => toggle.dispatchEvent(new KeyboardEvent('keydown', {code: 'Space', key: ' ', bubbles: true}));
    return {frames, flush, toggle, input, retry, status, space, release};
}

it.each([false, true])('retries only the latest choice and restores toggle focus (initial %s)', initial => {
    let stored: unknown = initial, failing = true;
    const saveLocalStorage = vi.fn((_key: string, value: unknown) => {
        if (failing) throw Error('Unavailable');
        stored = value;
    });
    const preference = connect({loadLocalStorage: () => stored, saveLocalStorage});
    const changed = vi.fn();
    cleanup.push(onLibraryMotionChange(document, changed));
    const {toggle, retry, status, input, flush} = panel(preference);
    flush();
    expect(retry.hidden).toBe(true);
    for (const choice of [!initial, initial]) {
        input.click();
        flush();
        expect(libraryMotionReduced(document)).toBe(choice);
        expect(retry.hidden).toBe(false);
        expect(status.textContent).toContain('Applied for this session');
    }
    input.checked = !initial;
    retry.focus();
    failing = false;
    retry.click();
    flush();
    expect(input.checked).toBe(initial);
    expect(saveLocalStorage.mock.calls).toEqual([[key, initial ? null : true], [key, initial || null], [key, initial || null]]);
    expect(changed.mock.calls).toEqual([[!initial], [initial]]);
    expect(status.textContent).toBe('');
    expect(retry.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
    retry.click();
    expect(saveLocalStorage).toHaveBeenCalledTimes(3);
});

it.each([false, true])('mirrors the local choice after Space and pointer changes (system reduction %s)', system => {
    vi.stubGlobal('matchMedia', () => ({matches: system}));
    let stored: unknown = null;
    const saveLocalStorage = vi.fn((_key: string, value: unknown) => {stored = value;});
    const preference = connect({loadLocalStorage: () => stored, saveLocalStorage});
    const {toggle, input, flush, space, frames} = panel(preference);
    const changed = vi.fn();
    input.addEventListener('input', changed);
    input.addEventListener('change', changed);
    toggle.focus();
    const check = (enabled: boolean) => {
        flush();
        expect(preference.enabled).toBe(enabled);
        expect(toggle.classList.contains('is-enabled')).toBe(enabled);
        expect(input.checked).toBe(enabled);
        expect(libraryMotionReduced(document)).toBe(enabled || system);
        expect(toggle.tabIndex).toBe(0);
        expect(input.tabIndex).toBe(-1);
        expect(toggle.querySelector('[role=switch], [aria-checked]')).toBeNull();
        expect(toggle.hasAttribute('aria-checked')).toBe(false);
        expect(toggle.hasAttribute('role')).toBe(false);
        expect(document.activeElement).toBe(toggle);
    };
    check(false);
    space(); check(true);
    space(); check(false);
    expect(changed).not.toHaveBeenCalled();
    input.click(); check(true);
    space(); check(false);
    space(); space(); space();
    expect(frames.size).toBe(1);
    check(true);
    expect(saveLocalStorage).toHaveBeenCalledTimes(7);
    expect(changed).toHaveBeenCalledTimes(2);
});

it('reconciles a saved choice mounted before the panel is attached', () => {
    const parent = document.createElement('div');
    const {input, flush} = panel(connect({loadLocalStorage: () => true}), parent);
    document.body.append(parent);
    flush();
    expect(input.checked).toBe(true);
});

it.each(['detached', 'replaced', 'disposed'])('leaves an obsolete motion input untouched when %s', reason => {
    const {input, space, frames, release, flush} = panel(connect({}));
    flush();
    space();
    const [queued] = frames.values();
    expect(queued).toBeTypeOf('function');
    const replacement = input.cloneNode() as HTMLInputElement;
    if (reason === 'detached') input.remove();
    if (reason === 'replaced') {input.replaceWith(replacement); document.body.append(input);}
    if (reason === 'disposed') {
        const row = input.closest('.setting-item') ?? input.parentElement!;
        release();
        document.body.append(row);
        expect(frames.size).toBe(0);
    }
    queued(0);
    expect(input.checked).toBe(false);
    expect(replacement.checked).toBe(false);
});

it('reconciles an intact panel while detached even if reattached after its only frame', () => {
    const parent = document.body.appendChild(document.createElement('div'));
    const {input, flush, frames, space} = panel(connect({}), parent);
    flush();
    space();
    parent.remove();
    flush();
    expect(frames.size).toBe(0);
    document.body.append(parent);
    expect(input.checked).toBe(true);
});

it.each(['row', 'control'])('ignores a motion %s removed from its owner before the frame', part => {
    const parent = document.body.appendChild(document.createElement('div'));
    const {toggle, input, flush, space} = panel(connect({}), parent);
    flush();
    space();
    const removed = part === 'row' ? parent.firstElementChild! : toggle.parentElement!;
    removed.remove();
    flush();
    expect(input.checked).toBe(false);
});
