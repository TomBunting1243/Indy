import {describe,expect,it,vi} from 'vitest';
import type LibraryPlugin from '../src/main';
import {createMockApp} from './obsidian-mock';
import {DEFAULT_SETTINGS} from '../src/settings';
import {normalizeSettings,editSettingsDocument,settingsDocumentText} from '../src/settings-model';
import {bindMovieCustomization,refreshMovieCustomization,defaultMovieCustomization} from '../src/movie-customization';
import {
    TITLE_KINDS, assertTitleProfile, bindMediaCustomization, customizationDraft, defaultCustomizationDraft,
    defaultTitleProfile, mediaStatusLabel, mediaStatusValue, readMediaCustomization, refreshMediaCustomization,
    storedMediaCustomization, titleProfile, titleStatuses, validateTitleProfile, watchMediaCustomization,
} from '../src/media-customization';
import {widgetSpecs,widgetScopes,widgetPreference,widgetValue,widgetValues,widgetRevision,setWidgetPreference} from '../src/widget-settings';
import {previewTitleCustomization} from '../src/media-custom-actions';
import {readTitleWriting} from '../src/movie-custom-document';
import {mediaFields} from '../src/media-fields';
import {DocumentIssue} from '../src/document-defaults';

describe('native title examples',()=>{
    const probe={movie:'director',book:'author',game:'primary_platform','tv-show':'network','tv-season':'show','tv-episode':'code'};
    for(const kind of TITLE_KINDS) for(const plain of [true,false]) for(const scenario of ['typical','sparse','completed'] as const){
        it(kind+' · '+scenario+(plain?' plain':''),()=>{
            const {app,writes}=createMockApp();
            const plugin={app,settings:{...DEFAULT_SETTINGS,markdownOnlyNewNotes:plain}} as LibraryPlugin;
            const p=defaultTitleProfile(kind);
            p.template='## My thoughts about {{title}}\n\n{{'+probe[kind]+'}}';
            const result=previewTitleCustomization(plugin,p,{},scenario);
            expect(result.writing).toContain(String(result.fm.Title));
            expect(readTitleWriting(kind,result.content)).toBe(result.writing);
            if(scenario!=='sparse') expect(result.writing.split('\n\n')[1]).toBeTruthy();
            if(plain) expect(result.content).not.toMatch(/^(?:```|~~~)(?:library|base)\b/mu);
            expect(writes).toHaveLength(0);
        });
    }
    it.each(TITLE_KINDS)('can pull every catalog entry into an actual %s example',kind=>{
        const plugin={app:createMockApp().app,settings:DEFAULT_SETTINGS} as LibraryPlugin;
        const p=defaultTitleProfile(kind);
        for(const scenario of ['typical','sparse','completed'] as const) {
            p.template='Fields\n\n'+mediaFields(kind).map(({id})=>'• '+id+' is {{'+id+'}}').join('\n');
            expect(()=>previewTitleCustomization(plugin,p,{},scenario),kind+' '+scenario).not.toThrow();
        }
    });
});

it('persists only changed fields and shares TV labels while keeping episode facts local',()=>{
    const draft=defaultCustomizationDraft();
    expect(storedMediaCustomization(draft)).toBeUndefined();
    draft.profiles['tv-episode'].labels.Watching='On now';
    draft.profiles['tv-episode'].facts=['code'];
    draft.profiles.book.facts=['author','pages'];
    draft.profiles.game.template='{{primary_platform}}';
    const raw={version:1,titles:{book:{facts:['author','pages']},game:{template:'{{primary_platform}}'},
        'tv-show':{labels:{Watching:'On now'}},'tv-episode':{facts:['code']}}};
    expect(storedMediaCustomization(draft)).toEqual(raw);
    const model=normalizeSettings({mediaCustomization:raw});
    const {app}=createMockApp();
    const release=bindMediaCustomization(app,()=>model);
    expect(customizationDraft(app)).toEqual(draft);
    const copy=customizationDraft(app);
    copy.profiles.book.facts.reverse();
    expect(titleProfile(app,'book').facts).toEqual(['author','pages']);
    for(const kind of ['tv','tv-season','tv-episode','tv-show']){
        expect(mediaStatusLabel(app,kind,'Watching')).toBe('On now');
        expect(mediaStatusValue(app,kind,'On now')).toBe('Watching');
        expect(mediaStatusLabel(app,kind,'Planning')).toBe('Planning');
    }
    release();
    expect(titleProfile(app,'book').facts).toEqual([]);
});

it('has 21 supported status slots, accepts only unambiguous distinct names and preserves stored IDs',()=>{
    const kinds=['movie','book','game','tv-show'] as const;
    expect(kinds.flatMap(kind=>titleStatuses(kind))).toHaveLength(21);
    for(const kind of kinds) {
        for(const name of ['BÁcklog','Upcoming','Bad: name','\u202e','A'.repeat(49),'  Shelf ','Waiting']) {
            const p=defaultTitleProfile(kind);
            p.labels.Queue=name;
            expect(()=>validateTitleProfile(p,defaultTitleProfile(kind)),kind+' '+name).toThrow(DocumentIssue);
        }
        const p=defaultTitleProfile(kind);
        p.labels.Queue='Watch soon';
        p.labels.Backlog='watch   soon';
        expect(()=>validateTitleProfile(p)).toThrow(DocumentIssue);
        expect(mediaStatusLabel(undefined,kind,'Completed','original presentation')).toBe('original presentation');
        expect(mediaStatusValue(undefined,kind,'qUeue')).toBe('Queue');
    }
});

it('keeps each registered widget choice usable, scoped and lossless through the production JSON serializer',()=>{
    const options=defaultCustomizationDraft().options;
    const specIds=new Set<string>(),keys=new Set<string>();
    for(const spec of widgetSpecs) {
        expect(specIds.has(spec.id),spec.id).toBe(false); specIds.add(spec.id);
        expect(spec.kinds.length).toBeGreaterThan(0);
        expect(spec.options.length).toBeGreaterThan(0);
        for(const option of spec.options) {
            const key=spec.id+'.'+option.id;
            expect(keys.has(key),key).toBe(false); keys.add(key);
            expect(key).toMatch(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/u);
            const valid=option.choices?Object.keys(option.choices):[true,false];
            expect(valid,key).toContain(option.default);
            const alternative=valid.find(v=>v!==option.default)!;
            expect(alternative,key).toBeDefined();
            for(const scope of widgetScopes(spec,option)) {
                expect(widgetValue(undefined,scope,key),key).toBe(option.default);
                for(const choice of valid) {
                    setWidgetPreference(options,scope,key,choice);
                    expect(widgetPreference(options,scope,key)).toEqual({source:scope,value:choice});
                }
                setWidgetPreference(options,scope,key,alternative);
            }
        }
    }
    const stock=normalizeSettings({}), updated={...stock,mediaCustomization:{version:1 as const,options}};
    const disk=JSON.parse(settingsDocumentText(editSettingsDocument({},stock,updated)));
    expect(normalizeSettings(disk)).toEqual(updated);
    expect(editSettingsDocument(disk,updated,stock)).toEqual({});
});

it('distinguishes explicit matching choices from inheritance and isolates changes by App',()=>{
    const {app}=createMockApp(), other=createMockApp().app;
    const settings=normalizeSettings({});
    const draft=defaultCustomizationDraft();
    const offMovie=bindMovieCustomization(app,()=>settings.movieCustomization);
    const off=bindMediaCustomization(app,()=>settings);
    const changed=vi.fn();
    const unsub=watchMediaCustomization(app,changed);
    const key='header.cover';
    setWidgetPreference(draft.options,'all',key,false);
    setWidgetPreference(draft.options,'book',key,true);
    settings.mediaCustomization=storedMediaCustomization(draft);
    expect(refreshMediaCustomization(app)).toBe(true);
    expect(widgetValue(app,'book',key)).toBe(true);
    expect(widgetValue(app,'movie',key)).toBe(false);
    expect(widgetValue(other,'movie',key)).toBe(true);
    expect(refreshMediaCustomization(app)).toBe(false);
    const before=widgetRevision(app,'book');
    setWidgetPreference(draft.options,'book',key);
    settings.mediaCustomization=storedMediaCustomization(draft);
    refreshMediaCustomization(app);
    expect(widgetValue(app,'book',key)).toBe(false);
    expect(widgetRevision(app,'book')).not.toBe(before);
    settings.movieCustomization=defaultMovieCustomization();
    settings.movieCustomization.labels.Queue='Watch this';
    refreshMovieCustomization(app);
    expect(mediaStatusLabel(app,'movie','Queue')).toBe('Watch this');
    expect(changed).toHaveBeenCalledTimes(3);
    unsub();off();offMovie();
    expect(widgetValue(app,'movie',key)).toBe(true);
});

it('quarantines unknown versions, fields, scopes and actions without clobbering the stored object',()=>{
    for(const bad of [
        {version:3},{version:1,titles:{article:{template:'x'}}},{version:1,titles:{movie:{template:'x'}}},
        {version:1,titles:{book:{facts:['author','author']}}},{version:1,titles:{book:{facts:['token']}}},
        {version:1,titles:{book:{after:'episodes'}}},{version:1,titles:{game:{labels:{Planning:'Not now'}}}},
        {version:1,titles:{'tv-season':{labels:{Queue:'Mine'}}}},{version:1,titles:{movie:{facts:['runtime']}}},
        {version:1,options:{all:{'header.cover':1}}},{version:1,options:{book:{'tv-episodes.date':false}}},
        {version:1,options:{game:{'header.unregistered':false}}},{version:1,options:{library:{'header.cover':true}}},
        JSON.parse('{"version":1,"titles":{"__proto__":{"template":"x"}}}'),
    ]) {
        expect(readMediaCustomization(bad)).toBeUndefined();
        const raw={mediaCustomization:bad},model=normalizeSettings(raw);
        expect(model.mediaCustomizationInvalid).toBe(true);
        expect(model.mediaCustomization).toBeUndefined();
        const {app}=createMockApp(),off=bindMediaCustomization(app,()=>model);
        expect(()=>assertTitleProfile(app,'book')).toThrow(DocumentIssue);
        expect(editSettingsDocument(raw,model,{...model,hoverCards:false})).toEqual({...raw,hoverCards:false});
        off();
    }
});

it('round-trips dormant episode history choices without including them in the effective presentation',()=>{
    const {app}=createMockApp(), stock=normalizeSettings({});
    const options={'tv-episode':{'history.reverse':true,'history.rows':'3'},all:{'history.reverse':true,'history.rows':'5'}};
    const updated={...stock,mediaCustomization:{version:1 as const,options}};
    const disk=JSON.parse(settingsDocumentText(editSettingsDocument({},stock,updated)));
    const loaded=normalizeSettings(disk);
    expect(loaded).toEqual(updated);
    const off=bindMediaCustomization(app,()=>loaded);
    try {
        expect(storedMediaCustomization(customizationDraft(app))?.options).toEqual(options);
        expect(widgetValues(app,'tv-episode',key=>key.startsWith('history.'))).toEqual([true]);
        expect(widgetValue(app,'tv-episode','history.reverse')).toBe(false);
        expect(widgetValue(app,'tv-episode','history.rows')).toBe('all');
        expect(widgetValues(app,'tv-season',key=>key.startsWith('history.'))).toEqual([true,true,'5']);
        expect(()=>setWidgetPreference(options,'tv-episode','history.reverse',false)).toThrow(DocumentIssue);
    } finally {off();}
});
