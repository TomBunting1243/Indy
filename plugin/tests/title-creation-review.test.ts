import {afterEach, describe, expect, it, vi} from 'vitest';
import {createBookAddCreationHost} from '../src/book-add-creation';
import {captureBookFolderScope} from '../src/book-folder-scope';
import {reviewBooksForList} from '../src/book-list-review';
import {bindDocumentDefaults} from '../src/document-defaults';
import {prepareNewNote} from '../src/document-layout';
import {stockTemplate} from '../src/document-template';
import {reviewGamesForList} from '../src/game-list-review';
import {MediaCreationWriter, prepareCreation, type CreationRequest} from '../src/media-creation';
import {bindMediaCustomization, defaultCustomizationDraft, refreshMediaCustomization, storedMediaCustomization} from '../src/media-customization';
import {captureGameCreationScope, type MediaFolderRevision} from '../src/media-folders';
import {splitMediaFrontmatter} from '../src/media-frontmatter';
import {readTitleWriting} from '../src/movie-custom-document';
import {productionAdd, productionAddMany} from '../src/plugin-creation';
import {DEFAULT_SETTINGS} from '../src/settings';
import {creationSnapshot} from '../src/title-creation-review';
import {createMockApp, installObsidianDom, TFile, TFolder} from './obsidian-mock';
import {fixture as sheetFixture} from './playlist-add-script-fixture';

const today='2026-12-26', pendingPlaylist='[[Library/Playlists/New|Friday]]';
type Kind='book'|'game';
function request(kind:Kind,id=1):CreationRequest {
    const name='Crossing '+id, finish={date:today,grade:''}, status='Backlog';
    return kind==='book'
        ? {medium:kind,today,status,finish,metadata:{id:'/works/OL'+id+'W',openLibrary:'/works/OL'+id+'W',title:name,authors:['Sam','Jo']}}
        : {medium:kind,today,status,finish,metadata:{id,name,involved_companies:[{company:{name:'River Studio',id:10},developer:true}]}};
}

const cleanup:Array<()=>void>=[];
afterEach(()=>{
    while(cleanup.length)cleanup.pop()!();
    vi.useRealTimers();vi.unstubAllGlobals();document.body.replaceChildren();
});
function fixture(kind:Kind) {
    const f=createMockApp(), folder=new TFolder('Collection/'+kind);
    f.files.set(folder.path,folder);
    const selected=():MediaFolderRevision=>({selection:{version:1,paths:{[kind]:folder.path}},revision:0});
    const settings=structuredClone(DEFAULT_SETTINGS), draft=defaultCustomizationDraft();
    const save=()=>{
        settings.mediaCustomization=storedMediaCustomization(draft);
        refreshMediaCustomization(f.app);
    };
    cleanup.push(bindMediaCustomization(f.app,()=>settings),
        bindDocumentDefaults(f.app,()=>settings.documentTemplates,()=>settings.markdownOnlyNewNotes,()=>settings.writeMarkdownGrade));
    const create=f.raw.vault.create;
    Object.assign(f.raw.vault,{configDir:'.obsidian',getFolderByPath:(path:string)=>f.files.get(path),
        create:async(path:string,text:string)=>{
            const file=await create(path,text);
            folder.children.push(file);
            return file;
        },
        readBinary:async(file:TFile)=>new TextEncoder().encode(f.texts.get(file.path)!).buffer,
    });
    Object.assign(f.raw.fileManager,{trashFile:async(file:TFile)=>{
        f.files.delete(file.path);f.texts.delete(file.path);
        folder.children=folder.children.filter(child=>child!==file);
    }});
    Object.assign(f.raw.metadataCache,{resolvedLinks:{},unresolvedLinks:{},
        getFileCache:(file:TFile)=>({frontmatter:splitMediaFrontmatter(f.texts.get(file.path)!).fm})});
    const book=kind==='book'?captureBookFolderScope(f.app.vault,selected):undefined;
    const game=kind==='game'?captureGameCreationScope(f.app.vault,selected):undefined;
    const writer=new MediaCreationWriter(f.app,kind,'production',()=>true,undefined,undefined,book,game);
    cleanup.push(()=>writer.dispose());
    const find=()=>game?reviewGamesForList(f.app,{scope:game,active:()=>true},()=>true):reviewBooksForList(f.app,selected,()=>true);
    return {...f,folder,writer,selected,settings,profile:draft.profiles[kind],save,find};
}

for(const kind of ['book','game'] as const)describe(kind+' production creation',()=>{
    it.each([true,false])('keeps stock bytes, writes only a snapshot of the pending playlist and undoes after changes, plain=%s',async plain=>{
        const f=fixture(kind), input=request(kind);
        f.settings.markdownOnlyNewNotes=plain;
        const base=await prepareCreation(input,'production');
        expect((await f.writer.prepare(input)).content).toBe(prepareNewNote(f.app,kind,base.content,'Crossing 1'));
        const token=kind==='book'?'author':'developer';
        f.profile.template='{{status.label}} ({{status.value}}) · {{'+token+' | join:" + "}} · {{playlists}}';
        f.profile.labels.Backlog='Someday';f.save();
        const doc=await f.writer.prepare({...input,pendingPlaylist});
        expect(doc.path).toBe(f.folder.path+'/Crossing 1.md');
        expect(readTitleWriting(kind,doc.content,doc.path)).toBe('Someday (Backlog) · '+(kind==='book'?'Sam + Jo':'River Studio')+' · Friday');
        const {fm}=splitMediaFrontmatter(doc.content);
        expect(fm.Status).toBe('Backlog');expect(fm).not.toHaveProperty('Playlists');
        const result=await f.writer.commit([doc],'Added',{silent:true});
        expect(f.texts.get(doc.path)).toBe(doc.content);
        f.profile.template='Later';f.save();
        await f.writer.undo(result.id);
        expect(f.texts.size).toBe(0);
    });
    it('pins the sheet, preparation, and final queue callback with no writes on conflict',async()=>{
        const f=fixture(kind), input=request(kind), titleSettingsSnapshot=creationSnapshot(f.app,kind);
        f.profile.template='My {{title}}';f.save();
        await expect(f.writer.prepare({...input,titleSettingsSnapshot})).rejects.toThrow(/settings changed/u);
        const preparing=f.writer.prepare(input);
        f.settings.documentTemplates={[kind]:{version:1,revision:1,body:stockTemplate(kind)}};
        await expect(preparing).rejects.toThrow(/settings changed/u);
        const doc=await f.writer.prepare(input);
        const beforeCreate=()=>{f.settings.markdownOnlyNewNotes=!f.settings.markdownOnlyNewNotes;};
        await expect(f.writer.commit([doc],'Add',{silent:true,beforeCreate})).rejects.toThrow(/settings changed/u);
        expect(f.writes).toEqual([]);
    });
    it('refuses held script helpers after a settings change',async()=>{
        const f=fixture(kind), plugin={app:f.app,disposed:false,creationWriter:async()=>f.writer} as unknown as Parameters<typeof productionAdd>[0];
        const single=await productionAdd(plugin,kind), batch=await productionAddMany(plugin,kind);
        f.profile.template='Later';f.save();
        await expect(single!.add(request(kind),'Add')).rejects.toThrow(/settings changed/u);
        await expect(batch!.add([request(kind)],'Add')).rejects.toThrow(/settings changed/u);
        expect(f.writes).toEqual([]);
    });
    it('rejects a stale list, then saves a reviewed batch with exact Undo',async()=>{
        const f=fixture(kind), requests=[request(kind),request(kind,2)], stale=await f.find();
        f.profile.template='My {{title}}';f.save();
        await expect(stale.add(requests,'Add',()=>true)).rejects.toThrow(/settings changed · find titles again/u);
        expect(f.writes).toEqual([]);
        const fresh=await f.find(), receipt=await fresh.add(requests,'Add',()=>true);
        expect(receipt.files).toHaveLength(2);
        receipt.files.forEach((file,i)=>expect(readTitleWriting(kind,f.texts.get(file.path)!,file.path)).toBe('My Crossing '+(i+1)));
        f.profile.template='New wording';f.save();
        await receipt.undo();expect(f.texts.size).toBe(0);
    });
    it('rolls the first creation back when settings change before the second title',async()=>{
        const f=fixture(kind);
        const docs=await Promise.all([1,2].map(id=>f.writer.prepare(request(kind,id))));
        const beforeCreate=()=>{if(f.texts.size){f.profile.template='New wording';f.save();}};
        await expect(f.writer.commit(docs,'Add',{silent:true,beforeCreate})).rejects.toThrow(/settings changed/u);
        expect(f.writes.map(w=>w.path)).toEqual([docs[0].path]);
        expect(f.texts.size).toBe(0);
    });
    it.each([true,false])('passes the opening signature through the queued provider request, playlist=%s',async playlist=>{
        installObsidianDom();vi.useFakeTimers();
        const f=sheetFixture(kind,playlist);
        cleanup.push(f.unload);
        let signature='opening';
        f.tp.user.titleSettingsSnapshot=(medium:string)=>medium+signature;
        if(playlist)Object.assign(f.handoff,{pendingPlaylist});
        const sheet=await f.open();
        signature='changed';
        const provider=kind==='book'?f.tp.user.bookSearchProvider(f.m.app,f.tp,{}):null;
        const row=provider?provider.toPlaylistItem((await provider.search('Book')).items[0]):f.meta.game;
        await sheet.commit([row],'Backlog',f.sheet);
        await f.jobs[0].run();
        expect(f.add.mock.calls[0][0]).toMatchObject({titleSettingsSnapshot:kind+'opening',pendingPlaylist:playlist?pendingPlaylist:undefined});
        f.sheet.close();
    });
});

it('retains the exact manual Book scan proof and a linked peer through Add and Undo',async()=>{
    const f=fixture('book'), title='By hand';
    f.profile.template='New {{title}}';f.save();
    const peer=f.addFile(f.folder.path+'/Earlier.md','---\nType: book\nTitle: Earlier\n---\n[[Unrelated]]\n');
    f.folder.children.push(peer);
    const original=f.texts.get(peer.path);
    const host=createBookAddCreationHost(f.app,f.selected);
    cleanup.push(()=>host.dispose());
    const attempt=host.open().manualNewAttempt(title,'Backlog',today), {verify}=await attempt.scan();
    const result=await attempt.add({metadata:{title,id:'',manual:true,authors:[]},status:'Backlog',finish:{date:today,grade:''},
        titleSettingsSnapshot:creationSnapshot(f.app,'book')},'Added',verify);
    expect(readTitleWriting('book',f.texts.get(result.createdPath)!)).toBe('New By hand');
    await result.undo();
    expect([...f.texts]).toEqual([[peer.path,original]]);
});
