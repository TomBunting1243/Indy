import {changedFinish,mountFinishDateField} from '../src/change-finish-date';
import {Setting} from 'obsidian';
import {expect,it,vi} from 'vitest';
import type {TFile} from 'obsidian';
import {createMockApp,installObsidianDom,TFolder} from './obsidian-mock';
import {defaultTitleProfile} from '../src/media-customization';
import {compileTitleCustomization} from '../src/movie-custom-document';
import {movieWritingSlot} from '../src/movie-writing-marker';
import {captureBookFolderScope} from '../src/book-folder-scope';
import {openBookFolderLog} from '../src/book-folder-log';
import {bookReadTable,completeBook,editBookFinish,rereadBook,splitMedia,updateBookProgress} from '../src/media-add-writer-core';
vi.mock('../src/undo-toast',()=>({undoToast:vi.fn()}));
installObsidianDom();
const today='2026-12-26',draft={date:today,grade:'B'};
const table='## Rereads\n\n| Date | Grade | Notes |\n| --- | --- | --- |\n| 2026-01-01 | A | Mine |';
const log='## Reading log\n\n| Date | Page | Note |\n| --- | --- | --- |\n| 2026-01-01 | 10 | Mine |';
const start='<!-- folio-slot:'+movieWritingSlot+' -->',end='<!-- /folio-slot:'+movieWritingSlot+' -->';
function seed(hand=true,nl='\n'){
 const source='---\nType: book\nTitle: Harbor\nStatus: Completed\nDate Completed: 2026-01-01\nRating: A\nPersonal: Keep\n---\n> [!summary]\n> Plot.\n\n## Review\n\nMy review.\n\n## Notes\n\nKeep this.  \n';
 const template='私の📚  \n\n'+(hand?'Personal.':'| Color | Notes |\n| --- | --- |\n| Red | Mine |');
 return compileTitleCustomization({...defaultTitleProfile('book'),after:'summary',template},source,undefined,true)
  .replace('Personal.',table).replace(/\r?\n/gu,nl);
}
function span(s:string){
 expect(s.split(start)).toHaveLength(2);
 expect(s.split(end)).toHaveLength(2);
 return s.slice(s.indexOf(start),s.indexOf(end)+end.length);
}
it.each([true,false])('corrects the actual finish without adopting a private Rereads table (edited %s)',hand=>{
 const before=seed(hand);
 const after=editBookFinish(before,draft,today);
 expect(span(after)).toBe(span(before));
 const {body,fm}=splitMedia(after);
 expect(fm).toMatchObject({'Date Completed':today,Rating:'B'});
 expect(fm).not.toHaveProperty('Rereads');
 expect(bookReadTable(body)).toBeNull();
});
it('keeps a real nested Review history separate across a reread and a correction with CRLF',()=>{
 const before=seed(true,'\r\n');
 const added=rereadBook(before,{date:'2026-02-01',grade:'C'},today);
 const after=editBookFinish(added,{...draft,note:'A new thought.'},today);
 expect(span(after)).toBe(span(before));
 expect(after).toContain('### Rereads\r\n');
 expect(after).toContain('A new thought.');
 expect(after.replaceAll('\r\n','')).not.toContain('\n');
 const parsed=bookReadTable(splitMedia(after).body)!;
 expect(parsed.rows.map(r=>r.date)).toEqual([today,'2026-01-01']);
 expect(parsed.body).toContain(span(before));
});
it('keeps a handwritten Reading log out of page tracking',()=>{
 const before=seed().replace(table,log).replace('Status: Completed','Status: Reading');
 const after=updateBookProgress(before,{date:today,page:25},today);
 expect(span(after)).toBe(span(before));
 expect(after.replace(span(before),'')).toContain('| '+today+' | 25 |');
});
it('ignores a literal marker and table in a fenced example',()=>{
 const literal='~~~markdown\n'+span(seed())+'\n~~~';
 const before=seed().replace(span(seed()),literal);
 expect(editBookFinish(before,draft,today)).toContain(literal);
});
it('refuses incomplete boundaries before changing history, review, or progress',()=>{
 for(const before of [seed().replace(start,''),seed().replace(end,''),seed().replace(start,'').replace(end,''),seed().replace('library-movie-writing:v1:','broken:')]){
  expect(()=>editBookFinish(before,draft,today)).toThrow();
  expect(()=>rereadBook(before,draft,today)).toThrow();
  expect(()=>completeBook(before,draft,today)).toThrow();
  expect(()=>updateBookProgress(before,{date:today,page:15},today)).toThrow();
 }
});
it('restores all original bytes through the selected Book folder receipt',async()=>{
 const h=createMockApp(),root='Library/Books',path=root+'/Harbor.md';
 const before='\uFEFF'+seed(true,'\r\n');
 h.files.set(root,new TFolder(root));
 const file=h.addFile(path,before) as unknown as TFile;
 Object.assign(h.raw.vault,{configDir:'.obsidian',getFolderByPath:(name:string)=>h.files.get(name)??null,
  readBinary:async(target:TFile)=>new TextEncoder().encode(await h.raw.vault.adapter.read(target.path)).buffer});
 const scope=captureBookFolderScope(h.app.vault,()=>({selection:{version:1,paths:{book:root}},revision:1}));
 const sheet=await openBookFolderLog(h.app,file,path,scope,()=>true);
 const receipt=await sheet.save({kind:'edit-finish',draft},'Corrected',today);
 const changed=h.texts.get(path)!;
 expect(span(changed)).toBe(span(before));
 expect(splitMedia(changed.slice(1)).fm.Rating).toBe('B');
 await receipt.undo();
 expect(h.texts.get(path)).toBe(before);
});
it('changes only the one visible Book finish token and still refuses uncertain or managed dates',()=>{
 const before=seed();
 expect(changedFinish(before,'book',today,today).after).toBe(before.replace('2026-01-01',today));
 for(const unsafe of [before.replace(start,''),before+'\n\n'+table,before.replace('Rating: A','Rating: A\nFinished: 2026-01-01')]){
  expect(()=>changedFinish(unsafe,'book',today,today)).toThrow();
 }
});
it('shows a verified read-only Book date with an empty history mirror and private Rereads',async()=>{
 const h=createMockApp(),row=new Setting(document.body.createDiv());
 const before=seed().replace('Rating: A','Rating: A\nRereads: []');
 const file=h.addFile('Library/Books/Harbor.md',before) as unknown as TFile;
 const field=mountFinishDateField(h.app,file,'book',row,()=>true);
 try{
  await field.refresh();
  expect(row.controlEl.querySelector('time')?.getAttribute('datetime')).toBe('2026-01-01');
  expect(row.controlEl.querySelector('input')).toBeNull();
 }finally{field.dispose();row.settingEl.remove();}
});
