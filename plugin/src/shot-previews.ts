interface ShotControls {
    cancel: HTMLButtonElement;
    primary: HTMLButtonElement;
    destination?: HTMLElement;
}

/** Only a final empty result can retire the actions. Keep the existing dismissal
 * handler and button even when the phone has moved the footer outside the body. */
export function closeOnlyShots({cancel, primary, destination}: ShotControls, message: HTMLElement) {
    primary.remove();
    destination?.remove();
    cancel.setText('Close');
    cancel.addClass('library-shots-close');
    message.scrollIntoView?.({block: 'start'});
}

/** Keep the original buttons in place as lazy previews settle. Loading one
 * image must not enable other tiles or rebuild the current selection. */
export function shotPreviews(grid: HTMLElement, kind: 'stills' | 'screenshots', total: number, controls: ShotControls) {
    const status = grid.ownerDocument.createElement('div');
    status.className = 'library-shots-status';
    status.setAttribute('role', 'status');
    grid.after(status);
    let failed = 0;
    return (tile: HTMLButtonElement, url: string) => {
        tile.disabled = true;
        const img = tile.createEl('img', {attr: {alt: '', loading: 'lazy', decoding: 'async'}});
        const loaded = () => {
            img.removeEventListener('error', unavailable);
            tile.addClass('is-loaded');
            tile.disabled = false;
        };
        const unavailable = () => {
            img.removeEventListener('load', loaded);
            tile.remove();
            failed++;
            if (failed === total && grid.parentElement) {
                grid.addClass('is-empty');
                status.setText(`Couldn’t load ${kind}. Check your connection and try again.`);
                closeOnlyShots(controls, status);
            } else {
                const label = failed === 1 ? kind.slice(0, -1) : kind;
                status.setText(`${failed} ${label} unavailable`);
            }
        };
        // Attach both handlers before assigning src, including for cached images.
        img.addEventListener('load', loaded, {once: true});
        img.addEventListener('error', unavailable, {once: true});
        img.src = url;
    };
}
