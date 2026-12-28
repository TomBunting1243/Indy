import {expect,it} from 'vitest';
import {compileTitleCustomization,readTitleWriting} from '../src/movie-custom-document';
import {defaultTitleProfile,type TitleKind} from '../src/media-customization';
import {stockTemplate,wrapWriting} from '../src/document-template';
import {arrangeExisting,documentSlot} from '../src/document-layout';
import {movieWritingSlot} from '../src/movie-writing-marker';
import {maskMovieWriting} from '../src/movie-writing-mask';
import {editBookFinish,splitMedia} from '../src/media-add-writer-core';
import {applyLibraryGameEdit} from '../src/game-library-edits';
import {writeQuickNote,readQuickNote} from '../src/quick-note-text';
import {setReview} from '../src/review-order';
import {tvGuideBoundaries} from '../src/tv-guide-boundaries';
import {planMovieFolderLog} from '../src/movie-folder-log-plan';
import {bindDocumentDefaults} from '../src/document-defaults';
import {createMockApp} from './obsidian-mock';
import {reconcileMarkdownGrade} from '../src/markdown-grade';

const today='2026-12-26',key='writing-aeeeeeee-abcd-eeee-8eef-aaaaaaaaaaaa';
const table='## Rereads\n\n| Date | Grade | Notes |\n| --- | --- | --- |\n| 2026-01-01 | A | Mine |';
const types={book:'book\nStatus: Completed\nDate Completed: 2026-01-01\nRating: A',game:'game\nStatus: Queue',movie:'movie\nStatus: Queue\ntmdb_id: 101','tv-show':'tv\nSeries: true','tv-season':'tv-season\nShow: Example\nSeason: 1/2','tv-episode':'tv-episode\nSeason: 1\nEpisode: 2\nCode: S01E02\nShow: Example'};
const source=(kind:TitleKind)=>'---\nType: '+types[kind]+'\nTitle: Harbor\nPersonal: Keep\n---\n> [!summary]\n> Plot.\n\n## Review\n\nMy review.\n\n## Notes\n\nKeep this.  \n';
const layout=(kind:TitleKind,text:string,id=key)=>stockTemplate(kind)+'\n\n'+wrapWriting(text,id);
const compile=(kind:TitleKind,text:string,plain=false,template='By {{ title }}',id=key)=>
    compileTitleCustomization({...defaultTitleProfile(kind),template},source(kind),layout(kind,text,id),plain);

it.each(['\n','\r\n'])('protects literal Book history beside a generated snapshot %j',nl=>{
    const before=compile('book',table).replaceAll('\n',nl);
    const after=editBookFinish(before,{date:today,grade:'B'},today);
    expect(after).toContain(documentSlot(key,table).replaceAll('\n',nl));
    expect(readTitleWriting('book',after)).toBe('By Harbor');
    expect(after).toContain('Rating: B');
});

it('keeps two edited literal sections opaque to Quick note and Review',()=>{
    const extra=documentSlot('writing-11111111-2222-3333-4444-555555555555','## Review\n\nPrivate review 📖');
    const before=compile('book','Lead.').replace('> [!quick-note] Quick note','').replace('Lead.','## Quick note\n\nPrivate note')+'\n'+extra;
    const result=writeQuickNote(before,'Saved');
    expect(result).toContain('Private note');
    expect(readQuickNote(result).value).toBe('Saved');
    const reviewed=splitMedia(setReview(result,'New.','Harbor.md'));
    expect(reviewed.fm['Review Added']).toBe(true);
    expect(reviewed.body).toBe(splitMedia(result).body.replace('My review.','New.'));
    expect(maskMovieWriting(before)).not.toContain('Private review');
    expect(maskMovieWriting(before)).toContain('Keep this.');
});

it('does not adopt an edited literal Game heading on Start',()=>{
    const personal='## Playthroughs\n\nPersonal paragraph';
    const before=compile('game','Lead.').replace('Lead.',personal);
    const after=applyLibraryGameEdit(before,{mode:'start',date:today,platform:'PC'},today);
    expect(after).toContain(documentSlot(key,personal));
    expect(after).toContain('folio-game-history: begin');
});

it('keeps edited guide headings private in TV titles',()=>{
    const before=compile('tv-season','Lead.').replace('Lead.','### Episode 2: My example');
    expect(tvGuideBoundaries(before).inside(before.indexOf('### Episode'))).toBe(true);
});
it('keeps ordinary Movie Log available and preserves literal prose',()=>{
    const before=compile('movie','## Personal\n\n- café 📖');
    const after=planMovieFolderLog(before,'Library/Movies/Harbor.md',today).render({date:today,rating:'B',viewingNotes:'Good.'});
    expect(after).toContain(documentSlot(key,'## Personal\n\n- café 📖'));
    expect(readTitleWriting('movie',after)).toBe('By Harbor');
});
it('refuses an invented grade in a literal without a generated snapshot',()=>{
    const {app}=createMockApp();
    bindDocumentDefaults(app,()=>undefined,()=>true,()=>true);
    const before=compile('book','Lead.',false,'').replace('Lead.','## Grade\n\n**A** <!-- library-grade:v1 -->');
    expect(()=>reconcileMarkdownGrade(app,before,before.replace('Rating: A','Rating: B'),true)).toThrow();
});
it.each<[TitleKind,string]>([['book',table],['book','### Rereads'],['movie','### Completion History'],['game','#### Playthrough 1 · 2026-01-01'],['tv-season','### Episode 2: Example'],['tv-show','### Season 2'],['tv-episode','## Grade']])('refuses ambiguous plain %s literal %s',(kind,text)=>{
    expect(()=>compile(kind,text,true)).toThrow();
});
it('protects escaped examples, Unicode and CRLF offsets, and refuses damaged brackets',()=>{
    const literal=documentSlot(key,'私 📖  \n\n'+table).replaceAll('\n','\r\n');
    const example='~~~md\n'+literal+'\n~~~\n\n';
    const body=example+literal+'\r\n\r\n## Review\r\n\r\nVisible.';
    const masked=maskMovieWriting(body);
    expect(masked.startsWith(example)).toBe(true);
    expect(masked.indexOf('Visible.')).toBe(body.indexOf('Visible.'));
    expect(masked.lastIndexOf('Mine')).toBe(example.indexOf('Mine'));
    expect(()=>maskMovieWriting(literal.replace('<!-- /folio-slot:'+key+' -->',''))).toThrow();
    expect(()=>maskMovieWriting(literal+'\n'+literal)).toThrow();
});
it('keeps compatible plain layouts slot-free and rejects a literal using the snapshot key',()=>{
    const text='My draft.\n\n~~~md\n## Rereads\n~~~';
    const before=compile('book',text,true);
    expect(before).toContain(text);
    expect(before).not.toContain(key);
    expect(()=>compile('book','My draft.',false,'',movieWritingSlot)).toThrow();
});
it('preserves literal rows on arrangement after personal edits',()=>{
    const before=compile('book',table).replace('Mine','Edited 📚');
    const after=arrangeExisting('book',layout('book','Replacement.'),before);
    expect(after).toContain(documentSlot(key,table.replace('Mine','Edited 📚')));
});

it('refuses two malformed literal boundaries even without a snapshot',()=>{
    const damaged=documentSlot(key,table).replaceAll('writing-','WRITING-');
    const before=source('book')+'\n'+damaged;
    expect(()=>editBookFinish(before,{date:today,grade:'B'},today)).toThrow();
    expect(()=>writeQuickNote(before.replace(table,'## Quick note\n\nMine.'),'Saved')).toThrow();
});
