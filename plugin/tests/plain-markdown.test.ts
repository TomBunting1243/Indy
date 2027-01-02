import {readFileSync} from 'node:fs';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {StateEffect, EditorState, type Extension} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {editorInfoField, editorLivePreviewField, MarkdownView, type Component, type MarkdownFileInfo,
    type MarkdownPostProcessor, type MarkdownPostProcessorContext, type TFile, type WorkspaceLeaf} from 'obsidian';
import {MOVIE_PREVIEW_ROOT} from '../src/movie-writer';
import LibraryPlugin from '../src/main';
import {normalizeSettings} from '../src/settings-model';
import {NativeSettingsPanelFixture as SettingsPanel} from './native-settings-panel-fixture';
import {ButtonComponent, createMockApp, DropdownComponent, installObsidianDom, Setting, stringifyYaml, TFolder, ToggleComponent} from './obsidian-mock';

const modeChange = StateEffect.define<boolean>();
vi.mock('obsidian', async load => {
    const obsidian = await load<typeof import('obsidian')>();
    const {StateField} = await import('@codemirror/state');
    return {...obsidian, editorLivePreviewField: StateField.define<boolean>({
        create: () => false,
        update: (live, transaction) => transaction.effects.find(effect => effect.is(modeChange))?.value ?? live,
    })};
});
vi.mock('../src/runtime-proof', async original => ({...await original<typeof import('../src/runtime-proof')>(), verifyRuntime: async () => true}));
vi.mock('../src/plugin-live', () => ({startLive: async () => {}}));

const cleanup: Array<() => void> = [];
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const hidden = (el: HTMLElement) => getComputedStyle(el).display === 'none';
const label = 'Plain view for media notes';
const outputLabel = 'Markdown only for new media notes';
const episode = {Type: 'TV', Code: 'S01E01', Completed: false, Summary: 'Property spoiler'};
const body = '> [!summary]\n> Callout spoiler\n\n## Review\nPersonal review\n\n## Notes\n';

// Restrict jsdom to the production selectors under test. Its CSS parser
// does not support every nested container rule in the full stylesheet.
const styles = ['page', 'page-header'].map(name => readFileSync('src/' + name + '.css', 'utf8')).join('\n');
const pageStyles = [...styles.matchAll(/([^{}]+)\{([^{}]+)\}/gu)]
    .filter(([, selector]) => /library-page-title|metadata-property|metadata-container|library-section-hidden/u.test(selector))
    .map(match => match[0]).join('\n');

beforeEach(() => {
    installObsidianDom();
    if (!('win' in HTMLElement.prototype)) {
        Object.defineProperty(HTMLElement.prototype, 'win', {configurable: true, get: () => window});
        cleanup.push(() => {Reflect.deleteProperty(HTMLElement.prototype, 'win');});
    }
    // jsdom has no layout. Let CodeMirror finish delayed measurements without
    // pretending these rectangles are evidence of pixel scroll positions.
    if (!Range.prototype.getClientRects) {
        Object.defineProperties(Range.prototype, {
            getClientRects: {configurable: true, value: () => []},
            getBoundingClientRect: {configurable: true, value: () => new DOMRect()},
        });
        cleanup.push(() => {
            Reflect.deleteProperty(Range.prototype, 'getClientRects');
            Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
        });
    }
    const style = document.createElement('style');
    style.textContent = pageStyles;
    vi.stubGlobal('activeDocument', document);
    vi.stubGlobal('createDiv', (opts?: {cls?: string}) => document.createElement('div').createDiv(opts));
    document.head.append(style);
    cleanup.push(() => style.remove());
});
afterEach(() => {
    for (const dispose of cleanup.splice(0).reverse()) dispose();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

// Boot the plugin, collect the real registered Reading processors and editor
// extensions, then add synthetic open leaves after the startup index settles.
async function setup(root = 'My TV', header = false, plain = false, restored = false) {
    const m = createMockApp(), leaves: WorkspaceLeaf[] = [], fields = new Map<string, Record<string, unknown>>();
    const processors: MarkdownPostProcessor[] = [], extensions: Extension[] = [];
    let disk = JSON.stringify({productionHeader: header, productionHeaderChosen: true, hideSpoilers: true,
        ...(plain && {plainMarkdown: true}), future: 'kept', layouts: {movie: [{id: 'notes', on: false, extra: 9}]},
        ...(root !== 'Library/TV' && {mediaFolders: {version: 1, paths: {tv: root, book: 'My books', game: 'My games', movie: 'My films'}}})});
    const data = '.obsidian/plugins/jack-library/data.json';
    for (const folder of ['Library', 'Library/TV', 'Library/Movies', 'Library/Movies/Playlists', 'Library/Books', 'Library/Video Games', 'My TV', 'My books', 'My games', 'My films', 'Elsewhere']) m.files.set(folder, new TFolder(folder));
    let failure = '';
    const blocks = new Map<string, (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => void>();
    const on = m.raw.vault.on;
    const subscribe = (...args: Parameters<typeof on>) => {
        const ref = on(...args);
        return {...ref, dispose: () => m.raw.vault.offref(ref)};
    };
    Object.assign(m.raw, {loadLocalStorage: () => null, saveLocalStorage: vi.fn()});
    Object.assign(m.raw.vault, {on: subscribe, configDir: '.obsidian',
        getFolderByPath: (path: string) => m.files.get(path) instanceof TFolder ? m.files.get(path) : null});
    Object.assign(m.raw.vault.adapter, {exists: async (path: string) => path === data,
        read: async (path: string) => {if (path !== data) throw Error('Unexpected read ' + path); return disk;},
        process: async (path: string, edit: (before: string) => string) => {expect(path).toBe(data);
            if (failure === 'before') throw Error('refused');
            disk = edit(disk);
            if (failure === 'after') throw Error('lost acknowledgement');
            return disk;}});
    Object.assign(m.raw.workspace, {on: subscribe, getLeavesOfType: (kind: string) => kind === 'markdown' ? leaves : [],
        iterateAllLeaves: (fn: (leaf: WorkspaceLeaf) => void) => leaves.forEach(fn), getActiveViewOfType: () => null});
    Object.assign(m.raw.metadataCache, {on: subscribe, offref: m.raw.vault.offref,
        getFileCache: (file: TFile) => ({frontmatter: fields.get(file.path)})});
    const plugin = new LibraryPlugin(m.app, {id: 'jack-library', name: 'Library', version: '0.0.0',
        minAppVersion: '1.11.4', author: 'Test', description: 'Synthetic'});
    Object.assign(plugin, {registerBasesView: () => true, addCommand: vi.fn(), addSettingTab: vi.fn(),
        registerMarkdownCodeBlockProcessor: blocks.set.bind(blocks), loadData: async () => JSON.parse(disk),
        registerMarkdownPostProcessor: (process: MarkdownPostProcessor) => processors.push(process),
        registerEditorExtension: (extension: Extension) => extensions.push(extension)});
    const existing = restored ? open(note(), false) : null;
    existing?.section.addClass('library-section-hidden');
    plugin.load();
    cleanup.push(() => plugin.unload());
    expect(await plugin.readyPromise).toBe(true);
    await plugin.index.ready;
    await vi.waitFor(() => expect(extensions).toHaveLength(1));
    expect(processors.length).toBeGreaterThan(0);
    const inventory = vi.spyOn(m.raw.vault, 'getMarkdownFiles');
    const all = vi.spyOn(m.raw.vault, 'getFiles');
    cleanup.push(() => {
        expect(inventory).not.toHaveBeenCalled();
        expect(all).not.toHaveBeenCalled();
        expect(m.writes).toEqual([]);
    });
    function note(name = 'Orbit - S01E01', fm: Record<string, unknown> = episode, content = body, directory = root) {
        const file = m.addFile(directory + '/' + name + '.md', '---\n' + stringifyYaml(fm) + '---\n\n' + content);
        file.parent!.children.push(file);
        fields.set(file.path, {...fm});
        if (plugin.runtimeReady) m.emit('changed', file, m.texts.get(file.path)!);
        return file as unknown as TFile;
    }
    function open(file: TFile, live: boolean, raw = false, retainSections = false, withFooter = false) {
        const containerEl = document.body.createDiv({cls: 'workspace-leaf-content'}), content = containerEl.createDiv({cls: 'view-content'});
        const mode = content.createDiv({cls: raw ? 'markdown-source-view' : live ? 'markdown-source-view is-live-preview' : 'markdown-reading-view'});
        const page = live ? mode : mode.createDiv({cls: 'markdown-preview-view'});
        const sizer = page.createDiv({cls: live ? 'cm-sizer' : 'markdown-preview-sizer'});
        const meta = (live ? sizer : sizer.createDiv({cls: 'mod-header'})).createDiv({cls: 'metadata-container'});
        const property = (key: string) => meta.createDiv({cls: 'metadata-property', text: key, attr: {'data-property-key': key}});
        const summary = property('Summary'), other = property('Other');
        let text = m.texts.get(file.path)!, retained: string | undefined;
        const children: Component[] = [];
        const view = Object.assign(new MarkdownView({} as WorkspaceLeaf), {file, containerEl, contentEl: content,
            getMode: () => live ? 'source' : 'preview', getState: () => ({source: raw}), getViewData: () => text});
        const leaf = {view} as unknown as WorkspaceLeaf;
        leaves.push(leaf);
        const editor = live ? new EditorView({parent: mode, state: EditorState.create({doc: text, selection: {anchor: text.length},
            extensions: [editorInfoField.init(() => ({file, app: m.app} as MarkdownFileInfo)), editorLivePreviewField.init(() => !raw), ...extensions]})}) : null;
        if (editor) Object.assign(view, {editor: {cm: editor}});
        const sourceMode = (value: boolean) => {
            raw = value;
            mode.toggleClass('is-live-preview', !raw);
            editor!.dispatch({effects: modeChange.of(!raw)});
            m.emit('layout-change');
        };
        const close = () => {
            if (!leaves.includes(leaf)) return;
            leaves.splice(leaves.indexOf(leaf), 1);
            for (const child of children.splice(0).reverse()) child.unload();
            editor?.destroy();
            containerEl.remove();
            m.emit('layout-change');
        };
        cleanup.push(close);
        m.emit('file-open', file);
        m.emit('layout-change');
        let scroll = 17.5;
        const section = sizer.createDiv(), retainedElements = new Map<string, HTMLElement>();
        const footer = withFooter ? sizer.createDiv({cls: 'mod-footer'}) : null;
        const draw = () => {
            if (!retainSections) {
                for (const child of children.splice(0).reverse()) child.unload();
                section.empty();
            }
            section.removeClass('library-section-hidden');
            const part = (source: string, html: string) => {
                const element = retainSections && retainedElements.get(source) || section.createDiv(), lineStart = text.split('\n').indexOf(source);
                if (retainSections) retainedElements.set(source, element);
                element.innerHTML = html;
                const ctx = {docId: file.path, sourcePath: file.path, frontmatter: fields.get(file.path),
                    getSectionInfo: () => ({text: retained ?? text, lineStart: retained ? retained.split('\n').indexOf(source) : lineStart, lineEnd: retained ? retained.split('\n').indexOf(source) + 1 : lineStart + 1}),
                    addChild: (child: Component) => {child.load(); children.push(child);}} as unknown as MarkdownPostProcessorContext;
                for (const process of processors) void process(element, ctx);
            };
            part('> [!summary]', '<div class="callout" data-callout="summary"><div class="callout-content">Callout spoiler</div></div>');
            part('---', '<hr>');
            if (text.includes('## Best Picture')) {
                part('## Best Picture', '<h2>Best Picture</h2>');
                part('- [[Tide]] (Winner)', '<ul><li><a href="Tide">Tide</a> (Winner)</li></ul>');
            }
            if (text.includes('## Details')) part('| Field | Value |',
                '<table><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody><tr><td>Year</td><td>2020</td></tr></tbody></table>');
        };
        const rerender = vi.fn(() => {scroll = 0; draw();});
        // Host-driven source replacement is separate from metadata and preview
        // reconstruction. The retained section can stay on an older generation
        // after the pane's getter has already advanced to the saved source.
        const hostReadingSource = (next: string, render = true, layout = true) => {
            expect(live).toBe(false);
            retained = undefined;
            text = next;
            if (render) draw();
            if (layout) m.emit('layout-change');
        };
        const hostDetachedDraw = (attach = true) => {
            expect(live).toBe(false);
            const el = document.createElement('div');
            el.innerHTML = '<table><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody><tr><td>Year</td><td>2020</td></tr></tbody></table>';
            const source = text, lineStart = source.split('\n').indexOf('| Field | Value |');
            expect(el.isConnected).toBe(false);
            const ctx = {docId: file.path, sourcePath: file.path, frontmatter:fields.get(file.path), containerEl: sizer,
                getSectionInfo: () => ({text:source, lineStart, lineEnd:lineStart+3}),
                addChild: (child: Component) => {child.load(); children.push(child);}} as unknown as MarkdownPostProcessorContext;
            for (const process of processors) void process(el,ctx);
            if (attach) section.appendChild(el);
            return el;
        };
        const hostParkedDraw = (next: string) => {
            expect(live).toBe(false);
            text = next;
            const parked = content.createDiv({cls:'markdown-source-view is-live-preview'});
            parked.hidden = true;
            const el = parked.createDiv();
            el.innerHTML = '<table><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody><tr><td>Year</td><td>2020</td></tr></tbody></table>';
            const lineStart = text.split('\n').indexOf('| Field | Value |');
            const ctx = {docId: file.path, sourcePath: file.path, frontmatter: fields.get(file.path),
                containerEl: parked, getSectionInfo: () => ({text, lineStart, lineEnd:lineStart+3}),
                addChild: (child: Component) => {child.load(); children.push(child);}} as unknown as MarkdownPostProcessorContext;
            for (const process of processors) void process(el,ctx);
            return parked;
        };
        // Model a saved property change and Obsidian retaining a Reading section.
        const saveLayout = (explicit: boolean, stale = false, keepSection = false) => {
            retained = keepSection ? text : undefined;
            const fm = fields.get(file.path)!;
            const next = explicit ? text.replace('---\n', '---\nindy-layout: explicit\n') : text.replace('indy-layout: explicit\n', '');
            if (explicit) fm['indy-layout'] = 'explicit'; else delete fm['indy-layout'];
            if (!stale) text = next;
            m.texts.set(file.path, next);
            m.emit('changed', file, next);
            return () => {text = next;};
        };
        if (!live) {
            Object.assign(view, {previewMode: {rerender, getScroll: () => scroll, applyScroll: (value: number) => {scroll = value;}}});
            draw();
        }
        const block = () => {
            const el = sizer.createDiv();
            blocks.get('library')!('view media-header\n', el, {sourcePath: file.path, docId: file.path,
                frontmatter: fields.get(file.path), getSectionInfo: () => null,
                addChild: (child: Component) => {child.load(); children.push(child);}});
            return el;
        };
        return {containerEl, mode, page, editor, view, sourceMode, summary, other, section, footer, rerender, scroll: () => scroll, block, saveLayout, hostReadingSource, hostParkedDraw, hostDetachedDraw, close,
            button: () => mode.querySelector('.library-spoiler-show')};
    }
    function settings() {
        const parent = document.body.createDiv(), panel = new SettingsPanel(m.app, plugin, {containerEl: parent});
        Object.assign(panel, {connections() {}, observations() {}, about() {}});
        const toggles = new Map<string, ToggleComponent>(), rows: Setting[] = [];
        vi.spyOn(Setting.prototype, 'addDropdown').mockImplementation(function (this: Setting, build) {
            build(new DropdownComponent(this.controlEl) as never);
            return this;
        });
        vi.spyOn(Setting.prototype, 'addButton').mockImplementation(function (this: Setting, build) {
            build(new ButtonComponent(this.controlEl) as never);
            return this;
        });
        vi.spyOn(Setting.prototype, 'addToggle').mockImplementation(function (this: Setting, build) {
            const control = new ToggleComponent(this.controlEl);
            toggles.set(this.name, control);
            rows.push(this);
            build(control as never);
            return this;
        });
        Object.assign(plugin, {settingTab: {containerEl: parent, refresh: () => panel.refresh(), hide: () => panel.hide()}});
        panel.display();
        const row = rows.find(r => r.name === label);
        expect(row).toBeDefined();
        expect(row!.desc).toBe(plugin.settings.plainMarkdown
            ? 'Plain view hides headers, widgets and links on media notes. Your choices below are saved.'
            : 'Hide headers and widgets and show Indy blocks as text in Reading view and Live Preview. Your files stay the same.');
        const output = rows.find(r => r.name === outputLabel)!;
        expect(output.desc).toBe('Save properties and plain Markdown without Indy or Bases blocks. Existing notes and indexes stay the same.');
        expect(output.settingEl.previousElementSibling?.querySelector('[data-fd-control="arrange-note-templates"]')).toBeTruthy();
        expect(row!.desc).not.toMatch(/spoiler/iu);
        expect(row!.settingEl.parentElement!.firstElementChild).toBe(row!.settingEl);
        return {panel, output: () => toggles.get(outputLabel)!, titles: () => toggles.get("Always show titles in headers")!, toggle: () => toggles.get(label)!, appearance: () => parent.querySelector<HTMLSelectElement>('select[aria-label="Folio appearance"]')!};
    }
    async function external(plainMarkdown: boolean) {
        disk = JSON.stringify({...JSON.parse(disk), plainMarkdown});
        await plugin.onExternalSettingsChange();
        await tick();
    }
    return {m, plugin, note, open, settings, external, existing, publishSource: (file: TFile, source: string, fm: Record<string, unknown>) => {fields.set(file.path, fm); m.texts.set(file.path, source); m.emit('changed', file, source);}, disk: () => JSON.parse(disk), fail: (when: string) => {failure = when;}};
}

it('only enables plain Markdown for an explicit boolean and retains the chosen header', () => {
    for (const value of [undefined, null, false, 'true', 1, true]) {
        expect(normalizeSettings({plainMarkdown: value, markdownOnlyNewNotes: value, productionHeader: false, productionHeaderChosen: true}))
            .toMatchObject({plainMarkdown: value === true, markdownOnlyNewNotes: value === true, productionHeader: false});
    }
});

function stubHeaderIcons() {
    vi.stubGlobal('createSvg', (tag: string) => {
        const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
        return Object.assign(el, {createSvg: (child: string) => el.appendChild(document.createElementNS(el.namespaceURI, child))});
    });
}

it.each(['Library/TV', 'My TV'])('supplies an Episode body in both modes in %s without touching its Markdown', async root => {
    stubHeaderIcons();
    const h = await setup(root, true);
    const file = h.note('Orbit - S01E01', {...episode, Director: 'Alex Reed', Writer: ['Uma Gale'], Runtime: 41},
        '> [!summary]\n> Private plot.\n');
    const read = h.open(file, false), live = h.open(file, true);
    const sizer = read.section.parentElement!, footer = sizer.createDiv({cls: 'mod-footer'});
    const original = live.editor!.state.doc;
    const active = () => [read, live].map(p => p.mode.querySelector('.library-tv-body'));
    await vi.dynamicImportSettled();
    await vi.waitFor(() => expect(active().map(x => !!x)).toEqual([true, true]));
    for (const part of active()) {
        expect(part!.textContent).toContain('Alex Reed');
        expect(part!.textContent).toContain('Uma Gale');
        expect(part!.textContent).not.toContain('Private plot');
        expect(part!.parentElement!.hasAttribute('data-folio-appearance')).toBe(true);
    }
    const first = active()[0];
    footer.remove();
    await tick();
    const replacement = sizer.createDiv({cls: 'mod-footer'});
    await vi.waitFor(() => expect(replacement.querySelector('.library-tv-body')).toBe(first));
    live.sourceMode(true);
    expect(active()[1]).toBeNull();
    live.sourceMode(false);
    await vi.waitFor(() => expect(active()[1]).toBeTruthy());
    await h.external(true);
    await vi.waitFor(() => expect(active()).toEqual([null, null]));
    expect(live.editor!.state.doc).toBe(original);
    await h.external(false);
    await vi.waitFor(() => expect(active().map(x => x?.textContent.includes('Alex Reed'))).toEqual([true, true]));
    const end = original.length;
    live.editor!.dispatch({changes: {from: end, insert: '\n## Credits\n\nMy own credits.\n'}});
    await vi.waitFor(() => expect(active()[1]?.textContent).not.toContain('Alex Reed'));
    expect(active()[0]?.textContent).toContain('Alex Reed');
    expect(live.editor!.state.doc.toString()).toBe(original.toString() + '\n## Credits\n\nMy own credits.\n');
});

it('applies the saved link style and sources in Reading and Live Preview without remounting either editor', async () => {
    stubHeaderIcons();
    const h = await setup('Library/TV', true);
    const file = h.note('Night Crossing', {Type:'Movie', Title:'Night Crossing', Status:'Queue', tmdb_id:27}, body, 'Library/Movies');
    const read = h.open(file, false), live = h.open(file, true);
    h.settings();
    const find = (page: typeof read) => page.mode.querySelector<HTMLElement>('.library-header-links')!;
    await vi.waitFor(() => expect([read,live].map(find).every(Boolean)).toBe(true));
    const rows = [read,live].map(find), doc = live.editor!.state.doc;
    const first = rows.map(row=>row.querySelector('a'));
    const quick = [read,live].map(page=>page.mode.querySelector<HTMLButtonElement>('.library-header-tools > button[data-tool="Note"]')!);
    expect(quick.map(b=>b?.textContent)).toEqual(['Quick note', 'Quick note']);
    expect(rows.every(row=>row.textContent.includes('Rotten Tomatoes'))).toBe(true);
    const style = document.querySelector<HTMLSelectElement>('.library-link-settings select[aria-label="Link style"]')!;
    style.value = 'icons';
    style.dispatchEvent(new Event('change'));
    await vi.waitFor(()=>expect(rows.every(row=>row.hasClass('is-icon-links'))).toBe(true));
    const set = (name: string) => document.querySelector<HTMLElement>('.library-link-settings [aria-label="'+name+' for Movies"]')!.click();
    set('Rotten Tomatoes');
    set('Metacritic');
    await vi.waitFor(() => expect(rows.every(row=>!row.querySelector('[aria-label="Rotten Tomatoes"]') &&
        !!row.querySelector('[aria-label=Metacritic]'))).toBe(true));
    expect(h.disk()).toMatchObject({linkIcons:true, headerLinks:{'movie/Rotten Tomatoes':false,'movie/Metacritic':true}});
    expect(quick.every(b=>b.isConnected && !b.hidden && b.textContent==='Quick note')).toBe(true);
    set('Quick note');
    await vi.waitFor(() => expect(quick.every(b=>b.hidden)).toBe(true));
    expect(h.disk()).toMatchObject({headerLinks:{'movie/Quick note':false}});
    set('Quick note');
    await vi.waitFor(() => expect(quick.every(b=>b.isConnected && !b.hidden)).toBe(true));
    expect([read,live].every((page,i)=>find(page)===rows[i] && find(page).querySelector('a')===first[i])).toBe(true);
    expect(live.editor!.state.doc).toBe(doc);
    expect(h.m.writes).toHaveLength(0);
});

it('shows media titles by default and changes only the chosen preference across both live headers', async () => {
    stubHeaderIcons();
    const h = await setup('Library/TV', true);
    const file = h.note();
    const read = h.open(file, false), live = h.open(file, true);
    const headers = () => [read, live].map(page => page.mode.querySelector<HTMLElement>('[data-library-header-kind=tv-episode]')!);
    const {titles} = h.settings();
    expect(titles()?.getValue()).toBe(true);
    await vi.waitFor(() => expect(headers().every(Boolean)).toBe(true));
    const original = headers(), doc = live.editor!.state.doc;
    const old = h.disk();
    for (const on of [false, true]) {
        titles().toggleEl.click();
        await tick();
        expect(titles().getValue()).toBe(on);
        expect(h.plugin.settings.showMediaTitles).toBe(h.disk().showMediaTitles);
        expect(h.disk()).toMatchObject(old);
        expect(h.disk().showMediaTitles).toBe(on ? undefined : false);
        expect(headers().every((root, i) => root === original[i] && root.classList.contains('is-inline-title-only') === !on)).toBe(true);
        expect(live.editor!.state.doc).toBe(doc);
        expect(h.plugin.settings.plainMarkdown).toBe(false);
    }
});
it('accepts only an explicit false for the inline title preference', () => {
    for (const v of [undefined, null, true, 0, 'false', false])
        expect(normalizeSettings({showMediaTitles: v}).showMediaTitles).toBe(v === false ? false : undefined);
});
it.each(['before', 'after'])('recovers the confirmed media title choice when a write fails %s publication', async when => {
    const h = await setup(), {titles} = h.settings();
    h.fail(when);
    titles().toggleEl.click();
    await tick();
    expect(titles().getValue()).toBe(when !== 'after');
    expect(h.disk().showMediaTitles).toBe(when === 'after' ? false : undefined);
    expect(h.plugin.settings.showMediaTitles).toBe(h.disk().showMediaTitles);
});

it.each(['My TV', 'Library/TV'])('toggles open Reading and Live Preview, preserves drafts, native callouts and the independent Header choice in %s', async root => {
    const h = await setup(root), file = h.note(), read = h.open(file, false), live = h.open(file, true);
    const other = h.open(h.note('Notebook', {Type: 'book'}, body, 'Elsewhere'), false);
    const cm = live.editor!;
    cm.dispatch({changes: {from: cm.state.doc.length, insert: 'Unsaved draft'}, selection: {anchor: cm.state.doc.length + 3}});
    const {doc, selection} = cm.state, snapshot = vi.spyOn(cm, 'scrollSnapshot');
    await tick();
    expect(read.button()).toBeNull();
    expect(live.button()).toBeNull();
    const {toggle} = h.settings(), disk = h.disk();
    expect(toggle().getValue()).toBe(false);
    for (const plain of [true, false]) {
        toggle().toggleEl.click();
        await tick();
        expect(h.disk()).toMatchObject({...disk, plainMarkdown: plain});
        expect(h.plugin.settings.productionHeader).toBe(false);
        expect(h.plugin.settings).not.toHaveProperty('hideSpoilers');
        expect(h.disk()).toHaveProperty('hideSpoilers', true);
        expect([hidden(read.summary), hidden(live.summary), !!read.button(), !!live.button()]).toEqual(Array(4).fill(false));
        expect(read.scroll()).toBe(17.5);
        expect(read.section.querySelector('.callout')!.textContent).toContain('Callout spoiler');
        if (plain) {
            expect(read.containerEl.hasAttribute('data-library-plain')).toBe(true);
            expect(live.containerEl.hasAttribute('data-library-plain')).toBe(true);
            expect(read.section.querySelector('.library-section-hidden, [data-library-section], .library-summary-callout')).toBeNull();
            expect(cm.contentDOM.textContent).toContain('Callout spoiler');
        }
        expect(snapshot).toHaveBeenCalled();
        expect(cm.state.doc).toBe(doc);
        expect(cm.state.selection.eq(selection)).toBe(true);
        expect(other.rerender).not.toHaveBeenCalled();
        await h.plugin.onExternalSettingsChange();
        expect(toggle().getValue()).toBe(plain);
    }
});

it.each(['before', 'after'])('reconciles a failed save %s publication, without leaking the edit to a later save', async when => {
    const h = await setup(), file = h.note(), read = h.open(file, false), {toggle} = h.settings();
    const stale = toggle();
    h.fail(when);
    stale.toggleEl.click();
    await tick();
    h.fail('');
    expect(toggle()).not.toBe(stale);
    stale.toggleEl.click();
    h.plugin.settings.renderBlocks = false;
    await h.plugin.saveSettings();
    await h.plugin.onExternalSettingsChange();
    expect(h.disk().plainMarkdown ?? false).toBe(when === 'after');
    if (when === 'before') expect(h.disk()).not.toHaveProperty('plainMarkdown');
    expect(toggle().getValue()).toBe(when === 'after');
    expect(read.button()).toBeNull();
    expect(hidden(read.summary)).toBe(false);
});

it('opens from stored plain mode, suppresses typed blocks, then repaints an existing Live Preview block on external changes', async () => {
    const h = await setup('Library/TV', true, true), file = h.note(), live = h.open(file, true);
    const run = vi.spyOn(h.plugin.runner, 'run').mockImplementation(async el => {el.setText('Rendered block');});
    const el = live.block();
    await tick();
    expect(run).not.toHaveBeenCalled();
    expect(el.querySelector('pre code')?.textContent).toBe('view media-header\n');
    expect(live.button()).toBeNull();
    await h.external(false);
    expect(el.textContent).toBe('Rendered block');
    await h.external(true);
    expect(el.querySelector('pre code')?.textContent).toBe('view media-header\n');
    expect(live.containerEl.querySelector('.library-auto-header, .library-has-header')).toBeNull();
});

it('restores title, properties and source when switching modes even with the Library header enabled', async () => {
    const h = await setup('Library/TV', true), file = h.note(undefined, {...episode, notetoolbar: 'Media', cssclasses: ['library-page-title', 'personal']});
    const live = h.open(file, true, true), title = live.mode.createDiv({cls: 'inline-title', text: 'Orbit'});
    const source = () => {
        expect(live.mode.hasClass('personal')).toBe(true);
        expect(live.mode.hasClass('library-note-toolbar')).toBe(false);
        expect(hidden(title) || hidden(live.summary) || hidden(live.other)).toBe(false);
        expect(live.containerEl.hasClass('library-has-header')).toBe(false);
        expect(live.containerEl.querySelector('.library-has-header,.library-auto-header,.library-keeps-toolbar,.library-live-widget')).toBeNull();
        expect(live.editor!.contentDOM.textContent).toContain('Callout spoiler');
    };
    await tick();
    source();
    live.sourceMode(false);
    await vi.waitFor(() => expect(live.mode.querySelector('.library-auto-header')).not.toBeNull());
    expect(hidden(title)).toBe(true);
    live.sourceMode(true);
    await tick();
    source();
    live.sourceMode(false);
    await vi.waitFor(() => expect(live.mode.querySelector('.library-auto-header')).not.toBeNull());
    const snapshot = live.editor!.scrollSnapshot.bind(live.editor);
    const anchored = vi.spyOn(live.editor!, 'scrollSnapshot').mockImplementationOnce(() => {
        expect(live.mode.querySelector('.library-auto-header')).not.toBeNull();
        return snapshot();
    });
    await h.external(true);
    await tick();
    expect(anchored).toHaveBeenCalled();
    source();
    await h.external(false);
    await vi.waitFor(() => expect(live.mode.querySelectorAll('.library-auto-header')).toHaveLength(1));
});

it('keeps unrelated Areas reference body text visible in Source and Live Preview', async () => {
    const h = await setup(), file = h.note('Person', {Type: 'person'}, '# Person\n\nText', 'Areas/People');
    const live = h.open(file, true, true);
    expect(live.editor!.contentDOM.textContent).toContain('# Person');
    live.sourceMode(false);
    expect(live.editor!.contentDOM.textContent).toContain('# Person');
    live.sourceMode(true);
    expect(live.editor!.contentDOM.textContent).toContain('# Person');
});

it.each([['movie', 'Library/Movies'], ['book', 'Library/Books'], ['game', 'Library/Video Games']])(
    'restores the Markdown table, callout and line breaks in both open modes of a %s', async (Type, folder) => {
        const h = await setup('Library/TV', true), file = h.note('Orbit', {Type, Status: 'Queue'},
            body + '\n---\n\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |\n\n## Notes\nEnd', folder);
        const read = h.open(file, false), live = h.open(file, true);
        const table = () => read.section.querySelector('table'), widget = () => live.mode.querySelector('.library-live-widget');
        await tick();
        expect(read.section.querySelector('hr')!.closest('.library-section-hidden')).toBeNull();
        expect(read.section.querySelector('.library-facts')).not.toBeNull();
        expect(widget()).not.toBeNull();
        const {toggle, appearance} = h.settings(), look = appearance().value;
        toggle().toggleEl.click();
        await tick();
        expect(appearance().value).toBe(look);
        expect(table()?.textContent).toContain('2020');
        expect(read.section.querySelector('[data-library-section],.library-section-hidden,.library-facts,.library-auto-header')).toBeNull();
        expect(read.section.querySelector('.callout')).not.toBeNull();
        expect(widget()).toBeNull();
        expect(live.editor!.contentDOM.textContent).toContain('| Year | 2020 |');
        expect(live.editor!.contentDOM.textContent).toContain('---');
        expect(h.plugin.settings.productionHeader).toBe(true);
        toggle().toggleEl.click();
        await tick();
        expect(read.section.querySelector('hr')!.closest('.library-section-hidden')).toBeNull();
        expect(read.section.querySelector('.library-facts')).not.toBeNull();
        expect(widget()).not.toBeNull();
    });

it.each([['movie', 'Library/Movies'], ['book', 'Library/Books'], ['game', 'Library/Video Games']])(
    'keeps explicit-mode %s native in both real plugin render paths without a fence', async (Type, folder) => {
        const h = await setup('Library/TV', true);
        const file = h.note('Orbit', {Type, Status: 'Queue', 'indy-layout': 'explicit'},
            body + '\n---\n\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |\n\n## Notes\nPersonal writing.', folder);
        const read = h.open(file, false), live = h.open(file, true);
        const before = h.m.texts.get(file.path);
        const native = () => {
            expect(read.section.querySelector('table')?.textContent).toContain('2020');
            expect(read.section.querySelector('.callout')?.textContent).toContain('Callout spoiler');
            expect(read.section.querySelector('hr')).not.toBeNull();
            for (const pane of [read, live]) {
                expect(pane.containerEl.querySelector('.library-auto-header,.library-has-header,.library-facts,.library-section-hidden,.library-awaiting-header,.library-live-widget,[data-library-section]')).toBeNull();
            }
            expect(live.editor!.contentDOM.textContent).toContain('| Year | 2020 |');
            expect(live.editor!.contentDOM.textContent).toContain('Personal writing.');
            expect(h.m.texts.get(file.path)).toBe(before);
        };
        await tick();
        native();
        // Plain view can be toggled independently. Returning to normal display
        // must not produce a footer or a header on an opted-in, fence-free note.
        await h.external(true);
        native();
        await h.external(false);
        native();
    });

it.each([false, true])('reconciles the actual same-owner Details generation after a marked, old, then marked native source delivery (metadata first: %s)', async metadataFirst => {
    const h = await setup('Library/TV', true);
    const fm = {Type: 'movie', Status: 'Queue', cssclasses: ['library-page-title']};
    const file = h.note('Race', fm, body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const old = h.m.texts.get(file.path)!;
    const marked = old.replace('Type: movie', 'Type: movie\nindy-layout: explicit');
    // Before metadata catches up, the first actual source and processor both
    // say explicit. A subsequent same-owner native generation is truly old.
    h.m.texts.set(file.path, marked);
    const affected = h.open(file,false), peer = h.open(file,false);
    await vi.waitFor(() => expect(affected.section.querySelector('table')).not.toBeNull());
    const peerTable = peer.section.querySelector('table');
    expect(peerTable).not.toBeNull();
    if (metadataFirst) h.publishSource(file,marked,{...fm,'indy-layout':'explicit'});
    affected.hostReadingSource(old);
    await vi.waitFor(() => expect(affected.section.querySelector('.library-facts')?.textContent).toContain('2020'));
    const facts = affected.section.querySelector('.library-facts');
    expect(affected.rerender).not.toHaveBeenCalled();
    expect(peer.section.querySelector('table')).toBe(peerTable);
    // Source getter catches up without a new section processor or layout event;
    // a confirmed metadata event is the only remaining opportunity to repaint.
    affected.hostReadingSource(marked,false,false);
    expect(affected.section.querySelector('.library-facts')).toBe(facts);
    if (!metadataFirst) h.publishSource(file,marked,{...fm,'indy-layout':'explicit'});
    await vi.waitFor(() => expect(affected.rerender).toHaveBeenCalledOnce());
    expect(affected.section.querySelector('table')?.textContent).toContain('2020');
    expect(affected.section.querySelector('.library-facts')).toBeNull();
    expect(affected.scroll()).toBe(17.5);
    expect(peer.rerender).not.toHaveBeenCalled();
    expect(peer.section.querySelector('table')).toBe(peerTable);
    h.m.emit('layout-change');
    h.publishSource(file,marked,{...fm,'indy-layout':'explicit'});
    await tick();
    expect(affected.rerender).toHaveBeenCalledOnce();
    expect(peer.rerender).not.toHaveBeenCalled();
    expect(h.m.texts.get(file.path)).toBe(marked);
    expect(h.m.writes).toEqual([]);
});

it('reconciles a detached actual old Reading generation once its transformed section mounts in the exact prior explicit owner', async () => {
    const h = await setup('Library/TV', true), fm = {Type:'movie',Status:'Queue',cssclasses:['library-page-title']};
    const file=h.note('Detached generation',fm,body+'\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |','Library/Movies');
    const old=h.m.texts.get(file.path)!, marked=old.replace('Type: movie','Type: movie\nindy-layout: explicit');
    h.m.texts.set(file.path,marked);
    const read=h.open(file,false), peer=h.open(file,false);
    expect(read.section.querySelector('table')).not.toBeNull();
    const peerNative=peer.section.querySelector('table');
    expect(peerNative).not.toBeNull();
    // The native renderer first invokes the real processors on a detached
    // element with exact ctx.containerEl, then attaches it in its own pane.
    read.hostReadingSource(old,false,false);
    read.section.empty();
    const mounted=read.hostDetachedDraw();
    expect(mounted.isConnected).toBe(true);
    await vi.waitFor(()=>expect(mounted.querySelector('.library-facts')?.textContent).toContain('2020'));
    const facts=mounted.querySelector('.library-facts');
    h.m.emit('layout-change'); // actual same-owner old-source layout event
    expect(read.rerender).not.toHaveBeenCalled();
    expect(peer.section.querySelector('table')).toBe(peerNative);
    read.hostReadingSource(marked,false,false);
    expect(mounted.querySelector('.library-facts')).toBe(facts);
    h.publishSource(file,marked,{...fm,'indy-layout':'explicit'});
    await vi.waitFor(()=>expect(read.rerender).toHaveBeenCalledOnce());
    expect(read.section.querySelector('table')?.textContent).toContain('2020');
    expect(read.section.querySelector('.library-facts')).toBeNull();
    expect(peer.rerender).not.toHaveBeenCalled();
    expect(peer.section.querySelector('table')).toBe(peerNative);
    h.publishSource(file,marked,{...fm,'indy-layout':'explicit'});
    await tick();
    expect(read.rerender).toHaveBeenCalledOnce();
    expect(h.m.texts.get(file.path)).toBe(marked);
    expect(h.m.writes).toEqual([]);
});

it('keeps a detached old native table untransformed when the marked source arrives before its queued section draw', async () => {
    const h=await setup('Library/TV',true),fm={Type:'movie',Status:'Queue',cssclasses:['library-page-title']};
    const file=h.note('Before actual draw',fm,body+'\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |','Library/Movies');
    const old=h.m.texts.get(file.path)!,marked=old.replace('Type: movie','Type: movie\nindy-layout: explicit');
    h.m.texts.set(file.path,marked);
    const read=h.open(file,false),peer=h.open(file,false),peerNative=peer.section.querySelector('table');
    read.hostReadingSource(old,false,false);
    read.section.empty();
    const nativeSection=read.hostDetachedDraw(),native=nativeSection.querySelector('table');
    expect(native).not.toBeNull();
    expect(nativeSection.hasAttribute('data-library-section')).toBe(true);
    // The actual native table has attached, but the existing readiness
    // microtask has not processed its old postprocessor snapshot yet.
    read.hostReadingSource(marked,false,false);
    h.publishSource(file,marked,{...fm,'indy-layout':'explicit'});
    await tick();
    expect(nativeSection.querySelector('table')).toBe(native);
    expect(nativeSection.querySelector('.library-facts')).toBeNull();
    expect(nativeSection.hasAttribute('data-library-section')).toBe(false);
    expect(nativeSection.hasAttribute('data-library-run')).toBe(false);
    expect(nativeSection.hasClass('library-reserved')).toBe(false);
    expect(read.rerender).not.toHaveBeenCalled();
    expect(peer.rerender).not.toHaveBeenCalled();
    expect(peer.section.querySelector('table')).toBe(peerNative);
    expect(h.m.writes).toEqual([]);
});

it('does not record a native queued legacy processor whose exact candidate never attaches', async () => {
    const h=await setup('Library/TV',true),fm={Type:'movie',Status:'Queue','indy-layout':'explicit'};
    const file=h.note('Discarded section',fm,body+'\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |','Library/Movies');
    const marked=h.m.texts.get(file.path)!,old=marked.replace('indy-layout: explicit\n','');
    const read=h.open(file,false),native=read.section.querySelector('table');
    read.hostReadingSource(old,false,false);
    const discarded=read.hostDetachedDraw(false);
    await vi.waitFor(()=>expect(discarded.querySelector('.library-facts')).not.toBeNull());
    expect(discarded.isConnected).toBe(false);
    expect(read.section.querySelector('table')).toBe(native);
    read.hostReadingSource(marked,false,false);
    h.publishSource(file,marked,fm);
    await tick();
    expect(read.rerender).not.toHaveBeenCalled();
    expect(read.section.querySelector('table')).toBe(native);
    expect(h.m.writes).toEqual([]);
});

it('does not latch a legacy draw merely from property inspector or same-owner source/layout notifications', async () => {
    const h = await setup('Library/TV', true), fm = {Type: 'movie', Status: 'Queue', 'indy-layout':'explicit'};
    const file = h.note('Inspector', fm, body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const marked = h.m.texts.get(file.path)!, legacy = marked.replace('indy-layout: explicit\n','');
    const read = h.open(file,false);
    await vi.waitFor(() => expect(read.section.querySelector('table')).not.toBeNull());
    const native = read.section.querySelector('table');
    read.hostReadingSource(legacy,false);
    read.hostReadingSource(marked,false);
    h.publishSource(file,marked,fm);
    h.m.emit('layout-change');
    await tick();
    expect(read.rerender).not.toHaveBeenCalled();
    expect(read.section.querySelector('table')).toBe(native);
    expect(read.section.querySelector('.library-facts')).toBeNull();
});

it.each([
    ['indy-layout:', {Type:'movie','indy-layout': null}],
    ['indy-layout: explicit\nindy-layout: legacy', {}],
    ['indy-layout: [explicit', {}],
] as const)('keeps prior explicit actual redraw native after cache drops on %s', async (decl,cache) => {
    const h = await setup('Library/TV', true), fm = {Type:'movie',Status:'Queue','indy-layout':'explicit'};
    const file = h.note('Ambiguous generation',fm,body+'\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |','Library/Movies');
    const marked = h.m.texts.get(file.path)!, bad=marked.replace('indy-layout: explicit',decl);
    const read = h.open(file,false), peer=h.open(file,false);
    const peerTable=peer.section.querySelector('table');
    read.hostReadingSource(bad,false);
    h.publishSource(file,bad,cache);
    expect(read.rerender).not.toHaveBeenCalled();
    read.hostReadingSource(bad); // actual mounted postprocessor after cache/ctx dropped
    await tick();
    expect(read.section.querySelector('.library-facts')).toBeNull();
    expect(read.section.querySelector('table')).not.toBeNull();
    read.hostReadingSource(marked,false);
    h.publishSource(file,marked,fm);
    await tick();
    expect(read.rerender).not.toHaveBeenCalled();
    expect(peer.section.querySelector('table')).toBe(peerTable);
    expect(peer.rerender).not.toHaveBeenCalled();
});

it('suppresses exact detached Reading context with prior explicit state without borrowing it into a valid legacy peer', async () => {
    const h = await setup('Library/TV', true), fm = {Type: 'movie',Status:'Queue'};
    const file=h.note('Detached',fm,body+'\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |','Library/Movies');
    const old=h.m.texts.get(file.path)!, marked=old.replace('Type: movie','Type: movie\nindy-layout: explicit');
    const peer=h.open(file,false);
    await vi.waitFor(()=>expect(peer.section.querySelector('.library-facts')).not.toBeNull());
    const facts=peer.section.querySelector('.library-facts');
    h.m.texts.set(file.path,marked);
    const read=h.open(file,false), bad=marked.replace('indy-layout: explicit','indy-layout:');
    read.hostReadingSource(bad,false);
    h.publishSource(file,bad,{...fm,'indy-layout':null});
    const detached=read.hostDetachedDraw();
    await tick();
    expect(detached.querySelector('table')).not.toBeNull();
    expect(detached.querySelector('.library-facts')).toBeNull();
    expect(peer.section.querySelector('.library-facts')).toBe(facts);
    expect(peer.rerender).not.toHaveBeenCalled();
    read.hostReadingSource(marked,false);
    h.publishSource(file,marked,{...fm,'indy-layout':'explicit'});
    await tick();
    expect(read.rerender).not.toHaveBeenCalled();
    expect(peer.rerender).not.toHaveBeenCalled();
    expect(peer.section.querySelector('.library-facts')).toBe(facts);
});

it('does not treat a hidden parked source subtree postprocessor as actual Reading legacy admission', async () => {
    const h = await setup('Library/TV', true), fm = {Type:'movie',Status:'Queue','indy-layout':'explicit'};
    const file=h.note('Parked',fm,body+'\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |','Library/Movies');
    const marked=h.m.texts.get(file.path)!, old=marked.replace('indy-layout: explicit\n','');
    const read=h.open(file,false), native=read.section.querySelector('table');
    const parked=read.hostParkedDraw(old);
    // Exercise actual production section processor under the parked root.
    expect(parked.hidden).toBe(true);
    await tick();
    expect(parked.querySelector('table,.library-facts')).not.toBeNull();
    expect(read.section.querySelector('table')).toBe(native);
    read.hostReadingSource(marked,false,false);
    h.publishSource(file,marked,fm);
    await new Promise(r=>setTimeout(r,100));
    expect(read.rerender).not.toHaveBeenCalled();
    expect(read.section.querySelector('table')).toBe(native);
});

it.each(['indy-layout:', 'indy-layout: explicit\nindy-layout: legacy', 'indy-layout: [explicit'])('does not infer a legacy draw from ambiguous source %s', async declaration => {
    const h = await setup('Library/TV', true), fm = {Type: 'movie', Status: 'Queue', 'indy-layout':'explicit'};
    const file = h.note('Ambiguous', fm, body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const marked = h.m.texts.get(file.path)!;
    const read = h.open(file,false), ambiguous = marked.replace('indy-layout: explicit', declaration);
    read.hostReadingSource(ambiguous); // cache remains explicitly marked while host redraws
    expect(read.section.querySelector('.library-facts')).toBeNull();
    const native = read.section.querySelector('table');
    expect(native).not.toBeNull();
    h.publishSource(file,ambiguous,{Type:'movie'});
    // A later property cache rebuild is not a re-render.
    read.hostReadingSource(marked,false);
    h.publishSource(file,marked,fm);
    await tick();
    expect(read.rerender).not.toHaveBeenCalled();
    expect(read.section.querySelector('table')).toBe(native);
});

it('keeps dirty legacy evidence through an ambiguous cache/source update, then settles confirmed marked bytes once', async () => {
    const h = await setup('Library/TV', true), fm = {Type: 'movie', Status: 'Queue','indy-layout':'explicit'};
    const file = h.note('Dirty', fm, body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const marked = h.m.texts.get(file.path)!, bad = marked.replace('indy-layout: explicit','indy-layout:');
    const read = h.open(file,false), old = marked.replace('indy-layout: explicit\n','');
    read.hostReadingSource(old); // existing confirmed cache arms exact convergence
    await vi.waitFor(() => expect(read.section.querySelector('.library-facts')).not.toBeNull());
    const facts = read.section.querySelector('.library-facts');
    read.hostReadingSource(bad,false);
    h.publishSource(file,bad,{Type:'movie','indy-layout':null});
    await new Promise(r => setTimeout(r,80));
    expect(read.rerender).not.toHaveBeenCalled();
    expect(read.section.querySelector('.library-facts')).toBe(facts);
    read.hostReadingSource(marked,false);
    h.publishSource(file,marked,fm);
    await vi.waitFor(() => expect(read.rerender).toHaveBeenCalledOnce());
    expect(read.section.querySelector('table')).not.toBeNull();
    expect(read.section.querySelector('.library-facts')).toBeNull();
});

it.each(['source mode','close','navigate','rename'] as const)('cancels dirty evidence and pending repaint on exact-owner %s', async action => {
    const h = await setup('Library/TV', true), fm = {Type: 'movie',Status:'Queue','indy-layout':'explicit'};
    const file = h.note('Dirty owner', fm, body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const marked = h.m.texts.get(file.path)!, legacy = marked.replace('indy-layout: explicit\n','');
    const read = h.open(file,false), peer = h.open(file,false);
    const peerTable = peer.section.querySelector('table');
    expect(peerTable).not.toBeNull();
    read.hostReadingSource(legacy);
    await vi.waitFor(() => expect(read.section.querySelector('.library-facts')).not.toBeNull());
    if (action === 'source mode') Object.assign(read.view,{getMode: () => 'source'});
    if (action === 'close') read.close();
    if (action === 'navigate') read.view.file = h.note('Elsewhere',fm,'Unrelated','Library/Movies');
    if (action === 'rename') file.path = 'Library/Movies/Renamed.md';
    h.m.emit('layout-change');
    read.hostReadingSource(marked,false,false);
    if (action !== 'rename') h.publishSource(file,marked,fm);
    await new Promise(r => setTimeout(r,100));
    expect(read.rerender).not.toHaveBeenCalled();
    expect(peer.rerender).not.toHaveBeenCalled();
    expect(peer.section.querySelector('table')).toBe(peerTable);
    if (action === 'source mode') {
        Object.assign(read.view,{getMode: () => 'preview'});
        read.hostReadingSource(marked);
        h.publishSource(file,marked,fm);
        await tick();
        expect(read.rerender).not.toHaveBeenCalled();
    }
});

it('does not supersede an authoritative pending reverse when its actual legacy section arrives', async () => {
    const h = await setup('Library/TV', true), fm = {Type: 'movie',Status:'Queue','indy-layout':'explicit'};
    const file = h.note('Reverse authority', fm, body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const marked = h.m.texts.get(file.path)!, old = marked.replace('indy-layout: explicit\n','');
    const read = h.open(file,false), peer = h.open(file,false);
    const peerTable = peer.section.querySelector('table');
    const reverse = read.saveLayout(false,true);
    expect(read.rerender).not.toHaveBeenCalled();
    reverse();
    read.hostReadingSource(old);
    await vi.waitFor(() => expect(read.rerender).toHaveBeenCalledOnce());
    expect(read.section.querySelector('.library-facts')).not.toBeNull();
    expect(peer.section.querySelector('table')).toBe(peerTable);
    const second = read.saveLayout(true,true);
    second();
    read.section.appendChild(document.createElement('span'));
    await vi.waitFor(() => expect(read.rerender).toHaveBeenCalledTimes(2));
    expect(read.section.querySelector('table')).not.toBeNull();
    h.publishSource(file,marked,fm);
    await tick();
    expect(read.rerender).toHaveBeenCalledTimes(2);
    expect(peer.rerender).not.toHaveBeenCalled();
    expect(peer.section.querySelector('table')).toBe(peerTable);
});

it('restores a retained Reading table and native title when the saved marker changes, not on an unchanged marker', async () => {
    const h = await setup('Library/TV', true);
    const file = h.note('Orbit', {Type: 'movie', Status: 'Queue', cssclasses: ['library-page-title']},
        body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const read = h.open(file, false);
    const title = read.page.querySelector('.mod-header')!.createDiv({cls: 'inline-title', text: 'Orbit'});
    await vi.waitFor(() => expect(read.section.querySelector('.library-facts')).not.toBeNull());
    read.saveLayout(true);
    await vi.waitFor(() => expect(read.section.querySelector('table')?.textContent).toContain('2020'));
    expect(read.rerender).toHaveBeenCalledTimes(1);
    expect(read.scroll()).toBe(17.5);
    expect(hidden(title)).toBe(false);
    expect(read.containerEl.querySelector('.library-auto-header,.library-facts,.library-section-hidden')).toBeNull();
    h.m.emit('changed', file, h.m.texts.get(file.path));
    expect(read.rerender).toHaveBeenCalledTimes(1);
    read.saveLayout(false);
    await vi.waitFor(() => expect(read.section.querySelector('.library-facts')).not.toBeNull());
    expect(read.rerender).toHaveBeenCalledTimes(2);
});

it.each([true, false])('waits for retained Reading bytes after an early metadata event (repeat event: %s)', async repeat => {
    const h = await setup('Library/TV', true);
    const file = h.note('Orbit', {Type: 'movie', Status: 'Queue'}, body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const read = h.open(file, false);
    await vi.waitFor(() => expect(read.section.querySelector('.library-facts')).not.toBeNull());
    const advance = read.saveLayout(true, true);
    expect(read.rerender).not.toHaveBeenCalled();
    // The metadata event did not consume the transition on old bytes.
    advance();
    if (repeat) h.m.emit('changed', file, h.m.texts.get(file.path));
    await vi.waitFor(() => expect(read.section.querySelector('table')?.textContent).toContain('2020'));
    expect(read.rerender).toHaveBeenCalledTimes(1);
    expect(read.scroll()).toBe(17.5);
    expect(read.section.querySelector('.library-facts,.library-section-hidden')).toBeNull();
    h.m.emit('changed', file, h.m.texts.get(file.path));
    expect(read.rerender).toHaveBeenCalledTimes(1);
});

it('does not lose an explicit transition when the Reading source arrives after the bounded retry window', async () => {
    const h = await setup('Library/TV', true);
    const file = h.note('Orbit', {Type: 'movie', Status: 'Queue'}, body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const read = h.open(file,false);
    await vi.waitFor(() => expect(read.section.querySelector('.library-facts')).not.toBeNull());
    const advance = read.saveLayout(true, true);
    await new Promise(r => setTimeout(r, 2200));
    advance();
    read.section.appendChild(document.createElement('span')); // native retained pane gets its later DOM update
    await vi.waitFor(() => expect(read.section.querySelector('table')).not.toBeNull());
    expect(read.rerender).toHaveBeenCalledTimes(1);
});

it.each(['close', 'unload', 'reverse'])('disconnects a pending retained Reading observer on %s', async action => {
    const h = await setup('Library/TV', true);
    const file = h.note('Orbit', {Type: 'movie', Status: 'Queue'}, body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const read = h.open(file,false);
    await vi.waitFor(() => expect(read.section.querySelector('.library-facts')).not.toBeNull());
    const observe = vi.spyOn(MutationObserver.prototype,'observe');
    const disconnect = vi.spyOn(MutationObserver.prototype,'disconnect');
    const advance = read.saveLayout(true,true);
    const index = observe.mock.calls.findIndex(([target]) => target === read.containerEl);
    expect(index).toBeGreaterThanOrEqual(0);
    const observer = observe.mock.contexts[index];
    if (action === 'close') read.close();
    if (action === 'unload') h.plugin.unload();
    if (action === 'reverse') read.saveLayout(false);
    expect(disconnect.mock.contexts).toContain(observer);
    advance();
    read.section.appendChild(document.createElement('span'));
    await new Promise(r => setTimeout(r, 100));
    expect(read.rerender).not.toHaveBeenCalled();
});

it('restores ordinary legacy section widgets even when its postprocessor retains the prior explicit frontmatter', async () => {
    const h = await setup('Library/TV', true);
    const file = h.note('Orbit', {Type: 'movie', Status: 'Queue', 'indy-layout':'explicit'}, body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const read = h.open(file,false);
    await vi.waitFor(() => expect(read.section.querySelector('table')).not.toBeNull());
    read.saveLayout(false, false, true);
    await vi.waitFor(() => expect(read.section.querySelector('.library-facts')).not.toBeNull());
    expect(read.rerender).toHaveBeenCalledTimes(1);
    read.saveLayout(true, false, true);
    await vi.waitFor(() => expect(read.section.querySelector('table')).not.toBeNull());
    expect(read.section.querySelector('.library-facts')).toBeNull();
    expect(read.rerender).toHaveBeenCalledTimes(2);
});

it('restores implicit Details on the exact retained Reading section across layout reversal without rebuilding its other pane', async () => {
    const h = await setup('Library/TV', true);
    const file = h.note('Retained', {Type: 'movie', Status: 'Queue'},
        body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    // Some native Reading sections retain their element and existing render
    // child, while replacing the rendered Markdown under that element.
    const first = h.open(file, false, false, true), other = h.open(file, false);
    await vi.waitFor(() => {
        expect(first.section.querySelector('.library-facts')).not.toBeNull();
        expect(other.section.querySelector('.library-facts')).not.toBeNull();
    });
    const parent = first.section.querySelector('.library-facts')!.parentElement!;
    const otherFacts = other.section.querySelector('.library-facts');
    expect(parent.hasAttribute('data-library-section')).toBe(true);
    first.saveLayout(true);
    await vi.waitFor(() => expect(first.section.querySelector('table')?.textContent).toContain('2020'));
    expect(first.section.querySelector('table')!.parentElement).toBe(parent);
    expect(first.section.querySelector('.library-facts')).toBeNull();
    expect(parent.hasAttribute('data-library-section')).toBe(false);
    expect(other.section.querySelector('.library-facts')).toBe(otherFacts);
    first.saveLayout(false);
    expect(first.rerender).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(first.section.querySelector('.library-facts')?.textContent ?? '').toContain('2020'));
    expect(first.section.querySelector('.library-facts')!.parentElement).toBe(parent);
    expect(first.section.querySelector('table')).toBeNull();
    const restoredFacts = first.section.querySelector('.library-facts');
    h.m.emit('changed', file, h.m.texts.get(file.path));
    await tick();
    expect(first.rerender).toHaveBeenCalledTimes(2);
    expect(first.section.querySelector('.library-facts')).toBe(restoredFacts);
    expect(other.section.querySelector('.library-facts')).toBe(otherFacts);
    first.saveLayout(true);
    await vi.waitFor(() => expect(first.section.querySelector('table')).not.toBeNull());
    expect(first.section.querySelector('table')!.parentElement).toBe(parent);
    expect(parent.hasAttribute('data-library-section')).toBe(false);
    expect(first.rerender).toHaveBeenCalledTimes(3);
    expect(h.m.writes).toEqual([]);
});

it('retires only the late opted-in Reading footer and restores it once after a delayed reverse', async () => {
    const h = await setup('Library/TV', true);
    const file = h.note('Late footer', {Type: 'movie', Status: 'Completed', Rewatches: ['2026-12-05'], Year: 2020},
        body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const first = h.open(file, false, false, true, true), other = h.open(file, false, false, false, true);
    const source = h.m.texts.get(file.path);
    const history = (pane: typeof first) => pane.footer!.querySelector('.library-title-body time');
    await vi.waitFor(() => {
        expect(history(first)).not.toBeNull();
        expect(history(other)).not.toBeNull();
    });
    const firstRoot = first.footer!.querySelector('.library-note-body'), otherRoot = other.footer!.querySelector('.library-note-body');
    const advance = first.saveLayout(true, true);
    await tick(); // metadata arrives before the owning pane's source
    expect(first.footer!.querySelector('.library-note-body')).toBe(firstRoot);
    expect(other.footer!.querySelector('.library-note-body')).toBe(otherRoot);
    expect(first.rerender).not.toHaveBeenCalled();
    advance();
    first.section.appendChild(document.createElement('span')); // native DOM advances later
    await vi.waitFor(() => expect(first.footer!.querySelector('.library-note-body')).toBeNull());
    expect(first.section.querySelector('table')).not.toBeNull();
    expect(other.footer!.querySelector('.library-note-body')).toBe(otherRoot);
    expect(history(other)).not.toBeNull();
    const reverse = first.saveLayout(false, true);
    await tick();
    expect(first.footer!.querySelector('.library-note-body')).toBeNull();
    reverse();
    first.section.appendChild(document.createElement('span'));
    await vi.waitFor(() => expect(history(first)).not.toBeNull());
    const restored = first.footer!.querySelector('.library-note-body');
    expect(restored).not.toBe(firstRoot);
    expect(first.footer!.querySelectorAll('.library-note-body')).toHaveLength(1);
    expect(other.footer!.querySelector('.library-note-body')).toBe(otherRoot);
    expect(first.rerender).toHaveBeenCalledTimes(2);
    expect(other.rerender).not.toHaveBeenCalled();
    expect(h.m.texts.get(file.path)).toBe(source);
    expect(h.m.writes).toEqual([]);
});

it('accepts the marker in Live Preview before the metadata cache confirms it, then restores native source', async () => {
    const h = await setup('Library/TV', true), file = h.note('Orbit', {Type: 'movie', Status: 'Queue'},
        body + '\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', 'Library/Movies');
    const live = h.open(file, true), editor = live.editor!;
    await vi.waitFor(() => expect(live.mode.querySelector('.library-auto-header')).not.toBeNull());
    const before = editor.state.doc.toString();
    editor.dispatch({changes: {from: 0, to: before.length, insert: before.replace('Type: movie', 'Type: movie\nindy-layout: explicit')}});
    await vi.waitFor(() => expect(live.containerEl.querySelector('.library-auto-header,.library-has-header,.library-live-widget')).toBeNull());
    expect(editor.contentDOM.textContent).toContain('| Year | 2020 |');
    expect(h.m.texts.get(file.path)).toBe(before);
    editor.dispatch({changes: {from: 0, to: editor.state.doc.length, insert: before}});
    await vi.waitFor(() => expect(live.mode.querySelector('.library-auto-header')).not.toBeNull());
});

it('only suppresses blocks on selected media titles, including a legacy film without a Type', async () => {
    const h = await setup('My TV', true, true);
    const run = vi.spyOn(h.plugin.runner, 'run').mockImplementation(async el => {el.setText('Still rendered');});
    const titles = [
        h.note('A', {Type: 'book'}, body, 'My books'),
        h.note('B', {Type: 'game', Status: 'Queue'}, body, 'My games'),
        h.note('C', {Type: 'Movie'}, body, 'My films'),
        h.note('D', {tmdb_id: 23}, body, 'My films'),
        h.note('Season', {Type: 'TV', Season: 2, Show: 'Orbit'}),
        h.note('Series', {Type: 'TV', Series: true}),
    ];
    const others = [
        h.note('Unaffiliated', {Type: 'movie'}, body, 'Elsewhere'),
        h.note('Notebook', {Type: 'journal'}, body, 'My films'),
        h.note('Playlist', {Type: 'playlist'}, body, 'Library/Movies/Playlists'),
        h.note('Hub', {}, body, 'Library'),
    ];
    const blocks = [...titles, ...others].map(file => h.open(file, true).block());
    await tick();
    expect(blocks.map(el => el.textContent)).toEqual([...titles.map(() => 'view media-header\n'), ...others.map(() => 'Still rendered')]);
    expect(run).toHaveBeenCalledTimes(others.length);
    await h.external(false);
    expect(run).toHaveBeenCalledTimes(others.length + titles.length);
});

it('removes retained Library sections in a restored Reading leaf as stored settings become ready', async () => {
    const h = await setup('My TV', true, true, true), existing = h.existing!;
    expect(existing.rerender).toHaveBeenCalled();
    expect(existing.section.hasClass('library-section-hidden')).toBe(false);
    expect(existing.scroll()).toBe(17.5);
    expect(existing.containerEl.querySelector('.library-auto-header, .library-has-header, .library-spoiler-show, [data-library-section]')).toBeNull();
});

it('does not reinstall a stale or parked header after a mode change or a title replacement', async () => {
    const h = await setup('Library/TV', true);
    const file = h.note(undefined, {...episode, cssclasses: ['library-page-title', 'personal']});
    const read = h.open(file, false);
    await vi.waitFor(() => expect(read.mode.querySelector('.library-auto-header')).not.toBeNull());
    const mod = read.page.querySelector<HTMLElement>('.mod-header')!, parent = mod.parentElement!;
    mod.remove();
    await tick();
    const {toggle} = h.settings();
    toggle().toggleEl.click();
    await tick();
    parent.prepend(mod);
    for (const name of ['Orbit', 'Orbit renamed']) {
        const title = mod.createDiv({cls: 'inline-title', text: name});
        await tick();
        expect(hidden(title)).toBe(false);
        expect(read.page.hasClass('personal')).toBe(true);
        expect(read.page.hasClass('library-page-title')).toBe(true);
        expect(read.containerEl.querySelector('.library-auto-header, .library-has-header, .library-awaiting-header')).toBeNull();
        title.remove();
    }
    toggle().toggleEl.click();
    await vi.waitFor(() => expect(read.mode.querySelectorAll('.library-auto-header')).toHaveLength(1));
});

it('applies a confirmed edit after the panel closes, without an optimistic redraw or leaking it to another save', async () => {
    const h = await setup(), file = h.note(), live = h.open(file, true), {toggle, panel} = h.settings();
    const adapter = h.m.raw.vault.adapter as unknown as {process(path: string, edit: (text: string) => string): Promise<string>};
    const process = adapter.process;
    let release!: () => void;
    const gate = new Promise<void>(done => {release = done;});
    const save = vi.spyOn(adapter, 'process').mockImplementationOnce(async (path, edit) => {
        await gate;
        return process(path, edit);
    });
    toggle().toggleEl.click();
    toggle().toggleEl.click();
    panel.hide();
    await tick();
    expect(h.plugin.settings.plainMarkdown).toBe(false);
    expect(live.button()).toBeNull();
    expect(live.containerEl.hasAttribute('data-library-plain')).toBe(false);
    h.plugin.settings.renderBlocks = false;
    const pending = h.plugin.saveSettings();
    release();
    await pending;
    await tick();
    expect(save).toHaveBeenCalledTimes(2);
    expect(live.button()).toBeNull();
    expect(live.containerEl.hasAttribute('data-library-plain')).toBe(true);
    expect(h.disk()).toMatchObject({plainMarkdown: true, renderBlocks: false});
});

it('persists new note output independently from existing display preferences and restores it on reload', async () => {
    const h = await setup('My TV', true, true);
    const {output, toggle} = h.settings();
    expect(output().getValue()).toBe(false);
    expect(h.disk()).not.toHaveProperty('markdownOnlyNewNotes');
    const before = h.disk();
    output().toggleEl.click();
    await tick();
    expect(h.disk()).toMatchObject({...before, markdownOnlyNewNotes: true});
    expect(h.plugin.settings).toMatchObject({plainMarkdown: true, markdownOnlyNewNotes: true, renderBlocks: true});
    await h.external(false);
    expect(output().getValue()).toBe(true);
    expect(toggle().getValue()).toBe(false);
    output().toggleEl.click();
    await tick();
    expect(h.disk().markdownOnlyNewNotes ?? false).toBe(false);
    expect(h.plugin.settings).toMatchObject({plainMarkdown: false, markdownOnlyNewNotes: false, renderBlocks: true});
});

it.each(['before', 'after'])('reconciles new note output when storage fails %s the write', async when => {
    const h = await setup();
    const {output} = h.settings();
    h.fail(when);
    output().toggleEl.click();
    await tick();
    expect(output().getValue()).toBe(when === 'after');
    expect(h.plugin.settings.markdownOnlyNewNotes).toBe(when === 'after');
    expect(h.disk().markdownOnlyNewNotes ?? false).toBe(when === 'after');
});

it.each(['Library/Research', 'Library/Movies', MOVIE_PREVIEW_ROOT.split('/').slice(0, -1).join('/'), 'Library/TV'])(
    'leaves ordinary notes untouched in both modes under %s', async folder => {
        const h = await setup('My TV', true);
        const file = h.note('Plan', {Type: 'project', Series: true, tags: ['TV/Series'], notetoolbar: 'Bar'},
            '> [!summary]\n> Callout spoiler\n\n==EXAMPLE==\n\n---\n\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |', folder);
        const read = h.open(file, false), live = h.open(file, true);
        await tick();
        for (const page of [read, live]) {
            expect(page.containerEl.querySelector('.library-has-header,.library-auto-header,.library-note-toolbar,.library-section-hidden,.library-facts,.library-live-widget,[data-library-section]')).toBeNull();
        }
        expect(read.section.querySelector('hr')).not.toBeNull();
        expect(read.section.querySelector('table')?.textContent).toContain('2020');
        expect(read.section.querySelector('.callout')?.textContent).toContain('Callout spoiler');
        expect(live.editor!.contentDOM.textContent).toContain('==EXAMPLE==');
        expect(live.editor!.contentDOM.textContent).toContain('---');
    });

it.each(['Academy Awards', '2024 Academy Awards'])('keeps legacy %s Markdown visible in both modes', async title => {
    const h = await setup('Library/TV', true);
    const file = h.note(title, title === 'Academy Awards' ? {} : {Type: 'Academy Awards'},
        '# ' + title + '\n\n## Best Picture\n- [[Tide]] (Winner)\n\nMy comments.', 'Library/Movies/Playlists/Academy Awards');
    const read = h.open(file, false), live = h.open(file, true);
    await tick();
    for (const page of [read, live]) {
        expect(page.containerEl.querySelector('.library-auto-header,.library-section-hidden,.library-live-widget,.library-awards-ceremony,.library-awards-index,[data-library-section]')).toBeNull();
    }
    expect(read.section.querySelector('h2')?.textContent).toBe('Best Picture');
    expect(read.section.querySelector('li')?.textContent).toBe('Tide (Winner)');
    expect(read.section.querySelector('a')?.getAttribute('href')).toBe('Tide');
    expect(live.editor!.contentDOM.textContent).toContain('- [[Tide]] (Winner)');
    expect(live.editor!.contentDOM.textContent).toContain('My comments.');
    expect(live.editor!.state.doc.toString()).toBe(h.m.texts.get(file.path));
});
