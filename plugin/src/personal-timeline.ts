import {Keymap, Platform, type TFile} from 'obsidian';
import type LibraryPlugin from './main';
import {displayDate} from './display-format';
import {button} from './kit/button';
import {icon} from './kit/icon';
import {stateLine} from './kit/state';
import {indexedTvActivity} from './tv-indexed-activity';
import {bookTitleHistory} from './book-title-history';
import type {MediaRow} from './lens-index';
import type {Medium} from './media-lens-schemas';
import {LEGACY_MEDIA_FOLDERS} from './media-folders';
import {movieTitleHistory} from './movie-title-history';
import {timelinePins, timelineWork} from './personal-timeline-work';
import {captureHistory, type HistoryEvent, type HistoryOffer} from './title-history-data';

export const mediaNames = {movie: 'Movie', tv: 'TV', book: 'Book', game: 'Game'};
export const media = Object.keys(mediaNames) as Medium[];
export type ActivityTitle = {medium: Medium; row: MediaRow; path: string; offer: HistoryOffer; entries: HistoryEvent[]};
export type Activity = {title: ActivityTitle; entry: HistoryEvent; titleIndex: number};
export const pageSize = 12;
type Fields = Record<string, unknown>;
type Work = ReturnType<typeof timelineWork>;

// An individual title offer may outlive the list after its retained result is dropped.
function timelineScope(plugin: LibraryPlugin, alive: () => boolean) {
    const {index} = plugin;
    const revision = plugin.readMediaFolderRevision().revision, generation = index.mediaScopeRevision;
    return () => {
        try {
            return alive() && index.isReady && index.mediaScopeRevision === generation &&
                revision === plugin.readMediaFolderRevision().revision;
        } catch {return false;}
    };
}

/** Visit only the four scoped title indexes. A timestamp determines read priority,
 * never an event date. An unreconciled repeat gets no borrowed grade or thought. */
export function personalTimeline(plugin: LibraryPlugin, alive: () => boolean, prior?: ReadonlySet<TFile>) {
    const {index, app} = plugin, current = timelineScope(plugin, alive);
    const titles: ActivityTitle[] = [], queue: ActivityTitle[] = [], admitted = new Set<string>();
    const collections = media.map(medium => {
        const selected = index.scopedFolderPath(medium);
        return {medium, selected, root: selected === undefined ? LEGACY_MEDIA_FOLDERS[medium] : selected, rows: index.rows(medium)};
    });
    const children = new Set<TFile>(), pins = timelinePins(app);
    let certain = true, unavailable = 0, preparing = true;
    const observe = (file: TFile | null, fields?: Fields) => {
        if (!file || !fields || children.has(file)) {certain = false; unavailable++; return;}
        children.add(file);
        pins.pin(file, true);
    };
    function sameRows(compareFields = true) {
        for (const {medium, selected, rows} of collections) {
            if (index.scopedFolderPath(medium) !== selected) return false;
            const now = index.rows(medium);
            if (now.length !== rows.length || now.some(({file, frontmatter}, i) => file !== rows[i].file ||
                (compareFields && JSON.stringify(frontmatter) !== JSON.stringify(rows[i].frontmatter)))) return false;
        }
        return true;
    }

    async function prepare(work: Work, showing: () => boolean) {
        let paused = false;
        for (const {medium, rows} of collections) {
            for (const row of rows) {
                if (work.due()) {
                    paused = true;
                    if (!await work.pause() || !showing() || !current()) return false;
                }
                const {file, frontmatter: fm} = row;
                const offer = captureHistory(plugin, medium, row, current);
                if (!offer || admitted.has(file.path)) {certain = false; unavailable++; continue;}
                admitted.add(file.path);
                try {
                    const cache = pins.pin(file, medium === 'tv');
                    const entries: HistoryEvent[] = medium === 'movie'
                        ? movieTitleHistory(fm, '').map(({date, label}) => ({date, label}))
                        : medium === 'book' ? bookTitleHistory(fm, '')
                        : medium === 'tv' ? indexedTvActivity(app, file, () => plugin.readMediaFolderRevision(), observe) : [];
                    const title = {medium, row, path: file.path, offer, entries};
                    titles.push(title);
                    if (medium === 'tv') continue;
                    const headings = cache?.headings ?? [];
                    const hasLog = headings.some(h => (h.level === 2 || h.level === 3) && /^(Reading log|Rereads|Playthroughs|Rewatches|Completion History)$/iu.test(h.heading));
                    const signal = medium === 'movie' ? entries.length || fm.Rewatches
                        : medium === 'book' ? fm.Rereads || fm.Started || fm['Date Started'] || fm['Current Page'] || fm.Status === 'Reading'
                        : fm['Last Session Date'] || fm['Played On'] || fm['Date Started'] || fm.Status === 'In Progress';
                    if (hasLog || signal) queue.push(title);
                } catch {unavailable++;}
            }
        }
        const latest = (title: ActivityTitle) => title.row.file.stat.mtime;
        queue.sort((a, b) => Number(!!prior?.has(b.row.file)) - Number(!!prior?.has(a.row.file))
            || latest(b) - latest(a) || a.path.localeCompare(b.path));
        // Refuse a changed roster or first group before starting any reads.
        return showing() && current() && (!paused || (sameRows(false) &&
            queue.slice(0, pageSize).every(title => title.offer.active())));
    }

    let events: Activity[] | undefined;
    let done = 0;
    return {
        current, prepare,
        get preparing() {return preparing;},
        get canRetain() {return certain && !unavailable;},
        affected(paths: string[], inDetail: boolean) {
            return !current() || paths.some(path => admitted.has(path) || collections.some(({medium, root}) => {
                if (!root) return false;
                if (!inDetail && !preparing && medium !== 'tv' && !path.endsWith('.md')) return false;
                return !path || path === root || path.startsWith(root + '/') || root.startsWith(path + '/');
            }));
        },
        // The index can change before its batched notification. Recheck the scoped
        // roster, every pinned title and the TV discovery (including new children).
        // No previously reviewed body is read here.
        async reusable(inspected: TFile, work: Work, held: () => boolean) {
            try {
                if (!current() || !this.canRetain) return false;
                const pending = new Set(children);
                let valid = true;
                for (const title of titles) {
                    if (work.due() && (!await work.pause() || !held() || !current())) return false;
                    if (!title.offer.active()) return false;
                    if (title.medium !== 'tv') continue;
                    const entries = indexedTvActivity(app, title.row.file, () => plugin.readMediaFolderRevision(), (child, fields) => {
                        if (!child || !fields || !pending.delete(child)) valid = false;
                    });
                    if (!valid || JSON.stringify(entries) !== JSON.stringify(title.entries)) return false;
                    if (title.row.file === inspected) {
                        // A TV detail offer owns the saved guide and episode text.
                        // Leave the list with a metadata-only offer for this same title.
                        const offer = captureHistory(plugin, 'tv', title.row, current);
                        if (!offer) return false;
                        title.offer = offer;
                    }
                }
                return !pending.size && held() && current() && sameRows() && pins.current();
            } catch {return false;}
        },
        get coverage() {return {done, total: queue.length, unavailable, hasTv: collections.some(c => c.medium === 'tv' && c.rows.length > 0)};},
        reviewed() {return new Set(queue.slice(0, done).map(t => t.row.file));},
        async readNext(visible: () => boolean, work: Work, restoring = false): Promise<boolean> {
            const end = restoring && prior ? queue.filter(t => prior.has(t.row.file)).length : Math.min(queue.length, done + pageSize);
            while (done < end) {
                if (work.due() && !await work.pause()) return false;
                const title = queue[done];
                if (!visible() || !title.offer.active()) return false;
                let entries: HistoryEvent[] | undefined;
                try {entries = await title.offer.read(() => visible() && current());}
                catch { /* Exclude unreadable details and disclose the gap. */ }
                if (!visible() || !title.offer.active()) return false;
                if (!entries) unavailable++;
                events = undefined;
                title.entries = entries ?? [];
                done++;
            }
            // Keep the opening observers until the first group is complete.
            // A previously visited guide can change during a guarded body read.
            const verified = visible() && current() && (!preparing || (sameRows() && pins.current()));
            preparing = false;
            return verified;
        },
        events() {
            // The title readers already return newest first. Carry the stable position
            // through the global sort so selecting equal sessions never needs a scan.
            return events ??= titles.flatMap(title => title.entries.map((entry, titleIndex) => ({title, entry, titleIndex})))
                .sort((a, b) => b.entry.date.localeCompare(a.entry.date) || a.title.path.localeCompare(b.title.path));
        }
    };
}

type Resume = {
    file: TFile; active: () => boolean; event: HistoryEvent; unique: boolean;
    origin: (doc: Document) => boolean; offset?: number;
    reviewed: ReadonlySet<TFile>;
    tvEntries?: HistoryEvent[];
    conflictingDates?: boolean;
    retained?: {source: ReturnType<typeof personalTimeline>; reviewedEntries?: HistoryEvent[]; stop(): void};
};
export type TimelinePosition = {year: string; medium: string; limit: number; resume?: Resume};

/** A stale result loses its watchers and rows. Keep just the original return
 * position and reviewed handles for guarded re-admission unless dismissed. */
export function dropTimelineResult(position: TimelinePosition, forget = false) {
    const resume = position.resume;
    if (!resume) return;
    const held = resume.retained;
    resume.retained = undefined;
    if (forget) position.resume = undefined;
    held?.stop();
}

/** Inline reviews can add dates invisible to the index. Every indexed episode
 * must still be confirmed by the saved guide, independently of title and order. */
export function checkTimelineDetail(position: TimelinePosition, events: HistoryEvent[]) {
    const resume = position.resume;
    if (!resume) return;
    if (resume.tvEntries) {
        const dates = new Map(events.map(entry => [entry.episodeCode, entry.date]));
        if (resume.tvEntries.some(entry => !entry.episodeCode || dates.get(entry.episodeCode) !== entry.date)) {
            resume.conflictingDates = true;
            dropTimelineResult(position);
        }
        resume.tvEntries = undefined;
        return;
    }
    const prior = resume.retained?.reviewedEntries;
    if (prior && JSON.stringify(prior) !== JSON.stringify(events)) dropTimelineResult(position);
}

function watchTimeline(plugin: LibraryPlugin, source: ReturnType<typeof personalTimeline>, invalidate: () => void, inDetail: boolean) {
    const {vault, metadataCache} = plugin.app;
    const changed = (file: {path: string}, old?: string) => {
        if (source.affected(old ? [old, file.path] : [file.path], inDetail)) invalidate();
    };
    const refs = [vault.on('create', changed), vault.on('modify', changed), vault.on('delete', changed), vault.on('rename', changed)];
    const meta = [metadataCache.on('changed', file => changed(file))];
    const resolved = (file: TFile) => {if (inDetail || source.preparing) changed(file);};
    meta.push(metadataCache.on('deleted', resolved), metadataCache.on('resolve', resolved));
    // A sheet may receive the index's opening snapshot. In detail even a
    // delayed batch touching this collection requires a fresh admission.
    const stop = plugin.index.on('changed', paths => {
        if (inDetail ? !paths.length || source.affected(paths, true) : !source.current()) invalidate();
    });
    const folders = plugin.watchMediaFolderRevision(invalidate);
    return () => {
        stop();
        folders();
        for (const ref of meta) metadataCache.offref(ref);
        for (const ref of refs) vault.offref(ref);
    };
}

// Timeline opens a new sheet on Back. Only the signed distance survives the
// transition, never the old button, scroll container or a global scroll position.
function rowPosition(action: HTMLButtonElement) {
    const sheet = action.closest('.library-personal-timeline'), win = action.ownerDocument.defaultView;
    if (!sheet || !win || !action.isConnected) return;
    for (let port = action.parentElement; port; port = port.parentElement) {
        if (port.clientHeight > 0 && port.scrollHeight > port.clientHeight && /^(auto|scroll)$/u.test(win.getComputedStyle(port).overflowY)) {
            const offset = action.getBoundingClientRect().top - port.getBoundingClientRect().top - port.clientTop;
            return {port, offset};
        }
        if (port === sheet) break;
    }
}

// The history request and sheet lifetime can still be current while another
// window or dialog owns input. Check once at the end of the asynchronous load.
function foregroundTimeline(host: HTMLElement, entering = false): boolean {
    const doc = host.ownerDocument, win = doc.defaultView;
    const sheet = host.closest<HTMLElement>('.library-personal-timeline');
    if (!sheet?.isConnected || !win || win.closed || doc.hidden || !doc.hasFocus() ||
        (typeof activeDocument !== 'undefined' && activeDocument !== doc) ||
        (typeof activeWindow !== 'undefined' && activeWindow !== win)) return false;
    for (let el: HTMLElement | null = host; el; el = el.parentElement) {
        if (el.inert || el.hidden || el.matches('[inert], [aria-hidden="true"]')) return false;
        const style = win.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    // A covering surface need not put focus on a control or be the last
    // sibling in the DOM (for example, a higher stacking context).
    if (typeof doc.elementFromPoint === 'function') {
        const box = sheet.getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        // An offscreen entrance may defer a return, never authorize focus.
        if (box.width <= 0 || box.height <= 0 || (!(entering && y >= win.innerHeight) && !sheet.contains(doc.elementFromPoint(x, y)))) return false;
    }
    const dialogs = '.modal, dialog[open], [role="dialog"], .prompt';
    const focused = doc.activeElement?.closest(dialogs);
    if (focused && !sheet.contains(focused) && !focused.contains(sheet)) return false;
    for (const other of doc.querySelectorAll<HTMLElement>(dialogs)) {
        if (sheet.contains(other) || other.contains(sheet) || other.closest('[hidden], [inert], [aria-hidden="true"]')) continue;
        if (!(sheet.compareDocumentPosition(other) & win.Node.DOCUMENT_POSITION_FOLLOWING)) continue;
        const style = win.getComputedStyle(other);
        if (style.display !== 'none' && style.visibility !== 'hidden') return false;
    }
    return true;
}

// MobileSheetPresentation slides an entering sheet up from below the viewport.
// Wait only for its own entrance, never poll for a covering dialog to disappear.
function afterTimelineEntrance(host: HTMLElement, signal: AbortSignal, restore: () => void) {
    const sheet = host.closest<HTMLElement>('.library-personal-timeline.library-mobile-sheet');
    const slide = sheet?.getAnimations?.().find(animation => {
        const effect = animation.effect as KeyframeEffect | null;
        return animation.playState === 'running' && !!effect && effect.target === sheet &&
            effect.getKeyframes()[0]?.transform === 'translateY(100%)';
    });
    if (!slide) return restore();
    if (!foregroundTimeline(host, true)) return;
    const doc = host.ownerDocument, pending = new AbortController();
    const cancel = () => pending.abort();
    signal.addEventListener('abort', cancel, {once: true});
    for (const name of ['pointerdown', 'keydown', 'wheel', 'focusin', 'visibilitychange']) {
        doc.addEventListener(name, cancel, {capture: true, passive: true, signal: pending.signal});
    }
    doc.defaultView?.addEventListener('blur', cancel, {signal: pending.signal});
    const settle = (finished: boolean) => {
        const interrupted = pending.signal.aborted;
        cancel();
        signal.removeEventListener('abort', cancel);
        if (finished && !interrupted) restore();
    };
    void slide.finished.then(() => settle(true), () => settle(false));
}

function uniqueEvent(entries: HistoryEvent[], event: HistoryEvent) {
    const matches = entries.filter(e => e.date === event.date && e.label === event.label &&
        e.episodeCode === event.episodeCode && e.detail === event.detail && e.note === event.note);
    return matches.length === 1 ? matches[0] : undefined;
}

// A details read can replace the indexed events and add notes or grades.
// Only carry a date and action that identify one occurrence on both sides.
function enrichedEvent(before: HistoryEvent[], after: HistoryEvent[], selected: HistoryEvent) {
    const matches = (entry: HistoryEvent) => entry.date === selected.date && entry.label === selected.label &&
        entry.episodeCode === selected.episodeCode;
    if (before.filter(matches).length !== 1) return;
    const found = after.filter(matches);
    return found.length === 1 ? found[0] : undefined;
}

function rememberEntry(plugin: LibraryPlugin, position: TimelinePosition, source: ReturnType<typeof personalTimeline>,
    title: ActivityTitle, entry: HistoryEvent, action: HTMLButtonElement) {
    const {year, medium, limit} = position, doc = action.ownerDocument;
    const {workspace} = plugin.app, leaf = workspace.getMostRecentLeaf?.(), view = leaf?.view, file = workspace.getActiveFile?.();
    const resume: Resume = {file: title.row.file, active: title.offer.active.bind(title.offer),
        event: entry, unique: !!uniqueEvent(title.entries, entry), reviewed: source.reviewed(),
        offset: leaf && view ? rowPosition(action)?.offset : undefined,
        origin: owner => owner === doc && workspace.getMostRecentLeaf?.() === leaf && leaf?.view === view && workspace.getActiveFile?.() === file &&
            year === position.year && medium === position.medium && limit === position.limit};
    if (title.medium === 'tv') resume.tvEntries = title.entries;
    position.resume = resume;
    if (!source.canRetain) return;
    const reviewedEntries = resume.reviewed.has(resume.file) ? title.entries : undefined;
    const stop = watchTimeline(plugin, source, () => {
        if (position.resume === resume) dropTimelineResult(position);
    }, true);
    resume.retained = {source, reviewedEntries, stop};
}

const symbol = {movie: 'film', tv: 'tv', book: 'book-open', game: 'gamepad-2'};
const entryCount = (n: number) => n === 1 ? '1 entry' : n.toLocaleString() + ' entries';

function activityName({row}: ActivityTitle) {
    const name = row.title || row.file.basename;
    const year = typeof row.year === 'number' || typeof row.year === 'string' ? String(row.year).trim() : '';
    return /^\d{4}$/u.test(year) && !name.endsWith('(' + year + ')') ? name + ' (' + year + ')' : name;
}

function renderDetail(parent: HTMLElement, detail: string) {
    // Keep quantities together visually without changing the text people copy.
    const quantity = /(?:^| )(\d+(?:\.\d+)? (?:h|min|s))$/u.exec(detail)?.[1];
    if (!quantity) {parent.textContent = detail; return;}
    parent.textContent = detail.slice(0, -quantity.length);
    parent.createSpan({cls: 'history-quantity', text: quantity});
}

function dayStamp(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return;
    const stamp = Date.parse(value + 'T00:00:00Z');
    if (Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value) return stamp;
}

export function renderEvents(host: HTMLElement, events: HistoryEvent[], selected?: HistoryEvent, intervals = false) {
    const list = host.createEl('ol', {cls: 'history-events', attr: {'aria-label': 'Title history, newest first'}});
    for (const [index, event] of events.entries()) {
        const entry = list.createEl('li');
        if (event === selected) entry.setAttribute('aria-current', 'true');
        const date = entry.createEl('time', {text: displayDate(event.date), attr: {datetime: event.date}});
        if (intervals && events[index + 1]) {
            const newer = dayStamp(event.date), older = dayStamp(events[index + 1].date);
            if (newer !== undefined && older !== undefined && newer > older) {
                const days = (newer - older) / 86400000;
                date.createSpan({cls: 'activity-interval', text: days === 1 ? '1 day later' : days.toLocaleString() + ' days later'});
            }
        }
        const body = entry.createDiv();
        body.createEl('strong', {cls: 'history-label', text: event.label});
        if (event.detail) renderDetail(body.createSpan('history-detail'), event.detail);
        if (event.note) body.createEl('p', {cls: 'history-note', text: event.note});
    }
}

function chooser(parent: HTMLElement, label: string, value: string, items: string[][]) {
    const field = parent.createEl('select', {cls: 'dropdown', attr: {'aria-label': label}});
    for (const [key, text] of items) field.createEl('option', {text}).value = key;
    field.value = value;
    return field;
}

/** This is an ephemeral view. Only the selected entry passes its original
 * offer to Title history. The year and medium survive a trip back. */
export function renderPersonalTimeline(
    plugin: LibraryPlugin, host: HTMLElement, position: TimelinePosition, signal: AbortSignal,
    visible: () => boolean, inspect: (title: ActivityTitle) => void, close: () => void,
) {
    let ended = false, stop: (() => void) | undefined;
    let returning = position.resume;
    let previewLife: AbortController | undefined, observer: ResizeObserver | undefined;
    const release = () => {
        observer?.disconnect();
        previewLife?.abort();
        stop?.();
        stop = undefined;
        if (returning && position.resume === returning) dropTimelineResult(position, true);
    };
    // The sheet owns the grid containing this timeline. Mirror the actual
    // split state there only for its direct, explicitly marked layout owner.
    const layout = host.parentElement;
    const setSplitLayout = (value: boolean) => {
        host.classList.toggle('is-split', value);
        if (layout?.matches('.history-timeline-body') && host.parentElement === layout) {
            layout.classList.toggle('has-split-history', value);
        }
    };
    const showing = () => !ended && !signal.aborted && visible();
    const fail = (message?: string) => {
        if (!showing()) return;
        ended = true;
        release();
        setSplitLayout(false);
        host.empty();
        const text = returning?.conflictingDates
            ? 'The episode dates disagree. Check the season and episode notes before reopening Timeline.'
            : 'Your collection changed. Open Timeline again for current entries.';
        stateLine(host, {kind: 'failed', text: message ?? text, signal});
    };
    let source: ReturnType<typeof personalTimeline>;
    const work = timelineWork(host.ownerDocument.defaultView ?? host.win, signal);
    signal.addEventListener('abort', release, {once: true});
    const browser = host.createDiv('activity-browser');
    const controls = browser.createDiv('activity-filters');
    const summary = browser.createDiv({cls: 'activity-summary', attr: {'aria-live': 'polite'}});
    const status = browser.createDiv({cls: 'activity-coverage', text: 'Reading activity…', attr: {role: 'status'}});
    const results = browser.createDiv('activity-results');
    const more = browser.createDiv('activity-more');
    const preview = host.createEl('section', {cls: 'activity-preview', attr: {'aria-label': 'Selected title'}});
    let busy = false;
    const count = 40;
    type Choice = Activity & {action: HTMLButtonElement; entries: HistoryEvent[]};
    let current: Choice | undefined;
    let rows: Choice[] = [];
    const ambiguous = new Set<ActivityTitle>();
    const wide = () => !Platform.isMobile && !host.ownerDocument.body.classList.contains('is-mobile') && host.clientWidth >= 900;
    let split = wide();

    function inspectRow({title, entry, action}: Choice) {
        if (!showing() || busy || !action.isConnected) return;
        if (!title.offer.active()) return fail();
        rememberEntry(plugin, position, source, title, entry, action);
        inspect(title);
    }

    function mark(action: HTMLButtonElement, selected: boolean) {
        if (split) {
            action.setAttribute('aria-pressed', String(selected));
            action.tabIndex = selected ? 0 : -1;
        } else {
            action.removeAttribute('aria-pressed');
            action.removeAttribute('tabindex');
        }
    }

    function select(choice?: Choice) {
        previewLife?.abort();
        preview.empty();
        if (current) mark(current.action, false);
        current = choice;
        setSplitLayout(split && !!choice);
        if (!split || !choice) return;
        const {title, entry, action, titleIndex} = choice;
        if (!title.offer.active()) return fail();
        mark(action, true);
        previewLife = new AbortController();
        const life = previewLife.signal;
        const valid = () => showing() && !life.aborted && current === choice && action.isConnected;
        preview.createEl('h2', {cls: 'history-title', text: activityName(title)});
        const size = 7, length = title.entries.length;
        const start = Math.max(0, Math.min(titleIndex - Math.floor(size / 2), length - size));
        const nearby = title.entries.slice(start, start + size);
        const range = length > size ? ' · Showing ' + (start + 1).toLocaleString() + '–' + (start + size).toLocaleString() : '';
        preview.createDiv({cls: 'activity-summary', text: mediaNames[title.medium] + ' · ' + entryCount(length) + ' across all years' + range});
        if (ambiguous.has(title)) preview.createDiv({cls: 'history-path', text: title.path});
        const actions = preview.createDiv('activity-actions');
        button(actions, {kind: 'quiet', label: 'Full history…', signal: life, onClick: () => {
            if (valid()) inspectRow(choice);
        }}).addClass('activity-full-history');
        const openNote = async (event: MouseEvent) => {
            if (!valid() || busy) return;
            if (!title.offer.active()) return fail();
            busy = true;
            open.disabled = true;
            try {
                await plugin.app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(title.row.file);
                if (showing()) close();
            } finally {busy = false;}
        };
        const open = button(actions, {kind: 'secondary', label: 'Open note', icon: 'file-text', signal: life, onClick: event => {
            void openNote(event).catch(() => fail('Couldn’t open this note. Open Timeline and try again.'));
        }});
        open.addClass('history-open');
        // TV reviews can hold additional dates. Only compare complete dated sequences.
        const {done, total} = source.coverage;
        const intervals = title.medium !== 'tv' && source.canRetain && done === total;
        renderEvents(preview, nearby, entry, intervals);
        preview.scrollTop = 0;
        const marker = preview.querySelector<HTMLElement>('[aria-current="true"]');
        if (marker) {
            const top = marker.getBoundingClientRect().top - preview.getBoundingClientRect().top;
            preview.scrollTop = Math.max(0, top + Math.min(marker.offsetHeight, preview.clientHeight) - preview.clientHeight);
        }
    }

    const Resize = host.ownerDocument.defaultView?.ResizeObserver;
    if (Resize) {
        observer = new Resize(() => {
            if (!showing()) return;
            const nextSplit = wide();
            if (split === nextSplit) return;
            const focused = host.ownerDocument.activeElement;
            const restore = split && preview.contains(focused) && foregroundTimeline(host);
            split = nextSplit;
            const focusedRow = split ? rows.find(row => row.action === focused) : undefined;
            select(focusedRow ?? current);
            if (!showing()) return;
            for (const row of rows) mark(row.action, row === current);
            if (restore && current?.action.isConnected && browser.contains(current.action)) current.action.focus();
        });
        observer.observe(host);
    }

    function draw() {
        if (!showing()) return;
        if (!source.current()) return fail();
        const all = source.events(), years = [...new Set(all.map(({entry}) => entry.date.slice(0, 4)))];
        const identities = new Map<string, ActivityTitle>();
        ambiguous.clear();
        for (const title of new Set(all.map(event => event.title))) {
            const key = title.medium + '/' + activityName(title);
            const other = identities.get(key);
            if (other) {ambiguous.add(other); ambiguous.add(title);}
            else identities.set(key, title);
        }
        if (!years.includes(position.year)) position.year = '';
        controls.empty();
        const year = chooser(controls, 'Year', position.year, [['', 'All years'], ...years.map(y => [y, y])]);
        const medium = chooser(controls, 'Medium', position.medium, [['', 'All media'], ...media.map(m => [m, mediaNames[m]])]);
        const filter = () => {
            if (!showing() || !year.isConnected || !medium.isConnected) return;
            browser.scrollTop = 0;
            position.year = year.value;
            position.medium = medium.value;
            position.limit = count;
            if (!busy) showCoverage();
            paint();
        };
        year.addEventListener('change', filter);
        medium.addEventListener('change', filter);
        function paint(firstNew?: number) {
            if (!showing() || !source.current()) return fail();
            const selected = all.filter(({title, entry}) => entry.date.startsWith(position.year) &&
                (!position.medium || position.medium === title.medium));
            const total = new Set(selected.map(({title}) => title.path)).size;
            summary.textContent = [position.year, entryCount(selected.length), total === 1 ? '1 title' : total.toLocaleString() + ' titles']
                .filter(Boolean).join(' · ');
            results.empty();
            if (!selected.length) stateLine(results, {kind: 'empty', text: 'No dated entries here yet.', signal});
            const list = results.createEl('ol', {cls: 'activity-list', attr: {'aria-label': 'Timeline, newest first'}});
            const resume = returning?.origin(host.ownerDocument) ? returning : undefined;
            const original = resume && selected.find(({title}) => title.row.file === resume.file)?.title;
            // The exact retained entry can distinguish equal watches. After a rebuild,
            // only a unique match on both sides survives a change in event order.
            let target: HistoryEvent | undefined;
            if (original && resume) {
                if (original.entries.includes(resume.event)) target = resume.event;
                else if (resume.unique) target = uniqueEvent(original.entries, resume.event);
            }
            let focus: HTMLButtonElement | undefined;
            rows = [];
            split = wide();
            for (const {title, entry, titleIndex} of selected.slice(0, position.limit)) {
                const action = list.createEl('li').createEl('button', {cls: 'activity-entry', attr: {type: 'button'}});
                action.createEl('time', {text: displayDate(entry.date), attr: {datetime: entry.date}});
                icon(action, symbol[title.medium]);
                const text = action.createSpan('activity-title');
                text.createEl('strong', {text: activityName(title)});
                if (ambiguous.has(title)) text.createSpan({cls: 'history-path', text: title.path});
                text.createSpan({cls: 'activity-label', text: mediaNames[title.medium] + ' · ' + entry.label});
                if (entry.note) text.createSpan({cls: 'history-note', text: entry.note});
                if (entry.detail) {
                    const long = entry.detail.length > 9;
                    renderDetail((long ? text : action).createSpan(long ? 'activity-extra' : 'activity-detail'), entry.detail);
                }
                const choice = {title, entry, action, titleIndex, entries: title.entries};
                const index = rows.push(choice) - 1;
                if (split) mark(action, false);
                action.addEventListener('click', () => {
                    if (!showing() || !action.isConnected || busy) return;
                    if (split) select(choice);
                    else inspectRow(choice);
                });
                action.addEventListener('keydown', event => {
                    if (!split || !showing() || !action.isConnected || busy || event.altKey || event.metaKey ||
                        event.ctrlKey || event.shiftKey || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
                    event.preventDefault();
                    const next = event.key === 'Home' ? rows[0] : event.key === 'End' ? rows[rows.length - 1]
                        : rows[index + (event.key === 'ArrowUp' ? -1 : 1)];
                    if (!next) return;
                    select(next);
                    if (showing()) next.action.focus();
                });
                if (title === original && entry === target) focus = action;
            }
            const selectedEntry = current && current.entries !== current.title.entries
                ? enrichedEvent(current.entries, current.title.entries, current.entry) : current?.entry;
            const selection = split && firstNew !== undefined ? rows[firstNew]
                : rows.find(row => row.action === focus || (row.title === current?.title && row.entry === selectedEntry));
            select(selection ?? rows[0]);
            if (!showing()) return;
            if (selected.length > position.limit) {
                const next = button(results, {kind: 'secondary', label: 'Show more entries', signal, onClick: () => {
                    if (!showing() || !next.isConnected) return;
                    const first = position.limit;
                    position.limit += count;
                    paint(first);
                    if (showing()) rows[first]?.action.focus();
                }});
            }
            if (returning) {
                // Consume even a skipped return. Never retry focus after a covered
                // sheet regains foreground or fall through to Year in another tab.
                returning = undefined;
                if (!resume || !showing() || !resume.origin(host.ownerDocument)) return;
                afterTimelineEntrance(host, signal, () => {
                    if (!showing() || !host.contains(focus ?? year) || !resume.origin(host.ownerDocument) ||
                        !resume.active() || !foregroundTimeline(host)) return;
                    const offset = resume.offset;
                    const measured = focus && offset !== undefined ? rowPosition(focus) : undefined;
                    if (focus && measured && offset !== undefined && offset < measured.port.clientHeight &&
                        offset + focus.getBoundingClientRect().height > 0) {
                        const {port} = measured;
                        port.scrollTop = Math.max(0, Math.min(port.scrollHeight - port.clientHeight, port.scrollTop + measured.offset - offset));
                        focus.focus({preventScroll: true});
                    } else (focus ?? year).focus();
                });
            }
        }
        const {done, total, unavailable, hasTv} = source.coverage;
        function showCoverage() {
            status.textContent = [
                total > done ? 'Saved dates and details from ' + done + ' of ' + total + ' activity notes.' : '',
                hasTv && (!position.medium || position.medium === 'tv') ? 'For dates saved only in episode reviews, use Find a title.' : '',
                unavailable ? 'Couldn’t verify ' + unavailable + (unavailable === 1 ? ' note.' : ' notes.') : ''
            ].filter(Boolean).join(' ');
        }
        showCoverage();
        more.empty();
        if (total > done) {
            const action = button(more, {kind: 'secondary', label: 'Read details from ' + Math.min(pageSize, total - done)
                + (total - done === 1 ? ' more note' : ' more notes'), signal, onClick: () => {
                if (busy || !showing() || !action.isConnected) return;
                action.disabled = true;
                void load().then(() => {if (showing() && foregroundTimeline(host)) controls.querySelector('select')?.focus();});
            }});
            action.addClass('activity-more-notes');
        }
        paint();
    }

    async function load(restoring = false) {
        if (!showing()) return;
        busy = true;
        status.textContent = 'Reading activity…';
        try {
            if (!await source.readNext(showing, work, restoring) || (restoring && !returning?.active())) return fail();
            if (showing()) draw();
        } catch {fail();}
        finally {busy = false;}
    }
    async function begin() {
        if (returning?.conflictingDates) return fail();
        // The detail observers stay installed until the whole verification
        // succeeds. A change during a yield forces the ordinary fresh path.
        const held = returning?.retained;
        const holding = () => showing() && returning?.retained === held;
        const reuse = returning && held && await held.source.reusable(returning.file, work, holding) && holding()
            ? held.source : undefined;
        if (!showing()) return;
        dropTimelineResult(position, true);
        if (returning && !returning.active()) return fail();
        source = reuse ?? personalTimeline(plugin, visible, returning?.reviewed);
        stop = watchTimeline(plugin, source, () => fail(), false);
        if (reuse) draw();
        else if (await source.prepare(work, showing)) await load(!!returning);
        else fail();
    }
    void begin().catch(() => fail());
}
