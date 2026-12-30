import {mountCustomize} from './widget-actions';
import {Keymap, DropdownComponent, SearchComponent, ToggleComponent, type App, type Component, type TFile} from 'obsidian';
import {bindHighlightsQuestions} from './highlights-questions';
import {watchMediaCustomization} from './media-customization';
import {widgetChoice} from './widget-settings';
import {beginFolio} from './dashboard-hub';
import {hiddenLabel, hiddenText, glyph} from './dashboard-ui';
import {attachFileMenu} from './file-menu';
import {displayDate} from './display-format';
import {openLibraryPage} from './library-pages';
import {seeAll} from './credits-widget';
import {arrive} from './tv-page-widgets';
import {keyOf, type SlotboxIndex} from './slotbox-note';
import {openSlotboxSheet} from './slotbox-sheet';
import {BOOKS, filteredHighlights, type HighlightEntry, type HighlightFilter} from './highlights-model';
import {getHighlightsIndex, type HighlightsIndex} from './highlights-index';
import {button} from './kit/button';

interface HighlightsDeps {app: App; scope: Component; slotbox: SlotboxIndex; failed(error: unknown): void; index?: HighlightsIndex; active?(): boolean; accepts?(file: TFile): boolean;}
const identity = (entry: HighlightEntry) => JSON.stringify([entry.path, entry.line]);
const pickLabel = 'From your highlights';
function choose(entries: HighlightEntry[], previous: HighlightEntry | null): HighlightEntry | null {
    if (previous) {
        const matching = entries.filter(entry => entry.path === previous.path && entry.note === previous.note
            && (entry.highlight && previous.highlight ? keyOf(entry.highlight) === keyOf(previous.highlight)
                : entry.highlight === previous.highlight && entry.quote === previous.quote));
        const retained = matching.length === 1 ? matching[0] : matching.find(entry => entry.line === previous.line);
        if (retained) return retained;
    }
    return entries.length ? entries[Math.floor(Math.random() * entries.length)] : null;
}

/** No body reads before mount. Only parsed entries, never source bodies, survive in the module cache. */
export function renderHighlights(root: HTMLElement, _file: TFile, deps: HighlightsDeps): {ready: Promise<void>; refresh(paths: string[]): void} {
    const {app, scope, slotbox} = deps, clock = root.win.performance, started = clock.now();
    const index = deps.index ?? getHighlightsIndex(app);
    index.watch(scope);
    let disposed = false, loading = true, stale = false, revision = 0, first = false, arrival = false;
    const active = () => !disposed && deps.active?.() !== false;
    const canOpen = (file: TFile, path: string) => active() && file.path === path && app.vault.getFileByPath(path) === file && deps.accepts?.(file) !== false;
    let pick: HighlightEntry | null = null;
    let candidates: HighlightEntry[] = [];
    let controller: AbortController | undefined;
    const entries = new Map<string, readonly HighlightEntry[]>(), unreadable = new Set<string>(), expanded = new Set<string>();
    const filter: HighlightFilter = {query: '', year: '', outlet: '', topic: '', questions: false};
    const box = beginFolio(root, 'library-home library-ui library-reviews library-highlights');
    box.setAttribute('aria-busy', 'true');
    const pause = () => new Promise<void>(resolve => root.win.setTimeout(resolve, 0));
    const metric = (part: string, start: number, detail?: {files: number; draws: number}) => clock.measure(`library-highlights:${part}`, {start, end: clock.now(), detail});
    let workStarted = clock.now();
    const checkpoint = async () => {if (clock.now() - workStarted >= 8) {await pause();workStarted = clock.now();}};
    const header = box.createDiv({cls: 'fp-card lhm-section'}), head = header.createDiv({cls: 'lhm-head'}), count = head.createSpan({cls: 'lhm-count'});
    scope.register(mountCustomize(app,head,'highlights','library',active));
    count.setText('0… notes');
    head.createEl('button', {cls: 'lhm-clear', text: 'Reviews', attr: {type: 'button'}}).addEventListener('click', event => {void openLibraryPage(app, 'Reviews', event, active);});
    const controls = header.createDiv({cls: 'lrv-filters'});
    const change = () => {expanded.clear();void draw().catch(error => deps.failed(error));};
    const search = new SearchComponent(controls).setPlaceholder('Search your highlight notes').onChange(value => {filter.query = value;change();});
    hiddenLabel(controls, search.inputEl, 'Search your highlight notes');
    const dropdowns = controls.createDiv({cls: 'lrv-dropdowns'});
    const year = new DropdownComponent(dropdowns).onChange(value => {filter.year = value;change();});
    const outlet = new DropdownComponent(dropdowns).onChange(value => {filter.outlet = value;change();});
    const topic = new DropdownComponent(dropdowns).onChange(value => {filter.topic = value;change();});
    for (const [control, label] of [[year, 'Year'], [outlet, 'Outlet'], [topic, 'Topic']] as const) hiddenLabel(dropdowns, control.selectEl, label);
    const toggleRow = controls.createDiv({cls: 'lrv-toggle'}), toggleText = toggleRow.createSpan({text: 'Questions'});
    const toggle = new ToggleComponent(toggleRow).setValue(false);
    toggleText.id = `${search.inputEl.getAttribute('aria-labelledby')}-questions`;
    const clearQuestions = bindHighlightsQuestions(root, toggle, toggleText.id, filter, change, scope, active);
    const results = box.createDiv({cls: 'lmg-results'});
    for (let i = 0; i < 4; i++) results.createDiv({cls: 'fp-card lrv-placeholder'});
    interface Row {key: string; el: HTMLElement; entry: HighlightEntry; action: HTMLElement; source: HTMLElement; label: string; version: number; ready?: Promise<void>;}
    interface Group {el: HTMLElement; list: HTMLElement; head: HTMLElement; count: HTMLElement; more?: HTMLButtonElement; another?: HTMLButtonElement; total: number;}
    const rows = new Map<string, Row>(), groups = new Map<string, Group>();
    const isFiltered = () => Boolean(filter.query.trim() || filter.year || filter.outlet || filter.topic || filter.questions);
    const allEntries = () => [...entries.values()].flat().sort((a, b) => b.date.localeCompare(a.date) || a.path.localeCompare(b.path) || a.line - b.line);
    const options = (control: DropdownComponent, label: string, values: Array<[string, string]>, value: string) => {
        const desired = [['', label], ...values];
        if (JSON.stringify([...control.selectEl.options].map(option => [option.value, option.text])) !== JSON.stringify(desired)) {control.selectEl.replaceChildren();for (const [value, text] of desired) control.selectEl.createEl('option', {text, attr: {value}});}
        control.setValue(value);
    };
    const perYear = () => Number(widgetChoice(app, 'library', 'highlights.limit'));
    let yearLimit = perYear();
    const clear = () => {Object.assign(filter, {query: '', year: '', outlet: '', topic: '', questions: false});search.setValue('');clearQuestions();change();};
    function slotboxState(row: Row): Promise<void> {
        const file = app.vault.getFileByPath(row.entry.path), entry = row.entry, mine = ++row.version;
        if (!file || !entry.highlight || !canOpen(file, entry.path)) {row.action.empty();return Promise.resolve();}
        const current = () => mine === row.version && canOpen(file, entry.path) && rows.get(row.key) === row;
        return slotbox.forSource(file).then(matches => {
            if (!current()) return;
            const key = keyOf(entry.highlight!), match = matches.get(key);
            const label = [entry.book ? '' : entry.outlet, entry.title, displayDate(entry.date, row.label === 'From your highlights' || entry.date.slice(0, 4) !== row.label)].filter(Boolean).join(' · ');
            row.source.empty();const source = row.source.createEl('a', {cls: 'lmg-source-link', text: label, attr: {href: entry.path, 'data-href': entry.path}});source.addEventListener('click', event => {event.preventDefault();if (current()) void app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file, {eState: {line: entry.line}});});row.action.empty();
            const matchPath = match?.path;
            if (match && matchPath && slotbox.linked(file, match, matchPath, key)) {
                const link = row.source.createEl('button', {cls: 'lmg-in-slotbox', text: 'Open note', attr: {type: 'button'}});
                link.addEventListener('click', event => {
                    if (current() && slotbox.linked(file, match, matchPath, key)) {
                        void app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(match);
                    }
                });
                row.el.addClass('is-kept');
            } else {
                row.el.removeClass('is-kept');
                const button = row.action.createEl('button', {cls: 'clickable-icon lmg-add', attr: {type: 'button'}});glyph(button, 'file-plus');hiddenText(button, 'Make a note');
                // A draft can outlive a redraw. The writer independently verifies
                // the exact passage and book before saving.
                const canSave = () => canOpen(file, entry.path);
                button.addEventListener('click', () => {if (current()) openSlotboxSheet(app, file, entry.highlight!, slotbox, undefined, canSave);});
            }
        }).catch(error => {if (current()) deps.failed(error);});
    }
    function row(entry: HighlightEntry, label: string, picked = false): HTMLElement {
        const key = picked ? 'pick' : identity(entry), old = rows.get(key);
        if (old?.entry === entry && old.label === label) {if (!old.el.isConnected) old.ready = slotboxState(old);return old.el;}
        const el = root.createDiv({cls: `lhm-row lmg-row${picked ? ' is-pick' : ''}`, attr: {'data-path': entry.path, 'data-line': String(entry.line)}});
        el.remove();
        const file = app.vault.getFileByPath(entry.path), copy = el.createDiv({cls: 'lmg-copy'});
        const link = copy.createEl('a', {cls: 'lmg-link', attr: {href: entry.path, 'data-href': entry.path}});
        link.createDiv({cls: 'lmg-note', text: entry.note});
        if (entry.quote) link.createDiv({cls: 'lmg-quote', text: entry.quote});
        const source = copy.createDiv({cls: 'lmg-source'}), meta = source.createEl('a', {cls: 'lmg-source-link', text: [entry.book ? '' : entry.outlet, entry.title, displayDate(entry.date, picked || entry.date.slice(0, 4) !== label)].filter(Boolean).join(' · '), attr: {href: entry.path, 'data-href': entry.path}});
        const action = el.createDiv({cls: 'lmg-action'}), item: Row = {key, el, entry, action, source, label, version: 0};
        const current = () => file && canOpen(file, entry.path) && rows.get(key) === item;
        meta.addEventListener('click', event => {event.preventDefault();if (file && current()) void app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file, {eState: {line: entry.line}});});
        link.addEventListener('click', event => {event.preventDefault();if (file && current()) void app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file, {eState: {line: entry.line}});});
        if (file) attachFileMenu(app, link, () => current() ? file : null);
        rows.set(key, item);item.ready = slotboxState(item);return el;
    }
    const place = (parent: HTMLElement, el: HTMLElement, at: number) => {if (parent.children[at] !== el) parent.insertBefore(el, parent.children[at] ?? null);};
    function showPick(group: Group, entry: HighlightEntry) {
        const el = row(entry, pickLabel, true);
        if (group.list.firstChild !== el) {
            group.list.replaceChildren(el);
            group.count.empty();
        }
        if (candidates.length < 2) {
            controller?.abort();controller = undefined;
            group.another?.remove();group.another = undefined;
        } else if (!group.another) {
            group.head.addClass('lhm-review-head', 'library-kit');
            group.count.addClass('library-visually-hidden');
            group.count.setAttribute('role', 'status');
            group.count.setAttribute('aria-live', 'polite');
            controller = new root.ownerDocument.defaultView!.AbortController();
            group.another = button(group.head, {kind: 'link', label: 'Another highlight', signal: controller.signal, onClick: event => {
                if (!active() || !root.contains(group.el) || loading || isFiltered() || groups.get('pick') !== group || group.another !== event.currentTarget) return;
                const next = choose(candidates.filter(candidate => candidate !== pick), null);
                if (!next) return;
                pick = next;
                showPick(group, next);
                group.count.setText([next.title, next.note.trim().split(/\s+/u).slice(0, 8).join(' ')].filter(Boolean).join(' · '));
            }});
            group.another.addClass('lhm-clear', 'lmg-another');
        }
    }
    async function draw(intermediate = false): Promise<void> {
        if (!active()) return;
        const mine = ++revision;
        // Invalidation publishes old entries until reconciliation completes.
        // Keep the reading position but retire their actions synchronously.
        results.inert = stale;
        if (stale) {
            box.setAttribute('aria-busy', 'true');
            controller?.abort();controller = undefined;
            groups.get('pick')?.el.remove();groups.delete('pick');
            rows.clear();
            return;
        }
        const all = allEntries(), filtered = isFiltered(), selected = filteredHighlights(all, filter);
        const current = () => active() && mine === revision;
        const sources = !filtered && !loading ? new Set(all.map(entry => entry.path)).size : 0;
        const notes = `${all.length.toLocaleString()}${loading && !filtered ? '…' : ''} ${all.length === 1 ? 'note' : 'notes'}`;
        const summary = filtered ? `${selected.length.toLocaleString()} of ${notes}` : loading ? notes : `${notes} · ${sources.toLocaleString()} ${sources === 1 ? 'source' : 'sources'}`;
        count.setText(summary + (unreadable.size ? ` · ${unreadable.size} couldn't be read` : ''));
        const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
        options(year, 'Year', unique(all.map(entry => entry.date.slice(0, 4))).reverse().map(value => [value, value]), filter.year);
        options(outlet, 'Outlet', [...(all.some(entry => entry.book) ? [[BOOKS, 'Books'] as [string, string]] : []), ...unique(all.filter(entry => !entry.book).map(entry => entry.outlet)).map(value => [value, value] as [string, string])], filter.outlet);
        options(topic, 'Topic', unique(all.map(entry => entry.topic)).map(value => [value, value]), filter.topic);
        if (!all.length && loading && !groups.size) return;
        for (const child of [...results.children]) if (child.hasClass('lrv-placeholder') || child.hasClass('lrv-empty')) child.remove();
        const wanted: Array<{key: string; label: string; entries: HighlightEntry[]; pick?: boolean}> = [];
        if (!filtered && !loading) {
            candidates = all.slice(3).filter(entry => entry.note.trim().split(/\s+/u, 5).length >= 5);
            pick = choose(candidates, pick);
            if (pick) wanted.push({key: 'pick', label: pickLabel, entries: [pick], pick: true});
        }
        if (filtered && selected.length) wanted.push({key: 'filtered', label: '', entries: selected});
        if (!filtered) for (const entry of selected) {
            const key = entry.date.slice(0, 4) || 'No date';let group = wanted.find(group => group.key === key);
            if (!group) {group = {key, label: key, entries: []};wanted.push(group);}group.entries.push(entry);
        }
        for (const [key, group] of groups) if (!wanted.some(want => want.key === key)) {group.el.remove();groups.delete(key);}
        if (!groups.has('pick')) {controller?.abort();controller = undefined;}
        // Retire obsolete controls before any async work. A new edition can
        // occupy the same source line, or an explicit refresh may evict a row.
        const retained = new Set<string>();
        const visibleGroups = wanted.map(want => {
            const limit = expanded.has(want.key) ? want.entries.length : filtered ? 100 : yearLimit;
            const visible = want.entries.slice(0, limit);
            for (const entry of visible) {
                const key = want.pick ? 'pick' : identity(entry), cached = rows.get(key);
                if (cached?.entry === entry && cached.label === want.label) retained.add(key);
            }
            return visible;
        });
        for (const key of rows.keys()) if (!retained.has(key)) rows.delete(key);
        if (!selected.length && !loading) {
            const empty = results.createDiv({cls: 'fp-card lrv-empty'});empty.createSpan({text: all.length ? 'Nothing matches' : 'No highlight notes yet'});
            if (all.length) empty.createEl('button', {cls: 'lhm-clear', text: 'Clear', attr: {type: 'button'}}).addEventListener('click', clear);
        }
        for (let at = 0; at < wanted.length; at++) {
            if (!current()) return;
            const want = wanted[at];let group = groups.get(want.key);
            if (!group) {
                const el = results.createEl('section', {cls: 'fp-card lhm-section lmg-card', attr: {'data-year': want.key}}), head = el.createDiv({cls: 'lhm-head'});
                head.createDiv({cls: 'lhm-title', text: want.label, attr: {role: 'heading', 'aria-level': '2'}});
                el.remove();group = {el, head, count: head.createSpan({cls: 'lhm-count'}), list: el.createDiv({cls: 'lmg-list'}), total: 0};groups.set(want.key, group);
            }
            place(results, group.el, at);group.head.hidden = !want.label;
            if (want.pick) {
                showPick(group, want.entries[0]);
                await rows.get('pick')?.ready;
                if (!current()) return;
                continue;
            }
            group.count.setText(!want.label ? '' : want.entries.length.toLocaleString());
            const visible = visibleGroups[at];
            const desired = new Set(visible.map(entry => rows.get(identity(entry))?.el));
            for (const child of [...group.list.children]) if (!desired.has(child as HTMLElement)) child.remove();
            for (let start = 0; start < visible.length; start += 25) {
                if (!current()) return;
                const batch = [];
                for (const [offset, entry] of visible.slice(start, start + 25).entries()) {
                    if (!current()) return;
                    batch.push({entry, offset, el: row(entry, want.label)});
                    await checkpoint();if (!current()) return;
                }
                await Promise.all(batch.map(({entry}) => rows.get(identity(entry))?.ready ?? Promise.resolve()));
                if (!current()) return;
                for (const item of batch) {
                    if (!current()) return;
                    place(group.list, item.el, start + item.offset);
                    await checkpoint();if (!current()) return;
                }
                if (!first && group.list.children.length) {metric('first-row', started);first = true;}
                if (!intermediate && start + 25 < visible.length) {await pause();if (!current()) return;}
            }
            if (want.entries.length > (filtered ? 100 : yearLimit)) {
                if (!group.more || group.total !== want.entries.length) {
                    group.more?.remove();const key = want.key;
                    group.more = seeAll(group.head.hidden ? group.el : group.head, want.entries.length, open => {if (open) expanded.add(key);else expanded.delete(key);void draw().catch(error => deps.failed(error));});
                }
                group.more.setText(expanded.has(want.key) ? 'Show less' : `See all ${want.entries.length}`);group.more.setAttr('aria-expanded', String(expanded.has(want.key)));
            } else {group.more?.remove();group.more = undefined;}
            group.total = want.entries.length;await checkpoint();if (!current()) return;
        }
        if (!current()) return;
        if (!arrival && selected.length) {arrive(results);arrival = true;}
        box.setAttribute('aria-busy', String(loading));
    }
    const sync = (paths?: readonly string[]) => {
        const snapshot = index.snapshot();
        const visible = paths ? new Set(paths) : null;
        entries.clear();for (const source of snapshot.sources) if (!visible || visible.has(source.path)) entries.set(source.path, source.entries);
        unreadable.clear();for (const path of snapshot.failed) unreadable.add(path);
        stale = snapshot.status === 'stale';
        loading = stale || snapshot.status === 'loading' || snapshot.status === 'idle';
    };
    let lastDraw = 0, scanDraws = 0;
    let scanSettled = false;
    const tail = (async () => {
        await index.scan({pause, checkpoint, metrics: {now: () => clock.now(), measure: metric}, batch: async paths => {
            if (!active()) return;
            sync(paths);
            if (!loading) scanSettled = true;
            if (!loading || [...entries.values()].some(values => values.length) && (!scanDraws || clock.now() - lastDraw >= 1000)) {
                await draw(loading);scanDraws++;lastDraw = clock.now();
            }
        }});
        // Reconciliation may publish while the final draw yields. Subscribe to
        // those updates now so the mounted projection cannot miss recovered rows.
        if (active()) {scanSettled = true;sync();await draw();metric('done', started, {files: index.snapshot().eligible, draws: scanDraws + 1});}
    })();
    let refreshTail = tail;
    const refresh = (changed: string[]) => {
        index.invalidate(changed);
        refreshTail = refreshTail.then(async () => {
            if (disposed) return;
            const scroller = root.closest<HTMLElement>('.markdown-preview-view,.cm-scroller'), top = scroller?.scrollTop;
            for (const path of new Set(changed)) for (const [key, row] of rows) if (row.entry.path === path) rows.delete(key);
            await index.refresh(changed, {now: () => clock.now(), measure: metric});if (disposed) return;sync();
            const painting = draw(), paintingRevision = revision;
            await painting;if (disposed || paintingRevision !== revision) return;
            if (scroller && top !== undefined) scroller.scrollTop = top;
        }).catch(error => deps.failed(error));
    };
    scope.register(watchMediaCustomization(app, () => {
        const next = perYear();
        if (!active() || yearLimit === next) return;
        yearLimit = next;
        if (!isFiltered()) void draw().catch(error => deps.failed(error));
    }));
    scope.register(slotbox.subscribe(() => {for (const row of rows.values()) if (row.el.isConnected) row.ready = slotboxState(row);}));
    scope.register(index.subscribe(() => {
        if (disposed || !scanSettled) return;
        sync();
        void draw().catch(error => deps.failed(error));
    }));
    scope.register(() => {disposed = true;revision++;controller?.abort();rows.clear();groups.clear();});
    return {ready: tail, refresh};
}
