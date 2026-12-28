import {QueueMoveInProgress} from './queue-move-in-progress';
export {QueueMoveInProgress};
import {toastMessage, undoFailure as writerUndoFailure} from './undo-feedback';
export {toastMessage} from './undo-feedback';
import {libraryMotionReduced, onLibraryMotionChange} from './motion-preference';
import {Notice, setIcon, type Workspace} from 'obsidian';
import {pulseSavedReceipt} from './save-feedback';







export interface ToastAction {
    text: string;
    run: () => unknown;
    /** Shown once `run` settles (Undo says "Undone"); without it the toast closes. */
    done?: string;
    /** Service retry controllers retain their own concurrency and lifetime; other actions keep normal press semantics. */
    live?: boolean;
}
/** The Notice (or a test double) a toast paints into. */
export interface ToastHost {
    /** A sheet owns this surface. Only its initial receipt belongs here. */
    readonly inline?: boolean;
    hide?(): void;
    setMessage?(content: string | DocumentFragment): unknown;
    containerEl?: HTMLElement;
    messageEl?: HTMLElement;
}
export interface ToastOptions {
    /** Originating runtime, independent of ordinary toast expiry/replacement or closing its sheet. */
    active?: () => boolean;
    /** Keep service-backed Undo out of the device's session history; opt other action words in explicitly. */
    recent?: boolean;
    beside?: boolean;
    replace?: Toast;
    duration?: number;
    /** The progress or coalesced receipt this result replaces. */
    host?: ToastHost;
    /** Makes the host from the first paint (WriteQueue's injectable factory). */
    create?: (content: DocumentFragment, duration: number) => ToastHost;
    doc?: Document;
}
export interface Toast {
    readonly host: ToastHost;
    /** Decorate this receipt alone, while its original successful paint remains visible. */
    pulseSaved?(kind: 'add' | 'log', origin?: Document): void;
    hide(): void;
    done(text?: string): void;
    fail(message: string): void;
    update?(label: string, actions: ToastAction[], duration?: number): void;
}

const SHOW = 8000, DONE = 1400, FAILED = 6000;
let current: (Toast & {suspend(): void}) | null = null;

type Release = () => void;
type Bind = (root: HTMLElement) => Release | undefined;
interface WindowKey {workspace: symbol; live: boolean;}
interface ToastWindow {owners: Set<{bind: Bind; workspace: symbol}>; releases: Set<Release>; key?: WindowKey;}
const windows = new WeakMap<Document, ToastWindow>();
// Keep a lifetime token, never an app or binder, with a retained Undo.
const origins = new WeakMap<RecentChange, WindowKey>();
const unclaimed: WindowKey = {workspace: Symbol(), live: false};

/** Native notices have no app. Only a window claimed by exactly one live workspace can supply a look. */
export function registerToastAppearance(workspace: Workspace, bind: Bind): Release {
    const docs = new Set<Document>(), main = workspace.containerEl.ownerDocument;
    const owner = {bind, workspace: Symbol()};
    const change = (doc: Document, add: boolean) => {
        if (!doc || docs.has(doc) === add) return;
        let scope = windows.get(doc);
        if (!scope) windows.set(doc, scope = {owners: new Set(), releases: new Set()});
        if (add) {docs.add(doc); scope.owners.add(owner);}
        else {docs.delete(doc); scope.owners.delete(owner);}
        if (!scope.owners.size) windows.delete(doc);
        if (scope.key) scope.key.live = false;
        const [only] = scope.owners;
        scope.key = scope.owners.size === 1 ? {workspace: only.workspace, live: true} : undefined;
        for (const release of [...scope.releases]) release();
    };
    change(main, true);
    workspace.iterateAllLeaves(leaf => change(leaf.getContainer?.()?.doc, true));
    const opened = workspace.on('window-open', ({doc}) => {if (docs.has(main)) change(doc, true);});
    const closed = workspace.on('window-close', ({doc}) => {if (doc !== main) change(doc, false);});
    return () => {
        workspace.offref(opened);
        workspace.offref(closed);
        for (const doc of docs) change(doc, false);
    };
}

// Native Notice uses Web Animations outside the CSS cascade. Finish the exact
// shell's effects so its own completion callbacks still remove the notice.
function settleNotice(box: HTMLElement | undefined): void {
    if (!box?.getAnimations || !libraryMotionReduced(box)) return;
    try {
        for (const effect of box.getAnimations()) {
            if (effect.pending || effect.playState === 'running') effect.finish();
        }
    } catch { /* A host effect must never block an action or dismissal. */ }
}

/** Bind only the exact nodes we painted. Leave the native message, layout and click targets alone. */
function bindContents(doc: Document, key: WindowKey, host: ToastHost, roots: HTMLElement[]): Release | undefined {
    const scope = windows.get(doc), message = host.messageEl, box = host.containerEl ?? message;
    const Observer = doc.defaultView?.MutationObserver;
    if (!scope || scope.key !== key || !message || !box || !Observer) return;
    const stack = box.parentElement, parent = stack?.parentElement, [{bind}] = scope.owners;
    const owns = () => scope.key === key && message.ownerDocument === doc && message.isConnected
        && box.parentElement === stack && stack?.parentElement === parent && box.contains(message)
        && roots.every(root => root.parentNode === message);
    if (!owns()) return;
    const releases: Release[] = [];
    let observer: MutationObserver | undefined;
    const release = () => {
        observer?.disconnect();
        scope.releases.delete(release);
        for (const unbind of releases.splice(0)) {
            try {unbind();} catch { /* Presentation cannot prevent dismissal or recovery. */ }
        }
    };
    try {
        for (const root of roots) {
            const unbind = bind(root);
            if (unbind) releases.push(unbind);
            if (!unbind || !owns()) {release(); return;}
        }
        // Notice has no dismissal event. Its whole stack can also be removed in one step.
        releases.push(onLibraryMotionChange(box, reduced => {
            if (reduced && owns()) settleNotice(box);
        }));
        observer = new Observer(records => {
            if (!owns()) release();
            else if (records.some(record => record.type === 'attributes') && box.hasClass('is-closing')) settleNotice(box);
        });
        for (const node of [message, box, stack, parent]) {
            if (node && node !== doc.documentElement) observer.observe(node, node === box ? {childList: true, attributeFilter: ['class']} : {childList: true});
        }
        scope.releases.add(release);
        return release;
    } catch {release(); return;}
}

export interface RecentChange {readonly id: number; readonly label: string; readonly action: string; readonly at: number; stale: boolean; busy: boolean;}
// The caller owns the feedback surface only for this attempt.
export type RecentFeedback = (change: RecentChange, failure?: string) => boolean;
type RecordedChange = RecentChange & {host?: ToastHost; run: () => Promise<void>; press?: (report?: RecentFeedback) => Promise<void>; options: ToastOptions};
let changes: RecordedChange[] = [], nextId = 0;
const listeners = new Set<() => void>();
const changed = () => {for (const fn of listeners) fn();};
export function recentChanges(): readonly RecentChange[] {return changes.slice();}
export function onRecentChanges(fn: () => void): () => void {listeners.add(fn); return () => {listeners.delete(fn);};}
let session = 0;
export function clearRecentChanges(): void {session++; changes = []; current?.hide(); changed();}

function undoFailure(error: unknown, label?: string): string {
    return error instanceof QueueMoveInProgress ? error.message : writerUndoFailure(error, label);
}

function retryableUndo(error: unknown): boolean {
    return error instanceof Error && (
        ('undoId' in error && typeof error.undoId === 'string' && error.undoId.length > 0)
        || ('retryableUndo' in error && error.retryableUndo === true)
    );
}

function reported(report: RecentFeedback | undefined, entry: RecentChange | undefined, failure?: string): boolean {
    if (!report || !entry) return false;
    try {return report(entry, failure);}
    catch {return false;} // A renderer failure falls back to the receipt, never to the writer.
}

export async function undoRecent(id: number, report?: RecentFeedback): Promise<void> {
    const entry = changes.find(change => change.id === id);
    if (!entry || entry.stale || entry.busy || entry.options.active?.() === false) return;
    if (entry.press) {await entry.press(report); return;}
    const owner = session;
    try {
        await entry.run();
    } catch (error) {
        if (owner !== session || entry.options.active?.() === false) return;
        const reportError = retryableUndo(error) || error instanceof Error && ('uncertainPaths' in error || 'hasPartialWrites' in error);
        const message = undoFailure(error, entry.label);
        if (reported(report, entry, message)) return;
        open(message, [], {...entry.options, host: undefined, duration: FAILED}, 'alert-circle', reportError, origins.get(entry));
        return;
    }
    if (owner !== session || entry.options.active?.() === false || reported(report, entry)) return;
    open(`Undid ${entry.label}`, [], {...entry.options, host: undefined, duration: DONE}, 'check', false, origins.get(entry));
}
export async function undoLast(): Promise<void> {
    const entry = changes.find(change => !change.stale);
    if (entry) await undoRecent(entry.id); else showToast('Nothing to undo');
}

function record(label: string, action: ToastAction, host: ToastHost, options: ToastOptions): RecordedChange {
    const prior = changes.find(change => change.host === (options.host ?? host));
    let pending: Promise<void> | undefined;
    const entry: RecordedChange = {id: prior?.id ?? ++nextId, label, action: action.text, at: Date.now(), stale: false, busy: false,
        // Dedicated inline controls expire with their sheet. History uses the normal notice route.
        host: host.inline ? undefined : host, options: host.inline ? {...options, host: undefined} : options,
        run: () => {
            if (pending) return pending;
            entry.busy = true;
            // Assign the promise before calling the closure or notifying consumers: synchronous re-entry shares it too.
            let resolve!: () => void, reject!: (error: unknown) => void;
            const attempt = new Promise<void>((done, fail) => {resolve = done; reject = fail;});
            pending = attempt;
            const done = () => {changes = changes.filter(change => change !== entry); entry.busy = false; changed(); resolve();};
            const fail = (error: unknown) => {
                entry.busy = false;
                if (retryableUndo(error)) pending = undefined;
                else entry.stale = true;
                changed();
                reject(error);
            };
            try {Promise.resolve(action.run()).then(done, fail);} catch (error) {fail(error);}
            changed();
            return attempt;
        }};
    changes = [entry, ...changes.filter(change => change !== prior)].slice(0, 50);
    return entry;
}

type Mark = '' | 'check' | 'alert-circle';

// The minimum supported host predates Notice.addButton.
interface ActionNotice extends Notice {addButton(label: string, callback: () => void): unknown;}
const nativeReceipts = new WeakMap<ToastHost, Toast>();

function actionFailure(action: ToastAction, error: unknown): string {
    return action.text === 'Undo' || action.text === 'Retry Undo' ? undoFailure(error) : toastMessage(error,
        action.text === 'Reopen' || action.text === 'Reopen draft' ? 'Couldn’t reopen the draft.' : 'Couldn’t complete that action.');
}

// Obsidian starts its clock when the notice becomes visible and hides it *before*
// calling us. The receipt and Recent changes share the writer, never the clock.
function nativeToast(label: string, actions: ToastAction[], options: ToastOptions, duration: number): Toast {
    const owner = session;
    const active = () => session === owner && options.active?.() !== false;
    if (options.host) (nativeReceipts.get(options.host) ?? options.host).hide?.();
    let host = new Notice(label, duration) as ActionNotice;
    const original = options.recent === false ? undefined : actions.find(action => action.text === 'Undo' || options.recent === true);
    const entry = original && record(label, original, host, options);
    let closed = false, busy = false;
    const close = () => {
        if (closed) return;
        closed = true;
        if (entry) entry.press = undefined;
        if (!busy) host.hide();
    };
    const result = (text: string, time: number) => {
        if (closed) return;
        close();
        if (active()) new Notice(text, time);
    };
    const toast: Toast = {
        get host() {return host;},
        hide: close,
        // WriteQueue can also confirm via done() inside the action. Wait for its promise.
        done: (text = 'Undone') => {if (!busy) result(text, DONE);},
        fail: message => result(message, FAILED),
    };
    const offer = (action: ToastAction, recorded: boolean, title = action.text) => {
        const offered = host;
        const press = async (fromHistory: boolean, report?: RecentFeedback) => {
            if (closed || busy || offered !== host || !active()) return;
            busy = true;
            const failed = (error: unknown) => {
                if (!active()) return;
                const message = actionFailure(action, error);
                if (reported(report, entry, message)) {close(); return;}
                if (closed) {
                    // A coalesced successor owns its own controls. Keep late feedback separate.
                    if (report) new Notice(message, FAILED);
                    return;
                }
                if (!retryableUndo(error)) {result(message, FAILED); return;}
                // Keep the same guarded continuation and history ID. Never replay
                // sibling actions or reconstruct the original batch.
                host = new Notice(message, FAILED) as ActionNotice;
                nativeReceipts.set(host, toast);
                if (entry) entry.host = host;
                offer(action, recorded, action.text === 'Undo' ? 'Retry Undo' : action.text);
            };
            try {
                if (fromHistory) offered.hide();
                try {await (recorded && entry ? entry.run() : action.run());}
                catch (error) {failed(error); return;}
                if (closed || !active()) return;
                if (reported(report, entry) || !action.done) close();
                else result(action.done, DONE);
            } finally {busy = false;}
        };
        offered.containerEl?.setAttribute('data-library-native-action', '');
        offered.addButton(title, () => {void press(false);});
        if (recorded && entry) entry.press = report => press(true, report);
    };
    nativeReceipts.set(host, toast);
    for (const action of actions) offer(action, action === original);
    if (entry) changed();
    return toast;
}

export function showToast(label: string, actions: ToastAction[] = [], options: ToastOptions = {}): Toast {
    if (options.replace && (current === options.replace || nativeReceipts.has(options.replace.host))) options.replace.hide();
    return open(label, actions, options, '', options.beside);
}

function open(label: string, actions: ToastAction[], options: ToastOptions, mark: Mark, beside = false, origin?: WindowKey): Toast {
    const duration = options.duration ?? SHOW;
    // Injected legacy renderers, persistent recovery and service controllers
    // retain their existing in-place controls and ownership.
    if (!options.host?.inline && !options.create && (duration > 0 || !actions.length) && !actions.some(action => action.live)
        && typeof (Notice.prototype as Partial<ActionNotice>).addButton === 'function') {
        return nativeToast(label, actions, options, duration);
    }
    const doc = options.doc ?? (typeof activeDocument === 'undefined' ? document : activeDocument), win = doc.win as Window & Pick<typeof window, 'createFragment' | 'createSpan' | 'createEl'>;
    // An expired action can finish in another window of this same registration.
    // Both windows must still be owned, and a retired origin cannot be adopted.
    const destination = windows.get(doc)?.key;
    const key = destination && (!origin || (origin.live && origin.workspace === destination.workspace)) ? destination : unclaimed;
    const owner = session;
    const active = () => session === owner && options.active?.() !== false;
    let hidden = false, settled = false, busy = false, timer = 0, pulsed = false;
    let receiptLabel: HTMLElement | undefined;
    let painted: Mark = mark;
    const paint = (text: string, icon: Mark, list: ToastAction[]): DocumentFragment => {
        const fragment = win.createFragment();
        if (icon) {const span = win.createSpan({cls: `library-toast-icon is-${icon === 'check' ? 'done' : 'failed'}`, attr: {'aria-hidden': 'true'}}); setIcon(span, icon); fragment.append(span);}
        receiptLabel = win.createSpan({cls: 'library-toast-label', text});
        painted = icon;
        fragment.append(receiptLabel);
        for (const action of list) {
            const button = win.createEl('button', {cls: 'library-toast-action', text: action.text, attr: {type: 'button'}});
            button.addEventListener('click', event => {event.stopPropagation(); void press(action);});
            fragment.append(button);
        }
        return fragment;
    };
    // Keep the host open while an action is pending, then give the result its full reading time.
    const host: ToastHost = options.host?.setMessage ? options.host : options.create ? options.create(paint(label, mark, actions), 0) : new Notice(label, 0);
    const box = host.containerEl, paintable = Boolean(host.messageEl) || typeof host.setMessage === 'function';
    let release: Release | undefined;
    const fill = (content: DocumentFragment) => {
        release?.();
        if (!host.messageEl) {host.setMessage?.(content); return;}
        const roots = [...content.children] as HTMLElement[];
        host.messageEl.replaceChildren(content);
        release = bindContents(doc, key, host, roots);
    };
    const entryAction = options.recent === false || !paintable ? undefined : actions.find(action => action.text === 'Undo' || options.recent === true);
    const entry = entryAction ? record(label, entryAction, host, options) : undefined;
    if (entry) origins.set(entry, key);
    if (entry) actions = actions.map(action => action === entryAction ? {...action, run: entry.run} : action);
    fill(paint(label, mark, actions));
    box?.addClass?.('library-toast');
    box?.toggleClass?.('is-failed', mark === 'alert-circle');
    box?.toggleClass?.('is-done', mark === 'check');
    box?.setAttribute?.('role', 'status');
    settleNotice(box);
    const failure = (message: string, alongside = false) =>
        open(message, [], {doc, create: options.create, duration: FAILED, active: options.active}, 'alert-circle', alongside, key);
    const press = (action: ToastAction, report?: RecentFeedback): Promise<void> => {
        if (hidden || settled || !active()) return Promise.resolve();
        const undoing = action.text === 'Undo' || action.text === 'Retry Undo';
        const feedback = (error: unknown) => actionFailure(action, error);
        if (action.live) {
            const failed = (error: unknown) => {if (active()) failure(feedback(error), true); else toast.hide();};
            try {return Promise.resolve(action.run()).then(() => undefined, failed);}
            catch (error) {failed(error); return Promise.resolve();}
        }
        if (busy) return Promise.resolve();
        busy = true; win.clearTimeout(timer);
        for (const button of Array.from(host.messageEl?.querySelectorAll<HTMLButtonElement>('.library-toast-action') ?? [])) button.disabled = true;
        const finish = () => {
            busy = false;
            if (!active() || reported(report, entry) || !action.done) toast.hide();
            else toast.done(action.done);
        };
        const failed = (error: unknown) => {
            busy = false;
            if (!active()) {toast.hide(); return;}
            const message = feedback(error);
            if (reported(report, entry, message)) {toast.hide(); return;}
            if (retryableUndo(error) && !hidden && paintable) {
                fill(paint(message, 'alert-circle', actions));
                box?.addClass?.('is-failed');
                if (duration > 0) timer = win.setTimeout(() => toast.hide(), FAILED);
                return;
            }
            // A toast that waits for you (a retained draft's Reopen) stays: the failure shows beside it and the action can be tried again.
            if (duration === 0 && !undoing) {
                for (const button of Array.from(host.messageEl?.querySelectorAll<HTMLButtonElement>('.library-toast-action') ?? [])) button.disabled = false;
                failure(message, true);
                return;
            }
            toast.fail(message);
        };
        try {return Promise.resolve(action.run()).then(finish, failed);} catch (error) {failed(error); return Promise.resolve();}
    };
    const toast: Toast & {suspend(): void} = {
        host,
        pulseSaved: (kind, origin) => {
            try {
                const target = receiptLabel;
                // Native notices may follow focus into another window. Never decorate there
                // on behalf of a retired or differently-owned receipt.
                if (!target || pulsed || hidden || settled || busy || painted || !active()
                    || (origin && target.ownerDocument !== origin) || !target.isConnected
                    || !(host.messageEl?.contains(target) || host.containerEl?.contains(target))) return;
                pulsed = true;
                pulseSavedReceipt(target, kind);
            } catch { /* A decoration never alters the receipt or Undo outcome. */ }
        },
        update: (text, list, keep = SHOW) => {
            if (!active()) {toast.hide(); return;}
            if (hidden || settled) return;
            win.clearTimeout(timer); fill(paint(text, '', list));
            if (keep > 0) timer = win.setTimeout(() => toast.hide(), keep);
        },
        suspend: () => {
            hidden = true;
            if (entry) entry.press = undefined;
            win.clearTimeout(timer);
            if (current === toast) current = null;
            release?.();
            release = undefined;
        },
        hide: () => {
            if (hidden) return;
            toast.suspend();
            host.hide?.();
            settleNotice(box);
        },
        // Undone says so in place for a beat, then closes.
        done: (text = 'Undone') => {
            if (!active()) {toast.hide(); return;}
            if (hidden || settled) return;
            settled = true;
            if (!paintable) {toast.hide(); return;}
            // The shorter message keeps the toast's width, so its edge doesn't jump under the finger.
            const width = box?.getBoundingClientRect().width;
            if (width) box?.setCssProps?.({'--library-toast-settled-width': `${Math.round(width)}px`});
            fill(paint(text, 'check', []));
            box?.removeClass?.('is-failed');
            box?.addClass?.('is-done');
            timer = win.setTimeout(() => toast.hide(), DONE);
        },
        // A failure needs its full time to read, which the notice's own clock may not have left: it takes this toast's place.
        fail: message => {
            if (!active()) {toast.hide(); return;}
            if (settled) return;
            settled = true;
            // A newer write's toast took this one's place while Undo ran: keep its Undo and say this failed beside it.
            if (hidden || current !== toast) {failure(message, true); return;}
            toast.hide();
            failure(message);
        },
    };
    if (!beside) {
        if (current) {if (current.host === host) current.suspend(); else current.hide();}
        current = toast;
    }
    if (duration > 0) timer = win.setTimeout(() => toast.hide(), duration);
    if (entry) {entry.press = report => press(actions.find(action => action.run === entry.run)!, report); changed();}
    return toast;
}

/** The toast every write shows: its label and, when it can be undone, Undo (or another single action, such as Remove). */
export function undoToast(label: string, undo?: () => unknown, action = 'Undo', options: ToastOptions = {}): Toast {
    return showToast(label, undo ? [{text: action, run: undo, done: action === 'Undo' ? 'Undone' : undefined}] : [], options);
}
