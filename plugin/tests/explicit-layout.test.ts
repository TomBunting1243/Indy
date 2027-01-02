import {expect, it} from 'vitest';
import {explicitLayoutEditorField, explicitLayoutFields, explicitLayoutInEditor, explicitLayoutSection, explicitLayoutSource} from '../src/explicit-layout';
import {liveBlocks} from '../src/live-widgets';

it.each(['movie', 'book', 'game', 'video game', 'TV', 'tv-show', 'tv-season', 'tv-episode'])('accepts the exact property on a declared %s', Type => {
    expect(explicitLayoutFields({Type, 'indy-layout': 'explicit'})).toBe(true);
    expect(explicitLayoutSource('---\nType: ' + Type + '\nindy-layout: explicit\n---\n')).toBe(true);
});

it.each([
    {Type: 'movie'}, {Type: 'movie', 'Indy-layout': 'explicit'},
    {Type: 'movie', 'indy-layout': 'Explicit'}, {Type: 'movie', 'indy-layout': ' explicit '},
    {Type: 'movie', 'indy-layout': ['explicit']}, {Type: 'movie', type: 'book', 'indy-layout': 'explicit'},
    {'indy-layout': 'explicit'}, {Type: 'journal', 'indy-layout': 'explicit'},
    {Type: 'playlist', 'indy-layout': 'explicit'}, {Type: 'article', 'indy-layout': 'explicit'}
])('leaves non-opted-in or unsupported properties untouched (%j)', fm => {
    expect(explicitLayoutFields(fm)).toBe(false);
});

it('reads top-level YAML only, preserving ordinary text, quoted values and BOM/CRLF behavior', () => {
    const yaml = '---\nType: movie\nindy-layout: "explicit"\n---\n';
    expect(explicitLayoutSource('\uFEFF' + yaml.replace(/\n/gu, '\r\n'))).toBe(true);
    expect(explicitLayoutSource('---\nType: movie\n# indy-layout: explicit\n---\nindy-layout: explicit\n')).toBe(false);
    expect(explicitLayoutSource('---\nType: movie\nother:\n  indy-layout: explicit\n---\n')).toBe(false);
    expect(explicitLayoutSource('Example\n' + yaml)).toBe(false);
    expect(explicitLayoutSource('---\nType: movie\nindy-layout: explicit\n')).toBe(false);
});


// Mirror the signed-host 1.16.2 public parseYaml diagnostic input matrix. Unit tests use
// the project's YAML-backed Obsidian mock; direct native evidence remains a separate gate.
const HOST_LAYOUT_YAML = {
    exact:'Type: movie\nindy-layout: explicit',
    quotedBOM:'\uFEFFType: "movie"\n"indy-layout": "explicit"',
    duplicateLastLegacy:'Type: movie\nindy-layout: explicit\nindy-layout: legacy',
    duplicateLastExplicit:'Type: movie\nindy-layout: legacy\nindy-layout: explicit',
    duplicateIdentical:'Type: movie\nindy-layout: explicit\nindy-layout: explicit',
    escapedDuplicate:'Type: movie\n"indy\\u002dlayout": legacy\nindy-layout: explicit',
    escaped:'Type: movie\n"indy\\u002dlayout": "\\u0065xplicit"',
    malformed:'Type: movie\nindy-layout: [',
    badQuote:'Type: movie\nindy-layout: "explicit',
    incompleteYaml:'Type: movie\nindy-layout:',
    remove:'Type: movie',
    lookalike:'Type: movie\nIndy-layout: explicit',
    unsupported:'Type: project\nindy-layout: explicit',
    duplicateType:'Type: movie\nType: book\nindy-layout: explicit',
    identicalType:'Type: movie\nType: movie\nindy-layout: explicit',
    conflictingType:'Type: movie\ntype: book\nindy-layout: explicit',
    topDuplicateOther:'Type: movie\nindy-layout: explicit\nfoo: 1\nfoo: 2',
    nestedDuplicate:'Type: movie\nindy-layout: explicit\nother:\n  key: first\n  key: second',
    flow:'{Type: movie, "indy\\u002dlayout": explicit}',
    flowDuplicate:'{Type: movie, indy-layout: explicit, "indy\\u002dlayout": legacy}',
    explicitKey:'Type: movie\n? "indy\\u002dlayout"\n: explicit',
    complexKey:'Type: movie\nindy-layout: explicit\n? [a,b]\n: value',
    complexMarker:'Type: movie\n? [indy-layout]\n: explicit',
    anchorMerge:'defaults: &d {Type: movie, indy-layout: explicit}\n<<: *d',
    aliasKey:'Type: movie\nproperty: &key indy-layout\n? *key\n: explicit',
    empty:'',
};
const layoutNote = (yaml: string) => '---\n' + yaml + '\n---\n\n# Ordinary Markdown\n';

it.each([
    ['exact', true, true],
    ['quotedBOM', true, true],
    ['escaped', true, true],
    ['flow', true, true],
    ['explicitKey', true, true],
    ['complexKey', true, true],
    ['aliasKey', true, true],
    ['duplicateLastLegacy', false, true],
    ['duplicateLastExplicit', false, true],
    ['duplicateIdentical', false, true],
    ['escapedDuplicate', false, true],
    ['malformed', false, true],
    ['badQuote', false, true],
    ['incompleteYaml', false, true],
    ['duplicateType', false, true],
    ['identicalType', false, true],
    ['conflictingType', false, true],
    ['topDuplicateOther', false, true],
    ['nestedDuplicate', false, true],
    ['flowDuplicate', false, true],
    ['remove', false, false],
    ['lookalike', false, false],
    ['unsupported', false, false],
    ['complexMarker', false, false],
    ['anchorMerge', false, false],
    ['empty', false, false],
    ['explicit null', false, true], ['definite legacy', false, false]
] as const)('uses the host-parsed mapping: %s (with prior explicit state)', (sample, withoutPrior, withPrior) => {
    const yaml = sample === 'explicit null' ? 'Type: movie\nindy-layout: null'
        : sample === 'definite legacy' ? 'Type: movie\nindy-layout: legacy' : HOST_LAYOUT_YAML[sample];
    expect(explicitLayoutSource(layoutNote(yaml))).toBe(withoutPrior);
    expect(explicitLayoutSource(layoutNote(yaml), true)).toBe(withPrior);
});

it.each(['', '~', 'Null', 'NULL'])('does not revoke confirmed layout on an ambiguous null value (%s)', ending => {
    const text = layoutNote('Type: movie\nindy-layout: ' + ending);
    expect(explicitLayoutSource(text)).toBe(false);
    expect(explicitLayoutSource(text, true)).toBe(true);
});

it('does not synthesize any ranges from authored headings or tables in explicit mode', () => {
    const text = '---\nType: movie\nSummary: My plot\n---\n\n## Details\n\n| Field | Value |\n| --- | --- |\n| Year | 2020 |\n';
    expect(liveBlocks(text, 'movie').length).toBeGreaterThan(0);
    expect(liveBlocks(text.replace('Type: movie', 'Type: movie\nindy-layout: explicit'), 'movie')).toEqual([]);
});

it('matches the parsed escaped key and value consistently without accepting lookalikes or duplicate declarations', () => {
    const escaped = '---\nType: movie\n"indy\\u002dlayout": "\\u0065xplicit"\n---\n';
    expect(explicitLayoutSource(escaped)).toBe(true);
    expect(explicitLayoutSource(escaped.replace('\\u002d', '\\u2013'))).toBe(false);
    expect(explicitLayoutSource('---\nType: movie\nindy-layout: explicit\nindy-layout: legacy\n---\n')).toBe(false);
    expect(explicitLayoutSource('---\nType: movie\nIndy-layout: explicit\n---\n')).toBe(false);
    expect(explicitLayoutFields({Type: 'movie', 'indy-layout': 'legacy', 'Indy-layout': 'explicit'})).toBe(false);
});

import {MarkdownView, type MarkdownPostProcessorContext, type WorkspaceLeaf} from 'obsidian';
import {createMockApp} from './obsidian-mock';

it('uses the loaded Reading owner when a section retains pre-transition frontmatter, in both directions', () => {
    const m = createMockApp(), file = m.addFile('Library/Movies/Title.md',''), other = m.addFile('Other.md', '');
    const legacy = '---\nType: movie\n---\n\n## Details\nNative.';
    const marked = legacy.replace('Type: movie', 'Type: movie\nindy-layout: explicit');
    const containerEl = document.body.appendChild(document.createElement('div')), el = containerEl.appendChild(document.createElement('div'));
    let current = legacy, retained = marked;
    const ctx = {sourcePath: file.path, frontmatter: {'indy-layout':'explicit', Type:'movie'}, getSectionInfo: () => ({text: retained}), containerEl} as unknown as MarkdownPostProcessorContext;
    const view = Object.assign(new MarkdownView({} as WorkspaceLeaf), {file, containerEl, getMode: () => 'preview', getViewData: () => current});
    const otherView = Object.assign(new MarkdownView({} as WorkspaceLeaf), {file: other, containerEl: document.createElement('div'), getMode: () => 'preview', getViewData: () => marked});
    Object.assign(m.raw.workspace, {getLeavesOfType: () => [{view}, {view:otherView}]});
    try {
        expect(explicitLayoutSection(m.app, el, ctx)).toBe(false);
        expect(explicitLayoutSection(m.app, document.createElement('div'), {...ctx, containerEl: undefined} as MarkdownPostProcessorContext)).toBe(true);
        current = marked; retained = legacy;
        expect(explicitLayoutSection(m.app, el, ctx)).toBe(true);
        expect(explicitLayoutSection(m.app, document.createElement('div'), {...ctx, containerEl: undefined} as MarkdownPostProcessorContext)).toBe(true);
        const conflict = Object.assign(new MarkdownView({} as WorkspaceLeaf), {file, containerEl: document.createElement('div'), getMode: () => 'preview', getViewData: () => legacy});
        Object.assign(m.raw.workspace, {getLeavesOfType: () => [{view:conflict}, {view}, {view:otherView}]});
        expect(explicitLayoutSection(m.app, el, ctx)).toBe(true);
        // An unowned conflicting or mismatched snapshot must not acquire implicit widgets.
        expect(explicitLayoutSection(m.app, document.createElement('div'), {...ctx, containerEl: undefined} as MarkdownPostProcessorContext)).toBe(true);
        Object.assign(m.raw.workspace, {getLeavesOfType: () => [{view}]});
        current = legacy + ' New body'; retained = marked;
        expect(explicitLayoutSection(m.app, document.createElement('div'), {...ctx,containerEl:undefined} as MarkdownPostProcessorContext)).toBe(true);
        current = marked + ' New body'; retained = legacy;
        expect(explicitLayoutSection(m.app, document.createElement('div'), {...ctx,containerEl:undefined} as MarkdownPostProcessorContext)).toBe(true);
        expect(explicitLayoutSection(m.app, document.createElement('div'), {...ctx,containerEl:undefined,getSectionInfo:()=>({text:'A fragment'})} as unknown as MarkdownPostProcessorContext)).toBe(true);
    } finally {containerEl.remove();}
});

it('keeps previously explicit notes suppressed during malformed, duplicate or conflicting YAML, but accepts a valid removal', () => {
    for (const incomplete of ['---\nType: movie\nindy-layout:', '---\nType: movie\nindy-layout: [\n---\n', '---\nType: movie\nindy-layout: explicit\nindy-layout: legacy\n---\n', '---\nType: movie\n"indy\\u002dlayout": legacy\nindy-layout: explicit\n---\n']) {
        expect(explicitLayoutSource(incomplete, true)).toBe(true);
        expect(explicitLayoutSource(incomplete, false)).toBe(false);
    }
    expect(explicitLayoutSource('---\nType: movie\ntype: book\nindy-layout: explicit\n---\n', true)).toBe(true);
    expect(explicitLayoutSource('---\nType: movie\n---\n\nPlain body', true)).toBe(false);
    expect(explicitLayoutSource('---\nType: movie\nindy-layout: legacy\n---\n', true)).toBe(false);
});

import {EditorState} from '@codemirror/state';
import {editorInfoField, type MarkdownFileInfo} from 'obsidian';
it('retains the exact editor’s prior explicit state through a duplicate or incomplete edit after the cache disappears', () => {
    const m=createMockApp(),file=m.addFile('Library/Movies/A.md',''),other=m.addFile('Unrelated.md','');
    const marker='---\nType: movie\nindy-layout: explicit\n---\n',bad='---\nType: movie\nindy-layout: explicit\nindy-layout: legacy\n---\n';
    const extensions=(target: typeof file)=>[editorInfoField.init(()=>({file:target,app:m.app} as unknown as MarkdownFileInfo)),explicitLayoutEditorField];
    let state=EditorState.create({doc:marker,extensions:extensions(file)});
    const replace=(text:string)=>{state=state.update({changes:{from:0,to:state.doc.length,insert:text}}).state;};
    expect(explicitLayoutInEditor(state,m.app)).toBe(true);
    replace(bad);
    expect(explicitLayoutInEditor(state,m.app)).toBe(true);
    replace('---\nType: movie\nindy-layout:\n---\n');
    expect(explicitLayoutInEditor(state,m.app)).toBe(true);
    replace('---\nType: movie\nindy-layout: [');
    expect(explicitLayoutInEditor(state,m.app)).toBe(true);
    replace('---\nType: movie\n---\n');
    expect(explicitLayoutInEditor(state,m.app)).toBe(false);
    const unrelated=EditorState.create({doc:bad,extensions:extensions(other)});
    expect(explicitLayoutInEditor(unrelated,m.app)).toBe(false);
});
