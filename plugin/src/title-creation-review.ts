import type {App} from 'obsidian';
import {titleSettings} from './media-customization';

type Kind = 'book' | 'game';

// An unreadable profile must never turn into permission to use later settings.
// Keep the sheet available for actions on an existing title that need no template.
export function creationSnapshot(app: App, kind: Kind): string {
    try {return titleSettings(app, kind).signature;}
    catch {return '';}
}

export class TitleListSettingsChanged extends Error {}

export function reviewTitleCreation(app: App, kind: Kind) {
    const snapshot = creationSnapshot(app, kind);
    return () => {
        if (!snapshot || creationSnapshot(app, kind) !== snapshot) {
            throw new TitleListSettingsChanged((kind === 'book' ? 'Book' : 'Game') + ' settings changed · find titles again');
        }
        return snapshot;
    };
}
