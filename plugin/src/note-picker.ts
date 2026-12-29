import {setIcon,type App} from 'obsidian';
import {MobileSuggestModal} from './mobile-sheet';

export interface PickerRow {warning?:boolean;value:string|undefined;label:string;on:boolean;}
const typed=(text:string)=>text.trim().toLowerCase().replace(/−/gu,'-');

/** Type to filter, Return to choose: there's no chip under a command to anchor the header's menu to, and the palette and phone toolbar start from the keyboard. */
export class NotePicker extends MobileSuggestModal<PickerRow> {
 private readonly titles=new Map<PickerRow,HTMLElement>();
 private stop?:()=>void;
 constructor(app:App,placeholder:string,private rows:PickerRow[],private pick:(row:PickerRow)=>void,
  private readonly watchLabels?:(update:()=>void)=>()=>void){super(app);this.setPlaceholder(placeholder);this.modalEl.addClass('library-note-picker');}
 // An exact match leads, so "a" then Return is A rather than A+.
 getSuggestions(query:string):PickerRow[]{
  const text=typed(query);
  const names=(row:PickerRow)=>this.watchLabels?[typed(row.label),typed(row.value??'')]:[typed(row.label)];
  return this.rows.filter(row=>names(row).some(name=>name.includes(text)))
   .sort((a,b)=>Number(names(b).includes(text))-Number(names(a).includes(text)));
 }
 renderSuggestion(row:PickerRow,el:HTMLElement):void{el.addClass('mod-complex');if(row.warning)el.addClass('mod-warning');const title=el.createDiv({cls:'suggestion-content'}).createDiv({cls:'suggestion-title',text:row.label});
  if(this.watchLabels){
   this.titles.set(row,title);
   this.stop??=this.watchLabels(()=>{for(const [item,node] of this.titles)node.textContent=item.label;});
  }
  if(row.on){const aux=el.createDiv({cls:'suggestion-aux'});setIcon(aux.createSpan({cls:'suggestion-flair'}),'check');aux.createSpan({cls:'library-visually-hidden',text:'Current'});}}
 onClose():void{this.stop?.();this.stop=undefined;this.titles.clear();super.onClose?.();}
 onChooseSuggestion(row:PickerRow):void{this.pick(row);}
}
