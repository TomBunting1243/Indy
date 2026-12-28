import {followQuickNote} from './quick-note-obstruction';
import {bindDesktopFinishFocus} from './desktop-sheet-focus';
import {libraryMotionReduced, onLibraryMotionChange} from './motion-preference';
/** Opt-in Library native presentation. Native Modal retains its focus/keyboard scope. */
import {reportError} from './error-report';
import type {Menu} from 'obsidian';
import {Modal, SuggestModal, FuzzySuggestModal, Platform, Scope, type FuzzyMatch} from 'obsidian';
export type SheetSize = 'content' | 'task';
const active = new WeakMap<Document, MobileSheetPresentation>();
type BindSheet = (root: HTMLElement) => (() => void) | undefined;
const looks = new WeakMap<Modal['app'], BindSheet>();
// Only the adapter's own root opts in. Shared pieces inside other dialogs do not confer ownership.
const publicSheet = [
 '.library-ui:is(.library-match-picker,.library-person-picker,.library-hub-action,.library-waiting-sheet)',
 '.library-ui:is(.library-search,.library-month-jump,.library-finish-modal,.library-title-history)',
 '.library-ui:is(.library-list-add,.library-playlist-add,.library-playlist-suggest)',
 '.library-ui:is(.library-checkup,.library-art-modal,.library-lens-sheet)',
 '.library-ui:is(.library-marginalia-sheet,.library-slotbox-sheet,.library-theater-add,.library-card-sheet)',
 '.library-note-picker,.library-confirm-sheet,.library-shots-modal',
 '.library-list-candidate,.library-game-platform-picker,.library-book-update-picker,.library-tv-episode-picker',
 '.library-wrap-line-picker,.library-connections-hide,.library-theater-film-picker',
].join(',');
/** A modal belongs to an app, including when Obsidian adopts it into a popout. */
export function registerSheetAppearance(app: Modal['app'], bind: BindSheet): () => void {
 const current: BindSheet = root => bind(root);
 looks.set(app,current);
 return () => {if (looks.get(app) === current) looks.delete(app);};
}
/** For Library controls outside the adapter. Release when that control is retired. */
export function bindOwnedRoot(app: Modal['app'], root: HTMLElement): (() => void) | undefined {
 return looks.get(app)?.(root);
}
const presentations = new WeakMap<Modal, MobileSheetPresentation>();
const ownedElements = new WeakSet<HTMLElement>();
const focusResolvers = new WeakMap<HTMLElement,()=>HTMLElement|null>();
const reviewField = '.library-finish-group.is-review textarea, .library-qs-review textarea';
const finishEditor = '.library-finish-modal .library-finish-group.is-review textarea, .library-book-highlight .library-finish-group textarea';
const fieldMaxHeight = '--library-sheet-field-max-height';
export const registerSheetFocusResolver=(control:HTMLElement,resolve:()=>HTMLElement|null):void=>{focusResolvers.set(control,resolve);};
export const sheetFocusResolver=(control:HTMLElement|null):(()=>HTMLElement|null)|undefined=>control?focusResolvers.get(control):undefined;
export class MobileSheetPresentation {
 private unbind?: () => void;
 private releaseDesktopFocus?: () => void;
 releaseAppearance():void {this.releaseDesktopFocus?.();this.releaseDesktopFocus=undefined;this.unbind?.();this.unbind=undefined;}
 private entering=false;
 private animations: Animation[]=[]; private frame=0; private stopped=false; private closing?:Promise<void>;
 private inlineNote?:ReturnType<typeof followQuickNote>;
 private focusedField?:{area:HTMLElement;before?:string;observer?:ResizeObserver;revealed?:string;centered?:{top:number;bottom:number}};
 private cleanup:Array<()=>void>=[]; private moved:HTMLElement[]=[]; private parent?:MobileSheetPresentation;
 private invoker:HTMLElement|null; private focusKey:string|null=null; private win:Window|null=null;
 readonly mobile:boolean;
 constructor(readonly owner:Modal,_size:SheetSize,private resolveInvoker?:()=>HTMLElement|null){
  presentations.set(owner,this);const doc=owner.modalEl.ownerDocument;this.invoker=doc.activeElement as HTMLElement|null;this.focusKey=this.invoker?.id||null;this.resolveInvoker??=sheetFocusResolver(this.invoker);owner.modalEl.inert=false;
  this.mobile=Platform.isMobile||doc.body.classList.contains('is-mobile');if(!this.mobile)return;
  owner.modalEl.inert=false;ownedElements.add(owner.modalEl);owner.modalEl.classList.add('library-mobile-sheet');// Legacy callers may still request content; every owned mobile sheet now shares one available-height shell.
  owner.modalEl.dataset.sheetSize='task';
  const native=owner as Modal&{shouldAnimateOpen?:boolean};if('shouldAnimateOpen' in native)native.shouldAnimateOpen=false;
 }
 present():void{
  const {owner}=this,doc=owner.modalEl.ownerDocument,win=doc.defaultView;
  const bind=looks.get(owner.app);
  if(bind&&!this.stopped&&!this.closing&&!this.unbind&&owner.modalEl.matches(publicSheet)) this.unbind=bind(owner.modalEl);
  if(!win||this.stopped||this.closing)return;
  if(!this.mobile){this.releaseDesktopFocus??=bindDesktopFinishFocus(owner.modalEl);return;}
  // Native open can adopt the modal into the phone sidebar's document.
  this.win=win;
  this.parent=active.get(doc);
  // A child covers its parent: the parent stays under it, inert, so nothing flashes on the way in or out and one scrim dims the page.
  if(this.parent&&this.parent!==this){this.parent.inlineNote?.reset();this.parent.owner.containerEl.classList.add('library-sheet-suspended');this.parent.owner.containerEl.inert=true;owner.containerEl.classList.add('library-sheet-stacked');}
  active.set(doc,this);
  const blockClosing=(event:Event)=>{if(this.closing){event.preventDefault();event.stopImmediatePropagation();}};
  owner.containerEl.addEventListener('click',blockClosing,true);this.cleanup.push(()=>owner.containerEl.removeEventListener('click',blockClosing,true));
  this.layout();this.attachReviewTapAway(doc);this.attachEndCaret(doc);this.attachDrag();
  this.cleanup.push(onLibraryMotionChange(doc, reduced => {if (reduced) this.cancelAnimations();}));
  let expandedPlot:Element|null=null;
  const apply=()=>{this.frame=0;
   if(this.inlineNote?.held())return;
   const vv=win.visualViewport;
   // One viewport owner; innerHeight/100dvh fallback when visualViewport is unavailable.
   // CSS media queries can still report the layout viewport above a phone keyboard.
   const height=vv?.height??win.innerHeight,width=vv?.width??win.innerWidth;
   owner.modalEl.classList.toggle('library-sheet-short',height<=440);
   owner.modalEl.classList.toggle('library-sheet-compact',height<=260&&width>=600);
   const values:Record<string,string>={'--library-sheet-height':`${Math.round(vv?.height??win.innerHeight)}px`,'--library-sheet-width':`${Math.round(vv?.width??win.innerWidth)}px`,'--library-sheet-top':`${Math.round(vv?.offsetTop??0)}px`,'--library-sheet-left':`${Math.round(vv?.offsetLeft??0)}px`,'--jp-vv':`${Math.round(vv?.height??win.innerHeight)}px`,'--jp-vv-top':`${Math.round(vv?.offsetTop??0)}px`};
   for(const [name,value] of Object.entries(values))if(owner.modalEl.style.getPropertyValue(name)!==value)owner.modalEl.style.setProperty(name,value);
   const reading=expandedPlot;expandedPlot=null;
   if(!reading||reading!==doc.activeElement)this.revealFocus(queue);
   if(this.inlineNote&&!this.entering){
    if(this.stopped||this.closing||active.get(doc)!==this||owner.containerEl.inert)this.inlineNote.reset();
    else if(this.inlineNote.update())this.revealFocus(queue);
   }
  };
  const queue=()=>{if(!this.frame&&!this.stopped&&!this.closing)this.frame=win.requestAnimationFrame(apply);};
  if(owner.modalEl.matches('.library-quick-sheet,.library-seen')){
   this.inlineNote=followQuickNote(owner.modalEl,queue,area=>this.watchEndCaret(area,true));
   this.cleanup.push(()=>this.inlineNote?.dispose());
  }
  apply();
  for(const [target,event] of [[win.visualViewport,'resize'],[win.visualViewport,'scroll'],[win,'orientationchange'],[win,'resize']] as const){target?.addEventListener(event,queue);this.cleanup.push(()=>target?.removeEventListener(event,queue));}
  for(const event of ['focusin','focusout','input','select']){owner.contentEl.addEventListener(event,queue);this.cleanup.push(()=>owner.contentEl.removeEventListener(event,queue));}
  if(owner.modalEl.matches('.jp-sheet')){
   // Home/End can keep scrolling the step after the phone has resized. Recheck
   // only the same title field inside its own scroller. A fresh gesture wins.
   const lifetime=new win.AbortController(),options={signal:lifetime.signal,capture:true};
   // A tap focuses Show more before it expands. Don't follow Show less to
   // the end of the synopsis when the queued focus reveal runs this frame.
   owner.contentEl.addEventListener('click',event=>{
    const field=doc.activeElement;
    if(!this.frame||!field||field!==event.target)return;
    expandedPlot=field.matches('.jp.is-compact[data-media-kind] > .jp-peek[role="dialog"] .jp-plot-toggle[aria-expanded="true"]')?field:null;
   },{signal:lifetime.signal});
   const resume=()=>{expandedPlot=null;};
   owner.contentEl.addEventListener('focusout',resume,options);
   owner.contentEl.addEventListener('keydown',resume,options);
   let title:Element|null=null,until=0;
   const watch=()=>{
    const field=doc.activeElement;
    until=win.performance.now()+100;
    title=owner.contentEl.contains(field)&&field?.matches('.jp-step-body input.jp-input')?field:null;
   };
   const cancel=()=>{title=null;};
   owner.contentEl.addEventListener('keydown',event=>{
    if(!event.isComposing&&(event.key==='Home'||event.key==='End'))watch();else cancel();
   },options);
   win.addEventListener('resize',watch,options);
   win.visualViewport?.addEventListener('resize',watch,options);
   for(const event of ['wheel','pointerdown','touchstart','focusout'])owner.contentEl.addEventListener(event,cancel,{...options,passive:true});
   owner.contentEl.addEventListener('scroll',event=>{
    if(!title||title!==doc.activeElement||title.closest('.jp-step-body')!==event.target)return;
    const now=win.performance.now();
    if(now>until){cancel();return;}
    until=now+100;queue();
   },options);
   // A scrollend for our own correction can arrive before the keyboard's
   // inertial scroll finishes. Expire after a quiet gap, before further navigation.
   this.cleanup.push(()=>lifetime.abort());
  }
  this.cleanup.push(()=>this.clearFocusedField());
  const selection=()=>{if(owner.modalEl.contains(doc.activeElement))queue();};doc.addEventListener('selectionchange',selection);this.cleanup.push(()=>doc.removeEventListener('selectionchange',selection));
  // Focus may arrive while the entrance transform is still below the viewport, producing a temporary zero field cap.
  this.entering=true;
  void this.animate(false).then(()=>{this.entering=false;if(!this.stopped&&!this.closing)queue();});
 }
 private layout():void{const {owner}=this;
  const foot=owner.contentEl.querySelector<HTMLElement>('.library-finish-actions, .modal-button-container');if(foot){foot.classList.add('library-mobile-sheet-footer');owner.modalEl.append(foot);this.moved.push(foot);}
 }
 /** Quick note has no outer scroller. Observe the editable box itself, including
  * the second layout pass when the keyboard safe inset changes. */
 private attachEndCaret(doc:Document):void{
  const win=doc.defaultView,{contentEl,modalEl}=this.owner;
  if(!win?.ResizeObserver||!modalEl.matches('.library-finish-modal'))return;
  // A log can have both a review and a separate note. Track their scroll positions independently.
  for(const area of contentEl.querySelectorAll<HTMLTextAreaElement>(
   '.library-quick-note-modal textarea.library-quick-note-input, '+finishEditor))this.cleanup.push(this.watchEndCaret(area));
 }
 private watchEndCaret(area:HTMLTextAreaElement,inline=false):()=>void{
  const doc=area.ownerDocument,win=doc.defaultView!;
  const lifetime=new win.AbortController(),options={signal:lifetime.signal};
  let height=0,width=0,viewport=0,frame=0,composing=false,padding='';
  let endEdit:string|undefined,pausedEnd=false;
  let prior:{text:string;start:number;end:number;direction:string;top:number;atBottom:boolean}|undefined;
  const editing=()=>!area.readOnly&&!area.disabled&&!composing&&doc.activeElement===area&&active.get(doc)===this;
  const atBottom=()=>area.scrollHeight-height-area.scrollTop<=1;
  const endVisible=()=>{
   // Native insertion can stop a few pixels short of the scroll limit. Use
   // the previous final line's midpoint only while following an actual edit.
   if(!inline||endEdit!==area.value)return false;
   const css=win.getComputedStyle(area);
   return area.scrollHeight-height-area.scrollTop<=parseFloat(css.paddingBottom)+parseFloat(css.lineHeight)/2;
  };
  const remember=()=>{
   if(!editing()){prior=undefined;return;}
   if(height!==area.clientHeight||width!==area.clientWidth)return;
   if(inline){
    if(area.selectionStart!==area.value.length){endEdit=undefined;pausedEnd=false;}
    if(pausedEnd)return;
    if(endEdit!==area.value)endEdit=undefined;
   }
   prior={text:area.value,start:area.selectionStart,end:area.selectionEnd,direction:area.selectionDirection,
    top:area.scrollTop,atBottom:atBottom()||endVisible()};
  };
  // A textarea exposes offsets but no line boxes. Measure the active glyph in
  // an inert copy only on shrink; wrapping can change with the side label.
  const revealLine=(offset:number,previousTop:number)=>{
   const range=doc.createRange(),css=win.getComputedStyle(area),line=parseFloat(css.lineHeight);
   if(!range.getBoundingClientRect||!line||line>area.clientHeight-4)return;
   const mirror=doc.createElement('div');
   mirror.inert=true;
   const styles:Record<string,string>={position:'fixed',top:'0',left:'0',visibility:'hidden','pointer-events':'none',
    'box-sizing':'border-box',border:'0',margin:'0',contain:'layout style paint',width:area.clientWidth+'px'};
   for(const key of ['font-family','font-size','font-weight','font-style','line-height','letter-spacing','word-spacing',
    'white-space','overflow-wrap','word-break','tab-size','direction','text-indent','padding'])styles[key]=css.getPropertyValue(key);
   for(const [key,value] of Object.entries(styles))mirror.style.setProperty(key,value);
   const text=doc.createTextNode(area.value);
   mirror.append(text);doc.body.append(mirror);
   try{
    range.setStart(text,offset);range.setEnd(text,offset+1);
    const lineTop=()=>{
     const glyph=range.getBoundingClientRect();
     return glyph.height?glyph.top-mirror.getBoundingClientRect().top-(line-glyph.height)/2:undefined;
    };
    // A reader may have scrolled away before the notice arrived. A late
    // safe inset can also change the line padding without changing width.
    const current=area.clientWidth,geometryChanged=inline&&(width!==current||padding!==styles.padding);
    if(geometryChanged){
     mirror.style.setProperty('width',width+'px');
     mirror.style.setProperty('padding',padding);
    }
    const before=lineTop();
    if(before===undefined||((inline||width===current)&&(before+line<=previousTop||before>=previousTop+height)))return;
    if(geometryChanged){
     mirror.style.setProperty('width',current+'px');
     mirror.style.setProperty('padding',styles.padding);
    }
    const top=geometryChanged?lineTop():before;
    if(top===undefined)return;
    if(top<area.scrollTop+2)area.scrollTop=Math.max(0,top-2);
    else if(top+line>area.scrollTop+area.clientHeight-2)
     area.scrollTop=Math.min(area.scrollHeight-area.clientHeight,top+line+2-area.clientHeight);
   }finally{mirror.remove();}
  };
  const settle=()=>{
   frame=0;
   if(this.stopped||this.closing||lifetime.signal.aborted)return;
   const next=area.clientHeight,visible=win.visualViewport?.height??win.innerHeight;
   if(next>0&&((next<height&&visible<=viewport)||(inline&&width!==area.clientWidth))&&editing()&&prior&&prior.text===area.value
    &&prior.start===area.selectionStart&&prior.end===area.selectionEnd&&prior.direction===area.selectionDirection){
    const limit=area.scrollHeight-next;
    if(prior.start===prior.text.length){
     if(prior.atBottom&&limit-area.scrollTop>1)area.scrollTop=limit;
    }else if(limit>0){
     const backward=prior.direction==='backward'||prior.start===prior.end;
     revealLine(backward?prior.start:prior.end-1,prior.top);
    }
   }
   height=next;width=area.clientWidth;viewport=visible;
   if(inline)padding=win.getComputedStyle(area).padding;
   remember();
  };
  const observer=new win.ResizeObserver(()=>{
   if(!frame&&!lifetime.signal.aborted)frame=win.requestAnimationFrame(settle);
  });
  const release=()=>{
   prior=undefined;endEdit=undefined;
   pausedEnd=inline&&area.selectionStart===area.value.length;
  };
  const edited=()=>{
   if(inline&&editing()){
    pausedEnd=false;
    endEdit=area.selectionStart===area.value.length?area.value:undefined;
   }
   remember();
  };
  area.addEventListener('focus',()=>{if(frame)win.cancelAnimationFrame(frame);release();settle();},options);
  area.addEventListener('input',edited,options);
  area.addEventListener('select',remember,options);
  area.addEventListener('scroll',()=>{
   // A gesture releases tracking. Returning to the end arms the next shrink
   // without moving the field during the gesture.
   if(inline&&area.selectionStart===area.value.length&&height===area.clientHeight&&width===area.clientWidth){
    if(atBottom())pausedEnd=false;
    else if(prior&&area.scrollTop<prior.top){release();return;}
   }
   // Before the first split, the middle-selection check needs the reader's
   // actual scroll position to decide whether the selected line is visible.
   const initialRange=inline&&area.selectionStart!==area.value.length&&!this.owner.modalEl.classList.contains('library-note-beside-actions');
   if(prior||initialRange||(area.selectionStart===area.value.length&&atBottom()))remember();
  },options);
  doc.addEventListener('selectionchange',remember,options);
  area.addEventListener('wheel',event=>{
   // Downward momentum at the limit cannot produce another scroll to rearm us.
   if(event.deltaY>0&&editing()&&area.selectionStart===area.value.length
    &&height===area.clientHeight&&area.scrollHeight>height&&atBottom())return;
   release();
  },{...options,passive:true});
  for(const event of ['blur','touchstart','pointerdown'])area.addEventListener(event,release,{...options,passive:true});
  area.addEventListener('compositionstart',()=>{composing=true;release();},options);
  area.addEventListener('compositionend',()=>{composing=false;edited();},options);
  observer.observe(area);settle();
  return ()=>{lifetime.abort();observer.disconnect();if(frame)win.cancelAnimationFrame(frame);};
 }
 private attachReviewTapAway(doc:Document):void{
  const {owner}=this,body=owner.contentEl;
  const controls='textarea,input,select,button,a,label,summary,[contenteditable],[tabindex]:not([tabindex="-1"]),[role="button"],[role="switch"],[role="checkbox"],[role="link"],[role="slider"],[role="combobox"]';
  const outsideControl=(target:EventTarget|null)=>!(target as Element|null)?.closest?.(controls);
  let tap:{id:number;x:number;y:number;area:HTMLElement;touch:boolean;moved:boolean;released:boolean}|undefined;
  const start=(event:PointerEvent)=>{
   const area=doc.activeElement as HTMLElement|null;
   tap=event.isPrimary&&event.button===0&&area?.matches(reviewField)&&body.contains(area)&&outsideControl(event.target)
    ?{id:event.pointerId,x:event.clientX,y:event.clientY,area,touch:event.pointerType==='touch',moved:false,released:false}:undefined;
  };
  const track=(event:PointerEvent)=>{
   if(tap?.id!==event.pointerId)return;
   if(event.type==='pointercancel'){tap=undefined;return;}
   if(Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>=6)tap.moved=true;
   if(event.type==='pointerup')tap.released=outsideControl(event.target);
  };
  // Some browsers still send a compatibility mouse event after a short touch drag.
  const keepFocus=(event:MouseEvent)=>{
   if(tap?.touch&&tap.moved&&tap.released&&doc.activeElement===tap.area&&outsideControl(event.target))event.preventDefault();
  };
  const dismiss=(event:MouseEvent)=>{
   const gesture=tap;tap=undefined;
   if(!gesture?.released||gesture.moved||event.defaultPrevented||this.stopped||this.closing||active.get(doc)!==this)return;
   if(doc.activeElement===gesture.area&&outsideControl(event.target))gesture.area.blur();
  };
  body.addEventListener('pointerdown',start,true);
  for(const event of ['pointermove','pointerup','pointercancel'] as const)body.addEventListener(event,track,true);
  body.addEventListener('mousedown',keepFocus,true);
  body.addEventListener('click',dismiss);
  this.cleanup.push(()=>{
   body.removeEventListener('pointerdown',start,true);
   for(const event of ['pointermove','pointerup','pointercancel'] as const)body.removeEventListener(event,track,true);
   body.removeEventListener('mousedown',keepFocus,true);
   body.removeEventListener('click',dismiss);
  });
 }
 private clearFocusedField():void{
  const cap=this.focusedField;if(!cap)return;
  cap.observer?.disconnect();
  if(cap.before!==undefined){
   if(cap.before)cap.area.style.setProperty(fieldMaxHeight,cap.before);else cap.area.style.removeProperty(fieldMaxHeight);
  }
  this.focusedField=undefined;
 }
 /** Gesture listeners and policy load only when an owned phone sheet is presented. */
 private attachDrag():void{
  void import('./sheet-swipe').then(({attachSheetSwipe})=>{
   if(this.stopped||this.closing)return;
   const el=this.owner.modalEl,grabber=el.createDiv({cls:'library-sheet-grabber'});el.prepend(grabber);this.moved.push(grabber);
   this.cleanup.push(attachSheetSwipe({el,background:this.owner.containerEl.querySelector<HTMLElement>('.modal-bg'),begin:()=>this.cancelAnimations(),active:()=>!this.stopped&&!this.closing&&active.get(el.ownerDocument)===this&&!this.owner.containerEl.inert,close:()=>{
    this.owner.close();
    // A pending save or a discard confirmation can veto the committed drag.
    if(!this.closing)return 'veto';
   }}));
  }).catch(error=>reportError('runtime',error));
 }
 private revealFocus(queue:()=>void):void{
  const {owner,win}=this,el=owner.modalEl.ownerDocument.activeElement as HTMLElement|null;
  if(this.focusedField?.area!==el)this.clearFocusedField();
  if(!el||!win||!owner.modalEl.contains(el))return;
  // The recovery sheet sizes and reveals the selected draft and warning together.
  // Selection events must not scroll the warning back under the actions.
  if(el.matches('.library-quick-note-modal textarea[readonly]')&&el.nextElementSibling?.matches('[role="status"]')){
   this.clearFocusedField();return;
  }
  // The Add picker moves its active option into view on keyboard navigation.
  // Revealing the entire listbox after a selection would scroll back to row one.
  if(el.matches('.jp-results > [role="listbox"]'))return;
  let body=el.parentElement;
  while(body&&body!==owner.modalEl){
   const overflow=win.getComputedStyle(body).overflowY;
   if(body.matches('.jp-step-body,.jp-results,.jp-peek-card,.prompt-results')||overflow==='auto'||overflow==='scroll')break;
   body=body.parentElement;
  }
  if(!body||body===owner.modalEl)return;
  const box=body.getBoundingClientRect(),vv=win.visualViewport;
  // Preview overlays cover the Add footer. Reveal links above the card's own
  // sticky actions, but give Close and Deselect the entire card viewport.
  const card=el.closest<HTMLElement>('.jp-peek-card');
  // With receipts the Add root scrolls behind its sticky header. The footer
  // travels with the fields, unlike the actions on a preview or step.
  const picker=body.matches('.jp.is-compact[data-media-kind]:not(.jp-step)')?body:null;
  const head=picker?.querySelector<HTMLElement>(':scope > .jp-head');
  const sticky=head&&win.getComputedStyle(head).position==='sticky'?head:null;
  const band=sticky&&!sticky.contains(el)?sticky.getBoundingClientRect().bottom:undefined;
  const foot=card?card.querySelector<HTMLElement>('.jp-peek-actions')
   :sticky?picker?.querySelector<HTMLElement>(':scope > .jp-foot')
   :owner.modalEl.querySelector<HTMLElement>('.library-mobile-sheet-footer,.jp-step>.jp-foot,.jp>.jp-foot');
  const beside=owner.modalEl.classList.contains('library-note-beside-actions');
  const footerTop=beside||(card||sticky)&&foot?.contains(el)?undefined:foot?.getBoundingClientRect().top;
  const bottom=Math.min(box.bottom,(vv?.offsetTop??0)+(vv?.height??win.innerHeight),footerTop&&footerTop>box.top?footerTop:Infinity);
  const top=Math.max(box.top,vv?.offsetTop??0,band??box.top);
  // A definite pixel cap keeps inline textareas inside the actual visible scroll body.
  // Native textarea scrolling then reveals end/middle selections without growing beneath the keyboard.
  const seenEditor=el.matches('.library-seen .library-qs-note textarea, .library-seen .library-qs-review textarea');
  const quick=el.matches('.library-quick-sheet .library-qs-note textarea.library-quick-note-input');
  const title=el.matches('.library-slotbox-sheet .setting-item-control input[type="text"][aria-label="Title"]');
  const name=el.matches('.library-seen .library-seen-source-detail:not([hidden]) input');
  const review=el.matches(finishEditor+', .library-book-highlight .library-finish-group input[type="text"]');
  const template=el.matches('.library-document-editor .library-document-writing-row > textarea');
  const writing=seenEditor||quick||review||title||name||template||el.matches('.library-slotbox-sheet .library-slotbox-thought > label > textarea');
  const compact=writing&&owner.modalEl.classList.contains('library-sheet-compact');
  const textarea=el.tagName==='TEXTAREA';
  const phrase=el.matches('.library-tv-date-phrase input');
  const stackedReview=review&&!compact&&el.matches('.library-finish-group.is-review textarea');
  const setting=phrase||stackedReview||el.matches('.library-qs-length input')?el.closest('.setting-item'):null;
  if(!this.focusedField&&(textarea||writing||setting)){
   this.focusedField={area:el,before:textarea?el.style.getPropertyValue(fieldMaxHeight):undefined};
   // The keyboard viewport can settle before the host applies its safe insets.
   // Observe the scroller, never the field whose size we are changing.
   const Observer=el.ownerDocument.defaultView?.ResizeObserver;
   if((writing||setting)&&Observer){
    const observer=new Observer(()=>{
     if(this.focusedField?.area!==el||this.stopped||this.closing)return;
     if(setting||seenEditor||name||quick||review||template||owner.modalEl.classList.contains('library-sheet-compact'))queue();
    });
    // Expiring Undo can hand scrolling back to the Seen page without
    // resizing its parent. Either box can change while the same field owns focus.
    const page=el.closest('.library-seen .library-one-page');
    if(page){observer.observe(page);observer.observe(owner.contentEl);}
    else observer.observe(body);
    // A parsed date can add a second line after the input event.
    if(setting&&!textarea)observer.observe(setting);
    this.focusedField.observer=observer;
   }
  }
  if(textarea){
   // Compact Seen editors use 4px above and below the field instead of 8px.
   let padding=compact&&seenEditor?8:16;
   if(stackedReview&&setting&&owner.modalEl.classList.contains('library-sheet-short')){
    // Reserve the actual label, gap and row padding above a resumed review.
    const extra=setting.getBoundingClientRect().height-el.getBoundingClientRect().height;
    if(bottom-top-extra>=44)padding=Math.max(padding,extra);
   }
   const available=Math.min(beside?56:Infinity,Math.max(0,Math.floor(bottom-top-padding)));
   const value=`${compact&&(quick||seenEditor)&&available<56?44:available}px`;
   if(el.style.getPropertyValue(fieldMaxHeight)!==value)el.style.setProperty(fieldMaxHeight,value);
  }
  // The moving sheet can put every field below the viewport. Reveal it once at
  // the resting position instead of scrolling the first actions out of sight.
  if(this.entering)return;
  const field=el.getBoundingClientRect();
  // In the compact grid the label and control share a row. Keep it stationary
  // during caret navigation, leaving longer drafts to scroll inside the field.
  const row=(setting??(compact?el.closest('.setting-item'):null))?.getBoundingClientRect();
  const tracked=this.focusedField;
  if((!compact||(!title&&!beside))&&tracked)tracked.centered=undefined;
  if(setting&&row&&tracked){
   // Selection changes alone must not undo a manual scroll within this layout.
   const layout=[top,bottom,row.height,Math.round(row.top+body.scrollTop),field.height].join('/');
   if(tracked.revealed===layout&&field.top>=top&&field.bottom<=bottom)return;
   tracked.revealed=layout;
  }
  if(row&&row.height>0&&row.height<=bottom-top&&row.top<=field.top&&row.bottom>=field.bottom){
   // Center Title or the split editor once per visible geometry. Selection changes must not
   // recenter it after the reader has scrolled the row themselves.
   if((title||beside)&&tracked&&(tracked.centered?.top!==top||tracked.centered.bottom!==bottom)){
    tracked.centered={top,bottom};
    body.scrollTop+=(row.top+row.bottom-top-bottom)/2;
    return;
   }
   if(row.bottom>bottom+0.5)body.scrollTop+=row.bottom-bottom;
   else if(row.top<top-0.5)body.scrollTop+=row.top-top;
   return;
  }
  if(setting){
   const feedback=setting.querySelector(phrase?'[role="status"]':'button')?.getBoundingClientRect();
   const end=feedback?.height?Math.max(field.bottom,feedback.bottom):field.bottom;
   const target=end-field.top+8<=bottom-top?end:field.bottom;
   if(target-field.top+8<=bottom-top){
    if(target>bottom-4)body.scrollTop+=target-bottom+4;
    else if(field.top<top+4)body.scrollTop+=field.top-top-4;
    return;
   }
  }
  // Oversized non-text fields own their inner scrolling; never oscillate the outer body between their ends.
  if(field.height>bottom-top){if(field.top<top||field.top>bottom-44)body.scrollTop+=field.top-top;return;}
  // The inline note can fit even when its row padding cannot. Leave equal
  // room on both sides so repeated reveals don't clip alternate edges.
  const free=band===undefined&&!beside;
  const inlineNote=free&&compact&&(quick||seenEditor)&&el.matches('.library-qs-note > textarea.library-quick-note-input');
  const margin=inlineNote?Math.max(0,Math.min(8,(bottom-top-field.height)/2)):free?8:0;
  const tolerance=inlineNote?0.5:0;
  if(field.bottom>bottom+tolerance)body.scrollTop+=field.bottom-bottom+margin;
  else if(field.top<top-tolerance)body.scrollTop-=top-field.top+margin;
 }
 private cancelAnimations():void{for(const a of this.animations)a.cancel();this.animations=[];}
 private animate(exit:boolean):Promise<void>{const {owner,win}=this,transform=win?.getComputedStyle(owner.modalEl).transform;this.cancelAnimations();if(!win||libraryMotionReduced(this.owner.modalEl)||typeof owner.modalEl.animate!=='function')return Promise.resolve();const css=win.getComputedStyle(owner.modalEl);
  const duration=(name:string,fallback:number)=>{const value=css.getPropertyValue(name).trim(),n=parseFloat(value);return Number.isFinite(n)?n*(value.endsWith('ms')?1:1000):fallback;},easing=css.getPropertyValue('--folio-ease').trim()||'cubic-bezier(.2,.8,.2,1)';
  this.animations.push(owner.modalEl.animate(exit?[{transform:transform||'none'},{transform:'translateY(100%)'}]:[{transform:'translateY(100%)'},{transform:'none'}],{duration:duration(exit?'--folio-motion-move':'--folio-motion-settle',exit?160:240),easing,fill:'both'}));
  const bg=owner.containerEl.querySelector<HTMLElement>('.modal-bg');if(bg&&typeof bg.animate==='function'){const opacity=win.getComputedStyle(bg).opacity;this.animations.push(bg.animate(exit?[{opacity},{opacity:0}]:[{opacity:0},{opacity}],{duration:duration('--folio-motion-fade',120),easing,fill:'both'}));}return Promise.all(this.animations.map(a=>a.finished.catch(()=>undefined))).then(()=>undefined);
 }
 settledClose():Promise<void>|undefined{return this.closing;}
 close(finish:()=>void):Promise<void>{
  if(this.closing)return this.closing;
  // Set the latch before finishing: native onClose can re-enter close.
  this.owner.modalEl.inert=true;
  // A native transient scope blocks the real registered Enter/Mod+Enter/Suggest handlers until native close pops its scope.
  const keymap=this.owner.app?.keymap;
  if(this.mobile&&keymap&&typeof Scope==='function'){
   const guard=new Scope();guard.register(null,null,event=>{event.preventDefault();return false;});keymap.pushScope(guard);
   this.cleanup.push(()=>keymap.popScope(guard));
  }
  let resolve!:()=>void;this.closing=new Promise<void>(done=>{resolve=done;});
  const complete=()=>{if(this.stopped)return;this.stopped=true;presentations.delete(this.owner);ownedElements.delete(this.owner.modalEl);
   this.releaseAppearance();
   if(this.frame)this.win?.cancelAnimationFrame(this.frame);for(const remove of this.cleanup)remove();this.cleanup=[];this.cancelAnimations();
   const native=this.owner as Modal&{isAnimated?:boolean};if(this.mobile&&'isAnimated' in native)native.isAnimated=false;
   try{finish();}finally{
    for(const el of this.moved)el.remove();this.moved=[];
    const doc=this.owner.modalEl.ownerDocument,ownsFocus=active.get(doc)===this;
    if(ownsFocus){active.delete(doc);if(this.parent&&!this.parent.stopped){this.parent.owner.containerEl.classList.remove('library-sheet-suspended');this.parent.owner.containerEl.inert=false;active.set(doc,this.parent);}}
    const focus=this.invoker?.isConnected?this.invoker:this.resolveInvoker?.()??(this.focusKey?doc.getElementById(this.focusKey):null);
    if(ownsFocus&&focus?.isConnected)focus.focus({preventScroll:true});resolve();
   }
  };
  if(!this.mobile||libraryMotionReduced(this.owner.modalEl)||typeof this.owner.modalEl.animate!=='function')complete();else void this.animate(true).then(complete);
  return this.closing;
 }

}
/** Constructor adapters opt in explicitly. Never patch Obsidian globally. */
export class MobileModal extends Modal {
 protected sheetSize:SheetSize='task';protected resolveInvoker?:()=>HTMLElement|null;private presentation?:MobileSheetPresentation;private opened=false;private openGeneration=0;private disposed=false;
 open():void{if(this.opened||this.disposed)return;const generation=++this.openGeneration,pending=active.get(this.modalEl.ownerDocument)?.settledClose();if(pending){void pending.then(()=>{if(generation===this.openGeneration&&!this.disposed)this.open();});return;}this.opened=true;this.presentation=new MobileSheetPresentation(this,this.sheetSize,this.resolveInvoker);super.open();this.presentation?.present();}
 close():void{this.openGeneration++;if(!this.opened)return;const finish=()=>{this.presentation?.releaseAppearance();super.close();this.opened=false;this.presentation=undefined;};if(this.presentation?.mobile)void this.presentation.close(finish);else finish();}
 dispose():void{this.disposed=true;this.close();}
 whenClosed():Promise<void>{this.openGeneration++;return this.presentation?.close(()=>{super.close();this.opened=false;this.presentation=undefined;})??Promise.resolve();}
}
export abstract class MobileSuggestModal<T> extends SuggestModal<T> {
 private presentation?:MobileSheetPresentation;private opened=false;private openGeneration=0;private disposed=false;
 open():void{if(this.opened||this.disposed)return;const generation=++this.openGeneration,pending=active.get(this.modalEl.ownerDocument)?.settledClose();if(pending){void pending.then(()=>{if(generation===this.openGeneration&&!this.disposed)this.open();});return;}this.opened=true;this.presentation=new MobileSheetPresentation(this,'task');super.open();this.presentation?.present();}
 selectSuggestion(value:T,event:MouseEvent|KeyboardEvent):void{if(!this.opened||this.presentation?.settledClose())return;super.selectSuggestion(value,event);}
 dispose():void{this.disposed=true;this.close();}
 close():void{this.openGeneration++;if(!this.opened)return;const finish=()=>{this.presentation?.releaseAppearance();super.close();this.opened=false;this.presentation=undefined;};if(this.presentation?.mobile)void this.presentation.close(finish);else finish();}
}
export abstract class MobileFuzzySuggestModal<T> extends FuzzySuggestModal<T> {
 private presentation?:MobileSheetPresentation;private opened=false;private openGeneration=0;private disposed=false;
 open():void{if(this.opened||this.disposed)return;const generation=++this.openGeneration,pending=active.get(this.modalEl.ownerDocument)?.settledClose();if(pending){void pending.then(()=>{if(generation===this.openGeneration&&!this.disposed)this.open();});return;}this.opened=true;this.presentation=new MobileSheetPresentation(this,'task');super.open();this.presentation?.present();}
 selectSuggestion(value:FuzzyMatch<T>,event:MouseEvent|KeyboardEvent):void{if(!this.opened||this.presentation?.settledClose())return;super.selectSuggestion(value,event);}
 dispose():void{this.disposed=true;this.close();}
 close():void{this.openGeneration++;if(!this.opened)return;const finish=()=>{this.presentation?.releaseAppearance();super.close();this.opened=false;this.presentation=undefined;};if(this.presentation?.mobile)void this.presentation.close(finish);else finish();}
}

export class MobileTaskModal extends MobileModal {protected sheetSize:SheetSize='task';}
/** Optional compatibility injection: old scripts ignore it; new scripts with old plugins keep native fallback. */
export const mobileSheet = {
 Modal: MobileTaskModal,
 owns(owner:Modal):boolean {return presentations.get(owner)?.mobile===true;},
 ownsElement(el:HTMLElement):boolean {return ownedElements.has(el);},
 attach(owner:Modal,size:SheetSize='task'):boolean {
  if(presentations.has(owner))return presentations.get(owner)!.mobile;
  const presentation=new MobileSheetPresentation(owner,size);if(!presentation.mobile)return false;
  const close=owner.close.bind(owner);owner.close=()=>{void presentation.close(()=>{owner.close=close;close();});};
  queueMicrotask(()=>presentation.present());return true;
 },
};
export function withMobileSheetApi<T extends object>(api:T):T&{mobileSheet:typeof mobileSheet}{return {...api,mobileSheet};}

/** Library-owned native More is an explicit opt-in to the same lazy gesture policy. */
export function enableMenuSwipe(menu:Menu,doc:Document):void {
 if(!Platform.isMobile&&!doc.body.classList.contains('is-mobile'))return;
 void import('./sheet-swipe').then(({attachMenuSwipe})=>attachMenuSwipe(menu,doc)).catch(error=>reportError('runtime',error));
}
