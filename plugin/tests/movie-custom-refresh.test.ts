import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {App, TFile} from 'obsidian';
import type LibraryPlugin from '../src/main';
import type {HeaderActions} from '../src/page-header';
import {UNSAVED_EDITOR} from '../src/editor-write-guard';
import {captureFolderPersonal} from '../src/folder-personal';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {MobileSuggestModal} from '../src/mobile-sheet';
import {compileMovieCustomization, readMovieWriting, updateMovieWriting} from '../src/movie-custom-document';
import {readMovieValues} from '../src/movie-custom-properties';
import {bindMovieCustomization, defaultMovieCustomization, type MovieCustomization} from '../src/movie-customization';
import {movieWritingSlot} from '../src/movie-writing-marker';
import {titleMetadataPlan, type MovieMetadataProvider} from '../src/native-title-metadata';
import {MovieProductionBridge} from '../src/production-bridge-movie';
import {ProductionEdits} from '../src/production-edits';
import {captureReviewCommand} from '../src/review-command';
import {scopedTitleActions} from '../src/scoped-title-actions';
import {clearRecentChanges} from '../src/undo-toast';
import {createMockApp, installObsidianDom, MarkdownView, TFolder} from './obsidian-mock';

// Supply the host's sheet and text controls. Match the already-linked movie
// without a network search. The provider review, Save and Undo handlers run.
vi.mock('obsidian', async original => {
    const host = await original<typeof import('./obsidian-mock')>();
    class Setting extends host.Setting {
        setName(name:string) {this.settingEl.createDiv({text:name}); return this;}
        setClass(cls:string) {this.settingEl.addClass(cls); return this;}
        addTextArea(build:(area:InstanceType<typeof host.TextAreaComponent>) => void) {build(new host.TextAreaComponent(this.controlEl)); return this;}
    }
    class SettingGroup {
        constructor(readonly parent:HTMLElement) {}
        addSetting(build:(setting:Setting) => void) {build(new Setting(this.parent));}
    }
    class Modal {
        containerEl = document.createElement('div');
        modalEl = this.containerEl.createDiv('modal');
        titleEl = this.modalEl.createDiv('modal-title');
        contentEl = this.modalEl.createDiv('modal-content');
        constructor(readonly app:App) {}
        setTitle(title:string) {this.titleEl.setText(title);}
        open() {document.body.append(this.containerEl); this.onOpen();}
        close() {this.onClose(); this.containerEl.remove();}
        onOpen() {}
        onClose() {}
    }
    class Notice {
        containerEl = document.body.createDiv('notice');
        messageEl = this.containerEl.createDiv();
        hide() {this.containerEl.remove();}
    }
    return {...host, Modal, Notice, SettingGroup, Setting};
});

beforeEach(() => {
    installObsidianDom();
    vi.spyOn(MobileSuggestModal.prototype, 'open').mockImplementation(function(this: MobileSuggestModal<unknown>) {
        void Promise.resolve(this.getSuggestions('')).then(([item]) => this.onChooseSuggestion(item, new MouseEvent('click')));
    });
});
afterEach(() => {
    clearRecentChanges();
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

const config:MovieCustomization = {
    ...defaultMovieCustomization(), after:'review',
    template:'## Film club\n\n{{ field.watched_with }} picked this one. Runtime at booking was {{ runtime }}.',
    fields:[
        {id:'watched_with',key:'Watched with',type:'text',ask:true,show:true},
        {id:'tickets',key:'Tickets',type:'number',ask:false,show:false},
        {id:'dubbed',key:'Dubbed',type:'checkbox',ask:false,show:false},
    ],
};
const personal = ['Watched with: "Lee" # preserve', 'Tickets: 0', 'Dubbed: false', 'Other: [one, two]'].join('\r\n');
const details = ['## Details', '', '| Property | Value |', '| --- | --- |', '| Runtime (minutes) | 99 |', '| Genres | Comedy |'].join('\r\n');
const seed = '\uFEFF' + [
    '---', 'Type: movie', 'Movie Schema Version: 1', 'Title: Friday Night', 'tmdb_id: 17', 'Runtime: 99', 'Genres: [Comedy]',
    'Status: Queue # leave alone', 'Queue Position: 2', 'Review Added: true', personal, '---',
    '> [!quick-note] Quick note', '> Keep this.', '', '> [!summary]', '> The ferry returns.', '',
    '## Review', '', 'First thoughts.', '', '## Notes', '', 'Literal {{ runtime }}.  ', '[[A note]]', '',
    details, '', '## Supporting material', '', '| Property | Value |', '| --- | --- |', '| Runtime (minutes) | 99 |', '',
].join('\r\n');
const fetched = {id:17, title:'Friday Night', runtime:108, genres:[{id:1, name:'Mystery'}]};
const button = (label:string) => [...document.querySelectorAll('button')].find(b => b.textContent === label);
const area = () => document.querySelector('textarea')!;
const folders = ['Library/Movies', 'My cinema/Films'];
type Writing = 'snapshot' | 'handwritten' | 'legacy';

function note(mode:Writing) {
    if (mode === 'legacy') return seed;
    const source = compileMovieCustomization(config, seed, undefined, false);
    expect(readMovieWriting(source)).toContain('Lee picked this one.');
    return mode === 'snapshot' ? source : source.replace('Lee picked this one.', 'My own words.  \r\nNo substitutions.');
}

function fixture(root:string, mode:Writing) {
    const h = createMockApp(), path = root + '/Friday Night.md', before = note(mode);
    h.files.set(root,new TFolder(root));
    const source = h.addFile(path,before), file = source as unknown as TFile;
    h.setActive(source);
    const bytes = () => h.texts.get(path)!;
    const state = {revision:1, selection:root === folders[0] ? undefined : {version:1, paths:{movie:root}}};
    // Match MediaFolderSettings.readRevision. An earlier read retains its revision.
    const read = () => ({...state});
    Object.assign(h.raw.vault, {configDir:'.obsidian', getFolderByPath:(name:string) => h.files.get(name),
        readBinary:async () => new TextEncoder().encode(bytes()).buffer});
    h.raw.metadataCache.getFileCache = () => ({frontmatter:splitMediaFrontmatter(bytes()).fm});
    bindMovieCustomization(h.app, () => config);
    ProductionEdits.beginSession(h.app, {scopedBooks:true, readMediaFolders:read});
    const provider:MovieMetadataProvider = {
        details:vi.fn(async () => fetched), search:vi.fn(), images:vi.fn(),
    };
    const plugin = {
        app:h.app, runtimeReady:true, disposed:false, readMediaFolderRevision:read, playlistActivity:() => () => true,
        index:{isReady:true,isScopedMember:(kind:string, target:TFile) => kind === 'movie' && target === file},
        api:{providers:{tmdb:{details:(_kind:string, id:number) => provider.details(id)}}},
    } as unknown as LibraryPlugin;
    const update = async () => {
        const actions = state.selection
            ? scopedTitleActions(plugin, file, captureFolderPersonal(h.app, file, read, () => true)!)
            : new MovieProductionBridge({app:h.app, edits:new ProductionEdits(h.app), kindOf:() => 'movie',
                logSheet:vi.fn(), metadata:provider}).actions({} as HeaderActions, file);
        await actions.updateInfo!(file);
        await vi.waitFor(() => expect(button('Update')?.disabled).toBe(false));
        expect(provider.details).toHaveBeenCalledExactlyOnceWith(17);
        expect(provider.search).not.toHaveBeenCalled();
        expect(h.writes).toEqual([]);
    };
    const review = () => captureReviewCommand(plugin, file)!();
    return {...h, path, file, before, bytes, state, read, update, review};
}

for (const root of folders) {
    it.each(['snapshot','handwritten','legacy'] as const)('updates only verified catalog fields and rolls back the exact %s note in ' + root, async mode => {
        const f = fixture(root,mode);
        await f.update();
        expect(document.body.textContent).toContain('99 → 108');
        button('Update')!.click();
        await vi.waitFor(() => expect(button('Undo')).toBeTruthy());
        const saved = f.bytes(), {fm, body} = splitMediaFrontmatter(saved);
        expect(f.writes).toEqual([{operation:'process',path:f.path,content:saved}]);
        expect(fm).toMatchObject({Runtime:108, Genres:['Mystery'], Status:'Queue', 'Queue Position':2});
        expect(titleMetadataPlan({path:f.path, before:saved, fm, body}, 'movie', 17, fetched, String(fm.Updated)).documents).toEqual([]);
        expect(readMovieValues(config,fm)).toEqual({watched_with:'Lee',tickets:0,dubbed:false});
        expect(saved).toContain(personal);
        expect(body).toBe(splitMediaFrontmatter(f.before).body.replace(details, details.replace('99','108').replace('Comedy','Mystery')));
        if (mode === 'snapshot') {
            expect(readMovieWriting(saved)).toBe(readMovieWriting(f.before));
            expect(readMovieWriting(updateMovieWriting(config,saved))).toContain('108');
        } else {
            expect(() => updateMovieWriting(config,saved)).toThrow(/writing/u);
            if (mode === 'legacy') expect(saved).not.toContain(movieWritingSlot);
        }
        button('Undo')!.click();
        await vi.waitFor(() => expect(f.bytes()).toBe(f.before));
    });

    it.each(['handwritten','legacy'] as const)('edits just Review in a %s movie and reopens before Undo in ' + root, async mode => {
        const f = fixture(root,mode);
        await f.review();
        expect(area().value).toBe('First thoughts.');
        area().value = 'Revised **thoughts**.\n\n[[Second look]]';
        area().dispatchEvent(new Event('input',{bubbles:true}));
        expect(f.writes).toEqual([]);
        button('Save')!.click();
        await vi.waitFor(() => expect(button('Undo')).toBeTruthy());
        expect(f.bytes()).toBe(f.before.replace('First thoughts.', 'Revised **thoughts**.\r\n\r\n[[Second look]]'));
        await f.review();
        expect(area().value).toBe('Revised **thoughts**.\n\n[[Second look]]');
        button('Cancel')!.click();
        button('Undo')!.click();
        await vi.waitFor(() => expect(f.bytes()).toBe(f.before));
    });

    it.each(['writing','folder'])('refuses a catalog preview after a %s change in ' + root, async change => {
        const f = fixture(root,'handwritten');
        await f.update();
        if (change === 'folder') f.state.revision++;
        else f.texts.set(f.path,f.before.replace('My own words.', 'A newer edit.'));
        const changed = f.bytes();
        button('Update')!.click();
        await vi.waitFor(() => expect(document.body.textContent).toContain('Reopen the title'));
        expect(f.writes).toEqual([]);
        expect(f.bytes()).toBe(changed);
    });

    it('protects later personal writing from a catalog Undo in ' + root, async () => {
        const f = fixture(root,'handwritten');
        await f.update();
        button('Update')!.click();
        await vi.waitFor(() => expect(button('Undo')).toBeTruthy());
        const changed = f.bytes().replace('My own words.', 'An edit after saving.');
        expect(changed).toContain('An edit after saving.');
        f.texts.set(f.path,changed);
        button('Undo')!.click();
        await vi.waitFor(() => expect(button('Undo')).toBeUndefined());
        expect(f.writes).toHaveLength(1);
        expect(f.bytes()).toBe(changed);
    });
}

it('skips an edited generated cell and leaves a personal copy of the original row intact', () => {
    const before = note('snapshot').replace(details,details.replace('99','99 (my cut)'));
    const source = {path:'Library/Movies/Friday Night.md', before, ...splitMediaFrontmatter(before)};
    const plan = titleMetadataPlan(source, 'movie', 17, fetched, '2026-12-26');
    expect(plan.synced).toEqual(['Genres']);
    expect(plan.skipped).toEqual(['Runtime']);
    expect(splitMediaFrontmatter(plan.documents[0].content).body).toBe(source.body.replace('Comedy','Mystery'));
    expect(() => titleMetadataPlan(source, 'movie', 17, {...fetched,id:18})).toThrow(/different title/u);
});

// A second source pane can change after every asynchronous preview/read has
// succeeded. Inject the change at the last possible point, inside process.
function peerFixture(root = folders[1]) {
    const f = fixture(root, 'handwritten');
    const draft = {text:'', change:() => {}};
    const editor = {getValue:() => draft.text || f.bytes().replace(/^\uFEFF/u,'').replace(/\r\n/gu,'\n')};
    const peer = Object.assign(new MarkdownView(), {file:f.file, getMode:() => 'source', editor});
    Object.assign(f.raw.workspace, {getLeavesOfType:() => [{view:peer}]});
    const process = f.raw.vault.process;
    f.raw.vault.process = (file, transform) => process(file, current => {
        draft.change();
        return transform(current);
    });
    return {...f, draft};
}

it('blocks selected Movie metadata when a peer changes personal YAML inside process', async () => {
    const f = peerFixture();
    await f.update();
    f.draft.change = () => {f.draft.text = f.before.replace('Tickets: 0','Tickets: 2');};
    button('Update')!.click();
    await vi.waitFor(() => expect(f.writes.length || document.body.textContent?.includes(UNSAVED_EDITOR)).toBeTruthy());
    expect(f.writes).toEqual([]);
    expect(f.bytes()).toBe(f.before);
    expect(f.draft.text).toContain('Tickets: 2');
    expect(button('Undo')).toBeUndefined();
});

it('blocks selected Movie metadata Undo when a peer edits the writing', async () => {
    const f = peerFixture();
    await f.update();
    button('Update')!.click();
    await vi.waitFor(() => expect(button('Undo')).toBeTruthy());
    const saved = f.bytes();
    f.draft.change = () => {f.draft.text = saved.replace('My own words.', 'Unsaved words.');};
    button('Undo')!.click();
    await vi.waitFor(() => expect(button('Undo')).toBeUndefined());
    expect(f.draft.text).toContain('Unsaved words.');
    expect(f.writes).toHaveLength(1);
    expect(f.bytes()).toBe(saved);
});

async function keepMovie(f:ReturnType<typeof peerFixture>) {
    vi.stubGlobal('indexedDB', undefined);
    try {
        const {keepArticle} = await import('../src/title-wikipedia-view');
        const deps = {app:f.app, kindOf:() => 'movie', readBookFolders:f.read} as unknown as Parameters<typeof keepArticle>[1];
        return await keepArticle(f.file, deps, {
            title:'Friday Night', url:'https://en.wikipedia.org/wiki/Friday_Night', lead:'A film.', sections:[], fetched:'2026-12-26',
        }, undefined, undefined, f.before);
    } finally {vi.unstubAllGlobals();}
}

it.each(folders)('blocks Movie Wikipedia Keep on a conflicting peer in %s', async root => {
    const f = peerFixture(root);
    f.draft.change = () => {f.draft.text = f.before.replace('My own words.', 'Unsaved words.');};
    await expect(keepMovie(f)).rejects.toThrow(UNSAVED_EDITOR);
    expect(f.writes).toEqual([]);
    expect(f.bytes()).toBe(f.before);
    expect(f.draft.text).toContain('Unsaved words.');
});

it('blocks Movie Wikipedia Undo on a conflicting peer and allows exact retry after the draft clears', async () => {
    const f = peerFixture();
    const undo = await keepMovie(f);
    const saved = f.bytes();
    expect(saved).toContain('## Wikipedia');
    expect(saved).toContain(personal);
    f.draft.change = () => {f.draft.text = saved.replace('Tickets: 0','Tickets: 2');};
    await expect(undo()).rejects.toThrow(UNSAVED_EDITOR);
    expect(f.bytes()).toBe(saved);
    expect(f.writes).toHaveLength(1);
    f.draft.change = () => {f.draft.text = '';};
    await undo();
    expect(f.bytes()).toBe(f.before);
});

it.each(['metadata', 'Wikipedia'] as const)('blocks stale Movie %s compensation over a newer peer draft', async route => {
    const f = peerFixture();
    const process = f.raw.vault.process;
    f.raw.vault.process = async (file, transform) => {
        const saved = await process(file, transform);
        if (f.writes.length === 1) {
            f.state.revision++;
            f.draft.text = saved.replace('Tickets: 0', 'Tickets: 2');
        }
        return saved;
    };
    if (route === 'metadata') {
        await f.update();
        button('Update')!.click();
        await vi.waitFor(() => expect(document.body.textContent).toContain('Reopen the title'));
        expect(document.body.textContent).toContain('could not confirm the edit');
    } else {
        await expect(keepMovie(f)).rejects.toMatchObject({hasPartialWrites:true, uncertainPaths:[f.path]});
    }
    expect(f.writes).toHaveLength(1);
    expect(f.bytes()).toBe(f.writes[0].content);
    expect(f.draft.text).toContain('Tickets: 2');
    expect(button('Undo')).toBeUndefined();
});
