import {describe,expect,it,vi} from 'vitest';
import {defaultMovieCustomization,storedMovieCustomization} from '../src/movie-customization';
import type LibraryPlugin from '../src/main';
import {bindMediaCustomization,copyDraft,customizationDraft,defaultCustomizationDraft} from '../src/media-customization';
import {applyPreset,capturePreset,validateShelf,type PresetShelf} from '../src/customization-presets';
import {mediaReviewContext,saveCustomizationDraft,validateCustomizationDraft} from '../src/media-custom-actions';
import {editSettingsDocument,normalizeSettings,settingsDocumentText} from '../src/settings-model';
import {MediaFolderSettings} from '../src/media-folder-settings';
import {createMockApp} from './obsidian-mock';

function example() {
    const draft=defaultCustomizationDraft();
    draft.profiles.movie.fields=[{id:'seats',key:'Seats',type:'number',ask:true,show:true}];
    draft.profiles.movie.widgets.runtime='hide';
    draft.profiles.book.reads=[{id:'leaf',propertyName:'Leaf',type:'number',target:'current_page'}];
    draft.profiles.book.facts=['current_page','author'];
    draft.profiles['tv-season'].labels.Watching='On now';
    draft.profiles.game.labels.Queue='Play next';
    draft.options={movie:{'history.rows':'10'},'tv-episode':{'history.rows':'3'}};
    draft.devices={mobile:{movie:{runtime:'default'},options:{all:{'history.rows':'5'}}},desktop:{movie:{playlist:false}}};
    return draft;
}

function shelf():PresetShelf {
    return {version:1,items:[{id:crypto.randomUUID(),name:'Café',image:capturePreset(example())}]};
}

// Exercise storage's actual guarded process and confirmation, with no filesystem.
async function fixture(raw:object={}) {
    const {app,writes}=createMockApp();
    let disk=JSON.stringify(raw);
    const settings=normalizeSettings(raw);
    const changed=vi.fn();
    const adapter={
        exists:async()=>true,read:async()=>disk,
        process:vi.fn(async (_:string,transform:(text:string)=>string)=>disk=transform(disk)),
    };
    const store=new MediaFolderSettings({
        path:()=> 'test-settings',active:()=>true,ready:async()=>{},settings:()=>settings,
        vault:()=>({configDir:'test',getFolderByPath:()=>null,adapter}),initialize:vi.fn(),publish:vi.fn(),
    });
    const revision=store.beginSnapshot();
    await store.applySnapshot(revision,raw);
    store.finishSnapshot(revision);
    const plugin={app,settings,runtimeReady:true,saveSettings:()=>store.saveOrdinary(),
        refreshMediaPages:changed,onExternalSettingsChange:vi.fn()} as unknown as LibraryPlugin;
    bindMediaCustomization(app,()=>settings);
    return {plugin,writes,changed,adapter,draft:()=>customizationDraft(app),disk:()=>JSON.parse(disk),
        modify:(value:object)=>{disk=JSON.stringify(value);},review:mediaReviewContext(plugin)};
}

describe('Whole Library setup',()=>{
    it('isolates images and drafts, rebinds TV labels and keeps active dormant options',()=>{
        const original=example(),image=capturePreset(original);
        expect(image.movie.fields[0]).toMatchObject({propertyName:'Seats'});
        expect(image.movie.fields[0]).not.toHaveProperty('key');
        const active=defaultCustomizationDraft();
        active.options={'tv-episode':{'history.rows':'10'}};
        const result=applyPreset(active,image);
        expect(result.options['tv-episode']).toEqual({'history.rows':'10'});
        expect(result.profiles['tv-season'].labels).toBe(result.profiles['tv-show'].labels);
        result.profiles['tv-episode'].labels.Watching='Now';
        result.profiles.movie.fields[0].key='People';
        result.devices!.mobile!.movie!.runtime='show';
        result.profiles.book.facts.reverse();
        expect(image).toEqual(capturePreset(example()));
        expect(original).toEqual(example());
        const blank=applyPreset(result,capturePreset(defaultCustomizationDraft()));
        expect(blank.profiles).toEqual(active.profiles);
        expect(blank.devices).toBeUndefined();
        expect(blank.options).toEqual(active.options);
    });

    it('refuses malformed images, ambiguous names, excessive sizes, raw field keys and cross-root collisions',()=>{
        const good=shelf(),item=good.items[0],{movie,media}=item.image;
        const row=(image:unknown)=>({version:1,items:[{...item,image}]});
        for(const bad of [
            {...good,version:2},{...good,items:[item,{...item,id:crypto.randomUUID(),name:'CAFE'}]},
            {...good,items:[item,{...item,name:'Other'}]}, {...good,items:[{...item,name:' '}]},
            {...good,items:Array(9).fill(item)}, {...good,previous:{movie,extra:'x'.repeat(4*1024*1024)}},
            row({...item.image,shelf:good}),row({movie:{...movie,fields:example().profiles.movie.fields}}),
            row({movie:{...movie,template:'future'}}),row({movie,media:{...media,devices:{mobile:{movie:{runtime:true}}}}}),
            row({movie,media:{version:1,titles:{movie:{reads:[{id:'seat',propertyName:'Seats',type:'number'}]}}}}),
        ]) {
            expect(()=>validateShelf(bad as PresetShelf)).toThrow();
            expect(normalizeSettings({customizationPresets:bad}).customizationPresetsInvalid).toBe(true);
        }
    });

    it('quarantines future customization, retains original JSON on unrelated saves and refuses unsafe filtering',()=>{
        const raw={customizationPresets:{version:2,extra:['x',2]},movieCustomization:{...shelf().items[0].image.movie,template:'future'},
            mediaCustomization:{version:1,titles:{game:{document:{future:'keep'}}}}};
        const before=normalizeSettings(raw);
        expect(before).toMatchObject({customizationPresetsInvalid:true,movieCustomizationInvalid:true,mediaCustomizationInvalid:true});
        const changed=editSettingsDocument(raw,before,{...before,hoverCards:false});
        expect(JSON.parse(settingsDocumentText(changed))).toEqual({...raw,hoverCards:false});
        expect(()=>settingsDocumentText({...raw,customizationPresets:{version:2,key:'filtered'}})).toThrow();
        expect(()=>settingsDocumentText({customizationPresets:{...shelf(),items:[{...shelf().items[0],name:'token: sample'}]}})).toThrow();
    });

    it('saves active roots and shelf once, restores Previous after reload and undoes to absent roots',async()=>{
        const f=await fixture({extra:'preserve'}),start=f.draft(),next=example();
        next.shelf={...shelf(),previous:capturePreset(start)};
        await saveCustomizationDraft(f.plugin,start,next,f.review);
        expect(f.adapter.process).toHaveBeenCalledTimes(1);
        expect(f.changed).toHaveBeenCalledTimes(1);
        expect(f.disk().movieCustomization.fields[0]).toHaveProperty('propertyName','Seats');
        const reloaded=await fixture(f.disk()),saved=reloaded.draft();
        expect(saved).toEqual(next);
        const previous=applyPreset(saved,saved.shelf!.previous!);
        expect(previous.profiles).toEqual(start.profiles);
        expect(previous.options['tv-episode']).toEqual({'history.rows':'3'});
        await saveCustomizationDraft(f.plugin,next,start,f.review);
        expect(f.disk()).toEqual({extra:'preserve'});
        expect(f.draft()).toEqual(start);
        expect(f.writes).toHaveLength(0);
    });

    it('restores explicitly stored defaults independently on Undo',async()=>{
        for(const raw of [{movieCustomization:storedMovieCustomization(defaultMovieCustomization())},{mediaCustomization:{version:1}},
            {movieCustomization:storedMovieCustomization(defaultMovieCustomization()),mediaCustomization:{version:1,titles:{},options:{}}}]) {
            const f=await fixture(raw),start=f.draft(),next=example();
            await saveCustomizationDraft(f.plugin,start,next,f.review);
            expect(f.disk()).not.toEqual(raw);
            await saveCustomizationDraft(f.plugin,next,copyDraft(start),f.review);
            expect(f.disk()).toEqual(raw);
        }
    });

    it('retains unreadable shelves through active edits and blocks any replacement',async()=>{
        const bad={version:4,extra:['future']},f=await fixture({customizationPresets:bad});
        const start=f.draft(),next=copyDraft(start);
        expect(start.shelfInvalid).toBe(true);
        next.profiles.movie.labels.Queue='Watch next';
        await saveCustomizationDraft(f.plugin,start,next,f.review);
        expect(f.disk().customizationPresets).toEqual(bad);
        await expect(saveCustomizationDraft(f.plugin,next,{...next,shelf:shelf()},f.review)).rejects.toThrow();
    });

    it('rejects stale state, changed dependencies, unconfirmed writes and a retired editor',async()=>{
        for(const failure of ['disk','shelf','context','interrupted','retired']) {
            const f=await fixture(),start=f.draft(),next=example();
            if(failure==='disk') f.modify({customizationPresets:shelf()});
            if(failure==='shelf') f.plugin.settings.customizationPresets=shelf();
            if(failure==='context') f.plugin.settings.markdownOnlyNewNotes=true;
            if(failure==='interrupted') f.adapter.process.mockImplementationOnce(async(_,change)=>{
                f.modify(JSON.parse(change('{}')));
                throw Error('lost acknowledgement');
            });
            await expect(saveCustomizationDraft(f.plugin,start,next,f.review,undefined,()=>failure!=='retired')).rejects.toThrow();
            expect(f.adapter.process).toHaveBeenCalledTimes(failure==='interrupted'?1:0);
            expect(f.changed).not.toHaveBeenCalled();
        }
    });

    it('guards property identity within a setup and accepts a validated independent lineage',async()=>{
        const f=await fixture(),before=example(),other=copyDraft(before);
        other.profiles.book.reads![0].propertyName='Bookmark';
        expect(()=>validateCustomizationDraft(f.plugin,before,other)).toThrow();
        const switched=applyPreset(before,capturePreset(other));
        expect(()=>validateCustomizationDraft(f.plugin,before,switched,switched)).not.toThrow();
    });
});
