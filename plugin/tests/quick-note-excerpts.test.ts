import {afterEach,expect,it,vi} from 'vitest';
import {EditorState,type TransactionSpec} from '@codemirror/state';
import {EditorView,type WidgetType} from '@codemirror/view';
import {Component,editorInfoField,editorLivePreviewField,MarkdownRenderer,type MarkdownFileInfo,type MarkdownPostProcessorContext,type TFile} from 'obsidian';
import {createMockApp,installObsidianDom} from './obsidian-mock';
import {liveWidgets,refreshLiveEditor,type LiveWidgetDeps} from '../src/live-widgets';
import {pageRhythm} from '../src/page-rhythm';
import {noteWidgets,type NoteWidgetDeps} from '../src/note-widgets';
import {bindWidgetSettings,setWidgetPreference,type WidgetSettings} from '../src/widget-settings';
import {nativeQuickNote,quickNoteBody} from '../src/quick-note-callout';
import {mediaBlocks} from '../src/media-add-writer-core';
import {compileTitleCustomization} from '../src/movie-custom-document';
import {defaultTitleProfile} from '../src/media-customization';

installObsidianDom();
const words='a'.repeat(119)+'🌱'+'b'.repeat(179)+'🤿'+' end';
const quoted='> [!quick-note] Quick note\n> '+words;
const header='---\nType: book\nTitle: Bay\n---\n';
const clean:Array<()=>void>=[];
afterEach(()=>{while(clean.length)clean.pop()!();vi.restoreAllMocks();document.body.replaceChildren();});

function callout(root:HTMLElement) {
 const box=root.createDiv({cls:'callout'});box.dataset.callout='quick-note';
 const title=box.createDiv({cls:'callout-title',text:'Quick note'});
 const content=box.createDiv({cls:'callout-content'});
 const link=content.createEl('a',{text:words,href:'https://example.invalid'});
 const tail=content.createEl('br');
 return {box,title,content,link,tail};
}
function fixture(kind='book',selected=false,source=header+quoted+'\n\n## Notes\nAfter') {
 const h=createMockApp(),file=h.addFile((selected?'Picked/':'Library/Books/')+'Bay.md',source) as unknown as TFile;
 Object.assign(h.raw.metadataCache,{on:()=>({dispose:vi.fn()})});
 const prefs:WidgetSettings={};
 clean.push(bindWidgetSettings(h.app,{read:()=>prefs,revision:()=>JSON.stringify(prefs)}));
 const fm={Type:kind};h.raw.metadataCache.getFileCache=()=>({frontmatter:fm});
 let plain=false,allowed=true;
 const deps={app:h.app,enabled:()=>true,kindOf:()=>kind,tv:()=>null,plainMarkdown:()=>plain,admitted:()=>allowed,
  height:()=>0,remember:vi.fn()};
 const owner=new Component();owner.load();clean.push(()=>owner.unload());
 const root=document.body.createDiv();
 const ctx={docId:file.path,sourcePath:file.path,frontmatter:fm,addChild:child=>owner.addChild(child),
  getSectionInfo:()=>({text:source,lineStart:4,lineEnd:5})} as MarkdownPostProcessorContext;
 const choose=(value:string)=>setWidgetPreference(prefs,'all','quick-note.excerpt',value);
 return {h,file,deps,root,owner,ctx,choose,plain:()=>{plain=true;},deny:()=>{allowed=false;},source};
}
it.each(['movie','book','game','tv-show','tv-season','tv-episode'])('preserves original %s callout nodes across settings, withdrawal and disposal',kind=>{
 const f=fixture(kind,kind!=='book'), draw=pageRhythm(f.deps), {box,content,title,link,tail}=callout(f.root);
 const render=()=>draw(f.root,f.ctx);
 render();expect(content.firstChild).toBe(link);
 for(const value of ['120','300']){
  f.choose(value);render();
  const summary=content.querySelector('summary')!;
  expect(summary.textContent).toBe('Full quick note · '+Array.from(words).slice(0,+value).join('')+'…');
  expect(summary.querySelector('a')).toBeNull();
  expect(box.firstChild).toBe(title);expect(content.querySelector('details a')).toBe(link);
  summary.click();expect(content.querySelector('details')!.open).toBe(true);
 }
 f.choose('all');render();expect([...content.childNodes]).toEqual([link,tail]);
 f.choose('120');render();f.owner.unload();expect([...content.childNodes]).toEqual([link,tail]);
 expect(f.h.writes).toEqual([]);
});
it('restores on Plain, and excludes nested rendered blocks',()=>{
 const f=fixture(),draw=pageRhythm(f.deps),{content,link}=callout(f.root);f.choose('120');
 const nested=content.createDiv({cls:'callout'});draw(f.root,f.ctx);expect(content.firstChild).toBe(link);
 nested.remove();draw(f.root,f.ctx);expect(content.querySelector('details')).toBeTruthy();
 f.plain();draw(f.root,f.ctx);expect(content.firstChild).toBe(link);
});
it('rejects empty, hidden, nested, duplicate, private and ambiguous locations, including property conflicts',()=>{
 const privateNote=compileTitleCustomization({...defaultTitleProfile('book'),template:'Private.'},header+'## Notes\nKeep.',undefined,true).replace('Private.',quoted);
 for(const source of ['- Item\n\n  '+quoted.replace('\n','\n  '), quoted.replace('note]','note]-'),privateNote,quoted.replace(words,''),quoted.replace('note]','note|folio-hidden]'),'> '+quoted,quoted+'\n> > [!note] nested',quoted+'\n\n'+quoted,
  '~~~md\n'+quoted+'\n~~~',quoted+'\n\n## Quick note\nsecond',header.replace('Type:', 'Quick Note: older\nType:')+quoted,quoted+'\nlazy continuation']){
  expect(nativeQuickNote(source)).toBeUndefined();
 }
 expect(quickNoteBody((header.replace('Type:', 'Quick Note: older\nType:')+'## Quick note\n'+words).split('\n'),4)).toBeNull();
});
function live(f:ReturnType<typeof fixture>,preview=true){
 let state=EditorState.create({doc:f.source,extensions:[editorLivePreviewField.init(()=>preview),editorInfoField.init(()=>({file:f.file}) as MarkdownFileInfo),liveWidgets(f.deps as unknown as LiveWidgetDeps)]});
 const read=()=>{
  const widgets:{from:number;to:number;widget:WidgetType}[]=[];
  for(const set of state.facet(EditorView.decorations)) if(typeof set!=='function')set.between(0,state.doc.length,(from,to,d)=>{
   if(d.spec.widget&&from<to)widgets.push({from,to,widget:d.spec.widget});
  });
  return widgets;
 };
 const view={dom:f.root,get state(){return state;},dispatch:(spec:TransactionSpec)=>{state=state.update(spec).state;}} as unknown as EditorView;
 return {view,read,refresh:()=>{refreshLiveEditor(view);return read();}};
}
it.each([false,true])('uses exact Add quotation once, responds on unchanged text and releases selected source (selected %s)',async selected=>{
 const f=fixture('book',selected,header+mediaBlocks('book',[],'','',{quickNote:words})+'\n\n## Notes\nAfter');
 const {view,read,refresh}=live(f);expect(read()).toHaveLength(0);
 const render=vi.spyOn(MarkdownRenderer,'render').mockImplementation(async(_app,_source,root)=>{callout(root);});
 f.choose('120');const [item]=refresh();
 expect(view.state.sliceDoc(item.from,item.to)).toBe(quoted);
 const dom=item.widget.toDOM(view);f.root.append(dom);await Promise.resolve();
 expect(render).toHaveBeenCalledTimes(1);expect(render.mock.calls[0][1]).toBe(quoted);
 expect(dom.querySelector('details a')?.textContent).toBe(words);
 expect(dom.querySelector('details .library-live-edit')).toBeNull();
 expect(dom.querySelector('.library-live-edit')).toBeTruthy();
 item.widget.destroy(dom);
 f.choose('300');expect(refresh()[0].widget.eq(item.widget)).toBe(false);
 f.choose('all');expect(refresh()).toHaveLength(0);
 f.choose('120');expect(refresh()).toHaveLength(1);
 view.dispatch({selection:{anchor:item.from+1}});expect(read()).toHaveLength(0);
 view.dispatch({changes:{from:item.to,insert:'!'}});expect(read()).toHaveLength(0);
 view.dispatch({selection:{anchor:0}});expect(read()[0].to).toBe(item.to+1);
 expect(live(f,false).read()).toHaveLength(0);
 f.plain();expect(refresh()).toHaveLength(0);expect(f.h.writes).toEqual([]);
});
it('limits selected legacy H2 to Quick note and leaves unrelated sections native',async()=>{
 const f=fixture('game',true,header.replace('book','game')+'## Quick note\n\n'+words+'\n\n## Credits\n### Developers\n- Studio');
 f.choose('120');
 const heading=f.root.createEl('h2',{text:'Quick note'});
 vi.spyOn(MarkdownRenderer,'render').mockImplementation(async(_app,_source,root)=>{callout(root);});
 const draw=noteWidgets(f.deps as unknown as NoteWidgetDeps);
 draw(f.root,f.ctx);
 await vi.waitFor(()=>expect(heading.nextElementSibling?.querySelector('details a')).toBeTruthy());
 f.choose('all');draw(f.root,f.ctx);expect(heading.nextElementSibling).toBeNull();
 f.choose('120');draw(f.root,f.ctx);
 await vi.waitFor(()=>expect(f.root.querySelectorAll('details a')).toHaveLength(1));
 const {read,refresh}=live(f);expect(read()).toHaveLength(1);
 f.deny();expect(refresh()).toHaveLength(0);
});
it('keeps the real Add callout when a private writing slot also mentions a Quick note',()=>{
 const sample=compileTitleCustomization({...defaultTitleProfile('book'),template:'Private.'},header+quoted+'\n\n## Notes\nKeep.',undefined,false).replace('Private.',quoted);
 const text=sample.replaceAll('\n','\r\n');
 const range=nativeQuickNote(text)!;
 expect(text.slice(range.from,range.to)).toBe(quoted.replaceAll('\n','\r\n'));
 expect(range.from).toBe(text.indexOf('> [!quick-note]'));
});
it('leaves a short selected callout native and rejects a withdrawn grant',()=>{
 const f=fixture('movie',true,header.replace('book','movie')+quoted.replace(words,'🌱'.repeat(120)));
 f.choose('120');expect(live(f).read()).toHaveLength(0);
 const long=fixture('movie',true,header.replace('book','movie')+quoted);
 long.choose('120');const {read,refresh}=live(long);
 expect(read()).toHaveLength(1);long.deny();expect(refresh()).toHaveLength(0);
});
