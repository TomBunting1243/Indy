import type {App, Command, Plugin} from 'obsidian';
import {watchMediaLabels} from './movie-status-display';

/** Re-register only renamed commands. Obsidian prefixes names and ids, so always
 * pass a fresh object with the original bare id, and keep its callback intact. */
export function registerMediaStatusCommand(plugin: Plugin, app: App, command: Command, name: () => string, medium: string): () => void {
    let current = name();
    plugin.addCommand({...command, name: current});
    return watchMediaLabels(app, () => {
        const next = name();
        if (next === current) return;
        plugin.removeCommand(command.id);
        try {
            plugin.addCommand({...command, name: next});
            current = next;
        } catch (error) {
            plugin.addCommand({...command, name: current});
            throw error;
        }
    }, medium);
}
