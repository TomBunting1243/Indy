import type {TFile} from 'obsidian';
import {button} from './kit/button';
import type LibraryPlugin from './main';
import {LEGACY_MEDIA_FOLDERS} from './media-folders';
import {isScopedMovieChild, isScopedMovieNote} from './movie-note-eligibility';

// Match complete TMDB names only. The sheet resolves their IDs when the reader chooses TMDB.
const names = ['Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family',
    'Fantasy', 'History', 'Horror', 'Music', 'Mystery', 'Romance', 'Science Fiction', 'TV Movie',
    'Thriller', 'War', 'Western'] as const;
export type MovieGenre = typeof names[number];
const genreName = (label: string) => names.find(value => value.toLowerCase() === label.trim().toLowerCase());
type GenreAction = ((name: MovieGenre, current: () => boolean) => void) & {current?: () => boolean};
export type MovieGenreOpener = (file: TFile) => GenreAction | undefined;

// A retained Details table can outlive the settings revision that granted its actions.
const grants = new WeakMap<Element, () => boolean>();
export function movieGenreCurrent(button: Element): boolean {
    return grants.get(button)?.() ?? true;
}

/** Capture the settings generation and file identity without looking up notes, folders or providers. */
export function movieGenreOpener(plugin: LibraryPlugin): MovieGenreOpener {
    return file => {
        const {path, parent} = file;
        if (!parent || plugin.disposed || !plugin.runtimeReady || plugin.settings.plainMarkdown) return;
        let revision: number;
        try {
            const snapshot = plugin.readMediaFolderRevision();
            revision = snapshot.revision;
            const root = (snapshot.selection?.paths ?? LEGACY_MEDIA_FOLDERS).movie;
            if (snapshot.selection && snapshot.selection.version !== 1) return;
            if (!root || parent.path !== root || !isScopedMovieChild(file, {path: root, folder: parent})) return;
        } catch {return;} // Folder settings are being confirmed.
        const generation = plugin.index.movieScopeRevision;
        // Display reconciliation only checks the captured grant. Membership
        // and metadata remain activation-time checks.
        const granted = () => {
            if (plugin.disposed || !plugin.runtimeReady || plugin.settings.plainMarkdown
                || file.path !== path || file.parent !== parent || plugin.index.movieScopeRevision !== generation) return false;
            try {return plugin.readMediaFolderRevision().revision === revision;}
            catch {return false;} // An unconfirmed folder invalidates the old action.
        };
        return Object.assign((name: MovieGenre, current: () => boolean) => {
            const active = () => {
                if (!current() || !granted() || !plugin.index.isScopedMovieMember(file)) return false;
                try {return isScopedMovieNote(plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? {}, path);}
                catch {return false;}
            };
            if (active()) void plugin.editorSurfaces.openAdd('movie', {name, current: active});
        }, {current: granted});
    };
}

// Keep ownership by node identity. Another renderer may replace one button,
// edit its children, or normalize away the spaces around the buttons.
function restoreGenreText(host: HTMLElement, original: ChildNode, rendered: ChildNode[]) {
    const parts = rendered.map(part => {
        const label = part.firstChild, text = label?.firstChild;
        const plain = () => part.nodeType === 3 || (part.childNodes.length === 1 && part.firstChild === label &&
            label?.childNodes.length === 1 && label.firstChild === text && text?.nodeType === 3);
        return {part, plain, text};
    });
    return () => {
        if (!original.parentNode && rendered[0].parentNode === host &&
            parts.every(({part, plain}, i) => plain() && (!i || rendered[i - 1].nextSibling === part)) &&
            rendered.map(part => part.textContent).join('') === original.textContent) {
            rendered[0].replaceWith(original);
            for (const part of rendered.slice(1)) part.remove();
            return;
        }
        // Unwrap only our controls. Join adjacent owned text so a later mount
        // sees a single plain value without normalizing any authored neighbors.
        let previous: ChildNode | undefined;
        for (const {part, plain, text} of parts) {
            if (!host.contains(part)) continue;
            let current = part;
            if (part.nodeType === 1) {
                if (!plain() || !text) {
                    part.replaceWith(...part.childNodes);
                    continue;
                }
                part.replaceWith(text);
                current = text;
            }
            if (previous?.nextSibling === current) {
                previous.textContent += current.textContent ?? '';
                current.remove();
            } else previous = current;
        }
    };
}

/** Only enhance complete, plain comma-separated names. Leave Markdown elements and punctuation in place. */
export function linkMovieGenres(host: HTMLElement, file: TFile, opener?: MovieGenreOpener, current = () => true, restoreText = false) {
    const open = opener?.(file);
    if (!open) return;
    const controller = new (host.ownerDocument.defaultView?.AbortController ?? AbortController)();
    const restores: Array<() => void> = [];
    for (const node of [...host.childNodes]) {
        if (node.nodeType !== 3) continue;
        const parts = (node.textContent ?? '').split(',');
        const content = host.ownerDocument.createElement('span');
        for (const [index, part] of parts.entries()) {
            if (index) content.append(',');
            const label = part.trim();
            const name = genreName(label);
            if (!name || (!index && node.previousSibling) || (index === parts.length - 1 && node.nextSibling)) {
                content.append(part);
                continue;
            }
            const start = part.indexOf(label);
            content.append(part.slice(0, start));
            const link = button(content, {kind: 'link', label, signal: controller.signal, onClick: event => {
                event.stopPropagation();
                const active = () => !controller.signal.aborted && link.isConnected && host.contains(link) && current();
                if (active()) open(name, active);
            }});
            const granted = open.current;
            grants.set(link, () => !controller.signal.aborted && host.contains(link) && (granted?.() ?? true));
            link.addClass('library-movie-genre');
            link.setAttribute('aria-haspopup', 'dialog');
            content.append(part.slice(start + label.length));
        }
        if (!content.children.length) continue;
        const rendered = [...content.childNodes];
        node.replaceWith(...rendered);
        if (restoreText) restores.push(restoreGenreText(host, node, rendered));
    }
    return () => {
        controller.abort();
        for (const restore of restores) restore();
    };
}

// Custom collections have no general Details widget. Limit their decoration to Movie genre tables.
export function hasMovieGenres(source: string) {
    for (const [, value] of source.matchAll(/^[ \t]*\|[ \t]*(?:\*\*)?Genres?(?:\*\*)?[ \t]*\|([^|\r\n]+)\|?[ \t]*$/gimu)) {
        if (value.split(',').some(genreName)) return true;
    }
    return false;
}

export function linkMovieGenreFacts(list: HTMLElement, file: TFile, opener: MovieGenreOpener | undefined,
    current: () => boolean, register: (dispose: () => void) => void) {
    const rows = list.tagName === 'TABLE' ? ':scope > tbody > tr' : ':scope > .library-credits-row';
    for (const row of list.querySelectorAll(rows)) {
        if (row.children.length !== 2) continue;
        const [label, value] = row.children;
        if (!/^genres?$/iu.test(label.textContent?.trim() ?? '') || label.querySelector(':not(strong)')) continue;
        const dispose = linkMovieGenres(value as HTMLElement, file, opener, current, true);
        if (dispose) register(dispose);
    }
}
