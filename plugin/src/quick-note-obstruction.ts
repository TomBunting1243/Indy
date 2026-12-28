// Only the focused inline editor owns this adjustment. The floating notice may
// belong to a previously closed sheet, and can be painted by the host itself.
const split = 'library-note-beside-actions';
const edge = '--library-note-obstruction';
const upper = 'library-note-above-notices';
const upperTop = '--library-note-upper-top';
const closeSpace = '--library-note-close-space';
const inline = '.library-qs-note > textarea.library-quick-note-input';
const external = '.notice:not(.library-one-receipt)';

export function followQuickNote(modal: HTMLElement, queue: () => void, trackCaret: (area: HTMLTextAreaElement) => () => void) {
    const doc = modal.ownerDocument, win = doc.defaultView!;
    // The keyboard inset can settle after the viewport. Measure it independently
    // of either layout, including when neither control touches the lower edge.
    const inset = doc.createElement('div');
    inset.className = 'library-note-safe-inset';
    inset.inert = true;
    for (const [name, value] of Object.entries({position: 'absolute', visibility: 'hidden',
        width: '0', height: 'env(safe-area-inset-bottom, 0px)', bottom: '0', right: '0'})) inset.style.setProperty(name, value);
    let mutations: MutationObserver | undefined, sizes: ResizeObserver | undefined;
    let editor: HTMLTextAreaElement | undefined, releaseCaret: (() => void) | undefined;
    let band: {left: number; right: number; top: number; bottom: number} | undefined;
    let gesture: AbortController | undefined;

    // Moving the footer on pointerdown blur can redirect the ensuing click.
    // Observe the end of this one gesture even if the pointer leaves the sheet.
    function down(event: PointerEvent) {
        if (!modal.classList.contains('library-sheet-compact') || event.button !== 0 || !event.isPrimary || (!editor && !(event.target as Element).matches(inline))) return;
        gesture?.abort();
        gesture = new win.AbortController();
        const signal = gesture.signal;
        const release = () => {
            gesture?.abort();
            gesture = undefined;
            queue();
        };
        const end = (e: PointerEvent) => {
            if (e.pointerId !== event.pointerId) return;
            if (e.type === 'pointercancel') return release();
            // A drag can finish without a click. Allow the compatibility click
            // to complete first, including when touch input delays activation.
            const timer = win.setTimeout(release, 400);
            signal.addEventListener('abort', () => win.clearTimeout(timer));
        };
        doc.addEventListener('pointerup', end, {capture: true, signal});
        doc.addEventListener('pointercancel', end, {capture: true, signal});
        modal.addEventListener('click', release, {capture: true, signal});
        win.addEventListener('blur', release, {signal});
    }
    modal.addEventListener('pointerdown', down, true);

    function watch() {
        // The host can replace the entire stack. Observe only direct body
        // children and the notice stacks while this compact editor has focus.
        mutations?.disconnect();
        mutations = new win.MutationObserver(records => {
            if (!records.some(record => record.target !== doc.body ||
                [...record.addedNodes, ...record.removedNodes].some(node => (node as Element).matches?.('.notice-container')))) return;
            if (records.some(record => record.type === 'childList')) watch();
            queue();
        });
        mutations.observe(doc.body, {childList: true});
        const stacks = doc.querySelectorAll('.notice-container');
        for (const stack of stacks) mutations.observe(stack, {subtree: true, childList: true, attributes: true, characterData: true});
        sizes?.disconnect();
        if (win.ResizeObserver) {
            sizes = new win.ResizeObserver(queue);
            sizes.observe(inset);
            for (const node of doc.querySelectorAll('.notice-container, .notice-container .notice')) sizes.observe(node);
        }
    }
    function restore() {
        band = undefined;
        if (!modal.classList.contains(split)) return false;
        modal.classList.remove(split, upper);
        modal.style.removeProperty(upperTop);
        modal.style.removeProperty(closeSpace);
        modal.style.removeProperty(edge);
        return true;
    }
    function reset() {
        gesture?.abort();
        gesture = undefined;
        editor = undefined;
        inset.remove();
        mutations?.disconnect();
        sizes?.disconnect();
        releaseCaret?.();
        releaseCaret = undefined;
        return restore();
    }
    function update() {
        const area = doc.activeElement as HTMLTextAreaElement | null;
        if (!modal.classList.contains('library-sheet-compact') || !area?.matches(inline) ||
            !modal.contains(area) || area.disabled || area.readOnly) return reset();
        const root = modal.getBoundingClientRect();
        if (!root.height || !root.width) return reset();
        if (editor !== area) {
            reset();
            editor = area;
            modal.append(inset);
            // Start before the first split to distinguish typing from manual scrolling.
            if (win.ResizeObserver) releaseCaret = trackCaret(area);
            watch();
        }
        // Keep the original editing band after the field moves clear. Testing
        // the adjusted row would switch the layout back on the next resize.
        const row = area.parentElement!.getBoundingClientRect();
        const field = area.getBoundingClientRect();
        const usual = band ?? {left: row.left - root.left, right: row.right - root.left,
            top: field.top - root.top, bottom: field.bottom - root.top};
        let bottom = root.top, first = root.height, coversEditor = false;
        for (const notice of doc.querySelectorAll<HTMLElement>('.notice-container ' + external)) {
            if (modal.contains(notice)) continue;
            // WAAPI transforms change geometry without a resize notification.
            if (notice.getAnimations?.().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))) queue();
            const b = notice.getBoundingClientRect();
            if (!b.width || !b.height || b.right <= root.left + usual.left || b.left >= root.left + usual.right ||
                b.bottom <= root.top || b.top >= root.bottom) continue;
            const css = win.getComputedStyle(notice);
            if (css.visibility === 'hidden' || css.opacity === '0') continue;
            if (b.top < root.top + usual.bottom && b.bottom > root.top + usual.top) coversEditor = true;
            // A second stacked notice may occupy the destination, even if
            // only the first intersects the original field.
            first = Math.min(first, b.top - root.top);
            bottom = Math.max(bottom, b.bottom);
        }
        const usable = root.height - inset.getBoundingClientRect().height;
        // Unsplit Quick needs 56px header + 44px editor + 67px footer.
        // Seen has a 60.8px header and another 16px of page padding.
        const minimum = modal.classList.contains('library-seen') ? 188 : 167;
        if (!coversEditor && usable >= minimum) return restore();
        const css = win.getComputedStyle(modal), rtl = css.direction === 'rtl';
        const border = parseFloat(rtl ? css.borderLeftWidth : css.borderRightWidth) || 0;
        let reserve = 16;
        for (const header of modal.querySelectorAll(':scope > .modal-header, :scope > .modal-header-button, :scope > .modal-close-button')) {
            const b = header.getBoundingClientRect();
            bottom = Math.max(bottom, b.bottom);
            if (b.width && !header.matches('.modal-header')) {
                reserve = Math.max(reserve, (rtl ? b.right - root.left : root.right - b.left) - border + 10);
            }
        }
        // Keep the lower row whenever 44px fits, even without its usual gap.
        // If both bands are obstructed, expose as much of the row as possible.
        const obstruction = Math.ceil(bottom - root.top);
        const below = Math.max(0, usable - obstruction);
        const above = first < root.height && below < 44 && first > below;
        const top = above ? Math.max(0, Math.round((first - 44) / 2)) + 'px' : '';
        const space = above ? Math.ceil(reserve) + 'px' : '';
        const value = obstruction + 'px';
        if (band && modal.style.getPropertyValue(edge) === value &&
            modal.style.getPropertyValue(upperTop) === top && modal.style.getPropertyValue(closeSpace) === space) return false;
        band = usual;
        modal.style.setProperty(edge, value);
        modal.style.setProperty(upperTop, top);
        modal.style.setProperty(closeSpace, space);
        modal.classList.toggle(upper, above);
        modal.classList.add(split);
        return true;
    }
    return {
        update, reset,
        held: () => !!gesture,
        dispose() {reset(); modal.removeEventListener('pointerdown', down, true);},
    };
}
