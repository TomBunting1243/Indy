import type {App} from 'obsidian';
import {widgetChoice, widgetEnabled} from './widget-settings';

/** CodeMirror may keep the same Highlights host through a settings refresh.
 * Its mounted pane owns the drafts, even after the widget instance changes. */
export const highlightRefresh = new WeakMap<HTMLElement, () => void>();

export function highlightPresentation(app: App) {
    return JSON.stringify([
        widgetChoice(app, 'book', 'highlight-actions.style'),
        widgetEnabled(app, 'book', 'highlight-actions.below'),
        widgetEnabled(app, 'book', 'book-highlights.location'),
        widgetEnabled(app, 'book', 'book-highlights.source'),
        widgetEnabled(app, 'book', 'book-highlights.notes'),
        widgetEnabled(app, 'book', 'book-highlights.reverse'),
        widgetChoice(app, 'book', 'book-highlights.excerpt')
    ]);
}
