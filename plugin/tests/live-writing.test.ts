import {expect,it} from 'vitest';
import {EditorState} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {editorInfoField,editorLivePreviewField,type MarkdownFileInfo,type TFile} from 'obsidian';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {defaultTitleProfile} from '../src/media-customization';
import {insertTitleWriting} from '../src/movie-custom-document';
import {movieWritingSlot} from '../src/movie-writing-marker';
import {bindWidgetSettings,setWidgetPreference,type WidgetSettings} from '../src/widget-settings';
import {summaryThreshold} from '../src/title-widget-display';
import {ledeLines,liveWidgets,summaryLines,type LiveWidgetDeps} from '../src/live-widgets';

installObsidianDom();
const plot = '> [!summary]\n> A real plot.';
const question = 'Why ' + 'did the ferry leave so early '.repeat(12) + '?';
const writing = 'First paragraph.\n\nSummary:: ' + question;
function source(kind: 'movie'|'tv-episode') {
    const type = kind === 'movie' ? kind : 'tv-episode\nSeason: 1\nEpisode: 2\nCode: S01E02';
    const note = '---\nType: '+type+'\nTitle: Harbor\n---\n'+plot+'\n\n## Review\n\nReview text.';
    return insertTitleWriting({...defaultTitleProfile(kind),template:writing,after:'summary'},note);
}

function decorations(text: string, kind: string, selected = false) {
    const h = createMockApp();
    const file = h.addFile((selected ? 'Picked/' : 'Library/')+'Harbor.md',text) as unknown as TFile;
    const prefs: WidgetSettings = {};
    setWidgetPreference(prefs,'all','summary.length','short');
    const release = bindWidgetSettings(h.app,{read:()=>prefs,revision:()=>JSON.stringify(prefs)});
    try {
        expect(summaryThreshold(h.app,kind)).toBe(250);
        const deps = {app:h.app,enabled:()=>true,kindOf:()=>kind,tv:()=>null,admitted:()=>true,scopedTvKind:()=>kind};
        const state = EditorState.create({doc:text,extensions:[editorLivePreviewField.init(()=>true),
            editorInfoField.init(()=>({file}) as MarkdownFileInfo),liveWidgets(deps as unknown as LiveWidgetDeps)]});
        const ranges: {from:number;to:number;cls?:string}[] = [];
        for (const set of state.facet(EditorView.decorations)) if (typeof set !== 'function') {
            set.between(0,text.length,(from,to,d)=>{ranges.push({from,to,cls:d.spec.class});});
        }
        return ranges;
    } finally {release();}
}

it.each(['movie','tv-episode'] as const)('keeps %s writing after Summary native before Review, including manual edits',kind=>{
    const original = source(kind);
    for (const text of [original, original.replace('First paragraph.', 'My edited paragraph.')]) {
        const start = text.indexOf('<!-- folio-slot:'+movieWritingSlot);
        const end = text.indexOf('## Review');
        expect(start).toBeGreaterThan(text.indexOf(plot));
        expect(text.indexOf('Summary:: '+question)).toBeGreaterThan(start);
        expect(text.indexOf(question)).toBeLessThan(end);
        const ranges = decorations(text,kind);
        expect(ranges.filter(r=>r.from<end && r.to>=start)).toEqual([]);
        expect(ranges.some(r=>r.from<=text.indexOf(plot) && r.to>text.indexOf(plot))).toBe(false);
        expect(ledeLines(text)).toEqual([]);
        expect(summaryLines(text)).toBeNull();
        const plain = text.replace(plot,'A real plot.');
        expect(summaryLines(plain)?.lines).toEqual([plain.indexOf('A real plot.')]);
        expect(decorations(plain,kind).filter(r=>r.cls?.includes('library-lp-summary')).map(r=>r.from)).toEqual([plain.indexOf('A real plot.')]);
    }
});

it.each([false,true])('keeps an authored placeholder callout visible inside edited episode writing (selected folder %s)',selected=>{
    const ordinary = source('tv-episode').replace(plot,'> [!summary]\n> None');
    expect(decorations(ordinary,'tv-episode',selected).some(r=>ordinary.slice(r.from,r.to)==='> [!summary]\n> None')).toBe(true);
    const text = source('tv-episode').replace(plot,'').replace('First paragraph.','> [!summary]\n> None');
    const start = text.indexOf('> [!summary]');
    expect(decorations(text,'tv-episode',selected).filter(r=>r.from<=start && r.to>start)).toEqual([]);
});
