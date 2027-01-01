import {bindHistoryDismiss} from './history-dismiss';
import {Notice, Platform, type TFile} from 'obsidian';
import {displayDate, monthDate} from './display-format';
import {calendarDate} from './watch-dates';
import type {LibraryEditorSuggestion} from './editor-suggest';
import {button} from './kit/button';
import {stateLine} from './kit/state';
import {LibrarySearchModal} from './library-search';
import type LibraryPlugin from './main';
import type {Medium} from './media-lens-schemas';
import {MobileModal} from './mobile-sheet';
import {checkTimelineDetail, dropTimelineResult, renderEvents, renderPersonalTimeline, type ActivityTitle, type TimelinePosition} from './personal-timeline';
import {captureHistory, type HistoryEvent, type HistoryOffer} from './title-history-data';

type Link = Extract<LibraryEditorSuggestion, {kind: 'link'}>;
type Item = LibraryEditorSuggestion | {kind: 'all'; total: number};
const changed = 'This title changed. Choose it again to see its history.';
const empty = {movie: 'No dated watches yet', tv: 'No dated episodes yet', book: 'No dated reading entries yet', game: 'No dated play sessions yet'};

/** Search is metadata-only. Even on an empty query, do not walk the bodies of the library. */
class HistoryPicker extends LibrarySearchModal {
    private offers = new WeakMap<Link, HistoryOffer>();
    private choosing = false;

    constructor(private plugin: LibraryPlugin, private alive: () => boolean, query: string,
        private inspect: (item: Link, offer: HistoryOffer, query: string) => void, private release: () => void) {
        super(plugin.app, plugin.librarySuggest, query);
        this.modalEl.addClass('library-history-picker');
        if (Platform.isMobile || this.modalEl.ownerDocument.body.classList.contains('is-mobile')) this.modalEl.addClass('modal');
        this.setPlaceholder('Find a title to see its history');
        this.setInstructions([{command: '↑↓', purpose: 'move'}, {command: '↵', purpose: 'view history'}, {command: 'esc', purpose: 'close'}]);
    }

    getSuggestions(query: string): Item[] {
        this.offers = new WeakMap();
        if (!this.alive() || this.choosing) return [];
        this.emptyStateText = query.trim() ? 'No matching title' : 'No titles in your collections yet';
        const active = this.app.workspace.getActiveFile();
        const matches = query.trim() ? this.search.searchAll(query, 500)
            : (['movie', 'tv', 'book', 'game'] as const).flatMap(medium =>
                this.plugin.index.rows(medium).map(row => ({kind: 'link' as const, medium, row})))
                .sort((a, b) => Number(b.row.file === active) - Number(a.row.file === active) || b.row.file.stat.mtime - a.row.file.stat.mtime);
        const items: Item[] = [];
        for (const item of matches) {
            const offer = captureHistory(this.plugin, item.medium, item.row, this.alive);
            if (!offer) continue;
            this.offers.set(item, offer);
            items.push(item);
            if (!query.trim() && items.length === 20) break;
        }
        return items.length <= 20 || this.expanded === query ? items : [...items.slice(0, 20), {kind: 'all', total: items.length}];
    }

    renderSuggestion(item: Item, el: HTMLElement) {
        if (item.kind !== 'link') return super.renderSuggestion(item, el);
        this.search.renderSuggestion({...item, parentFolder: undefined}, el, 'icon');
        el.querySelector<HTMLElement>('.library-editor-suggest-body')?.createDiv({cls: 'history-result-path', text: item.row.file.path});
    }

    selectSuggestion(item: Item, event: MouseEvent | KeyboardEvent) {
        if (item.kind === 'all') super.selectSuggestion(item, event);
        else this.onChooseSuggestion(item);
    }

    onChooseSuggestion(item: Item) {
        if (item.kind !== 'link' || this.choosing || !this.alive() || !this.modalEl.isConnected || this.modalEl.inert) return;
        const offer = this.offers.get(item);
        if (!offer?.active() || !this.search.canChooseSearchResult(item)) {
            new Notice(changed);
            this.inputEl.dispatchEvent(new Event('input'));
            return;
        }
        this.choosing = true;
        const query = this.inputEl.value;
        this.close();
        this.inspect(item, offer, query);
    }

    onClose() {this.release(); super.onClose();}
}

function historySummary(events: HistoryEvent[], medium: Medium) {
    let first = '', last = '', count = 0, complete = true;
    for (const {date} of events) {
        const day = calendarDate(date);
        if (!day) {
            complete = false;
            if (monthDate(date)) count++;
            continue;
        }
        count++;
        if (!first || day < first) first = day;
        if (!last || day > last) last = day;
    }
    if (!count) return '';
    const reading = medium === 'book' && events.every(event => event.label === 'Read');
    const label = count.toLocaleString() + (reading ? ' reading ' : ' ') + (count === 1 ? 'entry' : 'entries');
    if (!complete) return label;
    const end = displayDate(last);
    const span = first === last ? end : first.slice(0, 7) === last.slice(0, 7)
        ? Number(first.slice(8)) + '–' + end
        : displayDate(first, first.slice(0, 4) !== last.slice(0, 4)) + ' – ' + end;
    return label + ' · ' + span;
}

function mobileHistorySheet(modal: HTMLElement) {
    return Platform.isMobile || modal.matches('.library-mobile-sheet, .is-mobile *');
}

function nativeHistoryClose(modal: HTMLElement) {
    if (mobileHistorySheet(modal)) return;
    const win = modal.ownerDocument.defaultView;
    if (!win) return;
    for (const control of modal.querySelectorAll<HTMLElement>('.modal-close-button, .modal-header-button:has(svg.lucide-x)')) {
        if (!control.matches('button, [role="button"]') || control.tabIndex < 0 || control.matches(':disabled, [aria-disabled="true"]') ||
            control.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
        const label = control.getAttribute('aria-label')?.trim() || control.title.trim() || control.textContent?.trim();
        const style = win.getComputedStyle(control);
        if (label && control.getClientRects().length && style.visibility === 'visible' && style.pointerEvents !== 'none' &&
            style.opacity !== '0') return control;
    }
}

class HistorySheet extends MobileModal {
    private lifetime = new AbortController();
    private stop?: () => void;
    private restoreReader?: () => void;

    constructor(private plugin: LibraryPlugin, private item: Link, private offer: HistoryOffer,
        private alive: () => boolean, private back: (() => void) | undefined, private release: () => void, private fromTimeline?: TimelinePosition) {
        super(plugin.app);
        this.modalEl.addClass('library-title-history', 'library-ui', 'library-kit');
        const doc = this.modalEl.ownerDocument;
        // MobileSheetPresentation already restores its invoker after the exit animation.
        if (!back && !Platform.isMobile && !doc.body.classList.contains('is-mobile')) {
            const trigger = doc.activeElement?.closest<HTMLElement>('button, [role="button"]');
            const {workspace} = this.app;
            const leaf = workspace.getMostRecentLeaf?.(), file = workspace.getActiveFile();
            if (trigger) this.restoreReader = () => {
                if (!this.alive() || !trigger.isConnected || !doc.hasFocus() || doc.hidden ||
                    workspace.getMostRecentLeaf?.() !== leaf || workspace.getActiveFile() !== file ||
                    doc.activeElement !== doc.body || doc.querySelector('.modal:not([inert]), .prompt:not([inert])')) return;
                trigger.focus({preventScroll: true});
            };
        }
    }

    private visible() {
        return this.alive() && !this.lifetime.signal.aborted && !this.modalEl.inert && this.modalEl.isConnected;
    }

    private startMobileFocus(nav: HTMLElement, done: HTMLButtonElement) {
        const doc = nav.ownerDocument, initial = doc.activeElement;
        nav.setAttribute('role', 'group');
        nav.setAttribute('aria-label', 'Title history');
        nav.tabIndex = -1;
        // Let native open finish before landing, without following later changes of focus.
        queueMicrotask(() => {
            if (!this.visible() || doc.hidden || !doc.hasFocus() || nav.closest('[inert], [aria-hidden="true"], .library-sheet-suspended') ||
                this.modalEl.contains(doc.activeElement) || (doc.activeElement !== doc.body && doc.activeElement !== initial)) return;
            nav.focus({preventScroll: true});
        });
        // Forward Tab naturally reaches Done. Reverse traversal can cross the reader
        // before the host redirects it, scrolling the note behind this sheet.
        nav.addEventListener('keydown', event => {
            if (event.key !== 'Tab' || !event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented ||
                event.target !== nav || doc.activeElement !== nav || !this.visible() || !nav.contains(done) || done.disabled) return;
            event.preventDefault();
            done.focus({preventScroll: true});
        }, {signal: this.lifetime.signal});
    }

    private guardDesktopTab(done: HTMLButtonElement) {
        // The host redirects focus only after Tab has visited the reader or sidebar.
        // Leave native traversal intact whenever the dialog has another tab stop.
        const doc = done.ownerDocument;
        done.addEventListener('keydown', event => {
            if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented ||
                event.target !== done || doc.activeElement !== done || !this.visible() || mobileHistorySheet(this.modalEl) ||
                done.disabled || done.closest('[hidden], [inert], [aria-hidden="true"]') || doc.getSelection()?.isCollapsed === false) return;
            const controls = 'button, input, select, textarea, a[href], summary, iframe, audio[controls], video[controls], [tabindex], [contenteditable]';
            for (const other of this.modalEl.querySelectorAll<HTMLElement>(controls)) {
                if (other === done || (other.tabIndex < 0 && !(other.isContentEditable && !other.hasAttribute('tabindex'))) ||
                    other.matches(':disabled') || other.closest('[hidden], [inert]')) continue;
                if (other.getClientRects().length && doc.defaultView?.getComputedStyle(other).visibility === 'visible') return;
            }
            event.preventDefault();
        }, {signal: this.lifetime.signal});
    }

    onOpen() {
        const {signal} = this.lifetime, timeline = this.fromTimeline;
        let returning = false, verified = false;
        if (timeline) signal.addEventListener('abort', () => {
            if (!returning || !verified) dropTimelineResult(timeline, !returning);
        }, {once: true});
        if (!this.visible()) return this.close();
        this.setTitle('Title history');
        const root = this.contentEl.createDiv('history-body fd');
        const nav = root.createDiv('history-nav');
        const back = this.back;
        if (back) button(nav, {kind: 'quiet', label: this.fromTimeline ? 'Back to timeline' : 'Back to titles', icon: 'chevron-left', signal,
            onClick: () => {if (this.visible()) {returning = true; this.close(); back();}}});
        const done = button(nav, {kind: 'secondary', label: 'Done', signal, onClick: () => this.close()});
        done.addClass('history-done');
        bindHistoryDismiss(this.modalEl, done, signal);
        if (!back && mobileHistorySheet(this.modalEl)) this.startMobileFocus(nav, done);
        else if (!back) this.guardDesktopTab(done);
        const section = root.createDiv('history-content');
        const status = section.createDiv({cls: 'history-status', text: 'Reading history…', attr: {role: 'status'}});
        const invalidate = (text = changed) => {
            if (!this.visible()) return;
            if (timeline) dropTimelineResult(timeline);
            nav.querySelector('.history-identity')?.remove();
            root.removeClass('has-history-identity');
            if (!nav.contains(done)) nav.append(done);
            section.empty();
            stateLine(section, {kind: 'failed', text, signal});
        };
        const {file, title} = this.item.row;
        this.stop = this.plugin.index.on('changed', paths => {
            this.offer.invalidate(paths);
            if (!this.offer.active()) invalidate();
        });
        void this.offer.read(() => this.visible()).then(events => {
            if (!this.visible()) return;
            if (!events || !this.offer.active()) return invalidate();
            const name = title || file.basename;
            const direct = !back && this.app.workspace.getActiveFile() === file;
            const key = name.trim().normalize().toLowerCase();
            const matches = direct && title.trim() ? this.plugin.index.rows(this.item.medium).filter(row =>
                (row.title || row.file.basename).trim().normalize().toLowerCase() === key) : [];
            const unique = matches.length === 1 && matches[0].file === file;
            const identity = direct ? nav.createDiv({cls: 'history-identity', prepend: true}) : section;
            root.toggleClass('has-history-identity', direct);
            identity.createEl('h2', {cls: 'history-title', text: name});
            if (!unique) identity.createDiv({cls: 'history-path', text: file.path});
            else {
                const summary = historySummary(events, this.item.medium);
                if (summary) identity.createDiv({cls: 'history-summary', text: summary});
                const close = nativeHistoryClose(this.modalEl);
                if (close) {
                    if (done.ownerDocument.activeElement === done) close.focus({preventScroll: true});
                    done.remove();
                }
            }
            if (!events.length) stateLine(section, {kind: 'empty', text: empty[this.item.medium], signal});
            else renderEvents(section, events);
            status.addClass('library-visually-hidden');
            status.textContent = events.length === 1 ? 'One entry' : events.length + ' entries';
            if (!direct) {
                const open = button(section, {kind: 'secondary', label: 'Open note', icon: 'file-text', signal, onClick: () => {
                    if (!this.visible() || open.disabled) return;
                    if (!this.offer.active()) return invalidate();
                    open.disabled = true;
                    void this.app.workspace.getLeaf(false).openFile(file).then(() => {
                        if (this.visible()) this.close();
                    }).catch(() => invalidate('Couldn’t open this note. Choose it again.'));
                }});
                open.addClass('history-open');
            }
            if (timeline) checkTimelineDetail(timeline, events);
            verified = true;
        }).catch(() => invalidate('Couldn’t read this history. Check the note and try again.'));
    }

    close() {this.lifetime.abort(); super.close();}
    onClose() {
        this.lifetime.abort();
        this.stop?.();
        this.contentEl.empty();
        this.release();
        if (this.restoreReader) queueMicrotask(this.restoreReader);
    }
}

class TimelineSheet extends MobileModal {
    private lifetime = new AbortController();

    constructor(private plugin: LibraryPlugin, private alive: () => boolean, private position: TimelinePosition,
        private inspect: (title: ActivityTitle) => void, private pick: () => void, private release: () => void) {
        super(plugin.app);
        this.modalEl.addClass('library-title-history', 'library-personal-timeline', 'library-ui', 'library-kit');
    }

    onOpen() {
        const {signal} = this.lifetime;
        if (!this.alive() || signal.aborted) return this.close();
        this.setTitle('Timeline');
        const body = this.contentEl.createDiv('history-body history-timeline-body fd');
        const nav = body.createDiv('history-nav');
        button(nav, {kind: 'quiet', label: 'Find a title', icon: 'search', signal,
            onClick: () => {if (this.alive()) {this.close(); this.pick();}}});
        const done = button(nav, {kind: 'secondary', label: 'Done', signal, onClick: () => this.close()});
        bindHistoryDismiss(this.modalEl, done, signal);
        renderPersonalTimeline(this.plugin, body.createDiv('history-content'), this.position, signal, this.alive, title => {
            if (!this.alive() || signal.aborted || !title.offer.active()) return dropTimelineResult(this.position, true);
            this.close();
            this.inspect(title);
        }, () => this.close());
    }

    close() {this.lifetime.abort(); super.close();}
    onClose() {
        this.lifetime.abort();
        this.contentEl.empty();
        this.release();
    }
}

/** Each invocation owns at most one picker or sheet, including a sheet queued behind mobile exit. */
export function openTitleHistory(plugin: LibraryPlugin, alive: () => boolean, timeline = false,
    direct?: {medium: Medium; file: TFile; path: string}) {
    let current: HistorySheet | HistoryPicker | TimelineSheet | undefined;
    const release = (owner: typeof current) => {if (current === owner) current = undefined;};
    const pick = (initial = '') => {
        if (!alive()) return;
        const picker: HistoryPicker = new HistoryPicker(plugin, alive, initial, (item, offer, query) => {
            if (!alive()) return;
            const sheet: HistorySheet = new HistorySheet(plugin, item, offer, alive, () => pick(query), () => release(sheet));
            current = sheet;
            sheet.open();
        }, () => release(picker));
        current = picker;
        picker.open();
    };
    const position: TimelinePosition = {year: '', medium: '', limit: 40};
    const browse = () => {
        if (!alive()) return dropTimelineResult(position, true);
        const view: TimelineSheet = new TimelineSheet(plugin, alive, position, ({row, medium, offer}) => {
            const sheet: HistorySheet = new HistorySheet(plugin, {kind: 'link', row, medium}, offer, alive,
                browse, () => release(sheet), position);
            current = sheet;
            sheet.open();
        }, pick, () => release(view));
        current = view;
        view.open();
    };
    if (direct) {
        if (alive()) {
            const {medium, file, path} = direct;
            const matches = plugin.index.rows(medium).filter(row => row.file === file && row.file.path === path);
            const row = matches.length === 1 ? matches[0] : undefined;
            const offer = row && captureHistory(plugin, medium, row, alive);
            if (!row || !offer?.active()) new Notice(changed);
            else {
                const sheet: HistorySheet = new HistorySheet(plugin, {kind: 'link', row, medium}, offer, alive,
                    undefined, () => release(sheet));
                current = sheet;
                sheet.open();
            }
        }
    } else if (timeline) browse();
    else pick();
    return () => {dropTimelineResult(position, true); current?.dispose();};
}
