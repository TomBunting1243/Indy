import {Component,type TAbstractFile,type TFile} from 'obsidian';
import type LibraryPlugin from './main';
import type {Medium} from './media-lens-schemas';
import {DocumentIssue} from './document-defaults';
import {documentSelection,eligibleNotes} from './document-actions';
import {resolveMediaFolder} from './media-folders';
import {isScopedBookPath} from './book-folder-scope';
import {isScopedTvPath} from './tv-import-scope';
import {editorsAgree} from './editor-write-guard';
import {directMediaProperty,splitMediaFrontmatter} from './media-frontmatter';
import {moviePart,profileFromSettings,validateTitleProfile,watchMediaCustomization,type TitleKind,type TitleProfile} from './media-customization';
import {titleFields} from './title-catalog';
import {hasGameIdentity} from './game-note-eligibility';
import {tvNoteKind} from './tv-schema';
import {resolveWidget,type Layer,type WidgetLayers,type WidgetSettings} from './widget-settings';
import {titleValue,type TitleResult} from './title-values';
import {placedDocumentBlocks} from './document-blocks';
import {titleNoteBody} from './title-note-body-model';
import {gameBodyFacts} from './game-note-body-model';
import {conflictingTitleFacts,gameCompanyAdditions,factIdentity,generatedFactIdentity,gameDetailLabels,selectedTitleFacts} from './title-widget-facts';
import {authoredSections,tvSampleFacts} from './tv-note-body-model';
import {noteLines} from './page-rhythm';
import {recognizeTitleTable} from './title-table-facts';
import {readType} from './media-fields';

type Fact={label:string;value:string;fieldId?:string};
type Details={facts:Fact[];detailsIssue?:string};
export interface TitlePreview {
    label:string;
    current():boolean;
    release():void;
    field(profile:TitleProfile,id:string):TitleResult;
    render(profile:TitleProfile,options:WidgetSettings,devices?:WidgetLayers,layer?:Layer):Details;
}

function canRenderTitle(kind:TitleKind,fm:Record<string,unknown>,path:string) {
    const names=Object.keys(fm).filter(k=>k.trim().toLowerCase()==='type');
    if(names.length>1||names.some(name=>name!=='Type'&&name!=='type')) return false;
    const declared=names.length?fm[names[0]]:'';
    if(typeof declared!=='string') return false;
    const type=declared.trim().toLowerCase();
    const inferred=tvNoteKind(fm,path);
    return kind==='game'?hasGameIdentity(fm,path.slice(0,path.lastIndexOf('/')))&&!inferred
        :kind.startsWith('tv-')?(!type||type==='tv'||type===kind)&&inferred===kind
        :type===kind&&!inferred;
}
const stale=()=>new DocumentIssue('The note changed. Load its saved values again.');
const safe=(s:string)=>readType(s)==='invalid'?'':s.trim();
function scopeFor(plugin:LibraryPlugin,kind:TitleKind) {
    const {app}=plugin,{vault,metadataCache}=app, medium=kind.split('-')[0] as Medium;
    const scope=documentSelection(plugin,kind);
    const folder=resolveMediaFolder(vault,medium,plugin.readMediaFolderRevision().selection);
    if(!scope||!('folder' in folder)) throw stale();
    const accepts=(file:TFile,fm?:Record<string,unknown>)=>!!fm&&scope.accepts(file,fm)&&canRenderTitle(kind,fm,file.path);
    const active=()=>plugin.app===app&&scope.active()&&plugin.index?.isReady&&!plugin.index.isMediaPending(medium);
    const inside=(file:TFile)=>file.extension==='md'&&vault.getFileByPath(file.path)===file&&
        (medium==='tv'?isScopedTvPath(folder.path,file.path,vault.configDir)
            :kind==='book'?isScopedBookPath(file.path,folder)
                :file.parent===folder.folder&&file.path.slice(0,file.path.lastIndexOf('/'))===folder.path);
    const bind=(file:TFile)=>{
        const {path,parent,stat:{ctime,mtime,size}}=file;
        return ()=>{
            try {
                return active()&&file.path===path&&!!parent&&file.parent===parent&&vault.getFolderByPath(parent.path)===parent&&
                    path===parent.path+'/'+file.name&&inside(file)&&file.stat.ctime===ctime&&
                    file.stat.mtime===mtime&&file.stat.size===size&&accepts(file,metadataCache.getFileCache(file)?.frontmatter);
            } catch {return false;}
        };
    };
    if(!active()) throw stale();
    return {inside,bind,accepts,root:folder.path};
}

/** Metadata only. The picker must recheck the chosen handle before loading. */
export function titlePreviewChoices(plugin:LibraryPlugin,kind:TitleKind) {
    try {
        const {inside,bind,root}=scopeFor(plugin,kind);
        const files=[...new Set(eligibleNotes(plugin,kind,plugin.app.vault.getMarkdownFiles().filter(inside)))];
        const key=(text:string)=>text.normalize('NFKC').replace(/\s+/gu,' ').toLowerCase();
        const choices=files.map(file=>({file,label:safe(file.basename)||'Untitled',hint:'',current:bind(file)})).filter(c=>c.current());
        const groups=new Map<string,typeof choices>();
        for(const choice of choices) {
            const label=key(choice.label);
            if(!groups.has(label)) groups.set(label,[]);
            groups.get(label)!.push(choice);
        }
        for(const group of groups.values()) if(group.length>1) {
            // A single distinguishing ancestor is enough. Never display a path.
            const counts=new Map<string,number>();
            const folders=group.map(({file})=>file.path.slice(root.length+1).split('/').slice(0,-1).reverse().map(safe));
            for(const names of folders) for(const name of new Set(names.map(key))) counts.set(name,(counts.get(name)??0)+1);
            group.forEach((choice,i)=>{choice.hint=folders[i].find(name=>name&&counts.get(key(name))===1)??'';});
            let number=0;
            for(const choice of group) if(!choice.hint) {
                do {choice.hint='#'+(++number);} while(counts.has(choice.hint));
            }
        }
        return choices;
    } catch {throw new DocumentIssue('Check the selected folder and wait for Library to finish indexing.');}
}

const uncertain='Check Details in Reading view.';
function details(plugin:LibraryPlugin,p:TitleProfile,options:WidgetSettings,source:string,fm:Record<string,unknown>,path:string,devices?:WidgetLayers,layer:Layer='base'):Details {
    const {kind}=p,{plainMarkdown,productionHeader,renderBlocks}=plugin.settings;
    const issue=(detailsIssue:string)=>({facts:[],detailsIssue});
    if(plainMarkdown) return issue('Plain view hides Details widgets.');
    const keys=resolveWidget(options,devices,layer,kind,'details.keys').value===true;
    const first=resolveWidget(options,devices,layer,kind,'details.first').value===true;
    const block=placedDocumentBlocks(source,kind).has('details');
    const occupied=issue('This note already has a Details section. Library keeps your text in place.');
    const game=kind==='game'?gameBodyFacts(source,fm,undefined,false,conflictingTitleFacts(p,fm)):undefined;
    let extra=selectedTitleFacts(p,fm,keys);
    if(game) extra=gameCompanyAdditions(game,extra);
    const omit=(ids:Set<string>):Details=>{
        const facts=extra.filter(row=>!ids.has(generatedFactIdentity(row)));
        return {facts,detailsIssue:facts.length<extra.length?'A matching row already appears in the note.':undefined};
    };
    if(productionHeader&&(kind==='book'||kind==='game')&&source.includes('| Property | Value |')) {
        const note=noteLines(source,false);
        const at=note.lines.findIndex((line,i)=>!note.protected.has(i)&&line.trim()==='## Details');
        const table=at>=0&&recognizeTitleTable(kind,note,at+2);
        if(table) return omit(table.present);
    }
    if(block?!renderBlocks:!productionHeader) return issue('Details widgets are turned off.');
    const has=authoredSections(source);
    if(kind==='game') return has('Details')?occupied:omit(gameDetailLabels(source,fm,game));
    if(kind!=='movie'&&kind!=='book') return has('Details','Facts','Episode details','Season details','Series details')
        ?occupied:omit(new Set(tvSampleFacts(kind,fm).map(generatedFactIdentity)));
    // A native Movie table may be enhanced after Obsidian renders its cells.
    // Never infer its contents here or claim that a new row was inserted.
    if(kind==='movie'&&!block&&has('Details')) return issue(uncertain);
    // Use the host's ownership and deduplication logic, but return only the
    // selected additions. Never forward an existing table, URL or history.
    const config=kind==='movie'?{...moviePart(p),selected:p,keys,first}:undefined;
    const added=kind==='book'?extra:undefined;
    const model=titleNoteBody(kind,source,fm,path,block,config,false,added,first,true,p);
    const facts:Fact[]=[];
    for(const row of model.facts) {
        if(typeof row.value!=='string'||!safe(row.value)) continue;
        const chosen=extra.find(f=>f.fieldId===row.fieldId&&f.label===row.label&&f.value===row.value);
        if(chosen) facts.push(chosen);
        else if(kind==='movie'&&(!row.fieldId&&p.fields.some(f=>f.show&&f.key===row.label)
            ||row.label==='Runtime'&&p.widgets.runtime==='show'||row.label==='Director'&&p.widgets.director==='show'
            ||p.reads?.some(r=>r.target&&Object.hasOwn(fm,r.propertyName)&&factIdentity(r.target)===generatedFactIdentity(row)))) facts.push({label:row.label,value:row.value});
    }
    if(!model.facts.length&&has('Details')) return occupied;
    return {facts,detailsIssue:facts.length<extra.length?uncertain:undefined};
}

function settingsKey(plugin:LibraryPlugin,kind:TitleKind) {
    const s=plugin.settings;
    return JSON.stringify([profileFromSettings(s,kind),s.mediaCustomization,
        s.plainMarkdown,s.renderBlocks,s.productionHeader]);
}

export async function captureTitlePreview(plugin:LibraryPlugin,kind:TitleKind,file:TFile,alive:()=>boolean,changed?:()=>void):Promise<TitlePreview> {
    const {app}=plugin,{vault,workspace,metadataCache}=app,{path,stat:{size}}=file;
    const cleanups:(()=>void)[]=[];
    let image:{source:string;fm:Record<string,unknown>}|undefined, released=false, ready=false;
    const release=()=>{
        if(released) return;
        released=true;
        image=undefined;
        for(const fn of cleanups.splice(0)) fn();
    };
    try {
        if(!alive()) throw stale();
        const {accepts,bind}=scopeFor(plugin,kind);
        const bound=bind(file),settings=settingsKey(plugin,kind);
        const child=()=>!released&&alive()&&bound()&&settingsKey(plugin,kind)===settings&&
            (!image||accepts(file,image.fm)&&editorsAgree(app,file,image.source));
        const current=()=>{
            try {if(child()) return true;}
            catch { /* Incomplete metadata and unavailable settings invalidate the image. */ }
            release();
            return false;
        };
        const invalidate=(target?:TAbstractFile|null)=>{
            if(released) return;
            if(target===file||!current()) {
                release();
                if(ready) changed?.();
            }
        };
        if(!current()) throw stale();
        for(const ref of [vault.on('modify',invalidate),vault.on('delete',invalidate),
            vault.on('rename',invalidate),vault.on('create',invalidate)]) cleanups.push(()=>vault.offref(ref));
        const cache=metadataCache.on?.('changed',invalidate);
        if(cache) cleanups.push(()=>metadataCache.offref(cache));
        const editor=workspace.on('editor-change',(_,info)=>invalidate(info.file));
        cleanups.push(()=>workspace.offref(editor),watchMediaCustomization(app,()=>invalidate()));
        if(plugin.watchMediaFolderRevision) cleanups.push(plugin.watchMediaFolderRevision(()=>invalidate()));
        if(plugin.addChild) {
            const life=plugin.addChild(new Component());
            let unloading=false;
            life.register(()=>{unloading=true;invalidate(file);});
            cleanups.push(()=>{if(!unloading) plugin.removeChild?.(life);});
        }
        if(!current()) throw stale();
        const raw=await vault.readBinary(file);
        if(!current()||raw.byteLength!==size) throw stale();
        const source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
        if(source.includes('\0')) throw stale();
        const {fm}=splitMediaFrontmatter(source);
        const roleKeys=['Type','type','Series','Show','Season','Episode','Episode Number','Code','IGDB ID','tags'];
        if(kind==='movie') roleKeys.push('tmdb_id','TMDBId','TMDB ID','imdb_id','IMDBId','IMDB ID');
        if(kind==='game') roleKeys.push('Status','status');
        for(const key of roleKeys) {
            if(Object.hasOwn(fm,key)&&!directMediaProperty(fm,key)) throw stale();
        }
        image={source,fm};
        if(!current()) throw stale();
        ready=true;
        const use=(profile:TitleProfile)=>{
            if(!current()||!image||profile.kind!==kind) throw stale();
            return image;
        };
        return {
            label:safe(file.basename)||'Untitled',current,release,
            field(profile,id) {
                const active=use(profile);
                validateTitleProfile(profile);
                const field=titleFields(profile).find(f=>f.id===id);
                if(!field) return {reason:'Choose a property.'};
                return titleValue(profile,field,active.fm);
            },
            render(profile,options,devices,layer) {
                const active=use(profile);
                validateTitleProfile(profile);
                try {return details(plugin,profile,options,active.source,active.fm,path,devices,layer);}
                catch {return {facts:[],detailsIssue:uncertain};}
            },
        };
    } catch {release();throw stale();}
}
