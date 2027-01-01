import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {createMockApp, installObsidianDom, type Scope, Setting, SettingGroup, TextAreaComponent, TextComponent, TFolder} from './obsidian-mock';
import {createStandardFolders, previewStandardFolders} from '../src/setup-standard-folders';
import {setupPreference} from '../src/setup-preference';
import {mountLibrarySetup} from '../src/library-setup';
import {hubMarkdown} from '../src/hub-markdown';
import {MEDIA_LIBRARIES} from '../src/library-nav';
import {openSetupMetadata} from '../src/setup-metadata';
import {createSetupPages, previewSetupPages, type SetupPage} from '../src/setup-pages';

vi.mock('../src/setup-standard-folders', () => ({createStandardFolders: vi.fn(), previewStandardFolders: vi.fn()}));
vi.mock('../src/setup-preference', () => ({setupPreference: vi.fn()}));
vi.mock('../src/setup-metadata', () => ({openSetupMetadata: vi.fn()}));
vi.mock('../src/setup-pages', () => ({previewSetupPages: vi.fn(), createSetupPages: vi.fn()}));

installObsidianDom();
const proto = HTMLDialogElement.prototype;
const original = Object.getOwnPropertyDescriptors(proto);
const fixtures: Array<() => void> = [];
function pendingWrite() {
    let resolve!: (value: SetupPage[]) => void;
    const promise = new Promise<SetupPage[]>(done => {resolve = done;});
    return {resolve, promise};
}
const available = (): SetupPage[] => MEDIA_LIBRARIES.map(({path}) => ({path, status: 'ready'}));
beforeEach(() => {
    // The production Add picker renders result metadata with Obsidian’s appendText.
    if (!HTMLElement.prototype.appendText) {
        Object.defineProperty(HTMLElement.prototype, 'appendText', {
            configurable: true, value(this: HTMLElement, text: string) {this.append(text);},
        });
        fixtures.push(() => {Reflect.deleteProperty(HTMLElement.prototype, 'appendText');});
    }
    Object.defineProperties(proto, {
        showModal: {configurable: true, value(this: HTMLDialogElement) {this.open = true;}},
        close: {configurable: true, value(this: HTMLDialogElement) {this.open = false;}},
    });
    vi.mocked(previewSetupPages).mockResolvedValue(available());
    vi.mocked(openSetupMetadata).mockReturnValue(vi.fn());
});
afterEach(() => {
    fixtures.splice(0).forEach(dispose => dispose());
    document.body.replaceChildren();
    vi.resetAllMocks();
    for (const key of ['showModal', 'close'] as const) {
        if (original[key]) Object.defineProperty(proto, key, original[key]!);
        else Reflect.deleteProperty(proto, key);
    }
});

function setup(first = false, missing?: 'movie', quick = false, modalOnly = false, handbook = false, scopes?: Scope[], configured = false) {
    const f = createMockApp();
    if (scopes) Object.assign(f.app, {keymap: {
        pushScope: (scope: Scope) => scopes.push(scope),
        popScope: (scope: Scope) => expect(scopes.pop()).toBe(scope),
    }});
    const folder = new TFolder('Library/Movies');
    f.files.set(folder.path, folder);
    Object.assign(f.app.vault, {
        configDir: '.obsidian', getAllLoadedFiles: () => [...f.files.values()],
        getAllFolders: () => [folder], getFolderByPath: (path: string) => path === folder.path ? folder : null,
    });
    const activeTab = {containerEl: document.body.createDiv()};
    if (modalOnly) activeTab.containerEl.remove();
    const setting = {activeTab, modalEl: document.body.createDiv(), close: vi.fn(), containerEl: document.createElement('div')};
    const mediaCommands = {canRun: vi.fn(() => true), run: vi.fn(async () => {})};
    if (quick) {
        Object.assign(f.app.vault, {getRoot: () => new TFolder('/'), adapter: {exists: async () => false}});
        Object.assign(f.app, {setting});
    }
    const release = vi.fn(), saveMediaFolders = vi.fn().mockResolvedValue({kind: 'saved'});
    const readMediaFolders = vi.fn();
    if (configured) readMediaFolders.mockResolvedValue({version: 1, paths: {movie: 'Library/Movies'}});
    const dispose = mountLibrarySetup(document.body, {app: f.app, readMediaFolders, saveMediaFolders, mediaCommands: mediaCommands as unknown as import('../src/media-commands').MediaCommandController}, () => true, release, missing, first, handbook);
    fixtures.push(dispose);
    return {...f, setting, mediaCommands, release, saveMediaFolders, dispose, dialog: document.querySelector<HTMLDialogElement>('.library-setup')!};
}
function find(name: string) {
    return [...document.querySelectorAll('button')].find(el => !el.closest('[hidden]') &&
        (el.getAttribute('aria-label') === name || (el.querySelector('.fd-row__title') ?? el).textContent === name));
}
const click = (name: string) => find(name)!.click();
const folderReady = () => vi.waitFor(() => expect(find('Save folders')?.disabled).toBe(false));
const boxes = () => [...document.querySelectorAll<HTMLInputElement>('.library-page-row input')];

it.each(['Start a library', 'Use existing notes'])('advances %s only after successful Save folders', async intent => {
    const f = setup();
    click(intent);
    await folderReady();
    click('Cancel');
    expect(document.activeElement).toBe(find(intent));
    expect(openSetupMetadata).not.toHaveBeenCalled();
    click(intent);
    await folderReady();
    f.saveMediaFolders.mockResolvedValueOnce({kind: 'failed'});
    click('Save folders');
    await folderReady();
    expect(openSetupMetadata).not.toHaveBeenCalled();
    click('Save folders');
    await vi.waitFor(() => expect(openSetupMetadata).toHaveBeenCalledOnce());
    const [, , active, saved, complete] = vi.mocked(openSetupMetadata).mock.calls[0];
    expect(saved && active()).toBe(true);
    expect(f.dialog.open).toBe(false);
    f.dialog.dispatchEvent(new Event('close'));
    complete('pages');
    f.dialog.dispatchEvent(new Event('close'));
    expect(active()).toBe(false);
    expect(f.dialog.open).toBe(true);
    expect(f.release).not.toHaveBeenCalled();
    click('Skip pages');
    click('Done');
    expect(f.release).toHaveBeenCalledOnce();
    expect(createSetupPages).not.toHaveBeenCalled();
});

it.each([false, true])('bypasses the guide and returns to Add after a targeted reconnect, first=%s', async first => {
    const f = setup(first, 'movie', true);
    expect(find('Skip to setup')).toBeUndefined();
    expect(find('Set up collections')).toBeUndefined();
    expect(find('How Indy works')).toBeUndefined();
    click('Use existing notes');
    await folderReady();
    click('Save folders');
    await vi.waitFor(() => expect(f.release).toHaveBeenCalledOnce());
    expect(openSetupMetadata).not.toHaveBeenCalled();
});

it('keeps deferral on first enable only, returns from metadata and dismisses with Escape or close', () => {
    const first = setup(true);
    click('Skip to setup');
    expect(first.dialog.textContent).toContain('To return, run Indy: Set up collections from the command palette.');
    click('Not now');
    expect(first.release).toHaveBeenCalledOnce();
    const f = setup();
    expect(find('Not now')).toBeUndefined();
    click('Metadata services');
    const [, , , saved, complete] = vi.mocked(openSetupMetadata).mock.calls[0];
    expect(saved).toBe(false);
    complete('back');
    expect(document.activeElement).toBe(find('Metadata services'));
    f.dialog.dispatchEvent(new Event('cancel', {cancelable: true}));
    expect(f.release).toHaveBeenCalledOnce();
    const again = setup();
    again.dialog.querySelector<HTMLButtonElement>('[aria-label=Close]')!.click();
    expect(again.release).toHaveBeenCalledOnce();
});

it('selects eligible pages only, locks pending actions and rechecks unresolved paths', async () => {
    const f = setup();
    const pages = available();
    pages[0].status = 'existing';
    pages[1].status = 'blocked';
    pages[1].message = 'Path occupied';
    vi.mocked(previewSetupPages).mockResolvedValue(pages);
    const pending = pendingWrite();
    vi.mocked(createSetupPages).mockReturnValue(pending.promise);
    click('Home and collection pages');
    await vi.waitFor(() => expect(boxes()).toHaveLength(3));
    expect(f.dialog.textContent).toContain('Path occupied');
    click('Select all');
    expect(boxes().every(box => box.checked)).toBe(true);
    click('Deselect all');
    expect(find('Create pages')?.disabled).toBe(true);
    click('Select all');
    click('Create 3 pages');
    expect(vi.mocked(createSetupPages).mock.calls[0][1]).toEqual(pages.slice(2).map(page => page.path));
    f.dialog.dispatchEvent(new Event('cancel', {cancelable: true}));
    expect(f.dialog.open).toBe(true);
    expect([...f.dialog.querySelectorAll('button')].filter(el => !el.closest('[hidden]')).every(el => el.disabled)).toBe(true);
    pending.resolve([{...pages[2], status: 'created'}, {...pages[3], status: 'failed', message: 'Check folder'}, {...pages[4], status: 'existing'}]);
    await vi.waitFor(() => expect(f.dialog.textContent).toContain('Check folder'));
    expect(boxes()).toHaveLength(0);
    expect(f.opened).toEqual([]);
    pages[2].status = pages[4].status = 'existing';
    click('Check again');
    await vi.waitFor(() => expect(boxes()).toHaveLength(1));
    expect(boxes()[0].checked).toBe(false);
    click('Back to setup');
    expect(document.activeElement).toBe(find('Home and collection pages'));
    click('Home and collection pages');
    await vi.waitFor(() => expect(boxes()).toHaveLength(1));
    click('Done');
    expect(f.release).toHaveBeenCalledOnce();
});

it('invalidates a pending write on disposal while leaving the plugin receipt alive', async () => {
    const f = setup();
    const pending = pendingWrite();
    vi.mocked(createSetupPages).mockReturnValue(pending.promise);
    click('Home and collection pages');
    await vi.waitFor(() => expect(boxes()).toHaveLength(5));
    boxes()[0].click();
    click('Create 1 page');
    const [, , active, receiptActive] = vi.mocked(createSetupPages).mock.calls[0];
    f.dispose();
    expect(active()).toBe(false);
    expect(receiptActive()).toBe(true);
    pending.resolve([]);
    await pending.promise;
    expect(f.dialog.isConnected).toBe(false);
});

it('keeps a moved creation out of Open and retry through a refresh and Back', async () => {
    setup();
    const warning = 'Page created, then moved or replaced.';
    vi.mocked(createSetupPages).mockResolvedValue([{...available()[0], status: 'changed', message: warning}]);
    click('Home and collection pages');
    await vi.waitFor(() => expect(boxes()).toHaveLength(5));
    boxes()[0].click();
    click('Create 1 page');
    await vi.waitFor(() => expect(document.body.textContent).toContain(warning));
    click('Choose more pages');
    await vi.waitFor(() => expect(boxes()).toHaveLength(4));
    click('Back to setup');
    click('Home and collection pages');
    await vi.waitFor(() => expect(boxes()).toHaveLength(4));
    const home = document.querySelector('.library-page-row')!;
    expect(home.textContent).toContain(warning);
    expect(home.querySelector('button, input')).toBeNull();
});

it('shows the result and Undo first and previews only missing choices before another confirmation', async () => {
    const f = setup();
    const pages = available();
    vi.mocked(createSetupPages).mockResolvedValue([{...pages[0], status: 'created'}]);
    click('Home and collection pages');
    await vi.waitFor(() => expect(boxes()).toHaveLength(5));
    const panel = f.dialog.querySelector('.library-setup-panel')!;
    expect(panel.querySelector('.library-page-toolbar')?.textContent).toBe('0 of 5 selectedSelect all');
    expect(find('Create pages')?.disabled).toBe(true);
    boxes()[0].click();
    click('Create 1 page');
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe('1 page created.'));
    expect(panel.querySelector('p')?.hidden).toBe(true);
    expect(panel.querySelector('.library-page-undo')?.textContent).toContain('Recent changes');
    expect(find('Done')?.classList.contains('fd-btn--primary')).toBe(true);
    expect(find('Check again')).toBeUndefined();
    pages[0].status = 'existing';
    vi.mocked(previewSetupPages).mockResolvedValue(pages);
    click('Choose more pages');
    await vi.waitFor(() => expect(boxes()).toHaveLength(4));
    expect(find('Done')?.classList.contains('fd-btn--primary')).toBe(false);
    expect(find('Create pages')?.disabled).toBe(true);
    expect(createSetupPages).toHaveBeenCalledOnce();
});

it('explains when all five pages exist and offers only opening them', async () => {
    const f = setup();
    vi.mocked(previewSetupPages).mockResolvedValue(available().map(page => ({...page, status: 'existing'})));
    click('Home and collection pages');
    await vi.waitFor(() => expect(f.dialog.textContent).toContain('All five pages already exist.'));
    expect(f.dialog.querySelectorAll('.library-page-row button')).toHaveLength(5);
    expect(find('Create pages')).toBeUndefined();
    expect(find('Check again')).toBeUndefined();
    expect(boxes()).toHaveLength(0);
});

function preferences(markdownOnlyNewNotes = false, downloadNewPosters = false) {
    const values = {markdownOnlyNewNotes, downloadNewPosters};
    return {values, save: vi.fn(async (patch: Partial<typeof values>) => {Object.assign(values, patch);})};
}

async function quickSetup(first = true, value = false, modalOnly = false, practice?: (dialog: HTMLDialogElement) => void) {
    const preview = {choices: MEDIA_LIBRARIES.flatMap(({medium, path}) => medium ? [{medium, path: path.slice(0, path.lastIndexOf('/'))}] : []), createParent: true};
    vi.mocked(previewStandardFolders).mockResolvedValue(preview);
    vi.mocked(createStandardFolders).mockResolvedValue({saved: true, created: [], message: 'Saved'});
    const pref = preferences(value);
    vi.mocked(setupPreference).mockReturnValue(pref);
    const f = setup(first, undefined, true, modalOnly);
    practice?.(f.dialog);
    if (first) click(practice ? 'Set up collections' : 'Skip to setup');
    await vi.waitFor(() => expect(find('Set up 4 collections')).toBeDefined());
    return {...f, pref, preview};
}

function expectNoSetupChanges(f: ReturnType<typeof setup>, pref: ReturnType<typeof preferences>) {
    expect(f.writes).toEqual([]);
    expect(f.opened).toEqual([]);
    expect(f.mediaCommands.run).not.toHaveBeenCalled();
    expect(f.saveMediaFolders).not.toHaveBeenCalled();
    expect(pref.save).not.toHaveBeenCalled();
    expect(createStandardFolders).not.toHaveBeenCalled();
    expect(createSetupPages).not.toHaveBeenCalled();
    expect(openSetupMetadata).not.toHaveBeenCalled();
    expect(f.setting.close).not.toHaveBeenCalled();
}

it.each(['dismiss', 'pagehide', 'unload', 'show failure'])('binds motion to the setup document and releases it once on %s', exit => {
    const {app} = createMockApp();
    const release = vi.fn(), unbind = vi.fn();
    const bindSettings = vi.fn(() => unbind);
    const motionPreference = {enabled: true, unsaved: false, bindSettings, choose: vi.fn(), dispose: vi.fn()};
    const show = vi.fn(function (this: HTMLDialogElement) {
        if (exit === 'show failure') throw new Error('No modal');
        this.open = true;
    });
    Object.defineProperty(proto, 'showModal', {configurable: true, value: show});
    const mount = () => mountLibrarySetup(document.body, {
        app, readMediaFolders: vi.fn(), saveMediaFolders: vi.fn(), motionPreference,
    }, () => true, release, undefined, true);
    if (exit === 'show failure') {
        expect(mount).toThrow('No modal');
    } else {
        const dispose = mount();
        fixtures.push(dispose);
        click('Skip to setup');
        click('How Indy works');
        click('Back to setup');
        click('Metadata services');
        expect(unbind).not.toHaveBeenCalled();
        vi.mocked(openSetupMetadata).mock.calls[0][4]('back');
        expect(unbind).not.toHaveBeenCalled();
        if (exit === 'dismiss') click('Not now');
        else if (exit === 'pagehide') window.dispatchEvent(new Event('pagehide'));
        else dispose();
        expect(unbind).toHaveBeenCalledOnce();
        dispose();
    }
    expect(bindSettings).toHaveBeenCalledExactlyOnceWith(document);
    expect(bindSettings.mock.invocationCallOrder[0]).toBeLessThan(show.mock.invocationCallOrder[0]);
    expect(unbind).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(document.querySelector('.library-setup')).toBeNull();
});

function openPracticeNote(dialog: HTMLDialogElement, title: string) {
    dialog.querySelector<HTMLButtonElement>('.library-guide-tools .ls-workflow__search')!.click();
    const rows = [...dialog.querySelectorAll<HTMLElement>('.ls-workflow-search [role=option]')];
    expect(rows).toHaveLength(3);
    expect(rows.some(row => row.textContent?.includes('Vertigo'))).toBe(false);
    rows.find(row => row.textContent?.includes(title))!.click();
    expect(dialog.querySelector('.library-header-title')?.textContent).toContain(title);
}

function practiceGame(dialog: HTMLDialogElement) {
    openPracticeNote(dialog, 'A Short Hike');
    const control = (name: string) => dialog.querySelector<HTMLButtonElement>('[data-fd-control="' + name + '"]')!;
    expect(control('guide-status').textContent).toBe('Backlog');
    control('guide-status').click();
    control('status-Queue').click();
    expect(control('guide-status').textContent).toBe('Queue');
    control('guide-more').click();
    control('guide-poster').click();
    click('Download current poster');
    expect(dialog.querySelector('.ls-workflow__notice')?.textContent).toContain('Artwork/A Short Hike (2019) - poster 1.jpg');
}

it('selects the 1958 film in Add, opens its sample note and closes without committing setup', async () => {
    const pref = preferences();
    vi.mocked(setupPreference).mockReturnValue(pref);
    const f = setup(true, undefined, true);
    const results = () => [...f.dialog.querySelectorAll<HTMLButtonElement>('.jp-results button[role=option]')];
    expect(f.dialog.querySelector<HTMLInputElement>('.jp-input')?.value).toBe('Vertigo');
    await vi.waitFor(() => expect(results()).toHaveLength(2));
    expect(results().every(row => row.getAttribute('aria-selected') === 'false')).toBe(true);
    expect(results().some(row => row.textContent?.includes('2019'))).toBe(true);
    results().find(row => row.textContent?.includes('1958'))!.click();
    const add = f.dialog.querySelector<HTMLButtonElement>('.jp-actions .mod-cta')!;
    expect(add.textContent).toContain('Add to queue');
    expect(add.disabled).toBe(false);
    add.click();
    await vi.waitFor(() => expect(find('Open')).toBeDefined());
    click('Open');
    expect(f.dialog.querySelector('.library-header-title')?.textContent).toContain('Vertigo 1958');
    expect(f.dialog.querySelector('[data-fd-control=guide-status]')?.textContent).toBe('Queue');
    expect(find('Set up collections')).toBeDefined();
    click('Close practice');
    expect(f.release).toHaveBeenCalledOnce();
    expect(previewStandardFolders).not.toHaveBeenCalled();
    expectNoSetupChanges(f, pref);
});

it('lets a new user try the game example and defer without starting setup or writing anything', () => {
    const pref = preferences();
    vi.mocked(setupPreference).mockReturnValue(pref);
    const f = setup(true, undefined, true);
    expect(document.activeElement).toBe(f.dialog.querySelector('.jp-input'));
    expect(f.dialog.querySelector('h2')?.textContent).toBe('Practice');
    expect(f.dialog.querySelector('.ls-workflow__safe')?.textContent).toBe('Sample art. Your vault stays unchanged');
    expect(find('Skip to setup')).toBeDefined();
    expect(find('Start a library')).toBeUndefined();
    expect(f.dialog.querySelector('.ls-workflow')?.getAttribute('data-view')).toBe('add');
    expect(f.dialog.querySelector<HTMLInputElement>('.jp-input')?.value).toBe('Vertigo');
    practiceGame(f.dialog);
    expect(find('Set up collections')).toBeDefined();
    expect(find('Skip to setup')).toBeUndefined();
    expect(find('Not now')).toBeUndefined();
    expect(f.dialog.querySelector('.library-setup-foot')).toBeNull();
    click('Close practice');
    expect(previewStandardFolders).not.toHaveBeenCalled();
    expectNoSetupChanges(f, pref);
    expect(f.dialog.isConnected).toBe(false);
    expect(f.release).toHaveBeenCalledOnce();
});

it('opens the handbook directly and can finish without starting collection setup', () => {
    const pref = preferences();
    vi.mocked(setupPreference).mockReturnValue(pref);
    const f = setup(false, undefined, true, false, true);
    expect(document.activeElement).toBe(find('Back'));
    expect(f.dialog.querySelector('.ls-handbook__article')).toBeTruthy();
    expect(f.dialog.querySelector('h2')?.textContent).toBe('Indy handbook');
    expect(find('Back')).toBeDefined();
    expect(find('Skip to setup')).toBeDefined();
    expect(find('Not now')).toBeUndefined();
    expect(find('Close practice')).toBeDefined();
    click('Done');
    expect(f.release).toHaveBeenCalledOnce();
    expect(previewStandardFolders).not.toHaveBeenCalled();
    expectNoSetupChanges(f, pref);
});

it('returns from the direct handbook to examples on Escape and then closes', () => {
    const f = setup(false, undefined, true, false, true);
    f.dialog.dispatchEvent(new Event('cancel', {cancelable: true}));
    expect(f.dialog.open).toBe(true);
    expect(f.dialog.querySelector('.ls-handbook__article')).toBeNull();
    expect(document.activeElement).toBe(find('Handbook'));
    expect(f.dialog.querySelector<HTMLInputElement>('.jp-input')?.value).toBe('Vertigo');
    f.dialog.dispatchEvent(new Event('cancel', {cancelable: true}));
    expect(f.release).toHaveBeenCalledOnce();
    expect(f.dialog.isConnected).toBe(false);
    expect(previewStandardFolders).not.toHaveBeenCalled();
});

function escapeKey(target: Element, options: KeyboardEventInit = {}) {
    return target.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true, ...options}));
}

it.each(['scope', 'capture'])('handles only the active guide’s Escape via %s, one layer per press', route => {
    const stack: Scope[] = [];
    const host = vi.fn();
    const events = new AbortController();
    if (route === 'scope') {
        // Settings may receive the event before the guide’s window capture handler.
        window.addEventListener('keydown', event => {
            if (stack.at(-1)?.handlers[0].func(event) !== false) host();
        }, {capture: true, signal: events.signal});
    }
    try {
        const f = setup(true, undefined, true, false, false, route === 'scope' ? stack : undefined);
        if (route === 'scope') expect(stack[0].handlers).toMatchObject([{key: 'Escape', modifiers: []}]);
        const title = f.dialog.querySelector('h2')!;
        const handbook = find('Handbook')!;
        handbook.focus();
        handbook.click();
        expect(title.textContent).toBe('Indy handbook');
        const back = find('Back')!;
        expect(document.activeElement).toBe(back);
        for (const modifier of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey', 'isComposing']) {
            expect(escapeKey(back, {[modifier]: true})).toBe(true);
        }
        expect(escapeKey(title)).toBe(true);
        const other = document.body.createEl('button');
        other.focus();
        expect(escapeKey(other)).toBe(true);
        const nested = f.dialog.createEl('dialog');
        nested.open = true;
        const inner = nested.createEl('button');
        inner.focus();
        expect(escapeKey(inner)).toBe(true);
        nested.dispatchEvent(new Event('cancel', {bubbles: true, cancelable: true}));
        nested.remove();
        expect(title.textContent).toBe('Indy handbook');
        back.focus();
        host.mockClear();
        expect(escapeKey(back)).toBe(false);
        expect(title.textContent).toBe('Practice');
        expect(document.activeElement).toBe(handbook);
        expect(escapeKey(handbook, {repeat: true})).toBe(false);
        expect(f.dialog.open).toBe(true);
        expect(escapeKey(handbook)).toBe(false);
        expect(host).not.toHaveBeenCalled();
        expect(f.release).toHaveBeenCalledOnce();
        expect(stack).toHaveLength(0);
        expect(previewStandardFolders).not.toHaveBeenCalled();
    } finally {events.abort();}
});

it('removes the guide shortcut on setup return, replay exit, pagehide and unload', () => {
    const stack: Scope[] = [];
    const f = setup(true, undefined, false, false, false, stack);
    expect(stack).toHaveLength(1);
    click('Skip to setup');
    expect(stack).toHaveLength(0);
    expect(escapeKey(f.dialog.querySelector('h2')!)).toBe(true);
    click('How Indy works');
    expect(stack).toHaveLength(1);
    click('Back to setup');
    expect(stack).toHaveLength(0);
    click('How Indy works');
    expect(stack).toHaveLength(1);
    window.dispatchEvent(new Event('pagehide'));
    expect(stack).toHaveLength(0);
    expect(f.release).toHaveBeenCalledOnce();
    const direct = setup(false, undefined, false, false, true, stack);
    expect(stack).toHaveLength(1);
    direct.dispose();
    expect(stack).toHaveLength(0);
    expect(direct.release).toHaveBeenCalledOnce();
});

it.each(['standard', 'management'])('returns from How Indy works to the %s draft and its original focus', async mode => {
    const pref = preferences();
    vi.mocked(setupPreference).mockReturnValue(pref);
    const f = mode === 'standard' ? await quickSetup(false) : {...setup(), pref};
    expect(find('Skip to setup')).toBeUndefined();
    expect(find('Set up collections')).toBeUndefined();
    if (mode === 'standard') {
        boxes()[1].click();
        boxes()[4].click();
    }
    posterBox().querySelector('input')!.click();
    const draft = boxes().map(box => box.checked);
    const replay = find('How Indy works')!;
    const replays = () => f.dialog.querySelectorAll('.library-collections-replay, .library-guide-replay');
    expect(replays()).toHaveLength(1);
    if (mode === 'standard') {
        expect(f.dialog.querySelector('.library-setup-head > button.library-collections-replay')).toBe(replay);
        expect(replay.getAttribute('aria-label')).toBe('How Indy works');
        expect(replay.nextElementSibling).toBe(f.dialog.querySelector('button[aria-label="Close"]'));
    } else expect(replay.matches('.library-guide-replay')).toBe(true);
    replay.click();
    expect(replays()).toHaveLength(0);
    expect(document.activeElement).toBe(f.dialog.querySelector('.jp-input'));
    expect(f.dialog.querySelector<HTMLInputElement>('.jp-input')?.value).toBe('Vertigo');
    expect(find('Skip to setup')).toBeUndefined();
    expect(find('Set up collections')).toBeUndefined();
    expect(find('Start a library')).toBeUndefined();
    expect(find('Set up 3 collections')).toBeUndefined();
    openPracticeNote(f.dialog, 'The Hobbit');
    click('Back to setup');
    expect(document.activeElement).toBe(replay);
    expect(replays()).toHaveLength(1);
    expect(replays()[0]).toBe(replay);
    expect(f.dialog.querySelector('.library-guide-tools')).toBeNull();
    expect(f.dialog.querySelector('h2')?.textContent).toBe(mode === 'standard' ? 'Choose your collections' : 'Set up your library');
    expect(boxes().map(box => box.checked)).toEqual(draft);
    if (mode === 'standard') {
        expect(f.dialog.querySelector('.ls-example-file')?.textContent).toBe('The Hobbit.md');
        expect(f.dialog.querySelector('.ls-example-image')?.textContent).toContain('Artwork/');
    }
    expect(find(mode === 'standard' ? 'Set up 3 collections' : 'Start a library')).toBeDefined();
    expect(previewStandardFolders).toHaveBeenCalledTimes(mode === 'standard' ? 1 : 0);
    replay.click();
    expect(f.dialog.querySelector('.library-header-title')?.textContent).toContain('The Hobbit');
    click('Close practice');
    expect(document.activeElement).toBe(replay);
    expect(f.dialog.querySelector('.library-setup-head [aria-label="Close"]')).toBeTruthy();
    expect(boxes().map(box => box.checked)).toEqual(draft);
    expect(f.release).not.toHaveBeenCalled();
    replay.click();
    expect(f.dialog.querySelector('.library-header-title')?.textContent).toContain('The Hobbit');
    f.dialog.dispatchEvent(new Event('cancel', {cancelable: true}));
    expect(f.dialog.querySelector('.ls-workflow-search')).toBeTruthy();
    f.dialog.dispatchEvent(new Event('cancel', {cancelable: true}));
    expect(f.dialog.querySelector<HTMLInputElement>('.jp-input')?.value).toBe('Vertigo');
    expect(f.release).not.toHaveBeenCalled();
    f.dialog.dispatchEvent(new Event('cancel', {cancelable: true}));
    expect(document.activeElement).toBe(replay);
    expect(boxes().map(box => box.checked)).toEqual(draft);
    expect(f.release).not.toHaveBeenCalled();
    f.dialog.dispatchEvent(new Event('cancel', {cancelable: true}));
    expect(f.release).toHaveBeenCalledOnce();
    expect(f.dialog.isConnected).toBe(false);
    expectNoSetupChanges(f, f.pref);
});

// Supply the two rendered field types missing from the generic Settings mock.
function readingDraft(dialog: HTMLDialogElement) {
    const fields = vi.spyOn(SettingGroup.prototype, 'addSetting').mockImplementation(function (this: SettingGroup, build) {
        const setting = new Setting(this.listEl);
        build(Object.assign(setting, {
            setClass(cls: string) {setting.settingEl.addClass(cls);},
            addText(make: (field: TextComponent) => void) {make(new TextComponent(setting.controlEl));},
            addTextArea(make: (field: TextAreaComponent) => void) {make(new TextAreaComponent(setting.controlEl));},
        }));
        return this;
    });
    try {click('Update progress…');} finally {fields.mockRestore();}
    const page = dialog.querySelector<HTMLInputElement>('input[aria-label="Current page"]')!;
    const note = dialog.querySelector<HTMLTextAreaElement>('textarea[aria-label="Note"]')!;
    expect(page.value).toBe('84');
    page.value = '120';
    page.dispatchEvent(new Event('input', {bubbles: true}));
    note.value = 'Unfinished reading log';
    note.dispatchEvent(new Event('input', {bubbles: true}));
    expect(find('Save')?.disabled).toBe(false);
}

it.each(['Back', 'Cancel'])('hides both replay exits until %s dismisses the reading draft', async dismiss => {
    const f = await quickSetup(false);
    boxes()[1].click();
    posterBox().querySelector('input')!.click();
    const draft = boxes().map(box => box.checked);
    const replay = find('How Indy works')!;
    replay.click();
    openPracticeNote(f.dialog, 'The Hobbit');
    const setupExit = find('Back to setup')!;
    const close = find('Close practice')!;
    readingDraft(f.dialog);
    expect(setupExit.hidden).toBe(true);
    expect(close.hidden).toBe(true);
    click(dismiss);
    expect(f.dialog.querySelector('.ls-note')?.textContent).toContain('Page 84 of 320');
    expect(f.dialog.textContent).not.toContain('Unfinished reading log');
    expect(find('Back to setup')).toBe(setupExit);
    expect(find('Close practice')).toBe(close);
    close.click();
    expect(document.activeElement).toBe(replay);
    expect(find('Close')).toBe(close);
    expect(boxes().map(box => box.checked)).toEqual(draft);
    expectNoSetupChanges(f, f.pref);
});

it('keeps Close practice available during first-launch reading edits', () => {
    const f = setup(true);
    openPracticeNote(f.dialog, 'The Hobbit');
    readingDraft(f.dialog);
    click('Close practice');
    expect(f.release).toHaveBeenCalledOnce();
    expect(previewStandardFolders).not.toHaveBeenCalled();
    expect(f.writes).toEqual([]);
});

it('releases a guide on pagehide and ignores stale actions after disposal', () => {
    const f = setup(true, undefined, true);
    const next = find('Skip to setup')!;
    window.dispatchEvent(new Event('pagehide'));
    next.click();
    f.dispose();
    expect(f.dialog.isConnected).toBe(false);
    expect(f.release).toHaveBeenCalledOnce();
    expect(previewStandardFolders).not.toHaveBeenCalled();
    expect(f.setting.close).not.toHaveBeenCalled();
});

const posterBox = () => [...document.querySelectorAll<HTMLLabelElement>('label')]
    .find(label => label.querySelector('strong')?.textContent === 'Download posters for new titles')!;

it.each(['new', 'existing'] as const)('offers an opt-in for %s collections without saving it on dismissal', async mode => {
    const pref = preferences();
    vi.mocked(setupPreference).mockReturnValue(pref);
    const f = mode === 'new' ? await quickSetup() : setup(true);
    if (mode === 'existing') click('Skip to setup');
    const label = posterBox(), box = label.querySelector('input')!;
    expect(label.closest('[hidden]')).toBeNull();
    expect(label.textContent).toContain('Save supported images in the Artwork folder.');
    if (mode === 'existing') expect(label.textContent).toContain('Save your folder choices to apply this setting.');
    const help = label.parentElement!.querySelector<HTMLDetailsElement>('.library-artwork-help')!;
    expect(help.open).toBe(false);
    help.querySelector('summary')!.click();
    expect(help.open).toBe(true);
    expect(help.textContent).toContain('Google Books covers stay online');
    expect(help.textContent).toContain('Screenshots folder');
    expect(help.textContent).toContain('If a download fails, the online link stays.');
    expect(help.textContent).toContain('Indy: Page actions… → Download current poster');
    expect(box.checked).toBe(false);
    box.click();
    click('Not now');
    expect('pref' in f ? (f.pref as typeof pref).save : pref.save).not.toHaveBeenCalled();
    expect(f.saveMediaFolders).not.toHaveBeenCalled();
    expect(createStandardFolders).not.toHaveBeenCalled();
});

it('previews note and artwork destinations as the selection changes without saving them', async () => {
    const f = await quickSetup();
    const example = f.dialog.querySelector('.library-note-example')!;
    const line = (name: string) => example.querySelector('.ls-example-' + name)?.textContent;
    expect(example.querySelector('h3')?.textContent).toBe('Example note');
    expect(line('file')).toBe('Vertigo (1958).md');
    expect(line('root')).toBe('Library/Movies/');
    expect(line('image')).toBe('Online poster');
    click('Deselect all');
    expect(example.textContent).toBe('Select a collection to preview a note.');
    expect(example.querySelector('.ls-example-line, svg')).toBeNull();
    boxes()[1].click();
    expect(line('root')).toBe('Library/TV/The Twilight Zone (1959)/');
    expect(line('file')).toBe('The Twilight Zone (1959).md');
    posterBox().querySelector('input')!.click();
    expect(line('root')).toBe('Library/TV/The Twilight Zone (1959)/');
    expect(line('image')).toContain('Artwork/');
    boxes()[2].click();
    expect(line('root')).toBe('Library/Books/');
    expect(line('file')).toBe('The Hobbit.md');
    expect(example.textContent).not.toContain('Vertigo');
    expect(example.textContent).not.toContain('The Twilight Zone');
    expect(line('image')).toContain('Artwork/');
    posterBox().querySelector('input')!.click();
    expect(line('image')).toBe('Online cover');
    boxes()[2].click();
    expect(line('file')).toBe('The Twilight Zone (1959).md');
    expect(line('image')).toBe('Online poster');
    expectNoSetupChanges(f, f.pref);
});

it('keeps practice in previews while preserving the folder draft and launching only the chosen real Add command', async () => {
    const f = await quickSetup(true, false, false, practiceGame);
    const file = () => f.dialog.querySelector('.library-note-example .ls-example-file')?.textContent;
    expect(file()).toBe('A Short Hike (2019).md');
    expect(f.dialog.querySelector('.ls-example-image')?.textContent).toBe('Online cover');
    expect(boxes().map(box => box.checked)).toEqual([true, true, true, true, false, false]);
    boxes()[1].click();
    boxes()[3].click();
    expect(file()).toBe('Vertigo (1958).md');
    click('How Indy works');
    expect(f.dialog.querySelector('[data-fd-control=guide-status]')?.textContent).toBe('Queue');
    expect(f.dialog.textContent).toContain('Artwork/A Short Hike');
    click('Back to setup');
    expect(boxes().map(box => box.checked)).toEqual([true, false, true, false, false, false]);
    expect(file()).toBe('Vertigo (1958).md');
    boxes()[3].click();
    boxes()[2].click();
    expectNoSetupChanges(f, f.pref);
    click('Set up 2 collections');
    await vi.waitFor(() => expect(openSetupMetadata).toHaveBeenCalledOnce());
    expect(vi.mocked(createStandardFolders).mock.calls[0][2]).toEqual(['movie', 'game']);
    expect(f.pref.save).not.toHaveBeenCalled();
    const metadata = vi.mocked(openSetupMetadata).mock.calls[0];
    expect(metadata[5]).toEqual(['movie', 'game']);
    expect(metadata[6]).toBe('game');
    metadata[4]('pages');
    const page = () => f.dialog.querySelector('.library-page-example');
    await vi.waitFor(() => expect(page()?.textContent).toContain('A Short Hike'));
    expect(page()?.querySelector('.ls-page-group')?.textContent).toBe('Queue');
    const pages = [...f.dialog.querySelectorAll<HTMLInputElement>('.ls-pages .library-page-row input')];
    expect(pages.map(box => box.checked)).toEqual([true, true, true]);
    pages[2].click();
    expect(page()?.textContent).toContain('Vertigo');
    click('Skip pages');
    const guidance = 'Choose Queue for what’s next or Backlog for later.';
    expect(f.dialog.querySelector('.ls-stage-body p')?.textContent).toBe(guidance);
    const sampleData = /A Short Hike|Vertigo|The Hobbit|The Twilight Zone|Queue|Backlog/;
    expect(f.dialog.textContent?.replace(guidance, '')).not.toMatch(sampleData);
    expect(f.dialog.querySelector('.library-page-example, .ls-page-group, .ls-workflow, [data-fd-control=guide-status]')).toBeNull();
    click('Add a title');
    expect(f.dialog.querySelector('.ls-add-chooser .ls-stage-heading')?.textContent).toBe('Enter details by hand');
    expect(f.dialog.querySelector('.ls-add-chooser .ls-stage-body')?.textContent).toContain('Add without lookup');
    expect(f.dialog.textContent).not.toMatch(sampleData);
    expect(f.dialog.querySelector('.library-page-example, .ls-page-group, .ls-workflow, [data-fd-control=guide-status]')).toBeNull();
    expect(find('Games')).toBeDefined();
    expect(find('Books')).toBeUndefined();
    expect(find('TV')).toBeUndefined();
    expect(f.mediaCommands.run).not.toHaveBeenCalled();
    click('Movies');
    expect(f.mediaCommands.run).toHaveBeenCalledExactlyOnceWith('add-movie');
    expect(f.release).toHaveBeenCalledOnce();
    expect(f.writes).toEqual([]);
    expect(createSetupPages).not.toHaveBeenCalled();
});

it('saves the poster choice before offering the optional Google Books key', async () => {
    const f = await quickSetup();
    click('Deselect all');
    boxes()[2].click();
    posterBox().querySelector('input')!.click();
    expect(f.pref.save).not.toHaveBeenCalled();
    click('Set up 1 collection');
    await vi.waitFor(() => expect(f.pref.save).toHaveBeenCalledExactlyOnceWith({downloadNewPosters:true}));
    expect(createStandardFolders).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(openSetupMetadata).toHaveBeenCalledOnce());
    expect(vi.mocked(openSetupMetadata).mock.calls[0][5]).toEqual(['book']);
    expect(f.pref.save.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(openSetupMetadata).mock.invocationCallOrder[0]);
});

it('saves only the poster choice after an existing folder selection is confirmed', async () => {
    const pref = preferences();
    vi.mocked(setupPreference).mockReturnValue(pref);
    const f = setup(true);
    click('Skip to setup');
    posterBox().querySelector('input')!.click();
    click('Use existing notes');
    await folderReady();
    click('Save folders');
    await vi.waitFor(() => expect(pref.save).toHaveBeenCalledExactlyOnceWith({downloadNewPosters: true}));
    expect(f.saveMediaFolders).toHaveBeenCalledOnce();
});

it.each([true, false])('offers all standard paths before any write, first=%s', async first => {
    const f = await quickSetup(first);
    expect(document.activeElement).toBe(f.dialog.querySelector('h2'));
    expect(document.activeElement?.textContent).toBe('Choose your collections');
    expect(boxes().slice(0, 4).every(box => box.checked)).toBe(true);
    for (const choice of f.preview.choices) expect(f.dialog.textContent).toContain(choice.path);
    click('Deselect all');
    expect(find('Set up collections')?.disabled).toBe(true);
    click('Select all');
    boxes()[4].click();
    click('Not now');
    expect(f.pref.save).not.toHaveBeenCalled();
    expect(f.setting.close).not.toHaveBeenCalled();
    expect(createStandardFolders).not.toHaveBeenCalled();
    expect(f.release).toHaveBeenCalledOnce();
});

function pendingFolderPreview() {
    type Preview = Awaited<ReturnType<typeof previewStandardFolders>>;
    let resolve!: (preview: Preview) => void;
    const promise = new Promise<Preview>(done => {resolve = done;});
    vi.mocked(previewStandardFolders).mockReturnValue(promise);
    const preview = {choices: MEDIA_LIBRARIES.flatMap(({medium, path}) => medium ? [{medium, path: path.slice(0, path.lastIndexOf('/'))}] : []), createParent: true};
    return {resolve, promise, preview};
}

const folderEntries = [
    {entry: 'first enable', first: true, configured: false},
    {entry: 'direct fresh setup', first: false, configured: false},
    {entry: 'direct configured setup', first: false, configured: true},
];

function pendingFolderEntry(first: boolean, configured: boolean) {
    const pending = pendingFolderPreview();
    const pref = preferences();
    vi.mocked(setupPreference).mockReturnValue(pref);
    const f = setup(first, undefined, true, false, false, undefined, configured);
    if (first) click('Skip to setup');
    expect(f.dialog.classList.contains('library-showing-guide')).toBe(false);
    expect(f.dialog.classList.contains('is-guided-setup')).toBe(first);
    expect(f.dialog.querySelector('.library-setup-surface > [role=status]')?.textContent).toBe('Checking folders…');
    expect(find('Set up 4 collections')).toBeUndefined();
    expect(document.activeElement).toBe(f.dialog.querySelector('h2'));
    expectNoSetupChanges(f, pref);
    return {pending, pref, f};
}

it.each(folderEntries.filter(x => !x.configured))('keeps the existing shell during preview and grows only an admitted chooser: $entry', async ({first, configured}) => {
    const {pending, pref, f} = pendingFolderEntry(first, configured);
    pending.resolve(pending.preview);
    await vi.waitFor(() => expect(find('Set up 4 collections')).toBeDefined());
    expect(f.dialog.classList.contains('is-guided-setup')).toBe(true);
    expect(f.dialog.querySelector('.library-setup-surface > [role=status]')).toBeNull();
    expect(document.activeElement).toBe(f.dialog.querySelector('h2'));
    expectNoSetupChanges(f, pref);
    click('Not now');
    expect(f.release).toHaveBeenCalledOnce();
});

it.each(folderEntries)('returns to ordinary management when preview cannot be admitted: $entry', async ({first, configured}) => {
    const {pending, pref, f} = pendingFolderEntry(first, configured);
    const [host] = vi.mocked(previewStandardFolders).mock.calls[0];
    expect(await host.readMediaFolders()).toEqual(configured ? {version: 1, paths: {movie: 'Library/Movies'}} : undefined);
    pending.resolve(null);
    await vi.waitFor(() => expect(find('Start a library')).toBeDefined());
    expect(f.dialog.classList.contains('is-guided-setup')).toBe(false);
    expect(f.dialog.querySelector('.library-setup-surface > [role=status]')).toBeNull();
    expect(find('Set up 4 collections')).toBeUndefined();
    expectNoSetupChanges(f, pref);
    click(first ? 'Not now' : 'Close');
    expect(f.release).toHaveBeenCalledOnce();
});

it.each(folderEntries)('does not reopen the chooser if Escape cancels a pending preview: $entry', async ({first, configured}) => {
    const {pending, pref, f} = pendingFolderEntry(first, configured);
    const current = vi.mocked(previewStandardFolders).mock.calls[0][1];
    expect(current()).toBe(true);
    f.dialog.dispatchEvent(new Event('cancel', {cancelable: true}));
    expect(f.release).toHaveBeenCalledOnce();
    expect(f.dialog.isConnected).toBe(false);
    expect(current()).toBe(false);
    pending.resolve(configured ? null : pending.preview);
    await pending.promise;
    expect(find('Set up 4 collections')).toBeUndefined();
    expect(f.dialog.querySelector('.library-collections')).toBeNull();
    expectNoSetupChanges(f, pref);
});

it('saves the selected folders once and returns from metadata to management', async () => {
    const f = await quickSetup();
    boxes()[0].click();
    boxes()[1].click();
    const save = find('Set up 2 collections')!;
    save.click();
    save.click();
    await vi.waitFor(() => expect(openSetupMetadata).toHaveBeenCalledOnce());
    expect(createStandardFolders).toHaveBeenCalledOnce();
    expect(vi.mocked(createStandardFolders).mock.calls[0][2]).toEqual(['book', 'game']);
    const metadata = vi.mocked(openSetupMetadata).mock.calls[0];
    expect(metadata[5]).toEqual(['book', 'game']);
    expect(f.dialog.querySelector('.library-collections-replay')).toBeNull();
    metadata[4]('back');
    expect(f.dialog.querySelectorAll('.library-guide-replay')).toHaveLength(1);
    expect(f.dialog.querySelector('.library-collections-replay')).toBeNull();
    expect(find('Start a library')).toBeDefined();
    expect(find('Set up 2 collections')).toBeUndefined();
    expect(f.pref.save).not.toHaveBeenCalled();
});

it.each([true, false])('offers the optional Google key, then skips pages for Markdown books and closes only the original settings tab, same=%s', async same => {
    const f = await quickSetup();
    click('Deselect all');
    boxes()[2].click();
    boxes()[4].click();
    click('Set up 1 collection');
    await vi.waitFor(() => expect(openSetupMetadata).toHaveBeenCalledOnce());
    const metadata = vi.mocked(openSetupMetadata).mock.calls[0];
    expect(metadata[5]).toEqual(['book']);
    metadata[4]('pages');
    await vi.waitFor(() => expect(find('Add book')).toBeDefined());
    expect(f.pref.save).toHaveBeenCalledWith({markdownOnlyNewNotes: true});
    expect(openSetupMetadata).toHaveBeenCalledOnce();
    expect(previewSetupPages).not.toHaveBeenCalled();
    if (!same) f.setting.activeTab = {containerEl: document.body.createDiv()};
    click('Add book');
    expect(f.release).toHaveBeenCalledOnce();
    expect(f.setting.close).toHaveBeenCalledTimes(same ? 1 : 0);
    expect(f.mediaCommands.run).toHaveBeenCalledWith('add-book');
});

it('keeps partial folders visible and offers review without repeating creation', async () => {
    const f = await quickSetup();
    vi.mocked(createStandardFolders).mockResolvedValue({saved: false, created: ['Library'], message: 'Created Library. Review your folders.'});
    boxes()[4].click();
    click('Set up 4 collections');
    await vi.waitFor(() => expect(f.dialog.textContent).toContain('Created Library. Review your folders.'));
    expect(find('Set up 4 collections')).toBeUndefined();
    expect(f.pref.save).not.toHaveBeenCalled();
    click('Use existing notes');
    await folderReady();
    click('Cancel');
    expect(createStandardFolders).toHaveBeenCalledOnce();
});

it('refuses automatic advancement on an unconfirmed preference after folders saved', async () => {
    const f = await quickSetup(true, true);
    expect(boxes()[4].checked).toBe(true);
    f.pref.save.mockRejectedValue(new Error('conflict'));
    boxes()[4].click();
    click('Set up 4 collections');
    await vi.waitFor(() => expect(f.dialog.textContent).toContain('Couldn’t confirm your choices for new titles'));
    expect(openSetupMetadata).not.toHaveBeenCalled();
    expect(createStandardFolders).toHaveBeenCalledOnce();
});

it('routes custom selection through the existing preview and save without creating standard folders', async () => {
    const f = await quickSetup();
    const custom = find('Use existing or custom folders…')!;
    expect(f.dialog.querySelector('.library-collections > p')?.textContent).toBe('We’ll create Library and a folder for each collection you choose. No titles will be added.');
    expect(custom.previousElementSibling?.classList.contains('fd-card')).toBe(true);
    expect(custom.querySelector('.fd-icon')).toBeTruthy();
    custom.click();
    await folderReady();
    click('Cancel');
    expect(document.activeElement).toBe(find('Use existing or custom folders…'));
    click('Use existing or custom folders…');
    await folderReady();
    click('Save folders');
    await vi.waitFor(() => expect(openSetupMetadata).toHaveBeenCalledOnce());
    expect(vi.mocked(openSetupMetadata).mock.calls[0][5]).toEqual(['movie']);
    expect(f.saveMediaFolders).toHaveBeenCalledOnce();
    expect(createStandardFolders).not.toHaveBeenCalled();
});

it('releases the setup owner on Settings pagehide without closing Settings or continuing a metadata handoff', async () => {
    const f = await quickSetup();
    click('Set up 4 collections');
    await vi.waitFor(() => expect(openSetupMetadata).toHaveBeenCalledOnce());
    const [, , active, , finish] = vi.mocked(openSetupMetadata).mock.calls[0];
    expect(active()).toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    expect(active()).toBe(false);
    finish('pages');
    expect(f.release).toHaveBeenCalledOnce();
    expect(f.dialog.isConnected).toBe(false);
    expect(f.setting.close).not.toHaveBeenCalled();
    expect(previewSetupPages).not.toHaveBeenCalled();
});

it('closes the original modal-only Settings owner on explicit Open', async () => {
    const f = await quickSetup(true, false, true);
    const pages = available();
    pages[0].status = 'existing';
    f.addFile(pages[0].path, hubMarkdown('Library', undefined, []));
    vi.mocked(previewSetupPages).mockResolvedValue(pages);
    click('Deselect all');
    boxes()[2].click();
    click('Set up 1 collection');
    await vi.waitFor(() => expect(openSetupMetadata).toHaveBeenCalledOnce());
    const metadata = vi.mocked(openSetupMetadata).mock.calls[0];
    expect(metadata[5]).toEqual(['book']); metadata[4]('pages');
    await vi.waitFor(() => expect(find('Open')).toBeDefined());
    expect(f.setting.close).not.toHaveBeenCalled();
    click('Open');
    expect(f.setting.close).toHaveBeenCalledOnce();
    expect(f.release).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(f.opened[0]?.file.path).toBe(pages[0].path));
});
