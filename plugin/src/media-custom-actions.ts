import type LibraryPlugin from './main';
import type {LibrarySettings} from './settings';
import {SettingsEdit} from './settings-edit';
import {DocumentIssue, DOCUMENT_KINDS} from './document-defaults';
import {prepareCreationSync} from './media-creation-core';
import {updateBookProgress} from './media-add-writer-core';
import {applyLibraryGameEdit} from './game-library-edits';
import {renderTvSeason,renderTvShow} from './tv-render';
import {QUICK_NOTE_CALLOUT,summaryCallout} from './note-callouts';
import {editMediaFrontmatter,splitMediaFrontmatter} from './media-frontmatter';
import {validateReads} from './title-catalog';
import {prepareNewNote} from './document-layout';
import {applyMovieValues} from './movie-custom-properties';
import {validateShelf} from './customization-presets';
import {defaultMovieCustomization,readMovieCustomization,refreshMovieCustomization,type MovieValues} from './movie-customization';
import {TITLE_KINDS,moviePart,profileFromSettings,refreshMediaCustomization,storedMediaCustomization,validateTitleProfile,
    type CustomizationDraft,type TitleKind,type TitleProfile} from './media-customization';

type Example='typical'|'sparse'|'completed';
const today='2024-08-16', date='2024-08-09';
const seeds=new Map<string,string>();
/** The same pure writers as Add. No file resolution, image loading, services or current-note data. */
function sample(kind:TitleKind,scenario:Example):string {
    const id=kind+scenario;
    const known=seeds.get(id);
    if(known) return known;
    const complete=scenario==='completed', sparse=scenario==='sparse', status=complete?'Completed':'Queue';
    const finish={date:today,grade:'A',favorite:true};
    const queuePosition=complete?undefined:1;
    let content:string;
    if(kind==='movie') {
        const metadata={title:'The Last Ferry',...(sparse?{}:{release_date:date,runtime:102,
            genres:[{id:1,name:'Drama'},{id:2,name:'Adventure'}],
            credits:{cast:[],crew:[{id:1,name:'Mira Chen',job:'Director'}]},
            overview:'On the last crossing of the summer, two old friends meet again.'})};
        content=prepareCreationSync({medium:kind,status,today,queuePosition,metadata,finish:complete?
            {date:today,rating:'A',favorite:true,viewingMode:'Theater',theater:['Harbor Cinema'],viewingNotes:'Opening night',reviewText:''}
            :undefined},'production').content;
    } else if(kind==='book') {
        content=prepareCreationSync({medium:kind,status,today,queuePosition,finish,
            metadata:{id:'',manual:true,title:'A Map of the Sound',authors:sparse?[]:['Lena Park','Eli West'],
                ...(sparse?{}:{pages:328,published:date,publisher:'Shore Press',categories:['Nature','Essays'],highlights:'> Across the sound, the islands turned blue.',
                    description:'A field guide to the islands, told through a year of walks.'})}},'production').content;
        if(!sparse) content=updateBookProgress(content,{date:complete?today:date,page:complete?328:96},today);
    } else if(kind==='game') {
        content=prepareCreationSync({medium:kind,status:'Queue',today,finish:{...finish,platform:sparse?undefined:'PC'},
            metadata:{id:0,manual:true,name:'River Lights',...(sparse?{}:{platforms:[{id:1,name:'PC'},{id:2,name:'Switch'}],
                ownedPlatforms:['PC'],first_release_date:Date.parse(date)/1000,genres:[{id:1,name:'Adventure'}],
                involved_companies:[{company:{id:1,name:'River Studio'},developer:true}],hltbMain:8,
                summary:'Light the beacons on a winding river before dawn.'})}},'production').content;
        if(!sparse) {
            content=applyLibraryGameEdit(content,{mode:'start',date,platform:'PC'},today);
            content=applyLibraryGameEdit(content,{mode:'session',date:today,hours:2},today);
        }
        if(complete) content=applyLibraryGameEdit(content,{mode:'finish',date:today,grade:'A'},today);
    } else {
        const name='Island Radio', episode='The first signal', overview='A new voice joins the night shift.';
        const show={id:0,name,poster:'',backdrop:'',overview:sparse?'':'A local station serves a chain of islands.'};
        const meta={firstAired:sparse?'':date,lastAired:sparse?'':today,network:sparse?'':'Coast TV',
            creators:sparse?[]:['Rae Young'],genres:sparse?[]:['Drama'],totalSeasons:2,totalEpisodes:12,airingStatus:sparse?'':'Returning series'};
        if(kind==='tv-show') {
            content=renderTvShow({show,meta,status,today,queuePosition,completed:complete?{date:today,rating:'A'}:undefined,
                seasonSummaries:sparse?[]:[{number:1,linkPath:name+' (Season 1)',poster:'',year:'2024',episodes:6,overview}]});
        } else if(kind==='tv-season') {
            const season={season_number:1,episode_count:1,air_date:meta.firstAired,overview:sparse?'':overview,
                episodes:sparse?[]:[{episode_number:1,name:episode,air_date:date,overview}]};
            content=renderTvSeason({show,showNoteLinkPath:name,season,seasonDetails:season,totalSeasons:2,meta,targetStatus:status});
        } else {
            // Episodes are existing notes only. This local fixture models the accepted note shape.
            content=['---','Type: tv-episode','Title: '+episode,'Code: S01E01','Show: "[[Island Radio]]"',
                'Season: 1',`Episode Number: 1\nCompleted: ${String(complete)}`,
                ...sparse?[]:['Director: [Rae Young]','Writer: [Kai North]','Date Aired: '+date,'Summary: '+overview],
                ...complete?['Date Watched: '+today,'Rating: A','Favorite: true']:[],
                '---',QUICK_NOTE_CALLOUT,'',...sparse?[]:[summaryCallout(overview),'']].join('\n');
        }
    }
    seeds.set(id,content);
    return content;
}

export function previewTitleCustomization(plugin:LibraryPlugin,profile:TitleProfile,values:MovieValues={},scenario:Example='typical') {
    const {kind}=profile;
    const {documentTemplates}=plugin.settings;
    const layout=documentTemplates?.[kind];
    if(layout?.revision===0) throw new DocumentIssue('Check the saved '+DOCUMENT_KINDS[kind]+' layout in Note templates before continuing.');
    const context:{today:string;show?:Record<string,unknown>}={today};
    if(kind==='tv-season'||kind==='tv-episode') context.show=splitMediaFrontmatter(sample('tv-show',scenario)).fm;
    let source=sample(kind,scenario);
    if(profile.reads?.length && scenario!=='sparse') {
        validateReads(profile);
        const examples={text:'Sam',number:3,checkbox:true,date,list:['Sam','Jo']};
        source=editMediaFrontmatter(source,fm=>{
            for(const read of profile.reads!) {
                if(!read.target&&!Object.hasOwn(fm,read.propertyName)) fm[read.propertyName]=examples[read.type];
            }
        });
    }
    if(kind==='movie') source=applyMovieValues(source,moviePart(profile),values);
    const content=prepareNewNote(plugin.app,kind,source);
    return {content,fm:splitMediaFrontmatter(content).fm,context:{...context,source:content}};
}

const conflict=()=>new DocumentIssue('Library settings changed. Keep a copy of your draft and reopen Customize Library.');
const context=(s:LibrarySettings)=>JSON.stringify([TITLE_KINDS.map(k=>s.documentTemplates?.[k]),s.markdownOnlyNewNotes,s.writeMarkdownGrade,s.mediaFolders]);
export function mediaReviewContext(plugin:LibraryPlugin,_next?:CustomizationDraft) {
    return context(plugin.settings);
}

export function validateCustomizationDraft(_plugin:LibraryPlugin,before:CustomizationDraft,next:CustomizationDraft,baseline=before) {
    if(next.shelfInvalid!==before.shelfInvalid||next.shelfInvalid&&next.shelf) throw conflict();
    if(next.shelf) validateShelf(next.shelf);
    for(const kind of TITLE_KINDS) {
        try {validateTitleProfile(next.profiles[kind],baseline.profiles[kind]);}
        catch(error) {throw Object.assign(error instanceof DocumentIssue?error:conflict(),{kind});}
    }
}

function encoded(draft:CustomizationDraft) {
    const media=storedMediaCustomization(draft);
    const movie=readMovieCustomization(moviePart(draft.profiles.movie));
    if(!movie) throw conflict();
    const {shelf,shelfInvalid}=draft;
    return {media,movie,shelf,signature:JSON.stringify([movie,media,shelf,shelfInvalid])};
}
function signature(settings:LibrarySettings) {
    if(settings.mediaCustomizationInvalid||settings.movieCustomizationInvalid) throw conflict();
    const profiles={} as CustomizationDraft['profiles'];
    for(const kind of TITLE_KINDS) profiles[kind]=profileFromSettings(settings,kind);
    return encoded({profiles,options:settings.mediaCustomization?.options??{},devices:settings.mediaCustomization?.devices,
        shelf:settings.customizationPresets,shelfInvalid:settings.customizationPresetsInvalid}).signature;
}

// The editor retains the saved draft and clones the Undo target. Keep storage shape out of preset images.
const undoRoots=new WeakMap<CustomizationDraft,Pick<LibrarySettings,'movieCustomization'|'mediaCustomization'>&{signature:string}>();

/** One guarded save for the Movie and shared settings. The same checks protect Undo. */
export async function saveCustomizationDraft(plugin:LibraryPlugin,expected:CustomizationDraft,next:CustomizationDraft,reviewed:string,
    verify?:()=>Promise<boolean>,current?:()=>boolean,baseline=expected) {
    const valid=(s:LibrarySettings)=>context(s)===reviewed;
    if(plugin.disposed||!plugin.runtimeReady||!valid(plugin.settings)) throw conflict();
    const before=encoded(expected),after=encoded(structuredClone(next));
    if(signature(plugin.settings)!==before.signature) throw conflict();
    const {movieCustomization,mediaCustomization}=plugin.settings;
    const prior=structuredClone({movieCustomization,mediaCustomization,signature:before.signature});
    const undo=undoRoots.get(expected);
    const restoring=undo?.signature===after.signature;
    if(restoring) after.media=undo.mediaCustomization;
    validateCustomizationDraft(plugin,expected,next,baseline);
    if(verify&&!(await verify())||current&&!current()) throw conflict();
    const edit=new SettingsEdit(settings=>{
        if(plugin.disposed||!plugin.runtimeReady||signature(settings)!==before.signature||!valid(settings)||!edit.confirmed&&current&&!current()||
            // Confirmed edits replay onto older queued snapshots. The live model already includes the edit.
            !edit.confirmed && settings!==plugin.settings &&
                (signature(plugin.settings)!==before.signature||!valid(plugin.settings))) throw conflict();
        if(JSON.stringify(before.movie)!==JSON.stringify(after.movie)) {
            if(!(restoring&&undo.movieCustomization)&&JSON.stringify(after.movie)===JSON.stringify(defaultMovieCustomization())) delete settings.movieCustomization;
            else settings.movieCustomization=structuredClone(after.movie);
        }
        if(JSON.stringify(before.media)!==JSON.stringify(after.media)) {
            if(after.media) settings.mediaCustomization=structuredClone(after.media);
            else delete settings.mediaCustomization;
        }
        if(JSON.stringify(before.shelf)!==JSON.stringify(after.shelf)) {
            if(after.shelf) settings.customizationPresets=structuredClone(after.shelf);
            else delete settings.customizationPresets;
        }
    },'customize');
    try {
        await edit.save(plugin);
    } catch(error) {
        if(error instanceof DocumentIssue) throw error;
        if(!plugin.disposed) {
            try {await plugin.onExternalSettingsChange();}
            catch { /* Keep the draft when confirmation is unavailable. */ }
        }
        throw new DocumentIssue('Library couldn’t confirm the save. Keep a copy of your draft and reopen Customize Library to check.');
    }
    if((!edit.confirmed&&!edit.confirmedByReload)||plugin.disposed||!plugin.runtimeReady||current&&!current()||!valid(plugin.settings)||signature(plugin.settings)!==after.signature) throw conflict();
    undoRoots.set(next,prior);
    const changed=refreshMediaCustomization(plugin.app);
    if(refreshMovieCustomization(plugin.app)||changed) plugin.refreshMediaPages?.();
}
