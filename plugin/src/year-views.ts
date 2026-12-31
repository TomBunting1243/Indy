import {isTrackingFrontmatter, isTrackingNote} from './tracking-write-retired';
import {orderMedium} from './base-order';
import {animateDecoration} from './motion-runtime';
import {showFailure} from './failure-notice';







import {paintRowGlyphs, posterSignals} from './poster-signals';
import {Keymap, Menu, TFile, moment, setIcon, type App, type BasesEntry, type BasesView} from 'obsidian';
import {displayDate, displayGrade, monthDate} from './display-format';
import {statusToneOf} from './status-tone';
import {thumbSource, type Thumbnails} from './thumbnails';
import {QueueDragMotion, type QueueSlot} from './queue-motion';
import {
    RANK_FIELD, RELEASE_FIELD, FINISHED_FIELD, dayOf, gradeScore, gradeSlot, moved, rankOrder, rankPatches, ranksNeedTidy, storedRank,
    upcomingCalendar, type Medium,
} from './year-model';

import {isScopedBookNote} from './book-folder-scope';
import type {BookBatchScope} from './book-batch-scope';

export type YearKind = 'ranking' | 'calendar';
type Patch = Record<string, string | number | boolean | null | string[] | undefined>;
export interface YearServices {
    app: App;
    images: {display(raw: unknown, role?: 'cover' | 'card', from?: string): string; local(raw: unknown, from?: string): TFile | null};
    thumbnails?: Thumbnails;
    /** ProductionEdits.editMany: one action, one Notice with Undo. */
    watchOrder?(refresh: (paths: string[]) => void): () => void;
    orderMember?(medium: Medium, file: TFile): boolean;
    editMany(items: ReadonlyArray<{file: TFile; patch: Patch; expectedPath?: string; expectedRank?: number | null; expectedMedium?: string}>, label: string, books?: BookBatchScope, peers?: ReadonlyArray<{file: TFile; expectedPath: string; expectedRank: number | null}>): Promise<unknown>;
    captureBooks?(active: () => boolean): BookBatchScope | undefined;
    quickSheet?(file: TFile): void;
    today(): string;
}
export interface YearView {update(): void; unload(): void;}

type FM = Record<string, unknown>;
const text = (value: unknown): string => typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
const plainLink = (value: unknown): string => {const raw = text(Array.isArray(value) ? value[0] : value), m = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/u.exec(raw); return m ? (m[2] ?? m[1].split('/').pop() ?? '').trim() : raw;};
const mediumOf = (path: string, fm: FM): Medium | null => {
    const type = text(fm.Type ?? fm.type).toLowerCase();
    if (type === 'movie' || !type && path.startsWith('Library/Movies/')) return 'movie';
    if ((type === 'tv' || type.startsWith('tv-')) || !type && path.startsWith('Library/TV/')) return 'tv';
    if (type === 'book' || !type && path.startsWith('Library/Books/')) return 'book';
    if (type === 'game' || type === 'video game' || !type && path.startsWith('Library/Video Games/')) return 'game';
    return null;
};
const MEDIUM_OF_NOTE: Record<string, Medium> = {movie: 'movie', tv: 'tv', book: 'book', game: 'game', 'video game': 'game'};
const titleOf = (file: TFile, fm: FM): string => (text(fm.Title) || file.basename).replace(/\s+\(\d{4}\)$/u, '');


/** The note a view sits in (its year and medium); null for a Base opened on its own. */
function hostNote(view: BasesView): TFile | null {
    const controller = view as unknown as {currentFile?: TFile | null; ctrl?: {currentFile?: TFile | null}};
    const file = controller.currentFile ?? controller.ctrl?.currentFile ?? null;
    return file && typeof file.path === 'string' ? file : null;
}
function hostYear(app: App, view: BasesView): {year: number | null; medium: Medium | null} {
    const file = hostNote(view), fm = file ? (app.metadataCache.getFileCache(file)?.frontmatter ?? {}) : {};
    const year = Number(fm.Year);
    return {year: Number.isInteger(year) ? year : null, medium: MEDIUM_OF_NOTE[text(fm['Media Type']).toLowerCase()] ?? null};
}

/** A title's cover, small: display_cover, Cover, poster_url (as the hubs do). */
function coverInto(parent: HTMLElement, services: YearServices, file: TFile, fm: FM, medium: Medium | null, cssWidth: number): void {
    parent.empty();
    setIcon(parent, medium === 'book' ? 'book-open' : medium === 'game' ? 'gamepad-2' : medium === 'tv' ? 'tv' : 'film');
    const {app, images, thumbnails} = services;
    if (isTrackingNote(app, file)) return;
    let raw: unknown, url = '';
    for (raw of [fm.display_cover, fm.Cover, fm.poster_url]) if (raw && (url = images.display(raw, 'card', file.path))) break;
    if (!url) return;
    const show = (src: string) => {
        const img = parent.createEl('img', {attr: {alt: '', decoding: 'async', loading: 'lazy'}});
        img.addEventListener('load', () => parent.addClass('has-art'), {once: true});
        img.addEventListener('error', () => {img.remove(); parent.removeClass('has-art');}, {once: true});
        img.src = src;
    };

    const width = thumbnails?.width(cssWidth) ?? 240, source = thumbnails?.supported ? thumbSource(images.local(raw, file.path), url, width) : null;
    if (!thumbnails || !source) {show(url); return;}
    const known = thumbnails.known(source, width);
    if (known) {show(known); return;}
    if (typeof source === 'string') {show(url); void thumbnails.get(source, width); return;}
    void thumbnails.get(source, width).then(thumb => {if (parent.isConnected && !parent.querySelector('img')) show(thumb ?? url);});
}
function openNote(app: App, file: TFile, event: MouseEvent): void {
    event.preventDefault();
    void app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file);
}
function pill(parent: HTMLElement, label: string, tone: string): HTMLElement {
    return parent.createSpan({cls: `library-status library-year-pill library-status-${tone}`, text: label});
}

/* ======================================================================== your best of the year */
interface Ranked {path: string; file: TFile; fm: FM; title: string; rank: number | null; grade: string; finished: string; medium: Medium | null;}
class RankingView implements YearView {
    private readonly stopWatching?: () => void;
    private writable = false;
    private canRank(items = this.items, displayPending = false): boolean {
        const config = this.view.config;
        if (Number((config as {limit?: unknown})?.limit ?? config?.get('limit') ?? 0) > 0) return false;
        const member = this.services.orderMember?.bind(this.services);
        if (!member) return true;
        return new Set(items.map(item => item.path)).size === items.length && items.every(item => {
            const fm = this.services.app.metadataCache.getFileCache(item.file)?.frontmatter ?? {};
            const medium = orderMedium(item.path, fm, 'Year Rank');
            return medium && item.file.path === item.path && member(medium, item.file)
                && (storedRank(fm[RANK_FIELD]) === item.rank || displayPending && this.pending.get(item.path)?.file === item.file);
        });
    }
    private items: Ranked[] = [];
    private ranked: Ranked[] = [];
    /** The ranks just written, shown until Obsidian's cache reads them back (writes can take a second when the Mac is busy). */
    private pending = new Map<string, {file: TFile; before: number | null; after: number | null}>();
    /** Keyed by the actual file, not Base row order. rankOrder supplies the displayed order. */
    private visual: Map<TFile, string> | null = null;
    private deferred = false;
    private pendingTimer = 0;
    private settleTimer = 0;
    private busy = false;
    private disposed = false;
    private motion: QueueDragMotion | null = null;
    private arrived = '';
    /** The title whose handle had keyboard focus when a move began; redraws give it back until focus goes elsewhere. */
    private focusPath = '';
    private drag: {pointer: number; path: string; row: HTMLElement; startY: number; startX: number; mouse: boolean; timer: number; books?: BookBatchScope} | null = null;
    private listeners: Array<[string, EventListener]> = [];
    constructor(private readonly view: BasesView, private readonly root: HTMLElement, private readonly services: YearServices) {
        root.addClass('library-year', 'library-year-ranking');
        this.stopWatching = services.watchOrder?.(paths => {
            const changed = new Set(paths);
            if ((!changed.size || this.items.some(item => changed.has(item.path)))
                && (this.pending.size || this.writable !== this.canRank(this.items, true))) this.update();
        });
    }
    update(): void {
        if (this.disposed) return;
        if (this.drag || this.motion || this.busy) {this.deferred = true; return;}
        this.refresh();
    }
    private refresh(acceptIrregular = false): void {
        this.deferred = false;
        const app = this.services.app, entries: BasesEntry[] = this.view.data?.data ?? [];
        const next = new Map<TFile, string>(), stillPending = new Set<string>();
        const items = entries.map(entry => {
            const file = entry.file, fm = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
            const stored = storedRank(fm[RANK_FIELD]), waiting = this.pending.get(file.path);
            // Never project an old write onto a replaced file or hide a third-party rank.
            const pending = waiting?.file === file && waiting.before === stored && waiting.after !== stored;
            if (pending) stillPending.add(file.path);
            const item = {path: file.path, file, fm, title: titleOf(file, fm), rank: pending ? waiting.after : stored,
                grade: text(fm.Rating), finished: dayOf(fm[FINISHED_FIELD]) ?? monthDate(fm[FINISHED_FIELD]) ?? '',
                medium: mediumOf(file.path, fm)};
            // Capture values (not the mutable frontmatter object). Include everything the rows paint or use to select a writer.
            // Remote sources need only their stored value; URL normalization, thumbnails and DOM belong to the paint path.
            const covers = [fm.display_cover, fm.Cover, fm.poster_url].map(raw => {
                const target = String((Array.isArray(raw) ? raw[0] : raw) ?? '').trim();
                if (!target || /^https?:/iu.test(target)) return target;
                const local = this.services.images.local(raw, file.path);
                return [target, local?.path, local?.stat.mtime, local?.stat.size];
            });
            next.set(file, JSON.stringify([item.path, item.title, item.grade, item.finished, item.medium, covers,
                fm.Favorite === true, fm.Downloaded === true, isScopedBookNote(fm), isTrackingFrontmatter(fm)]));
            return item;
        });
        for (const path of this.pending.keys()) if (!stillPending.has(path)) this.pending.delete(path);
        const busy = String(this.busy || this.pending.size > 0);
        if (this.root.getAttribute('aria-busy') !== busy) this.root.setAttribute('aria-busy', busy);
        const writable = this.canRank(items, true);
        const sameContent = this.visual && this.writable === writable && this.items.length === items.length && next.size === items.length
            && [...next].every(([file, key]) => this.visual!.get(file) === key);
        if (sameContent) {
            const ranks = new Map(this.items.map(item => [item.file, item.rank]));
            if (items.every(item => ranks.get(item.file) === item.rank)) {this.clearSettle(); return;}
            // An Undo updates several files. Bases can briefly see only half the restored ranks.
            // Keep the last consistent view while the cache settles; real ties still appear after the grace period.
            if (!acceptIrregular && !this.busy && !this.pending.size && !ranksNeedTidy(this.ranked) && ranksNeedTidy(rankOrder(items).ranked)) {
                if (!this.settleTimer) this.settleTimer = this.root.ownerDocument.defaultView!.setTimeout(() => {
                    this.settleTimer = 0;
                    if (this.disposed) return;
                    if (this.drag || this.motion || this.busy) {this.deferred = true; return;}
                    this.refresh(true);
                }, 450);
                return;
            }
        }
        this.clearSettle();
        this.visual = next;
        this.items = items;
        this.writable = writable;
        this.render(Boolean(sameContent && new Set(items.map(item => item.path)).size === items.length));
    }
    private clearSettle(): void {
        this.root.ownerDocument.defaultView?.clearTimeout(this.settleTimer);
        this.settleTimer = 0;
    }
    unload(): void {this.disposed = true; this.stopWatching?.(); this.cancelDrag(); this.motion?.dispose(); this.motion = null; this.root.ownerDocument.defaultView?.clearTimeout(this.pendingTimer); this.clearSettle();}
    private render(reuse: boolean): void {
        const {ranked, unranked} = rankOrder(this.items);
        this.ranked = ranked;
        const active = this.root.ownerDocument.activeElement, focused = !!active?.instanceOf(HTMLElement) && this.root.contains(active) && active.matches('.library-queue-handle') ? active.closest<HTMLElement>('.library-year-row')?.dataset.path ?? '' : this.focusPath;
        if (!reuse) this.root.empty();
        if (!this.items.length) {this.root.createDiv({cls: 'library-year-empty', text: 'Nothing finished from this year yet · log a finish and it joins the ranking'}); return;}
        this.root.querySelector('.library-year-banner')?.remove();
        if (this.writable && ranked.length > 1 && ranksNeedTidy(ranked)) {
            const banner = this.root.createDiv({cls: 'library-year-banner'});
            this.root.prepend(banner);
            banner.createSpan({text: tieLine(ranked)});
            const tidy = banner.createEl('button', {text: 'Tidy ranks', attr: {type: 'button'}});
            tidy.addEventListener('click', () => {void this.write(this.ranked, [], 'Ranks tidied');});
        }
        const oldList = this.root.querySelector<HTMLElement>('.library-year-list');
        if (ranked.length) {
            const list = oldList ?? this.root.createDiv({cls: 'library-year-list', attr: {role: 'list'}});
            const tray = this.root.querySelector('.library-year-tray');
            if (tray && !oldList) this.root.insertBefore(list, tray);
            this.orderNodes(list, ranked, (item, i, prior) => {
                const row = prior ?? this.row(item, i);
                row.toggleClass('is-top', i < 3);
                const pos = row.querySelector('.library-queue-position');
                if (pos && pos.textContent !== String(i + 1)) pos.textContent = String(i + 1);
                return row;
            });
        } else oldList?.remove();
        const oldTray = this.root.querySelector<HTMLElement>('.library-year-tray');
        if (unranked.length) {
            const tray = oldTray ?? this.root.createDiv({cls: 'library-year-tray'});
            const head = tray.querySelector<HTMLElement>('.library-bases-group-heading') ?? tray.createDiv({cls: 'library-bases-group-heading'});
            head.empty();
            head.append(ranked.length ? 'Not ranked yet ' : 'Rank your year ');
            head.createSpan({text: String(unranked.length)});
            const chips = tray.querySelector<HTMLElement>('.library-year-chips') ?? tray.createDiv({cls: 'library-year-chips'});
            this.orderNodes(chips, unranked, (item, _i, prior) => prior ?? this.chip(chips, item));
        } else oldTray?.remove();
        if (focused) this.rowFor(focused)?.querySelector<HTMLElement>('.library-queue-handle')?.focus({preventScroll: true});
        if (this.arrived) {
            const row = this.rowFor(this.arrived);
            this.arrived = '';
            if (row) void animateDecoration(row, [{backgroundColor: 'color-mix(in srgb, var(--color-blue) 16%, var(--background-primary))'}, {backgroundColor: 'var(--background-primary)'}], {duration: 900, easing: 'ease-out'});
        }
    }
    /** Rank-only moves use the existing artwork/control nodes; no intermediate empty list or image reload. */
    private orderNodes(parent: HTMLElement, items: Ranked[], node: (item: Ranked, index: number, prior?: HTMLElement) => HTMLElement): void {
        const previous = new Map([...parent.children].map(el => [(el as HTMLElement).dataset.path, el as HTMLElement]));
        items.forEach((item, i) => {
            const next = node(item, i, previous.get(item.path));
            previous.delete(item.path);
            if (parent.children[i] !== next) parent.insertBefore(next, parent.children[i] ?? null);
        });
        for (const extra of previous.values()) extra.remove();
    }
    private rowFor(path: string): HTMLElement | undefined {return [...this.root.querySelectorAll<HTMLElement>('.library-year-row')].find(row => row.dataset.path === path);}
    private row(item: Ranked, i: number): HTMLElement {
        const row = this.root.ownerDocument.defaultView!.createEl('a');
        row.className = 'library-queue-row library-year-row' + (i < 3 ? ' is-top' : '');
        row.dataset.path = item.path;
        row.setAttribute('href', '#');
        row.setAttribute('role', 'listitem');
        row.draggable = false;
        row.createSpan({cls: 'library-queue-position', text: String(i + 1)});
        coverInto(row.createDiv({cls: 'library-queue-cover'}), this.services, item.file, item.fm, item.medium, 34);
        const copy = row.createDiv({cls: 'library-queue-copy'});
        copy.createDiv({cls: 'library-queue-title', text: item.title});
        const seen = item.finished ? `${item.medium === 'book' ? 'Read' : item.medium === 'game' ? 'Finished' : 'Seen'} ${displayDate(item.finished, false)}` : '';

        const signals = posterSignals(item.fm, item.medium ?? 'other');
        if (seen || signals.favorite || signals.downloaded) {const line = copy.createDiv({cls: 'library-queue-meta'}); paintRowGlyphs(line, signals); line.append(seen);}
        const grade = displayGrade(item.grade);
        if (grade && gradeScore(item.grade) !== null) row.createSpan({cls: 'library-year-grade' + gradeTone(item.grade), text: grade});
        else row.createSpan({cls: 'library-year-grade is-empty'});
        row.addEventListener('click', event => {if (!(event.target as HTMLElement).closest('.library-queue-handle')) openNote(this.services.app, item.file, event);});
        if (!this.writable) return row;
        const handle = row.createEl('button', {cls: 'library-queue-handle', attr: {type: 'button'}});
        setIcon(handle, 'grip-vertical');
        handle.createSpan({cls: 'library-visually-hidden', text: 'Move ' + item.title});
        handle.addEventListener('pointerdown', event => this.startDrag(event, item.path, row));
        handle.addEventListener('click', event => {event.preventDefault(); event.stopPropagation();});
        // Focus moving somewhere else lets go; a handle removed by a redraw (no next target) keeps it.
        handle.addEventListener('blur', event => {const next = event.relatedTarget as Node | null; if (next?.instanceOf(Node) && !this.root.contains(next)) this.focusPath = '';});
        handle.addEventListener('keydown', event => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
            event.preventDefault();
            const from = this.ranked.findIndex(x => x.path === item.path), to = event.shiftKey ? (event.key === 'ArrowUp' ? 0 : this.ranked.length - 1) : from + (event.key === 'ArrowUp' ? -1 : 1);
            if (to < 0 || to >= this.ranked.length || to === from) return;
            this.focusPath = item.path;
            void this.move(from, to);
        });
        row.addEventListener('contextmenu', event => {event.preventDefault(); const current = this.ranked.find(x => x.file === item.file && x.path === item.path); if (current) this.menu(event, current);});
        return row;
    }
    private chip(parent: HTMLElement, item: Ranked): HTMLElement {
        const chip = parent.createDiv({cls: 'library-year-chip'});
        chip.dataset.path = item.path;
        const open = chip.createEl('a', {cls: 'library-year-chip-title', attr: {href: '#'}});
        coverInto(open.createDiv({cls: 'library-queue-cover'}), this.services, item.file, item.fm, item.medium, 26);
        open.createSpan({text: item.title});
        open.addEventListener('click', event => openNote(this.services.app, item.file, event));
        const grade = displayGrade(item.grade);
        if (grade && gradeScore(item.grade) !== null) chip.createSpan({cls: 'library-year-grade' + gradeTone(item.grade), text: grade});
        if (!this.writable) return chip;
        const rank = chip.createEl('button', {cls: 'library-year-rank', text: 'Rank', attr: {type: 'button'}});
        rank.createSpan({cls: 'library-visually-hidden', text: ' ' + item.title});
        rank.addEventListener('click', () => {
            const current = this.items.find(x => x.file === item.file && x.path === item.path && x.rank === null);
            if (!current) {this.stale(); return;}
            const slot = gradeSlot(this.ranked, current.grade), order = [...this.ranked];
            order.splice(slot, 0, current);
            this.arrived = current.path;
            void this.write(order, [], `${current.title} ranked #${slot + 1}`);
        });
        return chip;
    }
    private captureBooks(): BookBatchScope | undefined {
        return this.services.captureBooks?.(() => !this.disposed);
    }
    private menu(event: MouseEvent, item: Ranked): void {
        const menu = new Menu(), list = this.ranked, i = list.indexOf(item), last = list.length - 1;
        const books = this.captureBooks();
        const fresh = () => this.ranked === list || this.stale();
        const moves: Array<[string, number]> = [['Move to top', 0], ['Move up', i - 1], ['Move down', i + 1], ['Move to bottom', last]];
        for (const [label, to] of moves) if (to >= 0 && to <= last && to !== i) menu.addItem(entry => entry.setTitle(label).onClick(() => {if (fresh()) void this.move(i, to, books);}));
        menu.addItem(entry => entry.setTitle('Remove rank').setIcon('minus-circle').onClick(() => {if (fresh()) void this.write(list.filter(x => x !== item), [item], `${item.title} unranked`, books);}));
        // The vault's own items (other plugins') follow the ranking's, so a failing one can't take them away.
        menu.addSeparator();
        try {this.services.app.workspace.trigger('file-menu', menu, item.file, 'library');} catch {/* another plugin's item */}
        menu.showAtPosition({x: event.clientX, y: event.clientY}, this.root.ownerDocument);
    }
    private async move(from: number, to: number, books = this.captureBooks()): Promise<void> {
        const item = this.ranked[from];
        await this.write(moved(this.ranked, from, to), [], `${item.title} is #${to + 1}`, books);
    }
    private stale(): false {
        showFailure(null, 'The ranking changed. Review the current order and try again.');
        this.update();
        return false;
    }
    private saving(): boolean {
        if (!this.busy && this.pending.size) this.update();
        if (!this.busy && !this.pending.size && !this.settleTimer) return false;
        showFailure(null, 'Waiting for Obsidian to confirm the last rank change. Try again in a moment.');
        return true;
    }
    /** Writes the ranks that make `order` read 1…N (and clears `removed`): shown at once, confirmed from the notes. */
    private async write(order: Ranked[], removed: Ranked[], label: string, books = this.captureBooks()): Promise<void> {
        if (this.disposed || this.drag || this.motion || this.saving()) return;
        // Drop can finish after a Base notification. Recheck current membership, file identity and sort inputs
        // without tearing down the rows (and their captured item objects) before the write.
        const current = new Set(this.items), liveFiles = new Set((this.view.data?.data ?? []).map(entry => entry.file));
        if (liveFiles.size !== this.items.length || (this.view.data?.data.length ?? 0) !== this.items.length
            || this.items.some(item => {
                const fm = this.services.app.metadataCache.getFileCache(item.file)?.frontmatter ?? {};
                return !liveFiles.has(item.file) || text(fm.Rating) !== item.grade
                    || (dayOf(fm[FINISHED_FIELD]) ?? monthDate(fm[FINISHED_FIELD]) ?? '') !== item.finished;
            }) || !this.writable || !this.canRank() || [...order, ...removed].some(item => !current.has(item))) {
            this.stale();
            return;
        }
        const patches = rankPatches(order, removed);
        if (!patches.length) return;
        const byPath = new Map([...order, ...removed].map(item => [item.path, item]));
        this.busy = true;
        try {
            for (const patch of patches) {
                const item = byPath.get(patch.path)!;
                this.pending.set(patch.path, {file: item.file, before: item.rank, after: patch.rank});
            }
            this.refresh();
            const changes = patches.map(p => {
                const item = byPath.get(p.path)!;
                return {file: item.file, patch: {[RANK_FIELD]: p.rank ?? undefined},
                    ...(books ? {expectedPath: item.path, expectedRank: item.rank, ...(isScopedBookNote(item.fm) ? {expectedMedium: 'book'} : {})} : {})};
            });
            if (books && this.services.orderMember) {
                const peers = order.map(item => ({file: item.file, expectedPath: item.path, expectedRank: item.rank}));
                await this.services.editMany(changes, label, books, peers);
            } else if (books) await this.services.editMany(changes, label, books);
            else await this.services.editMany(changes, label);
        } catch (error) {
            for (const patch of patches) this.pending.delete(patch.path);
            showFailure(error, 'Couldn’t change the ranking · ' + (error instanceof Error ? error.message.replace(/^Library: /u, '') : 'try again'));
        } finally {
            this.busy = false;
            if (!this.disposed) {
                const win = this.root.ownerDocument.defaultView!;
                win.clearTimeout(this.pendingTimer);
                // The cache normally confirms within a second; after five the notes' own values win again.
                this.update();
                if (this.pending.size) this.pendingTimer = win.setTimeout(() => {this.pending.clear(); this.update();}, 5000);
            }
        }
    }
    /* ---------------------------------------------------------------- drag (the hubs' up-next motion) */
    private scroller(): HTMLElement {
        return this.root.closest<HTMLElement>('.markdown-preview-view, .cm-scroller, .bases-view') ?? this.root;
    }
    private startDrag(event: PointerEvent, path: string, row: HTMLElement): void {
        if (event.pointerType === 'mouse' && event.button !== 0 || this.motion || this.ranked.length < 2 || this.saving()) return;
        event.stopPropagation();
        if (event.pointerType === 'mouse') event.preventDefault();
        this.cancelDrag();
        if (this.rowFor(path) !== row) {this.stale(); return;}
        const win = this.root.ownerDocument.defaultView!, mouse = event.pointerType === 'mouse';
        this.drag = {pointer: event.pointerId, path, row, startY: event.clientY, startX: event.clientX, mouse, books: this.captureBooks(), timer: mouse ? 0 : win.setTimeout(() => this.pickup(event.clientY), 250)};
        this.listeners = [
            ['pointermove', e => this.pointerMove(e as PointerEvent)],
            ['pointerup', e => this.pointerEnd(e as PointerEvent)],
            ['pointercancel', () => this.cancelDrag()],
            ['keydown', e => {if ((e as KeyboardEvent).key === 'Escape') this.cancelDrag();}],
        ];
        for (const [type, listener] of this.listeners) this.root.addEventListener(type, listener, true);
        try {this.root.setPointerCapture(event.pointerId);} catch {this.cancelDrag();}
    }
    private pickup(pointer: number): void {
        const drag = this.drag;
        if (!drag) return;
        drag.timer = 0;
        const rows = [...this.root.querySelectorAll<HTMLElement>('.library-year-row')], first = rows[0]?.getBoundingClientRect().top ?? 0;
        const slots: QueueSlot[] = rows.map(row => {const rect = row.getBoundingClientRect(); return {path: row.dataset.path!, top: rect.top - first, height: rect.height, ranked: true};});
        this.motion = new QueueDragMotion(this.root, this.scroller(), drag.row, drag.path, slots, pointer, () => undefined);
        this.motion.begin(drag.startY);
        this.motion.update(pointer);
    }
    private pointerMove(event: PointerEvent): void {
        const drag = this.drag;
        if (!drag || event.pointerId !== drag.pointer) return;
        if (!this.motion) {
            const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
            if (drag.mouse && distance >= 4) this.pickup(event.clientY);
            else if (!drag.mouse && distance > 8) {this.cancelDrag(); return;}
        }
        if (this.motion) {event.preventDefault(); this.motion.update(event.clientY);}
    }
    private pointerEnd(event: PointerEvent): void {
        const drag = this.drag, motion = this.motion;
        if (!drag || event.pointerId !== drag.pointer) return;
        if (!motion) {this.cancelDrag(); return;}
        event.preventDefault();
        motion.update(event.clientY);
        motion.release();
        const from = this.ranked.findIndex(x => x.path === drag.path), to = this.ranked.findIndex(x => x.path === motion.destinationPath);
        this.releasePointer();
        if (from < 0 || to < 0 || from === to) {void motion.cancel().finally(() => this.finishMotion(motion)); return;}
        const order = moved(this.ranked, from, to), item = this.ranked[from];
        void motion.drop(async () => undefined).then(async () => {
            if (this.disposed || this.motion !== motion) return;
            motion.dispose();
            this.motion = null;
            try {await this.write(order, [], `${item.title} is #${to + 1}`, drag.books);}
            finally {if (this.deferred) this.update();}
        });
    }
    private finishMotion(motion: QueueDragMotion): void {
        motion.dispose();
        if (this.motion === motion) this.motion = null;
        this.update();
    }
    private releasePointer(): void {
        const drag = this.drag;
        if (!drag) return;
        if (drag.timer) this.root.ownerDocument.defaultView!.clearTimeout(drag.timer);
        for (const [type, listener] of this.listeners) this.root.removeEventListener(type, listener, true);
        this.listeners = [];
        try {this.root.releasePointerCapture(drag.pointer);} catch {/* already released */}
        this.drag = null;
    }
    private cancelDrag(): void {
        this.releasePointer();
        const motion = this.motion;
        if (motion) void motion.cancel().finally(() => this.finishMotion(motion));
        else if (this.deferred) this.update();
    }
}
/** "Three titles share #2 and two share #9." for ties; a gap or a decimal reads plainly. */
function tieLine(ranked: readonly Ranked[]): string {
    const counts = new Map<number, number>();
    for (const x of ranked) counts.set(x.rank!, (counts.get(x.rank!) ?? 0) + 1);
    const words = ['', 'one', 'Two', 'Three', 'Four', 'Five', 'Six'];
    const ties = [...counts].filter(([, n]) => n > 1).map(([rank, n]) => `${(words[n] ?? String(n)).toLowerCase()} share #${rank}`);
    if (!ties.length) return 'Your ranks skip a number';
    const line = ties.length === 1 ? ties[0] : ties.slice(0, -1).join(', ') + ' and ' + ties.at(-1)!;
    return line.charAt(0).toUpperCase() + line.slice(1);
}
function gradeTone(grade: string): string {const s = gradeScore(grade) ?? 6; return s >= 10 ? ' is-high' : s <= 3 ? ' is-low' : '';}

/* ======================================================================== upcoming releases */
interface Coming {path: string; file: TFile; fm: FM; title: string; date: string; status: string; medium: Medium | null;}
class CalendarView implements YearView {
    private selected = '';
    constructor(private readonly view: BasesView, private readonly root: HTMLElement, private readonly services: YearServices) {
        root.addClass('library-year', 'library-year-calendar');
    }
    unload(): void {/* nothing held */}
    update(): void {
        const app = this.services.app, entries: BasesEntry[] = this.view.data?.data ?? [];
        const property = text(this.view.config?.get('date-property')).replace(/^note\./u, '');
        const items: Coming[] = [], undated: Coming[] = [];
        for (const entry of entries) {
            const file = entry.file, fm = (app.metadataCache.getFileCache(file)?.frontmatter ?? {}), medium = mediumOf(file.path, fm);
            const date = dayOf(fm[property || (medium ? RELEASE_FIELD[medium] : 'Release Date')]);
            const item = {path: file.path, file, fm, title: titleOf(file, fm), date: date ?? '', status: text(fm.Status), medium};
            if (date) items.push(item); else undated.push(item);
        }
        const now = this.services.today(), week = weekStart(), calendar = upcomingCalendar(items, now, week);
        const {year} = hostYear(app, this.view);
        this.root.empty();
        if (!calendar.months.length && !undated.length) {this.root.createDiv({cls: 'library-year-empty', text: 'No upcoming releases on your list · queue a title with a release date'}); return;}
        if (calendar.next.length && calendar.daysToNext !== null) {
            const next = calendar.next[0], card = this.root.createEl('a', {cls: 'library-year-next', attr: {href: '#'}});
            coverInto(card.createDiv({cls: 'library-queue-cover'}), this.services, next.file, next.fm, next.medium, 46);
            const copy = card.createDiv({cls: 'library-year-next-copy'});
            copy.createDiv({cls: 'library-year-next-when', text: calendar.daysToNext === 0 ? 'Out today' : 'Next up · ' + dayLabel(next.date)});
            copy.createDiv({cls: 'library-year-next-title', text: next.title + (calendar.next.length > 1 ? ` and ${calendar.next.length - 1} more` : '')});
            const meta = [next.status, next.medium === 'movie' ? plainLink(next.fm.Director) : next.medium === 'tv' ? plainLink(next.fm.Network) : next.medium === 'book' ? plainLink(next.fm.Author) : plainLink(next.fm.Developer)].filter(Boolean).join(' · ');
            if (meta) copy.createDiv({cls: 'library-year-next-meta', text: meta});
            if (calendar.daysToNext > 0) {
                const count = card.createDiv({cls: 'library-year-count'});
                count.createEl('b', {text: String(calendar.daysToNext)});
                count.createSpan({text: calendar.daysToNext === 1 ? 'day' : 'days'});
            }
            card.addEventListener('click', event => openNote(app, next.file, event));
        }
        const months = this.root.createDiv({cls: 'library-year-months'});
        const names = weekdayInitials(week);
        for (const month of calendar.months) {
            const box = months.createDiv({cls: 'library-year-month'});
            const head = box.createDiv({cls: 'library-bases-group-heading'});
            head.append(month.label + (month.year !== year ? ' ' + month.year : '') + ' ');
            head.createSpan({text: String(month.items.length)});
            const grid = box.createDiv({cls: 'library-year-grid', attr: {'aria-hidden': 'true'}});
            for (const name of names) grid.createSpan({cls: 'library-year-dow', text: name});
            for (let i = 0; i < month.lead; i++) grid.createSpan();
            const days = new Set(month.items.map(x => Number(x.date.slice(8, 10))));
            for (let d = 1; d <= month.days; d++) {
                const key = `${month.key}-${String(d).padStart(2, '0')}`, cell = grid.createSpan({cls: 'library-year-day', text: String(d)});
                if (key < now) cell.addClass('is-past');
                if (key === now) cell.addClass('is-today');
                if (days.has(d)) {
                    cell.addClass('has-release');
                    cell.dataset.day = key;
                    cell.toggleClass('is-selected', this.selected === key);
                    cell.addEventListener('click', () => this.select(key));
                }
            }
            const agenda = box.createDiv({cls: 'library-year-agenda'});
            for (const item of month.items) this.agendaRow(agenda, item);
        }
        if (undated.length) {
            const more = this.root.createDiv({cls: 'library-year-undated'});
            const toggle = more.createEl('button', {cls: 'library-timeline-undated', attr: {type: 'button', 'aria-expanded': 'false'}});
            setIcon(toggle.createSpan({cls: 'library-timeline-undated-chevron'}), 'chevron-right');
            toggle.append(`No date yet · ${undated.length}`);
            const list = more.createDiv({cls: 'library-year-agenda'});
            list.hidden = true;
            for (const item of undated) this.agendaRow(list, item);
            toggle.addEventListener('click', () => {list.hidden = !list.hidden; toggle.setAttribute('aria-expanded', String(!list.hidden));});
        }
    }
    private agendaRow(parent: HTMLElement, item: Coming): void {
        const row = parent.createEl('a', {cls: 'library-year-agenda-row', attr: {href: '#'}});
        if (item.date) row.dataset.day = item.date;
        row.toggleClass('is-selected', Boolean(item.date) && item.date === this.selected);
        const day = row.createDiv({cls: 'library-timeline-date'});
        if (item.date) {
            day.createSpan({cls: 'library-timeline-date-day', text: String(Number(item.date.slice(8, 10)))});
            day.createSpan({cls: 'library-timeline-date-weekday', text: new Intl.DateTimeFormat(undefined, {weekday: 'short', timeZone: 'UTC'}).format(new Date(item.date + 'T12:00:00Z'))});
        }
        coverInto(row.createDiv({cls: 'library-queue-cover'}), this.services, item.file, item.fm, item.medium, 26);
        const copy = row.createDiv({cls: 'library-queue-copy'});
        copy.createDiv({cls: 'library-year-agenda-title', text: item.title});
        const fact = plainLink(item.medium === 'movie' ? item.fm.Director : item.medium === 'tv' ? item.fm.Network : item.medium === 'book' ? item.fm.Author : item.fm.Developer);
        if (fact) copy.createDiv({cls: 'library-queue-meta', text: fact});
        if (item.status) pill(row, item.status, statusToneOf(item.status));
        row.addEventListener('click', event => openNote(this.services.app, item.file, event));
        row.addEventListener('contextmenu', event => {event.preventDefault(); const menu = new Menu(); this.services.app.workspace.trigger('file-menu', menu, item.file, 'library'); menu.showAtPosition({x: event.clientX, y: event.clientY}, this.root.ownerDocument);});
    }
    /** A day with releases highlights its titles in the list below; the same day again clears it. */
    private select(day: string): void {
        this.selected = this.selected === day ? '' : day;
        this.root.querySelectorAll<HTMLElement>('[data-day]').forEach(el => el.toggleClass('is-selected', el.dataset.day === this.selected));
    }
}
function weekStart(): number {
    try {return (moment as unknown as {localeData(): {firstDayOfWeek(): number}}).localeData().firstDayOfWeek();} catch {return 0;}
}
function weekdayInitials(start: number): string[] {
    const format = new Intl.DateTimeFormat(undefined, {weekday: 'narrow', timeZone: 'UTC'});
    // 4 Jan 1970 was a Sunday.
    return Array.from({length: 7}, (_, i) => format.format(new Date(Date.UTC(1970, 0, 4 + (start + i) % 7))));
}
const dayLabel = (day: string): string => new Intl.DateTimeFormat(undefined, {weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'}).format(new Date(day + 'T12:00:00Z'));

export function createYearView(kind: YearKind, view: BasesView, root: HTMLElement, services: YearServices): YearView {
    return kind === 'ranking' ? new RankingView(view, root, services) : new CalendarView(view, root, services);
}
