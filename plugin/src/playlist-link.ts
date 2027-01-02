import {MarkdownView, Notice, type App} from 'obsidian';
import {hubSectionForKey, type HubKey} from './hub-sections';
import {isHubContent, verifiedHub} from './hub-ownership';
import {capturePlaylistDestination} from './playlist-model';
import type {MediaFolderRevision} from './media-folders';
import type {HubActionContext} from './native-hub-actions';

/** A URI prepares the existing dialog only from its own verified collection page. */
export async function preparePlaylistLink(app: App, hub: HubKey, readFolders: () => MediaFolderRevision,
    session: () => boolean, openCreatedPlaylist?: HubActionContext['openCreatedPlaylist']): Promise<void> {
    const fail = () => {if (session()) new Notice('Open the corresponding collection page and check its folder in settings, then try the link again.');};
    if (!session()) return;
    const path = hubSectionForKey(hub, 'index')?.path;
    const file = path && app.vault.getFileByPath(path), view = app.workspace.getActiveViewOfType(MarkdownView);
    if (!path || !file || file.path !== path || app.workspace.getActiveFile() !== file || view?.file !== file || typeof view.getViewData !== 'function') {fail(); return;}
    const {mtime, ctime, size} = file.stat;
    const pinned = () => session() && file.path === path && app.vault.getFileByPath(path) === file
        && app.workspace.getActiveFile() === file && app.workspace.getActiveViewOfType(MarkdownView) === view && view.file === file
        && file.stat.mtime === mtime && file.stat.ctime === ctime && file.stat.size === size;
    try {
        const destination = capturePlaylistDestination(app, hub, readFolders);
        const saved = await app.vault.read(file);
        const active = () => pinned() && destination.current() && isHubContent(path, view.getViewData()) && verifiedHub(app, file, path, saved);
        if (!active()) {fail(); return;}
        const {openNativeHubAction} = await import('./native-hub-actions');
        if (!active()) {fail(); return;}
        openNativeHubAction('playlist', {app, file, path, medium: hub, active, session, destination, openCreatedPlaylist});
    } catch {fail();}
}
