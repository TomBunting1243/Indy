import {registerPlainMarkdown} from '../src/plugin-page-chrome';
import {prepareCreationSync} from '../src/media-creation-core';
import {compileDocument} from '../src/document-layout';
import {stockTemplate} from '../src/document-template';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as obsidian from 'obsidian';
import {Component, type TFile} from 'obsidian';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {bindMovieCustomization, defaultMovieCustomization, refreshMovieCustomization} from '../src/movie-customization';
import {liveWidgets, refreshLiveEditor, type LiveWidgetDeps} from '../src/live-widgets';
import {movieTableConfig, pageRhythm} from '../src/page-rhythm';
import {mountPageHeader, type HeaderDeps} from '../src/page-header';
import {mountTitleNoteBody} from '../src/title-note-body';
import {generatedMovieFacts, movieDetailsKey} from '../src/movie-widget-details';

const menus = vi.hoisted(() => [] as Array<{items: Array<{title: string; click?: () => unknown}>}>);
vi.mock('obsidian', async importOriginal => {
    const actual = await importOriginal<Record<string, unknown>>();
    class Item {
        title = ''; click?: () => unknown;
        setTitle(v: string) {this.title = v; return this;}
        setIcon() {return this;} setWarning() {return this;} setChecked() {return this;}
        onClick(v: () => unknown) {this.click = v; return this;}
    }
    class Menu {
        items: Item[] = [];
        constructor() {menus.push(this);}
        addItem(fn: (i: Item) => unknown) {const i = new Item(); fn(i); this.items.push(i); return this;}
        addSeparator() {return this;} showAtPosition() {return this;}
    }
    return {...actual, Menu};
});
let owner: Component;
beforeEach(() => {
    installObsidianDom();
    owner = new Component(); owner.load();
    const previous = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'appendText');
    Object.defineProperty(HTMLElement.prototype, 'appendText', {configurable: true, value(this: HTMLElement, text: string) {this.append(text);}});
    owner.register(() => {
        if (previous) Object.defineProperty(HTMLElement.prototype, 'appendText', previous);
        else Reflect.deleteProperty(HTMLElement.prototype, 'appendText');
    });
    vi.stubGlobal('createSvg', () => Object.assign(document.createElement('svg'), {createSvg: () => document.createElement('path')}));
    vi.stubGlobal('matchMedia', () => Object.assign(new window.EventTarget(), {matches: false, addListener() {}, removeListener() {}}));
});
afterEach(() => {
    owner.unload(); menus.length = 0;
    vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren();
});
function setup(path = 'Library/Movies/Lantern.md', bind = true) {
    const h = createMockApp(), file = h.addFile(path, '') as unknown as TFile;
    const config = defaultMovieCustomization();
    config.labels.Queue = 'Up next';
    config.widgets = {playlist: false, stills: false, runtime: 'hide', release: false, genres: false, director: 'show'};
    config.fields = [{id: 'companion', key: 'Companion', type: 'text', show: true, ask: false}];
    if (bind) owner.register(bindMovieCustomization(h.app, () => config));
    const fm = {Type: 'movie', Title: 'Lantern', Status: 'Queue', Director: ['Grace'], Runtime: 103,
        'Release Date': '2024-02-23', Genres: ['Drama'], Companion: 'Tess'};
    h.raw.metadataCache.getFileCache = () => ({frontmatter: fm});
    return {h, file, config, fm};
}

it.each(['Queue', 'Loaned'])('keeps status %s canonical and moves eligible Movie tools to More', async original => {
    const {h, file, fm, config} = setup();
    fm.Status = original;
    if (original === 'Loaned') config.labels.Queue = 'Loaned';
    const model = {kindOf: () => 'movie', sourceOf: () => file, isPreview: () => false, fmOf: () => fm, year: () => '2024',
        coverCandidates: () => [], names: (v: unknown) => Array.isArray(v) ? v : [], runtimeText: () => '1h 43m'};
    const update = vi.fn(), customize = vi.fn(), stills = vi.fn(), addToPlaylist = vi.fn();
    const deps = {app: h.app, pages: async () => model, images: {display: () => null}, customizeMovieWidgets: customize, editMovieProperties: update,
        actions: {supports: () => true, stills, addToPlaylist}} as unknown as HeaderDeps;
    const root = document.body.createDiv();
    await mountPageHeader(root, file, owner, deps);
    const status = root.querySelector<HTMLButtonElement>('button.is-status')!;
    expect(status.getAttribute('aria-label')).toContain(config.labels.Queue);
    status.click();
    const choices = menus.at(-1)?.items.map(row => row.title);
    expect(choices).toContain(config.labels.Queue);
    if (original === 'Loaned') expect(choices).toContain('Loaned (Queue)');
    expect(fm.Status).toBe(original);
    expect(root.querySelector('[data-tool="Playlist"],[data-tool="Stills"]')).toBeNull();
    const more = root.querySelector<HTMLButtonElement>('.library-header-more')!;
    more.click();
    const items = menus.at(-1)!.items;
    for (const label of ['Customize widgets…', 'Browse stills…', 'Playlist…']) items.find(item => item.title === label)!.click?.();
    await vi.waitFor(() => expect(stills).toHaveBeenCalledWith(file));
    expect(addToPlaylist).toHaveBeenCalledWith(file);
    expect(customize).toHaveBeenCalledWith(more);
    const titles = items.map(item => item.title), at = titles.indexOf('Edit movie properties…');
    expect(titles.slice(at, at + 3)).toEqual(['Edit movie properties…', 'Customize widgets…', 'Edit properties']);
    items[at].click?.();
    expect(update).toHaveBeenCalledWith(file);
    config.fields = [];
    items[at].click?.();
    expect(update).toHaveBeenCalledTimes(1);
    more.click();
    expect(menus.at(-1)?.items.map(item => item.title)).not.toContain('Edit movie properties…');
    config.template = '{{ title }}';
    more.click();
    const templateItem = menus.at(-1)?.items.find(item => item.title === 'Edit movie properties…');
    expect(templateItem).toBeDefined();
    root.remove();
    templateItem?.click?.();
    expect(update).toHaveBeenCalledTimes(1);
});

it('applies settings to generated Details without editing source or interpreting property text as HTML', () => {
    const {h, file, config, fm} = setup();
    const root = document.body.createDiv(), text = '## Notes\nOriginal';
    fm.Companion = '<img src=x>';
    mountTitleNoteBody(root, {app: h.app, file, kind: 'movie', text, fm, scope: owner, current: () => true});
    expect([...root.querySelectorAll('dt')].map(x => x.textContent)).toEqual(['Director', 'Companion']);
    expect(root.textContent).toContain('<img src=x>');
    expect(root.querySelector('img')).toBeNull();
    config.widgets.runtime = 'show';
    config.fields[0].show = false;
    expect(generatedMovieFacts(config, fm, []).map(row => row.value)).toEqual(['103 min', 'Grace']);
});

describe.each(['Reading', 'Live'])('%s Details', mode => {
    it.each([
        ['Property', 'Library/Movies/Lantern.md'], ['Fact', 'Library/Movies/Lantern.md'],
        ['Property', 'Cinema/Lantern.md'], ['Fact', 'Cinema/Lantern.md'],
    ])('preserves source and unrelated links in %s tables at %s', async (heading, path) => {
        const {h, file, config, fm} = setup(path);
        const rows = [['Runtime (minutes)', '103'], ['Runtime', '1h 43m'], ['Release date', '2024-02-23'], ['Genres', 'Drama'], ['Notes', 'Mine']];
        const markdown = [[heading, 'Value'], ['---', '---'], ...rows].map(row => '| ' + row.join(' | ') + ' |').join('\n');
        const text = '---\nType: movie\nDirector: Grace\nCompanion: Tess\n---\nBefore.\n\n## Details\n\n' + markdown + '\n\nAfter.';
        h.texts.set(file.path, text);
        const deps = {app: h.app, enabled: () => true, kindOf: () => 'movie', tv: () => null,
            height: () => undefined, remember: () => {}, isMobile: () => false, marginalia: () => null, plainMarkdown: () => false};
        const body = document.body.createDiv();
        const link = document.createElement('a'); link.textContent = 'Mine';
        const render = (host: HTMLElement) => {
            const table = host.createEl('table'), head = table.createEl('thead').createEl('tr');
            head.createEl('th', {text: heading}); head.createEl('th', {text: 'Value'});
            const tbody = table.createEl('tbody');
            for (const [label, value] of rows) {
                const tr = tbody.createEl('tr'); tr.createEl('td', {text: label});
                if (value === 'Mine') tr.createEl('td').append(link);
                else tr.createEl('td', {text: value});
            }
        };
        let editor: EditorView | undefined;
        try {
            if (mode === 'Live') {
                vi.spyOn(obsidian.MarkdownRenderer, 'render').mockImplementation(async (_app, source, host) => {
                    if (source === markdown) render(host);
                });
                const state = EditorState.create({doc: text, extensions: [
                    obsidian.editorLivePreviewField.init(() => true),
                    obsidian.editorInfoField.init(() => ({file}) as obsidian.MarkdownFileInfo),
                    liveWidgets(deps as unknown as LiveWidgetDeps),
                ]});
                editor = new EditorView({state, parent: body});
            } else {
                render(body);
                await pageRhythm(deps)(body, {docId: file.path, sourcePath: file.path, frontmatter: fm, addChild: child => owner.addChild(child),
                    getSectionInfo: () => ({text, lineStart: 9, lineEnd: 15})} as obsidian.MarkdownPostProcessorContext);
            }
            await vi.waitFor(() => expect(body.querySelectorAll('[hidden].library-movie-detail-hidden')).toHaveLength(2));
            // Alias collisions are ambiguous. Do not hide either authored row.
            const runtimes = [...body.querySelectorAll<HTMLElement>('tbody tr, .library-credits-row')]
                .filter(row => row.firstElementChild?.textContent?.startsWith('Runtime'));
            expect(runtimes).toHaveLength(2);
            expect(runtimes.every(row => !row.hidden)).toBe(true);
            expect(body.textContent).toContain('Grace');
            expect(body.textContent).toContain('Tess');
            expect(body.querySelector('a')).toBe(link);
            if (heading === 'Fact' || path.startsWith('Cinema/')) expect(body.querySelectorAll('tbody tr')).toHaveLength(5);
            if (editor) {
                config.widgets.genres = true;
                refreshLiveEditor(editor);
                await vi.waitFor(() => expect(body.querySelectorAll('[hidden].library-movie-detail-hidden')).toHaveLength(1));
                expect(editor.state.doc.toString()).toBe(text);
            } else {
                owner.unload();
                expect(body.querySelectorAll('[hidden].library-movie-detail-hidden')).toHaveLength(0);
                expect(body.textContent).not.toContain('Tess');
            }
            expect(h.texts.get(file.path)).toBe(text);
        } finally {editor?.destroy();}
    });
});

it('keeps generated Runtime independent of unrelated changes and restores the stock default', () => {
    const {h, file, config, fm} = setup();
    const root = document.body.createDiv();
    const labels = () => {
        mountTitleNoteBody(root, {app: h.app, file, kind: 'movie', text: '## Notes\nOriginal', fm, scope: owner, current: () => true});
        return [...root.querySelectorAll('dt')].map(x => x.textContent);
    };
    const fields = config.fields;
    Object.assign(config, defaultMovieCustomization());
    const stock = labels();
    expect(stock).not.toContain('Runtime');
    expect(stock).not.toContain('Director');
    config.widgets.runtime = 'show';
    expect(labels()).toEqual([...stock, 'Runtime']);
    expect(root.textContent).toContain('103 min');
    config.widgets.runtime = 'hide';
    expect(labels()).toEqual(stock);
    config.fields = fields;
    expect(labels()).toEqual([...stock, 'Companion']);
    config.fields = [];
    config.widgets.director = 'show';
    expect(labels()).toEqual([...stock, 'Director']);
    config.widgets.director = 'hide';
    expect(labels()).toEqual(stock);
    Object.assign(config, defaultMovieCustomization());
    expect(labels()).toEqual(stock);
});

it.each(['callout', 'internal-embed', 'markdown-embed', 'other-wrapper', 'nested'])('leaves an unrelated %s Details table entirely untouched', async wrapper => {
    const {h, file, fm} = setup();
    const host = document.body.createDiv();
    const container = wrapper === 'nested'
        ? host.createEl('table').createEl('tbody').createEl('tr').createEl('td')
        : host.createDiv({cls: wrapper});
    const table = container.createEl('table'), header = table.createEl('thead').createEl('tr');
    header.createEl('th', {text: 'Property'}); header.createEl('th', {text: 'Value'});
    const row = table.createEl('tbody').createEl('tr');
    row.createEl('td', {text: 'Runtime (minutes)'}); row.createEl('td', {text: '123'});
    const original = host.innerHTML;
    const text = '---\nType: movie\nCompanion: Tess\n---\n## Details\n\nSome user content';
    const deps = {app: h.app, kindOf: () => 'movie', tv: () => null, isMobile: () => false, plainMarkdown: () => false};
    await pageRhythm(deps)(host, {docId: file.path, sourcePath: file.path, frontmatter: fm, addChild: child => owner.addChild(child),
        getSectionInfo: () => ({text, lineStart: 6, lineEnd: 6})} as obsidian.MarkdownPostProcessorContext);
    expect(host.innerHTML).toBe(original);
    expect(host.contains(table)).toBe(true);
});

describe.each(['Reading', 'Live'])('%s Movie Details compatibility', mode => {
    it.each([
        ['Property', 'Runtime (minutes)', '103', 'visible'],
        ['Fact', 'Runtime (minutes)', '103', 'visible'],
        ['Property', 'Runtime', '103', 'visible'],
        ['Property', 'Runtime', '1h 43m', 'skipped'],
        ['Property', 'Runtime', '1h 43m', 'alone'],
        ['Fact', 'Runtime', '1h 43m', 'visible'],
        ['Property', 'Director', 'Grace', 'visible'],
        ['Property', 'Director', 'Grace', 'bold'],
        ['Property', 'Director', 'The director was not credited.', 'prose'],
        ['Fact', 'Runtime', '103 minutes in the theatrical cut', 'prose'],
        ['Fact', 'Director', 'Grace', 'visible'],
        ['Property', 'Runtime', '1h 43m', 'selected'],
        ['Property', 'Director', 'Grace', 'selected'],
        ['Property', 'Runtime', '103 min', 'missing'],
        ['Fact', 'Director', 'Grace', 'missing'],
    ])('%s with %s = %s (%s)', async (heading, label, value, baseline) => {
        const key = label === 'Director' ? 'director' : 'runtime';
        const selected = baseline === 'selected';
        const {h, file, config, fm} = setup(selected ? 'Cinema/Lantern.md' : undefined, false);
        const fields = config.fields;
        Object.assign(config, defaultMovieCustomization());
        const draft = prepareCreationSync({
            medium: 'movie', status: 'Queue', today: '2026-01-01',
            metadata: {title: 'Lantern', runtime: 103, release_date: '2024-02-23'},
        }, 'production');
        const arranged = compileDocument('movie', stockTemplate('movie'), draft.content).content;
        const markdown = draft.content.split('## Details\n\n')[1].split('\n\n')[0].trim();
        expect(markdown).toContain('| Runtime (minutes) | 103 |');
        expect(arranged).toContain(markdown);
        const tableSource = markdown.replace('| Property |', '| ' + heading + ' |')
            .replace('| Runtime (minutes) | 103 |', baseline === 'missing' ? '' : '| ' + (baseline === 'bold' ? '**' + label + '**' : label) + ' | ' + value + ' |')
            .replace('| Release date | 2024-02-23 |', baseline === 'alone' ? '' : '| Release date | 2024-02-23 |').replace(/\n\n+/gu, '\n').trim();
        const text = arranged.replace(markdown, tableSource).replace(/^---\n/u, '---\nDirector: Grace\nCompanion: Tess\n');
        const lineStart = text.slice(0, text.indexOf(tableSource)).split('\n').length - 1;
        h.texts.set(file.path, text);
        const deps = {app: h.app, enabled: () => true, kindOf: () => 'movie', tv: () => null,
            height: () => undefined, remember: () => {}, isMobile: () => false, marginalia: () => null, plainMarkdown: () => false};
        const body = document.body.createDiv();
        const render = (host: HTMLElement) => {
            const table = host.createDiv('table-wrapper').createEl('table');
            const head = table.createEl('thead'), rows = table.createEl('tbody');
            for (const [i, line] of tableSource.split('\n').entries()) {
                if (i === 1) continue;
                const row = (i ? rows : head).createEl('tr');
                for (const text of line.split('|').slice(1, -1)) {
                    const cell = row.createEl(i ? 'td' : 'th');
                    if (text.trim() === '**Director**') cell.createEl('strong', {text: 'Director'});
                    else cell.textContent = text.trim();
                }
            }
        };
        let editor: EditorView | undefined;
        if (mode === 'Live') {
            vi.spyOn(obsidian.MarkdownRenderer, 'render').mockImplementation(async (_app, source, host) => {
                if (source === tableSource) render(host);
            });
            editor = new EditorView({parent: body, state: EditorState.create({doc: text, extensions: [
                obsidian.editorLivePreviewField.init(() => true),
                obsidian.editorInfoField.init(() => ({file}) as obsidian.MarkdownFileInfo),
                liveWidgets(deps as unknown as LiveWidgetDeps),
            ]})});
        }
        const check = async (expected: 'visible' | 'hidden' | 'absent' | 'native') => {
            if (editor) refreshLiveEditor(editor);
            else {
                body.replaceChildren();
                render(body);
                await pageRhythm(deps)(body, {docId: file.path, sourcePath: file.path, frontmatter: fm,
                    addChild: child => owner.addChild(child),
                    getSectionInfo: () => ({text, lineStart, lineEnd: lineStart + tableSource.split('\n').length - 1})} as obsidian.MarkdownPostProcessorContext);
            }
            await vi.waitFor(() => {
                const rows = [...body.querySelectorAll<HTMLElement>('tbody tr, .library-credits-row')];
                if (expected === 'native' && editor) {
                    // Outside Library, an untouched Live Preview belongs to Obsidian.
                    expect(body.querySelector('.library-live-widget')).toBeNull();
                    return;
                }
                expect(rows.length).toBeGreaterThan(0);
                const matches = rows.filter(row => row.firstElementChild?.textContent === label);
                if (expected === 'absent') expect(matches).toHaveLength(0);
                else {
                    expect(matches).toHaveLength(1);
                    expect(matches[0].lastElementChild?.textContent).toBe(value);
                    expect(matches[0].hidden).toBe(expected === 'hidden');
                }
                if (baseline !== 'alone') expect(rows.find(row => row.firstElementChild?.textContent === 'Release date')?.hidden).toBe(false);
            });
            if (editor) expect(editor.state.doc.toString()).toBe(text);
            expect(h.texts.get(file.path)).toBe(text);
            expect(h.writes).toEqual([]);
        };
        try {
            const stock = selected ? 'native' : baseline === 'skipped' || baseline === 'missing' ? 'absent' : 'visible';
            await check(stock);
            owner.register(bindMovieCustomization(h.app, () => config));
            await check(stock);
            config.fields = fields;
            await check(selected ? 'visible' : stock);
            config.fields = [];
            config.widgets[key] = 'show';
            await check('visible');
            config.widgets[key] = 'hide';
            await check(baseline === 'missing' ? 'absent' : baseline === 'bold' || baseline === 'prose' ? 'visible' : 'hidden');
            config.widgets[key] = 'show';
            await check('visible');
            Object.assign(config, defaultMovieCustomization());
            await check(stock);
        } finally {editor?.destroy();}
    });
});

it.each(['Property', 'Fact'])('keeps an authored Director link visible in a %s table when Director is off', async heading => {
    const {h, file, fm, config} = setup();
    Object.assign(config, defaultMovieCustomization());
    config.widgets.director = 'hide';
    const host = document.body.createDiv();
    const table = host.createEl('table'), header = table.createEl('thead').createEl('tr');
    header.createEl('th', {text: heading}); header.createEl('th', {text: 'Value'});
    const row = table.createEl('tbody').createEl('tr');
    row.createEl('td', {text: 'Director'});
    const link = row.createEl('td').createEl('a', {text: 'Grace', attr: {href: '#grace'}});
    const text = '---\nType: movie\n---\n## Details\n\n| ' + heading + ' | Value |\n| --- | --- |\n| Director | [Grace](#grace) |';
    const deps = {app: h.app, kindOf: () => 'movie', tv: () => null, plainMarkdown: () => false};
    await pageRhythm(deps)(host, {docId: file.path, sourcePath: file.path, frontmatter: fm, addChild: child => owner.addChild(child),
        getSectionInfo: () => ({text, lineStart: 5, lineEnd: 7})} as obsidian.MarkdownPostProcessorContext);
    expect(host.querySelector('a')).toBe(link);
    expect(link.closest('[hidden]')).toBeNull();
    expect(link.getAttribute('href')).toBe('#grace');
    expect(h.writes).toEqual([]);
});

it('admits one Details table, leaving ambiguous sections, examples and unrelated tables alone', () => {
    const {h, config} = setup();
    const head = '## Details\n\n';
    const table = '| Property | Value |\n| --- | --- |\n| Director | Grace |';
    expect(movieTableConfig(h.app, head + table, 2)).toEqual(config);
    expect(movieTableConfig(h.app, head + table + '\n\n' + table, 2)).toBeUndefined();
    expect(movieTableConfig(h.app, head + table + '\n\n' + head + table, 2)).toBeUndefined();
    expect(movieTableConfig(h.app, head + '### My notes\n\n' + table, 4)).toBeUndefined();
    expect(movieTableConfig(h.app, head + table.replace('Property', 'Metric'), 2)).toBeUndefined();
    expect(movieTableConfig(h.app, head + table + '\n\n~~~\n' + table + '\n~~~', 2)).toEqual(config);
    expect(movieTableConfig(h.app, head + table + '\n\n## Notes\n\n' + table, 2)).toEqual(config);
});

it('updates the Live Preview key only for properties added by the current display', () => {
    const {config, fm} = setup();
    config.widgets.runtime = 'show';
    const initial = movieDetailsKey(config, fm);
    expect(movieDetailsKey(config, {...fm, Runtime: 105})).not.toBe(initial);
    expect(movieDetailsKey(config, {...fm, Director: ['Ruth']})).not.toBe(initial);
    expect(movieDetailsKey(config, {...fm, Unrelated: 'other'})).toBe(initial);
    config.widgets.runtime = config.widgets.director = 'default';
    expect(movieDetailsKey(config, {...fm, Runtime: 105, Director: ['Ruth']})).toBe(movieDetailsKey(config, fm));
});

it('adds a legacy duration once and refuses runtime commentary as a duration', () => {
    const config = defaultMovieCustomization();
    config.widgets.runtime = 'show';
    expect(generatedMovieFacts(config, {Runtime: '1h 43m'}, [])).toEqual([{label: 'Runtime', value: '1h 43m'}]);
    expect(generatedMovieFacts(config, {Runtime: '103 min, theatrical cut'}, [])).toEqual([]);
    const rows = [{label: 'Runtime (minutes)', value: '103'}];
    expect(generatedMovieFacts(config, {Runtime: '1h 43m'}, rows)).toEqual(rows);
});

function movieEditor(text: string, ctx: ReturnType<typeof setup>, additions = {}) {
    const {h, file} = ctx;
    h.texts.set(file.path, text);
    const deps = {app: h.app, enabled: () => true, kindOf: () => 'movie', tv: () => null,
        height: () => undefined, remember: () => {}, isMobile: () => false, marginalia: () => null,
        plainMarkdown: () => false, ...additions};
    const body = document.body.createDiv();
    const editor = new EditorView({parent: body, state: EditorState.create({doc: text, extensions: [
        obsidian.editorLivePreviewField.init(() => true),
        obsidian.editorInfoField.init(() => ({file}) as obsidian.MarkdownFileInfo),
        liveWidgets(deps as unknown as LiveWidgetDeps),
    ]})});
    owner.register(() => editor.destroy());
    return {body, editor};
}

it.each(['Cinema/Lantern.md', 'Library/Movies/Lantern.md'])('customizes an ordinary table without leading pipes in Live Preview at %s', async path => {
    const ctx = setup(path);
    Object.assign(ctx.config, defaultMovieCustomization());
    const source = 'Property | Value\n--- | ---\nDirector | Grace\nRuntime | 1h 43m';
    const text = '---\nType: movie\nDirector: Grace\n---\n## Details\n\n' + source + '\n\nAfter.';
    const render = vi.spyOn(obsidian.MarkdownRenderer, 'render').mockImplementation(async (_app, markdown, host) => {
        expect(markdown).toBe(source);
        const table = host.createEl('table'), head = table.createEl('thead'), rows = table.createEl('tbody');
        for (const [i, line] of markdown.split('\n').entries()) {
            if (i === 1) continue;
            const row = (i ? rows : head).createEl('tr');
            for (const text of line.split('|')) row.createEl(i ? 'td' : 'th', {text: text.trim()});
        }
    });
    const {body, editor} = movieEditor(text, ctx);
    expect(render).not.toHaveBeenCalled();
    ctx.config.widgets.director = 'hide';
    refreshLiveEditor(editor);
    await vi.waitFor(() => expect(body.querySelector('tbody tr')?.hasAttribute('hidden')).toBe(true));
    expect(body.querySelector('tbody tr:last-child')?.hasAttribute('hidden')).toBe(false);
    ctx.config.widgets.director = 'show';
    refreshLiveEditor(editor);
    await vi.waitFor(() => expect(body.querySelector('tbody tr')?.hasAttribute('hidden')).toBe(false));
    expect(body.querySelectorAll('tbody tr, .library-credits-row')).toHaveLength(2);
    editor.dispatch({selection: {anchor: text.indexOf('Director |')}});
    expect(body.querySelector('table')).toBeNull();
    editor.dispatch({selection: {anchor: 0}});
    await vi.waitFor(() => expect(body.querySelector('table')).not.toBeNull());
    ctx.config.widgets.director = 'default';
    refreshLiveEditor(editor);
    expect(body.querySelector('table')).toBeNull();
    expect(editor.state.doc.toString()).toBe(text);
    expect(ctx.h.writes).toEqual([]);
});

it.each(['Director | Grace\n> A quote | with a pipe', 'Director | Grace\n- A list | with a pipe',
    'Director | Grace | Extra', 'Director | [[Grace\\|Alias]]', 'Director | Grace\nRuntime |', 'Director | Grace\nUnclear text',
    'Director | Grace\n\nProperty | Value\n--- | ---\nDirector | Ruth'])('does not claim an ambiguous unpiped table with %s', row => {
    const ctx = setup();
    const render = vi.spyOn(obsidian.MarkdownRenderer, 'render');
    const text = '---\nType: movie\n---\n## Details\n\nProperty | Value\n--- | ---\n' + row;
    const {editor} = movieEditor(text, ctx);
    expect(render).not.toHaveBeenCalled();
    expect(editor.state.doc.toString()).toBe(text);
});

it('keeps a mounted Movie Crew shelf while its poster follows label rename and Undo', async () => {
    const ctx = setup();
    const {h, config, file, fm} = ctx;
    const other = h.addFile('Library/Movies/Another.md', '') as unknown as TFile;
    h.raw.metadataCache.getFileCache = (target) => ({frontmatter: target.path === file.path
        ? {...fm, 'Production Companies': ['Lantern Works']} : {...fm, Title: 'Another'}});
    const text = '---\nType: movie\n---\n## Credits\n\n### Crew\n\nDirector: Grace';
    const render = vi.spyOn(obsidian.MarkdownRenderer, 'render').mockImplementation(async (_app, _source, host) => {
        host.createEl('h3', {text: 'Crew'});
        host.createEl('p', {text: 'Director: Grace'});
    });
    const cover = vi.fn(() => '');
    const {body, editor} = movieEditor(text, ctx, {cover, companies: {
        targetOf: () => ({key: 'lantern', name: 'Lantern Works'}), titlesOf: () => [other],
    }});
    await vi.waitFor(() => expect(body.querySelector('.library-cover-word')?.textContent).toBe('Up next'));
    const shelf = body.querySelector('.library-company-cover')!;
    for (const label of ['Next up', 'Up next']) {
        config.labels.Queue = label;
        refreshMovieCustomization(h.app);
        refreshLiveEditor(editor);
        expect(body.querySelector('.library-company-cover')).toBe(shelf);
        expect(shelf.querySelector('.library-cover-word')?.textContent).toBe(label);
    }
    expect(render).toHaveBeenCalledTimes(1);
    expect(cover).toHaveBeenCalledTimes(1);
    editor.dispatch({selection: {anchor: text.indexOf('Director:')}});
    expect(body.contains(shelf)).toBe(false);
    config.labels.Queue = 'Later';
    refreshMovieCustomization(h.app);
    expect(shelf.querySelector('.library-cover-word')?.textContent).toBe('Up next');
    expect(h.writes).toEqual([]);
});

function reusedMovieTable(legacy = false, genres = 'Drama') {
    const {h, file, config, fm} = setup(legacy ? 'Library/Movies/Lantern.md' : 'Cinema/Lantern.md');
    const heading = legacy ? 'Property' : 'Fact';
    const source = '| ' + heading + ' | Value |\n| --- | --- |\n| Runtime | 103 |\n| Genres | ' + genres + ' |\n| Link | [Grace](#grace) |';
    const text = '---\nType: movie\nDirector: Grace\nCompanion: Tess\n---\n## Details\n\n' + source;
    const host = document.body.createDiv(), table = host.createEl('table'), head = table.createEl('thead').createEl('tr');
    head.createEl('th', {text: heading}); head.createEl('th', {text: 'Value'});
    const rows = table.createEl('tbody'), runtime = rows.createEl('tr'), genre = rows.createEl('tr'), other = rows.createEl('tr');
    runtime.createEl('td', {text: 'Runtime'}); runtime.createEl('td', {text: '103'});
    genre.createEl('td', {text: 'Genres'});
    const cell = genre.createEl('td', {text: genres}), original = cell.firstChild;
    other.createEl('td', {text: 'Link'});
    const link = other.createEl('td').createEl('a', {text: 'Grace', attr: {href: '#grace'}});
    let plain = false;
    const open = vi.fn();
    const process = pageRhythm({app: h.app, kindOf: () => 'movie', tv: () => null, movieGenre: () => open, plainMarkdown: () => plain});
    const mount = async (change = '') => {
        plain = change === 'plain';
        const sourceText = change === 'book' ? text.replace('Type: movie', 'Type: book')
            : change === 'notes' ? text.replace('## Details', '## Notes') : text;
        const scope = owner.addChild(new Component());
        await process(host, {docId: file.path, sourcePath: file.path, frontmatter: fm, addChild: child => scope.addChild(child),
            getSectionInfo: () => ({text: sourceText, lineStart: 7, lineEnd: 11})} as obsidian.MarkdownPostProcessorContext);
        return scope;
    };
    return {h, config, host, runtime, genre, cell, original, link, open, mount};
}

it('retires a previous Reading presentation on a reused table and ignores its late cleanup', async () => {
    const {h, config, host, runtime, genre, cell, original, link, open, mount} = reusedMovieTable();
    const first = await mount();
    const old = cell.querySelector('button')!;
    expect(genre.hidden).toBe(true);
    expect(runtime.hidden).toBe(true);
    const next = await mount();
    expect(host.querySelectorAll('dt')).toHaveLength(2);
    expect(genre.hidden).toBe(true);
    first.unload();
    expect(runtime.hidden).toBe(true);
    config.widgets.runtime = 'show';
    config.widgets.genres = true;
    config.fields[0].show = false;
    const last = await mount();
    expect(runtime.hidden).toBe(false);
    next.unload();
    expect(genre.hidden).toBe(false);
    old.click();
    expect(open).not.toHaveBeenCalled();
    cell.querySelector('button')!.click();
    expect(open).toHaveBeenCalledTimes(1);
    expect([...host.querySelectorAll('dt')].map(node => node.textContent)).toEqual(['Director']);
    Object.assign(config, defaultMovieCustomization());
    const defaults = await mount();
    expect(host.querySelector('dl,[hidden]')).toBeNull();
    last.unload();
    cell.querySelector('button')!.click();
    expect(open).toHaveBeenCalledTimes(2);
    defaults.unload();
    expect(cell.firstChild).toBe(original);
    expect(host.querySelector('dl,[hidden]')).toBeNull();
    expect(host.querySelector('a')).toBe(link);
    expect(h.writes).toEqual([]);
});

it('retains the converted legacy list and its Markdown link across a genre refresh', async () => {
    const {host, config, link, open, mount} = reusedMovieTable(true);
    const first = await mount();
    const list = host.querySelector('dl')!;
    expect(list.contains(link)).toBe(true);
    expect(list.querySelector('button')!.closest('[hidden]')).not.toBeNull();
    config.widgets.genres = true;
    const next = await mount();
    first.unload();
    expect(host.querySelector('dl')).toBe(list);
    expect(list.contains(link)).toBe(true);
    const genre = list.querySelector('button')!;
    expect(genre.closest('[hidden]')).toBeNull();
    genre.click();
    expect(open).toHaveBeenCalledTimes(1);
    next.unload();
    expect(list.querySelector('[hidden],button')).toBeNull();
    expect(list.textContent).not.toContain('Tess');
});

it.each(['plain', 'book', 'notes'])('retires Reading Details before returning for %s', async change => {
    const {host, cell, original, link, open, mount} = reusedMovieTable();
    const first = await mount();
    const old = cell.querySelector('button')!;
    expect(host.querySelectorAll('dt')).toHaveLength(2);
    await mount(change);
    expect(host.querySelector('dl,[hidden],button')).toBeNull();
    expect(cell.firstChild).toBe(original);
    first.unload();
    old.click();
    expect(open).not.toHaveBeenCalled();
    expect(host.querySelector('a')).toBe(link);
});

it('keeps a replacement Markdown link in the genre cell when Reading refreshes', async () => {
    const {genre, cell, mount} = reusedMovieTable();
    const first = await mount();
    const replacement = document.createElement('a');
    replacement.textContent = 'Drama';
    cell.replaceChildren(replacement);
    await mount();
    first.unload();
    expect(genre.hidden).toBe(false);
    expect(cell.firstChild).toBe(replacement);
});

it.each(['replace', 'inside', 'label'])('preserves an authored genre link on partial cleanup (%s)', async change => {
    const {genre, cell, open, mount} = reusedMovieTable(false, 'Drama, Horror');
    const first = await mount();
    const [drama, horror] = cell.querySelectorAll('button');
    const link = document.createElement('a');
    link.href = '#drama';
    link.textContent = 'Drama';
    if (change === 'replace') drama.replaceWith(link);
    else if (change === 'inside') drama.replaceChildren(link);
    else drama.firstElementChild!.replaceChildren(link);
    await mount();
    first.unload();
    expect(genre.hidden).toBe(false);
    expect(cell.querySelector('a')).toBe(link);
    expect(cell.textContent).toBe('Drama, Horror');
    expect(cell.querySelectorAll('button')).toHaveLength(1);
    horror.click();
    expect(open).not.toHaveBeenCalled();
    cell.querySelector('button')!.click();
    expect(open).toHaveBeenCalledWith('Horror', expect.any(Function));
    await mount('plain');
    expect(cell.querySelector('a')).toBe(link);
    expect(cell.querySelector('button')).toBeNull();
});

it('retires normalized genre buttons on refresh and in Plain view', async () => {
    const {genre, cell, mount, open} = reusedMovieTable(false, 'Drama, Horror');
    await mount();
    cell.normalize();
    await mount();
    expect(genre.hidden).toBe(true);
    expect(cell.querySelectorAll('button')).toHaveLength(2);
    const old = cell.querySelector('button')!;
    cell.normalize();
    await mount('plain');
    expect(cell.querySelector('button')).toBeNull();
    expect(cell.textContent).toBe('Drama, Horror');
    expect(genre.hidden).toBe(false);
    old.click();
    expect(open).not.toHaveBeenCalled();
});

it('skips hidden metadata and keeps the Details key independent of header tools', () => {
    const {config} = setup();
    config.widgets.director = 'hide';
    config.fields[0].show = false;
    const read = vi.fn(() => '103');
    const fm = {get Runtime() {return read();}, get Director() {return read();}, get Companion() {return read();}};
    const initial = movieDetailsKey(config, fm);
    config.widgets.playlist = config.widgets.stills = true;
    const next = movieDetailsKey(config, fm);
    expect.soft(read).not.toHaveBeenCalled();
    expect(next).toBe(initial);
});

it('retains a large Live Preview table when only a header shortcut changes', async () => {
    const ctx = setup('Cinema/Lantern.md');
    const rows = ['Runtime | 103', ...Array.from({length: 256}, (_, i) => 'Personal ' + i + ' | Value')];
    const source = ['Fact | Value', '--- | ---', ...rows].join('\n');
    const text = '---\nType: movie\nDirector: Grace\nCompanion: Tess\n---\n## Details\n\n' + source +
        '\n\n<!-- library-movie-writing:v1:broken -->\n\n[[After]]';
    const render = vi.spyOn(obsidian.MarkdownRenderer, 'render').mockImplementation(async (_app, markdown, host) => {
        if (markdown !== source) return;
        const table = host.createEl('table'), head = table.createEl('thead').createEl('tr'), body = table.createEl('tbody');
        head.createEl('th', {text: 'Fact'}); head.createEl('th', {text: 'Value'});
        for (const line of rows) {
            const row = body.createEl('tr');
            for (const cell of line.split(' | ')) row.createEl('td', {text: cell});
        }
    });
    const {body, editor} = movieEditor(text, ctx);
    await vi.waitFor(() => expect(body.querySelector('tbody tr[hidden]')).not.toBeNull());
    const table = body.querySelector('table');
    ctx.config.widgets.stills = true;
    refreshLiveEditor(editor);
    expect(render).toHaveBeenCalledTimes(1);
    expect(body.querySelector('table')).toBe(table);
    ctx.config.widgets.runtime = 'show';
    refreshLiveEditor(editor);
    await vi.waitFor(() => expect(body.querySelector('tbody tr:not([hidden])')?.firstElementChild?.textContent).toBe('Runtime'));
    expect(render).toHaveBeenCalledTimes(2);
    expect(editor.state.doc.toString()).toBe(text);
    expect(ctx.h.writes).toEqual([]);
});

it.each(['details', 'plain'])('refreshes a parked Movie editor after %s settings change in Reading', async change => {
    const ctx = setup('Cinema/Lantern.md');
    const {h, file, config} = ctx;
    const folder = {path: 'Cinema'};
    Object.assign(file, {parent: folder});
    Object.assign(h.raw.vault, {getFolderByPath: () => folder});
    const selection = {version: 1, paths: {movie: folder.path}};
    const settings = {plainMarkdown: false, mediaFolders: selection, productionHeader: true, renderBlocks: true};
    const plugin = {app: h.app, settings, api: {}, runtimeReady: true, register: (release: () => void) => owner.register(release),
        readMediaFolderRevision: () => ({revision: 1, selection}), index: {isReady: true, isScopedMember: () => true},
        refreshMediaPages: undefined as (() => void) | undefined};
    const source = '| Property | Value |\n| --- | --- |\n| Runtime (minutes) | 103 |\n| Genres | Drama |\n| Note | [[Unrelated]] |';
    const text = '---\nType: movie\nDirector: Grace\nCompanion: Tess\n---\n## Details\n\n' + source + '\n\nMy notes.';
    const render = vi.spyOn(obsidian.MarkdownRenderer, 'render').mockImplementation(async (_app, markdown, host) => {
        if (markdown !== source) return;
        const table = host.createEl('table'), head = table.createEl('thead'), rows = table.createEl('tbody');
        for (const [index, line] of markdown.split('\n').entries()) {
            if (index === 1) continue;
            const row = (index ? rows : head).createEl('tr');
            for (const part of line.split('|').slice(1, -1)) {
                const cell = row.createEl(index ? 'td' : 'th');
                if (part.trim() === '[[Unrelated]]') cell.createEl('a', {text: 'Unrelated', attr: {href: '#mine'}});
                else cell.textContent = part.trim();
            }
        }
    });
    const {body, editor} = movieEditor(text, ctx, {plainMarkdown: () => settings.plainMarkdown});
    const visible = () => [...body.querySelectorAll('tbody tr:not([hidden]), .library-credits-row:not([hidden])')]
        .map(row => row.firstElementChild?.textContent);
    const initial = ['Note', 'Director', 'Companion'];
    await vi.waitFor(() => expect(visible()).toEqual(initial));
    const rerender = vi.fn(), applyScroll = vi.fn();
    const view = Object.assign(new obsidian.MarkdownView({} as obsidian.WorkspaceLeaf), {
        containerEl: document.body.createDiv(), file, getMode: () => 'preview', editor: {cm: editor},
        previewMode: {rerender, getScroll: () => 42, applyScroll},
    });
    Object.assign(h.app.workspace, {getLeavesOfType: () => [{view}]});
    const header = {invalidate: vi.fn(), updatePresentation: vi.fn(), schedule: vi.fn()};
    registerPlainMarkdown(plugin as never, header as never, vi.fn());
    const original = editor.state;
    const saveInReading = () => {
        body.remove();
        refreshMovieCustomization(h.app);
        plugin.refreshMediaPages?.();
        document.body.append(body);
    };
    if (change === 'plain') settings.plainMarkdown = true;
    else Object.assign(config.widgets, {runtime: 'show', genres: true, director: 'hide'});
    saveInReading();
    expect(rerender).toHaveBeenCalledOnce();
    expect(applyScroll).toHaveBeenCalledWith(42);
    if (change === 'plain') {
        expect(body.querySelector('.library-live-widget')).toBeNull();
        settings.plainMarkdown = false;
    } else {
        await vi.waitFor(() => expect(visible()).toEqual(['Runtime (minutes)', 'Genres', 'Note', 'Companion']));
        Object.assign(config.widgets, {runtime: 'hide', genres: false, director: 'show'});
    }
    saveInReading();
    await vi.waitFor(() => expect(visible()).toEqual(initial));
    expect(body.querySelector('a')?.getAttribute('href')).toBe('#mine');
    expect(render).toHaveBeenCalledTimes(change === 'plain' ? 2 : 3);
    expect(editor.state.doc).toBe(original.doc);
    expect(editor.state.selection.eq(original.selection)).toBe(true);
    expect(h.texts.get(file.path)).toBe(text);
    expect(h.writes).toEqual([]);
});
