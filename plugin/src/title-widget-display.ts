import type {App} from 'obsidian';
import {titleKind} from './media-customization';
import {widgetChoice} from './widget-settings';

export function summaryThreshold(app:App|undefined,kind:string) {
    const length = app && titleKind(kind) && widgetChoice(app,kind,'summary.length');
    return length === 'full' ? Infinity : length === 'short' ? 250 : 520;
}

export function artworkGrid(grid:HTMLElement,app:App,kind:string) {
    if (titleKind(kind)) {
        const size = widgetChoice(app,kind,'artwork.size');
        if (size === 'small' || size === 'large') {
            grid.setCssStyles({gridTemplateColumns:'repeat(auto-fill,minmax(min(100%,'+(size==='small'?96:200)+'px),1fr))'});
        }
    }
    return grid;
}
