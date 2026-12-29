import {mediaStatusLabel, statusKind, titleStatuses} from './media-customization';
import {eligibleStatusMedium, watchMediaLabels} from './movie-status-display';
import {isTrackingPath} from './tracking-fence';
import {editorInfoField, editorLivePreviewField, type App, type TFile} from 'obsidian';
import {StateEffect, type EditorState, type Range} from '@codemirror/state';
import {syntaxTree} from '@codemirror/language';
import {Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate, WidgetType} from '@codemirror/view';

export type LinkStatusTone = 'green' | 'blue' | 'orange' | 'purple';
export interface LinkStatus {text: string; tone: LinkStatusTone; medium?: string;}
export interface LinkDecorationOptions {
    app: App;
    /** Host settings supply the desktop/mobile default and explicit user override. */
    enabled: (file?: TFile | null) => boolean;
    /** O(1) media-index lookup. Return null for non-media files. */
    statusForPath: (path: string) => {medium: string; status: string; fm?: Record<string, unknown>} | null;
    /** The index invalidates resolved, unresolved and status cache entries together. */
    onIndexChanged: (refresh: () => void) => () => void;
}

const tones: Readonly<Record<string, LinkStatusTone>> = {
    active: 'green', done: 'green', completed: 'green', watching: 'green', reading: 'green', playing: 'green', 'in progress': 'green', rewatch: 'green',
    queue: 'blue',
    someday: 'orange', backlog: 'orange', wishlist: 'orange', planning: 'orange',
    index: 'purple',
};
const refreshEffect = StateEffect.define<null>();
const CACHE_LIMIT = 512;

// Ordinary notes can link to Library titles too. Visit the mounted extension
// owners directly, without iterating Markdown leaves or rerendering panes.
const mounted = new WeakMap<App, Set<() => void>>();
export function refreshLinkDecorations(app: App): void {
    mounted.get(app)?.forEach(refresh => refresh());
}

/** Keep the note's worded status; do not invent a status for missing/unknown values. */
export function linkStatus(value: unknown): LinkStatus | null {
    if (typeof value !== 'string') return null;
    const text = value.trim(), key = text.toLowerCase();
    return Object.hasOwn(tones, key) ? {text, tone: tones[key]} : null;
}

// Keep the cached status canonical. A mounted label can change without a
// CodeMirror transaction, parsing the document, or resolving the target again.

export class LinkStatusWidget extends WidgetType {
    constructor(readonly status: LinkStatus, private readonly owner: LinkDecorationsView) { super(); }
    eq(other: LinkStatusWidget): boolean { return this.owner === other.owner && this.status.medium === other.status.medium && this.status.text === other.status.text && this.status.tone === other.status.tone; }
    toDOM(view: EditorView): HTMLElement {
        const wrapper = view.dom.createSpan({cls: 'library-link-status'});
        wrapper.createSpan({cls: `library-link-status-dot is-${this.status.tone}`, attr: {'aria-hidden': 'true'}});
        const word = wrapper.createSpan({cls: 'library-link-status-text', text: this.status.text});
        if (this.status.medium) this.owner.bindLabel(wrapper, word, this.status.medium, this.status.text);
        return wrapper;
    }
    destroy(dom: HTMLElement): void {this.owner.releaseLabel(dom);}
    ignoreEvent(): boolean { return true; }
}

/** Require an actual internal-link token; escaped text and code never qualify. */
function isWikiLink(state: EditorState, position: number): boolean {
    let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(position, 1);
    let internalLink = false;
    while (node) {
        const name = node.name;
        if (/code|comment|frontmatter/iu.test(name)) return false;
        if (/internal[-_]link|wikilink/iu.test(name)) internalLink = true;
        node = node.parent;
    }
    return internalLink;
}

/** Per-editor bounded cache and visible-range processing; never reads/scans vault notes. */
export class LinkDecorationsView {
    lastRebuildMs=0;
    decorations: DecorationSet = Decoration.none;
    private cache = new Map<string, LinkStatus | null>();
    private unsubscribe: () => void;
    private destroyed = false;
    private readonly labels = new Map<HTMLElement, () => void>();
    private stopLabels?: () => void;
    bindLabel(root: HTMLElement, word: HTMLElement, medium: string, status: string): void {
        const update = () => {
            const label = mediaStatusLabel(this.options.app, medium, status, status);
            if (word.textContent !== label) word.textContent = label;
        };
        update();
        this.labels.set(root, update);
        this.stopLabels ??= watchMediaLabels(this.options.app, () => this.labels.forEach(draw => draw()));
    }
    releaseLabel(root: HTMLElement): void {
        if (this.labels.delete(root) && !this.labels.size) {
            this.stopLabels?.();
            this.stopLabels = undefined;
        }
    }
    private refreshPending = false;
    private enabled = false;
    private sourcePath = '';

    constructor(private view: EditorView, private options: LinkDecorationOptions) {
        const owners = mounted.get(options.app) ?? new Set<() => void>();
        const refresh = () => {
            if (this.sourcePath && !isTrackingPath(this.sourcePath) && this.enabled !== this.isEnabled(this.view.state)) this.schedule();
        };
        const stop = options.onIndexChanged(() => {
            this.cache.clear();
            this.schedule();
        });
        this.unsubscribe = () => { owners.delete(refresh); stop(); };
        this.rebuild();
        owners.add(refresh);
        mounted.set(options.app, owners);
    }

    // Index and preference changes may arrive during a CM update. Coalesce
    // their effects and allow the editor to close before the callback.
    private schedule(): void {
        if (this.refreshPending || this.destroyed) return;
        this.refreshPending = true;
        queueMicrotask(() => {
            this.refreshPending = false;
            if (!this.destroyed) this.view.dispatch({effects: refreshEffect.of(null)});
        });
    }

    update(update: ViewUpdate): void {
        const enabled = this.isEnabled(update.state);
        const sourcePath = this.path(update.state);
        if (update.docChanged || update.viewportChanged || enabled !== this.enabled || sourcePath !== this.sourcePath ||
            update.transactions.some(transaction => transaction.effects.some(effect => effect.is(refreshEffect))) ||
            syntaxTree(update.state) !== syntaxTree(update.startState)) this.rebuild();
    }

    destroy(): void { this.destroyed = true; this.unsubscribe(); this.cache.clear(); this.stopLabels?.(); this.labels.clear(); }

    private isEnabled(state: EditorState): boolean { return state.field(editorLivePreviewField, false) === true && this.options.enabled(state.field(editorInfoField, false)?.file); }
    private path(state: EditorState): string { return state.field(editorInfoField, false)?.file?.path ?? ''; }

    private status(linkpath: string): LinkStatus | null {
        const key = this.sourcePath + '\0' + linkpath;
        if (this.cache.has(key)) return this.cache.get(key)!;
        const file = this.options.app.metadataCache.getFirstLinkpathDest(linkpath, this.sourcePath);
        const item = file && !isTrackingPath(file.path) ? this.options.statusForPath(file.path) : null;
        const status = linkStatus(item?.status);
        if (status && item) {
            const kind = statusKind(item.medium);
            if (kind && titleStatuses(kind).includes(status.text) && eligibleStatusMedium(item.medium, item.fm ?? {})) status.medium = item.medium;
        }
        if (this.cache.size >= CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value!);
        this.cache.set(key, status);
        return status;
    }

    private rebuild(): void {
        const start=performance.now();try{this.build();}finally{this.lastRebuildMs=performance.now()-start;}
    }
    private build(): void {
        const state = this.view.state;
        this.enabled = this.isEnabled(state);
        const path = this.path(state);
        if (path !== this.sourcePath) this.cache.clear();
        this.sourcePath = path;
        if (!this.enabled || !path || isTrackingPath(path)) { this.decorations = Decoration.none; return; }
        const ranges: Range<Decoration>[] = [];
        const positions = new Set<number>();
        // visibleRanges exclude folded/replaced document segments. A link must be
        // wholly in a visible range; the parser is observed, never forced to scan.
        for (const visible of this.view.visibleRanges) {
            const text = state.doc.sliceString(visible.from, visible.to);
            for (const match of wikiLinkMatches(text)) {
                const from = visible.from + match.index, to = from + match[0].length;
                if (positions.has(to) || !isWikiLink(state, from + 2)) continue;
                const linkpath = match[1].split('|', 1)[0].split('#', 1)[0].trim();
                if (!linkpath) continue;
                const status = this.status(linkpath);
                if (!status) continue;
                positions.add(to);
                ranges.push(Decoration.widget({widget: new LinkStatusWidget(status, this), side: 1}).range(to));
            }
        }
        this.decorations = Decoration.set(ranges, true);
    }
}

/** Wikilinks, not embeds: the matches of /(?<!!)\[\[([^\]\n]+)\]\]/gu without a lookbehind (iOS before 16.4 has none). A match right after '!' resumes one character on, as the lookbehind would. */
export function* wikiLinkMatches(text: string): Generator<RegExpExecArray> {
    const links = /\[\[([^\]\n]+)\]\]/gu;
    for (let match = links.exec(text); match; match = links.exec(text)) {
        if (match.index > 0 && text[match.index - 1] === '!') {links.lastIndex = match.index + 1; continue;}
        yield match;
    }
}

export function createLinkDecorations(options: LinkDecorationOptions): ViewPlugin<LinkDecorationsView> {
    return ViewPlugin.define(view => new LinkDecorationsView(view, options), {decorations: plugin => plugin.decorations});
}
