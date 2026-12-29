import {discoveryWidgets} from './discovery-widget-options';
import {watchMediaCustomization, titleProfile, type TitleKind} from './media-customization';
import {widgetValue, type WidgetSpec} from './widget-settings';
import {homeSections, hubSections, annualSections, recapSections} from './home-widget-options';
import {watchWishlist} from './wishlist';
import {hubControls} from './document-hub';
import {runtimeText} from './page-model';
import {followedPlaylistStates, type PlaylistState} from './playlist-model';
import type {TvAiring} from './tv-airing';
import type {Thumbnails} from './thumbnails';
import {Component, TFile, type App} from 'obsidian';
import type {LibraryIndex, MediaRow} from './lens-index';
import type {Medium} from './media-lens-schemas';
import type {ImageRole} from './images';
import type {CommandRunOptions} from './media-commands';
import {dashboardViewName} from './dashboard-names';
import {onHubShelf, hubSplit, isActiveHubStatus, mediaDef, type Frontmatter} from './dashboard-media';
import {renderHub} from './dashboard-hub';
import {capturePlaylistDestination} from './playlist-model';
import {captureLifecycleScope} from './native-hub-lifecycle';
import {clearYearWrapLines, renderYearWrap} from './year-wrap-view';
import {renderHome, withTvProgress} from './home-view';
import type {HiddenStore} from './hidden-store';
import {openStalledSheet, waitingLabel, type StalledActions, type StalledEntry} from './stalled-sheet';
import {keepUntil} from './engaged';
import {HOME_MEDIA} from './home-model';
import {renderYearHeader} from './year-header';
import {renderLensWidget, lensWidgetMedium, isStockShelf, type LensWidgetArgs, type ShelfState} from './dashboard-lens';
import {renderLibraryLens} from './library-lens';
import {savedStore, LENS_STORE} from './saved-lenses';
import {live} from './dashboard-ui';
import {isTrackingNote} from './tracking-write-retired';
import {bookAttention, startReading} from './book-catchup-sheet';
import type {MediaFolderRevision} from './media-folders';
import {captureBookFolderScope, checkCurrentBookFolder, isScopedBookPath, type BookFolderScope} from './book-folder-scope';
import {gameAttention} from './game-sort-sheet';
import {seenAttention} from './seen-sheet';
import type {SlotboxIndex} from './slotbox-note';
export {isDashboardView} from './dashboard-names';





export interface DashboardApi {
    require?<T>(path: string): Promise<T>;
    commands: {run(id: string, options?: CommandRunOptions): Promise<void>};
    pages: {kindOf(file: TFile): string; sourceOf(file: TFile): TFile; isPreview(file: TFile): boolean};
    props: {frontmatter(file: TFile | null): Frontmatter};
    images: {display(raw: unknown, role?: ImageRole, from?: string): string; local?(raw: unknown, from?: string): TFile | null};
}
export interface DashboardIndex extends Partial<Pick<LibraryIndex, 'watchRowList' | 'scopedFolderPath' | 'on' | 'isScopedMember' | 'mediaScopeRevision' | 'ensureSearchCredits' | 'isSearchCreditsPending'>> {
    isMediaPending?(medium: Medium, verifiedPlaylist?: TFile): boolean;
    ready: Promise<void>; rows(medium: Medium): MediaRow[]; premiseOf(file: TFile): Promise<string>;
}
export interface DashboardDeps {quickSheetDeps?:import('./seen-sheet').SeenDeps['quickDeps'];openSeenTheater?:import('./seen-sheet').SeenDeps['openTheater'];active?(): boolean; track?(work: Promise<unknown>): void; slotbox?: SlotboxIndex; openListAdd?(options: {medium: Medium}): void; openLens?(query: string, from: TFile, sort?: string): void; app: App; tvAiring?: TvAiring; api: DashboardApi; index: DashboardIndex; openLog?: () => void; openTimeline?: () => void; openSearch?: () => void; openSaved?: () => void; quickSheet?: (file: TFile) => void; sorted?: HiddenStore; stalled?: StalledActions; thumbnails?: Thumbnails; opened?: (file: TFile) => void;
    openCreatedPlaylist?: import('./dashboard-hub').HubDeps['openCreatedPlaylist'];
    historySource?: import('./title-history-data').HistorySource;
    readBookFolders?: () => MediaFolderRevision;
    bindAppearance?(root: HTMLElement): (() => void) | undefined;
    watchBookFolders?(listener: () => void): () => void;
}

export function createCoverFiles(_app: App, api: DashboardApi): (file: TFile) => TFile | null {
    return file => {
        const source = api.pages.sourceOf(file), fm = api.props.frontmatter(source);
        for (const raw of [fm.display_cover, fm.Cover, fm.poster_url, fm.Image, fm.image].flatMap(value => (Array.isArray(value) ? value as unknown[] : [value]))) {
            if (api.images.display(raw, 'cover', source.path)) return api.images.local?.(raw, source.path) ?? null;
        }
        return null;
    };
}

/** media-pages coverOf: display_cover, Cover, poster_url, Image (the linked original's for previews). */
export function createCovers(_app: App, api: DashboardApi): (file: TFile) => string {
    return file => {
        const source = api.pages.sourceOf(file), fm = api.props.frontmatter(source);
        for (const raw of [fm.display_cover, fm.Cover, fm.poster_url, fm.Image, fm.image].flatMap(value => (Array.isArray(value) ? value as unknown[] : [value]))) {
            const resolved = api.images.display(raw, 'cover', source.path);
            if (resolved) return resolved;
        }
        return '';
    };
}

// Only public section names belong in the note. A thrown message can include private content.
const failed = (root: HTMLElement, name: string) => {
    const section = name === 'library-home' ? 'Home' : name === 'library-reviews' ? 'Reviews' : name === 'library-highlights' ? 'Highlights' : 'this section';
    root.empty();
    root.createDiv({cls: 'library-dashboard-error', text: `Couldn’t load ${section}. Reopen the page.`});
};
const record = (input: unknown): Record<string, unknown> => (input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {});

/** A Keep watching hold (or its Undo, or one synced from another device) changes no note, so `live` won't see it. */
const redrawOnKeep = (deps: DashboardDeps, scope: Component, root: HTMLElement, name: string, draw: () => void) => { if (deps.sorted) scope.register(deps.sorted.subscribe(() => { try { draw(); } catch { failed(root, name); } })); };

// Keep local reading position across a settings refresh. Only restore the
// disclosure buttons owned by these renderers, never replay a note action.
function redrawDashboard(root: HTMLElement, draw: () => void) {
    const section = (node: Element) => node.closest('.library-attention') ? 'attention' : node.closest('.lhm-section')?.querySelector('.lhm-title')?.textContent ?? '';
    const key = (node: Element) => JSON.stringify([section(node), node.localName, node.className,
        node.getAttribute('data-library-focus-key') ?? node.getAttribute('data-href') ??
        node.getAttribute('data-hub-section') ?? node.getAttribute('data-hub-status') ?? node.textContent]);
    const doc = root.ownerDocument, focused = doc.activeElement;
    const target = focused && root.contains(focused) && doc.hasFocus() ? key(focused) : undefined;
    const strips = () => [...root.querySelectorAll<HTMLElement>('.fp-flow')];
    const scroll = new Map(strips().map(strip => [section(strip), strip.scrollLeft]));
    const expanded = new Set([...root.querySelectorAll('button.library-see-all[aria-expanded=true]')].map(section));
    draw();
    if (expanded.size) for (const button of root.querySelectorAll<HTMLButtonElement>('button.library-see-all[aria-expanded=false]')) {
        if (expanded.has(section(button))) button.click();
    }
    for (const strip of strips()) strip.scrollLeft = scroll.get(section(strip)) ?? 0;
    // A redraw may have moved focus elsewhere. Never guess between repeated actions.
    if (!target || doc.activeElement !== doc.body) return;
    const matches = [...root.querySelectorAll<HTMLElement>('button, a')].filter(node => key(node) === target);
    if (matches.length === 1 && !matches[0].closest('[hidden], .is-hidden, :disabled')) matches[0].focus({preventScroll:true});
}

export async function mountDashboardView(root: HTMLElement, file: TFile, view: string, input: unknown, scope: Component, deps: DashboardDeps): Promise<void> {
    const name = dashboardViewName(view);
    if (!name) throw new Error('Library: not a dashboard view');
    const {app, api, index} = deps;
    const path = file.path;
    let unloaded = false;
    scope.register(() => { unloaded = true; });
    await index.ready;
    if (unloaded || file.path !== path || isTrackingNote(app, file) || deps.active?.() === false) return;
    // The block owns this root through each redraw. The Markdown around it
    // belongs to the vault, including in a split pane or popout.
    const unbind = deps.bindAppearance?.(root);
    if (unbind) scope.register(unbind);
    // Re-read only this block's effective options. An edit to a title profile
    // or an unrelated widget must leave the current dashboard tree intact.
    const watchOptions = (specs: WidgetSpec[], draw: () => void, kind: TitleKind | 'library' = 'library', labels?: TitleKind) => {
        const keys = specs.flatMap(spec => spec.kinds.includes(kind) ? spec.options.map(option => spec.id + '.' + option.id) : []);
        if (!keys.length && !labels) return;
        const signature = () => JSON.stringify([labels && titleProfile(app, labels).labels,
            ...keys.map(key => widgetValue(app, kind, key))]);
        let previous = signature();
        scope.register(watchMediaCustomization(app, () => {
            if (unloaded || file.path !== path || deps.active?.() === false) return;
            const next = signature();
            if (next === previous || isTrackingNote(app, file)) return;
            previous = next;
            try {
                // A saved search owns its asynchronous paint and scroll lifetime.
                if (name === 'media-lens') draw();
                else redrawDashboard(root, draw);
            } catch {failed(root, name);}
        }));
    };
    const args = record(input);
    const cover = createCovers(app, api);
    const {sorted, stalled} = deps;
    const heldUntil = (path: string) => (sorted ? keepUntil(sorted.keys(path)) : '');
    const watchMedia = (media: readonly Medium[], redraw: () => void, extra = (_path: string) => false, delay = 600) => {
        const roots = () => media.map(medium => {
            const current = index.scopedFolderPath?.(medium);
            return current === undefined ? mediaDef(medium).folder : current;
        });
        const gameLists = media.includes('game') && mediaDef('game').folder + '/Playlists/';
        const depends = (path: string, folders = roots()) => extra(path) || !!gameLists && path.startsWith(gameLists) || folders.some(folder => folder !== null &&
            (path === folder || path.startsWith(folder + '/') || folder.startsWith(path + '/')));
        const watchIndex = index.on?.bind(index);
        const watch = watchIndex && ((schedule: () => void) => {
            let previous = roots();
            return watchIndex('changed', paths => {
                const current = roots();
                if (previous.some((folder, i) => folder !== current[i]) || paths.some(path => depends(path, current))) schedule();
                previous = current;
            });
        });
        live(app, scope, root, depends, redraw, {
            delay, watch, refreshDetached: name === 'media-lens' && isStockShelf(args),
        });
    };
    const canOpen = (medium: Medium, file: TFile) => index.scopedFolderPath?.(medium) === undefined
        || index.isScopedMember?.(medium, file) === true;
    const openWaiting = sorted && stalled ? (entries: StalledEntry[]) => {
        const current = entries.filter(({medium, row}) => canOpen(medium, row.file));
        if (current.length) openStalledSheet(app, current, {...stalled, sorted, cover});
    } : undefined;
    if (name === 'library-highlights') {
        const {renderHighlights} = await import('./highlights-view');
        const {isPublicBookAnnotation, HighlightsIndex} = await import('./highlights-index');
        if (unloaded) return;
        const {slotbox, readBookFolders} = deps;
        if (!slotbox) throw new Error('Library: Slotbox unavailable');
        let child: Component | undefined, mounted: BookFolderScope | null = null;
        const current = (book: BookFolderScope): boolean => {
            if (unloaded || deps.active?.() === false) return false;
            try {checkCurrentBookFolder(app.vault, book); return true;}
            catch {return false;}
        };
        const refresh = () => {
            if (unloaded || deps.active?.() === false || mounted && current(mounted)) return;
            let book: BookFolderScope | null = null;
            try {if (readBookFolders) book = captureBookFolderScope(app.vault, readBookFolders);}
            catch { /* An unavailable or unconfirmed selection produces an empty view. */ }
            if (child && !mounted && !book) return;
            child?.unload();
            mounted = book;
            const owner = child = new Component();
            owner.load();
            const active = () => !unloaded && child === owner && deps.active?.() !== false && (!book || current(book));
            const accepts = (candidate: TFile) => !!book && isScopedBookPath(candidate.path, book)
                && isPublicBookAnnotation(app.metadataCache.getFileCache(candidate)?.frontmatter ?? {});
            const census = new HighlightsIndex(app, {folder: book?.folder ?? null, path: book?.path ?? null, current: active});
            owner.register(() => census.dispose());
            const onFailure = () => {if (active()) failed(root, name);};
            const highlights = renderHighlights(root, file, {app, scope: owner, slotbox, failed: onFailure, index: census, active, accepts});
            const changed = new Set<string>();
            if (book) live(app, owner, root, path => {
                if (!isScopedBookPath(path, book)) return false;
                changed.add(path);return true;
            }, () => {highlights.refresh([...changed]);changed.clear();}, {delay: 600, refreshDetached: true});
            void highlights.ready.catch(onFailure);
        };
        scope.register(() => child?.unload());
        if (deps.watchBookFolders) scope.register(deps.watchBookFolders(refresh));
        // Index events also cover folder moves and same-path replacements without a settings edit.
        if (index.on) scope.register(index.on('changed', refresh));
        refresh();return;
    }
    if (name === 'library-reviews') {
        const {mountReviews} = await import('./reviews-view');
        if (!unloaded) mountReviews(root, file, scope, deps, cover, () => failed(root, name));
        return;
    }
    if (name === 'media-hub') {
        const def = mediaDef(args.medium);
        const section = args.section;
        const shelf = args.shelf;
        if (shelf !== undefined && shelf !== 'active' && shelf !== 'off') throw Error('Library: unknown media hub shelf');
        if (section !== undefined && (typeof section !== 'string' || args.medium !== def.key || !Object.hasOwn(hubControls(def.key), section))) {
            throw new Error('Library: unknown media hub section');
        }
        const attention = section === undefined || section === 'attention';
        const catchUpAttention = () => {
            if (!sorted) return [];
            if (def.key === 'game') return gameAttention({app, get rows() {return index.rows('game');}, cover, sorted,
                readGameFolders: deps.readBookFolders, active: () => deps.active?.() !== false, track: work => deps.track?.(work)});
            const rows = index.rows(def.key);
            return def.key === 'book' ? bookAttention({app, rows, cover, sorted, readBookFolders: deps.readBookFolders, active: () => deps.active?.() !== false, track: work => deps.track?.(work)}) : def.key === 'movie' ? seenAttention({app, rows, cover, sorted,quickDeps:deps.quickSheetDeps, openTheater:deps.openSeenTheater, active: () => deps.active?.() !== false, track: work => deps.track?.(work)}) : [];
        };
        const waitingAttention = (waiting: MediaRow[]) => {
            return waiting.length && openWaiting ? [{text: waitingLabel(waiting.length), open: () => openWaiting(waiting.map(row => ({row, medium: def.key})))}] : [];
        };
        const draw = () => {
            const indexed = index.rows(def.key);
            const rows = def.key === 'tv' ? withTvProgress(app, indexed, deps.readBookFolders, canOpen) : indexed;
            const groups = attention ? hubSplit(def, rows, Date.now(), heldUntil) : undefined;
            return renderHub(root, file, def, {app, tvGroups: def.key === 'tv' ? groups : undefined, active: () => !unloaded && deps.active?.() !== false, openCreatedPlaylist: deps.openCreatedPlaylist, openListAdd: options => deps.openListAdd?.(options), openLens: deps.openLens ? (query, sort) => deps.openLens!(query, file, sort) : undefined, rows, heldUntil, attention: groups ? [...waitingAttention(groups.waiting), ...catchUpAttention()] : undefined, cover, coverFile: createCoverFiles(app, api), thumbnails: deps.thumbnails, isPreview: f => api.pages.isPreview(f), runCommand: (id, options) => api.commands.run(id, options), quickSheet: deps.quickSheet,
            capturePlaylist: () => deps.readBookFolders && args.medium === def.key
                ? capturePlaylistDestination(app, def.key, deps.readBookFolders) : undefined,
            captureLifecycle: () => deps.readBookFolders && args.medium === def.key
                ? captureLifecycleScope(app, def.key, index, deps.readBookFolders, candidate => api.pages.isPreview(candidate)) : undefined,
            canOpen: title => canOpen(def.key, title)}, section, shelf);
        };
        draw();
        const sections = section === 'now' ? ['shelf','progress'] : [section === 'attention' ? 'waiting' : section];
        const kind = def.key === 'tv' ? 'tv-show' : def.key;
        const labels = section === undefined || section === 'counts' || section === 'overview' || section === 'now';
        watchOptions(section === undefined ? hubSections : hubSections.filter(spec => sections.includes(spec.id.slice(4))),
            draw, kind, labels ? kind : undefined);
        if ((def.key === 'book' || def.key === 'game') && (section === undefined || section === 'counts')) {
            scope.register(watchWishlist(app, () => {
                if (unloaded || file.path !== path || deps.active?.() === false) return;
                try {draw();} catch {failed(root, name);}
            }));
        }
        if ((section === undefined || def.key === 'book') && deps.watchBookFolders) scope.register(deps.watchBookFolders(() => {
            if (!unloaded && deps.active?.() !== false) draw();
        }));
        if (attention || section === 'counts' || section === 'now') redrawOnKeep(deps, scope, root, name, draw);
        watchMedia([def.key], () => { try { draw(); } catch { failed(root, name); } });
        return;
    }
    if (name === 'library-year') {

        const def = mediaDef(args.medium);
        let releaseYear: (() => void) | undefined;
        scope.register(() => releaseYear?.());
        const draw = () => {
            releaseYear?.();
            releaseYear = renderYearHeader(root, file, args, {app, rows: medium => index.rows(medium), runCommand: (id, options) => api.commands.run(id, options)});
        };
        draw();
        watchOptions(annualSections, draw);
        watchMedia([def.key], () => { try { draw(); } catch { failed(root, name); } }, path => path === file.path);
        return;
    }
    if (name === 'library-wrap') {
        const rows = () => ({movie: index.rows('movie'), tv: index.rows('tv'), book: index.rows('book'), game: index.rows('game')});
        const readRevision = () => {
            try {return deps.readBookFolders?.().revision;}
            catch {return null;}
        };
        const draw = () => {
            // A click can arrive before watchMedia redraws, even after switching away and back.
            const revision = readRevision(), generation = index.mediaScopeRevision;
            renderYearWrap(root, file, args, {app, rows, cover, historySource: deps.historySource, canOpen: (medium, target) =>
                !unloaded && deps.active?.() !== false && generation === index.mediaScopeRevision
                && revision !== null && revision === readRevision() && canOpen(medium, target)});
        };
        draw();
        watchOptions(recapSections, draw);
        watchMedia(HOME_MEDIA, () => {try {clearYearWrapLines(Number(args.year ?? file.basename.replace(/^Your /u, ''))); draw();} catch {failed(root, name);}}, path => path === file.path);
        return;
    }
    if (name === 'library-home') {

        const rows = () => ({movie: index.rows('movie'), tv: index.rows('tv'), book: index.rows('book'), game: index.rows('game')});
        const readSelection = deps.readBookFolders;
        const followed = new Set<string>();
        let releaseHome: (() => void) | undefined;
        scope.register(() => releaseHome?.());
        const currentPlaylists = () => {
            followed.clear();
            const states = followedPlaylistStates(app, sorted?.followingPaths() ?? [], readSelection);
            for (const state of states) followed.add(state.file.path);
            const pending = states.filter(state => state.next);
            if (pending.length < 2) return pending;
            // Home has always shown these in vault order, which can differ from the order of the marks.
            const byFile = new Map(pending.map(state => [state.file, state]));
            const ordered: PlaylistState[] = [];
            for (const handle of app.vault.getMarkdownFiles()) {
                const state = byFile.get(handle);
                if (state) ordered.push(state);
                if (ordered.length === pending.length) break;
            }
            return ordered;
        };
        const draw = () => {
            if (unloaded || deps.active?.() === false) return;
            let revision: number | undefined;
            if (readSelection) {
                try {revision = readSelection().revision;}
                catch { /* Pending settings cannot grant a Home write. */ }
            }
            const paths = readSelection ? new Map(index.rows('book').map(row => [row.file, row.file.path])) : undefined;
            const start = readSelection
                ? (row: MediaRow) => startReading(app, row, {
                    readSelection: () => {
                        const current = readSelection();
                        if (current.revision !== revision) throw new Error('Library: the Books folder changed; reopen Home');
                        return current;
                    },
                    active: () => !unloaded && deps.active?.() !== false && paths?.get(row.file) === row.file.path,
                })
                : (row: MediaRow) => startReading(app, row);
            releaseHome = renderHome(root, file, {app, historySource: deps.historySource, readMediaFolders: readSelection, openSearch: deps.openSearch, openSaved: deps.openSaved, followed: currentPlaylists,
                isMediaPending: index.isMediaPending?.bind(index),
                tvAiring: deps.tvAiring, rows, cover, heldUntil, openWaiting, openLog: deps.openLog, openTimeline: deps.openTimeline, runCommand: (id, options) => api.commands.run(id, options), startReading: start, canOpen, active: () => !unloaded && deps.active?.() !== false, receiptActive: () => deps.active?.() !== false});
        };
        draw();
        watchOptions(homeSections, draw);
        redrawOnKeep(deps, scope, root, name, draw);
        if (deps.tvAiring) scope.register(deps.tvAiring.onChange(() => { try { draw(); } catch { failed(root, name); } }));
        watchMedia(HOME_MEDIA, () => { try { draw(); } catch { failed(root, name); } }, path => followed.has(path));
        return;
    }
    if (name === 'media-lens') {
        const lensArgs = args as LensWidgetArgs, {key} = lensWidgetMedium(lensArgs);
        const def = mediaDef(key);
        const status = def.statuses.find(entry => entry.status === lensArgs.hubStatus);
        const inMotion = !!status && isActiveHubStatus(def, status.status);
        const rows = () => {
            const current = index.rows(key);
            if (lensArgs.hubStatus === undefined) return current;
            if (!status) return [];
            return inMotion ? hubSplit(def, current, Date.now(), heldUntil).active
                : current.filter(row => onHubShelf(row, key, status.status));
        };
        let paint = 0;
        const shelf: ShelfState | undefined = isStockShelf(lensArgs) ? {} : undefined;
        let scheduledScope = index.mediaScopeRevision;
        const active = () => !unloaded && (shelf ? file.path === path && deps.active?.() !== false
            : !lensArgs.saved || deps.active?.() !== false);
        const draw = async () => {
            const mine = ++paint, generation = index.mediaScopeRevision;
            scheduledScope = generation;
            await renderLensWidget(root, lensArgs, {
                app, rows, shelf, quickSheet: deps.quickSheet,
                canOpen: target => (!shelf || generation === index.mediaScopeRevision) && canOpen(key, target),
                pending: text => {
                    const credits = !!text && (key === 'movie' || key === 'tv') && (!args.medium || args.medium === key);
                    if (credits) index.ensureSearchCredits?.(key);
                    return index.isMediaPending?.(key) === true || (credits && index.isSearchCreditsPending?.(key) === true);
                },
                unavailable: () => index.scopedFolderPath?.(key) === null,
            }, () => mine === paint && active());
        };
        const redraw = () => { draw().catch(() => { if (active()) failed(root, name); }); };
        // A queued save or removal can commit while the first read is in flight.
        if (lensArgs.saved && active()) {
            scope.register(savedStore(app).subscribe((id, entry) => { if (id === def.sheet && entry === lensArgs.saved) redraw(); }));
            // Synced legacy changes arrive through the vault, outside this App's save callbacks.
            scope.registerEvent(app.vault.on('modify', changed => { if (changed instanceof TFile && changed.path === LENS_STORE) redraw(); }));
        }
        const kind = key === 'tv' ? 'tv-show' : key;
        if (lensArgs.hubStatus === undefined) {
            const defaults = discoveryWidgets.filter(spec => spec.id === 'saved-search').map(spec => ({
                ...spec, options: spec.options.filter(({id}) => id === 'sort' ? lensArgs.sort === undefined && lensArgs.direction === undefined
                    : id === 'limit' ? lensArgs.limit === undefined : id !== 'layout' || lensArgs.layout === undefined),
            }));
            watchOptions(defaults, redraw, 'library', kind);
        } else {
            // Generated rows have their own pagination. Only watch shelf details.
            const details = hubSections.filter(spec => spec.id === 'hub-shelf')
                .map(spec => ({...spec, options:spec.options.filter(option => option.id === 'details')}));
            watchOptions(details, redraw, kind, kind);
        }
        await draw();
        if (!active()) return;
        if (inMotion) redrawOnKeep(deps, scope, root, name, redraw);
        watchMedia([key], redraw, path => {
            // A revision can change without a path under this particular shelf.
            // Don't restart the debounce on every unrelated event until it paints.
            if (shelf && scheduledScope !== index.mediaScopeRevision) {
                scheduledScope = index.mediaScopeRevision;
                return true;
            }
            return path === LENS_STORE;
        }, 700);
        return;
    }
    const def = mediaDef(args.medium);
    const store = savedStore(app);
    await store.ready();
    if (unloaded) return;
    renderLibraryLens(root, file, def, args, {app, scope, rows: () => index.rows(def.key), cover, coverFile: createCoverFiles(app, api), thumbnails: deps.thumbnails, premise: f => index.premiseOf(f), runtimeText, saved: store.for(def.sheet), opened: deps.opened,
        active: () => deps.active?.() !== false,
        ensureCredits: () => index.ensureSearchCredits?.(def.key),
        creditsPending: () => index.isSearchCreditsPending?.(def.key) === true,
        pending: created => index.isMediaPending?.(def.key, created) === true,
        folder: () => index.scopedFolderPath?.(def.key), folderRevision: () => index.mediaScopeRevision,
        read: deps.readBookFolders, unchanged: () => index.watchRowList?.(def.key),
        canOpen: file => canOpen(def.key, file),
        watchRows: index.on ? refresh => watchMedia([def.key], refresh, undefined, 800) : undefined});
}
