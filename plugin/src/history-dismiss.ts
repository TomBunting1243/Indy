/**
 * Keep Done in the tab order when the host supplies a visible close icon.
 * Saved items has no other action in its root navigation row.
 */
export function bindHistoryDismiss(root: HTMLElement, done: HTMLElement, signal: AbortSignal, savedRoot = false): void {
    const win = root.ownerDocument.defaultView;
    const target = savedRoot ? done.parentElement : done;
    if (!win || !target || signal.aborted) return;
    const mobile = root.matches('.library-mobile-sheet, .is-mobile *');
    if (!mobile && (!savedRoot || win.matchMedia?.('(any-pointer: coarse)').matches)) return;
    const name = savedRoot ? 'saved-keyboard-dismiss' : 'history-keyboard-dismiss';
    const candidates = () => root.querySelectorAll<HTMLElement>(':scope > .modal-close-button, :scope > .modal-header-button');
    const hasSize = (el: Element) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
    };
    const visible = (el: Element) => {
        if (el.matches('[hidden],[inert]')) return false;
        const style = win.getComputedStyle(el);
        return style.display !== 'none' && style.visibility === 'visible' && style.opacity !== '0';
    };
    const available = (button: HTMLElement) => {
        if (button.matches(':disabled,[disabled],[aria-disabled="true"],.is-disabled') ||
            !visible(button) || !hasSize(button) || win.getComputedStyle(button).pointerEvents === 'none') return false;
        if (button.classList.contains('modal-close-button')) return true;
        // The host can reuse a fixed-size button for another action. Only the button
        // needs pointer events; its decorative X must still be visible.
        return [...button.querySelectorAll('svg.lucide-x')].some(icon => {
            if (!hasSize(icon)) return false;
            for (let el: Element | null = icon; el && el !== button; el = el.parentElement) {
                if (!visible(el)) return false;
            }
            return true;
        });
    };
    const update = () => {
        if (!signal.aborted) target.classList.toggle(name, [...candidates()].some(available));
    };
    // Watch every header button, including those that might later become Close.
    const size = win.ResizeObserver && new win.ResizeObserver(update);
    const state = new win.MutationObserver(records => {
        if (records.some(record => record.type === 'childList')) bind();
        else update();
    });
    const bind = () => {
        size?.disconnect();
        state.disconnect();
        header.disconnect();
        header.observe(root, {childList: true});
        // Host buttons may acquire their class after insertion. Leave the
        // content branch and our own dismissal class changes unobserved.
        for (const child of root.children) {
            if (!child.contains(done)) header.observe(child, {attributeFilter: ['class']});
        }
        for (const el of candidates()) {
            size?.observe(el);
            for (const icon of el.querySelectorAll('svg')) size?.observe(icon);
            state.observe(el, {attributes: true, childList: true, subtree: true});
        }
        update();
    };
    const header = new win.MutationObserver(bind);
    bind();
    signal.addEventListener('abort', () => {header.disconnect(); state.disconnect(); size?.disconnect();}, {once: true});
}
