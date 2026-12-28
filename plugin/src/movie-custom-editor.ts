import {DropdownComponent, Notice, Platform, ToggleComponent} from 'obsidian';
import type LibraryPlugin from './main';
import {MobileTaskModal, bindOwnedRoot} from './mobile-sheet';
import {button, type ButtonKind} from './kit/button';
import {segmented} from './kit/segmented';
import {displayDate, durationText} from './display-format';
import {DOCUMENT_KINDS, DocumentIssue} from './document-defaults';
import {blockLabels, parseTemplate, stockTemplate} from './document-template';
import {
    maxMovieFields, movieFieldId,
    type MovieCustomization, type MovieFactMode, type MovieField, type MovieFieldType, type MovieStatus, type MovieValues,
} from './movie-customization';
import {placedDocumentBlocks} from './document-blocks';
import {generatedMovieFacts} from './movie-widget-details';
import {titleNoteBody, type TitleFact} from './title-note-body-model';
import {gameBodyFacts} from './game-note-body-model';
import {tvSampleFacts} from './tv-note-body-model';
import {reviewHeadings} from './review-order';
import {titleTemplateFields} from './movie-template';
import {mediaFields, readMediaField, type MediaField} from './media-fields';
import {addTitleFacts, factIdentity, gameDetailLabels, gameFactId, generatedFactIdentity, selectedTitleFacts} from './title-widget-facts';
import {TITLE_KINDS, customizationDraft, defaultTitleProfile, moviePart, titleStatuses, validateTitleProfile,
    type CustomizationDraft, type TitleKind, type TitleProfile} from './media-customization';
import {widgetSpecs, widgetPreference, type WidgetScope, type WidgetSettings} from './widget-settings';
import {paintWidgetEditor, paintWidgetSample, type WidgetEditorState} from './widget-custom-editor';
import {parseMovieValue} from './movie-custom-properties';
import {mediaReviewContext, previewTitleCustomization, saveCustomizationDraft} from './media-custom-actions';

export type MovieArea = 'template' | 'status' | 'properties' | 'widgets';
// The Last Ferry is original, static sample artwork. Each editor owns its gradients and references.
// Reuse the same nodes as the preview changes. Neither the SVG nor its links read from a note.
let ferrySequence = 0;
function ferryArtwork(doc: Document) {
    const prefix = 'library-ferry-' + ++ferrySequence + '-';
    const draw = <K extends keyof SVGElementTagNameMap>(parent: SVGElement | null, tag: K, attrs: Record<string, string>) => {
        const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
        parent?.append(node);
        return node;
    };
    const banner = draw(null, 'svg', {class: 'mc-coast', viewBox: '0 0 480 120', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true'});
    const defs = draw(banner, 'defs', {});
    const sky = draw(defs, 'linearGradient', {id: prefix + 'sky', x2: '0', y2: '1'});
    draw(sky, 'stop', {'stop-color': '#789da4'});
    draw(sky, 'stop', {offset: '.6', 'stop-color': '#edbc94'});
    draw(sky, 'stop', {offset: '1', 'stop-color': '#ffca87'});
    const sea = draw(defs, 'linearGradient', {id: prefix + 'sea', x2: '0', y2: '1'});
    draw(sea, 'stop', {'stop-color': '#67989b'});
    draw(sea, 'stop', {offset: '1', 'stop-color': '#143f50'});
    const coast = draw(defs, 'g', {id: prefix + 'coast'});
    draw(coast, 'path', {fill: 'url(#' + prefix + 'sky)', d: 'M0 0h480v90H0z'});
    draw(coast, 'circle', {cx: '330', cy: '54', r: '25', fill: '#fff1be'});
    draw(coast, 'path', {fill: '#a48c80', d: 'm0 51 74 8 49-14 40 9 34-10 74 21 34-3 28 4 56-14 45 3 46-9v44H0'});
    draw(coast, 'path', {fill: '#607b7e', d: 'm0 26 59 6 76 22 29 2 18 7 41-5 37 11 26 3 40-1 44-7 49-19 61-12v57H0'});
    draw(coast, 'path', {fill: '#254953', d: 'M0 37 78 53 112 65 175 70 198 76 0 85M480 41 450 50 417 66 378 71 360 78 480 83'});
    draw(coast, 'path', {fill: 'url(#' + prefix + 'sea)', d: 'M0 76h480v44H0z'});
    draw(coast, 'path', {fill: '#ffe29d', opacity: '.72', d: 'M302 76h54l-20 2 16 1-37 1 14 2-33 1 46 1-19 2 33 1-52 1 42 2-32 3 24 1-42 2 55 1-32 1 17 2-19 2 36 2-47 1 28 2-17 2 21 1-18 2 23 1-33 3 54 4h-73l16-5-10-4 9-3-20-4 27-4-16-6 17-4-28-2 27-4-12-2 10-3z'});
    draw(coast, 'path', {stroke: '#cee0d8', opacity: '.55', d: 'M0 81h90m35 0h46m29 4h63m-151 5h82m-49 4h67m-175 6h82m-2 12h61m-11-7h37m111 7h53m7-26h25m2 9h79m-61 5h25m-67 9h42m-53-30h56'});
    draw(coast, 'path', {fill: '#f0d6aa', d: 'm219 93-97 4 94-1 14-3z'});
    draw(coast, 'path', {fill: '#102e39', d: 'M210 86h83l-11 9h-62z'});
    draw(coast, 'path', {fill: '#f7e4c5', d: 'M216 85V75h23v-7h31v7h12v10z'});
    draw(coast, 'path', {fill: '#163844', d: 'M213 74h72v3h-72zm24-7h36v3h-36zm10-10h2v10h-2zm-22 10h7v7h-7z'});
    draw(coast, 'path', {stroke: '#183b45', 'stroke-width': '4', 'stroke-dasharray': '5 3', d: 'M219 81h60m-37-9h25'});
    draw(coast, 'path', {stroke: '#193d46', fill: 'none', 'stroke-width': '1.5', d: 'M211 31q6-1 9 4 3-5 9-5m-45-9q4 0 6 3 1-3 5-3m47 1q4 0 6 3 1-3 5-3'});
    draw(banner, 'use', {href: '#' + prefix + 'coast'});
    const poster = draw(null, 'svg', {viewBox: '0 0 90 132', class: 'mc-poster', 'aria-hidden': 'true'});
    draw(poster, 'rect', {width: '90', height: '132', fill: '#143b48'});
    const inset = draw(poster, 'svg', {y: '48', width: '90', height: '84', viewBox: '211 0 128 120', preserveAspectRatio: 'xMidYMid slice'});
    draw(inset, 'use', {href: '#' + prefix + 'coast'});
    const letters = draw(poster, 'g', {fill: '#ffe3ae', 'font-family': 'Georgia,serif', 'text-anchor': 'middle'});
    draw(letters, 'text', {x: '45', y: '18', 'font-size': '8', 'letter-spacing': '2'}).textContent = 'The last';
    draw(letters, 'text', {x: '45', y: '38', 'font-size': '21'}).textContent = 'Ferry';
    return {banner, poster};
}

const areas: [MovieArea, string, string][] = [
    ['template', 'Template', 'file-text'], ['status', 'Status names', 'tag'],
    ['properties', 'Properties', 'table-properties'], ['widgets', 'Widget controls', 'sliders-horizontal'],
];
const statuses: [MovieStatus, string][] = [
    ['Queue', 'Watch soon · For example, Up next'], ['Backlog', 'Save for later · For example, Someday'],
    ['Index', 'Keep for reference · For example, Catalogue'], ['Completed', 'Already seen · For example, Watched'],
];
type Widget = keyof MovieCustomization['widgets'];
const factModes: Record<MovieFactMode, string> = {default: 'Default', show: 'Show', hide: 'Hide'};
const widgets: [Widget, string][] = [
    ['stills', 'Stills'], ['playlist', 'Playlist'], ['director', 'Director'], ['runtime', 'Runtime'],
    ['release', 'Release date'], ['genres', 'Genres'],
];
const types: Record<MovieFieldType, string> = {
    text: 'Text', number: 'Number', date: 'Date', checkbox: 'Checkbox', list: 'List',
};
const placements = (kind: TitleKind): Record<string,string> => ({...blockLabels(kind), readwise: 'Highlights'});
const nameOf = (kind: TitleKind) => DOCUMENT_KINDS[kind];
const isTV = (kind: TitleKind) => kind.startsWith('tv-');
const scenarios = {typical: 'Typical', sparse: 'Few details', completed: 'Completed'};
type Scenario = keyof typeof scenarios;
const newState = () => ({
    cursor: {start: 0, end: 0, scroll: 0}, scenario: 'typical' as Scenario,
    query: '', insertQuery: '', changed: false, expanded: '', personal: false,
    widget: {} as WidgetEditorState,
});
const issueText = (error: unknown, fallback: string) => error instanceof DocumentIssue ? error.message : fallback;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const areaValue = (config: TitleProfile, area: MovieArea) => {
    switch (area) {
        case 'template': return [config.after, config.template];
        case 'status': return config.labels;
        case 'properties': return [config.facts, config.fields];
        case 'widgets': return config.widgets;
    }
};

// Read only the two-column table emitted by the fictional title writers. Fenced
// examples inside the user's writing must not be interpreted as Details.
function sampleDetailsTable(content: string) {
    const heading = reviewHeadings(content, false).find(h => h.title === 'Details');
    if (!heading) return [];
    const lines = content.slice(heading.after, heading.end).trimStart().split(/\r?\n/u);
    if (lines[0] !== '| Property | Value |' || lines[1] !== '| --- | --- |') return [];
    const rows: {label: string; value: string}[] = [];
    for (const line of lines.slice(2)) {
        const row = /^\| ([^|]+) \| ([^|]+) \|$/u.exec(line);
        if (!row) break;
        rows.push({label: row[1], value: row[2]});
    }
    return rows;
}

function changes(before: TitleProfile, next: TitleProfile) {
    const shown: string[] = [], written: string[] = [];
    const place = placements(next.kind);
    const labels = new Map(mediaFields(next.kind).map(f => [f.id, f.label]));
    const names = (ids: string[]) => ids.map(id => labels.get(id) ?? id).join(', ') || 'Default';
    if (!same(before.facts, next.facts)) shown.push('Details · ' + names(before.facts) + ' → ' + names(next.facts));
    for (const key of isTV(next.kind) && next.kind !== 'tv-show' ? [] : titleStatuses(next.kind)) {
        const old = before.labels[key];
        if (old !== next.labels[key]) shown.push((isTV(next.kind) ? 'TV shows, TV seasons and TV episodes · ' : '') + (key === old ? '' : key + ' · ') + old + ' → ' + next.labels[key]);
    }
    for (const [key, title] of widgets) {
        if (next.widgets[key] === before.widgets[key]) continue;
        if (key === 'director' || key === 'runtime') {
            shown.push(title + ' in Details · ' + factModes[before.widgets[key]] + ' → ' + factModes[next.widgets[key]]);
            continue;
        }
        const where = key === 'stills' || key === 'playlist' ? 'Movie header' : 'Details';
        shown.push((next.widgets[key] ? 'Show ' : 'Hide ') + title + ' in ' + where);
    }
    if (!same(areaValue(before, 'template'), areaValue(next, 'template'))) {
        const writing = (p: TitleProfile) => 'After ' + place[p.after] + '\n' + (p.template || 'No custom writing');
        written.push(writing(before) + '\n→ ' + writing(next));
    }
    for (const field of before.fields) {
        if (next.fields.some(f => f.id === field.id)) continue;
        written.push('Stop adding ' + field.key + '. Existing values stay in your notes.');
        if (field.show) shown.push('Hide ' + field.key + ' in Details');
    }
    for (const field of next.fields) {
        const old = before.fields.find(f => f.id === field.id);
        if (same(old, field)) continue;
        if (old?.key !== field.key || old.type !== field.type || old.ask !== field.ask) {
            const name = old && old.key !== field.key ? old.key + ' → ' + field.key : field.key;
            written.push(name + ' · ' + types[field.type] + (field.ask ? ' · Ask on Add' : ' · Skip on Add'));
        }
        if (old && old.key !== field.key) shown.push('Read ' + field.key + ' instead of ' + old.key + '. Old values are not moved.');
        if (old && old.type !== field.type) shown.push('Read ' + field.key + ' as ' + types[field.type] + '. Existing values are not converted.');
        if (!!old?.show !== field.show) shown.push((field.show ? 'Show ' : 'Hide ') + field.key + ' in Details');
    }
    if (!written.length && !shown.length && !same(before.fields, next.fields)) {
        written.push('Change the order of personal properties');
    }
    return {shown, written};
}

function widgetChanges(before: WidgetSettings, next: WidgetSettings) {
    const rows: string[] = [];
    for (const scope of new Set([...Object.keys(before), ...Object.keys(next)] as WidgetScope[])) {
        const left = before[scope], right = next[scope];
        for (const key of new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})])) {
            if (left?.[key] === right?.[key]) continue;
            const [id, option] = key.split('.');
            const spec = widgetSpecs.find(s => s.id === id);
            const item = spec?.options.find(o => o.id === option);
            const display = (settings: WidgetSettings) => {
                const {value, source} = widgetPreference(settings, scope, key);
                const text = typeof value === 'boolean' ? value ? 'On' : 'Off' : item?.choices?.[value] ?? value;
                return source === scope ? text : text + (source === 'default' ? ' (default)' : ' (shared)');
            };
            const location = scope === 'all' ? 'Shared' : scope === 'library' ? 'Library' : scope === 'playlist' ? 'Playlist' : nameOf(scope);
            rows.push([location, spec?.label ?? id, item?.label ?? option, display(before) + ' → ' + display(next)].join(' · '));
        }
    }
    return rows;
}

// Keep one per-plugin cleanup. Closed sheets and their drafts leave the set immediately.
const sessions = new WeakMap<LibraryPlugin, Set<MovieEditor>>();
export function openMovieCustomization(plugin: LibraryPlugin, area: MovieArea, invoker?: HTMLElement | null,
    initialKind: TitleKind = 'movie', widgetId?: string): void {
    if (plugin.disposed) return;
    let saved: CustomizationDraft;
    try {
        saved = customizationDraft(plugin.app);
        for (const kind of TITLE_KINDS) validateTitleProfile(saved.profiles[kind]);
    } catch (error) {
        new Notice(issueText(error, 'Could not read Library settings. Check your saved settings before editing.'));
        return;
    }
    if (!sessions.has(plugin)) {
        const open = new Set<MovieEditor>();
        sessions.set(plugin, open);
        plugin.register(() => {
            for (const modal of open) modal.dispose();
            open.clear();
            sessions.delete(plugin);
        });
    }
    const modal = new MovieEditor(plugin, area, saved, initialKind, invoker, widgetId);
    sessions.get(plugin)!.add(modal);
    modal.open();
}

class MovieEditor extends MobileTaskModal {
    private draftSet: CustomizationDraft;
    private readonly states = new Map<TitleKind, ReturnType<typeof newState>>();
    private get state() {
        if (!this.states.has(this.kind)) this.states.set(this.kind, newState());
        return this.states.get(this.kind)!;
    }
    private get draft() {return this.draftSet.profiles[this.kind];}
    private get location() {return this.kind + ':' + this.area;}
    private navigate!: (kind: TitleKind, area: MovieArea, focus?: string) => void;
    private insertWriting?: (expression: string) => void;
    private readonly defaultHints = new Map<HTMLElement, string>();
    private nativeLabels = new Set<string>();
    private readonly examples = new Map<string, HTMLElement>();
    private last?: {value: CustomizationDraft; context: string};
    private undoIssue = '';
    private reviewed?: {value: CustomizationDraft; context: string};
    // A new property must never inherit a removed property's template tokens.
    private readonly retiredIds = new Set<string>();
    private previewTimer?: number;
    private narrow?: MediaQueryList;
    private readonly samples = new Map<string, string>();
    private readonly lifetime = new AbortController();
    private controls = new AbortController();
    private screen = new AbortController();
    private release?: () => void;
    private ended = false;
    private working = false;
    private pending = '';
    private page: 'edit' | 'review' | 'discard' | 'confirm' = 'edit';
    private returnControl?: HTMLButtonElement;
    private previewMode: 'note' | 'markdown' = 'note';
    private readonly positions = new Map<string, number>();
    private workspace!: HTMLElement;
    private editor!: HTMLElement;
    private sample!: HTMLElement;
    private artwork?: ReturnType<typeof ferryArtwork>;
    private footer!: HTMLElement;
    private issue!: HTMLElement;
    private status!: HTMLElement;
    private confirmation!: HTMLElement;
    private review!: HTMLButtonElement;
    private undo!: HTMLButtonElement;
    private restore!: HTMLButtonElement;
    private switchView!: (value: 'edit' | 'preview') => void;
    private readonly rail = new Map<MovieArea, HTMLButtonElement>();

    constructor(private readonly plugin: LibraryPlugin, private area: MovieArea, private saved: CustomizationDraft,
        private kind: TitleKind, invoker?: HTMLElement | null, widgetId?: string) {
        super(plugin.app);
        this.draftSet = structuredClone(saved);
        if (widgetId) this.state.widget.selected = widgetId;
        // Keep the opening section even when the user visits another area or Settings repaints.
        const identity = 'customize-movie-' + area;
        const settings = invoker?.dataset.fdControl === identity ? invoker.ownerDocument : null;
        this.resolveInvoker = () => invoker?.isConnected ? invoker
            : settings?.querySelector<HTMLButtonElement>('button[data-fd-control="' + identity + '"]') ?? null;
    }

    private get dirty() {
        return !!this.pending.trim() || TITLE_KINDS.some(kind => {
            const a = this.saved.profiles[kind], b = this.draftSet.profiles[kind];
            return a.template !== b.template || a.after !== b.after || !same(a.labels,b.labels)
                || !same(a.fields,b.fields) || !same(a.widgets,b.widgets) || !same(a.facts,b.facts);
        }) || widgetChanges(this.saved.options, this.draftSet.options).length > 0;
    }
    private get alive() {return !this.ended && !this.plugin.disposed;}

    onOpen() {
        this.modalEl.classList.add('library-movie-editor', 'library-kit');
        this.release = bindOwnedRoot(this.app, this.modalEl);
        const heading = 'Customize Library';
        this.setTitle(heading);
        const signal = this.lifetime.signal;
        this.workspace = this.contentEl.createDiv({cls: 'mc-workspace'});
        const nav = this.workspace.createEl('nav', {cls: 'mc-nav', attr: {'aria-label': heading}});
        const tools = this.workspace.createDiv({cls: 'mc-phone'});
        const target = (parent: HTMLElement, key: string, name: string) => {
            const el = parent.createEl('select', {cls: 'dropdown', attr: {'aria-label': name}});
            el.dataset.fdControl = key;
            return el;
        };
        const desktop = target(nav, 'kind', 'Note type');
        const phone = target(tools, 'phone-kind', 'Note type');
        const picker = target(tools, 'section', 'Section');
        const compact = target(tools, 'destination', 'Note type and section');
        for (const kind of TITLE_KINDS) {
            for (const el of [phone, desktop]) el.createEl('option', {attr: {value: kind}, text: nameOf(kind)});
            const group = compact.createEl('optgroup', {attr: {label: nameOf(kind)}});
            for (const [key, title] of areas) group.createEl('option', {attr: {value: kind + ':' + key}, text: nameOf(kind) + ' · ' + title});
        }
        for (const [key, title, glyph] of areas) {
            picker.createEl('option', {attr: {value: key}, text: title});
            this.rail.set(key, button(nav, {label: title, kind: 'quiet', identity: 'area-' + key, icon: glyph,
                signal, onClick: () => this.navigate(this.kind, key)}));
        }
        for (const el of [phone, desktop]) el.addEventListener('change', () => this.navigate(el.value as TitleKind, this.area), {signal});
        picker.addEventListener('change', () => this.navigate(this.kind, picker.value as MovieArea), {signal});
        compact.addEventListener('change', () => {
            const [kind, section] = compact.value.split(':');
            this.navigate(kind as TitleKind, section as MovieArea);
        }, {signal});
        const views = segmented<'edit' | 'preview'>(tools, {
            options: [{value: 'edit', label: 'Edit'}, {value: 'preview', label: 'Preview'}],
            value: 'edit', name: 'Workspace', signal, fill: true, identity: 'view',
            onChange: mode => this.switchView(mode),
        });
        this.switchView = mode => {
            views.set(mode);
            this.workspace.dataset.mode = mode;
            if (mode === 'preview') this.refresh();
        };
        this.switchView('edit');
        this.editor = this.workspace.createDiv({cls: 'mc-editor'});
        const pane = this.workspace.createEl('aside', {cls: 'mc-preview'});
        const bar = pane.createDiv({cls: 'mc-between'});
        const example = target(bar, 'scenario', 'Sample note');
        for (const [value, text] of Object.entries(scenarios)) example.createEl('option', {attr: {value}, text});
        example.addEventListener('change', () => {
            this.state.scenario = example.value as Scenario;
            this.refresh();
        }, {signal});
        this.navigate = (kind, area, focus) => {
            if (!this.alive || this.working || this.page !== 'edit') return;
            if (this.restore) {
                this.positions.set(this.location, this.editor.scrollTop);
                const writing = this.editor.querySelector('textarea');
                if (writing && this.area === 'template') {
                    this.state.cursor = {start: writing.selectionStart, end: writing.selectionEnd, scroll: writing.scrollTop};
                }
                const personal = this.editor.querySelector<HTMLDetailsElement>('.mc-personal');
                if (personal) this.state.personal = personal.open;
            }
            this.kind = kind;
            this.area = area;
            phone.value = desktop.value = kind;
            compact.value = this.location;
            picker.value = area;
            example.value = this.state.scenario;
            this.switchView('edit');
            this.paintArea(focus);
        };
        segmented<'note' | 'markdown'>(bar, {
            options: [{value: 'note', label: 'Note'}, {value: 'markdown', label: 'Markdown'}],
            name: 'Preview format', value: 'note', signal, identity: 'format',
            onChange: mode => {this.previewMode = mode; this.refresh();},
        });
        this.sample = pane.createDiv({cls: 'mc-sample'});
        this.confirmation = this.contentEl.createDiv({cls: 'mc-confirm'});
        this.issue = this.contentEl.createDiv({cls: 'mc-issue', attr: {role: 'alert', tabindex: '-1'}});
        this.footer = this.contentEl.createDiv({cls: 'modal-button-container mc-footer'});
        // Match the single-pane layout in movie-custom-editor.css, including popouts.
        this.narrow = this.workspace.ownerDocument.defaultView?.matchMedia?.('(max-width: 880px)');
        this.narrow?.addEventListener('change', () => {
            if (!this.narrow?.matches) this.refresh();
        }, {signal});
        this.showPage('edit');
        this.navigate(this.kind, this.area, this.state.widget.selected ? 'widget-' + this.state.widget.selected : undefined);
    }

    dispose() {this.ended = true; super.dispose();}

    close() {
        if (this.alive && this.working) return;
        if (this.alive && (this.page === 'review' || this.page === 'confirm')) {
            this.showPage('edit');
            return;
        }
        if (this.alive && this.page === 'edit' && this.workspace?.dataset.mode === 'edit') {
            const insert = this.editor.querySelector<HTMLButtonElement>('[data-fd-control="insert"][aria-expanded=true]');
            if (insert) {
                insert.click();
                insert.focus();
                return;
            }
        }
        if (this.alive && this.dirty) {
            this.showPage(this.page === 'discard' ? 'edit' : 'discard');
            return;
        }
        this.ended = true;
        super.close();
    }

    onClose() {
        this.ended = true;
        this.cancelPreview();
        this.lifetime.abort();
        this.controls.abort();
        this.screen.abort();
        this.release?.();
        sessions.get(this.plugin)?.delete(this);
        this.contentEl.empty();
        if (!Platform.isMobile && !this.plugin.disposed) this.resolveInvoker?.()?.focus({preventScroll: true});
    }

    private action(parent: HTMLElement, kind: ButtonKind, label: string, identity: string, fn: () => void, signal = this.controls.signal) {
        return button(parent, {kind, label, identity, signal, onClick: () => {if (this.alive && !this.working) fn();}});
    }

    private hint(parent: HTMLElement, text: string) {parent.createEl('p', {cls: 'mc-hint', text});}

    private input(parent: HTMLElement, title: string, key: string, value: string, change: (value: string) => void) {
        const label = parent.createEl('label', {text: title, cls: 'mc-field'});
        const input = label.createEl('input', {type: 'text'});
        input.value = value;
        input.dataset.fdControl = key;
        input.addEventListener('input', () => {change(input.value); this.refresh(input);}, {signal: this.controls.signal});
        return input;
    }

    private select(parent: HTMLElement, title: string, key: string, options: Record<string, string>, value: string, change: (value: string) => void, refresh = true) {
        const label = parent.createEl('label', {text: title, cls: 'mc-field'});
        const select = label.createEl('select', {cls: 'dropdown'});
        select.dataset.fdControl = key;
        for (const [id, text] of Object.entries(options)) select.createEl('option', {text, attr: {value: id}});
        select.value = value;
        select.addEventListener('change', () => {change(select.value); if (refresh && select.isConnected) this.refresh();}, {signal: this.controls.signal});
        return select;
    }

    private toggle(parent: HTMLElement, title: string, key: string, value: boolean, change: (value: boolean) => void) {
        const row = parent.createDiv({cls: 'mc-between mc-switch'});
        row.createSpan({text: title});
        const {signal} = this.controls;
        const toggle = new ToggleComponent(row).setValue(value);
        const el = toggle.toggleEl;
        el.dataset.fdControl = key;
        const checkbox = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
        const control = checkbox ?? el;
        if (checkbox) {
            // Obsidian 1.16 draws the switch on its label. Let only the real input
            // expose the name and state, retaining the host's pointer/Space handling.
            el.tabIndex = -1;
            el.removeAttribute('role');
            el.removeAttribute('aria-checked');
            el.removeAttribute('aria-label');
        }
        control.tabIndex = 0;
        control.setAttribute('role', 'switch');
        const sync = () => {
            if (checkbox) checkbox.checked = value;
            else el.setAttribute('aria-checked', String(value));
        };
        sync();
        toggle.onChange(next => {
            if (signal.aborted || !this.alive || this.working || this.page !== 'edit') return;
            value = next;
            sync();
            // Checkbox activation can restore its pre-click state after the host callback.
            if (checkbox) queueMicrotask(() => {if (!signal.aborted) sync();});
            change(next);
            this.refresh();
        });
        const name = (property?: string) => {
            control.setAttribute('aria-label', property ? title + ' · ' + property : title);
        };
        name();
        return name;
    }

    private paintArea(focus?: string) {
        this.insertWriting = undefined;
        this.examples.clear();
        this.defaultHints.clear();
        this.nativeLabels.clear();
        this.controls.abort();
        this.controls = new AbortController();
        this.editor.empty();
        for (const [area, item] of this.rail) item.setAttr('aria-pressed', String(area === this.area));
        this.editor.createEl('h2', {text: areas.find(([key]) => key === this.area)![1]});
        switch (this.area) {
            case 'template': this.template(); break;
            case 'status':
                this.hint(this.editor, isTV(this.kind)
                    ? 'Names are shared by TV shows, TV seasons and TV episodes. Each note keeps its own stored status.'
                    : 'Change names in Library. Notes and searches keep their stored values.');
                for (const key of titleStatuses(this.kind)) {
                    this.input(this.editor, 'Name in Library · ' + key, 'label-' + key,
                        this.draft.labels[key], value => {this.draft.labels[key] = value;});
                    const meaning = this.kind === 'movie' ? statuses.find(([id]) => id === key)?.[1]
                        : key === 'Completed' ? 'Finished' : key === 'Wishlist' ? 'Wanted, not yet owned'
                        : ({Queue:'Up next', Backlog:'Later', Index:'Keep for reference'} as Record<string,string>)[key] ?? 'Currently active';
                    this.hint(this.editor, 'Saved in the note · ' + key + ' · ' + meaning);
                }
                break;
            case 'properties': this.properties(); break;
            case 'widgets':
                if (this.kind === 'movie') this.widgets();
                else {
                    const hint = this.plugin.settings.plainMarkdown ? 'Plain view hides headers and widgets.' : this.detailsHint();
                    if (hint) this.hint(this.editor, hint);
                }
                break;
        }
        const reset = this.editor.createDiv({cls: 'mc-reset'});
        const movieWidgets = this.area === 'widgets';
        reset.hidden = movieWidgets && this.kind !== 'movie';
        this.restore = this.action(reset, 'secondary', movieWidgets ? 'Reset Movie header and Details' : 'Restore default', 'restore', () => {
            const title = areas.find(([key]) => key === this.area)![1];
            const warning = {
                template: 'This clears your draft writing and resets its placement.',
                properties: 'This resets added Details rows.' + (this.kind === 'movie'
                    ? ' This removes every personal property, pending key and sample answer from this draft.' : ''),
                widgets: 'Only the Movie header shortcuts and four built-in Details choices will reset.',
                status: isTV(this.kind) ? 'This resets shared names for TV shows, TV seasons and TV episodes.' : 'This resets display names for this type.',
            }[this.area];
            this.confirmDraftChange(this.restore, 'Restore defaults for ' + nameOf(this.kind) + ' · ' + title + '?', warning, 'Restore default', () => {
                const defaults = defaultTitleProfile(this.kind);
                switch (this.area) {
                    case 'template': this.draft.template = defaults.template; this.draft.after = defaults.after; break;
                    case 'status': Object.assign(this.draft.labels, defaults.labels); break;
                    case 'properties':
                        for (const field of this.draft.fields) this.retiredIds.add(field.id);
                        this.draft.fields = defaults.fields;
                        this.draft.facts = [];
                        if (this.kind === 'movie') {
                            this.samples.clear();
                            this.pending = '';
                        }
                        break;
                    case 'widgets': this.draft.widgets = defaults.widgets; break;
                }
                this.paintArea();
                this.status.textContent = 'Default applied to draft';
                this.editor.querySelector<HTMLElement>('input:not(:disabled), textarea, select')?.focus();
            });
        });
        if (movieWidgets) paintWidgetEditor(this.editor, this.kind, this.draftSet.options, this.state.widget, this.controls.signal,
            () => this.refresh(), this.toggle.bind(this), this.confirmDraftChange.bind(this));
        this.refresh();
        this.editor.scrollTop = this.positions.get(this.location) ?? 0;
        if (focus) {
            const target = [...this.editor.querySelectorAll<HTMLElement>('[data-fd-control]')].find(el => el.dataset.fdControl === focus);
            (target?.querySelector<HTMLElement>('input') ?? target)?.focus();
        }
    }

    private template() {
        const kind = this.kind, place = placements(kind);
        this.hint(this.editor, kind === 'tv-episode' ? 'Add writing to an existing episode only after reviewing that note.'
            : 'Add Markdown to new ' + nameOf(kind) + ' notes. Arrange keeps its own writing unchanged.');
        const order: Record<string, string> = {};
        try {
            const body = this.plugin.settings.documentTemplates?.[kind]?.body ?? stockTemplate(kind);
            for (const {id, hidden} of parseTemplate(kind, body)) if (id && !hidden && id !== 'quick-note') order[id] = place[id];
        } catch {
            this.hint(this.editor, 'Check this layout in Note templates → Arrange before saving.');
        }
        if (!Object.hasOwn(order, this.draft.after)) order[this.draft.after] = (place[this.draft.after] || 'Section') + ' (missing)';
        this.select(this.editor, 'Place after', 'after', order, this.draft.after, value => {this.draft.after = value;});
        const signal = this.controls.signal;
        const state = this.state;
        const row = this.editor.createDiv({cls: 'mc-between mc-writing-label'});
        row.createSpan({text: 'Writing'});
        const picker = this.editor.createDiv({cls: 'mc-picker'});
        picker.hidden = true;
        const example = kind === 'movie' ? '## Friday night\nWho picked {{ title }}?' : kind === 'book'
            ? 'What did {{ author | first }} leave unsaid?' : 'What stood out in {{ title }}?';
        const writing = this.editor.createEl('textarea', {attr: {'aria-label': 'Writing', placeholder: example}});
        writing.dataset.fdControl = 'writing';
        writing.value = this.draft.template;
        writing.setSelectionRange(state.cursor.start, state.cursor.end);
        writing.scrollTop = state.cursor.scroll;
        const remember = () => {state.cursor = {start: writing.selectionStart, end: writing.selectionEnd, scroll: writing.scrollTop};};
        for (const event of ['select', 'blur', 'scroll', 'keyup', 'click']) writing.addEventListener(event, remember, {signal});
        const changed = (typing: boolean) => {
            remember();
            this.draft.template = writing.value;
            starter.hidden = !!writing.value;
            this.refresh(typing ? writing : undefined);
        };
        writing.addEventListener('input', () => changed(true), {signal});
        const insert = this.action(row, 'link', 'Insert field…', 'insert', () => {
            picker.hidden = !picker.hidden;
            insert.setAttr('aria-expanded', String(!picker.hidden));
            if (!picker.hidden) search.focus();
        });
        insert.setAttr('aria-expanded', 'false');
        const add = (text: string) => {
            picker.hidden = true;
            insert.setAttr('aria-expanded', 'false');
            writing.setRangeText(text, writing.selectionStart, writing.selectionEnd, 'end');
            writing.focus();
            changed(false);
        };
        this.insertWriting = add;
        const fields = titleTemplateFields(this.draft);
        const catalog = new Map(mediaFields(kind).map(f => [f.id, f]));
        const search = this.search(picker, 'insert-search', state.insertQuery, text => {
            state.insertQuery = text;
            filter();
        });
        const rows = fields.map(field => {
            const item = this.action(picker, 'quiet', field.label, 'insert-' + field.id, () => add('{{ ' + field.id + ' }}'));
            const sample = item.createSpan({cls: 'mc-hint', text: field.example});
            if (catalog.has(field.id)) this.examples.set(field.id, sample);
            const info = catalog.get(field.id);
            return {item, terms: [field.id, field.label, info?.key, info?.source, ...(info?.aliases ?? [])].join(' ').toLowerCase()};
        });
        const filter = () => {
            for (const {item, terms} of rows) item.hidden = !terms.includes(search.value.trim().toLowerCase());
        };
        filter();
        const starter = this.action(this.editor, 'link', kind === 'movie' ? 'Try Friday night' : 'Try an example', 'starter', () => add(example));
        starter.hidden = !!writing.value;
        this.hint(this.editor, 'Fields become text when writing is added. Put an optional passage between these lines to skip it when the field is blank.');
        const key = this.draft.fields[0]?.id;
        const token = key ? 'field.' + key : kind === 'movie' ? 'director' : 'title';
        this.editor.createEl('pre', {text: '{{#if ' + token + '}}\n' + (key ? this.draft.fields[0].key : kind === 'movie' ? 'Director' : 'Title') +
            ' {{ ' + token + ' }}.\n{{/if}}'});
        this.hint(this.editor, 'Arrange title and index layouts in Settings → Library → Note templates → Arrange…');
    }

    private search(parent: HTMLElement, id: string, value: string, change: (value: string) => void) {
        const input = parent.createEl('input', {type: 'text', attr: {placeholder: 'Search properties', 'aria-label': 'Search properties'}});
        input.dataset.fdControl = id;
        input.value = value;
        input.addEventListener('input', () => change(input.value), {signal: this.controls.signal});
        return input;
    }

    private properties() {
        const state = this.state, profile = this.draft, {facts} = profile;
        const catalog = mediaFields(this.kind);
        const owned: Record<string, string> = this.kind === 'movie'
            ? {director:'director', runtime:'runtime', genres:'genres', release_date:'release'} : {};
        const isChanged = (id: string) => {
            const key = owned[id] as Widget | undefined;
            return key ? profile.widgets[key] !== defaultTitleProfile('movie').widgets[key] : facts.includes(id);
        };
        this.editor.createEl('h3', {text: 'Library properties'});
        this.hint(this.editor, 'Reuse values already in ' + nameOf(this.kind) + ' notes. Use Log or Update info to change a managed value.');
        const search = this.search(this.editor, 'property-search', state.query, query => {
            state.query = query;
            filter();
        });
        if (this.kind === 'movie') this.action(this.editor, 'link', 'My properties', 'open-personal', () => {
            const section = this.editor.querySelector<HTMLDetailsElement>('.mc-personal')!;
            state.personal = section.open = true;
            (section.querySelector<HTMLElement>('[data-fd-control="new-key"]:enabled') ?? section.querySelector('summary'))?.focus();
        });
        const changed = this.action(this.editor, 'quiet', 'Changed only', 'changed-only', () => {
            state.changed = !state.changed;
            filter();
        });
        const order = this.editor.createDiv({cls: 'mc-order'});
        const paintOrder = () => {
            order.empty();
            if (!facts.length) return;
            order.createEl('h3', {text: 'Selected properties'});
            facts.forEach((id, index) => {
                const row = order.createDiv({cls: 'mc-between'});
                const label = catalog.find(f => f.id === id)!.label;
                row.createSpan({text: label});
                const actions = row.createDiv({cls: 'mc-actions'});
                for (const [key, text, offset] of [['up','Up',-1],['down','Down',1],['remove-fact','Remove',0]] as const) {
                    const destination = index + offset;
                    const move = this.action(actions, 'quiet', text, key + '-' + id, () => {
                        facts.splice(index, 1);
                        if (offset) facts.splice(destination, 0, id);
                        const focus = offset ? ((destination === 0 ? 'down' : destination === facts.length - 1 ? 'up' : key) + '-' + id)
                            : !state.changed ? 'property-' + id : 'changed-only';
                        this.navigate(this.kind, 'properties', focus);
                    });
                    move.disabled = destination < 0 || destination >= facts.length;
                    move.setAttr('aria-label', offset ? 'Move ' + label + ' ' + key : 'Remove ' + label + ' from Details');
                }
            });
        };
        paintOrder();
        const results = this.editor.createDiv({cls: 'mc-catalog'});
        const rows = catalog.map(field => {
            const {id, label, example, source, key, aliases} = field;
            const row = results.createDiv();
            const button = this.action(row, 'quiet', label, 'property-' + id, () => {
                state.expanded = state.expanded === id ? '' : id;
                for (const item of rows) item.sync();
            });
            const caption = button.createSpan({cls: 'mc-hint', text: source + ' · '});
            this.examples.set(id, caption.createSpan({text: example || 'No value in this example'}));
            const body = row.createDiv({cls: 'mc-property'});
            const sync = () => {
                body.hidden = state.expanded !== id;
                button.setAttr('aria-expanded', String(!body.hidden));
                if (body.hidden || body.childElementCount) return;
                this.property(body, field, owned[id], value => {
                    if (value) facts.push(id);
                    else facts.splice(facts.indexOf(id), 1);
                    paintOrder();
                    filter();
                    if (row.hidden) changed.focus();
                });
            };
            sync();
            const terms = [label, key, id, source, ...aliases, field.details || owned[id] ? 'Details' : '', 'writing', nameOf(this.kind)].join(' ').toLowerCase();
            return {id, row, sync, terms};
        });
        const empty = results.createEl('p', {cls:'mc-hint', text:'No matching properties.'});
        const filter = () => {
            changed.setAttr('aria-pressed', String(state.changed));
            const words = search.value.trim().toLowerCase().replace('favourite', 'favorite').split(/\s+/u);
            for (const {id, row, terms} of rows) row.hidden = !words.every(word => terms.includes(word)) || (state.changed && !isChanged(id));
            empty.hidden = rows.some(item => !item.row.hidden);
        };
        filter();
        if (this.kind === 'movie') {
            const personal = this.editor.createEl('details', {cls: 'mc-personal'});
            personal.createEl('summary', {text: 'My properties'}).dataset.fdControl = 'my-properties';
            personal.open = state.personal || !!this.pending;
            personal.addEventListener('toggle', () => {state.personal = personal.open;}, {signal:this.controls.signal});
            this.personal(personal);
        }
    }

    private property(parent: HTMLElement, field: MediaField, owned: string | undefined, show: (value:boolean) => void) {
        const {key, id, label, kind, aliases, unit, details} = field;
        parent.createEl('p', {text: 'Key in the note · ' + key});
        if (aliases.length) this.hint(parent, 'Also reads ' + aliases.join(', '));
        this.hint(parent, [kind, unit, details || owned ? 'Writing and Details' : 'Writing only'].filter(Boolean).join(' · '));
        const formats: Record<string, string> = {'':'Original'};
        if (kind === 'list') Object.assign(formats, {first:'First item', last:'Last item', 'join:", "':'Comma-separated', bullets:'Bullet list'});
        if (kind === 'date') formats['date:"MMM D, YYYY"'] = 'Month, day and year';
        if (kind === 'minutes') formats.duration = 'Hours and minutes';
        formats['default:"Unknown"'] = 'Use Unknown when empty';
        const token = parent.createEl('code');
        const format = this.select(parent, 'Format', 'format-' + id, formats, '', () => update(), false);
        format.setAttr('aria-label', label + ' format');
        const update = () => {token.textContent = '{{ ' + id + (format.value ? ' | ' + format.value : '') + ' }}';};
        update();
        this.action(parent, 'secondary', 'Insert in writing', 'write-' + id, () => {
            const expression = token.textContent;
            this.navigate(this.kind, 'template');
            this.insertWriting?.(expression);
        }).setAttr('aria-label', 'Insert ' + label + ' in writing');
        if (owned) {
            this.action(parent, 'link', 'Edit in Widget controls', 'widget-link-' + id, () => {
                this.navigate(this.kind, 'widgets', owned);
            }).setAttr('aria-label', 'Edit ' + label + ' in Widget controls');
        } else if (details) {
            const identity = factIdentity(id);
            const hint = parent.createEl('p', {cls:'mc-hint', text:'Already shown by default in this sample. Rows written in Markdown keep their order.'});
            this.defaultHints.set(hint, identity);
            hint.hidden = !this.nativeLabels.has(identity);
            this.toggle(parent, 'Show in Details', 'detail-' + id, this.draft.facts.includes(id), show)(label);
        }
    }

    private personal(parent: HTMLElement) {
        this.hint(parent, 'Use your own property keys. Blank answers are omitted. Sample values are never saved.');
        const full = this.draft.fields.length >= maxMovieFields;
        const add = () => {
            if (full) return;
            const key = this.pending.trim();
            if (!key) return;
            const base = movieFieldId(key);
            let id = base, n = 2;
            while (this.retiredIds.has(id) || this.draft.fields.some(field => field.id === id) || Object.hasOwn(Object.prototype, id) || id === 'prototype') {
                const suffix = '_' + n++;
                id = base.slice(0, 64 - suffix.length) + suffix;
            }
            this.state.personal = true;
            const field: MovieField = {id, key, type: 'text', ask: true, show: true};
            this.draft.fields.push(field);
            this.pending = '';
            this.paintArea('key-' + (this.draft.fields.length - 1));
        };
        const name = this.input(parent, 'New property key', 'new-key', this.pending, text => {
            this.pending = text;
            create.disabled = full || !text.trim();
        });
        name.placeholder = 'Watched with';
        name.addEventListener('keydown', e => {
            if (e.key === 'Enter' && !e.isComposing) {e.preventDefault(); add();}
        }, {signal: this.controls.signal});
        const create = this.action(parent, 'secondary', 'Add property', 'add-field', add);
        create.disabled = full || !this.pending.trim();
        name.disabled = full;
        if (full) this.hint(parent, maxMovieFields + ' properties added. Remove one to add another.');
        this.draft.fields.forEach((field, index) => {
            const panel = parent.createDiv({cls: 'mc-box', attr: {role: 'group'}});
            this.input(panel, 'Property key', 'key-' + index, field.key, text => {
                field.key = text;
                updateNames();
            });
            this.select(panel, 'Type', 'type-' + index, types, field.type, type => {
                field.type = type as MovieFieldType;
                this.samples.delete(field.id);
                this.paintArea('type-' + index);
            });
            const nameAsk = this.toggle(panel, 'Ask on Add', 'ask-' + index, field.ask, value => {
                field.ask = value;
                syncSample();
            });
            const nameShow = this.toggle(panel, 'Show in Details', 'show-' + index, field.show, value => {field.show = value;});
            const set = (value: string) => this.samples.set(field.id, value);
            const example = this.samples.get(field.id) ?? '';
            let sample: HTMLInputElement | HTMLSelectElement;
            if (field.type === 'checkbox') {
                sample = this.select(panel, 'Sample value', 'sample-' + index, {'': 'Blank', true: 'Checked', false: 'Unchecked'}, example, set);
            } else {
                const input = this.input(panel, 'Sample value', 'sample-' + index, example, set);
                sample = input;
                input.placeholder = {text: 'Sam', number: '3', list: 'Sam, Jo', date: 'YYYY-MM-DD'}[field.type];
                if (field.type === 'date') input.type = 'date';
                if (field.type === 'number') input.inputMode = 'decimal';
            }
            const skipped = panel.createEl('p', {cls: 'mc-hint', text: 'To preview an answer, ask for this property when adding a movie.'});
            const syncSample = () => {
                sample.disabled = !field.ask;
                skipped.hidden = field.ask;
            };
            syncSample();
            const remove = this.action(panel, 'quiet', 'Remove property', 'remove-' + index, () => {
                const name = field.key.trim() ? '“' + field.key + '”' : 'this property';
                this.confirmDraftChange(remove, 'Remove ' + name + '?',
                    'This removes the property and its sample answer from this draft. Check any writing that uses it.',
                    'Remove property', () => {
                        this.retiredIds.add(field.id);
                        this.draft.fields.splice(index, 1);
                        this.samples.delete(field.id);
                        this.paintArea('new-key');
                    });
            });
            const updateNames = () => {
                const key = field.key.trim() || 'Property ' + (index + 1);
                panel.setAttr('aria-label', 'Property ' + (index + 1) + (field.key.trim() ? ' · ' + key : ''));
                nameAsk(key);
                nameShow(key);
                remove.setAttr('aria-label', 'Remove property ' + key);
            };
            updateNames();
        });
    }

    private factMenu(key: 'director' | 'runtime', title: string) {
        const row = this.editor.createEl('label', {cls: 'mc-between mc-fact'});
        row.createSpan({text: title});
        const {signal} = this.controls;
        const dropdown = new DropdownComponent(row).addOptions(factModes).setValue(this.draft.widgets[key]);
        dropdown.selectEl.dataset.fdControl = key;
        dropdown.selectEl.setAttribute('aria-label', title + ' in Details');
        dropdown.onChange(mode => {
            if (signal.aborted || !this.alive || this.working || this.page !== 'edit') return;
            if (mode !== 'default' && mode !== 'show' && mode !== 'hide') return;
            this.draft.widgets[key] = mode;
            this.refresh();
        });
    }

    private detailsHint() {
        const {plainMarkdown, productionHeader, renderBlocks, markdownOnlyNewNotes} = this.plugin.settings;
        if (plainMarkdown) return;
        if (!productionHeader) return renderBlocks
            ? 'Automatic headers and widgets are off. Only Details blocks use these settings.'
            : 'Automatic headers and widgets are off. Interactive Library blocks are also off.';
        if (markdownOnlyNewNotes) return renderBlocks
            ? 'New notes use Markdown only. These settings still apply to matching Details tables.'
            : 'New notes use Markdown only and interactive Library blocks are off. These settings still apply to matching Details tables.';
        if (!renderBlocks) return 'Interactive Library blocks are off. These settings still apply to matching Markdown tables.';
    }

    private widgets() {
        if (this.plugin.settings.plainMarkdown) this.hint(this.editor, 'Plain view hides headers and widgets. These choices apply when you turn it off.');
        for (const [key, title] of widgets) {
            if (key === 'stills') this.editor.createEl('h3', {text: 'Movie header'});
            if (key === 'director') {
                this.hint(this.editor, 'Page actions remain available when shortcuts are hidden.');
                this.editor.createEl('h3', {text: 'Details'});
                const hint = this.detailsHint();
                if (hint) this.hint(this.editor, hint);
                this.hint(this.editor, 'Default keeps each note’s current layout. Show adds an available fact. Hide leaves the Markdown and header unchanged.');
                this.hint(this.editor, 'Only plain rows in matching Details tables can be hidden. Rows with custom formatting stay visible.');
            }
            if (key === 'director' || key === 'runtime') {
                this.factMenu(key, title);
                continue;
            }
            this.toggle(this.editor, title, key, this.draft.widgets[key], value => {this.draft.widgets[key] = value;});
        }
    }

    private preview(profile = this.draft) {
        validateTitleProfile(profile, this.saved.profiles[profile.kind]);
        const values: MovieValues = Object.create(null) as MovieValues;
        for (const field of profile.fields) {
            if (!field.ask) continue;
            const value = parseMovieValue(field, this.samples.get(field.id) ?? '');
            if (value !== undefined) values[field.id] = value;
        }
        return previewTitleCustomization(this.plugin, profile, values, this.states.get(profile.kind)?.scenario);
    }

    private cancelPreview() {
        if (this.previewTimer !== undefined) window.clearTimeout(this.previewTimer);
        this.previewTimer = undefined;
    }

    private refresh(typing?: HTMLInputElement | HTMLTextAreaElement) {
        this.cancelPreview();
        if (!this.alive || this.page !== 'edit') return;
        const dirty = this.dirty;
        const status = dirty ? 'Unsaved changes' : this.undoIssue ? 'Undo not confirmed' : this.last ? 'Changes saved' : 'No changes';
        if (this.status.textContent !== status) this.status.textContent = status;
        this.undo.hidden = !this.last || dirty;
        this.review.disabled = !dirty;
        this.restore.disabled = this.area === 'template'
            ? !this.draft.template && this.draft.after === defaultTitleProfile(this.kind).after
            : same(areaValue(this.draft, this.area), areaValue(defaultTitleProfile(this.kind), this.area))
                && !(this.kind === 'movie' && this.area === 'properties' && this.pending);
        if (typing) {
            this.previewTimer = window.setTimeout(() => {
                this.previewTimer = undefined;
                this.refreshPreview(typing);
            }, 120);
        } else this.refreshPreview();
    }

    private refreshPreview(typing?: HTMLInputElement | HTMLTextAreaElement) {
        if (!this.alive || this.page !== 'edit') return;
        // Keep validation available in Edit on phones, without rebuilding a hidden pane.
        const visible = !this.narrow?.matches || this.workspace.dataset.mode === 'preview';
        let message = this.dirty ? '' : this.undoIssue;
        if (visible) this.sample.empty();
        try {
            const result = this.preview();
            for (const [id, node] of this.examples) {
                const value = readMediaField(this.kind, id, result.fm, status => this.draft.labels[status] ?? status);
                const text = (Array.isArray(value) ? value.join(', ') : value) || 'No value in this example';
                if (node.textContent !== text) node.textContent = text;
            }
            if (this.area === 'properties' && (!visible || this.previewMode === 'markdown')) this.sampleFacts(result);
            if (visible) {
                if (this.previewMode === 'markdown') this.sample.createEl('pre', {text: result.content, cls: 'mc-box'});
                else this.paintNote(result);
            }
        } catch (error) {
            message = issueText(error, 'Could not preview this draft. Check the template and property types.');
            if (visible) this.hint(this.sample, 'Fix the draft to preview the new note.');
        }
        if (this.issue.textContent === message) return;
        // Delayed validation can shrink the pane after native caret scrolling has finished.
        // Measure only when an alert changes, and only for the field that triggered it.
        if (!message || !typing || typing !== this.editor.ownerDocument.activeElement) {
            this.issue.textContent = message;
            return;
        }
        const before = this.editor.getBoundingClientRect();
        const field = typing.getBoundingClientRect();
        this.issue.textContent = message;
        // Allow a small edge overlap after a paste, but leave scrolled-away fields alone.
        if (field.top < before.top - 8 || field.bottom > before.bottom + 8 || !field.height) return;
        const after = this.editor.getBoundingClientRect();
        if (after.bottom >= before.bottom) return;
        const current = typing.getBoundingClientRect();
        if (current.bottom > after.bottom) {
            const gap = Math.max(0, Math.min(8, after.height - current.height));
            this.editor.scrollTop += current.bottom - after.bottom + gap;
        }
    }

    private sampleFacts({content, fm}: ReturnType<MovieEditor['preview']>) {
        const {plainMarkdown, productionHeader, renderBlocks} = this.plugin.settings;
        const {kind, draft} = this;
        const on = (key: string) => widgetPreference(this.draftSet.options, kind, key).value === true;
        const header = !plainMarkdown && productionHeader;
        const table = header && !isTV(kind) ? sampleDetailsTable(content) : [];
        const block = !plainMarkdown && renderBlocks && placedDocumentBlocks(content, kind).has('details');
        const enabled = !!table.length || (header && kind !== 'movie') || block;
        let base: TitleFact[] = [], copy: TitleFact[] = [];
        const native = new Set<string>();
        let extra = enabled ? selectedTitleFacts(draft, fm, on('details.keys')) : [];
        if (enabled) {
            if (kind === 'movie') {
                const config = moviePart(draft);
                base = table.length ? generatedMovieFacts(config, fm, table) : titleNoteBody(kind, content, fm, '', true, config).facts;
            } else if (kind === 'book') base = table.length ? table : titleNoteBody(kind, content, fm, '', true).facts;
            else if (kind === 'game') {
                const model = gameBodyFacts(content, fm);
                const rows = model.details.map(([label, value]) => ({label, value, fieldId:gameFactId(label, fm)}));
                if (table.length) {
                    base = table;
                    copy = rows;
                    for (const label of gameDetailLabels(content, fm, model)) native.add(label);
                } else {
                    base = rows;
                    extra = model.title === 'Details' ? extra.filter(f =>
                        f.fieldId !== 'developer' && f.fieldId !== 'publisher') : [];
                }
            } else base = tvSampleFacts(kind, fm);
        }
        for (const row of base) native.add(generatedFactIdentity(row));
        if (table.length) {
            if (kind === 'book' && (native.has('publication date') || native.has('first published'))) native.add('release date');
            // Selected additions may precede a Markdown table, but cannot move its existing rows.
            extra = extra.filter(row => !native.has(generatedFactIdentity(row)));
            for (const row of table) if (/^\d{4}-\d{2}-\d{2}$/u.test(row.value)) row.value = displayDate(row.value);
        }
        if (this.area === 'properties') {
            this.nativeLabels = native;
            for (const [hint, id] of this.defaultHints) hint.hidden = !this.nativeLabels.has(id);
        }
        return {rows:addTitleFacts(base, extra, on('details.first')), copy, block:block || !!table.length};
    }

    // No MarkdownRenderer: a preview must never execute embeds, commands or third-party code blocks.
    private paintNote(result: ReturnType<MovieEditor['preview']>) {
        const {fm, writing} = result;
        const {plainMarkdown, productionHeader, renderBlocks} = this.plugin.settings;
        const {kind} = this;
        const on = (key: string) => widgetPreference(this.draftSet.options, kind, key).value === true;
        if (this.area === 'widgets' && paintWidgetSample(this.sample, kind, this.draftSet.options, this.state.widget, this.draft.labels.Queue)) return;
        const {rows, copy, block} = this.sampleFacts(result);
        this.hint(this.sample, 'Approximate preview of selected sections. Choose Markdown for the full sample note.');
        const sheet = this.sample.createDiv({cls: 'mc-box mc-note'});
        const header = !plainMarkdown && productionHeader;
        const config = this.draft;
        const scalar = (key: string) => {
            const raw = fm[key];
            const list = Array.isArray(raw) ? raw : [raw];
            return list.filter(v => typeof v === 'string' || typeof v === 'number')
                .map(v => String(v).replace(/^\[\[(?:[^\]|]*\|)?([^\]]+)\]\]$/u, '$1')).join(', ');
        };
        const art = header && kind === 'movie' ? this.artwork ??= ferryArtwork(sheet.ownerDocument) : undefined;
        const defs = art && (art.banner.querySelector('defs') ?? art.poster.querySelector('defs'));
        if (art && on('header.banner')) {
            if (defs && defs.parentNode !== art.banner) art.banner.prepend(defs);
            sheet.append(art.banner);
        }
        const title = sheet.createDiv({cls: 'mc-title'});
        if (art && on('header.cover')) {
            if (defs && !on('header.banner') && defs.parentNode !== art.poster) art.poster.prepend(defs);
            title.append(art.poster);
        }
        const year = scalar(kind === 'book' ? 'Publish Year' : kind === 'game' ? 'Release Year' : 'Year');
        title.createEl('h2', {text: [scalar('Title') || nameOf(kind), year].filter(Boolean).join(' · ')});
        const stored = scalar('Status');
        if (header) {
            const minutes = Number(fm.Runtime);
            const creator = kind === 'book' ? 'Author' : kind === 'game' ? 'Developer' : kind === 'movie' ? 'Director' : 'Network';
            const facts = [scalar(creator), minutes > 0 ? durationText(minutes * 60000) : '', scalar('Genres')].filter(Boolean);
            if (on('header.reverse')) facts.reverse();
            if (facts.length && on('header.facts')) this.hint(title, facts.join(' · '));
            if (stored) title.createDiv({cls: 'mc-badge', text: config.labels[stored] ?? stored});
            if (kind === 'movie') title.createDiv({cls: 'mc-shortcuts', text: [
                config.widgets.playlist && 'Playlist', config.widgets.stills && 'Stills', 'Page actions',
            ].filter(Boolean).join('   ·   ')});
        } else if (stored) this.hint(title, 'Status · ' + stored);
        const factsSection = (name: string, rows: TitleFact[]) => {
            if (!rows.length) return;
            const section = sheet.createDiv({cls: 'mc-section'});
            section.createEl('h3', {text: name});
            const list = section.createEl('dl');
            for (const {label, value} of rows) {
                list.createEl('dt', {text: label});
                list.createEl('dd', {text: Array.isArray(value) ? value.join(', ') : value});
            }
        };
        const details = () => {
            factsSection('Details', rows);
            factsSection('Game and copy', copy);
        };
        const order = parseTemplate(kind, this.plugin.settings.documentTemplates?.[kind]?.body ?? stockTemplate(kind));
        const index = (key: string) => order.findIndex(part => part.id === key);
        const detailsFirst = index('details') >= 0 && index('details') <= index(config.after);
        if (detailsFirst) details();
        if (writing) {
            const section = sheet.createDiv({cls: 'mc-section'});
            this.hint(section, 'After ' + placements(kind)[config.after]);
            let end = 0, lines = 1, points = 0;
            for (const char of writing) {
                if (++points > 16384 || (char === '\n' && ++lines > 200)) break;
                end += char.length;
            }
            for (const line of writing.slice(0, end).split('\n')) {
                if (/^#{1,6} /.test(line)) section.createEl('h3', {text: line.replace(/^#+ /, '')});
                else section.createEl('p', {text: line.replace(/^[-*] /, '• ')});
            }
            if (end < writing.length) this.hint(section, 'Showing part of the writing. Choose Markdown for the full sample note.');
        }
        if (!detailsFirst) details();
        if (plainMarkdown) this.hint(this.sample, 'Plain view hides headers and widgets.');
        else if (!renderBlocks) this.hint(this.sample, 'Interactive Library blocks are off.');
        else if (!block && !rows.length) this.hint(this.sample, 'This sample has no Details block.');
    }

    private confirmDraftChange(control: HTMLButtonElement, title: string, warning: string, label: string, apply: () => void) {
        this.returnControl = control;
        this.showPage('confirm');
        const body = this.confirmation;
        body.createEl('h2', {text: title});
        this.hint(body, warning);
        this.hint(body, 'No existing files will be edited.');
        body.scrollTop = 0;
        const {signal} = this.screen;
        this.action(this.footer, 'secondary', 'Keep editing', 'back', () => this.showPage('edit'), signal).focus();
        this.action(this.footer, 'primary', label, 'confirm-change', () => {
            this.returnControl = undefined;
            this.showPage('edit');
            apply();
        }, signal);
    }

    private showPage(page: MovieEditor['page']) {
        this.cancelPreview();
        this.page = page;
        if (page !== 'review') this.reviewed = undefined;
        this.screen.abort();
        this.screen = new AbortController();
        const {signal} = this.screen;
        const body = this.confirmation;
        this.workspace.hidden = page !== 'edit';
        body.hidden = page === 'edit';
        this.issue.textContent = '';
        this.footer.empty();
        body.empty();
        if (page === 'confirm') return;
        if (page === 'edit') {
            this.status = this.footer.createDiv({cls: 'mc-hint', attr: {role: 'status'}});
            this.undo = this.action(this.footer, 'secondary', 'Undo', 'undo', () => {void this.persist(true);}, signal);
            this.review = this.action(this.footer, 'primary', 'Review changes', 'review', () => {
                this.refresh();
                if (this.pending.trim()) {
                    this.navigate('movie', 'properties', 'new-key');
                    this.issue.textContent = 'Add the new property or clear its key before reviewing.';
                    return;
                }
                if (this.issue.textContent) {this.switchView('edit'); this.issue.focus(); return;}
                for (const kind of TITLE_KINDS) {
                    const profile = this.draftSet.profiles[kind];
                    if (kind === this.kind || same(profile, this.saved.profiles[kind])) continue;
                    try {
                        this.preview(profile);
                    } catch (error) {
                        this.navigate(kind, this.area);
                        this.issue.textContent = nameOf(kind) + ' · ' + issueText(error, 'Check the template and properties.');
                        this.issue.focus();
                        return;
                    }
                }
                try {
                    this.reviewed = {value: structuredClone(this.draftSet), context: mediaReviewContext(this.plugin)};
                } catch (error) {
                    this.issue.textContent = issueText(error, 'Could not check the Library layouts. Reopen settings to try again.');
                    this.issue.focus();
                    return;
                }
                this.showPage('review');
            }, signal);
            if (this.restore) {
                this.refresh();
                if (this.returnControl) {
                    this.returnControl.focus({preventScroll: true});
                    this.returnControl = undefined;
                } else if (!this.review.disabled) this.review.focus();
            }
            return;
        }
        body.createEl('h2', {text: page === 'discard' ? 'Discard unsaved changes?' : 'Review changes'});
        if (page === 'review') {
            const group = (title: string, items: string[]) => {
                if (!items.length) return;
                body.createEl('h3', {text: title});
                const list = body.createEl('ul');
                for (const text of items) list.createEl('li', {text});
            };
            for (const kind of TITLE_KINDS) {
                const {shown, written} = changes(this.saved.profiles[kind], this.draftSet.profiles[kind]);
                group('Shown in ' + nameOf(kind) + ' views', shown);
                group(kind === 'tv-episode' ? 'Available when adding writing to a TV episode' : 'Written to new ' + nameOf(kind) + ' notes', written);
            }
            group('Shown in Library · Widget controls', widgetChanges(this.saved.options, this.draftSet.options));
            body.createEl('p', {text: 'No existing files will be edited.'});
        } else this.hint(body, 'Your saved Library settings will stay the same.');
        body.scrollTop = 0;
        this.action(this.footer, 'secondary', 'Keep editing', 'back', () => this.showPage('edit'), signal).focus();
        if (page === 'discard') this.action(this.footer, 'primary', 'Discard changes', 'discard', () => {
            this.ended = true;
            super.close();
        }, signal);
        else this.action(this.footer, 'primary', 'Save changes', 'save', () => {void this.persist(false);}, signal);
    }

    private async persist(reverse: boolean) {
        const target = reverse ? this.last : this.reviewed;
        if (!this.alive || this.working || !target || (reverse ? this.dirty : this.page !== 'review')) return;
        this.cancelPreview();
        this.working = true;
        this.workspace.inert = true;
        this.footer.inert = true;
        this.issue.textContent = '';
        try {
            const next = structuredClone(target.value);
            await saveCustomizationDraft(this.plugin, this.saved, next, target.context);
            if (!this.alive) return;
            this.undoIssue = '';
            this.last = reverse ? undefined : {value: this.saved, context: target.context};
            this.saved = next;
            this.draftSet = structuredClone(next);
            if (reverse) {this.samples.clear(); this.pending = '';}
            this.paintArea();
            this.showPage('edit');
            if (reverse) this.status.textContent = 'Changes undone';
        } catch (error) {
            if (!this.alive) return;
            if (reverse) {
                this.last = undefined;
                this.undoIssue = issueText(error, 'Could not confirm Undo. Keep a copy of your draft and reopen Library settings to check.');
                this.undo.hidden = true;
                this.status.textContent = 'Undo not confirmed';
                this.issue.textContent = this.undoIssue;
                return;
            }
            const save = this.footer.querySelector<HTMLButtonElement>('[data-fd-control="save"]');
            if (save) save.disabled = true;
            this.issue.textContent = issueText(error, 'Could not confirm the save. Keep a copy of your draft and reopen Library settings to check.');
        } finally {
            this.working = false;
            this.workspace.inert = false;
            this.footer.inert = false;
            if (this.alive && this.issue.textContent) this.issue.focus();
            else if (this.alive && !reverse) this.undo.focus();
            else if (this.alive) {
                this.rail.get(this.area)?.focus();
                if (this.modalEl.ownerDocument.activeElement !== this.rail.get(this.area)) {
                    for (const control of this.workspace.querySelectorAll<HTMLSelectElement>('.mc-phone select')) {
                        control.focus();
                        if (control.ownerDocument.activeElement === control) break;
                    }
                }
            }
        }
    }
}
