import {EditorState,StateEffect} from '@codemirror/state';
import {EditorView} from '@codemirror/view';
import {editorInfoField,editorLivePreviewField,type MarkdownFileInfo,type TFile} from 'obsidian';
import {afterEach,expect,it} from 'vitest';
import {liveSlotMarkers} from '../src/live-slot-markers';
import {compileMovieCustomization} from '../src/movie-custom-document';
import {defaultMovieCustomization} from '../src/movie-customization';
import {createMockApp} from './obsidian-mock';

const sample = '---\nType: movie\nTitle: The Night Crossing\n---\n> [!quick-note] Quick note\n';
const template = '## Friday night\n\nWho picked {{ title }}?\nWatched with Sam.\n';
const draft = (plain:boolean) => compileMovieCustomization({...defaultMovieCustomization(),template},sample,undefined,plain);
const note = draft(true);
const stamp = note.match(/<!-- library-movie-writing:v1:[a-f0-9]{16} -->/u)![0];
const marker = 'library-movie-writing:';
const cleanup:EditorView[] = [];
afterEach(()=>{for (const view of cleanup.splice(0)) view.destroy(); document.body.replaceChildren();});

function open(text:string,live = true,kind = 'movie') {
    const m = createMockApp(), file = m.addFile('Cinema/Friday.md',text) as unknown as TFile;
    const refresh = StateEffect.define<null>();
    const state = EditorState.create({doc:text,extensions:[
        editorInfoField.init(()=>({file,app:m.app}) as MarkdownFileInfo),
        editorLivePreviewField.init(()=>live),
        liveSlotMarkers(refresh,()=>kind,()=>false),
    ]});
    const view = new EditorView({parent:document.body,state});
    cleanup.push(view);
    return {view,m,visible:()=>view.contentDOM.textContent};
}

it.each([true,false])('hides only the recognized stamp in Live Preview and exposes it on selection, plain=%s',plain=>{
    const source = draft(plain)+'\n<!-- my own comment -->\n';
    const {view,m,visible} = open(source);
    expect(visible()).toContain('Watched with Sam.');
    expect(visible()).toContain('<!-- my own comment -->');
    expect(visible()).not.toContain(marker);
    expect(visible()).not.toContain('folio-slot:');
    const at = source.indexOf(stamp);
    view.dispatch({selection:{anchor:at+8}});
    expect(visible()).toContain(stamp);
    view.dispatch({selection:{anchor:at-1,head:at+stamp.length+1}});
    expect(visible()).toContain(stamp);
    view.dispatch({selection:{anchor:0}});
    expect(visible()).not.toContain(marker);
    expect(view.state.doc.toString()).toBe(source);
    expect(m.writes).toEqual([]);
});

it('keeps a well-formed receipt hidden while typing personal prose, leaving raw Source intact',()=>{
    const {view,visible} = open(note);
    const at = note.indexOf('Sam.')+4;
    view.dispatch({changes:{from:at,insert:' I picked it.'},selection:{anchor:at+13}});
    expect(visible()).toContain('Sam. I picked it.');
    expect(visible()).not.toContain(marker);
    const edited = view.state.doc.toString();
    expect(edited).toBe(note.replace('Sam.','Sam. I picked it.'));
    const raw = open(edited,false);
    expect(raw.visible()).toContain(stamp);
    expect(raw.visible()).toContain('folio-slot:');
    expect(raw.view.state.doc.toString()).toBe(edited);
});

it.each([
    note.replace('writing:v1:', 'writing:v2:'),
    note.replace(stamp,stamp.replace(/[0-9a-f]{16}/u,'short')),
    note.replace(stamp,stamp+' Private.'),
    note.replace(stamp,'See '+stamp),
    note.replace(stamp,stamp+'\n\nNot the last line.'),
    note.replace(stamp,stamp+'\n\n'+stamp),
    note.replaceAll('writing-f1daba90','writing-11111111'),
    note.replace('<!-- /folio-slot:','<!-- /folio-slot:other-'),
    sample+'\n'+stamp+'\n',
    sample+'\n```text\n'+note.slice(sample.length)+'```\n',
    note.replace('Type: movie','Type: book'),
    note.replace('Type: movie','Type: movie\njack_preview_of: example'),
])('leaves malformed, misplaced and unrelated comments visible (%#)',source=>{
    expect(open(source).visible()).toContain(marker);
});

it.each([
    ['book','book'],['game','game'],['tv-show','tv\nSeries: true'],
    ['tv-season','tv-season\nShow: Example\nSeason: 1'],['tv-episode','tv-episode\nCode: S01E02'],
])('hides the shared v1 stamp on an admitted %s and preserves its Markdown', (kind,identity)=>{
    const source = note.replace('Type: movie','Type: '+identity);
    const {view,visible,m} = open(source,true,kind);
    expect(visible()).not.toContain(stamp);
    expect(visible()).toContain('Watched with Sam.');
    expect(view.state.doc.toString()).toBe(source);
    expect(m.writes).toEqual([]);
});
