import {editorInfoField, MarkdownView, type App, type Component, type MarkdownPostProcessorContext, type TFile} from 'obsidian';
import {editorViewOf} from './host-seams';
import {splitMediaFrontmatter} from './media-frontmatter';
import {StateField, type EditorState} from '@codemirror/state';

const mediaTypes = new Set(['movie', 'book', 'game', 'video game', 'tv', 'tv-show', 'tv-season', 'tv-episode']);

/** A note opts out of automatic media presentation, not explicit code-block rendering.
 * Match the property and its value exactly. Follow the media admission's Type aliases
 * without granting ownership to an untyped or contradictory note. */
export function explicitLayoutFields(fields: unknown): boolean {
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return false;
    const fm = fields as Record<string, unknown>;
    if (!Object.hasOwn(fm, 'indy-layout') || fm['indy-layout'] !== 'explicit') return false;
    return mediaTypes.has(layoutType(fm));
}
function layoutType(fm: Record<string, unknown>): string {
    const declarations = Object.keys(fm).filter(key => key.toLowerCase() === 'type').map(key => fm[key]);
    const type = typeof declarations[0] === 'string' ? declarations[0].trim().toLowerCase() : '';
    return declarations.every(value => typeof value === 'string' && value.trim().toLowerCase() === type) ? type : '';
}

export function explicitLayoutSource(text: string, previous = false): boolean {
    // Check only actual frontmatter. Quoted keys can contain YAML escapes.
    const yaml = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(text)?.[1];
    if (yaml === undefined) return previous;
    if (!previous && !yaml.includes('indy-layout') && !yaml.includes('\\')) return false;
    try {
        // Use the host parser that also supplies Properties. Only valid, unambiguous
        // YAML can withdraw an already confirmed explicit layout.
        const {fm} = splitMediaFrontmatter(text);
        return explicitLayoutFields(fm) || previous && Object.hasOwn(fm, 'indy-layout')
            && (fm['indy-layout'] === null || fm['indy-layout'] === 'explicit' && !layoutType(fm));
    } catch {return previous;}
}

export function explicitLayoutCached(app: App, file: TFile): boolean {
    return explicitLayoutFields(app.metadataCache.getFileCache?.(file)?.frontmatter);
}

// Preserve a confirmed editor opt-in through an invalid intermediate edit even
// if Obsidian momentarily drops the note's cached Properties. Never transfer a
// previous decision to a different file, and allow valid source to opt out.
function editorLayout(state: EditorState, previous?: {file?: TFile; explicit: boolean}) {
    const info = state.field(editorInfoField, false), file = info?.file ?? undefined;
    const cached = !!file && !!info?.app && explicitLayoutCached(info.app, file);
    return {file, explicit: explicitLayoutSource(state.doc.toString(), cached || !!file && previous?.file === file && previous.explicit)};
}
export const explicitLayoutEditorField = StateField.define({
    create: state => editorLayout(state),
    update: (value, tr) => {
        const info = tr.state.field(editorInfoField, false), file = info?.file ?? undefined;
        if (!tr.docChanged && value.file === file && (value.explicit || !file || !info?.app || !explicitLayoutCached(info.app, file))) return value;
        return editorLayout(tr.state, value);
    }
});
export function explicitLayoutInEditor(state: EditorState, app: App, previous = false): boolean {
    const file = state.field(editorInfoField, false)?.file;
    const known = state.field(explicitLayoutEditorField, false);
    return known && known.file === file && (!previous || known.explicit) ? known.explicit : explicitLayoutSource(state.doc.toString(), previous || !!file && explicitLayoutCached(app, file));
}

/** A nonempty, loaded pane's own bytes outrank cached metadata, including unsaved edits.
 * An empty accessor during navigation does not prove the property is absent. */
export function loadedLayoutSource(view: MarkdownView, file: TFile): string | undefined {
    if (view.file !== file) return;
    const editor = editorViewOf(view);
    const text = view.getMode?.() === 'source' && editor?.state.field(editorInfoField, false)?.file === file
        ? editor.state.doc.toString() : view.getViewData?.();
    return text || undefined;
}
export function explicitLayoutInView(app: App, view: MarkdownView, file: TFile, previous = false): boolean {
    const editor = view.file === file && view.getMode?.() === 'source' ? editorViewOf(view) : null;
    if (editor?.state.field(editorInfoField, false)?.file === file) return explicitLayoutInEditor(editor.state, app, previous);
    const text = loadedLayoutSource(view, file), cached = previous || explicitLayoutCached(app, file);
    return text ? explicitLayoutSource(text, cached) : cached;
}

/** Only an actual loaded Reading owner can displace a retained marker.
 * A detached section with uncertain ownership must not acquire implicit widgets. */
function ownerContains(view: MarkdownView, el: HTMLElement, ctx: MarkdownPostProcessorContext): boolean {
    const container = (ctx as MarkdownPostProcessorContext & {containerEl?: HTMLElement}).containerEl;
    return view.containerEl.contains(el) || !!container && view.containerEl.contains(container);
}
function readingPanes(app: App, file: TFile): MarkdownView[] {
    return app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view).filter((view): view is MarkdownView =>
        view instanceof MarkdownView && view.file === file && view.getMode?.() === 'preview');
}
export function implicitReadingOwner(app: App, el: HTMLElement, ctx: MarkdownPostProcessorContext, file: TFile): MarkdownView | undefined {
    return readingPanes(app, file).find(view => ownerContains(view, el, ctx));
}
export function explicitLayoutSection(app: App, el: HTMLElement, ctx: MarkdownPostProcessorContext, text = ctx.getSectionInfo?.(el)?.text): boolean {
    const file = app.vault.getFileByPath(ctx.sourcePath);
    const previous = explicitLayoutFields(ctx.frontmatter) || !!file && explicitLayoutCached(app, file);
    const sectionMode = !!text && explicitLayoutSource(text, previous);
    let suppress = sectionMode || previous;
    if (!file) return suppress;
    for (const view of readingPanes(app, file)) {
        const source = loadedLayoutSource(view, file);
        if (!source) continue;
        const explicit = source === text ? sectionMode : explicitLayoutSource(source, previous || sectionMode);
        if (ownerContains(view, el, ctx)) return explicit;
        suppress ||= explicit;
    }
    return suppress;
}

/** Keep asynchronous implicit sections attached only to their admitted note.
 * Saved mode changes may precede a pane's source. An exact still-legacy pane
 * retains its own controls; an unowned pending section cannot acquire them. */
export function bindImplicitLayout(app: App, el: HTMLElement, ctx: MarkdownPostProcessorContext, file: TFile, scope: Component): () => boolean {
    const path = file.path;
    let alive = true;
    scope.register(() => {alive = false;});
    const current = () => alive && file.path === path && ctx.sourcePath === path && app.vault.getFileByPath(path) === file
        && !explicitLayoutSection(app, el, ctx);
    if (app.metadataCache.on) scope.registerEvent(app.metadataCache.on('changed', (changed, text) => {
        if (changed !== file || !(typeof text === 'string' ? explicitLayoutSource(text, explicitLayoutCached(app, file)) : explicitLayoutCached(app, file))) return;
        const owner = implicitReadingOwner(app, el, ctx, file);
        const source = owner && loadedLayoutSource(owner, file);
        if (!source || explicitLayoutSource(source, explicitLayoutCached(app, file))) scope.unload();
    }));
    return current;
}
