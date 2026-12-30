import {DropdownComponent, Notice, Platform, ToggleComponent} from 'obsidian';
import type LibraryPlugin from './main';
import {MobileTaskModal, bindOwnedRoot} from './mobile-sheet';
import {button, type ButtonKind} from './kit/button';
import {segmented} from './kit/segmented';
import {displayDate, durationText} from './display-format';
import {DOCUMENT_KINDS, DocumentIssue} from './document-defaults';
import {EditorSource} from './title-editor-preview';
import {explainField} from './title-explanation';
import {type TitlePreview} from './title-preview';
import {
    maxMovieFields, movieFieldId,
    type MovieCustomization, type MovieField, type MovieFieldType, type MovieStatus, type MovieValues,
} from './movie-customization';
import {placedDocumentBlocks} from './document-blocks';
import {generatedMovieFacts} from './movie-widget-details';
import {titleNoteBody, type TitleFact} from './title-note-body-model';
import {gameBodyFacts} from './game-note-body-model';
import {tvSampleFacts} from './tv-note-body-model';
import {reviewHeadings} from './review-order';
import type {MediaField} from './media-fields';
import {titleFields, readId, acceptsAlias, canReadProperty, type TitleRead} from './title-catalog';
import {titleValue} from './title-values';
import {discoverTitleProperties, discoveredType, staleScan, type TitleDiscovery, type DiscoveryRow} from './title-discovery';
import {conflictingTitleFacts,gameCompanyAdditions,addTitleFacts, factIdentity, gameDetailLabels, gameFactId, generatedFactIdentity, selectedTitleFacts} from './title-widget-facts';
import {TITLE_KINDS, copyDraft, customizationDraft, defaultTitleProfile, moviePart, titleStatuses, validateTitleProfile,
    type CustomizationDraft, type TitleKind, type TitleProfile} from './media-customization';
import {widgetSpecs, resolveWidget, resolveMovieWidgets, widgetDevice, movieWidgets as widgets, factModes, type Layer, type WidgetScope} from './widget-settings';
import {paintWidgetEditor, paintWidgetSample, type WidgetEditorState} from './widget-custom-editor';
import {parseMovieValue} from './movie-custom-properties';
import {mediaReviewContext, previewTitleCustomization, saveCustomizationDraft,validateCustomizationDraft} from './media-custom-actions';

import type {Destination, MovieArea} from './customization-routes';
export type {MovieArea} from './customization-routes';
import {paintCustomizationSearch} from './customization-search';
import {PresetSession} from './customization-presets-ui';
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
    ['status', 'Status names', 'tag'],
    ['properties', 'Properties', 'table-properties'], ['widgets', 'Widget controls', 'sliders-horizontal'],
];
const statuses: [MovieStatus, string][] = [
    ['Queue', 'Watch soon · For example, Up next'], ['Backlog', 'Save for later · For example, Someday'],
    ['Index', 'Keep for reference · For example, Catalogue'], ['Completed', 'Already seen · For example, Watched'],
];
type Widget = keyof MovieCustomization['widgets'];
const types: Record<MovieFieldType, string> = {
    text: 'Text', number: 'Number', date: 'Date', checkbox: 'Checkbox', list: 'List',
};
const nameOf = (kind: TitleKind) => DOCUMENT_KINDS[kind];
const noteKind = (kind: TitleKind) => nameOf(kind).replace(/^[A-Z](?![A-Z])/u,c => c.toLowerCase());
const mappedId = (read:TitleRead) => read.target ?? 'property.' + read.id;
const countText = (n:number,total:number) => n + ' of ' + total + (total === 1 ? ' note' : ' notes');
const isTV = (kind: TitleKind) => kind.startsWith('tv-');
const scenarios = {typical: 'Typical', sparse: 'Few details', completed: 'Completed'};
type Scenario = keyof typeof scenarios;
class EditorState {
    scenario:Scenario='typical';
    query='';
    explain='';
    explaining=false;
    changed=false;
    expanded='';
    personal=false;
    widget:WidgetEditorState={};
    scan?:TitleDiscovery;
    scanIssue='';
    limit=50;
    retired=new Set<string>();
}
const issueText = (error: unknown, fallback: string) => error instanceof DocumentIssue ? error.message : fallback;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const areaValue = (config: TitleProfile, area: MovieArea) => {
    switch (area) {
        case 'status': return config.labels;
        case 'properties': return [config.facts, config.fields, config.reads];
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
    if (same(before,next)) return {shown,written};
    const labels = new Map([...titleFields(before),...titleFields(next)].map(f => [f.id, f.label]));
    for (const [from,to,verb] of [[before,next,'Stop reading '],[next,before,'Read ']] as const) {
        for (const read of from.reads ?? []) {
            if (to.reads?.some(r => same(r,read))) continue;
            shown.push(verb + read.propertyName + (read.target ? ' as ' + labels.get(read.target) : ' as its own field') + ' on ' + noteKind(next.kind) + 's');
        }
    }
    const names = (p: TitleProfile) => {
        const fields=titleFields(p);
        return p.facts.map(id=>fields.find(f=>f.id===id)?.label??id).join(', ') || 'Default';
    };
    if (!same(before.facts, next.facts)) shown.push('Details · ' + names(before) + ' → ' + names(next));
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
    if (!same(before.fields.map(f=>f.id),next.fields.map(f=>f.id)) && before.fields.length===next.fields.length && before.fields.every(f=>next.fields.some(g=>f.id===g.id))) {
        written.push('Change the order of personal properties');
    }
    return {shown, written};
}

function widgetChanges(a: CustomizationDraft, b: CustomizationDraft, layer: Layer) {
    const options = (draft:CustomizationDraft) => layer==='base' ? draft.options : draft.devices?.[layer]?.options ?? {};
    const before = options(a), next = options(b);
    const rows: string[] = [];
    for (const scope of new Set([...Object.keys(before), ...Object.keys(next)] as WidgetScope[])) {
        const left = before[scope], right = next[scope];
        for (const key of new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})])) {
            if (left?.[key] === right?.[key]) continue;
            const [id, option] = key.split('.');
            const spec = widgetSpecs.find(s => s.id === id);
            const item = spec?.options.find(o => o.id === option);
            const display = (draft: CustomizationDraft) => {
                const {value, source,layer:origin} = resolveWidget(draft.options,draft.devices,layer,scope,key);
                const text = typeof value === 'boolean' ? value ? 'On' : 'Off' : item?.choices?.[value] ?? value;
                return origin==='base' && layer!=='base' ? text+' (All devices)' : source === scope ? text : text + (source === 'default' ? ' (default)' : ' (shared)');
            };
            const location = scope === 'all' ? 'Shared' : scope === 'library' ? 'Library' : scope === 'playlist' ? 'Playlist' : nameOf(scope);
            rows.push([location, spec?.label ?? id, item?.label ?? option, display(a) + ' → ' + display(b)].join(' · '));
        }
    }
    return rows;
}

function compare(body: HTMLElement, before: CustomizationDraft, after: CustomizationDraft) {
    const group = (title: string, items: string[]) => {
        if (!items.length) return;
        body.createEl('h3', {text: title});
        const list = body.createEl('ul');
        for (const text of items) list.createEl('li', {text});
    };
    for (const kind of TITLE_KINDS) {
        const {shown, written} = changes(before.profiles[kind],after.profiles[kind]);
        group('Shown in ' + nameOf(kind) + ' views', shown);
        group('Written to new ' + nameOf(kind) + ' notes', written);
    }
    group('Shown in Library · Widget controls', widgetChanges(before,after,'base'));
    for (const layer of ['desktop','mobile'] as const) {
        const rows=widgetChanges(before,after,layer);
        const describe=(draft:CustomizationDraft,key:Widget)=>{
            const value=resolveMovieWidgets(draft.profiles.movie.widgets,draft.devices,layer)[key];
            return (typeof value==='boolean' ? value?'Show':'Hide' : factModes[value])
                + (draft.devices?.[layer]?.movie?.[key]===undefined?' (All devices)':'');
        };
        for (const [key,title] of widgets) {
            if (before.devices?.[layer]?.movie?.[key]!==after.devices?.[layer]?.movie?.[key])
                rows.push('Movie · '+title+' · '+describe(before,key)+' → '+describe(after,key));
        }
        group(layer==='desktop'?'Desktop':'Mobile',rows);
    }
    group('Presets · All six note types',PresetSession.changes(before,after));
}
// Keep one per-plugin cleanup. Closed sheets and their drafts leave the set immediately.
const sessions = new WeakMap<LibraryPlugin, Set<MovieEditor>>();
export function openMovieCustomization(plugin: LibraryPlugin, area: MovieArea, invoker?: HTMLElement | null,
    initialKind: TitleKind = 'movie', widgetId?: string | Destination): void {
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
    private readonly context: string;
    private readonly states = new Map<TitleKind, EditorState>();
    private get state() {
        if (!this.states.has(this.kind)) this.states.set(this.kind, new EditorState());
        return this.states.get(this.kind)!;
    }
    private get draft() {return this.draftSet.profiles[this.kind];}
    private get location() {return this.kind + ':' + this.area + (this.panel ?? '');}
    private form?:{pending:()=>boolean;focus:()=>void};
    private checkForm() {
        if (!this.form?.pending()) return true;
        this.switchView('edit');
        this.issue.textContent='Finish or cancel the open form first.';
        this.form.focus();
        return false;
    }
    private navigate!: (kind: TitleKind, area: MovieArea, focus?: string) => void;
    private readonly defaultHints = new Map<HTMLElement, string>();
    private nativeLabels = new Set<string>();
    private readonly examples = new Map<string, HTMLElement>();
    private last?: {value: CustomizationDraft; context: string};
    private undoIssue = '';
    private readonly retiredIds = new Set<string>();
    private source!:EditorSource;
    private explanation?:{field:MediaField; node:HTMLElement};
    private previewControls = new AbortController();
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
        private kind: TitleKind, invoker?: HTMLElement | null, widgetId?: string | Destination) {
        super(plugin.app);
        this.context = mediaReviewContext(plugin);

        this.draftSet = copyDraft(saved);
        if (typeof widgetId==='string') this.state.widget.selected=widgetId;
        else this.initial=widgetId;
        // Keep the opening section even when the user visits another area or Settings repaints.
        const identity = invoker?.dataset.fdControl==='customization-search'?'customization-search':'customize-movie-' + area;
        const settings = invoker?.dataset.fdControl === identity ? invoker.ownerDocument : null;
        this.resolveInvoker = this.initial?.returnTo ?? (() => invoker?.isConnected ? invoker
            : settings?.querySelector<HTMLElement>('[data-fd-control="' + identity + '"]') ?? null);
    }

    private initial?: Destination;
    private presets = new PresetSession();
    private panel?: 'find'|'presets';
    private query='';
    private back?:()=>void;
    private reviewed?: {value: CustomizationDraft; context: string};
    private get dirty() {
        return !!this.form?.pending() || !!this.pending.trim() || this.presets.dirty
            || !same(this.saved.profiles,this.draftSet.profiles) || !same(this.saved.devices,this.draftSet.devices)
            || !same(this.saved.options,this.draftSet.options) || this.saved.shelf!==this.draftSet.shelf;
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
        this.jumps(nav, signal);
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
            else this.source?.dismiss(false);
        };
        this.switchView('edit');
        this.editor = this.workspace.createDiv({cls: 'mc-editor'});
        const pane = this.workspace.createEl('aside', {cls: 'mc-preview'});
        const bar = pane.createDiv({cls: 'mc-between'});
        const example = target(bar, 'scenario', 'Sample note');
        for (const [value, text] of Object.entries(scenarios)) example.createEl('option', {attr: {value}, text});
        this.source = new EditorSource(this.plugin,pane,example,() => this.state.scenario,() => {
            this.clearValues();
            this.refresh();
        });
        example.addEventListener('change', () => {
            if (example.value === 'choose') {this.source.choose(this.kind); return;}
            if (!Object.hasOwn(scenarios,example.value)) {this.source.sync(); return;}
            this.state.scenario = example.value as Scenario;
            this.source.clear();
            this.clearValues();
            this.refresh();
        }, {signal});
        this.navigate = (kind, area, focus) => {
            if (!this.alive || this.working || this.page !== 'edit') return;
            if (!this.checkForm()) {
                phone.value=desktop.value=this.kind;
                compact.value=this.kind+':'+this.area;
                picker.value=this.area;
                return;
            }
            if (this.restore || this.panel) {
                this.positions.set(this.location, this.editor.scrollTop);
                const personal = this.editor.querySelector<HTMLDetailsElement>('.mc-personal');
                if (personal) this.state.personal = personal.open;
            }
            if (this.kind !== kind || this.source.active && !this.source.image) {
                this.source.clear();
                this.sample.empty();
            }
            this.panel=undefined;
            this.kind = kind;
            this.area = area;
            phone.value = desktop.value = kind;
            compact.value = this.kind + ':' + this.area;
            picker.value = area;
            this.source.sync();
            this.switchView('edit');
            this.paintArea(focus);
        };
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
        if (this.initial) {
            if(this.initial.presets) this.navigate(this.kind,this.area);
            this.jump(this.initial);
        }
        else this.navigate(this.kind, this.area, this.state.widget.selected ? 'widget-' + this.state.widget.selected : undefined);
        if (this.initial?.focus || this.initial?.widget || this.initial?.presets || this.state.widget.selected)
            this.keepOpeningFocus([desktop,phone,compact]);
    }

    // Native Settings can focus the first selector immediately after onOpen.
    // Restore only the actual destination of this paint, before any interaction.
    private keepOpeningFocus(pickers:HTMLSelectElement[]) {
        const doc=this.modalEl.ownerDocument, win=doc.defaultView, target=doc.activeElement;
        if (!win || !(target instanceof win.HTMLElement) || !this.editor.contains(target)) return;
        const paint=this.controls.signal, pending=new win.AbortController();
        const cancel=()=>pending.abort();
        const options={capture:true,signal:pending.signal};
        for (const event of ['pointerdown','keydown','beforeinput','input','wheel']) doc.addEventListener(event,cancel,options);
        win.addEventListener('blur',cancel,{signal:pending.signal});
        paint.addEventListener('abort',cancel,{once:true,signal:pending.signal});
        win.requestAnimationFrame(()=>{
            if (pending.signal.aborted) return;
            cancel();
            if (!this.alive || this.page!=='edit' || this.working || paint.aborted || win.closed || doc.defaultView!==win ||
                (typeof activeDocument!=='undefined' && activeDocument!==doc) ||
                (typeof activeWindow!=='undefined' && activeWindow!==win) ||
                !pickers.some(p=>p===doc.activeElement) || target.ownerDocument!==doc || !target.isConnected ||
                !this.editor.contains(target) || this.modalEl.inert || target.closest('[hidden],[inert],[aria-hidden="true"],.library-sheet-suspended')) return;
            const stack=doc.querySelectorAll('.modal-container .modal');
            if (stack.length && stack[stack.length-1]!==this.modalEl) return;
            target.focus();
        });
    }

    dispose() {this.ended = true; super.dispose();}

    close() {
        if (this.alive && this.working) return;
        if (this.alive && (this.page === 'review' || this.page === 'confirm')) {
            this.showPage('edit');
            return;
        }
        if (this.alive && this.page === 'edit') {

            if (this.source.dismiss()) return;
            if (this.panel) {if (this.checkForm()) this.leavePanel(); return;}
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
        this.source?.clear();
        this.previewControls.abort();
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

    private jumps(parent:HTMLElement,signal:AbortSignal) {
        for (const [id,label] of [['find','Find a setting'],['presets','Presets']] as const) {
            this.action(parent,'quiet',label,(parent.tagName==='NAV'?'':'compact-')+id,()=>this.openPanel(id),signal);
        }
    }

    private openPanel(id:'find'|'presets') {
        if (this.page!=='edit'||!this.checkForm()) return;
        this.positions.set(this.location,this.editor.scrollTop);
        this.panel=id;
        this.switchView('edit');
        this.paintArea();
    }

    private leavePanel() {
        const key=this.panel;
        this.panel=undefined;
        this.paintArea((this.narrow?.matches?'compact-':'')+key);
        if (!this.narrow?.matches) this.workspace.querySelector<HTMLElement>('[data-fd-control="'+key+'"]')?.focus();
    }

    private jump(destination:Destination, origin?:string) {
        if (!this.checkForm()) return;
        const {kind,area,widget,context,layer}=destination;
        if (destination.presets) {this.openPanel('presets');return;}
        const old=this.kind, section=this.area;
        const {query,changed,limit,expanded,personal,widget:original}=this.state;
        if (this.panel || this.restore) {
            const top=this.panel ? this.positions.get(old+':'+section) : this.editor.scrollTop;
            this.back=()=>{
                this.back=undefined;
                const state=this.states.get(old);
                if (state) Object.assign(state,{query,changed,limit,expanded,personal,widget:original});
                this.navigate(old,section);
                this.editor.scrollTop=top??0;
                const key=origin??(this.narrow?.matches?'compact-find':'find');
                const target=this.workspace.querySelector<HTMLElement>('[data-fd-control="'+key+'"]');
                if (origin && (!target || target.closest('[hidden]'))) this.editor.querySelector<HTMLElement>('[data-fd-control="changed-only"]')?.focus();
                else target?.focus();
            };
        }
        const state=this.states.get(kind)??new EditorState();
        this.states.set(kind,state);
        let focus=destination.focus;
        if (area==='properties' && focus?.startsWith('property-')) {
            state.expanded=focus.slice(9);
            state.query='';
            state.changed=false;
            state.limit=Number.MAX_SAFE_INTEGER;
        }
        if (area==='widgets') {
            const selected=widget && 'id' in widget ? widget.id:undefined;
            state.widget={layer:layer??state.widget.layer,context,selected};
            if (widget && 'id' in widget) {
                state.widget.scopes={[widget.id]:widget.scope};
                focus??=widget.option ? widget.id+'.'+widget.option : 'widget-'+widget.id;
            } else if (widget) focus??=widget.movie;
        }
        this.navigate(kind,area,focus);
    }

    private paintArea(focus?: string) {
        this.form=undefined;
        this.explanation = undefined;
        this.examples.clear();
        this.defaultHints.clear();
        this.nativeLabels.clear();
        this.controls.abort();
        this.controls = new AbortController();
        this.editor.empty();
        for (const [area, item] of this.rail) item.setAttr('aria-pressed', String(!this.panel && area === this.area));
        if (this.panel) {
            this.action(this.editor,'link','Back','panel-back',()=>{if (this.checkForm()) this.leavePanel();});
            if (this.panel==='find') {
                const input=paintCustomizationSearch(this.editor,this.draftSet,this.kind,this.controls.signal,
                    destination=>this.jump(destination),()=>this.leavePanel(),this.query);
                this.controls.signal.addEventListener('abort',()=>{this.query=input.value;},{once:true});
                input.focus();
            } else {
                this.editor.createEl('h2',{text:'Presets'});
                this.presets.paint({
                    root:this.editor,draft:this.draftSet,signal:this.controls.signal,pending:!!this.pending.trim(),
                    compare,confirm:this.confirmDraftChange.bind(this),
                    redraw:()=>this.paintArea(),
                    error:message=>{this.issue.textContent=message;this.issue.focus();},
                    form:input=>{
                        this.form={pending:()=>true,focus:()=>input.focus()};
                        this.refresh();
                    },
                    check:candidate=>{
                        this.checkContext();
                        validateCustomizationDraft(this.plugin,this.saved,candidate??this.draftSet,candidate??this.presets.baseline);
                    },
                    replace:draft=>{
                        this.source.clear();
                        this.samples.clear();
                        this.states.clear();
                        this.back=undefined;
                        this.draftSet=draft;
                        this.source.sync();
                        this.paintArea();
                    }
                });
                this.editor.querySelector('button')?.focus();
            }
            this.editor.scrollTop=0;
            this.refresh();
            return;
        }
        this.jumps(this.editor.createDiv({cls:'mc-jumps'}),this.controls.signal);
        if (this.back) this.action(this.editor,'link','Back','jump-back',this.back);
        this.editor.createEl('h2', {text: areas.find(([key]) => key === this.area)![1]});
        switch (this.area) {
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

                if (this.plugin.settings.plainMarkdown) this.hint(this.editor,'Plain view hides headers and widgets.');
                break;
        }
        const reset = this.editor.createDiv({cls: 'mc-reset'});
        const movieWidgets = this.area === 'widgets';

        reset.hidden = movieWidgets;
        this.restore = this.action(reset, 'secondary', 'Restore default', 'restore', () => {
            const title = areas.find(([key]) => key === this.area)![1];
            const warning = {
                properties: 'This resets added Details rows and removes read-only mappings for this type.' + (this.kind === 'movie'
                    ? ' This removes every personal property, pending key and sample answer from this draft.' : ''),
                widgets: 'Only the Movie header shortcuts and four built-in Details choices will reset.',
                status: isTV(this.kind) ? 'This resets shared names for TV shows, TV seasons and TV episodes.' : 'This resets display names for this type.',
            }[this.area];
            this.confirmDraftChange(this.restore, 'Restore defaults for ' + nameOf(this.kind) + ' · ' + title + '?', warning, 'Restore default', () => {
                const defaults = defaultTitleProfile(this.kind);
                switch (this.area) {
                    case 'status': Object.assign(this.draft.labels, defaults.labels); break;
                    case 'properties':
                        for (const field of this.draft.fields) this.retiredIds.add(field.id);
                        this.draft.fields = defaults.fields;
                        this.draft.facts = [];
                        for (const read of this.draft.reads ?? []) this.state.retired.add(read.id);
                        delete this.draft.reads;
                        this.state.scan = undefined;
                        if (this.kind === 'movie') {
                            this.samples.clear();
                            this.pending = '';
                        }
                        break;
                }
                this.paintArea();
                this.status.textContent = 'Default applied to draft';
                this.editor.querySelector<HTMLElement>('input:not(:disabled), textarea, select')?.focus();
            });
        });
        if (movieWidgets) paintWidgetEditor(this.editor, this.kind, this.draftSet.options, this.state.widget, this.controls.signal,
            () => this.refresh(), this.toggle.bind(this), this.confirmDraftChange.bind(this),this.draftSet);
        this.refresh();
        this.editor.scrollTop = this.positions.get(this.location) ?? 0;
        if (focus) {
            const target = [...this.editor.querySelectorAll<HTMLElement>('[data-fd-control]')].find(el => el.dataset.fdControl === focus);
            (target?.querySelector<HTMLElement>('input') ?? target)?.focus();
            if (!target && !['find','presets'].includes(focus)) this.issue.textContent='This setting is no longer available.';
        }
    }
    private redraw(focus?:string) {
        this.positions.set(this.location,this.editor.scrollTop);
        this.paintArea(focus);
    }

    private search(parent: HTMLElement, id: string, value: string, change: (value: string) => void) {
        const input = parent.createEl('input', {type: 'text', attr: {placeholder: 'Search properties', 'aria-label': 'Search properties'}});
        input.dataset.fdControl = id;
        input.value = value;
        input.addEventListener('input', () => change(input.value), {signal: this.controls.signal});
        return input;
    }

    private readIdentity(profile:TitleProfile, name:string) {
        const state = this.states.get(profile.kind);
        const used = new Set([...(state?.retired ?? []),...(profile.reads ?? []).map(read => read.id)]);
        return readId(name,used);
    }

    private suggestion(parent:HTMLElement, row:DiscoveryRow, scan:TitleDiscovery) {
        const type = discoveredType(row), name = row.propertyName, {kind,state,draft} = this;
        const details = [...row.types].map(([t,n]) => n + ' ' + (t === 'text' ? 'text value' : types[t].toLowerCase()) + (n === 1 ? '' : 's'));
        if (row.invalid) details.push(row.invalid + ' unsupported');
        const blank = row.present-row.filled-row.invalid;
        if (blank) details.push(blank + ' blank');
        this.hint(parent,details.join(', ') + '.');
        if (!type) {
            this.hint(parent,row.collision ? 'Several spellings match. Use one spelling, then scan again.'
                : row.filled || row.invalid ? 'Use one supported type in your notes, then scan again.' : 'Add a value in a note, then scan again.');
            return;
        }
        const options:Record<string,string> = {'':'Its own field'};
        for (const field of titleFields(draft)) if (acceptsAlias(field,type)) options[field.id] = field.label;
        const target = this.select(parent,'Use for','use-for',options,'',() => update(),false);
        this.hint(parent,'Read only. Library won’t add a prompt, rename a property or edit any existing notes.');
        this.hint(parent,'Use on ' + noteKind(kind) + 's. Select other types to check this property in their notes too.');
        const selected = new Map<TitleKind,TitleDiscovery | string>([[kind,scan]]);
        const switches = new Map<TitleKind,HTMLElement>();
        for (const other of TITLE_KINDS) {
            const profile = this.draftSet.profiles[other];
            if (other === kind || !canReadProperty(name,profile)) continue;
            const holder = parent.createDiv();
            switches.set(other,holder);
            this.toggle(holder,nameOf(other),'include-'+other,false,include => {
                if (!include) selected.delete(other);
                else {
                    try {
                        const result = discoverTitleProperties(this.plugin,profile);
                        const match = result.suggestions.find(r => r.propertyName === name);
                        selected.set(other,match && discoveredType(match) === type ? result
                            : 'No matching ' + types[type].toLowerCase() + ' property. Check the type and spelling.');
                    } catch (error) {selected.set(other,issueText(error,'Could not check this type.'));}
                }
                update();
            });
        }
        const summary = parent.createDiv({attr:{role:'status'}});
        const compatible = (profile:TitleProfile) => !target.value || titleFields(profile).some(f => f.id === target.value && acceptsAlias(f,type));
        const choices = () => [...selected].filter(([k]) => compatible(this.draftSet.profiles[k]));
        const approve = this.action(parent,'secondary','Use this property','use-property',() => {
            const changes = new Map<TitleKind,TitleRead>();
            try {
                for (const [key,proof] of choices()) {
                    const profile = this.draftSet.profiles[key];
                    if (typeof proof === 'string' || !proof.current() || !canReadProperty(name,profile)) throw new DocumentIssue(staleScan);
                    const read:TitleRead = {id:this.readIdentity(profile,name),propertyName:name,type,...target.value ? {target:target.value} : {}};
                    validateTitleProfile({...profile,reads:[...profile.reads ?? [],read]},(this.presets.baseline??this.saved).profiles[key]);
                    changes.set(key,read);
                }
            } catch (error) {
                summary.textContent = issueText(error,staleScan);
                return;
            }
            for (const [key,read] of changes) {
                const profile = this.draftSet.profiles[key];
                (profile.reads ??= []).push(read);
                const local = this.states.get(key);
                if (local) {local.scan = undefined; local.scanIssue = 'Mapping added. Scan again for current counts.';}
            }
            state.expanded = mappedId(changes.get(kind)!);
            state.limit = Math.max(state.limit,titleFields(draft).length);
            const terms = [name,mappedId(changes.get(kind)!)].join(' ').toLowerCase();
            if (!state.query.toLowerCase().split(/\s+/u).every(word => terms.includes(word))) state.query = name;
            this.redraw('property-'+state.expanded);
        });
        const update = () => {
            for (const [k,holder] of switches) holder.hidden = !compatible(this.draftSet.profiles[k]);
            summary.empty();
            approve.disabled = false;
            for (const [key,proof] of choices()) {
                const full = (this.draftSet.profiles[key].reads?.length ?? 0) >= maxMovieFields;
                if (full || typeof proof === 'string') approve.disabled = true;
                const message = full ? 'Remove a mapping before adding another.' : typeof proof === 'string' ? proof
                    : countText(proof.suggestions.find(r => r.propertyName === name)!.present,proof.total);
                this.hint(summary,nameOf(key) + ' · ' + message);
            }
        };
        update();
    }

    private properties() {
        const state = this.state, profile = this.draft, {facts} = profile;
        const catalog = titleFields(profile);
        const owned: Record<string, string> = this.kind === 'movie'
            ? {director:'director', runtime:'runtime', genres:'genres', release_date:'release'} : {};
        const isChanged = (id: string) => {
            if (id.startsWith('field.') || profile.reads?.some(read => mappedId(read) === id)) return true;
            const key = owned[id] as Widget | undefined;
            return key ? profile.widgets[key] !== defaultTitleProfile('movie').widgets[key] : facts.includes(id);
        };
        this.editor.createEl('h3', {text: 'Library properties'});
        this.hint(this.editor, 'Reuse values already in ' + nameOf(this.kind) + ' notes. Use Log or Update info to change a managed value.');
        const search = this.search(this.editor, 'property-search', state.query, query => {
            state.query = query;
            state.limit = 50;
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
        const scan = state.scan;
        this.action(this.editor,'quiet',scan || state.scanIssue ? 'Scan again' : 'Find properties','find-properties',() => {
            try {
                state.scan = discoverTitleProperties(this.plugin,profile);
                state.scanIssue = '';
                state.changed = false;
            } catch (error) {
                state.scan = undefined;
                state.scanIssue = issueText(error,'Could not check this folder. Scan again.');
            }
            this.redraw('find-properties');
        });
        if (state.scanIssue || scan) this.editor.createEl('p',{cls:'mc-hint',attr:{role:'status'},text:state.scanIssue ||
            (scan?.total ? 'Checked ' + scan.total + ' ' + noteKind(this.kind) + (scan.total === 1 ? ' note' : ' notes') : 'No eligible notes in this folder.')});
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
        const rows:{id:string;row:HTMLElement;terms:string;sync:()=>void}[] = [];
        const expand = (id:string) => {
            this.explanation = undefined;
            state.expanded = state.expanded === id ? '' : id;
            for (const item of rows) item.sync();
            this.refresh();
        };
        if (scan) for (const suggestion of scan.suggestions) {
            const name = suggestion.propertyName, id = 'discover-' + name;
            if (!canReadProperty(name,profile)) continue;
            const row = results.createDiv();
            const button = this.action(row,'quiet',name,id,() => expand(id));
            const type = discoveredType(suggestion);
            const description = (type ? types[type] : suggestion.invalid || suggestion.filled ? 'Check values' : 'Blank') + ' · ' + countText(suggestion.present,scan.total);
            button.createSpan({cls:'mc-hint', text:description});
            const body = row.createDiv({cls:'mc-property'});
            const sync = () => {
                body.hidden = state.expanded !== id;
                button.setAttr('aria-expanded',String(!body.hidden));
                if (body.hidden) body.empty();
                else if (!body.childElementCount) this.suggestion(body,suggestion,scan);
            };
            rows.push({id,row,sync,terms:[name,description,'From my notes',this.readIdentity(profile,name)].join(' ').toLowerCase()});
            sync();
        }
        for (const field of catalog) {
            const {id, label, source, key, aliases} = field;
            const row = results.createDiv();
            const button = this.action(row, 'quiet', label, 'property-' + id, () => expand(id));
            const coverage = scan?.coverage.get(id);
            const caption = button.createSpan({cls: 'mc-hint', text: [source,field.kind === 'minutes' ? 'Minutes' : types[field.kind],
                id.startsWith('property.') && 'Read only', coverage && scan && countText(coverage,scan.total)].filter(Boolean).join(' · ') + ' · '});
            this.examples.set(id, caption.createSpan());
            const body = row.createDiv({cls: 'mc-property'});
            const sync = () => {
                body.hidden = state.expanded !== id;
                button.setAttr('aria-expanded', String(!body.hidden));
                if (body.hidden) {body.empty(); return;}
                if (body.childElementCount) return;
                this.property(body, field, owned[id], value => {
                    if (value) facts.push(id);
                    else facts.splice(facts.indexOf(id), 1);
                    paintOrder();
                    filter();
                    if (row.hidden) changed.focus();
                });
            };
            sync();
            const terms = [label, key, id, source, ...aliases, field.details || owned[id] ? 'Details' : '', nameOf(this.kind)].join(' ').toLowerCase();
            rows.push({id,row,sync,terms});
        }
        const more = this.action(results,'quiet','Show more','more-properties',() => {
            state.limit += 50;
            filter();
            if (more.hidden) rows.filter(r => !r.row.hidden).at(-1)?.row.querySelector('button')?.focus();
        });
        const empty = results.createEl('p', {cls:'mc-hint', text:'No matching properties.'});
        const filter = () => {
            changed.setAttr('aria-pressed', String(state.changed));
            const words = search.value.trim().toLowerCase().replace('favourite', 'favorite').split(/\s+/u);
            let count = 0;
            for (const {id, row, terms} of rows) row.hidden = !words.every(word => terms.includes(word)) || (state.changed && !isChanged(id)) || ++count > state.limit;
            more.hidden = count <= state.limit;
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
        const computed = ['Calculated','History','TV show'].includes(field.source);
        parent.createEl('p', {text: computed ? field.source + ' · ' + label : 'Key in the note · ' + key});
        for (const read of this.draft.reads ?? []) if (mappedId(read) === id) {
            this.hint(parent,read.propertyName + ' · ' + types[read.type] + ' · Read only');
            const remove = this.action(parent,'link','Remove mapping','remove-read-' + read.id,() => {
                this.confirmDraftChange(remove,'Remove mapping for ' + read.propertyName + '?',read.target
                    ? 'The built-in field and its display setting stay in place.'
                    : 'This also removes its Details row.',
                'Remove mapping',() => {
                    this.state.retired.add(read.id);
                    this.draft.reads = this.draft.reads?.filter(r => r.id !== read.id);
                    if (!this.draft.reads?.length) delete this.draft.reads;
                    if (!read.target) this.draft.facts = this.draft.facts.filter(f => f !== id);
                    this.state.scan = undefined;
                    this.state.scanIssue = 'Scan again for current counts.';
                    this.redraw('find-properties');
                });
            });
            remove.setAttr('aria-label','Remove mapping for ' + read.propertyName);
        }
        if (aliases.length) this.hint(parent, 'Also reads ' + aliases.join(', '));
        this.hint(parent, [kind, unit, details || owned ? 'Details' : 'Read only'].filter(Boolean).join(' · '));
        this.explanation = {field,node:parent.createEl('p',{cls:'mc-hint'})};
        if (id.startsWith('field.')) {
            this.action(parent,'link','Edit in My properties','personal-link-'+id,() => {
                this.state.personal = true;
                this.redraw('key-' + this.draft.fields.findIndex(f => 'field.' + f.id === id));
            });
        } else if (owned) {
            this.action(parent, 'link', 'Edit in Widget controls', 'widget-link-' + id, () => {
                this.jump({kind:'movie',area:'widgets',widget:{movie:owned as Widget}},'widget-link-'+id);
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
                    'This removes the property and its sample answer from this draft.',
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

    private checkContext() {
        if (mediaReviewContext(this.plugin) !== this.context) throw new DocumentIssue('Library settings changed. Keep a copy of your draft and reopen Customize Library.');
    }

    private get layer() {return this.area==='widgets'? this.state.widget.layer ?? 'base':widgetDevice();}
    private get display() {return this.kind!=='movie'?this.draft:{...this.draft,widgets:resolveMovieWidgets(this.draft.widgets,this.draftSet.devices,this.layer)};}

    private preview(profile:TitleProfile=this.draft,scenario=this.states.get(profile.kind)?.scenario) {
        validateTitleProfile(profile, (this.presets.baseline??this.saved).profiles[profile.kind]);
        const values: MovieValues = Object.create(null) as MovieValues;
        for (const field of profile.fields) {
            if (!field.ask) continue;
            const value = parseMovieValue(field, this.samples.get(field.id) ?? '');
            if (value !== undefined) values[field.id] = value;
        }
        return previewTitleCustomization(this.plugin, profile, values, scenario);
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
        this.review.disabled = !dirty || !!this.form;
        if (this.restore) this.restore.disabled = same(areaValue(this.draft, this.area), areaValue(defaultTitleProfile(this.kind), this.area))
                && !(this.kind === 'movie' && this.area === 'properties' && this.pending);
        if (typing) {
            this.previewTimer = window.setTimeout(() => {
                this.previewTimer = undefined;
                this.refreshPreview(typing);
            }, 120);
        } else this.refreshPreview();
    }

    private clearValues() {
        this.previewControls.abort();
        this.sample.empty();
        for (const node of this.examples.values()) node.empty();
        if (this.explanation) this.explanation.node.empty();
    }

    private showFields(sample:ReturnType<MovieEditor['preview']>,visible:boolean, real?:ReturnType<TitlePreview['render']>) {
        const {state} = this, {image} = this.source, draft=this.display;
        const fields = titleFields(draft);
        const read = (field:MediaField) => image ? image.field(draft,field.id)
            : titleValue(draft,field,sample.fm);
        const explain = (field:MediaField) => {
            const issue = image ? real?.facts.some(f => f.fieldId===field.id || f.label===field.label) ? undefined : real?.detailsIssue
                : this.plugin.settings.plainMarkdown ? 'Plain view hides Details widgets.'
                : this.nativeLabels.has(factIdentity(field.id)) ? 'A matching row already appears in the note.' : undefined;
            return explainField(draft,field,read(field),issue);
        };
        for (const field of fields) {
            const node = this.examples.get(field.id);
            if (!node) continue;
            // Only a deliberate explanation reveals a real property value.
            if (image) {node.textContent = 'Saved note'; continue;}
            const {value,reason} = read(field);
            const text = (Array.isArray(value) ? value.join(', ') : value) || reason || 'No value in this example';
            if (node.textContent !== text) node.textContent = text;
        }
        if (this.explanation) this.explanation.node.textContent = explain(this.explanation.field);
        if (!visible) return;
        const {signal} = this.previewControls;
        const panel = this.sample.createEl('details',{cls:'mc-explain'});
        panel.createEl('summary',{text:'Explain this result'}).dataset.fdControl = 'explain-result';
        // A restored disclosure after typing must not move either scroll pane.
        const reveal=()=>{
            const pane=this.sample.parentElement;
            if (!pane || !panel.isConnected || signal.aborted || !panel.open) return;
            const view=pane.getBoundingClientRect(), box=panel.getBoundingClientRect();
            const shift=Math.min(box.bottom-view.bottom+12,box.top-view.top-8);
            if (view.height && shift>0) pane.scrollTop+=shift;
        };
        const fill = () => {
            if (!panel.open || panel.childElementCount>1 || signal.aborted) return;
            const ids = new Set<string>([state.expanded,...draft.facts]);
            const choices = new DropdownComponent(panel);
            choices.selectEl.dataset.fdControl = 'explain-field';
            choices.selectEl.setAttribute('aria-label','Explain field');
            const ordered = fields.slice().sort((a,b) => Number(ids.has(b.id))-Number(ids.has(a.id)));
            for (const field of ordered) choices.addOption(field.id,field.label);
            const rendered = panel.createDiv({attr:{role:'status'}});
            const paint = (id:string) => {
                if (signal.aborted || !panel.isConnected) return;
                rendered.empty();
                const field = fields.find(f=>f.id===id);
                if (field) {
                    try {rendered.createEl('p',{text:explain(field)});}
                    catch {this.clearValues(); this.refresh();}
                }
            };
            const selected = fields.find(f=>f.id===state.explain)?.id ?? ordered[0].id;
            choices.setValue(selected).onChange(id => {state.explain=id;paint(id);reveal();});
            paint(selected);
        };
        panel.addEventListener('toggle',() => {
            const expanded=panel.open && !state.explaining;
            state.explaining=panel.open;
            fill();
            if (expanded) reveal();
        },{signal});
        panel.open = state.explaining;
        fill();
    }

    private realNote(result:ReturnType<TitlePreview['render']>) {
        const sheet = this.sample.createDiv({cls:'mc-box mc-note'});
        const status=this.source.image?.field(this.display,'status.value').value;
        if (typeof status==='string' && Object.hasOwn(this.draft.labels,status))
            sheet.createDiv({cls:'mc-title'}).createDiv({cls:'mc-badge',text:this.draft.labels[status]});
        const section = sheet.createDiv({cls:'mc-section'});
        if (!result.facts.length) this.hint(section,'No added Details to show.');
        else {
            section.createEl('h3',{text:'Details'});
            const list = section.createEl('dl');
            for (const fact of result.facts) {
                list.createEl('dt',{text:fact.label});
                list.createEl('dd',{text:fact.value});
            }
        }
        if (result.detailsIssue) this.hint(this.sample,result.detailsIssue);
    }

    private refreshPreview(typing?: HTMLInputElement | HTMLTextAreaElement) {
        if (!this.alive || this.page !== 'edit') return;
        // Keep validation available in Edit on phones, without rebuilding a hidden pane.
        const visible = !this.narrow?.matches || this.workspace.dataset.mode === 'preview';
        let message = this.dirty ? '' : this.undoIssue;
        this.previewControls.abort();
        this.previewControls = new AbortController();
        if (visible || this.source.active) this.sample.empty();
        if (this.source.active) this.source.heading(this.sample,noteKind(this.kind));
        try {
            const result=this.preview();
            const example = visible && this.area==='widgets' && paintWidgetSample(this.sample,this.kind,this.draftSet.options,
                this.state.widget,this.draft.labels.Queue,this.draftSet.devices);
            if (this.source.active) {
                const {image} = this.source;
                for (const hint of this.defaultHints.keys()) hint.hidden = true;
                if (image) {
                    const widget = this.sample.querySelector<HTMLElement>('.mc-widget-sample');
                    if (widget) this.hint(widget,'This widget uses sample data.');
                    let rendered:ReturnType<TitlePreview['render']> | undefined;
                    try {
                        rendered = image.render(this.display,this.draftSet.options,this.draftSet.devices,this.layer);
                        if (visible && !example) this.realNote(rendered);
                    } catch (error) {
                        this.hint(this.sample,issueText(error,'Check the selected note and the fields used in this draft.'));
                    }
                    try {this.showFields(result,visible,rendered);}
                    catch {this.clearValues(); this.source.heading(this.sample,noteKind(this.kind));}
                } else {
                    for (const node of this.examples.values()) node.empty();
                }
            } else {
                if (this.area==='properties' && !visible) this.sampleFacts(result);
                if (visible && !example) this.paintNote(result);
                this.showFields(result,visible);
            }
        } catch (error) {
            message = issueText(error, 'Could not preview this draft. Check the property types.');
            this.clearValues();
            if (this.source.active) this.source.heading(this.sample,noteKind(this.kind));
            if (visible) this.hint(this.sample, 'Fix the draft to preview the note.');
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
        const {kind,display:draft} = this;
        const on = (key: string) => resolveWidget(this.draftSet.options,this.draftSet.devices,this.layer,kind,key).value === true;
        const header = !plainMarkdown && productionHeader;
        const table = header && !isTV(kind) ? sampleDetailsTable(content) : [];
        const block = !plainMarkdown && renderBlocks && placedDocumentBlocks(content, kind).has('details');
        const enabled = !!table.length || (header && kind !== 'movie') || block;
        let base: TitleFact[] = [], copy: TitleFact[] = [];
        const native = new Set<string>();
        let extra = enabled ? selectedTitleFacts(draft, fm, on('details.keys')) : [];
        if (enabled) {
            if (kind === 'movie') {
                const config = {...moviePart(draft),selected:draft,keys:on('details.keys'),first:on('details.first')};
                base = table.length ? generatedMovieFacts(config, fm, table, true) : titleNoteBody(kind, content, fm, '', true, config).facts;
            } else if (kind === 'book') base = table.length ? table : titleNoteBody(kind, content, fm, '', true,undefined,false,undefined,false,true,draft).facts;
            else if (kind === 'game') {
                const model = gameBodyFacts(content, fm,undefined,false,conflictingTitleFacts(draft,fm));
                const rows = model.details.map(([label, value]) => ({label, value, fieldId:gameFactId(label, fm)}));
                if (table.length) {
                    base = table;
                    copy = rows;
                    extra = gameCompanyAdditions(model,extra);
                    for (const label of gameDetailLabels(content, fm, model)) native.add(label);
                } else {
                    base = rows;
                    extra = model.title === 'Details' ? gameCompanyAdditions(model,extra) : [];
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
        const {fm} = result;
        const {plainMarkdown, productionHeader, renderBlocks} = this.plugin.settings;
        const {kind} = this;
        const on = (key: string) => resolveWidget(this.draftSet.options,this.draftSet.devices,this.layer,kind,key).value === true;
        const {rows, copy, block} = this.sampleFacts(result);
        this.hint(this.sample, 'Sample note · Header and Details');
        const sheet = this.sample.createDiv({cls: 'mc-box mc-note'});
        const header = !plainMarkdown && productionHeader;
        const config = this.display;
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
        factsSection('Details', rows);
        factsSection('Game and copy', copy);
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
        if (page !== 'edit') {this.source.dismiss(false);}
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
                if (!this.checkForm()) return;
                if (this.pending.trim()) {
                    this.navigate('movie', 'properties', 'new-key');
                    this.issue.textContent = 'Add the new property or clear its key before reviewing.';
                    return;
                }
                for (const kind of TITLE_KINDS) {
                    const profile=this.draftSet.profiles[kind];
                    if (same(profile,this.saved.profiles[kind])) continue;
                    try {
                        for (const scenario of Object.keys(scenarios) as Scenario[]) this.preview(profile,scenario);
                    } catch (error) {
                        this.navigate(kind,this.area);
                        this.issue.textContent=nameOf(kind)+' · '+issueText(error,'Check your settings.');
                        this.issue.focus();
                        return;
                    }
                }
                try {
                    this.checkContext();
                    const value=this.presets.review(this.saved,this.draftSet);
                    validateCustomizationDraft(this.plugin,this.saved,value,this.presets.baseline);
                    this.reviewed={value,context:mediaReviewContext(this.plugin,value)};
                } catch (error) {
                    this.issue.textContent=issueText(error,'Could not check your settings.');
                    this.issue.focus();
                    return;
                }
                this.showPage('review');
            }, signal);
            if (this.restore || this.panel) {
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

            compare(body,this.saved,this.reviewed!.value);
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
            const next=copyDraft(target.value);
            await saveCustomizationDraft(this.plugin,this.saved,next,target.context,undefined,()=>this.alive,reverse?next:this.presets.baseline);
            if (!this.alive) return;
            this.undoIssue = '';
            this.last = reverse ? undefined : {value: this.saved, context: target.context};
            this.saved = next;

            this.presets=new PresetSession();
            this.draftSet=copyDraft(next);
            this.back=undefined;
            for (const state of this.states.values()) {
                state.scan = undefined;
                state.scanIssue = '';
            }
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
