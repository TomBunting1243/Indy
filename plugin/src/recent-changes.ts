import {afterMotion} from './motion-runtime';
import {libraryMotionReduced} from './motion-preference';
import {setIcon, type App} from 'obsidian';
import {MobileModal} from './mobile-sheet';
import {onRecentChanges, recentChanges, undoRecent, type RecentChange, type RecentFeedback} from './undo-toast';
const departures = new WeakMap<HTMLElement, object>();

export function recentAge(at: number, now = Date.now()): string {
    const minutes = Math.max(0, Math.floor((now - at) / 60000));
    return minutes < 1 ? 'Just now' : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} hr ago`;
}
export function updateRecentAges(root: HTMLElement): void {
    for (const age of root.querySelectorAll<HTMLElement>('.library-recent-age')) {const text=recentAge(Number(age.dataset.at));if(age.textContent!==text)age.textContent=text;}
}
/** One row for both Now and the sheet; labels name changes, so they remain plain text. */
export function recentRow(parent: HTMLElement, change: RecentChange, report?: RecentFeedback): HTMLElement {
    const row = parent.createDiv({cls: 'library-recent-row'});
    row.dataset.changeId = String(change.id);
    fillRow(row, change, report);
    return row;
}
function fillRow(row: HTMLElement, change: RecentChange, report?: RecentFeedback): void {
    row.empty();
    const copy = row.createDiv({cls: 'library-recent-copy'});
    copy.createDiv({cls: 'library-recent-label', text: change.label});
    const meta = copy.createDiv({cls: 'library-recent-meta'});
    meta.createSpan({cls: 'library-recent-age', text: recentAge(change.at), attr: {'data-at': String(change.at)}});
    if (change.stale) meta.append(' · Changed since');
    else {
        const button = row.createEl('button', {cls: 'library-recent-undo', text: change.action, attr: {type: 'button'}});
        button.disabled = change.busy;
        button.onclick = () => {void undoRecent(change.id, report);};
    }
}
/** Keep departing rows mounted for the specified opacity fade, including when Now repaints. */
export function renderRecentRows(root: HTMLElement, entries: readonly RecentChange[], emptied?: () => void, report?: RecentFeedback): void {
    const ids = new Set(entries.map(change => String(change.id)));
    for (const row of root.querySelectorAll<HTMLElement>('.library-recent-row')) {
        if (ids.has(row.dataset.changeId ?? '') || row.hasClass('is-leaving')) continue;
        if (libraryMotionReduced(root)) row.remove();
        else {
            const departure = {}; departures.set(row, departure);
            row.addClass('is-leaving');
            afterMotion(row, 120, () => {if (departures.get(row) !== departure) return; departures.delete(row); row.remove(); if (!root.children.length) emptied?.();});
        }
    }
    let next = root.firstElementChild;
    for (const entry of entries) {
        while (next?.classList.contains('is-leaving')) next = next.nextElementSibling;
        let row = root.querySelector<HTMLElement>(`.library-recent-row[data-change-id="${entry.id}"]`);
        if (row) {departures.delete(row); row.removeClass('is-leaving'); fillRow(row, entry, report);} else row = recentRow(root, entry, report);
        if (row !== next) root.insertBefore(row, next);
        next = row.nextElementSibling;
    }
    if (!root.children.length) emptied?.();
}

export class RecentChangesSheet extends MobileModal {
    constructor(app: App, private viewHistory?: () => void) {super(app);}
    private stop?: () => void;
    private timer?: number;
    private finishCheck?: () => void;
    private settleCheck(check: HTMLElement): void {
        if (libraryMotionReduced(check)) return;
        const ended = (event: AnimationEvent) => {
            if (event.animationName === 'library-saved-check' && event.target === check.querySelector('svg')) finish();
        };
        // Leave room for the first paint before the 400ms animation starts.
        const finish = afterMotion(check, 600, () => {
            check.removeEventListener('animationend', ended);
            check.removeEventListener('animationcancel', ended);
            check.classList.remove('library-recent-settling');
            this.finishCheck = undefined;
        });
        this.finishCheck = finish;
        check.addEventListener('animationend', ended);
        check.addEventListener('animationcancel', ended);
        check.classList.add('library-recent-settling');
    }
    onOpen(): void {
        this.setTitle('Recent changes');
        this.modalEl.addClass('library-finish-modal', 'library-recent-sheet', 'library-ui');
        const count = this.titleEl.createSpan({cls: 'library-recent-count'});
        const status = this.modalEl.classList.contains('library-mobile-sheet')
            ? this.contentEl.createDiv({cls: 'library-recent-status', attr: {role: 'status', 'aria-live': 'polite'}}) : undefined;
        const failures = new Map<RecentChange, HTMLElement>();
        const report: RecentFeedback | undefined = status && ((change, failure) => {
            // A late success needs no overlay on the next sheet. A failure
            // must still reach the user via the normal notice path.
            if (!status.isConnected || this.modalEl.inert || this.containerEl.inert) return failure === undefined;
            // Coalesced writes reuse IDs. Only the original row can own a failure.
            if (failure !== undefined && !recentChanges().includes(change)) return false;
            this.finishCheck?.();
            status.querySelector('.is-success')?.remove();
            failures.get(change)?.remove();
            failures.delete(change);
            const line = status.ownerDocument.createElement('div');
            line.addClass(failure === undefined ? 'is-success' : 'is-failure');
            let check: HTMLElement | undefined;
            if (failure !== undefined) failures.set(change, line);
            else {
                check = line.createSpan({attr: {'aria-hidden': 'true'}});
                setIcon(check, 'check');
            }
            line.createSpan({text: failure ?? `Undid ${change.label}`});
            status.prepend(line);
            if (check) this.settleCheck(check);
            empty.setText(failure === undefined ? 'No changes left to undo' : 'No changes yet');
            this.contentEl.scrollTop = 0;
            return true;
        });
        const list = this.contentEl.createDiv();
        const empty = this.contentEl.createDiv({cls: 'library-recent-empty', text: 'No changes yet'});
        if (this.viewHistory) {
            const more = this.contentEl.createDiv('history-shortcut');
            more.createSpan({text: 'Undo lasts for this session. Your notes keep the history.'});
            const view = more.createEl('button', {text: 'View title history', attr: {type: 'button'}});
            view.addEventListener('click', () => {
                if (!view.isConnected || this.modalEl.inert || !this.viewHistory) return;
                const open = this.viewHistory;
                this.close();
                open();
            }, {once: true});
        }
        const paint = () => {
            const entries = recentChanges();
            for (const [change, line] of failures) {
                if (!entries.includes(change)) {line.remove(); failures.delete(change);}
            }
            count.textContent = String(entries.length);
            empty.hidden = entries.length > 0 || list.children.length > 0;
            renderRecentRows(list, entries, () => {empty.hidden = recentChanges().length > 0;}, report);
        };
        this.stop = onRecentChanges(paint); paint();
        this.timer = this.modalEl.ownerDocument.defaultView?.setInterval(() => updateRecentAges(list), 30000);
    }
    onClose(): void {
        this.finishCheck?.();
        this.stop?.(); this.stop = undefined;
        this.modalEl.ownerDocument.defaultView?.clearInterval(this.timer);
        this.contentEl.empty();
    }
}
export function openRecentChanges(app: App, viewHistory?: () => void): RecentChangesSheet {
    const sheet = new RecentChangesSheet(app, viewHistory); sheet.open(); return sheet;
}
