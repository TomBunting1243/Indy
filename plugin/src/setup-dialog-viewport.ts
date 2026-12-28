/** HTML dialogs live in the top layer, outside MobileSheetPresentation.
 * The software keyboard can shrink and pan only the visual viewport. */
export function bindSetupDialogViewport(dialog: HTMLDialogElement, signal: AbortSignal) {
    const doc = dialog.ownerDocument, win = doc.defaultView, viewport = win?.visualViewport;
    if (!win || !viewport || !doc.body.classList.contains('is-mobile')) return;
    const folder = dialog.matches('.library-media-folder-dialog:not(.library-search-playlist)');
    const createField = 'form.setup-create:has(> .setup-destination) > :is(input, select)';
    let frame = 0;
    function update() {
        frame = 0;
        if (!viewport || !dialog.open || signal.aborted) return;
        dialog.setCssProps({
            '--library-sheet-top': viewport.offsetTop + 'px',
            '--library-sheet-left': viewport.offsetLeft + 'px',
            '--library-sheet-height': viewport.height + 'px',
            '--library-sheet-width': viewport.width + 'px',
        });
        const field = doc.activeElement;
        if (!field?.matches('input, select') || !dialog.contains(field)) return;
        const body = field.closest('.setup-scroll');
        if (!body) return;
        const port = body.getBoundingClientRect(), box = field.getBoundingClientRect();
        if (folder && field.matches(createField)) {
            const form = field.parentElement;
            const message = form?.querySelector('.setup-warning:not(:empty)')
                ?? (field.matches('input') && form?.querySelector('.setup-destination:not([hidden])'));
            // A parent warning can precede the focused name field.
            const end = message ? Math.max(box.bottom, message.getBoundingClientRect().bottom) : box.bottom;
            // Reveal both rows together when possible. A long path remains
            // scrollable below the input without pulling it out of view.
            const bottom = end - box.top <= port.height ? end : box.bottom;
            const gap = Math.min(8, Math.max(0, (port.height - (bottom - box.top)) / 2));
            if (box.top < port.top + gap) body.scrollTop += box.top - port.top - gap;
            else if (bottom > port.bottom - gap) body.scrollTop += bottom - port.bottom + gap;
            return;
        }
        if (box.top < port.top || box.bottom > port.bottom) {
            // Keep the field between the fixed actions and title, even when the
            // landscape scrollport is only a few pixels taller than the input.
            body.scrollTop += (box.top + box.bottom - port.top - port.bottom) / 2;
        }
    }
    const refresh = () => { if (!frame) frame = win.requestAnimationFrame(update); };
    if (folder) {
        dialog.addEventListener('focusin', event => {
            if (event.target instanceof win.Element && event.target.matches(createField)) refresh();
        }, {signal});
        // Capture before the form reveals the preview or clears an error.
        dialog.addEventListener('input', event => {
            if (event.target instanceof win.HTMLInputElement && event.target.matches(createField)
                && (event.target.nextElementSibling?.matches('.setup-destination[hidden]')
                    || event.target.form?.querySelector('.setup-warning:not(:empty)'))) refresh();
        }, {signal, capture: true});
    }
    viewport.addEventListener('resize', refresh, {signal});
    viewport.addEventListener('scroll', refresh, {signal});
    signal.addEventListener('abort', () => { if (frame) win.cancelAnimationFrame(frame); }, {once: true});
    update();
    return refresh;
}

/** The keyboard can still be up when a folder choice returns to review.
 * Keep the focus ring visible now and reveal the whole item as space returns. */
export function focusReturnedFolder(body: HTMLElement, control: HTMLButtonElement, frame: AbortSignal) {
    const doc = body.ownerDocument, win = doc.defaultView;
    const item = control.closest('.setup-item'), path = item?.querySelector('.setup-path');
    if (!win || !item || !path || !doc.body.classList.contains('is-mobile')) {
        control.focus();
        return;
    }
    control.focus({preventScroll: true});
    const watch = new win.AbortController();
    const observer = win.ResizeObserver && new win.ResizeObserver(() => reveal());
    let timer = 0, offset = body.scrollTop, height = body.clientHeight;
    const stop = () => {
        observer?.disconnect();
        win.clearTimeout(timer);
        watch.abort();
    };
    const reveal = () => {
        if (watch.signal.aborted) return;
        if (frame.aborted || doc.activeElement !== control) return stop();
        const port = body.getBoundingClientRect(), box = item.getBoundingClientRect();
        if (box.height <= port.height) {
            const gap = Math.min(8, (port.height - box.height) / 2);
            if (box.top < port.top + gap) body.scrollTop += box.top - port.top - gap;
            else if (box.bottom > port.bottom - gap) body.scrollTop += box.bottom - port.bottom + gap;
            return stop();
        }
        // The path sits above Change in landscape and below it in portrait.
        const button = control.getBoundingClientRect();
        const gap = Math.min(2, Math.max(0, (port.height - button.height) / 2));
        body.scrollTop += path.getBoundingClientRect().top < button.top
            ? button.bottom - port.bottom + gap : button.top - port.top - gap;
        offset = body.scrollTop;
        height = body.clientHeight;
        win.clearTimeout(timer);
        timer = win.setTimeout(stop, 750);
    };
    const options = {signal: watch.signal, passive: true};
    frame.addEventListener('abort', stop, options);
    control.addEventListener('blur', stop, options);
    body.addEventListener('scroll', () => {
        // Ignore our own adjustment and clamping when the port grows.
        if (body.clientHeight === height && body.scrollTop !== offset) stop();
    }, options);
    for (const event of ['pointerdown', 'wheel', 'touchmove', 'keydown']) body.addEventListener(event, stop, options);
    observer?.observe(body);
    reveal();
}
