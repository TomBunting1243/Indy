import {Notice,setIcon,type App} from 'obsidian';
import type {TimelineModel} from './bases-timeline';
import {coverInset} from './cover-inset';
import {CM_SCROLLER} from './host-seams';
import {MobileSuggestModal} from './mobile-sheet';

export interface MonthTarget {key:string;label:string;count:number;}
/** Newest first, as drawn; Undated last when present. Grouped Timelines have no targets. */
export function monthTargets(model:TimelineModel):MonthTarget[] {
    if(model.nativeGroups||model.months.length<2)return [];
    const out=model.months.map(month=>({key:month.key,label:month.label,count:month.rows.length}));
    if(model.undated.length)out.push({key:'undated',label:'Undated',count:model.undated.length});
    return out;
}
/** Every typed word must appear in the label or the yyyy-mm key. */
export function matchMonths(targets:readonly MonthTarget[],query:string):MonthTarget[] {
    const words=query.toLowerCase().split(/\s+/u).filter(Boolean);
    return targets.filter(target=>{const hay=`${target.label} ${target.key}`.toLowerCase();return words.every(word=>hay.includes(word));});
}

/** A picker opened before a redraw reaches the new rendered Timeline. */
const live=new WeakMap<HTMLElement,(key:string)=>boolean>();
export function setLiveJump(container:HTMLElement,jump:((key:string)=>boolean)|null):void {if(jump)live.set(container,jump);else live.delete(container);}

export class MonthJumpPicker extends MobileSuggestModal<MonthTarget> {
    private chosen?:MonthTarget;
    constructor(app:App,private container:HTMLElement,private targets:MonthTarget[],private trigger:HTMLElement){
        super(app);this.setPlaceholder('Jump to month');this.emptyStateText='No matching month';this.limit=Math.max(1,targets.length);
        this.modalEl.addClass('library-ui','library-month-jump');
    }
    getSuggestions(query:string):MonthTarget[] {return matchMonths(this.targets,query);}
    renderSuggestion(target:MonthTarget,el:HTMLElement):void {
        el.addClass('library-month-jump-item');
        el.createSpan({cls:'library-month-jump-label',text:target.label});
        el.createSpan({cls:'library-month-jump-count',text:target.count.toLocaleString()});
    }
    onChooseSuggestion(target:MonthTarget):void {
        this.chosen=target;
    }
    onClose():void {
        super.onClose();
        // Native selection may call close first. Wait for both the choice callback
        // and the mobile sheet's final focus restoration before aligning the heading.
        this.container.ownerDocument.defaultView?.setTimeout(()=>{
            const target=this.chosen;
            if(!target){if(this.trigger.isConnected)this.trigger.focus({preventScroll:true});return;}
            const jump=live.get(this.container);if(!jump||!this.container.isConnected)return;
            if(!jump(target.key))new Notice(`Nothing in ${target.label} right now`);
        },0);
    }
}

/** The visible chevron after a heading's label. */
export function jumpChevron(parent:HTMLElement):void {
    const icon=parent.createSpan({cls:'library-timeline-jump-chevron',attr:{'aria-hidden':'true'}});setIcon(icon,'chevron-down');
}

export type MonthJumpClamp='top'|'bottom'|null;
/** Re-align to the reachable scroll target; two stable frames then focus the heading's button.
 * Gives up after forty frames or any user input. Returns a cancel. */
export function settleAtTop(container:HTMLElement,align:(inset:number)=>boolean,heading:()=>HTMLElement|null,done:(arrived:boolean,clamped:MonthJumpClamp)=>void):()=>void {
    const doc=container.ownerDocument,win=doc.defaultView!;
    let frame=0,frames=0,steady=0,inset=8,lastScroll=Number.NaN,lastTarget=Number.NaN,stopped=false,clamped:MonthJumpClamp=null;
    const stop=(arrived:boolean)=>{if(stopped)return;stopped=true;win.cancelAnimationFrame(frame);for(const type of INPUTS)doc.removeEventListener(type,cancel,true);done(arrived,arrived?clamped:null);};
    const cancel=()=>stop(false);
    for(const type of INPUTS)doc.addEventListener(type,cancel,{capture:true,passive:true});
    const tick=()=>{
        if(stopped)return;if(!container.isConnected||++frames>40){stop(false);return;}
        const el=heading(),self=container.scrollHeight>container.clientHeight+1&&/^(auto|scroll)$/u.test(win.getComputedStyle(container).overflowY);
        const page=self?container:container.closest<HTMLElement>('.markdown-preview-view, '+CM_SCROLLER)??container;
        if(el){
            inset=Math.max(inset,8+coverInset(container.closest<HTMLElement>('.workspace-leaf-content')??doc.body,page,el));
            const top=el.getBoundingClientRect().top-page.getBoundingClientRect().top;
            const scroll=page.scrollTop,desired=scroll+top-inset,max=Math.max(0,page.scrollHeight-page.clientHeight),target=Math.min(max,Math.max(0,desired));
            clamped=desired<0?'top':desired>max?'bottom':null;
            if(Math.abs(scroll-target)<=1&&Math.abs(scroll-lastScroll)<=1&&Math.abs(target-lastTarget)<=1){if(++steady>=2){el.querySelector<HTMLElement>('.library-timeline-jump')?.focus({preventScroll:true});stop(true);return;}}
            else{steady=0;align(inset);}
            lastScroll=scroll;lastTarget=target;
        }else align(inset);
        frame=win.requestAnimationFrame(tick);
    };
    align(inset);frame=win.requestAnimationFrame(tick);
    return ()=>stop(false);
}
const INPUTS=['wheel','touchstart','pointerdown','keydown'] as const;
