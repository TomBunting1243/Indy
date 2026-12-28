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

it.each([false, true])('retries only the latest choice and restores toggle focus (initial %s)', initial => {
    installObsidianDom();
    vi.spyOn(Setting.prototype, 'addToggle').mockImplementation(function (this: Setting, build) {
        const toggle = new ToggleComponent(this.controlEl);
        toggle.toggleEl.tabIndex = 0;
        build(toggle as never);
        return this;
    });
    vi.spyOn(Setting.prototype, 'addButton').mockImplementation(function (this: Setting, build) {
        build(new ButtonComponent(this.controlEl) as never);
        return this;
    });
    let stored: unknown = initial, failing = true;
    const saveLocalStorage = vi.fn((_key: string, value: unknown) => {
        if (failing) throw Error('Unavailable');
        stored = value;
    });
    const preference = connect({loadLocalStorage: () => stored, saveLocalStorage});
    const changed = vi.fn();
    cleanup.push(onLibraryMotionChange(document, changed));
    cleanup.push(mountMotionSetting(document.body, preference));
    const toggle = document.body.querySelector<HTMLElement>('[aria-label="No animations"]')!;
    const retry = document.body.querySelector<HTMLButtonElement>('[data-library-action="retry-motion"]')!;
    const status = document.body.querySelector('[role=status]')!;
    expect(retry.hidden).toBe(true);
    for (const choice of [!initial, initial]) {
        toggle.click();
        expect(libraryMotionReduced(document)).toBe(choice);
        expect(retry.hidden).toBe(false);
        expect(status.textContent).toContain('Applied for this session');
    }
    retry.focus();
    failing = false;
    retry.click();
    expect(saveLocalStorage.mock.calls).toEqual([[key, initial ? null : true], [key, initial || null], [key, initial || null]]);
    expect(changed.mock.calls).toEqual([[!initial], [initial]]);
    expect(status.textContent).toBe('');
    expect(retry.hidden).toBe(true);
    expect(document.activeElement).toBe(toggle);
    retry.click();
    expect(saveLocalStorage).toHaveBeenCalledTimes(3);
});
