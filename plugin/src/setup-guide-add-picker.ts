import {setIcon} from 'obsidian';
import JackPicker from '../vendor/add-media/JackPicker.js';
import type {Lens} from './lens';
import {drawGuideCover} from './setup-guide-images';
import {openGuideMenu} from './setup-guide-status';
import type {GuideExample, GuideMedium} from './setup-guide-model';

export interface PracticeStep {
    root: HTMLElement;
    primary: HTMLButtonElement;
    setPrimary(label: string, enabled: boolean): void;
    close(): void;
}

export interface PracticePicker {
    root: HTMLElement;
    input: HTMLInputElement;
    hasAside: boolean;
    readonly items: GuideExample[];
    setLens(lens: Lens): void;
    refresh(): void;
    refreshFooter(): void;
    peek(row: GuideExample): void;
    refreshPreview(): void;
    dismissPreview(): boolean;
    dismissSuggestions(): boolean;
    changeLayout(compact: boolean): void;
    mountStepPreview(parent: HTMLElement, row: GuideExample): () => void;
    destroy(): void;
}

interface PickerApi {
    mount(parent: HTMLElement, config: Record<string, unknown>): PracticePicker;
    showStep(parent: HTMLElement, config: Record<string, unknown>): PracticeStep;
    form(api: {setIcon: typeof setIcon}): {
        section(parent: HTMLElement, label: string): HTMLElement;
        chips(parent: HTMLElement, options: {value: string; label: string}[], value: string, changed: (value: string) => void): {el: HTMLElement};
    };
}

interface Illustration {
    medium: GuideMedium;
    key: string;
}

type PracticeFactory = (options: {practice: {
    preferences: Map<string, unknown>;
    drawCover(parent: HTMLElement, item: Illustration): void;
}}) => PickerApi;

// Use the production picker's menu definitions inside the dialog's top layer.
export function practicePicker(host: HTMLElement, signal: AbortSignal, preferences = new Map<string, unknown>()) {
    let anchor: HTMLElement | null = null;
    function capture(e: Event) {
        const target = e.target as Element;
        anchor = target.closest<HTMLElement>('button,[role="button"]');
    }
    host.addEventListener('click', capture, {capture: true, signal});
    host.addEventListener('keydown', capture, {capture: true, signal});

    class Entry {
        label = '';
        checked?: boolean;
        disabled?: boolean;
        icon?: string;
        run: () => void = () => undefined;
        setTitle(title: string | DocumentFragment) {
            this.label = typeof title === 'string' ? title : title.textContent ?? '';
            return this;
        }
        setChecked(value: boolean) {this.checked = value; return this;}
        setDisabled(value: boolean) {this.disabled = value; return this;}
        setIcon(name: string) {this.icon = name; return this;}
        onClick(action: () => void) {this.run = action; return this;}
    }
    class Menu {
        entries: Entry[] = [];
        addItem(configure: (entry: Entry) => void) {
            const entry = new Entry();
            configure(entry);
            this.entries.push(entry);
            return this;
        }
        addSeparator() {return this;}
        showAtPosition() {
            if (signal.aborted || !anchor?.isConnected || !host.contains(anchor)) return;
            const name = anchor.getAttribute('aria-label') || anchor.textContent?.trim() || 'Options';
            anchor.setAttr('aria-haspopup', 'menu');
            openGuideMenu(anchor, signal, name, this.entries);
        }
    }

    const picker = (JackPicker as unknown as PracticeFactory)({practice: {
        preferences,
        drawCover(parent, item) {
            drawGuideCover(parent, item.medium, item.key === 'alternate');
        },
    }});
    return {picker, obsidian: {setIcon, Menu}};
}
