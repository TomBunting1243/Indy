import {Notice, type Plugin} from 'obsidian';
import {featureLoadError} from './module-loader';
import type {MediaCommandController} from './media-commands';

function openFailed(error: unknown, destination: 'Add from a list' | 'Now'): void {
    new Notice(featureLoadError(error, `Couldn’t open ${destination}. Try again.`));
}

export function registerLibraryMediaCommands(plugin: Plugin & {disposed?: boolean}, commands: () => MediaCommandController, ready: () => boolean, openListAdd: () => Promise<void>, failed: (error: unknown) => void): void {
    for (const command of commands().definitions) plugin.addCommand({
        id: command.id, name: command.name,
        icon: command.medium ? {movie: 'film', tv: 'tv', book: 'book-open', game: 'gamepad-2'}[command.medium] : 'circle-plus',
        checkCallback: checking => {
            if (!ready() || !commands().canRun(command.id)) return false;
            if (!checking) void commands().run(command.id).catch(failed);
            return true;
        },
    });
    plugin.addCommand({id: 'add-from-list', name: 'Add from a list…', icon: 'list-plus', checkCallback: checking => {
        if (plugin.disposed) return false;
        if (!ready()) {
            if (!checking) listLoading();
            return false;
        }
        if (!checking) void openListAdd().catch(error => {
            if (!plugin.disposed && ready()) openFailed(error, 'Add from a list');
        });
        return true;
    }});
}

export function listLoading(): void {
    new Notice('Indy is still loading. Try again in a moment.');
}

export function openNowSafely(plugin: {openNow(): Promise<void>; disposed: boolean}): void {
    if (plugin.disposed) return;
    void plugin.openNow().catch(error => {
        if (!plugin.disposed) openFailed(error, 'Now');
    });
}
