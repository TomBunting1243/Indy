import {button} from './kit/button';
import {segmented} from './kit/segmented';
import {watchMediaLabels} from './movie-status-display';
import {watchMediaCustomization} from './media-customization';
import {widgetChoice,widgetEnabled} from './widget-settings';
import {offerPlaylist, snapshotRows} from './search-playlist-entry';
import {guardDraft, type DraftGuard} from './draft-guard';
import {copySource} from './copy-list';
import {MobileModal} from './mobile-sheet';
import type {Thumbnails} from './thumbnails';
import {Notice, Platform, SettingGroup, type TFile, type App, type Component} from 'obsidian';
import {describeToken, parse, queryIssue, run, serialize, stringValue, type Lens, type Schema} from './lens';
import {indexMediaStatuses, schema as librarySchema, type LibrarySchemaRow} from './media-lens-schemas';
import type {MediaRow} from './lens-index';
import {libraryFacts, libraryItem, libraryPlaceholder, lensToBase, lensToWidget, names, type MediaDef} from './dashboard-media';
import {leavingView, navigationVisits, returnToView} from './bases-navigation';
import {mountPicker, type PickerController, type PickerPlace, type PickerPreview} from './library-picker';
import {beginFolio} from './dashboard-hub';
import {glyph} from './dashboard-ui';
import type {SavedLenses} from './saved-lenses';
// Find results stay in place while the native Save or export search sheet owns its draft.

export interface LibraryLensArgs {medium?: string; lens?: string; sort?: string; height?: number | string; build?: boolean; title?: string;}
export interface LibraryLensDeps {
    app: App; scope: Component; rows(): MediaRow[]; runtimeText(value: unknown): string;
    cover(file: TFile): string; premise(file: TFile): Promise<string>;

    coverFile?(file: TFile): TFile | null; thumbnails?: Thumbnails;
    saved: SavedLenses;

    opened?(file: TFile): void;
    read?: () => import('./media-folders').MediaFolderRevision;
    unchanged?: () => (() => boolean) | undefined;
    folder?(): string | null | undefined;
    folderRevision?(): number | undefined;
    ensureCredits?(): void;
    creditsPending?(): boolean;
    pending?(verifiedPlaylist?: TFile): boolean;
    active?(): boolean;
    canOpen?(file: TFile): boolean;
    watchRows?(refresh: () => void): void;
}

/** Canonical values: "queue" typed → "Queue" stored, read from the rows themselves. */
export function canonicalValues<R>(schema: Schema<R>, rows: R[]): (key: string, value: string | boolean) => string | boolean {
    const map = new Map<string, Map<string, string>>();
    for (const [key, field] of Object.entries(schema.fields)) {
        if (!['enum', 'multi'].includes(field.type)) continue;
        const values = new Map<string, string>();
        rows.forEach(row => ([] as unknown[]).concat(field.get(row) ?? []).forEach(value => { if (value) values.set(stringValue(value).toLowerCase(), stringValue(value)); }));
        map.set(key, values);
    }
    return (key, value) => map.get(key)?.get(stringValue(value).toLowerCase()) ?? value;
}
/** The builder's default name: the first three filters, or "All movies". */
export function suggestLensName<R>(def: MediaDef, lens: Lens, schema: Schema<R>): string {
    const parts = (lens.tokens ?? []).map(token => describeToken(token, schema)).filter(Boolean);
    if (lens.text) parts.push(`“${lens.text}”`);
    return parts.slice(0, 3).join(', ') || `All ${def.noun[1]}`;
}
export interface BuilderOutput {name: string; block: string; unsupported: string[]; text: string; baseWarning?: string; baseSummary?: string; baseDetails?: string;}

/** A Base stores a path and raw properties. Posters and List rerun the query on the current Library index. */
function baseWarning<R>(def: MediaDef, lens: Lens, schema: Schema<R>, folder: string | null | undefined, unsupported: string[]): Pick<BuilderOutput, 'baseWarning' | 'baseSummary' | 'baseDetails'> {
    const alternative = 'Choose Posters or List to keep these results in the same order.';
    if (folder === null) {
        const baseSummary = `The folder is unavailable. Choose a media folder before exporting a Base. ${alternative}`;
        return {baseWarning: baseSummary, baseSummary};
    }
    const summary: string[] = [];
    const recursive = def.key === 'book' || def.key === 'tv';
    const details = [`This Base always searches “${folder ?? def.folder}” and ${recursive ? 'includes' : 'excludes'} subfolders.`];
    if (folder === undefined) {
        const rule = {
            movie: 'Movies require a TMDB ID.',
            tv: 'Shows need Series set to true and no Season. Episodes and playlists may appear.',
            book: 'Books require Type to equal “book”.',
            game: 'Files without a status can appear.',
        };
        details.push(rule[def.key]);
    }
    details.push('This Base reads stored note properties directly.');
    if (lens.text) details.push('Each word must appear in the title or other stored properties. Accents and links can change matches.');
    if (lens.text && (def.key === 'movie' || def.key === 'tv')) summary.push('Bases skip names that appear only in the Credits section.');
    if (lens.group) summary.push('This Base leaves out grouping.');
    const filters = new Set<string>();
    for (const token of lens.tokens ?? []) {
        if (unsupported.includes(`${token.negate ? '-' : ''}${token.key}`)) continue;
        if (token.key === 'watched') summary.push('Watched checks the movie’s status only and ignores watch history.');
        else if (token.key === 'highlights') filters.add('Readwise checks whether Readwise Sync Status is “mapped”.');
        else {
            const label = schema.fields[token.key]?.label ?? token.key;
            const field = def.base.fields[token.key];
            if (field?.kind === 'text') filters.add(`${label} matches partial text.`);
            else if (field?.kind === 'bool') filters.add(`${label} uses the stored checkbox value.`);
            else if (field?.kind === 'enum') filters.add(`${label} requires an exact match.`);
            else if (field?.prop) filters.add(`${label} compares the number stored in ${field.prop}.`);
        }
    }
    details.push(...filters);
    const sort = lens.sort ?? '';
    const property = def.base.sorts[sort]?.[0] ?? def.base.sorts[''][0];
    if (property === 'file.ctime') {
        const requested = sort ? schema.sorts.find(entry => entry.key === sort)?.label ?? sort : 'Date Added';
        summary.push(`The sort uses file creation time instead of ${requested}.`);
    } else if (property === 'file.name') summary.push('The sort uses file names instead of titles.');
    else details.push(`The sort uses stored ${property} values.`);
    const baseSummary = [...new Set(summary)].join(' ');
    const baseDetails = [...details, alternative].join(' ');
    return {baseSummary, baseDetails, baseWarning: [baseSummary, baseDetails].join(' ').trim()};
}

/** What the builder writes for a lens: a widget block, or a Base (with the filters Bases can't express). */
export function builderOutput<R>(def: MediaDef, lens: Lens, schema: Schema<R>, state: {name: string; layout: string; limit: number}, canonical: (key: string, value: string | boolean) => string | boolean,
    folder?: string | null): BuilderOutput {
    const text = serialize(lens, schema);
    const name = state.name.trim() || suggestLensName(def, lens, schema);
    if (state.layout === 'cards' || state.layout === 'table') {
        const base = lensToBase(def.key, lens, {name, layout: state.layout, limit: state.limit, canonical, folder});
        return {name, block: base.text, unsupported: base.unsupported, text, ...baseWarning(def, lens, schema, folder, base.unsupported)};
    }
    return {name, block: lensToWidget(def.key, text, {name, layout: state.layout, limit: state.limit, sort: lens.sort, direction: lens.direction}), unsupported: [], text};
}

const searchVisits = navigationVisits<PickerPlace>();

export function renderLibraryLens(root: HTMLElement, file: TFile, def: MediaDef, args: LibraryLensArgs, deps: LibraryLensDeps): PickerController<MediaRow> {
    const {app} = deps;
    const mobile = Platform.isMobile || root.closest('.is-mobile') != null;
    const rows = deps.rows();
    const statuses = indexMediaStatuses(def.key,rows);
    const layout = widgetChoice(app,'library','collection-search.layout');
    const show = (option:string)=>widgetEnabled(app,'library','search-results.'+option);
    const group = widgetChoice(app,'library','collection-search.group');
    const schema = librarySchema(def.key, app, statuses) as unknown as Schema<MediaRow>;
    const linkedNames = (value: unknown) => names(value).map(text => { const target = app.metadataCache.getFirstLinkpathDest(text, file.path); return target ? {text, link: target.path.replace(/\.md$/u, '')} : {text}; });
    const preview = async (row: MediaRow): Promise<PickerPreview> => {
        const premise = await deps.premise(row.file);
        return {facts: libraryFacts(def, row, linkedNames, value => deps.runtimeText(value), app), overview: stringValue(premise ?? '').slice(0, 500), people: []};
    };
    const openRow = (row: MediaRow) => {
        if (deps.canOpen?.(row.file) === false) return;
        deps.opened?.(row.file);
        const leaf = app.workspace.getLeaf(false);
        const place = deps.opened ? undefined : picker.place(row);
        const acknowledge = place && leavingView(searchVisits, app, leaf, host, visitKey(), row.file, place);
        void leaf.openFile(row.file).then(acknowledge);
    };

    /* ------------------------------------------------------------ panel */
    const box = beginFolio(root, 'fp-lens-host');
    const wrap = box.createDiv({cls: 'fp-lens library-ui'});
    // Keep the builder entry inside the picker's own header.
    const buildToggle = createEl('button', {cls: 'fp-lens-build-toggle', attr: {type: 'button', 'aria-expanded': 'false'}});
    glyph(buildToggle, 'bookmark-plus');
    buildToggle.createSpan({cls: 'fp-lens-build-label', text: 'Save or export…'});


    const host = wrap.createDiv({cls: 'fp-lens-picker'});
    host.dataset.librarySearchMedium = def.key;
    host.setCssProps({'--jp-inline-height': `${stringValue(args.height ?? (mobile ? 480 : 520))}px`});
    const visitKey = () => {
        const page = host.closest('.markdown-preview-view, .markdown-source-view');
        const ordinal = page ? Array.from(page.querySelectorAll('.fp-lens-picker')).indexOf(host) : -1;
        return JSON.stringify([file.path, file.stat.mtime, def.key, args, ordinal, deps.folderRevision?.()]);
    };
    let builder: LensBuilderModal | null = null;
    let retired = false;
    let rowCount = rows.length;
    let searchingCredits = false;
    const pending = (created?: TFile) => deps.pending?.(created) === true || (searchingCredits && deps.creditsPending?.() === true);
    const progress = (shown: number) => {
        if (deps.folder?.() === null) return 'Folder unavailable';
        if (pending()) return shown ? `${shown.toLocaleString()} so far` : 'Indexing…';
        return '';
    };
    const picker = mountPicker<MediaRow>(host, {
        customizeCollection:true,
        app, schema,
        id: `folio-lens:${def.key}`, focusKey: row => row.file,
        title: args.title ?? def.label,
        inline: true, compact: mobile, view: layout==='list'||layout==='grid'?layout:mobile ? 'list' : 'grid', multi: false,
        defaultGroup:group==='status'?'status':'',
        hideFacets:()=>!widgetEnabled(app,'library','collection-search.facets'),
        facets: def.facets, flags: def.flags,
        lens: args.lens ? {...parse(stringValue(args.lens), schema), ...(args.sort ? {sort: stringValue(args.sort)} : {})} : undefined,
        rows,
        beforeCompute: lens => {
            searchingCredits = !!lens.text && (def.key === 'movie' || def.key === 'tv')
                && (!args.medium || args.medium === def.key) && deps.folder?.() !== null;
            if (searchingCredits) deps.ensureCredits?.();
        },
        countLabel: (shown, total) => progress(shown) || (shown === total ? total.toLocaleString() : `${shown.toLocaleString()} of ${total.toLocaleString()}`),
        placeholder: lens => lens.tokens.length ? `Filter ${def.noun[1]}` : mobile || progress(0) ? `Search ${def.noun[1]}` : libraryPlaceholder(def, rowCount),
        item: row => {
            const art=show('art'),item = libraryItem(def, row, f => art?deps.cover(f):'', app);
            if (!show('year')) item.year='';
            if (!show('creator')) item.meta=item.metaShort='';
            if (item.signals && (!show('status')||!show('grade'))) {
                if (!show('status')) {item.signals.word='';item.signals.done=false;}
                if (!show('grade')) item.signals.grade='';
                item.badge=[item.signals.word,item.signals.grade].filter(Boolean).join(' · ');
            }
            const thumbs = art?deps.thumbnails:undefined, width = thumbs?.width(120) ?? 360, source = thumbs?.supported ? deps.coverFile?.(row.file) ?? null : null; if (source && thumbs) {item.thumbKnown = thumbs.known(source, width); item.thumb = () => thumbs.get(source, width);}

            else if (width === 240) item.cover = item.cover.replace(/^(https:\/\/image\.tmdb\.org\/t\/p\/)w342\//u, '$1w185/');
            return item;},
        preview: mobile ? null : preview,
        hidePreview:()=>!widgetEnabled(app,'library','collection-search.preview'),
        isSelected: () => false,
        onPick: openRow, onConfirm: openRow,
        onLensChange: () => builder?.refresh(),
        saved: deps.saved, separateSaveAction: true,
        empty: ({lens, total, clear, clearSearch}) => {
            if (deps.folder?.() === null) return {icon: 'folder-x', title: `Choose a folder for ${def.noun[1]} in Library settings`};
            if (pending()) return {icon: 'clock', title: `Still indexing ${def.noun[1]}…`};
            if (!total) return {icon: def.icon, title: `No ${def.noun[1]} in this folder yet`};
            const recovery = lens.tokens.length ? {text: 'Clear filters', onClick: clear} : {text: 'Clear search', onClick: clearSearch};
            return {icon: 'search-x', title: `No ${def.noun[1]} match`, actions: [recovery]};
        },
        footer: {},
        copy: {source: row => copySource(row.frontmatter, row.file.basename), what: count => `${count.toLocaleString()} ${def.noun[count === 1 ? 0 : 1]}`},
    });
    (picker.root.querySelector('.jp-head') ?? wrap).appendChild(buildToggle);

    /* ------------------------------------------------------------ builder */
    let canonical = canonicalValues(schema as unknown as Schema<LibrarySchemaRow>, rows as LibrarySchemaRow[]);
    class LensBuilderModal extends MobileModal {
        private refreshView: (() => void) | null = null;
        private closing = false;
        private writing = false;
        private draft?: DraftGuard;
        private playlistReview?: AbortController;
        private readonly controls = new AbortController();
        private finish(): void {
            this.closing = true;
            this.draft?.dispose();
            super.close();
        }
        close(): void {
            if (retired) return this.finish();
            if (this.closing || this.writing) return;
            this.playlistReview?.abort();
            if (this.draft) this.draft.dismiss(() => this.finish());
            else this.finish();
        }
        onOpen(): void {
            this.modalEl.addClass('library-finish-modal', 'library-lens-builder-modal', 'library-ui', 'library-kit');
            this.setTitle('Save or export search');
            const state = {name: '', layout: 'posters', limit: 12};
            const {signal} = this.controls;
            const body = this.contentEl.createDiv('library-lens-destination');
            const destination = segmented<'search' | 'playlist' | 'note'>(body, {
                name: 'Destination', identity: 'lens-destination', fill: true, signal, value: 'search',
                options: [
                    {value: 'search', label: 'Search'},
                    ...(deps.read ? [{value: 'playlist' as const, label: 'Playlist'}] : []),
                    {value: 'note', label: 'In a note'},
                ],
                onChange: () => { this.playlistReview?.abort(); render(); },
            });
            const count = body.createDiv({cls: 'library-modal-context', attr: {role: 'status'}});
            const nameGroup = new SettingGroup(body.createDiv({cls: 'library-finish-group'}));
            let nameInput: HTMLInputElement | null = null;
            nameGroup.addSetting(setting => { setting.setName('Name').addText(t => {
                nameInput = t.inputEl;
                nameInput?.setAttribute('aria-label', 'Name');
                t.onChange(v => { this.playlistReview?.abort(); state.name = v; });
            }); });
            const consequence = body.createDiv('library-lens-consequence');
            const note = body.createDiv('library-lens-note');
            const group = new SettingGroup(note.createDiv({cls: 'library-finish-group library-lens-format'}));
            group.addSetting(setting => { setting.setName('Show as').addDropdown(d => {
                d.selectEl?.setAttribute('aria-label', 'Show as');
                for (const [key, label] of [['posters', 'Library · Posters'], ['list', 'Library · List'], ['cards', 'Base · Cards'], ['table', 'Base · Table']]) d.addOption(key, label);
                d.setValue(state.layout).onChange(v => { state.layout = v; render(); });
            }); });
            group.addSetting(setting => { setting.setName('Show up to').addDropdown(d => {
                d.selectEl?.setAttribute('aria-label', 'Show up to');
                for (const n of [12, 24, 48]) d.addOption(String(n), String(n));
                d.setValue(String(state.limit)).onChange(v => { state.limit = Number(v); render(); });
            }); });
            const caveat = note.createDiv('library-lens-caveat');
            const warning = note.createDiv({cls: 'library-lens-builder-warning', attr: {role: 'status'}});
            const details = note.createDiv({cls: 'library-lens-details', attr: {role: 'status'}});
            const mechanics = note.createEl('details', {cls: 'library-lens-mechanics'});
            // Base is the name of the Obsidian view.
            const matchHeading = 'How this Base matches';
            mechanics.createEl('summary', {text: matchHeading});
            const explanation = mechanics.createDiv();
            const confirmation = note.createEl('label', {cls: 'library-lens-confirm'});
            const confirm = confirmation.createEl('input', {attr: {type: 'checkbox'}});
            confirmation.createSpan({text: 'Export without the listed filters'});
            const actions = this.contentEl.createDiv({cls: 'modal-button-container library-finish-actions'});
            const labels = {search: 'Save search', playlist: 'Create playlist…', note: 'Copy Markdown'};
            const submit = button(actions, {
                label: labels.search, kind: 'primary', identity: 'lens-submit', signal,
                onClick: () => {
                    if (submit.disabled || !currentScope()) return;
                    switch (destination.value()) {
                        case 'search': return saveSearch();
                        case 'playlist': return reviewPlaylist();
                        case 'note': return copyMarkdown();
                    }
                },
            });
            submit.addClass('mod-cta');
            const ownsBuilder = () => !retired && builder === this && !this.closing && deps.active?.() !== false;
            let folder = deps.folder?.(), revision = deps.folderRevision?.();
            let copiedName = '';
            this.draft = guardDraft(this, 'search', () => !!state.name.trim() && state.name.trim() !== copiedName);
            const output = () => builderOutput(def, picker.lens, schema, state, canonical, folder);
            const isBase = () => state.layout === 'cards' || state.layout === 'table';
            const updateActions = () => {
                destination.element.inert = this.writing;
                if (nameInput) nameInput.disabled = this.writing;
                submit.disabled = this.writing || (destination.value() === 'note' &&
                    ((isBase() && folder === null) || (!confirmation.hidden && !confirm.checked)));
            };
            confirm.addEventListener('change', updateActions, {signal});
            function render() {
                const target = destination.value(), n = picker.items.length;
                if (nameInput) nameInput.placeholder = suggestLensName(def, picker.lens, schema);
                const status = progress(n);
                const found = `${n.toLocaleString()} ${def.noun[n === 1 ? 0 : 1]}`;
                count.setText(status && n && folder !== null ? `Search found ${found} so far. Indexing continues.` : status || `Search found ${found}.`);
                submit.querySelector<HTMLElement>('.fd-btn__label')?.setText(labels[target]);
                consequence.hidden = target === 'note';
                consequence.setText(target === 'search' ? 'Saves the query and filters. Sorting and grouping stay in this view.'
                    : 'Review the current matches and their order before creating a playlist.');
                note.hidden = note.inert = target !== 'note';
                // Consent belongs to this exact export, never another format, scope or visit.
                confirm.checked = false;
                if (note.hidden) return updateActions();
                const out = output();
                caveat.hidden = !isBase() || folder === null;
                caveat.setText(caveat.hidden ? '' : `This Base shows up to ${state.limit}. Matches may differ.`);
                const omitted = picker.lens.tokens.filter(token => out.unsupported.includes(`${token.negate ? '-' : ''}${token.key}`))
                    .map(token => describeToken(token, schema));
                warning.hidden = !omitted.length;
                warning.setText(omitted.length ? `This Base leaves out ${omitted.map(label => `“${label}”`).join(', ')}. This Base may include more titles.` : '');
                details.setText(out.baseSummary ?? 'This Library widget keeps the query, filters and sort. It leaves out grouping.');
                details.hidden = !details.textContent;
                mechanics.hidden = !out.baseDetails;
                explanation.setText(out.baseDetails ?? '');
                confirmation.hidden = !omitted.length || folder === null;
                updateActions();
            }
            this.refreshView = () => {
                folder = deps.folder?.();
                revision = deps.folderRevision?.();
                render();
            };
            const currentScope = () => {
                if (!ownsBuilder() || this.writing || this.draft?.confirming) return false;
                if (deps.folder?.() === folder && deps.folderRevision?.() === revision) return true;
                refreshRows();
                new Notice('The media folder changed. Review the search and try again.');
                return false;
            };
            const reviewPlaylist = () => {
                this.playlistReview?.abort();
                if (!deps.read) return;
                if (folder === null) return void new Notice('Choose a media folder in settings first.');
                const lens = picker.lens, query = JSON.stringify(lens), chosen = folder, version = revision;
                this.playlistReview = new AbortController();
                const {signal: reviewSignal} = this.playlistReview;
                offerPlaylist({app, signal: reviewSignal, medium: def.key, read: deps.read, active: () => deps.active?.() !== false,
                    rows: picker.items, name: state.name.trim() || suggestLensName(def, lens, schema),
                    pending, unchanged: deps.unchanged,
                    current: () => !reviewSignal.aborted && ownsBuilder() && !this.writing && destination.value() === 'playlist' && chosen === deps.folder?.()
                        && version === deps.folderRevision?.() && query === JSON.stringify(picker.lens),
                    results: baseline => run(snapshotRows(deps.rows(), baseline), lens, schema).groups.flatMap(([, group]) => group),
                    close: file => {this.finish(); deps.opened?.(file);}});
            };
            const saveSearch = () => {
                const name = state.name.trim() || suggestLensName(def, picker.lens, schema);
                if (deps.saved.list().some(entry => entry.name === name)) {
                    new Notice('A saved search already has this name. Choose another name.');
                    nameInput?.focus();
                    return;
                }
                this.writing = true; updateActions();
                void deps.saved.save(name, serialize(picker.lens, schema)).then(() => {
                    if (ownsBuilder()) this.finish();
                    new Notice(`“${name}” → Saved searches`);
                }).catch(() => {
                    if (!ownsBuilder()) return;
                    this.writing = false; updateActions();
                    new Notice('Couldn’t save the search');
                });
            };
            const copyMarkdown = () => {
                const out = output();
                const name = state.name.trim();
                void navigator.clipboard.writeText(`### ${out.name}\n${out.block}\n`).then(() => { copiedName = name; new Notice('Markdown copied'); }, () => { new Notice('Couldn’t copy Markdown'); });
            };
            render();
        }
        refresh(): void { this.refreshView?.(); }
        onClose(): void {
            this.playlistReview?.abort();
            this.controls.abort();
            this.draft?.dispose();
            this.refreshView = null; this.contentEl.empty();
            if (builder === this) builder = null;
            if (!retired && !mobile) queueMicrotask(() => {
                const doc = buildToggle.ownerDocument;
                if (!retired && !builder && buildToggle.isConnected && deps.active?.() !== false && doc.activeElement === doc.body) {
                    buildToggle.focus({preventScroll: true});
                }
            });
            buildToggle.setAttr('aria-expanded', 'false'); buildToggle.removeClass('is-on');
        }
    }
    deps.scope.registerDomEvent(buildToggle, 'click', () => {
        if (retired || deps.active?.() === false) return;
        if (builder) { builder.close(); return; }
        const issue = queryIssue(picker.input?.value ?? '', schema);
        if (issue) {
            new Notice(issue);
            picker.input.focus({preventScroll: true});
            return;
        }
        builder = new LensBuilderModal(app);
        buildToggle.setAttr('aria-expanded', 'true'); buildToggle.addClass('is-on');
        builder.open();
    });
    if (args.sort) picker.setLens({sort: args.sort, direction: 'asc', group: ''}, {focus: false});
    if (args.build) buildToggle.click();
    else if (deps.opened) picker.input.focus({preventScroll: true});
    else {
        const key = visitKey(), initial = JSON.stringify(picker.lens);
        const cancel = returnToView(searchVisits, app, host, key, (target, place) => {
            if (retired || deps.active?.() === false || key !== visitKey() || initial !== JSON.stringify(picker.lens)) return;
            const row = picker.rows.find(candidate => candidate.file === target);
            if (row && deps.canOpen?.(target) !== false) picker.restore(row, place);
        });
        if (cancel) deps.scope.register(cancel);
    }
    // Keep results current without re-rendering (which would lose what you've typed).
    const win = root.win ?? window;
    let refreshTimer = 0;
    const refreshRows = (presentationChanged = false) => {
        if (retired || deps.active?.() === false) return;
        const fresh = deps.rows();
        indexMediaStatuses(def.key,fresh,statuses);
        rowCount = fresh.length;
        canonical = canonicalValues(schema as unknown as Schema<LibrarySchemaRow>, fresh as LibrarySchemaRow[]);
        picker.setRows(fresh, presentationChanged);
        builder?.refresh();
    };
    deps.scope.register(watchMediaLabels(app,()=>refreshRows(true),def.key));
    const signature=()=>[show('art'),show('year'),show('creator'),show('status'),show('grade'),
        widgetEnabled(app,'library','collection-search.facets'),widgetEnabled(app,'library','collection-search.preview')].join();
    let previous=signature();
    deps.scope.register(watchMediaCustomization(app,()=>{
        if (retired || deps.active?.() === false) return;
        const next=signature();
        if(previous!==next){previous=next;picker.refresh();}
    }));
    if (deps.watchRows) deps.watchRows(refreshRows);
    else deps.scope.registerEvent(app.metadataCache.on('changed', changed => {
        if (!changed.path.startsWith(`${def.folder}/`)) return;
        win.clearTimeout(refreshTimer);
        refreshTimer = win.setTimeout(refreshRows, 800);
    }));
    deps.scope.register(() => { retired = true; win.clearTimeout(refreshTimer); builder?.dispose(); picker.destroy(); });
    return picker;
}
