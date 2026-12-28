import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {Notice, type TFile} from 'obsidian';
import {LibraryBasesRenderer} from '../src/bases-renderer';
import {EditorSurfaces} from '../src/editor-surfaces';
import {QueueJournal} from '../src/queue-journal';
import {ProductionEdits} from '../src/production-edits';
import {clearRecentChanges, recentChanges, showToast, undoRecent, undoToast} from '../src/undo-toast';
import {NoteFeedback} from '../src/undo-feedback';
import {createMockApp, installObsidianDom} from './obsidian-mock';

installObsidianDom();
const notices = vi.hoisted(() => [] as Array<{
    text: string; duration: number; hidden: boolean; containerEl: HTMLElement; messageEl: HTMLElement; buttons: Map<string, () => void>;
    show(): void; hide(): void;
}>);
vi.mock('obsidian', async importOriginal => {
    const mock = await importOriginal<typeof import('./obsidian-mock')>();
    class QueuedNotice {
        hidden = false;
        containerEl = document.createElement('div');
        messageEl = document.createElement('div');
        buttons = new Map<string, () => void>();
        constructor(readonly text: string, readonly duration: number) {notices.push(this);}
        show() {if (this.duration) window.setTimeout(() => this.hide(), this.duration);}
        hide() {this.hidden = true;}
        addButton(text: string, press: () => void) {
            this.buttons.set(text, () => {this.hide(); press();});
        }
    }
    return {...mock, Notice: QueuedNotice};
});
beforeEach(() => {vi.useFakeTimers();});
afterEach(() => {clearRecentChanges(); notices.length = 0; vi.useRealTimers();});
const settle = () => vi.advanceTimersByTimeAsync(0);

it('marks only the native Library action container among neighboring notices', () => {
    const unrelated = new Notice('Unrelated');
    showToast('Information');
    undoToast('Saved', vi.fn());
    expect(unrelated.containerEl.hasAttribute('data-library-native-action')).toBe(false);
    expect(notices[1].containerEl.hasAttribute('data-library-native-action')).toBe(false);
    expect(notices[2].containerEl.hasAttribute('data-library-native-action')).toBe(true);
    expect(notices[2].messageEl.hasAttribute('data-library-native-action')).toBe(false);
});

it('gives each queued action its full visible duration and shares one attempt with Recent changes', async () => {
    let resolve!: () => void;
    const run = vi.fn(() => new Promise<void>(done => {resolve = done;}));
    undoToast('Saved', run);
    undoToast('Another save', vi.fn());
    const [first, second] = notices;
    expect(first.text).toBe('Saved');
    expect(first.duration).toBe(8000);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(20000);
    expect(first.hidden).toBe(false);
    first.show();
    await vi.advanceTimersByTimeAsync(7999);
    expect(first.hidden).toBe(false);
    expect(run).not.toHaveBeenCalled();
    const press = first.buttons.get('Undo')!;
    press(); press();
    expect(first.hidden).toBe(true);
    await undoRecent(recentChanges()[1].id);
    expect(run).toHaveBeenCalledOnce();
    expect(notices).toHaveLength(2);
    resolve();
    await settle();
    expect(notices[2]).toMatchObject({text: 'Undone', duration: 1400});
    expect(second.hidden).toBe(false);
    expect(recentChanges().map(change => change.label)).toEqual(['Another save']);
});

it('shows refusal after dismissal without retrying stale changes or leaking adapter errors', async () => {
    const run = vi.fn(() => {throw new Error('Library: newer edits prevent Undo');});
    undoToast('Saved', run);
    const id = recentChanges()[0].id;
    const press = notices[0].buttons.get('Undo')!;
    press();
    await settle();
    expect(notices[1]).toMatchObject({text: 'Newer edits prevent Undo', duration: 6000});
    expect(notices[1].buttons.size).toBe(0);
    expect(recentChanges()[0].stale).toBe(true);
    press(); await undoRecent(id);
    expect(run).toHaveBeenCalledOnce();
});

it('offers only the verified remainder once and retains the same session entry', async () => {
    const paths = ['A.md'];
    const error = Object.assign(new NoteFeedback('Library: Undo incomplete · retry verified changes · check A.md', paths),
        {undoId: 'remaining', uncertainPaths: paths});
    const run = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce(undefined);
    showToast('Added', [{text: 'Open', run: vi.fn()}, {text: 'Undo', run, done: 'Undone'}]);
    const id = recentChanges()[0].id;
    notices[0].buttons.get('Undo')!();
    await settle();
    expect(notices[1].text).toBe('Undo incomplete · retry verified changes · check A.md');
    expect(notices[1].containerEl.hasAttribute('data-library-native-action')).toBe(true);
    expect([...notices[1].buttons.keys()]).toEqual(['Retry Undo']);
    expect(recentChanges().map(change => change.id)).toEqual([id]);
    notices[0].buttons.get('Undo')!();
    const retry = notices[1].buttons.get('Retry Undo')!;
    await undoRecent(id); retry();
    expect(run).toHaveBeenCalledTimes(2);
    expect(recentChanges()).toHaveLength(0);
    expect(notices[2].text).toBe('Undone');
    expect(notices[2].containerEl.hasAttribute('data-library-native-action')).toBe(false);
});

it('replaces only the specified progress notice and deduplicates queue completion', async () => {
    const progress = showToast('Saving', [], {duration: 0});
    const result = undoToast('Saved', () => result.done(), 'Undo', {host: progress.host});
    expect(notices[0]).toMatchObject({duration: 0, hidden: true});
    expect(notices[1]).toMatchObject({text: 'Saved', duration: 8000});
    notices[1].buttons.get('Undo')!();
    await settle();
    expect(notices.map(n => n.text)).toEqual(['Saving', 'Saved', 'Undone']);
});

it('retires explicitly coalesced controls and invalidates callbacks on unload', async () => {
    const run = vi.fn();
    const first = undoToast('Earlier', run);
    const id = recentChanges()[0].id;
    undoToast('Latest', run, 'Undo', {host: first.host});
    expect(recentChanges().map(change => change.id)).toEqual([id]);
    notices[0].buttons.get('Undo')!();
    undoToast('Inactive', run, 'Undo', {active: () => false});
    notices[2].buttons.get('Undo')!();
    clearRecentChanges();
    notices[1].buttons.get('Undo')!();
    await settle();
    expect(run).not.toHaveBeenCalled();
});

it('retains legacy controls when the host lacks addButton', async () => {
    const run = vi.fn();
    const descriptor = Object.getOwnPropertyDescriptor(Notice.prototype, 'addButton')!;
    Reflect.deleteProperty(Notice.prototype, 'addButton');
    try {
        const receipt = undoToast('Saved', run);
        expect(notices[0].containerEl.hasAttribute('data-library-native-action')).toBe(false);
        const message = receipt.host.messageEl!;
        message.querySelector('button')!.click();
        await settle();
        expect(run).toHaveBeenCalledOnce();
        expect(message.textContent).toBe('Undone');
    } finally {Object.defineProperty(Notice.prototype, 'addButton', descriptor);}
});

it('keeps persistent recovery under its controller and skips session history', async () => {
    const run = vi.fn().mockRejectedValueOnce(Object.assign(Error('Temporary failure'), {retryableUndo: true}));
    const receipt = undoToast('Recovery', run, 'Retry recovery', {duration: 0, recent: false, beside: true});
    const message = receipt.host.messageEl!;
    message.querySelector('button')!.click();
    await settle();
    await vi.advanceTimersByTimeAsync(30000);
    expect(notices[0].hidden).toBe(false);
    expect(recentChanges()).toHaveLength(0);
    message.querySelector('button')!.click();
    await settle();
    expect(run).toHaveBeenCalledTimes(2);
    expect(notices[0].hidden).toBe(true);
});

it.each([false, true])('uses the guarded writer and preserves exact note bytes (newer writing %s)', async newer => {
    const app = createMockApp();
    const before = '\uFEFF---\r\nType: Movie\r\nStatus: Queue\r\nQueue Position: 9\r\nPrivate: [one, two] # keep\r\n---\r\nMy own prose.  \r\n';
    const file = app.addFile('Library/Movies/Pier.md', before) as unknown as TFile;
    ProductionEdits.beginSession(app.app);
    await new ProductionEdits(app.app).edit(file, {'Queue Position': 2}, 'Moved');
    const saved = before.replace('Position: 9', 'Position: 2');
    expect(app.texts.get(file.path)).toBe(saved);
    const competing = saved + 'Another paragraph.\r\n';
    if (newer) app.texts.set(file.path, competing);
    const press = notices[0].buttons.get('Undo')!;
    press(); press();
    await settle();
    expect(app.texts.get(file.path)).toBe(newer ? competing : before);
    expect(app.writes).toHaveLength(newer ? 1 : 2);
    expect(notices).toHaveLength(2);
    if (newer) {
        expect(recentChanges()[0].stale).toBe(true);
        expect(notices[1].text).not.toBe('Undone');
        expect(notices[1].buttons.size).toBe(0);
    } else {
        expect(notices[1].text).toBe('Undone');
        expect(recentChanges()).toHaveLength(0);
    }
});

it('suppresses late failures after the originating session has unloaded', async () => {
    let reject!: (error: Error) => void;
    undoToast('Saved', () => new Promise<void>((_, fail) => {reject = fail;}));
    notices[0].buttons.get('Undo')!();
    clearRecentChanges();
    reject(Object.assign(new Error('Failure'), {retryableUndo: true}));
    await settle();
    expect(notices).toHaveLength(1);
    expect(recentChanges()).toHaveLength(0);
});

function queueFixture() {
    const fixture = createMockApp(), journal = new QueueJournal(fixture.app);
    const entries = ['One', 'Two', 'Three'].map((title, index) => {
        const queuePosition = (index + 1) * 10;
        const file = fixture.addFile('Library/Movies/' + title + '.md',
            '---\nType: Movie\nStatus: Queue\nQueue Position: ' + queuePosition + '\n---\nPersonal writing.\n');
        return {title, file, queuePosition, properties: {}};
    });
    const renderer = Object.assign(Object.create(LibraryBasesRenderer.prototype), {
        view: {app: fixture.app}, services: {journal}, root: document.createElement('div'),
        entries, queueWritable: true, peers: new Map(), pending: new Set(), queuePreview: new Map(),
        canOrderQueue: () => true, bookBatch: () => undefined, limited: () => false, playlistMode: () => false,
        paint: vi.fn(),
    }) as {
        move(path: string, target: number, motion?: undefined, expected?: Promise<string>): Promise<void>;
        motion: object | null;
    };
    return {...fixture, journal, renderer, paths: entries.map(entry => entry.file.path)};
}

it.each(['direct', 'editor'])('keeps the %s batch Undo when a later status save owns the journal', async surface => {
    const {app, texts, writes, journal, paths} = queueFixture();
    const [first, second, third] = paths.map(path => app.vault.getFileByPath(path)!);
    const original = new Map(texts);
    const batch = await journal.setStatuses([first, second].map(file => ({file, status: 'Watching'})));
    expect(batch.changed).toBe(2);
    if (surface === 'editor') {
        const editor = Object.assign(Object.create(EditorSurfaces.prototype), {journal});
        editor.groupNotice('Saved', batch.id);
    } else undoToast('Saved', () => journal.undo(batch.id));
    const id = recentChanges()[0].id;
    const next = journal.setStatuses([{file: third, status: 'Watching'}]);
    expect(journal.status().pending).toBe(true);
    const press = notices[0].buttons.get('Undo')!;
    press(); press();
    await next;
    await settle();
    expect(writes).toHaveLength(3);
    expect(recentChanges()[0]).toMatchObject({id, stale: false, busy: false});
    expect(notices[1].text).toContain('queue move is in progress');
    const retry = notices[1].buttons.get('Retry Undo')!;
    retry(); retry();
    await undoRecent(id);
    await settle();
    expect(writes).toHaveLength(5);
    for (const file of [first, second]) expect(texts.get(file.path)).toBe(original.get(file.path));
    expect(texts.get(third.path)).toContain('Status: Watching');
    expect(recentChanges()).toHaveLength(0);
    expect(journal.status()).toEqual({pending: false, undoEntries: 1});
});

it.each([true, false])('keeps an editor Book recovery only when the journal certifies retry (%s)', async certified => {
    const error = new Error('Library: a Book is still being saved. Try Undo again.');
    const undo = vi.fn(async (_id: string) => {}).mockRejectedValueOnce(
        certified ? Object.assign(error, {retryableUndo: true}) : error
    );
    const editor = Object.assign(Object.create(EditorSurfaces.prototype), {journal: {undo}});
    editor.groupNotice('Books saved', 'book-batch');
    const id = recentChanges()[0].id;
    notices[0].buttons.get('Undo')!();
    await settle();
    expect(recentChanges()[0]).toMatchObject({id, stale: !certified, busy: false});
    expect(notices[1].buttons.has('Retry Undo')).toBe(certified);
    await undoRecent(id);
    if (certified) {
        expect(undo.mock.calls).toEqual([['book-batch'], ['book-batch']]);
        expect(recentChanges()).toHaveLength(0);
    } else expect(undo).toHaveBeenCalledOnce();
});

it('does not retry a plain move pending error from inside a restore', async () => {
    const {app, journal, paths, writes} = queueFixture();
    const file = app.vault.getFileByPath(paths[0])!;
    const batch = await journal.setStatuses([{file, status: 'Watching'}]);
    undoToast('Saved', () => journal.undo(batch.id));
    const restore = vi.spyOn(app.vault, 'process').mockRejectedValueOnce(new Error('move pending'));
    notices[0].buttons.get('Undo')!();
    await settle();
    expect(notices[1].buttons.size).toBe(0);
    expect(recentChanges()[0].stale).toBe(true);
    await undoRecent(recentChanges()[0].id);
    expect(restore).toHaveBeenCalledOnce();
    expect(writes).toHaveLength(1);
});

it('refuses Undo during a second move, then retries the original journal entry exactly once', async () => {
    const {renderer, texts, writes, journal, paths: [first, second]} = queueFixture();
    const initial = texts.get(first);
    await renderer.move(first, 1);
    const moved = texts.get(first);
    expect(moved).not.toBe(initial);
    const id = recentChanges()[0].id;
    let release!: (value: string) => void;
    const next = renderer.move(second, 2, undefined, new Promise<string>(done => {release = done;}));
    const undo = vi.spyOn(journal, 'undo');
    const press = notices[0].buttons.get('Undo')!;
    press(); press();
    await settle();
    expect(undo).not.toHaveBeenCalled();
    expect(texts.get(first)).toBe(moved);
    expect(writes).toHaveLength(1);
    expect(notices.map(notice => notice.text)).toEqual([notices[0].text, 'A queue move is in progress. Try Undo again when it finishes.']);
    expect(recentChanges().map(change => change.id)).toEqual([id]);
    release(texts.get(second)!);
    await next;
    const movedSecond = texts.get(second);
    const retry = notices[1].buttons.get('Retry Undo')!;
    retry(); retry();
    await settle();
    expect(undo).toHaveBeenCalledExactlyOnceWith('library-queue-1');
    expect(texts.get(first)).toBe(initial);
    expect(texts.get(second)).toBe(movedSecond);
    expect(notices.map(notice => notice.text).filter(text => text === 'Undone')).toHaveLength(1);
    expect(recentChanges()).toHaveLength(1);
    expect(recentChanges()[0].id).not.toBe(id);
});

it('keeps drag refusals retryable but never retries a newer edit', async () => {
    const {renderer, texts, writes, paths: [first]} = queueFixture();
    await renderer.move(first, 1);
    const id = recentChanges()[0].id;
    renderer.motion = {};
    await undoRecent(id);
    expect(recentChanges()[0]).toMatchObject({id, stale: false, busy: false});
    expect(notices[1].text).toContain('queue move is in progress');
    renderer.motion = null;
    const later = texts.get(first) + 'New writing.';
    texts.set(first, later);
    await undoRecent(id);
    expect(notices[2].buttons.size).toBe(0);
    expect(notices[2].text).not.toBe('Undone');
    expect(recentChanges()[0]).toMatchObject({id, stale: true});
    expect(texts.get(first)).toBe(later);
    expect(writes).toHaveLength(1);
});

it('keeps the same legacy Undo through a busy refusal and succeeds only after retry', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(Notice.prototype, 'addButton')!;
    Reflect.deleteProperty(Notice.prototype, 'addButton');
    try {
        const {renderer, texts, journal, paths: [first]} = queueFixture();
        const before = texts.get(first);
        await renderer.move(first, 1);
        const id = recentChanges()[0].id;
        const message = notices[0].messageEl;
        const status = vi.spyOn(journal, 'status').mockReturnValueOnce({pending: true, undoEntries: 1});
        message.querySelector('button')!.click();
        await settle();
        expect(status).toHaveBeenCalledOnce();
        expect(message.textContent).toContain('queue move is in progress');
        expect(texts.get(first)).not.toBe(before);
        expect(recentChanges().map(change => change.id)).toEqual([id]);
        message.querySelector('button')!.click();
        await settle();
        expect(message.textContent).toBe('Undone');
        expect(texts.get(first)).toBe(before);
        expect(recentChanges()).toHaveLength(0);
    } finally {Object.defineProperty(Notice.prototype, 'addButton', descriptor);}
});
