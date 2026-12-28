import {readFileSync} from 'node:fs';
import {discardDraft} from './discard-draft';
import {beforeEach,describe,it,expect,vi} from 'vitest';
import {TFolder,createMockApp,installObsidianDom,Notice} from './obsidian-mock';
import type {App,Component,TFile} from 'obsidian';
vi.mock('obsidian',async original=>{
 const base=await original<object>();
 class Button {buttonEl:HTMLButtonElement;constructor(parent:HTMLElement){this.buttonEl=parent.createEl('button');}setButtonText(value:string){this.buttonEl.textContent=value;return this;}setDisabled(value:boolean){this.buttonEl.disabled=value;return this;}setCta(){this.buttonEl.classList.add('mod-cta');return this;}onClick(fn:()=>void){this.buttonEl.onclick=fn;return this;}}
 class Modal {containerEl=document.createElement('div');modalEl=this.containerEl.createDiv({cls:'modal'});contentEl=this.modalEl.createDiv({cls:'modal-content'});titleEl=this.modalEl.createEl('h2');scope={register:vi.fn()};constructor(public app:unknown){this.modalEl.createEl('button',{cls:'modal-close-button',text:'Close'}).onclick=()=>this.close();}setTitle(title:string){this.titleEl.textContent=title;}open(){document.body.append(this.containerEl);this.onOpen();}close(){this.onClose();this.containerEl.remove();}onOpen(){}onClose(){}}
 class Setting {settingEl:HTMLElement;controlEl:HTMLElement;constructor(parent:HTMLElement){this.settingEl=parent.createDiv({cls:'setting-item'});this.controlEl=this.settingEl.createDiv();}setName(value:string){this.settingEl.createDiv({cls:'setting-item-name',text:value});return this;}setDesc(value:string){this.settingEl.createDiv({cls:'setting-item-description',text:value});return this;}addButton(fn:(button:Button)=>unknown){fn(new Button(this.controlEl));return this;}addSearch(fn:(search:unknown)=>unknown){const inputEl=this.controlEl.createEl('input',{attr:{type:'search'}});const component={inputEl,setPlaceholder:(value:string)=>{inputEl.placeholder=value;return component;},onChange:(changed:(value:string)=>void)=>{inputEl.oninput=()=>changed(inputEl.value);return component;}};fn(component);return this;}}
 class SuggestModal extends Modal {
  inputEl = this.modalEl.createEl('input');
  emptyStateText = '';
  setPlaceholder(text:string){this.inputEl.placeholder=text;}
  getSuggestions(_query:string):TFile[]{return [];}
  renderSuggestion(_file:TFile,_row:HTMLElement){}
  onOpen(){
   this.inputEl.addEventListener('input',()=>{
    this.contentEl.replaceChildren();
    const files=this.getSuggestions(this.inputEl.value);
    for(const file of files)this.renderSuggestion(file,this.contentEl.createDiv());
    if(!files.length)this.contentEl.createDiv({cls:'suggestion-empty',text:this.emptyStateText});
   });
  }
 }
 return {...base,Modal,SuggestModal,ButtonComponent:Button,Setting};
});
vi.mock('../src/undo-toast',()=>({undoToast:vi.fn()}));
import {undoToast} from '../src/undo-toast';
import {openTheaterPicker as openPicker} from '../src/theater-picker';
import {mountTheaterHeader} from '../src/theater';
import {MobileModal} from '../src/mobile-sheet';
import {openMovieLogSheet,type FinishSheet} from '../src/movie-log-sheet';
import type {TheaterSeed,TheaterServiceFactory,TheaterReceipt} from '../src/theater-create';
import type {MovieLogDraft} from '../src/production-bridge-movie';
const openTheaterPicker=(app:App,factory:TheaterServiceFactory,signal?:AbortSignal)=>openPicker(app,factory,signal,undefined,()=>'Cinema/Features');
const root='Cinema/Features/Theaters/';
const seed:TheaterSeed={noteName:'Sample Cinema',officialName:'Sample Cinema Theater',addressLine:'12 Example Avenue',latitude:'21.101',longitude:'-38.102'};
const body=`---\nType: Movie Theater\nOfficial Name: Sample Cinema Theater\nAddress: 12 Example Avenue\ncoordinates: ["21.101", "-38.102"]\n---\n`;
const settle=async()=>{for(let i=0;i<24;i++)await Promise.resolve();};
const button=(text:string)=>[...document.querySelectorAll<HTMLButtonElement>('button')].find(node=>node.textContent===text)!;
const row=()=>document.querySelector<HTMLButtonElement>('.library-theater-row')!;
const change=(node:HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement,value:string)=>{node.value=value;node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));};
beforeEach(()=>{vi.clearAllMocks();Notice.shown.length=0;installObsidianDom();document.body.empty();});
function services(){const h=createMockApp(),create=vi.fn(async(app:App,value:TheaterSeed)=>({file:await app.vault.create(root+value.noteName+'.md',body),created:true})),search=vi.fn(async()=>[seed]);const factory:TheaterServiceFactory=app=>({searchTheaters:search,createOrUpdateTheaterNote:value=>create(app,value)});h.files.set('Cinema/Features',new TFolder('Cinema/Features'));
 Object.assign(h.raw.metadataCache,{getFileCache:(file:TFile)=>({frontmatter:{Type:h.texts.get(file.path)?.includes('Type: Movie Theater')?'Movie Theater':'Movie'}})});
 return {...h,create,search,factory};}
describe('theater film inventory and search',()=>{
 const empty=()=>document.querySelector('.library-theater-film-picker .suggestion-empty')?.textContent;
 const filter=(value:string)=>change(document.querySelector<HTMLInputElement>('.library-theater-film-picker input')!,value);
 function inventory(){
  const h=services(),venue=h.addFile(root+'Sample Cinema.md',body) as unknown as TFile;
  const path='Cinema/Features',film=h.addFile(path+'/Harbor.md','---\nType: Movie\n---\n');
  Object.assign(h.app.vault,{configDir:'.obsidian',getFolderByPath:(key:string)=>h.files.get(key)??null});
  h.raw.metadataCache.getFileCache=file=>({frontmatter:file.path===venue.path?{Type:'Movie Theater',Address:'12 Example Avenue'}:{Type:'Movie'}});
  let revision=1;
  const readMediaFolders=()=>({revision,selection:{version:1 as const,paths:{movie:path}}});
  const logWatch=vi.fn(),scans=vi.spyOn(h.app.vault,'getMarkdownFiles');
  const mount=()=>mountTheaterHeader(document.body.createDiv(),venue,{} as Component,{app:h.app,logWatch,readMediaFolders});
  return {h,film,mount,logWatch,scans,revise:()=>{revision++;},replace:()=>h.files.set(path,new TFolder(path))};
 }
 it.each(['revise','replace'] as const)('reports stale folder scope after opening the picker (%s)',async action=>{
  const state=inventory();
  await state.mount();
  button('Log a watch here').click();
  expect(document.querySelector('.library-theater-film-choice')?.textContent).toContain('Harbor');
  const count=state.scans.mock.calls.length;
  state[action]();
  for(const query of ['Other','  ','Harbor']){
   filter(query);
   expect(empty()).toBe('The movie folder or note changed. Reopen the film picker.');
   expect(document.querySelector('.library-theater-film-choice')).toBeNull();
  }
  expect(state.scans).toHaveBeenCalledTimes(count);
  expect(state.logWatch).not.toHaveBeenCalled();
  expect(state.h.writes).toEqual([]);
 });
 it('keeps the address and reports an unreadable shelf when settings change during a film read',async()=>{
  const {h,film,mount,revise,scans}=inventory();
  let finish!:(text:string)=>void;
  const deferred=new Promise<string>(resolve=>{finish=resolve;});
  const read=vi.spyOn(h.app.vault,'cachedRead').mockReturnValueOnce(deferred);
  const pending=mount();
  await settle();
  expect(read).toHaveBeenCalledExactlyOnceWith(film);
  revise();
  finish(h.texts.get(film.path)!);
  await pending;
  expect(document.querySelector('.library-theater-status')?.textContent).toBe('Watches could not be read');
  expect(document.querySelector('.library-header-facts')?.textContent).not.toContain('0 visits');
  expect(document.querySelector('.library-theater-location')?.textContent).toContain('12 Example Avenue');
  expect(scans).toHaveBeenCalledTimes(1);
  expect(h.writes).toEqual([]);
 });
 it.each([
  ['unavailable','The Movies folder is unavailable. Check Media folders in Settings → Library.'],
  ['unknown','Couldn’t read the Movies folder. Try again.'],
  ['empty','No films available to log.'],
 ])('distinguishes an %s inventory without falling back or rescanning',async(state,message)=>{
  const h=services(),venue=h.addFile(root+'Sample Cinema.md',body) as unknown as TFile;
  h.raw.metadataCache.getFileCache=file=>({frontmatter:file.path===venue.path?{Type:'Movie Theater',Address:'12 Example Avenue'}:{Type:'Movie'}});
  h.addFile('Library/Movies/Decoy.md','---\nType: Movie\n---\n');
  const path='Cinema/Features';
  Object.assign(h.app.vault,{configDir:'.obsidian',getFolderByPath:(key:string)=>h.files.get(key)??null});
  const scans=vi.spyOn(h.app.vault,'getMarkdownFiles'),reads=vi.spyOn(h.app.vault,'cachedRead'),logWatch=vi.fn();
  const readMediaFolders=vi.fn(()=>{
   if(state==='unknown')throw Error('Private settings failure');
   return {revision:1,selection:{version:1 as const,paths:{movie:state==='empty'?path:'Missing'}}};
  });
  // The mock renders link text but does not copy Obsidian's top-level href option.
  const create=vi.spyOn(HTMLElement.prototype,'createEl');
  try{
   await mountTheaterHeader(document.body.createDiv(),venue,{} as Component,{app:h.app,logWatch,readMediaFolders});
   const location=document.querySelector('.library-theater-shelf + .library-theater-location');
   expect(location?.querySelector('div')?.textContent).toBe('12 Example Avenue');
   expect(location?.querySelector('a')?.textContent).toBe('Open in maps');
   expect(create).toHaveBeenCalledWith('a',expect.objectContaining({text:'Open in maps',href:'https://maps.apple.com/?q=12%20Example%20Avenue'}));
  }finally{create.mockRestore();}
  expect(document.querySelector('.library-theater-status')?.textContent).toBe(state==='empty'?'No watches logged here':'Watches could not be read');
  button('Log a watch here').click();
  expect(empty()).toBe(message);
  for(const query of ['Decoy','  ','']){filter(query);expect(empty()).toBe(message);}
  // Failed captures stay failed. A valid empty scope is rechecked for each presentation.
  expect(readMediaFolders).toHaveBeenCalledTimes(state==='empty'?7:2);
  expect(scans).toHaveBeenCalledTimes(state==='empty'?2:0);
  expect(reads).not.toHaveBeenCalled();
  expect(logWatch).not.toHaveBeenCalled();
  expect(h.writes).toEqual([]);
 });
 it('restores rows after a miss and stops offering a displaced film',async()=>{
  const h=services(),venue=h.addFile(root+'Sample Cinema.md',body) as unknown as TFile;
  const film=h.addFile('Library/Movies/Harbor.md','---\nType: Movie\n---\n');
  const logWatch=vi.fn(),scans=vi.spyOn(h.app.vault,'getMarkdownFiles');
  await mountTheaterHeader(document.body.createDiv(),venue,{} as Component,{app:h.app,logWatch});
  button('Log a watch here').click();
  const opened=scans.mock.calls.length;
  for(const query of ['  ','',' hArBoR ']){
   filter('Unrelated');expect(empty()).toBe('No matching films.');
   filter(query);expect(document.querySelector('.library-theater-film-choice')?.textContent).toContain('Harbor');
  }
  h.files.delete(film.path);
  filter('Harbor');expect(empty()).toBe('No films available to log.');
  expect(scans).toHaveBeenCalledTimes(opened);
  expect(logWatch).not.toHaveBeenCalled();
  expect(h.writes).toEqual([]);
 });
});
it('keeps film picker art decorative, handles missing and failed posters, and ignores a retired image',async()=>{
 const h=services(),venue=h.addFile(root+'Sample Cinema.md',body) as unknown as TFile;
 for(const name of ['Absent','Broken','Good','Retired'])h.addFile('Library/Movies/'+name+'.md','---\nType: Movie\n---\n');
 h.raw.metadataCache.getFileCache=file=>({frontmatter:file.path===venue.path?{Type:'Movie Theater'}:{
  Type:'Movie',Title:file.basename,Cover:file.basename==='Absent'?'':'https://image.tmdb.org/t/p/w342/example.jpg',
 }});
 const logWatch=vi.fn();
 await mountTheaterHeader(document.body.createDiv(),venue,{} as Component,{app:h.app,logWatch});
 button('Log a watch here').click();
 const slots=[...document.querySelectorAll<HTMLElement>('.library-theater-choice-art')];
 expect(slots).toHaveLength(4);
 expect(slots.every(slot=>slot.getAttribute('aria-hidden')==='true')).toBe(true);
 const [absent,broken,good,retired]=slots;
 expect(absent.dataset.icon).toBe('film');
 expect(absent.querySelector('img')).toBeNull();
 const poster=good.querySelector('img')!;
 expect(poster.alt).toBe('');
 expect(poster.getAttribute('loading')).toBe('lazy');
 expect(poster.getAttribute('decoding')).toBe('async');
 poster.dispatchEvent(new Event('load'));
 expect(good.querySelector('img')).toBe(poster);
 expect(good.dataset.icon).toBeUndefined();
 broken.querySelector('img')!.dispatchEvent(new Event('error'));
 expect(broken.querySelector('img')).toBeNull();
 expect(broken.dataset.icon).toBe('film');
 const stale=retired.querySelector('img')!,replacement=poster.cloneNode() as HTMLImageElement;
 stale.replaceWith(replacement);
 stale.dispatchEvent(new Event('error'));
 expect(retired.querySelector('img')).toBe(replacement);
 expect(retired.dataset.icon).toBeUndefined();
 expect(logWatch).not.toHaveBeenCalled();
 expect(h.writes).toEqual([]);
});
const posterBase='https://image.tmdb.org/t/p/';
const posterOnly={Poster:posterBase+'original/poster.jpg'};
it.each([
 {name:'supported Poster only',fields:posterOnly,expected:'poster.jpg'},
 {name:'conflicting poster_url',fields:{...posterOnly,poster_url:posterBase+'w500/other.jpg'},expected:'other.jpg'},
 {name:'unresolvable Cover',fields:{...posterOnly,Cover:'https://example.invalid/untrusted.jpg'},expected:null},
 {name:'ambiguous source',fields:{...posterOnly,cover:null},expected:null},
 {name:'unsupported Poster format',fields:{Poster:posterBase+'original/poster.png'},expected:null},
])('uses validated film picker art for $name',async({fields,expected})=>{
 const h=services(),venue=h.addFile(root+'Sample Cinema.md',body) as unknown as TFile;
 h.addFile('Library/Movies/Film.md','---\nType: Movie\n---\n');
 h.raw.metadataCache.getFileCache=file=>({frontmatter:file.path===venue.path?{Type:'Movie Theater'}:{Type:'Movie',...fields}});
 const logWatch=vi.fn();
 await mountTheaterHeader(document.body.createDiv(),venue,{} as Component,{app:h.app,logWatch});
 button('Log a watch here').click();
 const slot=document.querySelector<HTMLElement>('.library-theater-choice-art')!;
 const img=slot.querySelector('img');
 if(expected){
  expect(img?.getAttribute('src')).toBe(posterBase+'w342/'+expected);
  img!.dispatchEvent(new Event('error'));
 }
 expect(slot.querySelector('img')).toBeNull();
 expect(slot.dataset.icon).toBe('film');
 expect(logWatch).not.toHaveBeenCalled();
 expect(h.writes).toEqual([]);
});
describe('native Add theater child actual control handlers with injected fixture services',()=>{
 it('clears only the empty search instruction as soon as the query becomes usable',async()=>{
  const h=services(),result=openTheaterPicker(h.app,h.factory);
  const input=document.querySelector<HTMLInputElement>('input[type=search]')!;
  const status=document.querySelector<HTMLElement>('.library-theater-create-status')!;
  button('Search').click();
  change(input,'   ');
  expect(status.textContent).toBe('Enter a theater name or city.');
  change(input,'Exampleton');
  expect(status.textContent).toBe('');
  expect(h.search).not.toHaveBeenCalled();
  button('Search').click();await settle();row().click();await settle();
  const destination=status.textContent;
  expect(destination).toContain('New note · '+root+'Sample Cinema.md');
  change(input,'');
  input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
  expect(status.textContent).toContain('Enter a theater name or city.');
  change(input,'Another city');
  expect(status.textContent).toBe(destination);
  expect(row().getAttribute('aria-pressed')).toBe('true');
  expect(button('Create theater').disabled).toBe(false);
  expect(h.search).toHaveBeenCalledTimes(1);
  button('Cancel').click();expect(await result).toBeNull();expect(h.writes).toHaveLength(0);
 });
 it('searches and selects without writes, then explicitly creates once and returns the exact canonical note',async()=>{
  const h=services(),result=openTheaterPicker(h.app,h.factory);const input=document.querySelector<HTMLInputElement>('input[type=search]')!;expect(document.body.textContent).toContain('OpenStreetMap’s Nominatim service. Overpass');change(input,'Exampleton');expect(h.search).not.toHaveBeenCalled();button('Search').click();await settle();expect(h.create).not.toHaveBeenCalled();expect(document.body.textContent).toContain('12 Example Avenue');row().click();await settle();expect(h.create).not.toHaveBeenCalled();expect(document.body.textContent).toContain('New note · '+root+'Sample Cinema.md');expect(document.body.textContent).toContain('The theater note is saved separately from this viewing.');button('Create theater').click();button('Create theater')?.click();const receipt=await result;expect(receipt?.link).toBe('[[Cinema/Features/Theaters/Sample Cinema|Sample Cinema]]');expect(h.create).toHaveBeenCalledTimes(1);expect(h.writes).toHaveLength(1);
 });
 it('Cancel before explicit Create writes nothing and search failure retains query for retry',async()=>{
  const h=services();h.search.mockRejectedValueOnce(new Error('Offline'));const result=openTheaterPicker(h.app,h.factory);const input=document.querySelector<HTMLInputElement>('input[type=search]')!;change(input,'Exampleton');button('Search').click();await settle();expect(document.body.textContent).toContain('Offline');expect(input.value).toBe('Exampleton');button('Search').click();await settle();row().click();await settle();button('Cancel').click();expect(await result).toBeNull();expect(h.create).not.toHaveBeenCalled();expect(h.writes).toHaveLength(0);
 });
 it('says a network failure in plain words, and marks the chosen row',async()=>{
  const h=services();h.search.mockRejectedValueOnce(new Error('net::ERR_FAILED'));const result=openTheaterPicker(h.app,h.factory);const input=document.querySelector<HTMLInputElement>('input[type=search]')!;expect(input.enterKeyHint).toBe('search');change(input,'Exampleton');button('Search').click();await settle();expect(document.body.textContent).not.toContain('net::');expect(document.querySelector('.library-theater-create-status')?.textContent).toContain('Check your connection');button('Search').click();await settle();row().click();await settle();expect(row().classList.contains('is-on')).toBe(true);expect(row().getAttribute('aria-pressed')).toBe('true');button('Cancel').click();expect(await result).toBeNull();
 });
 it('keeps A selected when B is clicked during a second search that fails, then creates A',async()=>{
  const h=services(),second:TheaterSeed={...seed,noteName:'Second Cinema',officialName:'Second Cinema Theater',latitude:'22.201',longitude:'-39.202'};let rejectSearch!:(error:Error)=>void;
  h.search.mockResolvedValueOnce([seed,second]).mockImplementationOnce(()=>new Promise<TheaterSeed[]>((_resolve,reject)=>{rejectSearch=reject;}));
  const result=openTheaterPicker(h.app,h.factory),input=document.querySelector<HTMLInputElement>('input[type=search]')!;change(input,'Exampleton');button('Search').click();await settle();
  const choices=[...document.querySelectorAll<HTMLButtonElement>('.library-theater-row')];choices[0].click();await settle();expect(button('Create theater').disabled).toBe(false);
  change(input,'Another search');button('Search').click();await settle();expect(button('Create theater').disabled).toBe(true);choices[1].click();
  expect(choices.map(choice=>choice.classList.contains('is-on'))).toEqual([true,false]);expect(choices.map(choice=>choice.getAttribute('aria-pressed'))).toEqual(['true','false']);expect(h.create).not.toHaveBeenCalled();
  rejectSearch(new Error('net::ERR_FAILED'));await settle();expect(document.body.textContent).toContain('Check your connection');expect(button('Create theater').disabled).toBe(false);expect(choices.map(choice=>choice.classList.contains('is-on'))).toEqual([true,false]);
  button('Create theater').click();expect((await result)?.file.path).toBe(root+seed.noteName+'.md');expect(h.create).toHaveBeenCalledTimes(1);expect(h.create.mock.calls[0][1]).toEqual(seed);expect(h.files.has(root+second.noteName+'.md')).toBe(false);
 });
 it('offers explicit Use for the existing exact identity without invoking the creator',async()=>{
  const h=services();h.addFile(root+'Sample Cinema.md',body);const result=openTheaterPicker(h.app,h.factory);change(document.querySelector<HTMLInputElement>('input')!,'Exampleton');button('Search').click();await settle();row().click();await settle();expect(button('Use theater').disabled).toBe(false);button('Use theater').click();expect((await result)?.created).toBe(false);expect(h.create).not.toHaveBeenCalled();
 });
 it('requires explicit note selection when same-name locations are ambiguous',async()=>{
  const h=services();h.addFile(root+'Sample Cinema.md',body.replace('21.101','10'));h.addFile(root+'Sample Cinema South.md',body.replace('21.101','11'));const result=openTheaterPicker(h.app,h.factory);change(document.querySelector<HTMLInputElement>('input')!,'Exampleton');button('Search').click();await settle();row().click();await settle();expect(button('Use theater').disabled).toBe(true);const choices=[...document.querySelectorAll<HTMLButtonElement>('.library-theater-row')];expect(choices).toHaveLength(2);choices[1].click();expect(button('Use theater').disabled).toBe(false);button('Use theater').click();expect((await result)?.file.path).toBe(root+'Sample Cinema South.md');expect(h.create).not.toHaveBeenCalled();
 });
 it('retains selection/query after create failure and allows the same explicit action to retry',async()=>{
  const h=services();h.create.mockRejectedValueOnce(new Error('Disk full'));const result=openTheaterPicker(h.app,h.factory);const input=document.querySelector<HTMLInputElement>('input')!;change(input,'Exampleton');button('Search').click();await settle();row().click();await settle();button('Create theater').click();await settle();expect(document.querySelector('.library-theater-create-status')?.textContent).toBe('Couldn’t add the theater.\nNew note · '+root+'Sample Cinema.md\nThe theater note is saved separately from this viewing.');expect(input.value).toBe('Exampleton');expect(button('Create theater').disabled).toBe(false);button('Create theater').click();expect((await result)?.created).toBe(true);expect(h.create).toHaveBeenCalledTimes(2);
 });
 it('refuses the scoped create when its owner closes while the service is waiting',async()=>{
  const h=services(),abort=new AbortController();let release!:()=>void;
  h.create.mockImplementationOnce(async(app,value)=>{await new Promise<void>(resolve=>{release=resolve;});return {file:await app.vault.create(root+value.noteName+'.md',body),created:true};});
  const result=openTheaterPicker(h.app,h.factory,abort.signal);const input=document.querySelector<HTMLInputElement>('input[type=search]')!;
  change(input,'Exampleton');button('Search').click();await settle();row().click();await settle();button('Create theater').click();await settle();
  expect(h.create).toHaveBeenCalledOnce();abort.abort();expect(await result).toBeNull();release();await settle();expect(h.writes).toHaveLength(0);
 });
 it('Cancel rejects in-flight creation before the mobile close animation reaches onClose',async()=>{
  const h=services();let release!:()=>void,finish!:()=>void;
  h.create.mockImplementationOnce(async(app,value)=>{await new Promise<void>(resolve=>{release=resolve;});return {file:await app.vault.create(root+value.noteName+'.md',body),created:true};});
  const close=MobileModal.prototype.close,delayClose=vi.spyOn(MobileModal.prototype,'close').mockImplementationOnce(function(this:MobileModal){finish=()=>close.call(this);});
  try {
   const result=openTheaterPicker(h.app,h.factory);const input=document.querySelector<HTMLInputElement>('input[type=search]')!;
   change(input,'Exampleton');button('Search').click();await settle();row().click();await settle();button('Create theater').click();await settle();
   expect(h.create).toHaveBeenCalledOnce();button('Cancel').click();expect(document.querySelector('.modal')).not.toBeNull();
   release();await settle();expect(h.writes).toHaveLength(0);finish();expect(await result).toBeNull();
  } finally {delayClose.mockRestore();}
 });
 it('aborted pending creation UI never opens a late sheet or writes',async()=>{const h=services(),abort=new AbortController();abort.abort();expect(await openTheaterPicker(h.app,h.factory,abort.signal)).toBeNull();expect(document.querySelector('.modal')).toBeNull();expect(h.create).not.toHaveBeenCalled();});
});
/** Native-control contract fixture for the existing legacy finish builder; invokes its real supplied row handlers. */
const finish:FinishSheet={finishModal(owner,_api,spec){
 const openTheaterPicker=(app:App,factory:TheaterServiceFactory,signal?:AbortSignal)=>openPicker(app,factory,signal,undefined,()=>'Cinema/Features');
const root=owner.contentEl,settings:Record<string,{setName(value:string):void;components:Array<{setValue(value:string):void;selectEl?:HTMLSelectElement}>;row:HTMLElement}>={};
 const rows:Array<Record<string,unknown>>=[...(spec.groups as Array<Array<Record<string,unknown>>>).flat(),...((spec.review??[]) as Array<Record<string,unknown>>).map(row=>({...row,type:'area'}))];
 for(const row of rows){const host=root.createDiv();host.hidden=Boolean(row.hidden);const key=row.key as string,type=row.type as string;let field:HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
  if(type==='dropdown'){const select=host.createEl('select');for(const [value,label] of row.options as string[][])select.createEl('option',{text:label,attr:{value}});field=select;}else field=type==='area'?host.createEl('textarea'):host.createEl('input',{attr:{type:type==='toggle'?'checkbox':type}});
  if(type==='area')field.setAttribute('aria-label',String(row.name));
  field.dataset.key=key;field.value=String(row.value??'');if(type==='toggle')(field as HTMLInputElement).checked=Boolean(row.value);
  field.addEventListener(type==='dropdown'||type==='toggle'?'change':'input',()=>{(row.onChange as (value:unknown)=>void)(type==='toggle'?(field as HTMLInputElement).checked:field.value);});
  settings[key]={setName(){},components:[{setValue(value){field.value=value;},...(type==='dropdown'?{selectEl:field as HTMLSelectElement}:{})}],row:host};
 }
 const error=root.createDiv({cls:'error'}),actions=root.createDiv({cls:'modal-button-container'}),primary=actions.createEl('button',{text:'Save',cls:'mod-cta'});primary.onclick=()=>{(spec.onPrimary as ()=>void)();};
 return {settings,setError(value){error.textContent=value;},setPrimary(value,enabled=true){if(value)primary.textContent=value;primary.disabled=!enabled;},show(key,visible){settings[key].row.hidden=!visible;},destroy(){root.empty();}};
}};
function openLog(h:ReturnType<typeof services>,add:(signal:AbortSignal)=>Promise<TheaterReceipt|null>,initial?:MovieLogDraft){const file=h.addFile('Library/Movies/Film.md','---\nType: movie\n---\n') as unknown as TFile;return openMovieLogSheet(h.app,finish,{},file,false,'2026-10-26',undefined,undefined,undefined,initial,add);}
const field=(key:string)=>document.querySelector<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>(`[data-key="${key}"]`)!;
describe('retained watch → native Add theater button',()=>{
 it.each([true,false])('describes an empty month only on mobile and clears the prompt on selection (mobile %s)',async mobile=>{
  const wasMobile=document.body.classList.contains('is-mobile');
  document.body.classList.toggle('is-mobile',mobile);
  try{
   const h=services(),file=h.addFile('Library/Movies/Film.md','---\nType: movie\n---\n') as unknown as TFile;
   const result=openMovieLogSheet(h.app,finish,{},file,false,'2026-10-26',undefined,undefined,undefined,undefined,undefined,
    {completionMonth:{medium:'movie',month:'2026-10',label:'October 2026'}});
   const date=field('date'),hint=document.querySelector<HTMLElement>('.library-watch-date-hint')!;
   const prompt=mobile?'Choose a day in October 2026':'';
   expect(date.value).toBe('');
   expect(hint.textContent).toBe(prompt);
   expect(date.getAttribute('aria-describedby')).toBe(mobile?hint.id:null);
   expect(hint.getAttribute('role')).toBe(mobile?null:'status');
   expect(date.hasAttribute('aria-invalid')).toBe(false);
   expect(date.hasAttribute('aria-errormessage')).toBe(false);
   expect(button('Save').disabled).toBe(true);
   change(date,'2026-09-30');
   expect(hint.textContent).toBe(mobile?'Choose a date in October 2026':'');
   expect(button('Save').disabled).toBe(true);
   change(date,'2026-10-27');
   expect(hint.textContent).toBe('Choose today or an earlier date.');
   expect(date.getAttribute('aria-errormessage')).toBe(hint.id);
   expect(hint.getAttribute('role')).toBe('status');
   expect(button('Save').disabled).toBe(true);
   change(date,'');
   expect(hint.textContent).toBe(prompt);
   expect(date.hasAttribute('aria-invalid')).toBe(false);
   change(date,'2026-10-10');
   expect(hint.textContent).toBe('');
   expect(date.hasAttribute('aria-describedby')).toBe(false);
   expect(button('Save').disabled).toBe(false);
   button('Save').click();
   expect(await result).toMatchObject({date:'2026-10-10'});
   expect(h.writes).toHaveLength(0);
  }finally{document.body.classList.toggle('is-mobile',wasMobile);}
 });
 it('explains a future watch inline and keeps the draft and any unrelated error through correction',async()=>{
  const h=services(),result=openLog(h,async()=>null),date=field('date');
  change(field('review'),'Keep the review.');
  change(field('notes'),'[[Link]]');
  change(date,'2099-12-31');
  const hint=document.getElementById(date.getAttribute('aria-errormessage')!)!;
  expect(hint.textContent).toBe('Choose today or an earlier date.');
  expect(date.value).toBe('2099-12-31');
  expect(date.getAttribute('aria-invalid')).toBe('true');
  expect(button('Save').disabled).toBe(true);
  change(date,'2026-10-26');
  expect(date.hasAttribute('aria-errormessage')).toBe(false);
  expect(hint.textContent).toBe('');
  expect(document.querySelector('.error')?.textContent).toBe('Remove the link.');
  expect(button('Save').disabled).toBe(true);
  change(field('notes'),'First watch');
  expect(button('Save').disabled).toBe(false);
  button('Save').click();
  expect(await result).toMatchObject({date:'2026-10-26',reviewText:'Keep the review.',viewingNotes:'First watch'});
  expect(h.writes).toHaveLength(0);
 });
 it('shows the full selected theater and address when clipped, and clears on source change',async()=>{
  const h=services(),name='Grand Cinema and Performing Arts Center';
  const venue=h.addFile(root+name+'.md',body);
  h.raw.metadataCache.getFileCache=file=>({frontmatter:file.path===venue.path?{Type:'Movie Theater',Address:'12 Example Avenue'}:{Type:'Movie'}} as never);
  const result=openLog(h,async()=>null);
  change(field('mode'),'Theater');
  const picker=field('theater') as HTMLSelectElement;
  const hint=document.querySelector<HTMLElement>('.library-watch-venue-hint')!;
  expect(hint.hidden).toBe(true);
  const canvas=vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({measureText:()=>({width:320})} as unknown as CanvasRenderingContext2D);
  try{
   Object.defineProperty(picker,'clientWidth',{configurable:true,value:460});
   change(picker,picker.options[1].value);
   expect(hint.hidden).toBe(true);
   change(picker,'');
   Object.defineProperty(picker,'clientWidth',{configurable:true,value:220});
   change(picker,picker.options[1].value);
   expect(hint.hidden).toBe(false);
   expect(hint.textContent).toBe(name+' · 12 Example Avenue');
  }finally{canvas.mockRestore();}
  change(field('mode'),'Service or format');
  expect(hint.hidden).toBe(true);
  expect(hint.textContent).toBe('');
  button('Close').click();discardDraft();expect(await result).toBeNull();
  expect(h.writes).toHaveLength(0);
 });
 it('keeps distinguishing paths in clipped same-name choices without repeating location text',async()=>{
  const h=services(),paths=['San Francisco/Grand Cinema','Oakland/Grand Cinema'];
  for(const path of paths)h.addFile(root+path+'.md',body);
  h.raw.metadataCache.getFileCache=file=>({frontmatter:file.path.startsWith(root)
   ?{Type:'Movie Theater',Address:file.path.includes('Oakland')?'12 Example Avenue':'San Francisco'}:{Type:'Movie'}});
  const result=openLog(h,async()=>null);
  change(field('mode'),'Theater');
  const picker=field('theater') as HTMLSelectElement;
  const canvas=vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({measureText:()=>({width:400})} as unknown as CanvasRenderingContext2D);
  try{
   Object.defineProperty(picker,'clientWidth',{configurable:true,value:180});
   for(const path of paths){
    const label=root+path, option=[...picker.options].find(item=>item.text===label)!;
    change(picker,option.value);
    const hint=document.querySelector<HTMLElement>('.library-watch-venue-hint')!;
    expect(hint.hidden).toBe(false);
    expect(hint.textContent).toBe(path.startsWith('Oakland')?label+' · 12 Example Avenue':label);
   }
  }finally{canvas.mockRestore();}
  button('Close').click();discardDraft();expect(await result).toBeNull();
  expect(h.writes).toHaveLength(0);
 });
 it('keeps Viewing notes and Review editable without a persistent hint and reports actual errors',async()=>{
  const result=openLog(services(),async()=>null),notes=field('notes');
  expect(notes.getAttribute('aria-label')).toBe('Viewing notes');
  expect(field('review').getAttribute('aria-label')).toBe('Review');
  expect(document.body.textContent).not.toContain('One line of plain text');
  expect(document.body.textContent).not.toContain('Use Review for longer text.');
  change(notes,'[[Link]]');
  expect(notes.getAttribute('aria-invalid')).toBe('true');
  expect(document.querySelector('.error')?.textContent).toBe('Remove the link.');
  expect(button('Save').disabled).toBe(true);
  change(notes,'First watch');
  expect(notes.getAttribute('aria-invalid')).toBe('false');
  expect(document.querySelector('.error')?.textContent).toBe('');
  change(field('review'),'Longer thoughts.');
  button('Save').click();
  expect(await result).toMatchObject({viewingNotes:'First watch',reviewText:'Longer thoughts.'});
 });
 it('opens and saves a first watch without treating an imported numeric rating as a grade',async()=>{
  for(const rating of [7.8,'7.8']){
   const h=services();h.raw.metadataCache.getFileCache=()=>({frontmatter:{Rating:rating}} as never);
   const result=openLog(h,async()=>null);expect(field('grade').value).toBe('');expect(button('Save').disabled).toBe(false);button('Save').click();expect((await result)?.rating).toBe('');
  }
 });
 it('offers a button instead of an empty dropdown, and Cancel retains all draft fields',async()=>{
  const h=services(),add=vi.fn(async()=>null),initial:MovieLogDraft={date:'2026-10-25',rating:'A-',viewingMode:'Theater',theater:[],reviewText:'Keep review',viewingNotes:'Keep notes',favorite:true};const result=openLog(h,add,initial);const select=field('theater') as HTMLSelectElement;expect([...select.options].map(option=>option.text)).toEqual(['Choose a theater']);expect(select.hidden).toBe(true);expect(document.body.textContent).toContain('No saved theaters yet.');expect(field('place').parentElement!.hidden).toBe(true);button('Add theater…').click();expect(select.value).toBe('');await settle();expect(add).toHaveBeenCalledTimes(1);expect(field('review').value).toBe('Keep review');expect(field('notes').value).toBe('Keep notes');expect(button('Save').disabled).toBe(true);button('Close').click();expect(await result).toBeNull();expect(h.writes).toHaveLength(0);
 });
 it('returned note is selected immediately without cache latency, and every watch field survives until explicit Save',async()=>{
  const h=services();const file=h.addFile(root+'Sample Cinema.md',body) as unknown as TFile,link='[[Cinema/Features/Theaters/Sample Cinema|Sample Cinema]]';const add=vi.fn(async()=>({file,created:true,link}));
  const initial:MovieLogDraft={date:'2026-10-25',rating:'A-',viewingMode:'Theater',theater:[],reviewText:'Keep review',viewingNotes:'Keep notes',favorite:true},result=openLog(h,add,initial);button('Add theater…').click();await settle();expect(field('theater').value).toBe(link);expect(document.querySelectorAll('.modal')).toHaveLength(1);expect(h.writes).toHaveLength(0);expect(button('Save').disabled).toBe(false);button('Save').click();expect(await result).toEqual({...initial,theater:[link]});
 });
 it('a theater removed before the child promise resolves never selects its deleted receipt and disables Save',async()=>{
  const h=services();let deliver!:(value:TheaterReceipt)=>void;
  const result=openLog(h,()=>new Promise<TheaterReceipt>(done=>{deliver=done;}));change(field('mode'),'Theater');button('Add theater…').click();
  const file=h.addFile(root+'Sample Cinema.md',body) as unknown as TFile;h.files.delete(file.path);h.texts.delete(file.path);deliver({file,created:true,link:'[[Cinema/Features/Theaters/Sample Cinema|Sample Cinema]]'});await settle();
  expect(field('theater').value).toBe('');expect(button('Save').disabled).toBe(true);expect(document.body.textContent).toContain('This theater is no longer available');button('Close').click();discardDraft();expect(await result).toBeNull();
 });
 it('refuses to save an open watch draft if its selected theater was manually removed',async()=>{
  const h=services(),file=h.addFile(root+'Sample Cinema.md',body) as unknown as TFile;
  const result=openLog(h,async()=>({file,created:true,link:'[[Cinema/Features/Theaters/Sample Cinema|Sample Cinema]]'}));
  change(field('mode'),'Theater');button('Add theater…').click();await settle();
  expect(button('Save').disabled).toBe(false);
  h.files.delete(file.path);button('Save').click();
  expect(document.body.textContent).toContain('Choose an existing theater note.');
  button('Close').click();discardDraft();expect(await result).toBeNull();
 });
 it('full native child creation returns to the retained watch with a plain creation notice',async()=>{
  const h=services(),trashFile=vi.fn();Object.assign(h.raw.fileManager,{trashFile});
  const result=openLog(h,signal=>openTheaterPicker(h.app,h.factory,signal));change(field('mode'),'Theater');button('Add theater…').click();await settle();change(document.querySelector<HTMLInputElement>('input[type=search]')!,'Exampleton');button('Search').click();await settle();row().click();await settle();button('Create theater').click();await settle();
  expect(h.files.has(root+'Sample Cinema.md')).toBe(true);expect(field('theater').value).toBe('[[Cinema/Features/Theaters/Sample Cinema|Sample Cinema]]');expect(h.writes).toHaveLength(1);
  expect(Notice.shown.map(notice=>notice.message)).toEqual(['Theater note created.']);
  expect(undoToast).not.toHaveBeenCalled();
  expect(trashFile).not.toHaveBeenCalled();
  expect(button('Save').disabled).toBe(false);
  button('Close').click();discardDraft();expect(await result).toBeNull();
  expect(h.files.has(root+'Sample Cinema.md')).toBe(true);
 });
 it('closing the parent aborts an unresolved lazy child request',async()=>{const h=services();let signal!:AbortSignal;const add=vi.fn((passed:AbortSignal)=>{signal=passed;return new Promise<TheaterReceipt|null>(()=>undefined);});const result=openLog(h,add);change(field('mode'),'Theater');button('Add theater…').click();button('Close').click();discardDraft();expect(await result).toBeNull();expect(signal.aborted).toBe(true);});
});

it('keeps the entire Add theater form in one short mobile scrollport above its footer',async()=>{
 const style=document.createElement('style');
 style.textContent=readFileSync('src/theater.css','utf8');
 document.head.append(style);
 const mobile=document.body.classList.contains('is-mobile');
 document.body.classList.add('is-mobile');
 const h=services(),result=openTheaterPicker(h.app,h.factory);
 try{
  const modal=document.querySelector<HTMLElement>('.library-theater-add')!;
  modal.classList.add('library-sheet-short');
  const content=modal.querySelector<HTMLElement>('.modal-content')!;
  const list=content.querySelector<HTMLElement>('.library-theater-create-results')!;
  expect([...content.children].map(el=>el.classList[0])).toEqual(['setting-item-description','setting-item','library-theater-attribution','library-theater-create-status','library-theater-create-results']);
  expect(getComputedStyle(content).overflowY).toBe('auto');
  expect(getComputedStyle(list).overflow).toBe('visible');
  expect(getComputedStyle(list).height).toBe('auto');
  expect(getComputedStyle(content.querySelector('a')!).minHeight).toBe('44px');
  change(content.querySelector('input')!,'Exampleton');
  button('Search').click();await settle();
  expect(getComputedStyle(row()).minHeight).toBe('52px');
  const primary=button('Create theater');
  expect(primary.closest('.library-mobile-sheet-footer')?.parentElement).toBe(modal);
  expect(getComputedStyle(primary).minHeight).toBe('44px');
  modal.classList.remove('library-sheet-short');
  expect(getComputedStyle(list).height).toBe('0px');
 }finally{
  button('Close').click();await result;
  document.body.classList.toggle('is-mobile',mobile);style.remove();
 }
});

it('keeps the OpenStreetMap credit between Search and status through loading, failure and selection', async () => {
 const h=services();
 let reject!: (error:Error)=>void;
 h.search.mockImplementationOnce(()=>new Promise<TheaterSeed[]>((_,fail)=>{reject=fail;}));
 const result=openTheaterPicker(h.app,h.factory),input=document.querySelector<HTMLInputElement>('input[type=search]')!;
 const credit=document.querySelector<HTMLAnchorElement>('.library-theater-attribution')!;
 expect(credit.textContent).toBe('© OpenStreetMap contributors');
 expect(credit.href).toBe('https://www.openstreetmap.org/copyright');
 expect(credit.target).toBe('_blank');
 expect(credit.rel).toContain('noopener');
 expect(credit.previousElementSibling?.classList.contains('library-theater-search-row')).toBe(true);
 expect(credit.nextElementSibling?.getAttribute('role')).toBe('status');
 change(input,'Cinema');await settle();expect(h.search).not.toHaveBeenCalled();
 input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
 expect(h.search).toHaveBeenCalledTimes(1);expect(credit.isConnected).toBe(true);
 change(input,'Cinema A');expect(credit.nextElementSibling?.textContent).toBe('Searching…');
 reject(Error('Offline'));await settle();expect(credit.isConnected).toBe(true);
 change(input,'Cinema B');expect(credit.nextElementSibling?.textContent).toBe('Offline');
 expect(h.search).toHaveBeenCalledTimes(1);
 button('Search').click();await settle();row().click();await settle();expect(credit.isConnected).toBe(true);
 button('Cancel').click();expect(await result).toBeNull();
});

it('hides a provider error even when it starts with a trusted conflict message',async()=>{
 const h=services(),pending=openTheaterPicker(h.app,h.factory);
 h.create.mockRejectedValueOnce(Error('Another note already uses this path. Private details'));
 change(document.querySelector<HTMLInputElement>('input[type=search]')!,'Exampleton');
 button('Search').click();await settle();row().click();await settle();button('Create theater').click();await settle();
 expect(document.body.textContent).toContain('Couldn’t add the theater.');
 expect(document.body.textContent).not.toContain('Private details');
 expect(h.writes).toHaveLength(0);
 button('Cancel').click();expect(await pending).toBeNull();
});
it.each(['uncertain','created'])('keeps the watch draft and offers explicit reuse following a %s theater save',async outcome=>{
 const h=services();
 if(outcome==='uncertain')vi.spyOn(h.raw.vault.adapter,'read').mockRejectedValueOnce(Error('That theater changed. Private details'));
 else h.create.mockImplementationOnce(async(app,value)=>{await app.vault.create(root+value.noteName+'.md',body);throw Error('Private details');});
 const initial:MovieLogDraft={date:'2026-10-25',rating:'A-',viewingMode:'Theater',theater:[],reviewText:'Keep review',viewingNotes:'Keep notes',favorite:true};
 const pending=openLog(h,signal=>openTheaterPicker(h.app,h.factory,signal),initial);
 button('Add theater…').click();await settle();
 change(document.querySelector<HTMLInputElement>('input[type=search]')!,'Exampleton');
 button('Search').click();await settle();row().click();await settle();button('Create theater').click();await settle();
 expect(document.querySelector('.library-theater-create-status')?.textContent).toBe(outcome==='uncertain'
  ?'Couldn’t confirm the theater note. Check the Theaters folder before creating another.'
  :'The theater note was created. Choose it from the list to use it.');
 expect(button('Create theater').disabled).toBe(true);
 expect(h.texts.get(root+'Sample Cinema.md')).toBe(body);
 expect(field('theater').value).toBe('');
 expect(field('notes').value).toBe('Keep notes');
 row().click();await settle();button('Use theater').click();await settle();
 expect(h.writes).toHaveLength(1);
 button('Save').click();
 expect(await pending).toEqual({...initial,theater:['[[Cinema/Features/Theaters/Sample Cinema|Sample Cinema]]']});
});

it('reports uncertain creation after closing during readback and never selects or deletes the file',async()=>{
 const h=services(),pending=openTheaterPicker(h.app,h.factory);
 let fail!:(error:Error)=>void;
 const read=vi.spyOn(h.raw.vault.adapter,'read').mockImplementationOnce(()=>new Promise<string>((_,reject)=>{fail=reject;}));
 change(document.querySelector<HTMLInputElement>('input[type=search]')!,'Exampleton');
 button('Search').click();await settle();row().click();await settle();button('Create theater').click();await settle();
 expect(read).toHaveBeenCalledWith(root+'Sample Cinema.md');
 button('Cancel').click();expect(await pending).toBeNull();
 fail(Error('Private details'));await settle();
 expect(Notice.shown.map(n=>n.message)).toEqual(['Couldn’t confirm the theater note. Check the Theaters folder before creating another.']);
 expect(h.writes).toHaveLength(1);
 expect(h.texts.get(root+'Sample Cinema.md')).toBe(body);
});
