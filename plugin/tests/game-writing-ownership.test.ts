import {expect, it} from 'vitest';
import {applyGameEdit, gameHistoryTable, parseGameRuns, START} from '../src/game-edits-core';
import {inspectFolderGame, prepareFolderPlay} from '../src/game-folder-session-state';
import {openScopedGameStart} from '../src/game-folder-start';
import {applyLibraryGameEdit, assertGameActionFields, hasLegacyPlaythroughs, legacyGameDiscard, prepareLegacyGameHistory} from '../src/game-library-edits';
import {startOrFinishGame} from '../src/media-add-writer-core';
import {defaultTitleProfile} from '../src/media-customization';
import {captureGameCreationScope} from '../src/media-folders';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {insertTitleWriting} from '../src/movie-custom-document';
import {movieWritingBoundary} from '../src/movie-writing-mask';
import {createMockApp, TFolder} from './obsidian-mock';

const today='2026-12-26', draft={mode:'start' as const,date:today,platform:'PC'};
const note='---\nType: video game\nStatus: Queue\nTitle: Harbor\nPersonal: 2 # keep\n---\n> [!summary]\n> Keep me.\n\n## Review\n\nOld review.\n';
const personal='## Playthroughs\n\nMine. 🐚 漢字';
const seeded=insertTitleWriting({...defaultTitleProfile('game'),after:'summary',template:'Café 🌿\n\nPersonal.'},note);
function span(text:string) {
    const {body}=splitMediaFrontmatter(text), slot=movieWritingBoundary(body)!;
    return body.slice(slot.start,slot.end);
}
function setup(before:string) {
    const {app,raw,files,texts,writes,addFile}=createMockApp(), root='Collection/Games', path=root+'/Harbor.md';
    files.set(root,new TFolder(root));
    addFile(path,before);
    const file=app.vault.getFileByPath(path)!;
    Object.assign(raw.vault,{configDir:'.obsidian',getFolderByPath:(name:string)=>files.get(name)??null,
        readBinary:async()=>new TextEncoder().encode(texts.get(path)).buffer});
    const scope=captureGameCreationScope(app.vault,()=>({revision:1,selection:{version:1,paths:{game:root}}}));
    return {writes,read:()=>texts.get(path)!,open:()=>openScopedGameStart(app.vault,scope,{file,path},()=>true,today)};
}

it.each(['Personal.',personal,personal+'\n\n'+gameHistoryTable([])])('scoped Start keeps the entire writing slot and Undo restores the BOM and CRLF (%#)',async value=>{
    const before='\uFEFF'+seeded.replace('Personal.',value).replaceAll('\n','\r\n');
    const f=setup(before), sheet=await f.open();
    expect(sheet.context().playthrough).toBeUndefined();
    const undo=await sheet.save(draft,today), after=f.read();
    expect(span(after)).toBe(span(before));
    expect(after.slice(after.indexOf('Old review.'))).toContain('## Playthroughs\r\n\r\n'+START);
    expect(after).toContain('Personal: 2 # keep');
    expect(after).not.toMatch(/(?<!\r)\n/u);
    await undo();
    expect(f.read()).toBe(before);
});

const ledger='\n## Playthroughs\n\n'+gameHistoryTable([])+'\n';
it.each(['before','after'])('uses only the real ledger %s private tables, callouts and journal entries',where=>{
    const example=personal+ledger+'\n> [!warning|no-icon] Playthrough 99\n\n#### Playthrough 91 · 2026-12-20 · Session · 2 h';
    const source=seeded.replace('Personal.',example);
    const before=where==='after'?source+ledger:source.replace('> [!summary]',ledger+'\n> [!summary]');
    expect(hasLegacyPlaythroughs(before)).toBe(false);
    const after=applyLibraryGameEdit(before,{...draft,notes:'Actual start'},today);
    assertGameActionFields(before,after);
    expect(span(after)).toBe(span(before));
    expect(parseGameRuns(splitMediaFrontmatter(after).body).map(run=>run.id)).toEqual([1]);
    expect(after.replace(span(after),'')).toContain('#### Playthrough 1 · '+today+' · Started');
});

it.each(['preview','add'])('protects writing and literal examples in the %s writer',kind=>{
    const content=seeded.replace('video game',kind==='preview'?'game\njack_preview_of: Harbor':'game')
        .replace('Personal.',personal+ledger)+'\n~~~md\n## Playthroughs\n~~~\n';
    const next=kind==='preview'?applyGameEdit(content,draft,today):startOrFinishGame(content,'In Progress',{...draft,grade:''},today);
    expect(span(next)).toBe(span(content));
    expect(next).toContain('~~~md\n## Playthroughs\n~~~\n');
    expect(next.slice(next.lastIndexOf('~~~'))).toContain(START);
});

it.each(['stamp','open','close'])('refuses damaged %s without publishing',async part=>{
    const bad=seeded.replace('Personal.',personal).replace(part==='stamp'?'writing:v1:':part==='open'?'folio-slot:':'/folio-slot:','damaged');
    const f=setup(bad), sheet=await f.open();
    await expect(sheet.save(draft,today)).rejects.toThrow();
    expect(f.writes).toHaveLength(0);
    expect(f.read()).toBe(bad);
});

it('keeps private tables and examples out of scoped session totals and Finish',()=>{
    const before=seeded.replace('Personal.',personal+ledger+'\n#### Playthrough 1 · '+today+' · Session · 19 h')+ledger;
    const active=applyLibraryGameEdit(before,draft,today), root='Collection/Games';
    expect(inspectFolderGame(active,root,'session',today).playthrough).toBe(1);
    const logged=prepareFolderPlay(active,root,'session',{mode:'session',date:today,hours:2},today).after;
    const finished=prepareFolderPlay(logged,root,'session',{mode:'finish',date:today},today).after;
    expect(span(finished)).toBe(span(before));
    expect(splitMediaFrontmatter(finished).fm['Time Played']).toBe(2);
    expect(parseGameRuns(splitMediaFrontmatter(finished).body)[0]).toMatchObject({status:'Completed',hours:2});
});

it('converts or discards only the real legacy scaffold',()=>{
    const legacy='\n## Playthroughs\n\n> [!warning|no-icon] Playthrough 1\n> **Started**: '+today+'\n';
    const before=seeded.replace('Queue','In Progress').replace('Personal.',legacy)+legacy;
    const migrated=prepareLegacyGameHistory(before,'session',today).content;
    expect(span(migrated)).toBe(span(before));
    expect(migrated.replace(span(migrated),'')).toContain(START);
    const discarded=legacyGameDiscard(before).discard({Status:'Queue'});
    expect(span(discarded)).toBe(span(before));
    expect(discarded.replace(span(discarded),'')).not.toContain('**Started**');
});

it('refuses a damaged real ledger even alongside a complete private example',()=>{
    const before=seeded.replace('Personal.',ledger)+'\n## Playthroughs\n\n'+START+'\n';
    expect(()=>applyLibraryGameEdit(before,draft,today)).toThrow();
});

it('ignores a fenced copy of writing and preserves the original slot',()=>{
    const original=seeded.replace('Personal.',personal);
    const example='~~~md\n'+span(original)+'\n~~~\n';
    const before=original+'\n'+example;
    const after=applyLibraryGameEdit(before,draft,today);
    expect(span(after)).toBe(span(original));
    expect(after).toContain(example);
    expect(after.slice(after.lastIndexOf('~~~'))).toContain(START);
});

it('refuses duplicate visible ownership and a ledger split by private writing',()=>{
    const duplicate=seeded+'\n'+span(seeded)+'\n';
    expect(()=>applyLibraryGameEdit(duplicate,draft,today)).toThrow();
    const split=note+ledger.replace(START,START+'\n'+span(seeded));
    expect(()=>applyLibraryGameEdit(split,draft,today)).toThrow();
});
