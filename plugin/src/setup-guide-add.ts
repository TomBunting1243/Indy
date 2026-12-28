import {ADD_TO_FINISHED, displayStatus} from './display-format';
import {button} from './kit/button';
import * as Lens from './lens';
import {statusToneOf} from './status-tone';
import {createGuideWatch} from './setup-guide-playing';
import {practicePicker, type PracticePicker, type PracticeStep} from './setup-guide-add-picker';
import {guideBase, guideFolder, guideRecord, type GuideAdd, type GuideContext, type GuideExample, type GuideMedium} from './setup-guide-model';

const media = {
    movie: {title: 'Add movie', label: 'Movies', icon: 'film', source: 'tmdb', provider: 'TMDB', initial: 'Queue',
        destinations: ['Queue', 'Backlog', 'Index', 'Completed']},
    tv: {title: 'Add TV', label: 'TV', icon: 'tv', source: 'tmdb', provider: 'TMDB', initial: 'Watching',
        destinations: ['Watching', 'Queue', 'Backlog', 'Index', 'Completed']},
    book: {title: 'Add book', label: 'Books', icon: 'book-open', source: 'search', provider: 'Search', initial: 'Queue',
        destinations: ['Reading', 'Queue', 'Backlog', 'Index']},
    game: {title: 'Add game', label: 'Games', icon: 'gamepad-2', source: 'igdb', provider: 'IGDB', initial: 'Backlog',
        destinations: ['Queue', 'Backlog', 'Index', 'In Progress']},
};

export function newGuideAdd(key: GuideMedium): GuideAdd {
    return {medium: key, source: media[key].source, query: '', destination: media[key].initial, manualTitle: ''};
}

function field(row: GuideExample, label: string) {
    return guideRecord(row).rows.find(([key]) => key === label)?.[1] ?? '';
}

function item(row: GuideExample) {
    const movie = row.medium === 'movie' && !row.manual;
    const runtime = movie ? guideRecord(row).facts.split(' · ')[1] : '';
    const badge = row.inLibrary ? row.status : '';
    return {
        key: row.id, medium: row.medium, title: row.title, year: row.year || '', cover: !row.manual,
        icon: media[row.medium].icon, badge, badgeTone: statusToneOf(badge === 'Finished' ? 'Completed' : badge),
        meta: [row.creator, runtime].filter(Boolean).join(' · '), metaShort: row.creator,
        film: movie ? {directors: [row.creator], runtime, status: badge, genres: field(row, 'Genres').split(', ')} : undefined,
    };
}

const schema = Lens.defineSchema<GuideExample>({
    fields: {
        year: {label: 'Year', type: 'number', get: row => row.year || null},
        genre: {label: 'Genre', type: 'multi', get: row => field(row, 'Genres').split(', ').filter(Boolean)},
        decade: {label: 'Decade', type: 'enum', get: row => row.year ? Lens.decadeOf(row.year) : ''},
        director: {label: 'Director', type: 'enum', get: row => row.creator},
        library: {label: 'In library', type: 'enum', get: row => row.inLibrary ? row.status : 'New'},
        status: {label: 'Status', type: 'enum', get: row => row.inLibrary ? row.status : ''},
        new: {type: 'bool', label: 'Not in library', icon: 'sparkles', get: row => !row.inLibrary},
        favorite: {type: 'bool', label: 'Favorite', get: row => !!row.favorite},
    },
    text: ['title', 'creator', row => guideBase(row), row => guideRecord(row).rows.map(([, value]) => value).join(' ')],
    sorts: [
        {key: '', label: 'Relevance', get: null}, {key: 'title', label: 'Title', get: row => row.title},
        {key: 'year', label: 'Year', get: row => row.year},
    ],
});

function quickNote(parent: HTMLElement, ctx: GuideContext, id: string) {
    const notes = ctx.state.add.quickNotes ??= {};
    const label = parent.createEl('label', {cls: 'ls-add__note jp-form-section'});
    label.createSpan({cls: 'jp-form-label', text: 'Quick note'});
    const input = label.createEl('textarea', {attr: {rows: '2', 'aria-label': 'Quick note', placeholder: 'Why this one, who recommended it…'}});
    input.value = notes[id] ?? '';
    input.addEventListener('input', () => {notes[id] = input.value;}, {signal: ctx.signal});
}

function manualRow(ctx: GuideContext): GuideExample {
    const {items, add} = ctx.state;
    let count = 1;
    while (items.some(row => row.id === 'manual-' + count)) count++;
    return {
        id: add.manualId ?? 'manual-' + count, medium: add.medium, manual: true, title: add.manualTitle.trim(),
        inLibrary: false, creator: '', year: 0, status: 'Backlog', local: false, images: [], log: [],
        episode: 0, page: 0, minutes: 0, poster: '',
    };
}

export function mountGuideAdd(parent: HTMLElement, ctx: GuideContext): void {
    const {signal, state} = ctx;
    const {add, items, receipt} = state;
    const {medium} = add;
    const config = media[medium];
    const manual = state.view === 'manual';
    const host = parent.createDiv('ls-add modal jp-modal jp-sheet library-add-sheet');
    host.dataset.folioAppearance = parent.closest<HTMLElement>('[data-folio-appearance]')?.dataset.folioAppearance ?? 'obsidian';
    const content = host.createDiv('modal-content');
    const {picker, obsidian} = practicePicker(host, signal, ctx.pickerPreferences);
    const small = parent.ownerDocument.defaultView?.matchMedia?.('(max-width: 600px)');
    const compact = () => !!small?.matches || !!parent.closest('.is-mobile');
    function layout() {
        host.toggleClass('is-compact', compact());
        host.toggleClass('has-preview-width', !manual && !compact());
    }
    layout();
    small?.addEventListener?.('change', layout, {signal});
    const saved = receipt?.kind === 'add' && items.find(row => row.id === receipt.id && row.inLibrary && row.medium === medium);
    let strip: HTMLElement | undefined;
    if (saved && receipt) {
        strip = host.createDiv('ls-add__receipt fd');
        strip.createSpan({text: receipt.message, attr: {role: 'status'}});
        button(strip, {kind: 'link', label: 'Open', signal, onClick: () => ctx.go('note', saved.id)});
        button(strip, {kind: 'link', label: 'Undo', signal, onClick: () => ctx.undo()});
    }

    // JackPicker replaces the sheet on a source change, but keeps its footer
    // through searches and selection changes. Move this single notice with it.
    function placeReceipt(root: HTMLElement) {
        if (strip) root.querySelector(':scope > .jp-foot')?.before(strip);
    }

    const manualAllowed = () => add.source !== 'local' && !(medium === 'tv' && add.destination === 'Completed');

    // Mirror the scoped Add gates on every route, including double click,
    // swipe, keyboard submission and selections restored after navigation.
    function blocked(row: GuideExample) {
        if (medium === 'tv' && row.manual && row.inLibrary) return 'Use the series note to change a show added without lookup.';
        if (medium === 'game' && row.inLibrary) {
            if (row.status === 'In progress') return 'Open the game note to finish or discard the active playthrough first.';
            if (add.source !== 'local' && add.destination !== 'In Progress') {
                return 'Already in Library. Choose In progress to start playing or switch to Library to move it.';
            }
        }
        return '';
    }

    function primary(row?: GuideExample) {
        if (medium === 'game' && add.destination === 'In Progress') {
            return manual || (row && !row.inLibrary) ? 'Add and start…' : 'Start playing…';
        }
        if (medium === 'tv' && add.destination === 'Completed') return ADD_TO_FINISHED;
        if (medium === 'movie' && add.destination === 'Completed') {
            const title = row && !manual ? watch(row).title : 'Log watch';
            return !manual && active?.hasAside ? title : title + '…';
        }
        const status = displayStatus(add.destination, medium);
        if (row?.inLibrary && status === row.status) return 'Update';
        return (row?.inLibrary ? 'Move to ' : 'Add to ') + status.toLowerCase();
    }

    function submit(row: GuideExample | undefined, fromFooter = false) {
        if (!row || signal.aborted || !host.isConnected) return;
        if (!config.destinations.includes(add.destination) || (manual && !manualAllowed())) return;
        const reason = blocked(row);
        if (reason) return ctx.hint(reason);
        if (!manual) add.picked = row.id;
        if (medium === 'game' && add.destination === 'In Progress') {
            if (row.inLibrary) ctx.go('activity', row.id);
            else {
                // The host opens Start playing after this first save. Cancelling
                // the date prompt leaves the newly created game in Backlog.
                ctx.add({...row, inLibrary: true, status: 'Backlog'}, 'Added ' + guideBase(row) + ' to Backlog');
            }
            return;
        }
        if (medium === 'tv' && add.destination === 'Completed') {
            ctx.go('finish', row.id);
            return;
        }
        const note = add.quickNotes?.[manual ? 'manual' : row.id]?.trim();
        const record = note ? {...row, note: [row.note, note].filter(Boolean).join('\n')} : row;
        if (medium === 'movie' && add.destination === 'Completed') {
            if (manual) {
                const index = items.findIndex(item => item.id === row.id);
                if (index < 0) items.push(record);
                else items[index] = record;
                add.manualId = row.id;
                ctx.go('activity', row.id);
            } else if (fromFooter && active?.hasAside && !sheetIntent && paneVisible) {
                const form = watch(row);
                if (form.valid()) form.save();
            } else openDetails(row, true);
            return;
        }
        const status = displayStatus(add.destination, medium);
        const verb = !row.inLibrary ? 'Added' : status === row.status ? 'Updated' : 'Moved';
        ctx.add({...record, inLibrary: true, status}, verb + ' ' + guideBase(row) + (verb === 'Updated' ? '' : ' to ' + status));
    }

    if (manual) {
        if (medium === 'tv' && add.destination === 'Completed') add.destination = config.initial;
        ctx.hint(saved ? 'Choose Open to see the note.' : 'Enter a title to create a note without looking it up.');
        const form = picker.form(obsidian);
        const step = picker.showStep(content, {
            obsidian, compact: compact(), title: 'Add without lookup', backText: 'Back to search', backHidden: true,
            onBack: () => ctx.back(),
            render(body: HTMLElement, api: PracticeStep) {
                const input = form.section(body, 'Title').createDiv('jp-field').createEl('input', {
                    cls: 'jp-input', attr: {type: 'text', 'aria-label': 'Title', autocomplete: 'off'},
                });
                input.value = add.manualTitle;
                const options = config.destinations.filter(value => medium !== 'tv' || value !== 'Completed')
                    .map(value => ({value, label: displayStatus(value, medium)}));
                form.chips(form.section(body, 'Add to'), options, add.destination, value => {
                    add.destination = value;
                    sync();
                }).el.setAttr('aria-label', 'Add to');
                const path = form.section(body, 'Save to').createDiv({attr: {role: 'status'}});
                const start = medium === 'game' && body.createDiv({attr: {role: 'note'},
                    text: 'Choose a start date next. If you cancel, the game stays in your backlog.'});
                if (medium === 'movie') quickNote(body, ctx, 'manual');
                function sync() {
                    if (start) start.hidden = add.destination !== 'In Progress';
                    const title = add.manualTitle.trim();
                    const duplicate = items.some(row => row.inLibrary && row.medium === medium &&
                        Lens.fold(guideBase(row)) === Lens.fold(title));
                    const invalid = (medium === 'game' && title.toLowerCase() === 'resume_session') || /[\\/:*?"<>|#^[\]]|^\.+$/.test(title);
                    const folder = guideFolder(medium);
                    const base = medium === 'tv' ? folder + '/' + title : folder;
                    path.setText(duplicate ? 'This note already exists.' : invalid ? 'Choose a valid note name.' :
                        title ? base + '/' + title + '.md' : folder);
                    api.setPrimary(add.destination === 'Completed' && medium === 'movie' ? 'Continue' : primary(),
                        !!title && !invalid && !duplicate);
                }
                input.addEventListener('input', () => {add.manualTitle = input.value; sync();}, {signal});
                sync();
            },
            onPrimary() {if (!step.primary.disabled) submit(manualRow(ctx));},
        });
        placeReceipt(step.root);
        small?.addEventListener?.('change', () => step.root.toggleClass('is-compact', compact()), {signal});
        signal.addEventListener('abort', () => step.close(), {once: true});
        step.root.querySelector<HTMLInputElement>('.jp-input')?.focus();
        return;
    }

    const queries = ctx.pickerQueries ?? new Map<string, string>();
    const watches = new Map<string, ReturnType<typeof createGuideWatch>>();
    const watch = (row: GuideExample) => {
        const form = watches.get(row.id) ?? createGuideWatch(ctx, row);
        watches.set(row.id, form);
        return form;
    };
    const logging = () => medium === 'movie' && add.destination === 'Completed';
    let paneVisible = false, sheetIntent = false;
    let showReceipt = !!saved;
    let refreshHint: (() => void) | undefined;
    let active: PracticePicker | undefined;
    let details: PracticeStep | undefined;
    let release: (() => void) | undefined;
    function closeDetails() {
        release?.();
        release = undefined;
        details?.close();
        details = undefined;
        if (active && !signal.aborted) {
            ctx.editing?.(false);
            active.root.hidden = false;
            placeReceipt(active.root);
            active.refresh();
            updatePane(true);
            (active.root.querySelector<HTMLElement>('.jp-secondary:not([hidden])') ?? active.input).focus();
        }
    }
    function openDetails(row: GuideExample, log = false) {
        if (!active || signal.aborted) return;
        if (details) closeDetails();
        ctx.editing?.(true);
        active.root.hidden = true;
        const form = log ? watch(row) : undefined;
        const step = picker.showStep(content, {
            obsidian, compact: compact(), title: form?.title ?? 'Details', backText: 'Back to search',
            onBack: () => {if (details === step) closeDetails();},
            primaryText: form?.title ?? (logging() ? 'Continue' : primary(row)),
            onPrimary() {
                if (signal.aborted || details !== step || !step.root.isConnected || step.primary.disabled) return;
                if (!form) submit(row);
                else if (form.valid()) form.save();
            },
            render(body: HTMLElement, api: PracticeStep) {
                if (form) {
                    const sync = () => api.setPrimary(form.title, form.valid());
                    form.mount(body, sync, true);
                    sync();
                } else {
                    release = active?.mountStepPreview(body, row);
                    quickNote(body, ctx, row.id);
                }
            },
        });
        details = step;
        if (form) ctx.hint('Check the date, then choose ' + form.title + '.');
        details.root.addClass('is-details');
        placeReceipt(details.root);
        details.root.querySelector<HTMLElement>('.jp-back')?.focus();
    }
    function toManual() {
        if (signal.aborted || !manualAllowed()) return;
        const text = Lens.parse(add.query, schema).text;
        if (!add.manualTitle && !/(?:^|\s)(?:\w+:\/\/|www\.|\[\[)/iu.test(text)) add.manualTitle = text;
        ctx.go('manual');
    }

    function updatePane(force = false) {
        if (!active || details || signal.aborted || (!force && paneVisible === active.hasAside)) return;
        paneVisible = active.hasAside;
        active.refreshPreview();
        active.refreshFooter();
        refreshHint?.();
    }

    function search() {
        active?.destroy();
        active = undefined;
        const local = add.source === 'local';
        const rows = items.filter(row => row.medium === medium && (local ? row.inLibrary : !row.manual));
        const selected = () => rows.find(row => row.id === add.picked);
        const restored = selected();
        if (!restored || blocked(restored)) delete add.picked;
        const titleMenu = (Object.keys(media) as GuideMedium[]).map(key => ({
            label: media[key].label, icon: media[key].icon, current: medium === key,
            onClick() {
                if (medium === key || signal.aborted) return;
                ctx.go('add', key);
            },
        }));
        function hint() {
            if (!active) return;
            const row = selected();
            const matches = active.items;
            if (row && !matches.includes(row)) return ctx.hint(guideBase(row) + ' is still selected outside these results.');
            if (showReceipt && !row) return ctx.hint('Choose Open to see the note.');
            if (row && logging() && active.hasAside) return ctx.hint('Check the date, then choose ' + watch(row).title + '.');
            if (!matches.length) {
                if (!manualAllowed()) return ctx.hint(add.query ? 'Clear the search to see the available titles.' :
                    'Switch to ' + config.provider + ' to find a title.');
                const action = compact() ? 'Manual' : 'Add without lookup';
                return ctx.hint(add.query ? 'Clear the search or choose ' + action + '.' :
                    'Choose ' + action + ' to enter your own title.');
            }
            if (matches.length === 1 && blocked(matches[0])) return ctx.hint(blocked(matches[0]));
            if (row || add.destination !== config.initial) {
                const cues: Record<string, string> = {
                    Queue: medium === 'movie' || medium === 'tv' ? 'Queue is for what’s next. Backlog is for later.' :
                        medium === 'game' ? 'Queue is for games to play next.' : 'Queue is for books to read next.',
                    Backlog: 'Backlog keeps a title for later.',
                    Index: 'Index keeps a record without putting it in your plans.',
                    Completed: medium === 'movie' ? 'Log when you watched the film.' : 'Confirm the finish date and choose an optional grade.',
                    Watching: 'Watching keeps the series in your current shows.',
                    Reading: 'Reading keeps the book in your current reads.',
                    'In Progress': 'Confirm the start date to begin a playthrough.',
                };
                return ctx.hint(cues[add.destination]);
            }
            if (local) return ctx.hint('Choose a saved title to change its status.');
            if (matches.some(match => match.id === 'movie' && !match.inLibrary)) {
                return ctx.hint('Library makes a note for each title. Choose Hitchcock’s Vertigo (1958).');
            }
            ctx.hint(matches.length === 1 ? 'Choose ' + guideBase(matches[0]) + '.' : 'Select a title and choose where it belongs.');
        }
        refreshHint = hint;
        active = picker.mount(content, {
            obsidian, Lens, schema, titleMenu, id: medium + '-add:' + add.source, title: config.title, mediaKind: medium,
            singular: medium === 'tv' ? 'show' : medium, resultsName: (local ? 'Library' : config.provider) + ' · ' + config.label,
            compact: compact(), view: compact() ? 'list' : 'grid', wideView: 'grid', multi: false,
            scopes: [{key: config.source, label: config.provider}, {key: 'local', label: 'Library'}],
            scope: add.source,
            onScope(key: string, text: string) {
                if (signal.aborted) return;
                showReceipt = false;
                queries.set(medium + ':' + add.source, text);
                add.source = key;
                add.query = queries.get(medium + ':' + key) ?? '';
                delete add.picked;
                search();
            },
            placeholder: () => local ? 'Search ' + rows.length + ' ' + config.label.toLowerCase() :
                medium === 'book' ? 'Search books by title, author or ISBN' : 'Search ' + config.provider,
            rows, item, lens: Lens.parse(add.query, schema),
            onLensChange(lens: Lens.Lens) {
                const query = Lens.serialize(lens, schema);
                if (query !== add.query) {showReceipt = false; add.query = query; hint();}
            },
            facets: local ? ['genre', 'decade', ...(medium === 'movie' ? ['director'] : []), 'status'] : ['genre', 'decade', 'library'],
            flags: local ? ['favorite'] : ['new'],
            preview: (row: GuideExample) => ({
                facts: guideRecord(row).rows.filter(([key]) => key !== 'Starring')
                    .map(([key, value]) => [key === 'Screenplay' ? 'Written by' : key, value]),
                people: field(row, 'Starring').split(', ').filter(Boolean),
            }),
            previewControls: medium === 'movie' ? (row: GuideExample, el: HTMLElement) => {
                if (!el.closest<HTMLElement>('.jp-aside')?.offsetWidth) return;
                el.addClass('library-pane-finish');
                if (logging()) watch(row).mount(el, () => {
                    if (!signal.aborted && el.isConnected && selected() === row) active?.refreshFooter();
                });
                else quickNote(el, ctx, row.id);
            } : undefined,
            checkedPreview: selected,
            isSelected: (row: GuideExample) => add.picked === row.id,
            onPick(row: GuideExample) {
                if (signal.aborted) return;
                const reason = blocked(row);
                if (reason) return ctx.hint(reason);
                showReceipt = false;
                if (add.picked === row.id) delete add.picked;
                else add.picked = row.id;
                active?.refresh();
                hint();
            },
            onConfirm: (row: GuideExample) => submit(row),
            swipe: {
                right: {label: 'Add', icon: 'plus', tone: 'blue', run: (row: GuideExample) => submit(row)},
                left: {label: 'Preview', icon: 'eye', tone: 'purple', run: (row: GuideExample) => active?.peek(row)},
            },
            empty: ({lens}: {lens: Lens.Lens}) => ({
                icon: config.icon, title: local && !rows.length ? 'No saved titles here' : 'No matching examples',
                actions: lens.text || lens.tokens.length ? [{text: 'Clear search', onClick: () => active?.setLens({text: '', tokens: []})}] : [],
            }),
            footer: {
                destinations: config.destinations, destination: () => add.destination,
                onDestination(value: string) {
                    if (signal.aborted) return;
                    showReceipt = false;
                    add.destination = value;
                    const row = selected();
                    if (row && blocked(row)) {
                        delete add.picked;
                        active?.refresh();
                    } else active?.refreshPreview();
                    hint();
                },
                primaryText: () => primary(selected()),
                primaryEnabled() {
                    const row = selected();
                    return !!row && (!logging() || !active?.hasAside || watch(row).valid());
                },
                onPrimary: () => submit(selected(), true),
                summary: () => {const row = selected(); return row ? guideBase(row) : '';},
                postSaveIdle: () => !!saved && compact() && !selected(),
                added: () => saved ? [{title: guideBase(saved), onOpen: () => ctx.go('note', saved.id)}] : [],
                secondary: () => {
                    const row = selected();
                    if (medium === 'movie' && row && active && !active.hasAside) return {text: 'Details…', run: () => openDetails(row)};
                    return manualAllowed() ? {text: 'Add without lookup', run: toManual} : null;
                },
            },
        });
        paneVisible = active.hasAside;
        placeReceipt(active.root);
        active.refreshFooter();
        hint();
    }
    search();
    // Do not turn a pending narrow “Log watch…” tap into an inline save if
    // the pane appears between pointerdown and activation.
    host.addEventListener('pointerdown', event => {
        sheetIntent = !active?.hasAside && !!(event.target as Element).closest('.jp-foot .mod-cta');
    }, {capture: true, signal});
    host.addEventListener('click', () => {sheetIntent = false;}, {signal});
    host.addEventListener('keydown', () => {sheetIntent = false;}, {capture: true, signal});
    const Observer = parent.ownerDocument.defaultView?.ResizeObserver;
    const observer = Observer && new Observer(() => updatePane());
    observer?.observe(host);
    small?.addEventListener?.('change', () => {
        active?.changeLayout(compact());
        updatePane(true);
        details?.root.toggleClass('is-compact', compact());
    }, {signal});
    parent.addEventListener('guide-dismiss', event => {
        if (details) {event.preventDefault(); closeDetails();}
        else if (active?.dismissPreview() || active?.dismissSuggestions()) event.preventDefault();
    }, {signal});
    parent.addEventListener('keydown', event => {
        if (!details || event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        closeDetails();
    }, {signal});
    signal.addEventListener('abort', () => {
        observer?.disconnect();
        if (details) closeDetails();
        active?.destroy();
    }, {once: true});
}
