import {button} from './kit/button';
import {mountGuideAdd, newGuideAdd} from './setup-guide-add';
import {mountGuideArtwork} from './setup-guide-artwork';
import {mountHandbook} from './setup-guide-handbook';
import {createPractice, guideExamples, type GuideContext, type GuideExample, type GuideMedium, type GuidePractice, type GuideView, type GuideVisit} from './setup-guide-model';
import {mountGuideNote} from './setup-guide-note';
import {mountGuidePlaying} from './setup-guide-playing';
import {mountGuideQuickNote} from './setup-guide-quick-note';
import {mountGuideReading} from './setup-guide-reading';
import {mountGuideSearch} from './setup-guide-search';

interface Position {
    scroll: number;
    focus?: string;
}
interface Route extends Pick<GuidePractice, 'view' | 'id'> {
    position?: Position;
    medium?: GuideMedium;
    resume?: Pick<GuidePractice, 'add' | 'drafts' | 'search'>;
    queries?: Map<string, string>;
}

function identity(control: Element) {
    const name = control.getAttribute('data-fd-control') || control.getAttribute('aria-label') || control.textContent;
    return name ? control.tagName + ':' + name : undefined;
}

interface PickerState {
    pickerPreferences: Map<string, unknown>;
    pickerQueries: Map<string, string>;
}

function freshPicker(): PickerState {
    return {pickerPreferences: new Map(), pickerQueries: new Map()};
}

interface Session extends GuideVisit {
    manualSequence?: number;
    picker?: PickerState;
    history?: Route[];
    position?: Position;
    completed?: boolean;
    previous?: {
        state: GuidePractice; history: Route[]; picker: PickerState; draft: GuidePractice['add'];
        reset?: boolean; completed?: boolean; restore?: Position;
    };
}

function activity(parent: HTMLElement, ctx: GuideContext) {
    const {medium} = ctx.example;
    if (medium === 'tv' || medium === 'book') mountGuideReading(parent, ctx);
    else mountGuidePlaying(parent, ctx);
}

const views = {
    add: mountGuideAdd, manual: mountGuideAdd, search: mountGuideSearch, note: mountGuideNote,
    activity, finish: activity, poster: mountGuideArtwork, screenshots: mountGuideArtwork, stills: mountGuideArtwork,
    'quick-note': mountGuideQuickNote, handbook: mountHandbook,
};
const sheets = new Set<GuideView>(['poster', 'stills', 'screenshots', 'activity', 'finish', 'quick-note']);
const titles: Partial<Record<GuideView, string>> = {
    handbook: 'Library handbook', poster: 'Change poster', stills: 'Browse stills', screenshots: 'Screenshots',
};

/** Every route, draft and Undo snapshot belongs to this setup dialog alone. */
export function mountSetupGuide(parent: HTMLElement, signal: AbortSignal, tools?: HTMLElement, openHandbook = false,
    dialogTitle?: HTMLElement, visit?: GuideVisit, setup?: {replay: boolean; replayClose?: HTMLButtonElement; returnToSetup(): void}): void {
    if (signal.aborted) return;
    const session: Session = visit ?? {};
    let state = session.practice ?? createPractice();
    let picker = session.picker ?? freshPicker();
    let history = session.history ?? [];
    if (openHandbook && state.view !== 'handbook') {
        history.push({view: state.view, id: state.id});
        state.view = 'handbook';
    }
    const doc = parent.ownerDocument;
    const Controller = doc.defaultView?.AbortController ?? AbortController;
    const dialog = parent.closest('dialog');
    const safety = doc.createElement('span');
    safety.addClass('ls-workflow__safe');
    const safetyText = 'Sample art. Your vault stays unchanged';
    safety.setText(safetyText);
    dialogTitle?.after(safety);
    let screen: AbortController | undefined;
    const root = parent.createDiv('ls-workflow fd');
    const actions = tools ?? root.createDiv('library-guide-tools');
    function tool(name: string, label: string, icon: string, onClick: () => void) {
        const control = button(actions, {kind: 'quiet', label, icon, signal, onClick});
        control.addClass('ls-workflow__' + name);
        control.setAttr('aria-label', label);
        control.title = label;
        return control;
    }
    const backButton = tool('back', 'Back', 'arrow-left', back);
    const addButton = tool('add', 'Add', 'plus', () => go('add'));
    const search = tool('search', 'Search', 'search', () => go('search'));
    const handbook = tool('handbook', 'Handbook', 'book-open', () => go('handbook'));
    const reset = tool('reset', 'Reset', 'rotate-ccw', () => {
        remember(true);
        session.completed = false;
        state = createPractice();
        picker = freshPicker();
        history = [];
        render();
    });
    const setupButton = setup && tool('setup', 'Skip to setup', 'folder-plus', () => setup.returnToSetup());
    setupButton?.createSpan({cls: 'ls-workflow__short', attr: {'aria-hidden': 'true', 'data-label': setup?.replay ? 'Back' : 'Set up'}});
    const strip = root.createDiv('ls-workflow__strip');
    strip.createSpan({cls: 'ls-workflow__safe-phone', text: safetyText + '. '});
    const hint = strip.createSpan({cls: 'ls-workflow__hint', attr: {role: 'status'}});
    const notice = root.createDiv('ls-workflow__notice');
    const message = notice.createSpan({attr: {role: 'status'}});
    button(notice, {kind: 'link', label: 'Undo', signal, onClick: undo});
    const body = root.createDiv('ls-workflow__body');
    body.tabIndex = -1;

    function position(): Position {
        const target = doc.activeElement;
        return {scroll: body.scrollTop, focus: target && body.contains(target) && target !== body ? identity(target) : undefined};
    }

    // Nested drafts can outlive the item list restored by Undo.
    function nextManualId() {
        let id: string;
        do {
            session.manualSequence = (session.manualSequence ?? 0) + 1;
            id = 'manual-' + session.manualSequence;
        } while (state.items.some(item => item.id === id));
        return id;
    }

    function selectMedium(medium: GuideMedium) {
        if (state.add.medium === medium) return;
        const drafts = state.drafts ??= {};
        drafts[state.add.medium] = state.add;
        state.add = drafts[medium] ?? newGuideAdd(medium);
        delete drafts[medium];
    }

    const go: GuideContext['go'] = (view, id = view === 'add' ? state.add.medium : state.id, exercise) => {
        const next = state.items.find(item => item.id === id);
        if (!next || (view === 'note' && !next.inLibrary)) return;
        if (state.view !== view) {
            const route: Route = {view: state.view, id: state.id, position: position(), medium: state.add.medium};
            // Pointer activation on WebKit can leave focus on the prior input.
            if (view === 'quick-note' && route.position) {
                const trigger = body.querySelector('[data-tool="Note"]');
                if (trigger) route.position.focus = identity(trigger);
            }
            // An Add opened above another picker needs its own drafts, just
            // like a handbook exercise. Both still share committed titles.
            const nestedAdd = view === 'add' && history.some(entry => entry.view === 'add' || entry.view === 'manual');
            if (exercise || nestedAdd) {
                route.resume = {add: state.add, drafts: state.drafts, search: state.search};
                route.queries = picker.pickerQueries;
                picker.pickerQueries = new Map();
                state.add = exercise ? exercise.add ?? createPractice().add : newGuideAdd(next.medium);
                state.drafts = {};
                state.search = exercise?.search ?? '';
            }
            history.push(route);
        }
        if (view === 'add') selectMedium(next.medium);
        state.view = view;
        state.id = id;
        render();
    };

    function back() {
        const previous = history.pop();
        if (!previous) return;
        const from = state.view;
        if (previous.queries) picker.pickerQueries = previous.queries;
        if (previous.resume) Object.assign(state, previous.resume);
        else if (previous.medium) selectMedium(previous.medium);
        state.view = previous.view;
        state.id = previous.id;
        render(previous.position);
        if (from === 'handbook' && !handbook.hidden) handbook.focus();
    }

    function remember(reset = false, restore?: Position) {
        const snapshot = structuredClone(state);
        delete snapshot.receipt;
        session.previous = {state: snapshot, history: history.slice(), draft: state.add, restore, reset, completed: session.completed,
            picker: {pickerPreferences: picker.pickerPreferences, pickerQueries: new Map(picker.pickerQueries)}};
    }

    function undo() {
        const previous = session.previous;
        if (!previous) return;
        session.completed = previous.completed;
        delete session.previous;
        if (state.receipt?.kind === 'change') {
            // An Add draft may have been edited since this note was saved.
            // Only the committed record belongs to this Undo.
            const original = previous.state.items.find(item => item.id === state.receipt?.id);
            if (original) state.items = state.items.map(item => item.id === original.id ? original : item);
            delete state.receipt;
        } else {
            const pending = previous.draft;
            ({state, history, picker} = previous);
            if (!previous.reset && state.view === 'manual' && (pending.manualTitle || pending.quickNotes?.manual)) {
                // A new title and its note must stay together.
                state.add = pending;
            } else if (!previous.reset) {
                // Preserve new fields entered after Add while restoring the
                // submitted selection and its consumed drafts from the snapshot.
                if (pending.quickNotes) state.add.quickNotes = {...state.add.quickNotes, ...pending.quickNotes};
                if (pending.watchDrafts) state.add.watchDrafts = {...state.add.watchDrafts, ...pending.watchDrafts};
            }
        }
        render(previous.restore);
    }

    // Committing a sheet returns to the note or picker beneath it. Undo restores
    // that same screen with the original item, query, destination and selection.
    function returnFromSheet() {
        while (sheets.has(state.view)) {
            const previous = history.pop();
            if (!previous) break;
            state.view = previous.view;
            state.id = previous.id;
        }
    }

    function save(patch: Partial<GuideExample>, text: string) {
        const item = state.items.find(candidate => candidate.id === state.id);
        if (!item?.inLibrary) return;
        const restore = state.view === 'quick-note' ? history.at(-1)?.position : undefined;
        returnFromSheet();
        if (state.view === 'add' && (item.medium === 'movie' || item.medium === 'tv')) {
            const quickNote = state.add.quickNotes?.[item.id]?.trim();
            const updated = {...item, ...patch};
            if (quickNote) updated.note = [updated.note, quickNote].filter(Boolean).join('\n');
            add(updated, text);
            return;
        }
        if (state.view !== 'note') history.push({view: state.view, id: state.id});
        state.view = 'note';
        state.id = item.id;
        remember(false, restore);
        Object.assign(item, patch);
        session.completed = true;
        state.receipt = {id: item.id, kind: 'change', message: text};
        render(restore);
    }

    function add(item: GuideExample, text: string) {
        const index = state.items.findIndex(candidate => candidate.id === item.id);
        returnFromSheet();
        const manual = state.view === 'manual';
        const startGame = manual && !state.items[index]?.inLibrary && item.medium === 'game' &&
            item.status === 'Backlog' && state.add.destination === 'In Progress';
        if (!manual) state.view = 'add';
        remember();
        const added = {...item, inLibrary: true};
        if (index < 0) state.items.push(added);
        else state.items[index] = added;
        state.id = item.id;
        delete state.add.picked;
        if (state.add.quickNotes) delete state.add.quickNotes[manual ? 'manual' : item.id];
        delete state.add.watchDrafts?.[item.id];
        if (manual) {
            state.add.manualTitle = '';
            delete state.add.manualId;
        }
        session.completed = true;
        state.receipt = {id: item.id, kind: 'add', message: text};
        // The title already exists when Start playing opens. Cancel returns
        // to the Backlog receipt, which can still undo the original Add.
        if (startGame) go('activity', item.id);
        else render();
    }

    function render(restore?: Position) {
        screen?.abort();
        screen = new Controller();
        const active = screen.signal;
        const {view, id, receipt} = state;
        const example = state.items.find(candidate => candidate.id === id)!;
        const sheet = sheets.has(view);
        root.dataset.view = view;
        if (dialog) dialog.dataset.view = view;
        dialogTitle?.setText(titles[view] ?? 'Practice');
        // On replay, both header exits lead to setup. Keep unfinished form
        // fields on this screen until the user saves or dismisses the form.
        const editing = (busy: boolean) => {
            if (active.aborted) return;
            const hidden = sheet || busy;
            if (setupButton) setupButton.hidden = hidden;
            if (setup?.replayClose) setup.replayClose.hidden = hidden;
        };
        editing(false);
        if (setupButton) {
            const label = setup?.replay ? 'Back to setup' : session.completed ? 'Set up collections' : 'Skip to setup';
            setupButton.querySelector('.fd-btn__label')?.setText(label);
            setupButton.setAttr('aria-label', label);
            setupButton.title = label;
        }
        backButton.hidden = !history.length || view === 'manual';
        const origin = history.at(-1)?.view;
        addButton.hidden = sheet || view === 'add' || view === 'manual' || (view === 'note' && origin === 'add');
        search.hidden = sheet || view === 'search';
        handbook.hidden = sheet || view === 'handbook';
        reset.hidden = sheet;
        const change = view === 'note' && receipt?.id === id && receipt.kind === 'change';
        const didReset = session.previous?.reset && view === 'add';
        notice.hidden = !change && !didReset;
        message.setText(change ? receipt.message : didReset ? 'Practice reset' : '');
        let cue = '';
        let temporary: AbortSignal | undefined;
        hint.setText('');
        body.empty();
        body.scrollTop = parent.scrollTop = 0;
        (view === 'handbook' && !backButton.hidden ? backButton : dialogTitle ?? body).focus();
        views[view](body, {
            signal: active, state, example, ...picker,
            editing, nextManualId,
            go: (next, target, exercise) => {if (!active.aborted) go(next, target, exercise);},
            back: () => {if (!active.aborted) back();},
            save: (patch, text) => {if (!active.aborted) save(patch, text);},
            add: (item, text) => {if (!active.aborted) add(item, text);},
            undo: () => {if (!active.aborted) undo();},
            hint: text => {
                if (active.aborted) return;
                cue = text;
                if (!temporary) hint.setText(text);
            },
            tempHint: (text, owner) => {
                if (active.aborted || owner.aborted) return;
                temporary = owner;
                hint.setText(text);
                owner.addEventListener('abort', () => {
                    if (active.aborted || temporary !== owner) return;
                    temporary = undefined;
                    hint.setText(cue);
                }, {once: true, signal: active});
            },
        });
        if (restore?.focus) {
            const controls = body.querySelectorAll<HTMLElement>('button, input, textarea, select, [tabindex]');
            const target = Array.from(controls).find(el => !el.closest('[hidden]') && identity(el) === restore.focus);
            target?.focus({preventScroll: true});
        }
        if (restore) body.scrollTop = restore.scroll;
    }

    dialog?.addEventListener('cancel', event => {
        if (event.target !== dialog || event.defaultPrevented) return;
        const EventClass = doc.defaultView?.Event ?? Event;
        if (!body.dispatchEvent(new EventClass('guide-dismiss', {cancelable: true}))) {
            event.preventDefault();
        } else if (history.length) {
            event.preventDefault();
            back();
        }
    }, {capture: true, signal});
    signal.addEventListener('abort', () => {
        session.position = position();
        screen?.abort();
        if (setup?.replayClose) setup.replayClose.hidden = false;
        safety.remove();
        if (dialog) delete dialog.dataset.view;
        session.practice = state;
        session.picker = picker;
        session.history = history;
        const selected = state.items.find(item => item.id === state.id);
        session.selected = selected?.medium ?? state.add.medium;
        const examples = guideExamples();
        for (const item of state.items) {
            if (item.id === item.medium) examples[item.medium] = item;
        }
        session.examples = examples;
    }, {once: true});
    render(session.position);
}
