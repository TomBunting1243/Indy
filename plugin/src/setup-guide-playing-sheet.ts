import {finishModal, type FinishScreen, type FinishSpec} from './finish-sheet';
import {localToday} from './game-edits-core';
import {button} from './kit/button';
import {attachQuickDates} from './quick-dates';
import type {GuideContext} from './setup-guide-model';

export const guideToday = localToday;
const embedded = (source?: string) => source && /^data:image\/(?:jpeg|png|webp);base64,/u.test(source) ? source : undefined;

/** Host the existing finish controls inside the guide's dialog, with no second modal or App. */
export function guideFinish(parent: HTMLElement, ctx: GuideContext, spec: FinishSpec & {quickDates?: boolean}): FinishScreen {
    const modalEl = parent.createDiv({cls: 'ls-practice-sheet library-ui library-kit'});
    const title = modalEl.createEl('h2');
    const contentEl = modalEl.createDiv();
    const {signal, example} = ctx;
    const today = new Date(guideToday() + 'T12:00:00');
    const screen = finishModal({modalEl, contentEl, setTitle(text) {
        title.setText(text);
        title.hidden = !text;
    }}, {
        quickDates: spec.quickDates === false ? undefined : (setting, text, release) => attachQuickDates(setting, text, release, today),
    }, {
        title: example.title, year: example.year ? String(example.year) : '', labelFields: true, ...spec,
        image: embedded(spec.image),
        onPrimary: () => {if (!signal.aborted && modalEl.isConnected) spec.onPrimary?.();},
    });
    const actions = contentEl.querySelector<HTMLElement>('.library-finish-actions')!;
    const cancel = button(actions, {label: 'Cancel', kind: 'secondary', signal, onClick: () => ctx.back()});
    actions.prepend(cancel);
    signal.addEventListener('abort', () => screen.destroy(), {once: true});
    return screen;
}

/** JackPicker owns the footer and the wide preview. Attach only the relevant finish content. */
export function pickerWatchFields(parent: HTMLElement, spec: FinishSpec, compact: boolean): FinishScreen {
    const host = parent.ownerDocument.defaultView!.createDiv();
    const contentEl = host.createDiv({cls: 'library-add-watch'});
    const screen = finishModal({modalEl: host, contentEl, setTitle() { /* JackPicker owns the step title. */ }},
        {quickDates: attachQuickDates}, {...spec, labelFields: true, image: compact ? embedded(spec.image) : undefined, onPrimary: undefined});
    screen.root.querySelector('.library-finish-actions')?.remove();
    if (!compact) screen.root.querySelector('.library-finish-item')?.remove();
    parent.append(screen.root);
    return screen;
}
