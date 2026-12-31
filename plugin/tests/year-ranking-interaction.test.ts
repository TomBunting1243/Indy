import {afterEach, expect, it, vi} from 'vitest';
import {Menu, type BasesView, type TFile} from 'obsidian';
import {createYearView, type YearServices, type YearView} from '../src/year-views';
import {captureOrderScope} from '../src/base-order';
import {LEGACY_MEDIA_FOLDERS, type MediaFolderRevision} from '../src/media-folders';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {ProductionEdits} from '../src/production-edits';
import {QueueJournal} from '../src/queue-journal';
import {createMockApp, installObsidianDom, TFolder} from './obsidian-mock';

installObsidianDom();
const views: YearView[] = [];
afterEach(() => {
    for (const view of views.splice(0)) view.unload();
    document.body.replaceChildren();
});

const rect = (top: number, height: number) => ({top, bottom: top + height, height, left: 0, right: 400, width: 400, x: 0, y: top, toJSON: () => ({})});
type Medium = keyof typeof LEGACY_MEDIA_FOLDERS;

function fixture(kind: Medium, staleCache = false) {
    const h = createMockApp(), folder = LEGACY_MEDIA_FOLDERS[kind];
    h.files.set(folder, new TFolder(folder));
    const revision: MediaFolderRevision = {revision: 1, selection: undefined};
    const read = () => revision;
    let refresh: ((paths: string[]) => void) | undefined;
    const root = document.body.createDiv();
    root.getBoundingClientRect = () => rect(0, 300);
    Object.assign(root, {setPointerCapture() {}, releasePointerCapture() {}});
    const files = ['A', 'B', 'C'].map((title, i) => h.addFile(folder + '/' + title + '.md',
        ['---', 'Type: ' + kind, 'Title: ' + title, 'Status: Completed', 'Rating: ' + (i === 2 ? 'B' : 'A'),
            'Date Completed: 2026-12-01', 'Cover: https://example.invalid/a.jpg',
            ...(i < 2 ? ['Year Rank: ' + (i + 1)] : []),
            'tags: [own]', 'custom: yes # preserve this comment', '---', 'My personal review.', ''].join('\r\n')) as unknown as TFile);
    const before = new Map(h.texts), cache = new Map(before);
    const fields = (file: TFile) => splitMediaFrontmatter((staleCache ? cache : h.texts).get(file.path)!).fm;
    const member = vi.fn((medium: Medium, file: TFile) => medium === kind && files.includes(file));
    Object.assign(h.app.vault, {configDir: '.obsidian', getFolderByPath: (path: string) => h.files.get(path) ?? null,
        readBinary: async (file: TFile) => new TextEncoder().encode(h.texts.get(file.path)).buffer});
    Object.assign(h.raw.metadataCache, {getFileCache: (file: TFile) => ({frontmatter: fields(file)})});
    ProductionEdits.beginSession(h.app, {scopedBooks: true, readMediaFolders: read});
    const journal = new QueueJournal(h.app);
    const entries = {data: files.map(file => ({file}))};
    const base = {data: entries, config: {get: () => undefined}} as unknown as BasesView;
    const receipts: string[] = [];
    const editMany = vi.fn<YearServices['editMany']>(async (items, _label, scope, peers) => {
        if (!scope) throw Error('The selection changed');
        const receipt = await journal.setYearRanks(items.map(({file, patch, expectedPath, expectedRank, expectedMedium}) =>
            ({file, rank: patch['Year Rank'] === undefined ? null : Number(patch['Year Rank']), expectedPath, expectedRank, expectedMedium})),
        scope, peers);
        receipts.push(receipt.id);
        return receipt;
    });
    const services: YearServices = {
        app: h.app, images: {display: raw => typeof raw === 'string' ? raw : '', local: () => null},
        watchOrder: listener => {refresh = listener; return () => {refresh = undefined;}},
        orderMember: member, captureBooks: active => captureOrderScope(h.app, read, active, member),
        editMany, today: () => '2026-12-31'
    };
    const view = createYearView('ranking', base, root, services);
    views.push(view);
    view.update();
    const rows = () => [...root.querySelectorAll<HTMLElement>('.library-year-row:not(.library-queue-ghost)')];
    const ordered = () => rows().map(row => row.dataset.path);
    const pointer = (target: HTMLElement, type: string, y: number) => {
        const event = new MouseEvent(type, {bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: y});
        Object.assign(event, {pointerId: 1, pointerType: 'mouse'});
        target.dispatchEvent(event);
    };
    const grab = () => {
        rows().forEach((row, i) => {row.getBoundingClientRect = () => rect(i * 68, 68);});
        pointer(rows()[0]!.querySelector<HTMLElement>('.library-queue-handle')!, 'pointerdown', 34);
        pointer(root, 'pointermove', 102);
    };
    const drop = () => pointer(root, 'pointerup', 102);
    const catchUp = () => {
        for (const [path, content] of h.texts) cache.set(path, content);
        refresh?.(files.map(file => file.path));
        view.update();
    };
    return {...h, root, files, rows, ordered, before, view, entries, editMany, journal, member, receipts, grab, drop, catchUp, fields,
        refresh: (paths: string[]) => refresh?.(paths)};
}

it.each(['movie', 'tv', 'book', 'game'] as const)('pointer drop persists year order for %s, preserving personal Markdown and exact Undo', async kind => {
    const h = fixture(kind);
    expect(h.ordered()).toEqual(h.files.slice(0, 2).map(file => file.path));
    const initial = h.rows().map(row => ({row, cover: row.querySelector('img')}));
    const tray = h.root.querySelector('.library-year-chip');
    h.grab();
    expect(h.root.querySelector('.library-queue-ghost')).not.toBeNull();
    h.view.update(); // an ordinary Bases update during pickup must not invalidate the gesture
    h.drop();
    await vi.waitFor(() => expect(h.receipts).toHaveLength(1));
    expect(h.editMany).toHaveBeenCalledOnce();
    expect(h.rows()).toEqual([initial[1]!.row, initial[0]!.row]);
    expect(h.rows()[0]!.querySelector('img')).toBe(initial[1]!.cover);
    expect(h.rows()[1]!.querySelector('img')).toBe(initial[0]!.cover);
    expect(h.root.querySelector('.library-year-chip')).toBe(tray);
    const [a, b, c] = h.files;
    expect(h.texts.get(a.path)).toBe(h.before.get(a.path)!.replace('Year Rank: 1', 'Year Rank: 2'));
    expect(h.texts.get(b.path)).toBe(h.before.get(b.path)!.replace('Year Rank: 2', 'Year Rank: 1'));
    expect(h.texts.get(c.path)).toBe(h.before.get(c.path));
    await h.journal.retryYearRank(h.receipts[0]!);
    for (const file of h.files) expect(h.texts.get(file.path)).toBe(h.before.get(file.path));
});

it('does not tear down covers or focused handles for equal-state Bases updates and still displays changed metadata', () => {
    const h = fixture('movie');
    const row = h.rows()[0]!, handle = row.querySelector<HTMLElement>('.library-queue-handle')!, image = row.querySelector('img');
    expect(image).not.toBeNull();
    handle.focus();
    for (let i = 0; i < 5; i++) h.view.update();
    expect(h.rows()[0]).toBe(row);
    expect(h.rows()[0]!.querySelector('img')).toBe(image);
    expect(document.activeElement).toBe(handle);
    const a = h.files[0]!;
    h.texts.set(a.path, h.before.get(a.path)!.replace('Rating: A', 'Rating: C').replace('Title: A', 'Title: A updated'));
    h.view.update();
    expect(h.rows()[0]!.querySelector('.library-queue-title')?.textContent).toBe('A updated');
    expect(h.rows()[0]!.querySelector('.library-year-grade')?.textContent).toBe('C');
    expect(h.editMany).not.toHaveBeenCalled();
});

it.each(['rank', 'membership', 'results'] as const)('refuses a drop if a peer changed %s during the gesture, preserving notes', async scenario => {
    const h = fixture('movie');
    const peer = h.files[1]!;
    h.grab();
    if (scenario === 'rank') h.texts.set(peer.path, h.before.get(peer.path)!.replace('Year Rank: 2', 'Year Rank: 9'));
    if (scenario === 'membership') h.member.mockImplementation((_medium, file) => file !== peer);
    if (scenario === 'results') h.entries.data = h.entries.data.filter(entry => entry.file !== peer);
    const afterExternalChange = new Map(h.texts);
    h.view.update();
    h.drop();
    await vi.waitFor(() => expect(h.root.querySelector('.library-queue-ghost')).toBeNull());
    expect(h.editMany).not.toHaveBeenCalled();
    expect(h.writes).toHaveLength(0);
    expect(h.texts).toEqual(afterExternalChange);
});

function captureMenu() {
    const actions = new Map<string, () => void>();
    Menu.prototype.addSeparator = function() {return this;};
    vi.spyOn(Menu.prototype, 'addItem').mockImplementation(function(this: Menu, build) {
        let label = '';
        const item = {
            setTitle(value: string) {label = value; return this;},
            setIcon() {return this;},
            onClick(callback: () => void) {actions.set(label, callback); return this;}
        };
        build(item as unknown as Parameters<typeof build>[0]);
        return this;
    });
    return actions;
}

it('retains a context-menu move through a harmless data refresh', async () => {
    const h = fixture('game'), actions = captureMenu();
    h.rows()[0]!.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}));
    expect(actions.has('Move down')).toBe(true);
    h.view.update();
    actions.get('Move down')!();
    await vi.waitFor(() => expect(h.receipts).toHaveLength(1));
    expect(h.texts.get(h.files[0]!.path)).toContain('Year Rank: 2');
});

it('rejects a captured context-menu move when a peer changes rank on disk', () => {
    const h = fixture('game'), actions = captureMenu();
    h.rows()[0]!.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}));
    const peer = h.files[1]!;
    const external = h.before.get(peer.path)!.replace('Year Rank: 2', 'Year Rank: 9');
    h.texts.set(peer.path, external);
    h.view.update();
    actions.get('Move down')!();
    expect(h.editMany).not.toHaveBeenCalled();
    expect(h.writes).toHaveLength(0);
    expect(h.texts.get(peer.path)).toBe(external);
});

it('shows a saved rank while its cache is stale, blocks competing interaction, then resumes after acknowledgement', async () => {
    const h = fixture('book', true);
    const a = h.files[0]!, b = h.files[1]!, c = h.files[2]!;
    const rank = h.root.querySelector<HTMLButtonElement>('.library-year-rank')!;
    rank.click();
    rank.click(); // accidental double tap while saving
    await vi.waitFor(() => expect(h.receipts).toHaveLength(1));
    expect(h.editMany).toHaveBeenCalledOnce();
    expect(h.ordered()).toEqual([a.path, b.path, c.path]);
    h.view.update();
    expect(h.ordered()).toEqual([a.path, b.path, c.path]);
    const move = () => h.rows()[0]!.querySelector<HTMLElement>('.library-queue-handle')!
        .dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true, cancelable: true}));
    move();
    expect(h.editMany).toHaveBeenCalledOnce();
    expect(h.root.getAttribute('aria-busy')).toBe('true');
    h.catchUp();
    expect(h.root.getAttribute('aria-busy')).toBe('false');
    expect(h.texts.get(c.path)).toContain('Year Rank: 3');
    move();
    await vi.waitFor(() => expect(h.receipts).toHaveLength(2));
    expect(h.texts.get(a.path)).toContain('Year Rank: 2');
});

it('lets the journal refuse raw rank changes not yet visible to Obsidian metadata, leaving competing edits intact', async () => {
    const h = fixture('movie', true), peer = h.files[1]!;
    const competing = h.before.get(peer.path)!.replace('Year Rank: 2', 'Year Rank: 9') + 'A new paragraph.\r\n';
    h.texts.set(peer.path, competing);
    h.rows()[0]!.querySelector<HTMLElement>('.library-queue-handle')!
        .dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true, cancelable: true}));
    expect(h.editMany).toHaveBeenCalledOnce(); // stale cache cannot know yet; the guarded byte writer still can
    await vi.waitFor(() => expect(h.root.getAttribute('aria-busy')).toBe('false'));
    expect(h.receipts).toHaveLength(0);
    expect(h.writes).toHaveLength(0);
    expect(h.texts.get(peer.path)).toBe(competing);
    const a = h.files[0]!;
    expect(h.texts.get(a.path)).toBe(h.before.get(a.path));
    h.catchUp();
    expect(h.ordered()).toEqual([a.path, peer.path]);
});

it('keeps existing artwork after adding and removing a rank, and retained row controls use the current order', async () => {
    const h = fixture('movie'), a = h.files[0]!, b = h.files[1]!, c = h.files[2]!;
    const initial = h.rows().map(row => ({row, cover: row.querySelector('img')}));
    h.root.querySelector<HTMLButtonElement>('.library-year-rank')!.click();
    await vi.waitFor(() => expect(h.receipts).toHaveLength(1));
    expect(h.ordered()).toEqual([a.path, b.path, c.path]);
    expect(h.rows()[0]).toBe(initial[0]!.row);
    expect(h.rows()[1]).toBe(initial[1]!.row);
    expect(h.rows()[0]!.querySelector('img')).toBe(initial[0]!.cover);
    const actions = captureMenu();
    h.rows()[1]!.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}));
    actions.get('Remove rank')!();
    await vi.waitFor(() => expect(h.receipts).toHaveLength(2));
    expect(h.ordered()).toEqual([a.path, c.path]);
    expect(h.rows()[0]).toBe(initial[0]!.row);
    h.root.querySelector<HTMLButtonElement>('.library-year-rank')!.click();
    await vi.waitFor(() => expect(h.receipts).toHaveLength(3));
    expect(h.ordered()).toEqual([a.path, b.path, c.path]);
    expect(h.rows()[0]).toBe(initial[0]!.row);
});

it('coalesces partially restored ranks without flashing a tie banner and still reveals genuine external ties', async () => {
    const h = fixture('movie'), a = h.files[0]!, b = h.files[1]!;
    const originalRow = h.rows()[0]!;
    // Undo can publish one restored rank before its peer, even after the journal has written both.
    h.texts.set(a.path, h.before.get(a.path)!.replace('Year Rank: 1', 'Year Rank: 2'));
    h.view.update();
    expect(h.root.querySelector('.library-year-banner')).toBeNull();
    expect(h.rows()[0]).toBe(originalRow);
    h.rows()[0]!.querySelector<HTMLElement>('.library-queue-handle')!
        .dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true, cancelable: true}));
    expect(h.editMany).not.toHaveBeenCalled();
    h.texts.set(b.path, h.before.get(b.path)!.replace('Year Rank: 2', 'Year Rank: 1'));
    h.view.update();
    expect(h.ordered()).toEqual([b.path, a.path]);
    expect(h.root.querySelector('.library-year-banner')).toBeNull();
    h.texts.set(b.path, h.before.get(b.path)!);
    h.view.update();
    expect(h.root.querySelector('.library-year-banner')).toBeNull();
    await vi.waitFor(() => expect(h.root.querySelector('.library-year-banner')).not.toBeNull(), {timeout: 1500});
    expect(h.rows()[0]!.dataset.path).toBe(a.path);
    expect(h.writes).toHaveLength(0);
});
