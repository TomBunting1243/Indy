import type {Component, ToggleComponent} from 'obsidian';

/** Obsidian owns activation. Its native checkbox can settle out of sync after Space. */
export function bindHighlightsQuestions(toggle: ToggleComponent, labelId: string, filter: {questions: boolean},
    change: () => void, scope: Pick<Component, 'register'>, active: () => boolean): () => void {
    const label = toggle.toggleEl, win = label.ownerDocument.defaultView;
    const checkbox = () => label.querySelector<HTMLInputElement>('input[type="checkbox"]');
    label.setAttribute('aria-labelledby', labelId);
    let input = checkbox();
    input?.setAttribute('aria-labelledby', labelId);
    let frame: number | undefined, disposed = false;
    const sync = () => {
        if (!win || disposed || toggle.toggleEl !== label) return;
        const current = checkbox();
        if (current !== input) {
            input = current;
            input?.setAttribute('aria-labelledby', labelId);
        }
        if (!input || frame !== undefined) return;
        frame = win.requestAnimationFrame(() => {
            frame = undefined;
            if (disposed || !active() || !input?.isConnected || toggle.toggleEl !== label || checkbox() !== input) return;
            if (input.checked !== filter.questions) input.checked = filter.questions;
        });
    };
    scope.register(() => {
        disposed = true;
        if (frame !== undefined) win?.cancelAnimationFrame(frame);
    });
    toggle.onChange(value => {filter.questions = value; change(); sync();});
    return () => {toggle.setValue(false); sync();};
}
