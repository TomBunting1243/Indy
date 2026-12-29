import {mountCustomize} from './widget-actions';
import {displayDate, displayGrade} from './display-format';
import {mediaStatusLabel} from './media-customization';
import {eligibleStatusMedium} from './movie-status-display';
import {widgetChoice, widgetEnabled} from './widget-settings';
import {paintPosterSignals, paintRowGlyphs, posterSignals} from './poster-signals';
import {Keymap, type App, type TFile} from 'obsidian';
import {parse, run, serialize, stringValue, type Lens, type LensDirection} from './lens';
import {schema as librarySchema, type LibrarySchemaRow, type Medium} from './media-lens-schemas';
import type {MediaRow} from './lens-index';
import {LENS_MEDIA, fmOf, lensWidgetCover, libraryFacts, mediaDef, names, type FactValue, type Frontmatter, type LensWidgetMedium} from './dashboard-media';
import {savedStore, type SavedLens} from './saved-lenses';
import {glyph} from './dashboard-ui';
import {seeAll} from './credits-widget';
import {cardPreview} from './card-preview';
import {attachFileMenu} from './file-menu';
import {button} from './kit/button';
import {runtimeText} from './page-model';





export interface LensWidgetArgs {medium?: string; lens?: string; saved?: string; title?: string; sort?: string; direction?: string; limit?: number | string; layout?: string; hubStatus?: string;}
export interface LensWidgetModel {medium: LensWidgetMedium; rows: MediaRow[]; items: MediaRow[]; title: string; count: string; limit: number; layout: 'posters' | 'list';}

export const lensWidgetMedium = (args: LensWidgetArgs): {key: Medium; def: LensWidgetMedium} => {
    const key: Medium = args.medium && Object.hasOwn(LENS_MEDIA, args.medium) ? args.medium as Medium : 'movie';
    return {key, def: LENS_MEDIA[key]};
};

/** Saved searches are the same ones the sheets save; `saved` names one. */
export async function savedLensText(app: App, sheet: string, name: string): Promise<SavedLens | null> {
    const store = savedStore(app);
    await store.ready();
    return store.for(sheet).list().find(entry => entry.name === name) ?? null;
}

/** Rows, matches and header text for a widget, from the medium's notes. */
export function lensWidgetModel(args: LensWidgetArgs, files: Array<{file: TFile; fm: Frontmatter}>, lensText: string, savedTitle = '', app?: App): LensWidgetModel {
    const {def} = lensWidgetMedium(args);
    const rows = def.rows(files.filter(({file}) => file.path.startsWith(def.folder)));
    return modelFromRows(args, rows, lensText, savedTitle, app);
}

function modelFromRows(args: LensWidgetArgs, rows: MediaRow[], lensText: string, savedTitle: string, app?: App): LensWidgetModel {
    const {key, def} = lensWidgetMedium(args);
    const schema = librarySchema(key, app);
    const custom = args.hubStatus===undefined;
    const order = custom&&args.sort===undefined&&args.direction===undefined ? widgetChoice(app,'library','saved-search.sort') : 'auto';
    const layout = args.layout ?? (custom ? widgetChoice(app,'library','saved-search.layout') : 'auto');
    const limit = custom&&args.limit===undefined ? widgetChoice(app,'library','saved-search.limit') : 'auto';
    const lens: Lens = {...parse(lensText, schema), sort: args.sort ?? (order==='auto'?'':order), direction: (args.direction ?? '') as LensDirection};
    const result = run<LibrarySchemaRow>(rows, lens, schema), items = result.items as MediaRow[];
    const title = args.title || savedTitle || serialize(lens, schema) || `All ${def.noun[1]}`;
    return {medium: def, rows, items, title, limit: Number(args.limit ?? (limit==='auto'?12:limit)), layout: layout === 'list' ? 'list' : 'posters',
        count: items.length === rows.length ? `${rows.length}` : `${items.length} of ${rows.length}`};
}

export const isStockShelf = (args: LensWidgetArgs): boolean => !!args.hubStatus
    && Object.keys(args).every(field => field === 'medium' || field === 'hubStatus');

/** Ephemeral, owned by this mounted block, including in split panes. */
export interface ShelfState {selected?: TFile; position?: number; expanded?: boolean;}
// A path cannot distinguish a replacement note. Bind roles to the old DOM
// controls without retaining retired cards, and match within this render only.
type ShelfRole = 'inspect' | 'title' | 'quick' | 'detail-title' | 'detail-quick' | 'more';
const shelfControls = new WeakMap<Element, {role: ShelfRole; file?: TFile}>();

const factText = (value: FactValue): string => Array.isArray(value) ? value.map(factText).filter(Boolean).join(', ')
    : typeof value === 'string' ? value : value.text;

/** A stored position is independent of the current page, partial index and grid order. */
function shelfFacts(key: Medium, row: MediaRow): Array<[string, string]> {
    const fm = fmOf(row);
    const facts: Array<[string, string]> = [];
    const raw = fm['Queue Position'];
    const position = typeof raw === 'string' && /^\d+$/u.test(raw.trim()) ? Number(raw) : raw;
    if ((fm.Status ?? fm.status ?? row.status) === 'Queue' && typeof position === 'number'
        && Number.isSafeInteger(position) && position > 0) facts.push(['Queue position', String(position)]);

    if (key === 'game') {
        const platforms = (value: unknown) => names(Array.isArray(value)
            ? value.filter(item => typeof item === 'string') : typeof value === 'string' ? value : '');
        const primary = platforms(fm['Primary Platform']);
        const labels = [...new Set(primary.length ? primary : platforms(fm.Platforms))];
        if (labels.length) facts.push([labels.length === 1 ? 'Platform' : 'Platforms', labels.join(', ')]);
        const estimate = fm['HLTB Main'];
        const hours = typeof estimate === 'string' && /^\d+(?:\.\d+)?$/u.test(estimate.trim()) ? Number(estimate) : estimate;
        if (typeof hours === 'number' && Number.isFinite(hours) && hours > 0) facts.push(['Main story', `~${hours} h`]);
    }
    for (const [label, value] of libraryFacts(mediaDef(key), row, value => names(value).map(text => ({text})), runtimeText)) {
        if (label === 'Status' || label === 'Grade' || label === 'Platform') continue;
        const text = factText(value);
        if (text) facts.push([label === 'Hours' ? 'Hours played' : label, text]);
    }
    if (facts.length < 3) {
        const date = fm['Date Added'];
        const added = typeof date === 'string' && /^\d{4}-\d{2}(?:-\d{2})?$/u.test(date.trim()) ? displayDate(date.trim()) : '';
        if (added) facts.push(['Added', added]);
    }
    return facts.slice(0, 3);
}

export type LensWidgetDeps = {app: App; shelf?: ShelfState; quickSheet?(file: TFile): void; pending?(text: string): boolean; unavailable?(): boolean; canOpen?(file: TFile): boolean}
    & ({rows(): MediaRow[]} | {frontmatter(file: TFile): Frontmatter});
export async function renderLensWidget(root: HTMLElement, args: LensWidgetArgs, deps: LensWidgetDeps, current: () => boolean = () => true): Promise<void> {
    if (!current()) return;
    const {app} = deps;
    const {key, def} = lensWidgetMedium(args);
    let lensText = stringValue(args.lens ?? ''), savedTitle = '';
    let unavailable = false;
    if (args.saved) {
        const hit = await savedLensText(app, def.sheet, args.saved);
        if (!current()) return;
        if (hit) { lensText = hit.lens; savedTitle = hit.name; }
        else {
            // A missing name must not turn into an unfiltered query. Empty quotes
            // and whitespace also parse to a lens with no search terms.
            const fallback = typeof args.lens === 'string' ? parse(lensText, librarySchema(key, app)) : undefined;
            unavailable = !fallback?.text && !fallback?.tokens.length;
        }
    }
    const model = unavailable ? null : 'rows' in deps ? modelFromRows(args, deps.rows(), lensText, savedTitle, app)
        : lensWidgetModel(args, app.vault.getMarkdownFiles().filter(file => file.path.startsWith(def.folder))
            .map(file => ({file, fm: deps.frontmatter(file)})), lensText, savedTitle, app);
    // Snapshot this instance after the saved query resolves. Focus may have
    // moved to another editor while the store was loading.
    const wasExpanded = !isStockShelf(args) && root.querySelector('.library-see-all[aria-expanded=true]');
    const previous = root.querySelector<HTMLElement>('.library-hub-shelf .media-lens-posters');
    const scroll = previous?.scrollLeft ?? 0;
    const focused = root.ownerDocument.activeElement;
    const restore = focused && root.contains(focused) ? shelfControls.get(focused) : undefined;
    const matches: {exact?: HTMLElement; title?: HTMLElement} = {};
    const identify = (el: HTMLElement, role: ShelfRole, file?: TFile) => {
        shelfControls.set(el, {role, file});
        if (restore && restore.file === file) {
            if (role === restore.role) matches.exact = el;
            if (role === 'title') matches.title = el;
        }
    };
    root.addClass('media-lens', 'jui');
    root.querySelectorAll(':scope > :not(style):not(.jui-snapshot)').forEach(node => node.remove());
    if (model && deps.unavailable?.()) {
        root.createDiv({cls: 'media-lens-empty', attr: {role: 'status'}, text: 'The selected folder is unavailable. Choose another folder in settings.'});
        return;
    }
    const pending = deps.pending?.(model && lensText ? parse(lensText, librarySchema(key)).text : '') === true;
    // A generated status section already has a heading. Keep its empty state
    // as one quiet line; standalone and saved queries keep their own cards.
    if (!pending && model && !model.items.length && args.hubStatus && !args.saved && !args.title && !args.lens) {
        const noun = def.noun[1];
        const messages = new Map([
            ['Queue', `No ${noun} queued`], ['Backlog', `No ${noun} in the backlog`], ['Index', `No ${noun} in the index`],
            ['Watching', 'No shows in progress'], ['Reading', 'No books in progress'], ['In Progress', 'No games in progress'],
            ['Completed', `No ${noun} ${key === 'movie' ? 'watched' : 'finished'}`], ['Wishlist', `No ${noun} on the wishlist`],
        ]);
        const message = messages.get(args.hubStatus);
        if (message) {
            root.createDiv({cls: 'media-lens-empty library-hub-status-empty', text: message});
            return;
        }
    }
    // jack-ui card(): flush card, h4 title in the heading.
    const card = root.createDiv({cls: 'jui-card is-flush'});
    if (!model) {
        card.createDiv({cls: 'media-lens-empty', attr: {role: 'status'}, text: `Saved search “${args.saved}” is unavailable.`});
        return;
    }
    const live = () => current() && card.parentElement === root;
    const inScope = (row: MediaRow) => deps.canOpen?.(row.file) !== false;
    if (args.title || savedTitle) {
        const header = card.createDiv({cls: 'jui-card-header'});
        header.createDiv({cls: 'jui-card-heading'}).createEl('h4', {cls: 'jui-title', text: model.title});
        if (model.items.length || !pending) header.createSpan({cls: 'media-lens-count', text: pending ? model.count + ' so far' : model.count});
    } else if (pending && model.items.length) {
        card.createDiv({cls: 'media-lens-count', attr: {role: 'status'}, text: model.count + ' so far'});
    }
    // Only generated status sections adapt. Count all matches before pagination.
    const generated = isStockShelf(args);
    const tools=card.createDiv({cls:'media-lens-tools'});
    if(args.hubStatus !== undefined) mountCustomize(app,tools,'hub-shelf',key==='tv'?'tv-show':key,live);
    else mountCustomize(app,tools,'saved-search','library',live,()=>{
        const overrides:Record<string,string>={};
        if(args.layout!==undefined) overrides['saved-search.layout']=model.layout==='list'?'List':'Posters';
        if(args.limit!==undefined) overrides['saved-search.limit']=String(model.limit);
        if(args.sort!==undefined||args.direction!==undefined) overrides['saved-search.sort']='Embed order';
        return {overrides};
    });
    const compact = generated && model.items.length > 0 && model.items.length <= 2;
    const shelf = generated && model.items.length ? deps.shelf ?? {} : null;
    if (compact) card.addClass('library-hub-status-list');
    if (shelf) card.addClass('library-hub-stock', 'library-kit');
    const layout = compact ? 'list' : model.layout;
    const surface = shelf ? card.createDiv({cls: 'library-hub-shelf'}) : card;
    const box = surface.createDiv({cls: `media-lens-${layout}`});
    const detail = shelf && !compact ? surface.createDiv({cls: 'library-hub-detail', attr: {'aria-live': 'polite'}}) : null;
    if (!model.items.length) box.createDiv({cls: 'media-lens-empty', attr: {role: 'status'},
        text: pending ? `Indexing ${def.noun[1]}…` : `No ${def.noun[1]} match`});

    const show=(option:string)=>args.hubStatus!==undefined||widgetEnabled(app,'library','saved-search.'+option);
    // Generated collection rows have one secondary fact, the year. Keep
    // status and grade signals independent of this shelf preference.
    const year = args.hubStatus === undefined ? show('year') : widgetEnabled(app, key === 'tv' ? 'tv-show' : key, 'hub-shelf.details');
    const grade=show('grade'),status=show('status');
    const choices: Array<{row: MediaRow; control: HTMLButtonElement; available(): boolean; inspect(): void}> = [];
    const select = (index: number, focus = false) => {
        const next = choices[index];
        if (!next || !shelf || !next.available()) return;
        const old = choices[shelf.position ?? -1];
        if (old) {
            old.control.tabIndex = -1;
            old.control.setAttribute('aria-pressed', 'false');
        }
        next.control.tabIndex = 0;
        next.control.setAttribute('aria-pressed', 'true');
        shelf.position = index;
        shelf.selected = next.row.file;
        next.inspect();
        if (focus) next.control.focus();
    };
    const draw = (rows: MediaRow[]) => rows.forEach(row => {
        const fm = fmOf(row), path = row.file.path;
        const tile = shelf ? box.createDiv({cls: 'library-hub-tile'}) : box;
        const available = () => live() && !tile.hidden && inScope(row) && (!shelf ||
            (row.file.path === path && app.vault.getFileByPath(path) === row.file));
        const currentTarget = (target: HTMLElement) => available() && root.contains(target)
            && (!shelf || (target.checkVisibility?.() !== false && (!('rows' in deps) || deps.rows().some(item => item.file === row.file))));
        const bindTarget = (target: HTMLElement) => {
            target.addEventListener('mouseover', event => {if (!available()) event.stopImmediatePropagation();});
            cardPreview(app, target, path);
            attachFileMenu(app, target, () => currentTarget(target) ? row.file : null);
        };
        const open = (event: MouseEvent | KeyboardEvent) => {
            event.preventDefault();
            if (currentTarget(event.currentTarget as HTMLElement)) void app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(row.file);
        };
        const link = tile.createEl('a', {cls: 'media-lens-item', attr: {href: path, 'data-href': path}});
        bindTarget(link);
        link.addEventListener('click', open);
        const cover = link.createDiv({cls: 'media-lens-cover'});
        const src = lensWidgetCover(app, row, key === 'movie');
        if (src) {
            const image = cover.createEl('img', {attr: {src, alt: '', loading: 'lazy', decoding: 'async'}});
            image.addEventListener('error', () => {image.remove(); glyph(cover, def.icon);}, {once: true});
        }
        else glyph(cover, def.icon);

        const signals = posterSignals(fm, key), posters = layout === 'posters';
        const medium=eligibleStatusMedium(key,fm,row.file.path);
        if (!grade) signals.grade='';
        if (!status) {signals.word='';signals.done=false;}
        if (medium && signals.word) signals.word = mediaStatusLabel(app,medium,stringValue(fm.Status ?? ''),signals.word);
        if (posters) paintPosterSignals(cover, signals);
        const text = link.createDiv({cls: 'media-lens-text'});
        text.createDiv({cls: 'media-lens-title', text: row.title});
        const meta = text.createDiv({cls: 'media-lens-meta'});
        if (!posters) paintRowGlyphs(meta, signals);
        const rawStatus = stringValue(fm.Status ?? '');
        const details = [year?row.year:'', compact ? signals.word : posters||!status ? '' : medium ? mediaStatusLabel(app, medium, rawStatus, rawStatus) : rawStatus].filter(Boolean).join(' · ');
        meta.append(details);
        if (compact && signals.grade) {
            if (details) meta.append(' · ');
            meta.createSpan({cls: 'library-cover-grade', text: displayGrade(signals.grade)});
        }
        identify(link, 'title', row.file);
        if (!shelf) return;
        const identity = [row.title, row.year].filter(Boolean).join(', ');
        const quick = (parent: HTMLElement, full: boolean) => {
            if (!deps.quickSheet) return;
            const action = button(parent, {kind: full ? 'secondary' : 'quiet', label: full ? 'Quick actions…' : '',
                icon: full ? undefined : 'ellipsis', signal: new AbortController().signal,
                onClick: event => {
                    event.stopPropagation();
                    if (!currentTarget(action)) return;
                    deps.quickSheet?.(row.file);
                }});
            action.addClass(full ? 'library-hub-detail-quick' : 'library-hub-quick');
            identify(action, full ? 'detail-quick' : 'quick', row.file);
            action.setAttribute('aria-label', `Quick actions for ${identity}`);
        };
        quick(tile, false);
        if (!detail) return;
        const index = choices.length;
        const control = button(tile, {kind: 'quiet', label: '', signal: new AbortController().signal,
            onClick: event => {
                event.stopPropagation();
                if (control.checkVisibility?.() === false) return;
                if (event.metaKey || event.ctrlKey) open(event);
                else select(index);
            }});
        control.addClass('library-hub-choice');
        identify(control, 'inspect', row.file);
        control.tabIndex = -1;
        tile.insertBefore(control, link);
        control.setAttribute('aria-label', `Inspect ${identity}`);
        control.setAttribute('aria-pressed', 'false');
        bindTarget(control);
        control.addEventListener('dblclick', event => {
            if (!event.metaKey && !event.ctrlKey) open(event);
        });
        control.addEventListener('keydown', event => {
            if (event.key === 'Enter') {event.stopPropagation(); open(event); return;}
            if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
            const style = box.ownerDocument.defaultView?.getComputedStyle(box);
            const columns = style?.gridTemplateColumns?.split(' ').length || 1;
            const rtl = style?.direction === 'rtl' ? -1 : 1;
            const delta = new Map([['ArrowLeft', -rtl], ['ArrowRight', rtl], ['ArrowUp', -columns], ['ArrowDown', columns], [' ', 0]]);
            const step = delta.get(event.key);
            if (step === undefined) return;
            event.preventDefault();
            event.stopPropagation();
            select(index + step, true);
        });
        choices.push({row, control, available, inspect: () => {
            detail.empty();
            detail.scrollTop = 0;
            const title = detail.createEl('a', {cls: 'library-hub-title', text: row.title, attr: {href: path, 'data-href': path}});
            identify(title, 'detail-title', row.file);
            bindTarget(title);
            title.addEventListener('click', open);
            const summary = [year ? row.year : '', signals.word, signals.grade && displayGrade(signals.grade)].filter(Boolean).join(' · ');
            if (summary) detail.createDiv({cls: 'library-hub-summary', text: summary});
            const facts = shelfFacts(key, row);
            if (facts.length) {
                const list = detail.createDiv({cls: 'library-hub-facts'});
                for (const [label, value] of facts) {
                    list.createSpan({text: label});
                    list.createSpan({text: value});
                }
            }
            quick(detail, true);
        }});
    });
    const expanded = !!shelf?.expanded && model.items.length > model.limit;
    draw(expanded ? model.items : model.items.slice(0, model.limit));
    if (detail && shelf) {
        const match = choices.findIndex(item => item.row.file === shelf.selected && item.available());
        const nearby = Math.min(shelf.position ?? 0, choices.length - 1);
        select(match >= 0 ? match : choices[nearby]?.available() ? nearby : choices.findIndex(item => item.available()));
        if (!detail.childElementCount) detail.remove();
        box.scrollLeft = scroll;
    }
    if (model.items.length > model.limit) {
        let drawn = expanded;
        const more = seeAll(card, model.items.length, open => {
            if (open && !drawn) {draw(model.items.slice(model.limit)); drawn = true;}
            if (shelf) shelf.expanded = open;
            box.toggleClass('is-open', open);
            [...box.children].forEach((item, i) => {(item as HTMLElement).hidden = !open && i >= model.limit;});
            if (!open && (shelf?.position ?? 0) >= model.limit) select(model.limit - 1);
        });
        identify(more, 'more');
        if (expanded) {
            box.addClass('is-open');
            more.setAttribute('aria-expanded', 'true');
            more.setText('Show less');
        }
        if (pending) {
            const label = `See ${model.items.length} so far`;
            if (!expanded) more.setText(label);
            more.addEventListener('click', () => {if (more.getAttribute('aria-expanded') === 'false') more.setText(label);});
        }
        // A folder switch can precede the scheduled redraw. Stop the shared
        // button before it expands the old list or reads any deferred covers.
        more.addEventListener('click', event => {
            if (!live() || (more.getAttribute('aria-expanded') !== 'true' && !model.items.every(inScope))) event.stopImmediatePropagation();
        }, {capture: true});
        // Reuse the guarded disclosure. A reordered focused match may now
        // lie beyond the initial page even if the list used to fit.
        if (wasExpanded || (!shelf && restore?.file && !matches.title && model.items.some(row => row.file === restore.file))) more.click();
    }
    // Focus may already belong to another pane or to a sheet. Never carry a
    // Quick action to a neighbour, even when it occupies the old file's path.
    if (restore && live() && root.isConnected && root.ownerDocument.activeElement === root.ownerDocument.body) {
        if (!shelf && restore.file && deps.canOpen?.(restore.file) === false) return;
        const selection = shelf?.position === undefined ? undefined : choices[shelf.position]?.control;
        const target = [matches.exact, matches.title, selection]
            .find(el => el && card.contains(el) && el.checkVisibility?.() !== false);
        target?.focus({preventScroll: true});
    }
}
