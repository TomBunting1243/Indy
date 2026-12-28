import type {App} from 'obsidian';
import {displayStatus} from './display-format';
import {fold} from './lens';
import {posterSignals, type PosterSignals} from './poster-signals';
import {mediaLabelSignature, mediaStatusLabel, statusKind, titleProfile, watchMediaCustomization} from './media-customization';
import {isTrackingPath} from './tracking-fence';

/** The owner admits the title. Reject declarations that contradict its collection. */
export function eligibleStatusMedium(medium: string, fm: Record<string, unknown>, path?: string): string | undefined {
    const expected = statusKind(medium);
    if (!expected || (path && isTrackingPath(path))) return;
    let declared: string | undefined;
    for (const key of ['Type', 'type']) {
        if (!Object.hasOwn(fm, key)) continue;
        const value = fm[key];
        if (typeof value !== 'string') return;
        const name = value.trim().toLowerCase();
        const kind = statusKind(name === 'video game' ? 'game' : name);
        if (!kind || (declared && declared !== kind)) return;
        if (kind !== expected && !(medium === 'tv' && kind.startsWith('tv-')) && !(kind === 'tv-show' && name === 'tv' && expected.startsWith('tv-'))) return;
        declared = kind;
    }
    return medium;
}

export function sharedStatusMedium(items: readonly {medium:string; fm:Record<string,unknown>; file:{path:string}}[]): string {
    const medium = items[0]?.medium;
    return medium && items.every(item => item.medium === medium && eligibleStatusMedium(medium, item.fm, item.file.path)) ? medium : '';
}

/** App-scoped labels belong in UI code. The Add scripts load display-format independently. */
export function statusText(value: string, medium: string | undefined, app?: App): string {
    return mediaStatusLabel(app, medium ?? '', value, displayStatus(value, medium));
}

export function mediaStatusLine(app: App, title: string, value: string, medium: string): string {
    return title + ' → ' + statusText(value, medium, app);
}

/** Keep an imported literal checked and distinguish a renamed destination next to it. */
export function statusChoiceText(value: string, medium: string | null | undefined, app: App, current: string): string {
    const label = statusText(value, medium ?? undefined, app);
    return medium && value !== current && (medium === 'movie' || label !== displayStatus(value, medium)) && fold(label) === fold(current)
        ? label + ' (' + value + ')' : label;
}

export function collectionPosterSignals(app: App, fm: Record<string, unknown>, medium: string, options?: {status?: boolean}): PosterSignals {
    const signals = posterSignals(fm, medium, options);
    if (signals.word && typeof fm.Status === 'string' && eligibleStatusMedium(medium, fm))
        signals.word = mediaStatusLabel(app, medium, fm.Status.trim(), signals.word);
    return signals;
}

export function movieLabelSignature(app: App): string {
    return JSON.stringify(titleProfile(app, 'movie').labels);
}

/** One listener per mounted owner. Unrelated profile edits do not repaint its controls. */
export function watchMediaLabels(app: App, repaint: () => void, medium?: string): () => void {
    const kind = medium && statusKind(medium);
    const signature = () => kind ? JSON.stringify(titleProfile(app, kind).labels) : mediaLabelSignature(app);
    let previous = signature();
    return watchMediaCustomization(app, () => {
        const current = signature();
        if (current === previous) return;
        previous = current;
        repaint();
    });
}

export function watchMovieLabels(app: App, repaint: () => void): () => void {
    return watchMediaLabels(app, repaint, 'movie');
}
