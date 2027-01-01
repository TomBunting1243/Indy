import {Setting} from 'obsidian';
import type {LibraryMotionPreference} from './motion-preference';

import {SETTINGS_ROWS} from './settings-catalog';
const {name, desc: description} = SETTINGS_ROWS.motion;

const settingsRoots = new WeakMap<HTMLElement, symbol>();

export function mountMotionSetting(parent: HTMLElement, preference: LibraryMotionPreference, root = parent): () => void {
    const row = new Setting(parent);
    const release = mountMotionRow(row, preference, root, () => parent.contains(row.settingEl));
    return () => { release(); row.settingEl.remove(); };
}

export function mountMotionRow(row: Setting, preference: LibraryMotionPreference, root: HTMLElement,
    current: () => boolean): () => void {
    const doc = row.settingEl.ownerDocument;
    const releaseDocument = preference.bindSettings(doc);
    const token = Symbol('settings-motion');
    settingsRoots.set(root, token);
    root.setAttribute('data-library-settings', '');
    row.setName(name).setDesc(description);
    const win = doc.defaultView;
    let disposed = false, frame: number | undefined;
    let syncCheckbox = () => {};
    let focusToggle = () => {};
    let report = () => {};
    const choose = (value: boolean) => {
        if (disposed || !current()) return;
        preference.choose(value);
        if (!disposed && current()) report();
    };
    row.addToggle(toggle => {
        toggle.toggleEl.setAttribute('aria-label', name);
        focusToggle = () => toggle.toggleEl.focus({preventScroll: true});
        toggle.setValue(preference.enabled).onChange(choose);
        // Space can update the host switch without updating its native checkbox.
        // Let activation finish before mirroring the latest local choice.
        const label = toggle.toggleEl;
        const checkbox = () => label.querySelector<HTMLInputElement>('input[type="checkbox"]');
        let input: HTMLInputElement | null;
        syncCheckbox = () => {
            input = checkbox();
            if (!win || !input || frame !== undefined || disposed || !current()) return;
            frame = win.requestAnimationFrame(() => {
                frame = undefined;
                // Settings can temporarily detach the whole panel during this frame.
                if (disposed || !input || !current() || !row.settingEl.contains(row.controlEl) ||
                    !row.controlEl.contains(label) || toggle.toggleEl !== label || checkbox() !== input) return;
                if (input.checked !== preference.enabled) input.checked = preference.enabled;
            });
        };
    });
    const status = row.controlEl.createSpan({attr: {role: 'status', 'aria-live': 'polite'}});
    row.addButton(button => {
        const retry = button.buttonEl;
        retry.setAttribute('data-library-action', 'retry-motion');
        button.setButtonText('Try again').onClick(() => {
            if (preference.unsaved) choose(preference.enabled);
        });
        report = () => {
            syncCheckbox();
            status.textContent = preference.unsaved ? 'Applied for this session. Couldn’t save the preference on this device.' : '';
            if (!preference.unsaved && retry.ownerDocument.activeElement === retry) focusToggle();
            retry.hidden = !preference.unsaved;
        };
        report();
    });
    return () => {
        if (disposed) return;
        disposed = true;
        releaseDocument();
        if (settingsRoots.get(root) === token) {
            settingsRoots.delete(root);
            root.removeAttribute('data-library-settings');
        }
        if (frame !== undefined) win?.cancelAnimationFrame(frame);
    };
}
