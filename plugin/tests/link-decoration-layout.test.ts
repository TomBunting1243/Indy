import {expect, it, vi} from 'vitest';
import {EditorState} from '@codemirror/state';
import type {EditorView, ViewUpdate} from '@codemirror/view';
import {editorInfoField, editorLivePreviewField, type MarkdownFileInfo} from 'obsidian';
import {LinkDecorationsView} from '../src/link-decorations';
import {createMockApp} from './obsidian-mock';

// Isolate the admission policy from Obsidian's host-supplied wikilink parser.
vi.mock('@codemirror/language', async original => ({
    ...await original<object>(),
    syntaxTree: () => ({resolveInner: () => ({name: 'internal-link', parent: null})})
}));

it('gates ordinary wikilink status widgets on the live source marker, not the linked note or stale Properties cache', () => {
    const m = createMockApp(), file = m.addFile('Library/Movies/Title.md', ''),
        target = m.addFile('Target.md', '');
    const body = '\n\n[[Target]]', legacy = '---\nType: movie\n---' + body;
    const state = EditorState.create({doc: legacy, extensions: [
        editorInfoField.init(() => ({file, app: m.app} as unknown as MarkdownFileInfo)),
        editorLivePreviewField.init(() => true)
    ]});
    const view = {state, get visibleRanges() {return [{from: 0, to: this.state.doc.length}];}};
    const statusForPath = vi.fn((p: string) => p === target.path ? 'Queue' : null);
    const owner = new LinkDecorationsView(view as unknown as EditorView,
        {app: m.app, enabled: () => true, onIndexChanged: () => () => {}, statusForPath});
    try {
        expect(owner.decorations.size).toBe(1);
        const edit = (text: string) => {
            const old = view.state;
            view.state = old.update({changes:{from: 0, to: old.doc.length, insert: text}}).state;
            owner.update({state: view.state, startState: old, docChanged: true, transactions: []} as unknown as ViewUpdate);
        };
        edit(legacy.replace('Type: movie', 'Type: movie\n"indy\\u002dlayout": explicit'));
        expect(owner.decorations.size).toBe(0);
        edit('---\nType: movie\nindy-layout: [\n---' + body);
        expect(owner.decorations.size).toBe(0);
        edit('---\nType: movie\nindy-layout: explicit\nindy-layout: legacy\n---' + body);
        expect(owner.decorations.size).toBe(0);
        edit(legacy.replace('Type: movie', 'Type: project\nindy-layout: explicit'));
        expect(owner.decorations.size).toBe(1);
        edit(legacy);
        expect(owner.decorations.size).toBe(1);
    } finally {owner.destroy();}
});
