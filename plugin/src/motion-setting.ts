import {Setting} from 'obsidian';
import type {LibraryMotionPreference} from './motion-preference';

const description = 'Skip animations and fades in Library on this device. Your system’s reduced motion setting still applies.';

export function mountMotionSetting(parent: HTMLElement, preference: LibraryMotionPreference, root = parent): () => void {
    const releaseDocument = preference.bindSettings(parent.ownerDocument);
    root.setAttribute('data-library-settings', '');
    const name = 'No animations';
    const row = new Setting(parent).setName(name)
        .setDesc(description);
    const win = parent.ownerDocument.defaultView;
    let disposed = false, frame: number | undefined;
    let syncCheckbox = () => {};
    let focusToggle = () => {};
    let report = () => {};
    const choose = (value: boolean) => {
        if (disposed) return;
        preference.choose(value);
        report();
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
            if (!win || !input || frame !== undefined || disposed) return;
            frame = win.requestAnimationFrame(() => {
                frame = undefined;
                // Settings can temporarily detach the whole panel during this frame.
                if (disposed || !input || !parent.contains(row.settingEl) || !row.settingEl.contains(row.controlEl) ||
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
        releaseDocument();
        root.removeAttribute('data-library-settings');
        disposed = true;
        if (frame !== undefined) win?.cancelAnimationFrame(frame);
        row.settingEl.remove();
    };
}
