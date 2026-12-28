import {PageUndoFailure} from './undo-feedback';
import {reserveCreationPaths} from './creation-lease';
import {confirmAction} from './confirm-action';
import {dashboardViewName, parseLibraryDirective} from './dashboard-names';
import {hasHubAlias, HOME_PATH, isHubContent} from './hub-ownership';
import {parseHubInput} from './hub-input';
import {inspectMarkdown} from './markdown-regions';
import {splitMediaFrontmatter} from './media-frontmatter';
import {moveToTrash} from './trash';
import {Keymap, MarkdownView, Notice, type App, type TFile} from 'obsidian';
import {ProductionEdits, undoNotice} from './production-edits';

export type LibraryPage = 'Reviews' | 'Highlights' | number;
const views: Record<Exclude<LibraryPage, number>, string> = {Reviews: 'library-reviews', Highlights: 'library-highlights'};
const legacyHighlightsPath = 'Library/Margins.md';
export const libraryPageBytes = (page: LibraryPage): string => `---\ncssclasses:\n  - folio-page\n  - folio-hub\n  - NoProps\n  - max\n---\n\n\`\`\`library\nview ${typeof page === 'number' ? `library-wrap ${JSON.stringify({year: page})}` : `${views[page]} {}`}\n\`\`\`\n`;
interface PageTask {active(): boolean; result: Promise<TFile | null>;}
const pending = new WeakMap<App, Map<string, PageTask>>();

function pageUndo(app: App, file: TFile, path: string, content: string, session: () => boolean): () => Promise<void> {
    const {mtime, ctime, size} = file.stat;
    const changed = () => new Error('Newer edits prevent Undo');
    const verify = () => {
        if (!session()) throw new Error('Undo unavailable');
        if (file.path !== path || app.vault.getFileByPath(path) !== file ||
            file.stat.mtime !== mtime || file.stat.ctime !== ctime || file.stat.size !== size) throw changed();
    };
    return async () => {
        verify();
        const bytes = new Uint8Array(await app.vault.readBinary(file));
        verify();
        const expected = new TextEncoder().encode(content);
        if (bytes.length !== expected.length || bytes.some((byte, i) => byte !== expected[i])) throw changed();
        // Disk can lag a background editor. Check all panes before starting trash without another await.
        app.workspace.iterateAllLeaves(({view}) => {
            if (!(view instanceof MarkdownView) || view.file !== file || view.getMode() === 'preview') return;
            if (view.getMode() !== 'source' || view.editor.getValue() !== content || view.getViewData() !== content) throw changed();
        });
        verify();
        try {await moveToTrash(app, file);}
        catch (error) {throw new PageUndoFailure(path, error);}
    };
}

// The scanner exposes each opener and hides the contents of fenced examples.
// Count all Library blocks, even when only a strict top-level declaration can own a page.
function inspectLibraryFences(body: string, visit: (line: string, start: number) => void) {
    const prefix = /^ {0,3}(?:>[ \t]?|(?:[-+*]|\d{1,9}[.)])[ \t]{1,4})/u;
    const opener = /^ {0,3}(?:\x60{3,}|~{3,})[ \t]*library(?:[ \t]|$)/u;
    inspectMarkdown(body, (line, start, hidden) => {
        if (hidden || !line.includes('library')) return;
        // Consume each container once. Spaced horizontal rules can look like a long list prefix.
        let rest = line;
        for (;;) {
            const marker = prefix.exec(rest);
            if (!marker) break;
            rest = rest.slice(marker[0].length);
        }
        if (opener.test(rest)) visit(line, start);
    }, {standaloneDollar:true, standaloneDetailsClose:true});
}

export function matchesLibraryPage(text: string, page: LibraryPage): boolean {
    try {
        let body = text.replace(/^\uFEFF/u, '').replace(/\r\n/gu, '\n');
        if (/^---[ \t]*\n/u.test(body)) {
            const parsed = splitMediaFrontmatter(body);
            if (Object.keys(parsed.fm).some(key => /^(?:type|status|media type|playlist kind|jack_preview_of)$/iu.test(key))
                || [parsed.fm.tags].flat().some(tag => typeof tag === 'string' && /^#?type\//iu.test(tag.trim()))) return false;
            body = parsed.body;
        }
        let count = 0, matched = false;
        inspectLibraryFences(body, (line, start) => {
            count++;
            if (line !== '```library') return;
            const view = page === 'Highlights'
                ? parseLibraryDirective(/^```library\n([\s\S]*?)\n[ \t]{0,3}```+[ \t]*(?=\n|$)/u.exec(body.slice(start))?.[1] ?? '')
                : /^```library\nview (?:Resources\/Views\/)?([\w-]+)(?:\/view\.js)?(?:[ \t]+([^\n]*))?\n```(?=\n|$)/u.exec(body.slice(start));
            if (!view || view[1] !== (typeof page === 'number' ? 'library-wrap' : views[page])) return;
            const args = parseHubInput(view[2] || '{}');
            matched = !!args && typeof args === 'object' && !Array.isArray(args)
                && (typeof page !== 'number' || ('year' in args && args.year === page));
        });
        return count === 1 && matched;
    } catch {return false;}
}

async function createPage(app: App, name: string, path: string, page: LibraryPage, active: () => boolean, session: () => boolean): Promise<TFile | null> {
    const {vault} = app;
    const hasAlias = (includeHome = false) => {
        const files = vault.getAllLoadedFiles?.() ?? vault.getMarkdownFiles();
        return hasHubAlias(files, path) || page === 'Highlights' && hasHubAlias(files, legacyHighlightsPath)
            || includeHome && hasHubAlias(files, HOME_PATH);
    };
    const guardFile = (file: TFile, expected: string) => {
        const {mtime, ctime, size} = file.stat;
        return () => file.path === expected && vault.getFileByPath(expected) === file
            && file.stat.mtime === mtime && file.stat.ctime === ctime && file.stat.size === size;
    };
    if (page === 'Highlights' && hasAlias()) throw new Error('Library: ambiguous page path');
    // The former path is read-only. Personal notes there do not own the Highlights destination.
    const legacyFile = () => page === 'Highlights' ? vault.getFileByPath(legacyHighlightsPath) : null;
    const isLegacyPage = async (file: TFile, current = guardFile(file, legacyHighlightsPath)) => {
        const text = await vault.read(file);
        if (!active()) return false;
        if (!current()) throw new Error('Library: page changed');
        if (matchesLibraryPage(text, 'Highlights')) return true;
        // A callout can render a block without establishing ownership of the entire note.
        const unquoted = text.replace(/^\uFEFF/u, '').replace(/^[ \t]*>[ \t>]*/gmu, '');
        inspectLibraryFences(unquoted, (line, start) => {
            const candidate = /^\s*view\s+(\S+)/u.exec(unquoted.slice(start + line.length));
            if (candidate && dashboardViewName(candidate[1]) === 'library-highlights') throw new Error('Library: ambiguous page');
        });
        return false;
    };
    const prior = legacyFile();
    if (prior && await isLegacyPage(prior)) {
        const occupied = await vault.adapter.exists(path);
        if (!active()) return null;
        const canonical = vault.getFileByPath(path);
        if (canonical) return canonical;
        if (occupied || vault.getAbstractFileByPath(path)) throw new Error('Library: page unavailable');
        return prior;
    }
    if (!active()) return null;
    const home = vault.getFileByPath(HOME_PATH);
    const verified = async () => home && isHubContent(HOME_PATH, await vault.read(home))
        && home.path === HOME_PATH && vault.getFileByPath(HOME_PATH) === home;
    const validHome = await verified();
    if (!active()) return null;
    if (!validHome) {
        new Notice('Open or create Library Home before adding this page.');
        return null;
    }
    if (!await confirmAction(app, {title: `Create ${name}?`, body: `Library will create ${path} and open it.`, cta: 'Create page'}) || !active()) return null;
    const bytes = libraryPageBytes(page);
    let created: TFile;
    const release = await reserveCreationPaths(app, [path]);
    try {
        if (!active()) return null;
        const occupied = await vault.adapter.exists(path);
        if (!active() || !home) return null;
        const homeCurrent = guardFile(home, HOME_PATH);
        if (!await verified() || !active()) return null;
        // Sync may have supplied either page while the confirmation was open.
        const legacyOnDisk = page === 'Highlights' && !occupied && await vault.adapter.exists(legacyHighlightsPath);
        if (!active()) return null;
        const legacy = occupied ? null : legacyFile();
        const legacyCurrent = legacy ? guardFile(legacy, legacyHighlightsPath) : () => !legacyFile();
        const reuse = legacy && await isLegacyPage(legacy, legacyCurrent);
        if (!active()) return null;
        // A file may reach disk before the vault index. Do not await another read before create.
        const taken = occupied || await vault.adapter.exists(path);
        if (!active()) return null;
        const existing = vault.getFileByPath(path);
        if (existing) return existing;
        if (taken || vault.getAbstractFileByPath(path) || hasAlias(true)) {
            new Notice(`Another note already uses this path. ${path}`);
            return null;
        }
        if (!legacyCurrent()) throw new Error('Library: page changed');
        if (reuse) return legacy;
        if (legacyOnDisk && !vault.getAbstractFileByPath(legacyHighlightsPath)) throw new Error('Library: page unavailable');
        if (!homeCurrent()) return null;
        try {created = await vault.create(path, bytes);}
        catch (error) {
            const winner = vault.getFileByPath(path);
            if (winner) return winner;
            throw error;
        }
    } finally {void release();}
    // A committed creation keeps its Undo across navigation, only for the originating plugin session.
    if (!session()) return null;
    const saved = await vault.adapter.read(path);
    if (!session()) return null;
    if (saved !== bytes || created.path !== path || vault.getFileByPath(path) !== created) {
        new Notice(`Check ${path}. The new page changed before it could be verified.`);
        return null;
    }
    undoNotice(`${name} page added`, pageUndo(app, created, path, bytes, session));
    return created;
}

/** Concurrent taps share the same confirmation and create. */
export async function openLibraryPage(app: App, page: LibraryPage, event: MouseEvent | KeyboardEvent, sourceActive?: () => boolean): Promise<void> {
    if (typeof page !== 'number' && !Object.hasOwn(views, page)) return;
    if (typeof page === 'number' && (!Number.isInteger(page) || page < 1 || page > 9999)) throw new Error('Library: invalid year');
    const session = ProductionEdits.sessionGuard(app);
    const active = () => session() && sourceActive?.() !== false;
    if (!active()) return;
    const name = typeof page === 'number' ? `Your ${page}` : page;
    const path = HOME_PATH.slice(0, HOME_PATH.lastIndexOf('/') + 1) + name + '.md';
    try {
        let file = app.vault.getFileByPath(path);
        if (!file) {
            let tasks = pending.get(app);
            if (!tasks) pending.set(app, tasks = new Map<string, PageTask>());
            let task = tasks.get(path);
            if (!task?.active()) {
                task = {active, result: createPage(app, name, path, page, active, session)};
                tasks.set(path, task);
            }
            try {file = await task.result;} finally {if (tasks.get(path) === task) tasks.delete(path);}
        }
        if (!file || !active()) return;
        const target = page === 'Highlights' && file.path === legacyHighlightsPath ? legacyHighlightsPath : path;
        const {mtime, size} = file.stat;
        const text = await app.vault.read(file);
        if (!active()) return;
        const files = app.vault.getAllLoadedFiles?.() ?? app.vault.getMarkdownFiles();
        if (!matchesLibraryPage(text, page) || file.path !== target || app.vault.getFileByPath(target) !== file
            || page === 'Highlights' && (file.stat.mtime !== mtime || file.stat.size !== size)
            || target !== path && (app.vault.getAbstractFileByPath(path) || hasHubAlias(files, path))
            || hasHubAlias(files, target)) {
            new Notice(`Another note already uses this path. ${target}`);
            return;
        }
        await app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file);
    } catch {if (active()) new Notice(`Couldn’t verify ${path}. Check the page before trying again.`);}
}
