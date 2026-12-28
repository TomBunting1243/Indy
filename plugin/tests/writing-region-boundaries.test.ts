import {expect,it} from 'vitest';
import {documentSlot} from '../src/document-layout';
import {applyLibraryGameEdit} from '../src/game-library-edits';
import {historyPlacement} from '../src/history-placement';
import {defaultTitleProfile} from '../src/media-customization';
import {editBookFinish} from '../src/media-add-writer-core';
import {insertTitleWriting} from '../src/movie-custom-document';
import {planMovieFolderLog} from '../src/movie-folder-log-plan';
import {movieWritingSlot,movieWritingStamp} from '../src/movie-writing-marker';
import {maskMovieWriting,movieWritingBoundary} from '../src/movie-writing-mask';
import {documentSlots} from '../src/review-order';

const date='2026-12-26', key='writing-aeeeeeee-abcd-eeee-8eef-aaaaaaaaaaaa';
const table='## Rereads\n\n| Date | Grade | Notes |\n| --- | --- | --- |\n| 2026-01-01 | A | Mine |';
const note=(type:string)=>'---\nType: '+type+'\nTitle: Harbor\n---\n> [!summary]\n> Plot.\n\n## Notes\n\nPrivate 📖\n';
const book=note('book\nStatus: Completed\nDate Completed: 2026-01-01\nRating: A');
const movie=note('movie\nStatus: Completed\nDate Completed: 2026-01-01\nRating: A\ntmdb_id: 101');
const game=note('game\nStatus: Queue');
const generated=insertTitleWriting({...defaultTitleProfile('book'),after:'summary',template:'Personal.'},book)
    .replace('Personal.',table);
const opening='<!-- folio-slot:'+movieWritingSlot+' -->';
const variants=[
    {name:'an opening dollar',before:'$',after:''},
    {name:'paired dollars',before:'  $  ',after:'$'},
    {name:'a commented details close',before:'<details>\n\n</details> <!-- end -->',after:''},
    {name:'a multiline attribute',before:'<div title="',after:'">'},
];
it.each(variants)('refuses ambiguous writing near $name',({before,after})=>{
    const wrap=(text:string)=>'\n\n'+before+'\n\n'+text+'\n\n'+after+'\n';
    const literal=(text:string)=>wrap(documentSlot(key,text));
    expect.soft(()=>editBookFinish(book+literal(table),{date,grade:'B'},date)).toThrow();
    expect.soft(()=>applyLibraryGameEdit(game+literal('## Playthroughs\n\nMine.'),{mode:'start',date,platform:'PC'},date)).toThrow();
    expect.soft(()=>planMovieFolderLog(movie+literal(table.replace('Rereads','Rewatches')),'Library/Movies/Harbor.md',date)
        .render({date,rating:'B',viewingNotes:'Good.'})).toThrow();
    const edited=generated.replace(opening,before+'\n\n'+opening).replace('## Notes',after+'\n\n## Notes');
    expect.soft(()=>editBookFinish(edited,{date,grade:'B'},date)).toThrow();
    expect.soft(()=>historyPlacement(literal(table),'history')).toThrow();
    expect.soft(()=>movieWritingBoundary(wrap(movieWritingStamp+'0123456789abcdef -->'))).toThrow();
    expect.soft(()=>documentSlots(literal(table).replaceAll('\n','\r\n'),{})).toThrow();
});

it('preserves genuine fences, unambiguous disclosures and section offsets',()=>{
    const literal=documentSlot(key,'My own 📖');
    const example='~~~md\n$\n'+literal+'\n</details> <!-- end -->\n$\n~~~\n';
    const prefix=example+'\n<details>\n\nExample\n\n</details>\n\n$\n\nExample\n\n$\n\n';
    const body=prefix+literal+'\n\n## Notes\n\nMine.';
    expect(documentSlots(body)).toMatchObject([{name:key,start:prefix.length}]);
    expect(maskMovieWriting(body).startsWith(prefix)).toBe(true);
    expect(maskMovieWriting(body).indexOf('## Notes')).toBe(body.indexOf('## Notes'));
    expect(editBookFinish(book+'\n'+body,{date,grade:'B'},date)).toContain(body);
});

it('fails closed when only the details-aware Quick note mode hides the writing',()=>{
    const body='$\n\n<div title="\n\n$\n\n'+documentSlot(key,table)+'\n\n">\n';
    expect(()=>maskMovieWriting(body)).toThrow(/writing markers/u);
});

it('rejects an ambiguous second receipt even when the real snapshot is visible',()=>{
    const body=generated+'\n\n$\n\n'+movieWritingStamp+'0123456789abcdef -->\n\n$\n';
    expect(()=>movieWritingBoundary(body)).toThrow(/writing markers/u);
    const fenced=generated+'\n\n~~~md\n$\n'+movieWritingStamp+'0123456789abcdef -->\n$\n~~~\n';
    expect(movieWritingBoundary(fenced)?.start).toBe(fenced.indexOf(opening));
});
