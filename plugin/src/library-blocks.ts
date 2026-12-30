import type {MediaNoteBodies} from './media-note-bodies';
import type {Plugin, TFile} from 'obsidian';
import {ViewHost, type BlockHeights, type ViewRunner} from './view-shim';
import {registerCodeBlockQuietly, type Needs} from './quiet-processors';
import {canonicalNotePath} from './command-context';
import {parseLibraryDirective} from './dashboard-names';
import {isOriginalTrackingHubFence, isRetiredPlexView, isRetiredTrackingView, isTrackingPath, renderLiteralFence} from './tracking-fence';
import {isTrackingFrontmatter, isTrackingNote} from './tracking-write-retired';

// Reading can remain hidden in the DOM across a plugin reload. A symbol survives
// module replacement without treating an authored HTML attribute as ownership.
const fenceOwner = Symbol.for('jack-library.native-fence-owner');
type FenceStamp = {file: TFile; path: string; retired: boolean; chartRoot?: HTMLElement};
type NativeFence = HTMLElement & {[fenceOwner]?: FenceStamp};

export function registerLibraryBlocks(plugin: Plugin, needs: Needs, state: {
    disposed: () => boolean;
    runner: ViewRunner;
    documentBlocks?: MediaNoteBodies;
    ready: () => Promise<boolean>;
    enabled: () => boolean;
    plainMarkdown?: (file: TFile) => boolean;
    heights: BlockHeights;
    hosts: Set<ViewHost>;
    timings: Array<{path: string; view: string; ms: number}>;
}): (changed?: ReadonlySet<string>) => void {
    const blocks = new Map<ViewHost, {file: TFile; path: string; plain: boolean; enabled: boolean; view: string}>();
    registerCodeBlockQuietly(plugin,needs,'library',(source,el,context) => {
        if (state.disposed()) return;
        delete (el as NativeFence)[fenceOwner];
        const path = context?.sourcePath;
        if (!canonicalNotePath(path)) {
            renderLiteralFence(el, source);
            return;
        }
        const match = parseLibraryDirective(source);
        const view = match?.[1] ?? '';
        if (isRetiredPlexView(view)) {
            const literal = renderLiteralFence(el, source);
            if (!match?.[2] && !isTrackingPath(path) && !isTrackingFrontmatter(context.frontmatter ?? undefined)) literal.setAttribute('data-folio-plex-fence', 'readonly-v1');
            return;
        }
        if (isTrackingPath(path) || isRetiredTrackingView(view) || isTrackingFrontmatter(context.frontmatter ?? undefined)) {
            renderLiteralFence(el, source, isOriginalTrackingHubFence(path, view, match?.[2]));
            return;
        }
        if (!match || !/^[\w-]+$/u.test(view) || typeof context.addChild !== 'function') {
            renderLiteralFence(el, source);
            return;
        }
        let input: unknown;
        try {
            input = match[2] ? JSON.parse(match[2]) : undefined;
        } catch {
            renderLiteralFence(el, source);
            return;
        }
        const file = plugin.app.vault.getFileByPath(path);
        if (!file || isTrackingNote(plugin.app, file)) {
            renderLiteralFence(el, source);
            return;
        }
        if (view === 'document-block' || (state.documentBlocks && /^view media-stacks(?:\r?\n)?$/u.test(source))) {
            if (state.documentBlocks) state.documentBlocks.mountDocumentBlock(el, file, source, context);
            else renderLiteralFence(el, source);
            return;
        }
        const owner = {file, path, view, enabled: state.enabled(), plain: !!state.plainMarkdown?.(file)};
        const child = new ViewHost(el,state.runner,file,view,input,ms => { state.timings.push({path: file.path,view,ms}); if (state.timings.length>200) state.timings.shift(); }, {
            ready: state.ready,
            enabled: state.enabled,
            source,
            tracking: () => isTrackingNote(plugin.app, file) || !!state.plainMarkdown?.(file),
        }, state.heights);
        blocks.set(child, owner);
        const native = view === 'media-chart' || view === 'media-header' || view === 'media-hero' || view === 'tv-episode-review';
        const stamp: FenceStamp = {file, path, retired: false};
        if (native) (el as NativeFence)[fenceOwner] = stamp;
        state.hosts.add(child);
        child.register(() => {
            state.hosts.delete(child);
            blocks.delete(child);
            if (!native || !state.disposed() || !owner.enabled || owner.plain) return;
            stamp.retired = true;
            // A pending read can remove the chart after teardown. Remember only
            // the admitted chart's own wrapper, never a literal or unowned fence.
            if (view === 'media-chart') stamp.chartRoot = el.querySelector('.library-chart')?.parentElement ?? undefined;
        });
        context.addChild(child);
    }, (file, reading) => {
        if (state.disposed() || !state.enabled() || state.plainMarkdown?.(file) || plugin.app.vault.getFileByPath(file.path) !== file) return false;
        for (const el of reading.querySelectorAll<NativeFence>('.block-language-library')) {
            const stamp = el[fenceOwner];
            if (!stamp?.retired || stamp.file !== file || stamp.path !== file.path) continue;
            if (stamp.chartRoot?.parentElement === el && !stamp.chartRoot.hasChildNodes()) return true;
            if (el.querySelector('.library-chart, .library-header, .library-tv-episode-review')) return true;
        }
        return false;
    });
    // Obsidian owns the Live Preview fence widget. A decoration refresh alone
    // leaves its mounted render child intact, so repaint it in place.
    return changed => {
        if (state.disposed()) return;
        for (const [child, owner] of blocks) {
            const {file, view} = owner;
            if (owner.path !== file.path || plugin.app.vault.getFileByPath(owner.path) !== file) continue;
            const plain = !!state.plainMarkdown?.(file);
            const enabled = state.enabled();
            if (owner.plain === plain && owner.enabled === enabled) {
                if (!enabled || plain || !changed?.size || isTrackingNote(plugin.app, file)) continue;
                let surface: string;
                if (view === 'tv-episode-review') surface = 'episode-review';
                else if (/^(?:Resources\/Views\/)?media-(?:header|hero)(?:\/view\.js)?$/u.test(view)) surface = 'book-header';
                else if (view === 'media-chart' || view === 'Resources/Views/media-chart') {
                    const sales: unknown = plugin.app.metadataCache.getFileCache(file)?.frontmatter?.sales_data;
                    surface = sales != null && sales !== '' ? 'game-chart' : 'movie-chart';
                } else continue;
                if (!changed.has(surface)) continue;
            }
            owner.enabled = enabled;
            owner.plain = plain;
            void child.paint();
        }
    };
}
