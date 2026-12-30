import type {App} from 'obsidian';
import {widgetChoice, widgetEnabled} from './widget-settings';

export function recommendationsOn(app: App, kind: string): boolean {
    return (kind === 'movie' || kind === 'game' || kind === 'tv-show') && widgetEnabled(app, kind, 'more-like-this.enabled');
}

export function wikipediaMode(app: App, kind: string): string {
    return kind === 'movie' || kind === 'game' || kind === 'tv-show' || kind === 'book'
        ? widgetChoice(app, kind, 'wikipedia.mode') : 'off';
}
