import {SuggestModal} from 'obsidian';

/** Keep Obsidian's input, suggestions and keyboard handling. Only resize the
 * owned prompt when a keyboard leaves a short landscape visual viewport. */
export function bindNativePrompt(root: HTMLElement): () => void {
    const doc = root.ownerDocument, win = doc.defaultView;
    if (!win || !doc.body.classList.contains('is-mobile')) return () => {};
    let frame = 0;
    const clear = () => {
        root.classList.remove('library-prompt-short');
        root.style.removeProperty('--library-prompt-top');
        root.style.removeProperty('--library-prompt-height');
    };
    const layout = () => {
        frame = 0;
        const viewport = win.visualViewport;
        const height = viewport?.height ?? win.innerHeight;
        if (height <= 0 || height > 320 || (viewport?.width ?? win.innerWidth) <= height ||
            win.innerWidth <= win.innerHeight || root.classList.contains('library-mobile-sheet')) {
            clear();
            return;
        }
        root.classList.add('library-prompt-short');
        // Absolute positioning starts at the containing block's padding edge.
        // The native modal container may already follow the visual viewport.
        const host = root.offsetParent;
        const origin = host && host !== doc.body
            ? host.getBoundingClientRect().top + host.clientTop - host.scrollTop : -win.scrollY;
        const top = (viewport?.offsetTop ?? 0) - origin;
        root.style.setProperty('--library-prompt-top', top + 'px');
        root.style.setProperty('--library-prompt-height', height + 'px');
    };
    const schedule = () => {if (!frame) frame = win.requestAnimationFrame(layout);};
    const events = [[win.visualViewport, 'resize'], [win.visualViewport, 'scroll'],
        [win, 'orientationchange'], [win, 'resize']] as const;
    for (const [target, name] of events) target?.addEventListener(name, schedule);
    layout();
    schedule();
    return () => {
        for (const [target, name] of events) target?.removeEventListener(name, schedule);
        if (frame) win.cancelAnimationFrame(frame);
        clear();
    };
}

export abstract class NativePrompt<T> extends SuggestModal<T> {
    private releaseViewport?: () => void;
    onOpen(): void {
        void super.onOpen();
        this.releaseViewport ??= bindNativePrompt(this.modalEl);
    }
    onClose(): void {
        this.releaseViewport?.();
        this.releaseViewport = undefined;
        super.onClose();
    }
}
