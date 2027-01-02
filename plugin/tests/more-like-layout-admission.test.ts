import {afterEach, expect, it, vi} from 'vitest';
import {MarkdownView, type Component, type MarkdownPostProcessorContext, type WorkspaceLeaf} from 'obsidian';
import {noteWidgets, type NoteWidgetDeps} from '../src/note-widgets';
import {loadChunk} from '../src/module-loader';
import {createMockApp, installObsidianDom} from './obsidian-mock';

vi.mock('../src/module-loader', () => ({loadChunk: vi.fn()}));
afterEach(() => {vi.unstubAllGlobals(); document.body.replaceChildren();});

it.each(['metadata event detached', 'loaded view source', 'legacy', 'saved event, still legacy'])('rechecks delayed More Like This admission (%s)', async scenario => {
    installObsidianDom();
    vi.stubGlobal('createDiv', (options: {cls?: string}) => {
        const el = document.createElement('div');
        if (options?.cls) el.className = options.cls;
        return el;
    });
    const m = createMockApp(), fm = {Type: 'movie', Status: 'Completed', Rating: 'B+', tmdb_id: 1};
    const original = '---\nType: movie\nStatus: Completed\nRating: B+\ntmdb_id: 1\n---\n\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2022 |\n';
    const marked = original.replace('Type: movie', 'Type: movie\nindy-layout: explicit');
    const file = m.addFile('Library/Movies/Example.md', original);
    Object.assign(m.raw.metadataCache, {getFileCache: () => ({frontmatter: fm}), on: m.raw.vault.on});
    const host = document.body.createDiv(), el = host.createDiv();
    el.innerHTML = '<table><tbody><tr><td>Year</td><td>2022</td></tr></tbody></table>';
    let source = original;
    const view = Object.assign(new MarkdownView({} as WorkspaceLeaf), {file, containerEl: host, getMode: () => 'preview', getViewData: () => source});
    Object.assign(m.raw.workspace, {getLeavesOfType: () => [{view}]});
    const children: Component[] = [];
    const ctx = {sourcePath: file.path, docId: 'race', frontmatter: fm,
        getSectionInfo: () => ({text: original, lineStart: 9, lineEnd: 11}),
        addChild: (child: Component) => {child.load(); children.push(child);}
    } as unknown as MarkdownPostProcessorContext;
    const mountMoreLikeThis = vi.fn(() => ({destroy: vi.fn()}));
    let resolve!: (value: unknown) => void;
    vi.mocked(loadChunk).mockImplementationOnce(() => new Promise(r => {resolve = r;}) as never);
    try {
        noteWidgets({app: m.app, kindOf: () => 'movie', isMobile: () => false,
            moreLike: () => ({session: {empty: new Set(), sources: new Map()}})} as unknown as NoteWidgetDeps)(el, ctx);
        expect(el.querySelector('.library-more-like')).not.toBeNull();
        if (scenario === 'metadata event detached') {Object.assign(m.raw.workspace,{getLeavesOfType:()=>[]}); m.emit('changed', file, marked);}
        if (scenario === 'saved event, still legacy') m.emit('changed', file, marked);
        if (scenario === 'loaded view source') source = marked;
        resolve({mountMoreLikeThis});
        await vi.waitFor(() => {
            if (scenario === 'legacy' || scenario === 'saved event, still legacy') expect(mountMoreLikeThis).toHaveBeenCalledOnce();
            else {
                expect(mountMoreLikeThis).not.toHaveBeenCalled();
                expect(el.querySelector('.library-more-like')).toBeNull();
            }
        });
        expect(m.writes).toEqual([]);
    } finally {children.reverse().forEach(child => child.unload());}
});
