import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {SuggestModal, TFile} from 'obsidian';
import {Component, createMockApp, installObsidianDom} from './obsidian-mock';
import {renderConnections} from '../src/connections-view';
import {mountReferenceHeader} from '../src/reference-header';

type Prompt = SuggestModal<unknown> & {instructions: {command: string; purpose: string}[]};
let picker: Prompt;
vi.mock('obsidian', async original => {
    const host = await original<typeof import('./obsidian-mock')>();
    class Suggest extends host.SuggestModal<unknown> {
        scope = new host.Scope();
        constructor(readonly app: unknown) {super();}
        setPlaceholder(text: string) {this.inputEl.placeholder = text;}
        instructions: Prompt['instructions'] = [];
        setInstructions(items: Prompt['instructions']) {this.instructions = items;}
        open() {
            picker = this as unknown as Prompt;
            document.body.append(this.modalEl);
            this.modalEl.append(this.inputEl);
            this.onOpen();
        }
        close() {this.onClose(); this.modalEl.remove();}
        onOpen() {}
        onClose() {}
    }
    class Menu {
        root = document.createElement('div');
        addSeparator() {}
        addItem(build: (item: unknown) => void) {
            const button = this.root.createEl('button');
            const item = {
                setTitle(text: string) {button.textContent = text; return item;},
                setIcon: () => item, setWarning: () => item,
                onClick(action: () => void) {button.onclick = action; return item;},
            };
            build(item);
        }
        showAtPosition() {document.body.append(this.root);}
    }
    return {...host, SuggestModal: Suggest, Menu};
});

let scope: Component;
beforeEach(() => {
    installObsidianDom();
    scope = new Component();
    scope.load();
});
afterEach(() => {
    picker?.close();
    scope.unload();
    document.body.replaceChildren();
});

it('guides a blank alias and offers only the trimmed name until cleared', async () => {
    const h = createMockApp(), root = document.body.createDiv();
    const page = h.addFile('Library/People/Rowan North.md', '---\nType: person\n---\n') as unknown as TFile;
    Object.assign(h.app.metadataCache, {
        resolvedLinks: {},
        getFileCache: (file: TFile) => file === page ? {frontmatter: {Type: 'person'}} : null,
    });
    mountReferenceHeader(root, page, {app: h.app, kindOf: () => 'person', images: {display: () => null}, deleteNote: vi.fn()});
    root.querySelector<HTMLButtonElement>('.library-header-more')!.click();
    [...document.querySelectorAll('button')].find(button => button.textContent === 'Also known as…')!.click();
    expect(picker.inputEl.placeholder).toBe('Another name for Rowan North');
    expect(picker.emptyStateText).toBe('Type another name for this page.');
    const names = await picker.getSuggestions('  Rowan Alexandra North  ');
    expect(names).toEqual(['Rowan Alexandra North']);
    const row = document.createElement('div');
    picker.renderSuggestion(names[0], row);
    expect(row.textContent).toBe('Also known as Rowan Alexandra North');
    for (const query of ['', '   ']) {
        expect(await picker.getSuggestions(query)).toEqual([]);
        expect(picker.emptyStateText).toBe('Type another name for this page.');
    }
    expect(h.writes).toEqual([]);
});

it.each([false, true])('distinguishes Pin guidance, unavailable, pending and filtered results (mobile %s)', async mobile => {
    const h = createMockApp(), root = document.body.createDiv();
    const movie = (name: string) => h.addFile('Library/Movies/' + name + '.md', '') as unknown as TFile;
    const page = movie('North'), east = movie('East'), west = movie('West');
    h.raw.metadataCache.getFileCache = () => ({frontmatter: {Type: 'movie'}});
    const link = (file: TFile) => ({kind: 'link', row: {file}});
    const search = {
        prime: vi.fn(), idle: vi.fn(), watchLibraryScope: () => () => {},
        searchAll: vi.fn(() => [link(page)]), searchPending: vi.fn(() => true), movieFolderUnavailable: true,
    };
    renderConnections(root, page, 'movie', {
        app: h.app, index: {rows: () => [], isReady: true} as never, search: () => search as never,
        explicitPlacement: true, cover: () => '', kindOf: () => 'movie', isMobile: () => mobile,
        edits: {} as never, productionActions: () => null,
    }, scope);
    expect(root.querySelector('.library-connections-title')?.classList.contains('has-first-pin')).toBe(true);
    root.querySelector<HTMLButtonElement>('.library-connections-pin')!.click();
    expect(picker.inputEl.placeholder).toBe(mobile ? 'Pin a title' : 'Pin a title, or try kind:movie director:"martin scorsese"');
    expect.soft(picker.instructions).toEqual([{command: '↑↓', purpose: 'move'}, {command: '↵', purpose: 'pin'}, {command: 'esc', purpose: 'close'}]);
    const guidance = 'Type a title to search your library.';
    expect(picker.emptyStateText).toBe(guidance);
    const empty = async (query: string, message: string) => {
        expect(await picker.getSuggestions(query)).toEqual([]);
        expect(picker.emptyStateText).toBe(message);
    };
    await empty('   ', guidance);
    expect(search.searchAll).not.toHaveBeenCalled();
    await empty('  KIND:movie North', 'The Movies folder is unavailable. Check Media folders in Settings → Indy.');
    await empty('North', 'Indexing your library…');
    search.searchPending.mockReturnValue(false);
    await empty('North', 'No matching titles.');
    search.searchAll.mockReturnValue([link(west), link(page), link(east)]);
    expect(await picker.getSuggestions('st')).toEqual([link(west), link(east)]);
    expect(search.searchAll).toHaveBeenLastCalledWith('st', 500);
    await empty('', guidance);
    expect(search.idle).not.toHaveBeenCalled();
    expect(h.writes).toEqual([]);
});
