import {connectLibraryMotion} from '../src/motion-preference';
import {describe as describePreview} from '../vendor/add-media/add-details.js';
import {beforeEach,afterEach,describe,expect,it,vi} from 'vitest';
vi.mock('obsidian',()=>{
 class Scope {handlers:Array<(event:KeyboardEvent)=>unknown>=[];register(_mods:unknown,_key:unknown,fn:(event:KeyboardEvent)=>unknown){this.handlers.push(fn);}}
 class Modal {
  containerEl=document.createElement('div');modalEl=document.createElement('div');contentEl=document.createElement('div');shouldAnimateOpen=true;isAnimated=true;
  scope=new Scope();constructor(public app:unknown){this.modalEl.className='modal';this.contentEl.className='modal-content';this.modalEl.append(this.contentEl);this.containerEl.append(this.modalEl);const bg=document.createElement('div');bg.className='modal-bg';this.containerEl.append(bg);}
  open(){document.body.append(this.containerEl);this.onOpen();}close(){this.onClose();this.containerEl.remove();}onOpen(){}onClose(){}
 }
 class Suggest extends Modal {selectSuggestion(value:unknown,event:KeyboardEvent){this.close();this.onChooseSuggestion(value,event);}onChooseSuggestion(_v:unknown,_e:KeyboardEvent){}}
 return {Modal,Scope,SuggestModal:Suggest,FuzzySuggestModal:Suggest,Platform:{isMobile:true}};
});
import {MobileModal,MobileSuggestModal,mobileSheet} from '../src/mobile-sheet';
class Sheet extends MobileModal {closes=0;onClose(){this.closes++;this.close();}}
HTMLElement.prototype.createDiv=function(this:HTMLElement,o?:{cls?:string}){const d=document.createElement('div');d.className=o?.cls??'';this.append(d);return d;} as never;
let vv:EventTarget&{height:number;width:number;offsetTop:number;offsetLeft:number};
let preference:EventTarget&{matches:boolean};
let motions:Array<{finish:()=>void;cancel:ReturnType<typeof vi.fn>;options:KeyframeAnimationOptions;frames:Keyframe[]}>;
beforeEach(async()=>{
 const {installObsidianDom}=await vi.importActual<typeof import('./obsidian-mock')>('./obsidian-mock');
 installObsidianDom();
 document.body.innerHTML='';document.body.className='is-mobile';
 vv=Object.assign(new EventTarget(),{height:600,width:320,offsetTop:20,offsetLeft:0});
 Object.defineProperty(window,'visualViewport',{configurable:true,value:vv});
 preference=Object.assign(new EventTarget(),{matches:false});vi.stubGlobal('matchMedia',()=>preference);
 Object.defineProperty(HTMLElement.prototype,'animate',{configurable:true,writable:true,value:()=>undefined});
 motions=[];vi.spyOn(HTMLElement.prototype,'animate').mockImplementation(function(frames,options){
  let finish!:()=>void;const finished=new Promise<void>(done=>{finish=done;});const cancel=vi.fn(finish);motions.push({finish,cancel,frames:frames as Keyframe[],options:options as KeyframeAnimationOptions});return {finished,cancel} as unknown as Animation;
 });
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
const flush=async()=>{for(let n=0;n<8;n++)await Promise.resolve();};
describe('owned native mobile sheet lifecycle',()=>{
 it.each(['Quick note','Review'])('keeps a visible %s end caret in view across a settled keyboard shrink',async label=>{
  preference.matches=true;
  const sheet=new Sheet({} as never),body=sheet.contentEl,quick=label==='Quick note';
  sheet.modalEl.classList.add('library-finish-modal',quick?'library-quick-note-modal':'library-tv-native');
  body.classList.add('library-finish');
  body.style.overflowY=quick?'hidden':'auto';
  const area=document.createElement('textarea');
  if(quick)area.className='library-quick-note-input';
  area.setAttribute('aria-label',label);
  (quick?body:body.createDiv({cls:'library-finish-group is-review'})).append(area);
  let height=160;
  vi.spyOn(body,'getBoundingClientRect').mockReturnValue(new DOMRect(59,60,734,200));
  vi.spyOn(area,'getBoundingClientRect').mockImplementation(()=>new DOMRect(75,68,702,height));
  Object.defineProperties(area,{clientHeight:{get:()=>height},clientWidth:{value:560},scrollHeight:{get:()=>Math.max(height,quick?88:112)}});
  const callbacks=new Map<Element,()=>void>();
  vi.stubGlobal('ResizeObserver',class{
   constructor(readonly cb:()=>void){}
   observe(el:Element){callbacks.set(el,this.cb);}
   disconnect(){for(const [el,cb] of callbacks)if(cb===this.cb)callbacks.delete(el);}
  });
  const resize=async(size:number)=>{
   height=size;callbacks.get(area)!();
   await new Promise<void>(resolve=>window.requestAnimationFrame(()=>resolve()));
  };
  const compact=quick?44:64;
  area.value='Several lines of draft text';area.setSelectionRange(area.value.length,area.value.length);
  sheet.open();area.focus();
  try{
   await resize(compact+21);
   await resize(compact);
   expect(area.scrollTop).toBe(quick?44:48);
   expect(area.selectionStart).toBe(area.value.length);expect(document.activeElement).toBe(area);
   expect(body.scrollTop).toBe(0);
   // Wheel away, then return to the end (fractional on a scaled display).
   await resize(compact+21);
   area.dispatchEvent(new WheelEvent('wheel',{deltaY:-20}));
   area.scrollTop=4;area.dispatchEvent(new Event('scroll'));
   await resize(compact);expect(area.scrollTop).toBe(4);
   await resize(compact+21);
   const bottom=area.scrollHeight-area.clientHeight-(quick?1/3:0);
   area.dispatchEvent(new WheelEvent('wheel',{deltaY:20}));
   area.scrollTop=bottom;area.dispatchEvent(new Event('scroll'));
   expect(area.scrollTop).toBe(bottom);
   // Momentum at the limit produces no further scroll event.
   area.dispatchEvent(new WheelEvent('wheel',{deltaY:20}));
   await resize(compact);expect(area.scrollTop).toBe(quick?44:48);
   for(const deltaY of [-20,0]){
    area.scrollTop=bottom;await resize(compact+21);
    area.dispatchEvent(new WheelEvent('wheel',{deltaY}));
    await resize(compact);expect(area.scrollTop).toBe(bottom);
   }
   area.scrollTop=0;area.dispatchEvent(new Event('scroll'));
   await resize(compact);await resize(compact-4);expect(area.scrollTop).toBe(0);
   await resize(160);expect(area.scrollTop).toBe(0);
   area.setSelectionRange(2,5);await resize(compact);
   expect([area.selectionStart,area.selectionEnd,area.scrollTop]).toEqual([2,5,0]);
   area.setSelectionRange(4,4);await resize(160);await resize(compact);expect(area.scrollTop).toBe(0);
   area.setSelectionRange(area.value.length,area.value.length);
   for(const event of ['touchstart','wheel','compositionstart']){
    await resize(160);area.dispatchEvent(Object.assign(new Event(event),{touches:[]}));await resize(compact);
    expect(area.scrollTop).toBe(0);
   }
   area.dispatchEvent(new Event('compositionend'));
   await resize(160);area.readOnly=true;await resize(compact);expect(area.scrollTop).toBe(0);
   area.readOnly=false;await resize(160);area.blur();await resize(compact);expect(area.scrollTop).toBe(0);
  }finally{sheet.close();}
  expect(callbacks.has(area)).toBe(false);
 });
 it.each(['backward','forward','caret'] as const)('reveals a wrapped %s editing line on keyboard return without changing selection',async direction=>{
  preference.matches=true;
  const sheet=new Sheet({} as never),body=sheet.contentEl;
  sheet.modalEl.classList.add('library-finish-modal','library-quick-note-modal');
  body.style.overflowY='hidden';
  const area=document.createElement('textarea');
  area.className='library-quick-note-input';area.style.lineHeight='24px';area.style.padding='8px 12px';
  area.value='A wrapped line without explicit line breaks. '.repeat(5);
  body.append(area);
  let height=160,resize!:()=>void;
  Object.defineProperties(area,{clientHeight:{get:()=>height},clientWidth:{value:240},scrollHeight:{get:()=>Math.max(height,112)}});
  vi.stubGlobal('ResizeObserver',class{
   constructor(cb:()=>void){resize=cb;}
   observe(){}disconnect(){}
  });
  const change=async(next:number)=>{
   height=next;resize();
   await new Promise<void>(resolve=>window.requestAnimationFrame(()=>resolve()));
  };
  const start=55,end=direction==='caret'?55:112;
  const activeGlyph=direction==='forward'?111:55;
  const create=document.createRange.bind(document);
  let glyphTop=direction==='forward'?60:36;
  const measure=vi.fn(function(this:Range){
   expect(this.startOffset).toBe(activeGlyph);
   expect(this.startContainer.textContent).toBe(area.value);
   expect(this.startContainer.parentElement?.style.width).toBe('240px');
   return new DOMRect(10,glyphTop,8,16);
  });
  vi.spyOn(document,'createRange').mockImplementation(()=>Object.assign(create(),{getBoundingClientRect:measure}));
  sheet.open();area.focus();
  const factory=vi.spyOn(window,'createDiv');
  const select=()=>{
   area.setSelectionRange(start,end,direction==='caret'?'none':direction);
   area.dispatchEvent(new Event('select'));
  };
  select();
  try{
   await change(44);
   expect(area.scrollTop).toBe(glyphTop-22);
   expect(document.activeElement).toBe(area);
   expect([area.selectionStart,area.selectionEnd,area.selectionDirection]).toEqual([start,end,direction==='caret'?'none':direction]);
   expect(body.scrollTop).toBe(0);
   expect(document.querySelector('[inert]')).toBeNull();
   const mirror=factory.mock.results.map(result=>result.value).find(el=>el?.style.visibility==='hidden');
   expect(mirror?.ownerDocument).toBe(document);
   expect(mirror?.isConnected).toBe(false);
   const saved=area.value;
   area.setRangeText('!',start,end,'end');area.dispatchEvent(new Event('input'));
   expect(area.value).toBe(saved.slice(0,start)+'!'+saved.slice(end));
   area.value=saved;select();area.scrollTop=0;
   await change(160);glyphTop=12;await change(44);
   expect(area.scrollTop).toBe(0);
   await change(160);glyphTop=60;
   area.dispatchEvent(new Event('wheel'));await change(44);
   expect(area.scrollTop).toBe(0);
  }finally{sheet.close();}
 });
 it('initializes viewport synchronously, coalesces changes, and unregisters on final close',async()=>{
  const add=vi.spyOn(vv,'addEventListener'),remove=vi.spyOn(vv,'removeEventListener');const sheet=new Sheet({} as never);sheet.open();
  expect(sheet.modalEl.style.getPropertyValue('--library-sheet-height')).toBe('600px');expect(sheet.modalEl.style.getPropertyValue('--library-sheet-width')).toBe('320px');
  const raf=vi.spyOn(window,'requestAnimationFrame');vv.height=340;vv.dispatchEvent(new Event('resize'));vv.dispatchEvent(new Event('scroll'));expect(raf).toHaveBeenCalledTimes(1);
  sheet.close();for(const m of motions)m.finish();await flush();expect(sheet.closes).toBe(1);expect(remove.mock.calls.map(c=>c[0])).toEqual(add.mock.calls.map(c=>c[0]));expect(sheet.containerEl.isConnected).toBe(false);
 });
 it('cancels reveal and closes once through repeated Escape/backdrop/native close paths',async()=>{
  const sheet=new Sheet({} as never);sheet.open();sheet.open();expect(motions).toHaveLength(2);const opening=[...motions];sheet.close();sheet.close();
  expect(opening.every(m=>m.cancel.mock.calls.length===1)).toBe(true);expect(motions).toHaveLength(4);for(const m of motions)m.finish();await flush();expect(sheet.closes).toBe(1);
 });
 it('blocks a second rendered CTA while the native close animation is settling',async()=>{
  const sheet=new Sheet({} as never),work=vi.fn();const button=document.createElement('button');sheet.contentEl.append(button);button.addEventListener('click',()=>{work();sheet.close();});sheet.open();button.click();button.click();expect(work).toHaveBeenCalledTimes(1);for(const m of motions)m.finish();await flush();
 });
 it('waits for an outgoing presentation before opening a new native focus scope',async()=>{
  const first=new Sheet({} as never);first.open();first.close();const next=new Sheet({} as never);next.open();expect(next.containerEl.isConnected).toBe(false);for(const m of motions)m.finish();await flush();expect(first.closes).toBe(1);expect(next.containerEl.isConnected).toBe(true);preference.matches=true;next.close();
 });
 it('cancels queued opens on close and dispose before the predecessor finishes',async()=>{
  const first=new Sheet({} as never);first.open();first.close();const cancelled=new Sheet({} as never),disposed=new Sheet({} as never);cancelled.open();disposed.open();cancelled.close();disposed.dispose();for(const m of motions)m.finish();await flush();expect(cancelled.containerEl.isConnected).toBe(false);expect(disposed.containerEl.isConnected).toBe(false);disposed.open();expect(disposed.containerEl.isConnected).toBe(false);
 });
 it('guards native Suggest selection after its first close-then-choose callback',async()=>{
  class Picker extends MobileSuggestModal<string>{chosen=vi.fn();getSuggestions(){return ['one'];}renderSuggestion(){}onChooseSuggestion(value:string){this.chosen(value);}}
  const picker=new Picker({} as never);picker.open();picker.selectSuggestion('one',new KeyboardEvent('keydown',{key:'Enter'}));picker.selectSuggestion('two',new KeyboardEvent('keydown',{key:'Enter'}));expect(picker.chosen).toHaveBeenCalledExactlyOnceWith('one');for(const m of motions)m.finish();await flush();
 });
 it.each(['jp-list','jp-grid'])('keeps the focused Add %s at the selected row through a footer resize, while still revealing a text input',async cls=>{
  preference.matches=true;
  const sheet=new Sheet({} as never),pane=sheet.contentEl.createDiv({cls:'jp-results'}),box=pane.createDiv({cls});
  box.tabIndex=0;box.setAttribute('role','listbox');box.setAttribute('aria-activedescendant','middle');
  const row=box.createDiv();row.id='middle';row.setAttribute('role','option');
  const input=document.createElement('input');pane.append(input);
  const frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  let bottom=500;
  vi.spyOn(pane,'getBoundingClientRect').mockImplementation(()=>({top:100,bottom} as DOMRect));
  vi.spyOn(box,'getBoundingClientRect').mockImplementation(()=>({top:100-pane.scrollTop,bottom:1300-pane.scrollTop,height:1200} as DOMRect));
  vi.spyOn(input,'getBoundingClientRect').mockImplementation(()=>({top:920-pane.scrollTop,bottom:960-pane.scrollTop,height:40} as DOMRect));
  sheet.open();
  try{
   pane.scrollTop=425;box.focus({preventScroll:true});await frame();
   expect(pane.scrollTop).toBe(425);
   bottom=450;vv.dispatchEvent(new Event('resize'));await frame();
   expect(pane.scrollTop).toBe(425);
   input.focus();await frame();expect(pane.scrollTop).toBe(518);
  }finally{sheet.close();}
 });
 it('reveals compact Add Search beneath its measured sticky header without scrolling visible footer controls',async()=>{
  preference.matches=true;
  Object.assign(vv,{width:852,height:208,offsetTop:0});
  const sheet=new Sheet({} as never),root=sheet.contentEl.createDiv({cls:'jp is-compact'});
  sheet.modalEl.classList.add('jp-sheet');
  root.dataset.mediaKind='book';root.style.overflowY='auto';
  const head=root.createDiv({cls:'jp-head'}),search=document.createElement('input'),manual=document.createElement('button');
  head.style.position='sticky';head.append(manual);
  root.createDiv({cls:'jp-bar'}).append(search);
  const foot=root.createDiv({cls:'jp-foot'}),action=document.createElement('button');
  foot.createDiv({cls:'jp-receipts'});foot.append(action);
  const frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  let band=58;
  const bounds=(el:HTMLElement,top:()=>number,height=()=>44)=>vi.spyOn(el,'getBoundingClientRect')
   .mockImplementation(()=>new DOMRect(0,top(),640,height()));
  bounds(root,()=>0,()=>vv.height);bounds(head,()=>0,()=>band);bounds(manual,()=>8);
  bounds(search,()=>band+12-root.scrollTop);bounds(foot,()=>260-root.scrollTop,()=>110);
  bounds(action,()=>310-root.scrollTop);
  sheet.open();
  try{
   root.scrollTop=50;search.focus({preventScroll:true});await frame();
   expect(search.getBoundingClientRect().top).toBeGreaterThanOrEqual(band);
   band=72;root.scrollTop=82;vv.height=196;vv.dispatchEvent(new Event('resize'));await frame();
   expect(search.getBoundingClientRect().top).toBeGreaterThanOrEqual(band);
   expect(search.getBoundingClientRect().bottom).toBeLessThanOrEqual(vv.height);
   root.scrollTop=170;action.focus({preventScroll:true});await frame();
   expect(root.scrollTop).toBe(170);
   manual.focus({preventScroll:true});await frame();
   expect(root.scrollTop).toBe(170);
  }finally{sheet.close();}
 });
 it('keeps the first expanded lines in view until navigating back to Show less',async()=>{
  const {installObsidianDom}=await vi.importActual<typeof import('./obsidian-mock')>('./obsidian-mock');
  installObsidianDom();
  preference.matches=true;
  Object.assign(vv,{width:852,height:208,offsetTop:0});
  const sheet=new Sheet({} as never);
  sheet.modalEl.classList.add('jp-sheet');
  const picker=sheet.contentEl.createDiv({cls:'jp is-compact is-peeking'});
  picker.dataset.mediaKind='book';
  const dialog=picker.createDiv({cls:'jp-peek'});dialog.setAttribute('role','dialog');
  const card=dialog.createDiv({cls:'jp-peek-card'}),body=card.createDiv({cls:'jp-peek-body'});
  const dispose=describePreview(body,{overview:'Highlights '.repeat(100)},{},'book',{facts:new Map()},vi.fn(),window);
  const toggle=body.querySelector<HTMLButtonElement>('.jp-plot-toggle')!,plot=body.querySelector('p')!;
  const bar=card.createDiv({cls:'jp-peek-actions'}),close=bar.createEl('button',{text:'Close'});
  const frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  vi.spyOn(card,'getBoundingClientRect').mockReturnValue(new DOMRect(0,0,852,208));
  vi.spyOn(bar,'getBoundingClientRect').mockReturnValue(new DOMRect(0,144,852,64));
  vi.spyOn(close,'getBoundingClientRect').mockReturnValue(new DOMRect(75,148,200,44));
  vi.spyOn(toggle,'getBoundingClientRect').mockImplementation(()=>new DOMRect(75,
   (plot.classList.contains('is-brief')?175:432)-card.scrollTop,76,44));
  sheet.open();
  try{
   card.scrollTop=83;
   toggle.focus();toggle.click();await frame();
   expect(toggle.getAttribute('aria-controls')).toBe(plot.id);
   expect(toggle.getAttribute('aria-expanded')).toBe('true');
   expect(document.activeElement).toBe(toggle);
   expect(card.scrollTop).toBe(83);
   close.focus();await frame();expect(card.scrollTop).toBe(83);
   toggle.focus();await frame();expect(card.scrollTop).toBe(340);
   const reveal=vi.fn();plot.scrollIntoView=reveal;
   toggle.click();expect(toggle.getAttribute('aria-expanded')).toBe('false');
   expect(reveal).toHaveBeenCalledWith({block:'nearest'});
   // Leave and return before the pending frame. The new focus must win.
   card.scrollTop=83;close.focus();toggle.focus();toggle.click();
   close.focus();toggle.focus();await frame();expect(card.scrollTop).toBe(340);
  }finally{dispose();sheet.close();}
 });
 it('keeps the Add preview at its first row on Close focus and reveals details above its own actions',async()=>{
  preference.matches=true;
  Object.assign(vv,{width:852,height:393,offsetTop:0});
  const sheet=new Sheet({} as never),picker=sheet.contentEl.createDiv({cls:'jp'});
  const footer=picker.createDiv({cls:'jp-foot'}),card=picker.createDiv({cls:'jp-peek'}).createDiv({cls:'jp-peek-card'});
  card.style.overflowY='auto';
  const details=document.createElement('button'),close=document.createElement('button');
  card.append(details);
  const actions=card.createDiv({cls:'jp-peek-actions'});actions.append(close);
  const frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  const bounds=(el:HTMLElement,top:number,bottom:number)=>vi.spyOn(el,'getBoundingClientRect')
   .mockReturnValue({top,bottom,height:bottom-top} as DOMRect);
  bounds(card,0,393);bounds(footer,310,393);bounds(actions,298,368);bounds(close,310,354);
  vi.spyOn(details,'getBoundingClientRect').mockImplementation(()=>({top:275-card.scrollTop,bottom:319-card.scrollTop,height:44} as DOMRect));
  sheet.open();
  try{
   close.focus({preventScroll:true});await frame();
   expect(card.scrollTop).toBe(0);
   details.focus({preventScroll:true});await frame();
   expect(card.scrollTop).toBe(29);
   close.focus({preventScroll:true});await frame();
   expect(card.scrollTop).toBe(29);
   expect(sheet.contentEl.scrollTop).toBe(0);
  }finally{sheet.close();}
 });
 it('reveals the focused bottom field in the actual nested scrolling body above its footer',async()=>{
  preference.matches=true;const sheet=new Sheet({} as never);sheet.contentEl.style.overflowY='hidden';const body=document.createElement('div');body.className='jp-step-body';const input=document.createElement('input');body.append(input);sheet.contentEl.append(body);document.body.append(sheet.containerEl);input.focus();
  vi.spyOn(body,'getBoundingClientRect').mockReturnValue({top:100,bottom:580} as DOMRect);vi.spyOn(input,'getBoundingClientRect').mockReturnValue({top:480,bottom:530} as DOMRect);vv.height=450;
  sheet.open();input.focus();await new Promise<void>(done=>window.requestAnimationFrame(()=>done()));expect(body.scrollTop).toBe(68);expect(sheet.contentEl.scrollTop).toBe(0);expect(window.scrollY).toBe(0);sheet.close();
 });
 it.each(['keyboard','viewport','inertia','settled','wheel','touch','blur','closed'] as const)('settles the active Add title when a scroll outlasts a resize, %s',async mode=>{
  preference.matches=true;
  let now=0;
  vi.spyOn(window.performance,'now').mockImplementation(()=>now);
  const sheet=new Sheet({} as never),body=sheet.contentEl.createDiv({cls:'jp-step-body'});
  const field=document.createElement('input');
  field.className='jp-input';body.appendChild(field);
  sheet.modalEl.classList.add('jp-sheet');
  vi.spyOn(body,'getBoundingClientRect').mockReturnValue({top:60,bottom:307} as DOMRect);
  vi.spyOn(field,'getBoundingClientRect').mockImplementation(()=>({top:118-body.scrollTop,bottom:162-body.scrollTop,height:44} as DOMRect));
  const frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  sheet.open();field.focus();await frame();
  field.value='The last ferry';field.setSelectionRange(4,8);
  if(mode!=='viewport')field.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));
  if(mode!=='keyboard'){vv.height=360;vv.dispatchEvent(new Event('resize'));}
  await frame();
  if(mode==='wheel'||mode==='touch')field.dispatchEvent(Object.assign(new Event(mode==='wheel'?'wheel':'touchstart',{bubbles:true}),{touches:[],changedTouches:[]}));
  if(mode==='blur')field.blur();
  if(mode==='closed')sheet.close();
  if(mode==='settled')now+=135;
  if(mode==='inertia'){
   // Chromium can report scrollend for the correction, then continue its own End gesture.
   now+=70;body.scrollTop=64;body.dispatchEvent(new Event('scroll'));await frame();
   body.dispatchEvent(new Event('scrollend'));await frame();
   now+=70;
  }
  body.scrollTop=145;body.dispatchEvent(new Event('scroll'));body.dispatchEvent(new Event('scrollend'));await frame();
  expect(body.scrollTop).toBe(mode==='keyboard'||mode==='viewport'||mode==='inertia'?50:145);
  expect([field.selectionStart,field.selectionEnd]).toEqual([4,8]);
  expect(sheet.contentEl.scrollTop).toBe(0);
  if(mode!=='closed')sheet.close();
 });
 it('uses the full task shell even for explicit legacy content requests and keeps artwork in the body',()=>{
  preference.matches=true;const sheet=new Sheet({} as never),identity=document.createElement('div');identity.className='library-qs-identity';sheet.contentEl.append(identity);sheet.open();expect(sheet.modalEl.dataset.sheetSize).toBe('task');expect(identity.parentElement).toBe(sheet.contentEl);sheet.close();
  const legacy=new Sheet({} as never);expect(mobileSheet.attach(legacy,'content')).toBe(true);expect(legacy.modalEl.dataset.sheetSize).toBe('task');
 });
 it('sizes a native prompt without a modal class and restores spacing after keyboard dismissal',async()=>{
  preference.matches=true;
  class Picker extends MobileSuggestModal<string>{getSuggestions(){return ['one'];}renderSuggestion(){}onChooseSuggestion(){}}
  const picker=new Picker({} as never),root=picker.modalEl;
  root.className='prompt library-search library-ui';
  const list=picker.contentEl,input=document.createElement('input');
  list.className='prompt-results';root.createDiv({cls:'prompt-input-container'}).append(input);
  const resize=async(height:number)=>{
   Object.assign(vv,{height,width:852,offsetLeft:5,offsetTop:12});
   vv.dispatchEvent(new Event('resize'));
   await new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  };
  picker.open();
  try{
   input.focus();input.value='Piranesi';
   await resize(208);
   expect(root.classList.contains('modal')).toBe(false);
   expect(root.classList.contains('library-mobile-sheet')).toBe(true);
   expect(root.classList.contains('library-sheet-short')).toBe(true);
   expect(['width','height','left','top'].map(key=>root.style.getPropertyValue('--library-sheet-'+key))).toEqual(['852px','208px','5px','12px']);
   await resize(650);
   expect(root.classList.contains('library-sheet-short')).toBe(false);
   expect(document.activeElement).toBe(input);
   expect(input.value).toBe('Piranesi');
   expect(list.parentElement).toBe(root);
  }finally{picker.close();}
 });
 it('tracks keyboard viewport offsets without guessing a keyboard height',async()=>{
  preference.matches=true;const sheet=new Sheet({} as never);sheet.open();vv.height=280;vv.offsetTop=42;vv.offsetLeft=3;vv.dispatchEvent(new Event('resize'));await new Promise<void>(done=>window.requestAnimationFrame(()=>done()));expect(sheet.modalEl.style.getPropertyValue('--library-sheet-height')).toBe('280px');expect(sheet.modalEl.style.getPropertyValue('--library-sheet-top')).toBe('42px');expect(sheet.modalEl.style.getPropertyValue('--library-sheet-left')).toBe('3px');sheet.close();
 });
 it('follows the viewport belonging to the document that received the native modal',async()=>{
  preference.matches=true;
  const frame=document.createElement('iframe');document.body.append(frame);
  const sidebar=frame.contentWindow!,doc=frame.contentDocument!;
  const sidebarViewport=Object.assign(new EventTarget(),{height:508,width:390,offsetTop:18,offsetLeft:0});
  Object.defineProperty(sidebar,'visualViewport',{configurable:true,value:sidebarViewport});
  Object.defineProperty(sidebar,'matchMedia',{configurable:true,value:()=>preference});
  class SidebarSheet extends Sheet {onOpen(){doc.body.append(this.containerEl);}}
  const sheet=new SidebarSheet({} as never);sheet.open();
  expect(sheet.modalEl.ownerDocument).toBe(doc);
  expect(sheet.modalEl.style.getPropertyValue('--library-sheet-height')).toBe('508px');
  sidebarViewport.height=392;sidebarViewport.offsetTop=31;
  sidebarViewport.dispatchEvent(new Event('resize'));
  await new Promise<void>(done=>sidebar.requestAnimationFrame(()=>done()));
  expect(sheet.modalEl.style.getPropertyValue('--library-sheet-height')).toBe('392px');
  expect(sheet.modalEl.style.getPropertyValue('--library-sheet-top')).toBe('31px');
  sheet.close();
 });
 it('dismisses a focused review on a form tap, preserving its draft and the Save action',()=>{
  preference.matches=true;
  const sheet=new Sheet({} as never),body=sheet.contentEl,group=document.createElement('div');
  group.className='library-finish-group is-review';
  const area=document.createElement('textarea'),save=document.createElement('button'),submit=vi.fn();
  const control=document.createElement('div');control.setAttribute('role','switch');
  const setting=document.createElement('div');setting.tabIndex=-1;
  save.textContent='Save';save.addEventListener('click',submit);
  const actions=document.createElement('div');actions.className='modal-button-container library-finish-actions';actions.append(save);
  group.append(area);body.append(control,group,setting,actions);sheet.open();
  const pointer=(target:HTMLElement,type:string,x=12)=>{
   const event=new Event(type,{bubbles:true,cancelable:true});
   Object.assign(event,{pointerId:1,pointerType:'touch',isPrimary:true,button:0,clientX:x,clientY:12});
   target.dispatchEvent(event);
  };
  area.value='My multiline\nreview';area.focus();area.setSelectionRange(3,3);
  expect([...actions.querySelectorAll('button')]).toEqual([save]);
  for(const target of [area,control]){
   pointer(target,'pointerdown');pointer(target,'pointerup');target.click();
   expect(document.activeElement).toBe(area);
  }
  pointer(setting,'pointerdown');pointer(setting,'pointermove',24);pointer(setting,'pointerup',24);
  const compatibilityMouse=new MouseEvent('mousedown',{bubbles:true,cancelable:true});
  expect(setting.dispatchEvent(compatibilityMouse)).toBe(false);
  body.click();
  expect(document.activeElement).toBe(area);
  pointer(body,'pointerdown');pointer(body,'pointercancel');body.click();
  expect(document.activeElement).toBe(area);
  body.click();expect(document.activeElement).toBe(area);
  pointer(setting,'pointerdown');pointer(setting,'pointerup');setting.click();
  expect(document.activeElement).not.toBe(area);
  expect(area.value).toBe('My multiline\nreview');
  expect(area.selectionStart).toBe(3);
  expect(submit).not.toHaveBeenCalled();
  expect(sheet.closes).toBe(0);
  save.click();expect(submit).toHaveBeenCalledOnce();
  sheet.close();
 });
 it('recomputes the template Writing cap when the keyboard and safe insets settle separately',async()=>{
  preference.matches=true;
  Object.assign(vv,{width:852,height:208,offsetTop:0});
  const sheet=new Sheet({} as never),body=sheet.contentEl;
  sheet.modalEl.classList.add('library-document-editor');
  body.style.overflowY='auto';
  const area=document.createElement('textarea');
  body.createDiv({cls:'library-document-writing-row'}).append(area);
  const frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  let resize!:()=>void,height=53;
  vi.stubGlobal('ResizeObserver',class{
   constructor(cb:()=>void){resize=cb;}
   observe(){} disconnect(){}
  });
  vi.spyOn(body,'getBoundingClientRect').mockImplementation(()=>new DOMRect(59,60,734,height));
  const cap=()=>area.style.getPropertyValue('--library-sheet-field-max-height');
  sheet.open();
  try{
   area.focus();await frame();expect(cap()).toBe('37px');
   height=74;resize();await frame();expect(cap()).toBe('58px');
   vv.height=393;vv.dispatchEvent(new Event('resize'));await frame();
   height=238;resize();await frame();expect(cap()).toBe('222px');
  }finally{sheet.close();}
 });
 it.each(['Use date','Not recognized'])('keeps Date phrase and late feedback visible on resize: %s',async text=>{
  preference.matches=true;
  Object.assign(vv,{width:393,height:510,offsetTop:0});
  const sheet=new Sheet({} as never),body=sheet.contentEl;
  body.style.overflowY='auto';
  const row=body.createDiv({cls:'setting-item library-tv-date-phrase'});
  const input=document.createElement('input'),status=document.createElement('span');
  status.setAttribute('role','status');row.append(input,status);
  const feedback=document.createElement(text==='Use date'?'button':'span');feedback.textContent=text;
  const frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  let resize!:()=>void,height=250;
  const observe=vi.fn(),disconnect=vi.fn();
  vi.stubGlobal('ResizeObserver',class{constructor(cb:()=>void){resize=cb;}observe=observe;disconnect=disconnect;});
  const message=text==='Use date'?44:22;
  vi.spyOn(body,'getBoundingClientRect').mockImplementation(()=>new DOMRect(0,120,393,height));
  vi.spyOn(row,'getBoundingClientRect').mockImplementation(()=>new DOMRect(0,272-body.scrollTop,393,96+(status.childNodes.length?message+8:0)));
  vi.spyOn(input,'getBoundingClientRect').mockImplementation(()=>new DOMRect(0,316-body.scrollTop,300,44));
  vi.spyOn(status,'getBoundingClientRect').mockImplementation(()=>new DOMRect(0,368-body.scrollTop,300,message));
  sheet.open();
  try{
   input.focus();await frame();expect(body.scrollTop).toBe(0);
   status.append(feedback);expect(observe).toHaveBeenCalledWith(row);resize();await frame();
   expect(row.getBoundingClientRect().bottom).toBe(370);
   height=110;vv.height=370;vv.dispatchEvent(new Event('resize'));await frame();
   expect(input.getBoundingClientRect().top).toBeGreaterThanOrEqual(124);
   expect(status.getBoundingClientRect().bottom).toBeLessThanOrEqual(226);
   expect(document.activeElement).toBe(input);
   expect(status.firstChild).toBe(feedback);
   input.blur();await frame();expect(disconnect).toHaveBeenCalledOnce();
  }finally{sheet.close();}
 });
 it.each(['Length','Review'])('reveals the whole short landscape %s row on focus and on return',async label=>{
  preference.matches=true;
  const review=label==='Review',height=review?244:73;
  Object.assign(vv,{width:852,height:review?393:208,offsetTop:0});
  const sheet=new Sheet({} as never),body=sheet.contentEl;
  sheet.modalEl.classList.add(review?'library-finish-modal':'library-quick-sheet');
  body.style.overflowY='auto';
  const group=body.createDiv({cls:review?'library-finish-group is-review':'library-qs-group'});
  const row=group.createDiv({cls:'setting-item '+(review?'library-tv-review':'library-qs-length')});
  const field=document.createElement(review?'textarea':'input');row.append(field);
  const frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  const size=()=>review?Math.min(208,parseFloat(field.style.getPropertyValue('--library-sheet-field-max-height'))||208):44;
  vi.spyOn(body,'getBoundingClientRect').mockImplementation(()=>new DOMRect(59,60,734,height));
  vi.spyOn(row,'getBoundingClientRect').mockImplementation(()=>new DOMRect(75,140-body.scrollTop,702,size()+(review?52:16)));
  vi.spyOn(field,'getBoundingClientRect').mockImplementation(()=>new DOMRect(95,(review?180:148)-body.scrollTop,600,size()));
  sheet.open();
  try{
   for(let i=0;i<2;i++){
    body.scrollTop=review?120:84;field.focus({preventScroll:true});await frame();
    expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(60);
    expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(60+height);
    body.scrollTop+=5;const manual=body.scrollTop;
    document.dispatchEvent(new Event('selectionchange'));await frame();expect(body.scrollTop).toBe(manual);
    field.blur();await frame();
   }
  }finally{sheet.close();}
 });
 it.each(['Quick note','Review','Your thought','Viewing notes','Note','Notes','Passage'])('remeasures %s after the keyboard and safe insets settle separately',async label=>{
  preference.matches=true;
  Object.assign(vv,{width:852,height:208,offsetTop:0});
  const quick=label==='Quick note',sheet=new Sheet({} as never),body=sheet.contentEl;
  const thought=label==='Your thought';
  sheet.modalEl.classList.add(thought?'library-slotbox-sheet':'library-finish-modal');
  if(label==='Passage')sheet.modalEl.classList.add('library-book-highlight');
  if(quick)sheet.modalEl.classList.add('library-quick-sheet');
  body.style.overflowY='auto';
  const group=body.createDiv({cls:quick?'library-qs-group':thought?'library-sheet-group':label==='Passage'?'library-finish-group':'library-finish-group is-review'});
  const row=group.createDiv({cls:quick?'setting-item library-qs-note':thought?'setting-item library-slotbox-thought':'setting-item'});
  const area=document.createElement('textarea');area.setAttribute('aria-label',label);
  if(quick)area.className='library-quick-note-input';
  const wrapper=thought?document.createElement('label'):row;
  if(thought)row.append(wrapper);
  wrapper.append(area);area.value='draft line\n'.repeat(40);
  const observe=vi.fn(),disconnect=vi.fn(),frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  let resize!:()=>void;
  vi.stubGlobal('ResizeObserver',class{
   constructor(cb:()=>void){resize=cb;}
   observe=observe;disconnect=disconnect;
  });
  const cap=()=>area.style.getPropertyValue('--library-sheet-field-max-height');
  let height=quick?52:59.2;
  vi.spyOn(body,'getBoundingClientRect').mockImplementation(()=>new DOMRect(59,56,734,height));
  vi.spyOn(area,'getBoundingClientRect').mockImplementation(()=>new DOMRect(180,204-body.scrollTop,560,Math.max(44,Math.min(quick?56:64,parseFloat(cap())))));
  vi.spyOn(row,'getBoundingClientRect').mockImplementation(()=>new DOMRect(75,196-body.scrollTop,702,area.getBoundingClientRect().height+16));
  sheet.open();
  try{
   expect(sheet.modalEl.classList.contains('library-sheet-compact')).toBe(true);
   area.focus();await frame();await frame();expect(observe).toHaveBeenCalledWith(body);
   expect(cap()).toBe(quick?'44px':'43px');
   height+=21;resize();await frame();
   expect(cap()).toBe(quick?'57px':'64px');
   expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(56);
   expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(56+height);
   const position=body.scrollTop;
   area.scrollTop=176;area.setSelectionRange(32,32);document.dispatchEvent(new Event('selectionchange'));await frame();
   expect(body.scrollTop).toBe(position);expect(area.scrollTop).toBe(176);expect(area.selectionStart).toBe(32);
   area.blur();await frame();expect(disconnect).toHaveBeenCalledOnce();expect(cap()).toBe('');
   vv.height=393;vv.dispatchEvent(new Event('resize'));await frame();
   expect(sheet.modalEl.classList.contains('library-sheet-compact')).toBe(false);
   area.focus();await frame();
  }finally{sheet.close();}
  // Both scroller subscriptions are released, plus the finish editor's own caret observer.
  expect(disconnect).toHaveBeenCalledTimes(quick||thought?2:3);expect(cap()).toBe('');
 });
 it.each(['Title','Name','Note'])('reveals the whole compact %s row after a late scroller resize',async label=>{
  preference.matches=true;
  Object.assign(vv,{width:852,height:208,offsetTop:0});
  const title=label==='Title',sheet=new Sheet({} as never);
  const note=label==='Note';
  sheet.modalEl.classList.add(title?'library-slotbox-sheet':note?'library-book-highlight':'library-seen');
  const body=title||note?sheet.contentEl:sheet.contentEl.createDiv({cls:'library-one-page'});
  body.style.overflowY='auto';
  const group=note?body.createDiv({cls:'library-finish-group'}):body;
  const row=group.createDiv({cls:title||note?'setting-item':'setting-item library-seen-source-detail'});
  const input=document.createElement('input');input.type='text';input.setAttribute('aria-label',label);
  input.value='draft title or name';row.createDiv({cls:'setting-item-control'}).append(input);
  const observe=vi.fn(),disconnect=vi.fn(),frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  let resize!:()=>void,height=59;
  vi.stubGlobal('ResizeObserver',class{
   constructor(cb:()=>void){resize=cb;}
   observe=observe;disconnect=disconnect;
  });
  vi.spyOn(body,'getBoundingClientRect').mockImplementation(()=>new DOMRect(59,60,734,height));
  vi.spyOn(input,'getBoundingClientRect').mockImplementation(()=>new DOMRect(180,162-body.scrollTop,560,44));
  vi.spyOn(row,'getBoundingClientRect').mockImplementation(()=>new DOMRect(75,154-body.scrollTop,702,60));
  sheet.open();
  try{
   input.focus();input.setSelectionRange(3,7);await frame();await frame();
   expect(observe).toHaveBeenCalledWith(body);
   height=title?80:68;resize();await frame();
   expect(input.getBoundingClientRect().top).toBe(title?78:68);
   expect(input.getBoundingClientRect().bottom).toBeLessThanOrEqual(60+height-8);
   expect(input.selectionStart).toBe(3);expect(input.selectionEnd).toBe(7);
   expect(input.style.getPropertyValue('--library-sheet-field-max-height')).toBe('');
   if(title)body.scrollTop+=5;
   const position=body.scrollTop;
   document.dispatchEvent(new Event('selectionchange'));await frame();
   expect(body.scrollTop).toBe(position);
   input.blur();await frame();expect(disconnect).toHaveBeenCalledOnce();
  }finally{sheet.close();}
 });
 it.each([
  {label:'Name',viewport:208},{label:'Name',viewport:280},
  {label:'Quick note',viewport:208},{label:'Review',viewport:208},
 ])('keeps Seen $label visible when Undo expires without a viewport change at $viewport px',async({label,viewport})=>{
  preference.matches=true;
  Object.assign(vv,{width:852,height:viewport,offsetTop:0});
  const sheet=new Sheet({} as never),outer=sheet.contentEl;
  sheet.modalEl.classList.add('library-seen','library-one-at-a-time');
  outer.style.overflowY='auto';
  const page=outer.createDiv({cls:'library-one-page'}),undo=outer.createDiv({cls:'library-one-receipt'});
  page.style.overflowY='visible';
  const name=label==='Name',quick=label==='Quick note';
  const row=page.createDiv({cls:'setting-item '+(name?'library-seen-source-detail':quick?'library-qs-note':'library-qs-review')});
  const field=document.createElement(name?'input':'textarea');
  if(quick)field.className='library-quick-note-input';
  field.value='authored text';field.setAttribute('aria-label',label);row.append(field);
  const observed=new Set<Element>(),frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  let resize=()=>{},height=viewport===280?136.2:64.2;
  vi.stubGlobal('ResizeObserver',class{
   constructor(cb:()=>void){resize=cb;}
   observe(target:Element){observed.add(target);}
   disconnect(){observed.clear();}
  });
  const cap=()=>field.style.getPropertyValue('--library-sheet-field-max-height');
  vi.spyOn(outer,'getBoundingClientRect').mockImplementation(()=>new DOMRect(59,60,734,viewport-128));
  vi.spyOn(page,'getBoundingClientRect').mockImplementation(()=>new DOMRect(59,60,734,undo.isConnected?510:height));
  vi.spyOn(field,'getBoundingClientRect').mockImplementation(()=>{
   const y=260+(undo.isConnected?72-outer.scrollTop:-page.scrollTop);
   return new DOMRect(180,y,560,name?44:Math.min(56,parseFloat(cap())||56));
  });
  vi.spyOn(row,'getBoundingClientRect').mockImplementation(()=>{
   const box=field.getBoundingClientRect(),padding=name?8:4;return new DOMRect(75,box.top-padding,702,box.height+2*padding);
  });
  sheet.open();
  try{
   expect(sheet.modalEl.classList.contains('library-sheet-compact')).toBe(viewport===208);
   field.focus();field.setSelectionRange(1,5);await frame();await frame();
   expect(outer.scrollTop).toBeGreaterThan(0);expect(page.scrollTop).toBe(0);
   // Only the page changes dimensions. Its parent and the keyboard stay put.
   undo.remove();outer.scrollTop=0;page.style.overflowY='auto';
   if(observed.has(page))resize();
   await frame();
   expect(page.scrollTop).toBeGreaterThan(0);expect(outer.scrollTop).toBe(0);
   expect(observed.has(outer)).toBe(true);
   expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(60+height);
   expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(60);
   expect(cap()).toBe(name?'':'56px');
   if(!name){
    height=63.9;resize();await frame();
    expect(cap()).toBe('44px');
    expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(60);
    expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(60+height);
   }
   expect(field.selectionStart).toBe(1);expect(field.selectionEnd).toBe(5);
   if(name)page.scrollTop+=4;
   const position=page.scrollTop;
   document.dispatchEvent(new Event('selectionchange'));await frame();expect(page.scrollTop).toBe(position);
   field.blur();await frame();expect(observed.size).toBe(0);
  }finally{sheet.close();}
 });
 it('caps an inline textarea to the keyboard-visible body for end and middle selections',async()=>{
  preference.matches=true;const sheet=new Sheet({} as never),body=sheet.contentEl,area=document.createElement('textarea');body.style.overflowY='auto';body.append(area);area.value='Long authored note\n'.repeat(80);vv.height=240;
  vi.spyOn(body,'getBoundingClientRect').mockReturnValue({top:50,bottom:210} as DOMRect);
  vi.spyOn(area,'getBoundingClientRect').mockImplementation(()=>{const top=80-body.scrollTop,height=Math.min(400,parseFloat(area.style.getPropertyValue('--library-sheet-field-max-height'))||400);return {top,bottom:top+height,height} as DOMRect;});
  sheet.open();area.focus();area.scrollTop=190;area.setSelectionRange(area.value.length,area.value.length);area.dispatchEvent(new Event('input',{bubbles:true}));await new Promise<void>(done=>window.requestAnimationFrame(()=>done()));expect(area.style.getPropertyValue('--library-sheet-field-max-height')).toBe('144px');expect(area.getBoundingClientRect().bottom).toBeLessThanOrEqual(210);expect(area.getBoundingClientRect().top).toBeGreaterThanOrEqual(50);expect(area.selectionEnd).toBe(area.value.length);const position=body.scrollTop;
  area.setSelectionRange(40,40);document.dispatchEvent(new Event('selectionchange'));await new Promise<void>(done=>window.requestAnimationFrame(()=>done()));expect(body.scrollTop).toBe(position);expect(area.selectionStart).toBe(40);expect(area.scrollTop).toBe(190);expect(area.getBoundingClientRect().bottom).toBeLessThanOrEqual(210);expect(window.scrollY).toBe(0);sheet.close();expect(area.style.getPropertyValue('--library-sheet-field-max-height')).toBe('');
 });
 it('keeps the top actions visible when a filter gets focus during the entrance animation',async()=>{
  const sheet=new Sheet({} as never),body=sheet.contentEl,input=document.createElement('input');
  const frame=()=>new Promise<void>(done=>window.requestAnimationFrame(()=>done()));
  body.style.overflowY='auto';body.append(input);
  let top=665;
  vi.spyOn(body,'getBoundingClientRect').mockImplementation(()=>({top,bottom:top+540,height:540} as DOMRect));
  vi.spyOn(input,'getBoundingClientRect').mockImplementation(()=>({top:top+72-body.scrollTop,bottom:top+116-body.scrollTop,height:44} as DOMRect));
  sheet.open();input.focus({preventScroll:true});await frame();
  expect.soft(body.scrollTop).toBe(0);
  top=60;motions.forEach(motion=>motion.finish());await flush();await frame();
  expect(body.scrollTop).toBe(0);expect(document.activeElement).toBe(input);
  // A keyboard resize after the animation still reveals the focused field.
  vv.height=130;vv.dispatchEvent(new Event('resize'));await frame();
  expect(body.scrollTop).toBe(34);
  sheet.close();motions.forEach(motion=>motion.finish());await flush();
 });

 it('restores a focused textarea after the opening transform moves its body into the viewport',async()=>{
  const sheet=new Sheet({} as never),body=sheet.contentEl,area=document.createElement('textarea');body.style.overflowY='auto';body.append(area);let entering=true;
  vi.spyOn(body,'getBoundingClientRect').mockImplementation(()=>({top:entering?700:80,bottom:entering?1200:500} as DOMRect));
  vi.spyOn(area,'getBoundingClientRect').mockImplementation(()=>({top:entering?740:120,bottom:entering?836:216,height:96} as DOMRect));
  sheet.open();area.focus();await new Promise<void>(done=>window.requestAnimationFrame(()=>done()));expect(area.style.getPropertyValue('--library-sheet-field-max-height')).toBe('0px');
  entering=false;for(const motion of motions)motion.finish();await flush();await new Promise<void>(done=>window.requestAnimationFrame(()=>done()));expect(area.style.getPropertyValue('--library-sheet-field-max-height')).toBe('404px');expect(motions).toHaveLength(2);
  preference.matches=true;sheet.close();
 });
 it('uses Folio settle/move/fade timing and the computed backdrop resting opacity',async()=>{
  const sheet=new Sheet({} as never);sheet.containerEl.querySelector<HTMLElement>('.modal-bg')!.style.opacity='.4';sheet.open();
  expect(motions.map(m=>m.options.duration)).toEqual([240,120]);expect(motions[1].frames[1]).toEqual({opacity:'0.4'});sheet.close();expect(motions[2].options.duration).toBe(160);for(const m of motions)m.finish();await flush();
 });
 it('applies the Library switch during dismissal and restores focus once even when the system allows motion',async()=>{
  const settings=connectLibraryMotion({}, {containerEl:document.body,iterateAllLeaves:vi.fn(),on:vi.fn(),offref:vi.fn()} as never);
  try {
   const invoker=document.body.appendChild(document.createElement('button'));
   invoker.focus();
   const restore=vi.spyOn(invoker,'focus');
   const sheet=new Sheet({} as never);
   sheet.open();
   sheet.close();
   expect(motions).toHaveLength(4);
   settings.choose(true);
   await flush();
   expect(motions.every(m=>m.cancel.mock.calls.length===1)).toBe(true);
   expect(sheet.closes).toBe(1);
   expect(restore).toHaveBeenCalledOnce();
   expect(document.activeElement).toBe(invoker);
   const next=new Sheet({} as never);
   next.open();next.close();
   expect(next.closes).toBe(1);
   expect(motions).toHaveLength(4);
  } finally {settings.dispose();}
 });
 it('honors reduced motion at open and closes synchronously without animations',()=>{
  preference.matches=true;const sheet=new Sheet({} as never);sheet.open();sheet.close();expect(motions).toHaveLength(0);expect(sheet.closes).toBe(1);
 });
 it('cancels active animations when reduced motion changes during reveal or dismissal',async()=>{
  const sheet=new Sheet({} as never);sheet.open();preference.matches=true;preference.dispatchEvent(new Event('change'));expect(motions.every(m=>m.cancel.mock.calls.length===1)).toBe(true);sheet.close();expect(sheet.closes).toBe(1);await flush();
  preference.matches=false;const next=new Sheet({} as never);next.open();next.close();preference.matches=true;preference.dispatchEvent(new Event('change'));await flush();expect(next.closes).toBe(1);
 });
 it('retains parent geometry, scroll and focus without replaying its entrance',async()=>{
  preference.matches=true;const invoker=document.createElement('button');document.body.append(invoker);invoker.focus();const parent=new Sheet({} as never);parent.open();parent.contentEl.scrollTop=84;
  const launch=document.createElement('button');parent.contentEl.append(launch);launch.focus();const child=new Sheet({} as never);child.open();expect(parent.containerEl.isConnected).toBe(true);expect(parent.containerEl.inert).toBe(true);expect(child.containerEl.classList.contains('library-sheet-stacked')).toBe(true);
  child.close();await flush();expect(parent.containerEl.inert).toBe(false);expect(parent.contentEl.scrollTop).toBe(84);expect(document.activeElement).toBe(launch);expect(motions).toHaveLength(0);parent.close();expect(document.activeElement).toBe(invoker);
 });
 it('supports missing visualViewport and Web Animations, and moves actions outside body',()=>{
  Object.defineProperty(window,'visualViewport',{configurable:true,value:null});delete (HTMLElement.prototype as unknown as {animate?:unknown}).animate;
  const sheet=new Sheet({} as never);const foot=document.createElement('div');foot.className='modal-button-container';sheet.contentEl.append(foot);sheet.open();expect(foot.parentElement).toBe(sheet.modalEl);expect(sheet.modalEl.style.getPropertyValue('--library-sheet-height')).toBe(window.innerHeight+'px');sheet.close();expect(sheet.closes).toBe(1);expect(foot.isConnected).toBe(false);
 });
 it('exposes optional per-instance legacy ownership without replacing native globals',()=>{
  preference.matches=true;const sheet=new Sheet({} as never);sheet.open();expect(mobileSheet.owns(sheet)).toBe(true);expect(mobileSheet.ownsElement(sheet.modalEl)).toBe(true);expect(mobileSheet.attach(sheet,'task')).toBe(true);sheet.close();
 });
 it('falls back to an equivalent rendered invoker when its original node was replaced',()=>{
  preference.matches=true;const invoke=document.createElement('button');invoke.id='invoke-sheet';document.body.append(invoke);invoke.focus();const sheet=new Sheet({} as never);sheet.open();const replacement=invoke.cloneNode(true);invoke.replaceWith(replacement);sheet.close();expect(document.activeElement).toBe(replacement);
 });
});
describe('sheet drag',()=>{
 const pointer=(el:Element,type:string,y:number,timeStamp=0)=>{const e=new Event(type,{bubbles:true,cancelable:true}) as PointerEvent;Object.assign(e,{pointerId:1,clientY:y});Object.defineProperty(e,'timeStamp',{value:timeStamp});el.dispatchEvent(e);};
 const open=async()=>{const sheet=new Sheet({} as never);sheet.open();await vi.dynamicImportSettled();vi.spyOn(sheet.modalEl,'getBoundingClientRect').mockReturnValue({height:600} as DOMRect);return {sheet,grabber:sheet.modalEl.querySelector('.library-sheet-grabber')!};};
 it('adds one grabber, and removes it on close',async()=>{const {sheet,grabber}=await open();expect(grabber).toBeTruthy();sheet.close();for(const m of motions)m.finish();await flush();expect(sheet.modalEl.querySelector('.library-sheet-grabber')).toBeNull();});
 it('follows the finger, then settles back from a short slow drag',async()=>{const {sheet,grabber}=await open();pointer(grabber,'pointerdown',100,0);pointer(grabber,'pointermove',103,10);expect(sheet.modalEl.style.transform).toBe('');pointer(grabber,'pointermove',160,500);expect(sheet.modalEl.style.transform).toBe('translateY(60px)');pointer(grabber,'pointermove',161,1000);pointer(grabber,'pointerup',161,1100);expect(sheet.modalEl.style.transform).toBe('');expect(sheet.closes).toBe(0);});
 it('closes past a quarter of the height',async()=>{const {sheet,grabber}=await open();pointer(grabber,'pointerdown',100,0);pointer(grabber,'pointermove',320,4000);pointer(grabber,'pointermove',321,8000);pointer(grabber,'pointerup',321,9000);for(const m of motions)m.finish();await flush();expect(sheet.closes).toBe(1);});
 it('restores the sheet and backdrop after a committed swipe is intercepted',async()=>{
  const {sheet,grabber}=await open();
  const veto=vi.spyOn(sheet,'close').mockImplementation(()=>{});
  const bg=sheet.containerEl.querySelector<HTMLElement>('.modal-bg')!;
  bg.style.opacity='0.85';
  pointer(grabber,'pointerdown',100,0);pointer(grabber,'pointermove',320,200);
  expect(sheet.modalEl.style.transform).toBe('translateY(220px)');
  const faded=bg.style.opacity;
  expect(Number(faded)).toBeGreaterThan(0);
  expect(Number(faded)).toBeLessThan(.85);
  pointer(grabber,'pointerup',320,300);
  expect(veto).toHaveBeenCalledOnce();
  expect(motions.at(-2)?.frames).toEqual([{transform:'translateY(220px)'},{transform:'none'}]);
  expect(motions.at(-1)?.frames).toEqual([{opacity:faded},{opacity:'0.85'}]);
  expect(motions.slice(-2).map(m=>m.options.duration)).toEqual([240,240]);
  expect(sheet.modalEl.style.transform).toBe('');expect(bg.style.opacity).toBe('');
  veto.mockRestore();sheet.close();for(const m of motions)m.finish();await flush();
 });
 it('continues a return through taps and slop, taking over only after vertical travel',async()=>{
  const {sheet,grabber}=await open(),bg=sheet.containerEl.querySelector<HTMLElement>('.modal-bg')!;
  const touch=(type:string,y:number,time:number,x=50)=>{
   const point={identifier:2,clientY:y,clientX:x};
   const event=Object.assign(new Event(type,{bubbles:true,cancelable:true}),{touches:type==='touchend'?[]:[point],changedTouches:[point]});
   Object.defineProperty(event,'timeStamp',{value:time});grabber.dispatchEvent(event);
  };
  const close=vi.spyOn(sheet,'close').mockImplementation(()=>{});
  bg.style.opacity='0.85';
  touch('touchstart',0,0);touch('touchmove',310,600);touch('touchend',310,800);
  const [slide,fade]=motions.slice(-2);
  touch('touchstart',10,820);touch('touchmove',13,830);touch('touchend',13,835);
  touch('touchstart',10,840);touch('touchmove',12,850,90);touch('touchend',12,855,90);
  touch('touchstart',10,860);touch('touchmove',14,870);
  expect(slide.cancel).not.toHaveBeenCalled();expect(fade.cancel).not.toHaveBeenCalled();
  // Simulate the animated box and scrim just before and after cancelling the return.
  vi.mocked(sheet.modalEl.getBoundingClientRect).mockImplementation(()=>new DOMRect(0,slide.cancel.mock.calls.length?59:189,393,600));
  bg.style.opacity='0.66';fade.cancel.mockImplementation(()=>{bg.style.opacity='0.85';});
  touch('touchmove',35,880);
  expect(slide.cancel).toHaveBeenCalledOnce();expect(fade.cancel).toHaveBeenCalledOnce();
  expect(sheet.modalEl.style.transform).toBe('translateY(155px)');
  expect(Number(bg.style.opacity)).toBeCloseTo(.66-.85*25/600);
  touch('touchend',35,890);
  // The inherited 130px must not count toward either distance or flick.
  expect(close).toHaveBeenCalledOnce();
  expect(motions.at(-2)?.frames[0].transform).toBe('translateY(155px)');
  close.mockRestore();sheet.close();for(const m of motions)m.finish();await flush();
 });
 it('resets a suspended parent quietly when a swipe opens a child confirmation',async()=>{
  const {sheet,grabber}=await open(),child=new Sheet({} as never);
  const keep=document.createElement('button');child.contentEl.append(keep);
  const close=vi.spyOn(sheet,'close').mockImplementation(()=>{child.open();keep.focus();});
  const before=motions.length;
  pointer(grabber,'pointerdown',0);pointer(grabber,'pointermove',220,200);pointer(grabber,'pointerup',220,300);
  expect(motions).toHaveLength(before+2);
  expect(sheet.containerEl.inert).toBe(true);expect(document.activeElement).toBe(keep);
  expect(sheet.modalEl.style.transform).toBe('');
  expect(sheet.containerEl.querySelector<HTMLElement>('.modal-bg')!.style.opacity).toBe('');
  close.mockRestore();preference.matches=true;child.close();sheet.close();
 });
 it('resets a veto immediately when motion is reduced',async()=>{
  preference.matches=true;
  const {sheet,grabber}=await open();
  const close=vi.spyOn(sheet,'close').mockImplementation(()=>{});
  pointer(grabber,'pointerdown',0);pointer(grabber,'pointermove',220,200);pointer(grabber,'pointerup',220,300);
  expect(close).toHaveBeenCalledOnce();expect(motions).toHaveLength(0);expect(sheet.modalEl.style.transform).toBe('');
  close.mockRestore();sheet.close();
 });
 it('closes on a flick',async()=>{const {sheet,grabber}=await open();pointer(grabber,'pointerdown',100,0);pointer(grabber,'pointermove',110,5);pointer(grabber,'pointermove',150,20);pointer(grabber,'pointerup',150,22);for(const m of motions)m.finish();await flush();expect(sheet.closes).toBe(1);});
 it('leaves an editing field in the title bar alone',async()=>{const {sheet}=await open();const header=document.createElement('div');header.className='modal-header';const button=document.createElement('input');header.append(button);sheet.modalEl.append(header);pointer(button,'pointerdown',100,0);pointer(button,'pointermove',300,10);expect(sheet.modalEl.style.transform).toBe('');});
});
