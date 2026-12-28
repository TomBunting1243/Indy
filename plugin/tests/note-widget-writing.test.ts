import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {Component,type MarkdownPostProcessorContext} from 'obsidian';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {noteWidgets,type NoteWidgetDeps} from '../src/note-widgets';
import {documentSlot} from '../src/document-layout';
import {movieWritingSlot,movieWritingStamp} from '../src/movie-writing-marker';
import {bindWidgetSettings} from '../src/widget-settings';

const {wiki,chart}=vi.hoisted(()=>({wiki:vi.fn(),chart:vi.fn(async()=>false)}));
vi.mock('../src/title-wikipedia-row',async original=>({...await original<object>(),mountTitleWikipedia:wiki}));
vi.mock('../src/chart-card',async original=>({...await original<object>(),mountChartCard:chart}));

const owners:Component[]=[];
beforeEach(()=>{installObsidianDom();vi.clearAllMocks();});
afterEach(()=>{for(const owner of owners.splice(0))owner.unload();document.body.empty();});

function mount(kind:string, content:string, selected=false, stamped=true) {
    const h=createMockApp(),owner=new Component();owner.load();owners.push(owner);
    const fm={Type:kind,Rating:'B'};
    // Preserve an intact marker around a hand edit whose checksum no longer matches.
    const slot=stamped?documentSlot(movieWritingSlot,content+'\n\n'+movieWritingStamp+'0000000000000000 -->')
        :documentSlot('writing-8ea463a2-447e-4566-be98-0525ef60a90d',content);
    const text=['---','Type: '+kind,'Title: Island','---','',slot,'',content,''].join('\n');
    const file=h.addFile((selected?'Picked/':'Library/')+'Island.md',text);
    Object.assign(h.raw.metadataCache,{getFileCache:()=>({frontmatter:fm}),on:()=>({dispose(){}})});
    owner.register(bindWidgetSettings(h.app,{read:()=>({all:{'quick-note.excerpt':'120'}}),revision:()=>''}));
    const listenedReady=vi.fn(async()=>null);
    const deps={app:h.app,kindOf:()=>kind,admitted:()=>true,admitBook:()=>kind==='book',isMobile:()=>false,
        chart:{},listenedReady,titleWikipedia:{kindOf:()=>kind}};
    const process=noteWidgets(deps as unknown as NoteWidgetDeps);
    const draw=(line:string,inside:boolean)=>{
        const lines=text.split('\n'),index=inside?lines.indexOf(line):lines.lastIndexOf(line);
        expect(index).toBeGreaterThan(0);
        const el=document.body.createDiv();
        const original=line.startsWith('## ')?el.createEl('h2',{text:line.slice(3)}):el.createEl('p',{text:line});
        const before=el.outerHTML;
        const ctx={sourcePath:file.path,docId:file.path,frontmatter:fm,addChild:child=>owner.addChild(child),
            getSectionInfo:()=>({text,lineStart:index,lineEnd:index})} as MarkdownPostProcessorContext;
        process(el,ctx);
        return {el,untouched:()=>{
            expect(el.outerHTML).toBe(before);
            expect(el.firstElementChild).toBe(original);
            expect(h.writes).toEqual([]);
        }};
    };
    return {draw,listenedReady};
}

it.each([['movie',false],['book',true],['tv-episode',false]] as const)('keeps a personal %s Review heading native while mounting the real review', (kind,selected)=>{
    const {draw}=mount(kind,'## Review\n\nMy paragraph.',selected);
    draw('## Review',true).untouched();
    expect(draw('## Review',false).el.querySelector('.library-review-host')).not.toBeNull();
});

it('keeps a TV Credits heading out of Wikipedia placement in literal writing',()=>{
    const {draw}=mount('tv-show','## Credits\n\nMy source list.',false,false);
    draw('## Credits',true).untouched();
    expect(wiki).not.toHaveBeenCalled();
    draw('## Credits',false);
    expect(wiki).toHaveBeenCalledTimes(1);
});

it('does not insert or start a chart inside an edited Box Office section',()=>{
    const {draw}=mount('movie','## Box Office\n\nOpening night.');
    draw('## Box Office',true).untouched();
    expect(chart).not.toHaveBeenCalled();
    draw('## Box Office',false);
    expect(chart).toHaveBeenCalledTimes(1);
});

it('skips even the pre-readiness Supporting Material insertion',()=>{
    const {draw,listenedReady}=mount('game','## Supporting Material\n\nAn interview.');
    draw('## Supporting Material',true).untouched();
    expect(listenedReady).not.toHaveBeenCalled();
    draw('## Supporting Material',false);
    expect(listenedReady).toHaveBeenCalledTimes(1);
});

it.each([false,true])('preserves private Quick note heading and paragraph, selected folder %s',selected=>{
    const {draw}=mount('movie','## Quick note\n\nPrivate words.',selected);
    for(const line of ['## Quick note','Private words.']) draw(line,true).untouched();
    expect(draw('## Quick note',false).el.querySelector('.library-quick-note-host')).not.toBeNull();
    expect(draw('Private words.',false).el.hasClass('library-quick-note-original')).toBe(true);
});
