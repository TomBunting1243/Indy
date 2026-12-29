import {DocumentIssue} from './document-defaults';
import {moviePart,readMediaCustomization,storedMediaCustomization,profileFromSettings,TITLE_KINDS,
    type CustomizationDraft,type MediaCustomization} from './media-customization';
import {readMovieCustomization,storedMovieCustomization} from './movie-customization';
import {preserveDormantWidgets} from './widget-settings';

export interface PresetImage {
    movie:ReturnType<typeof storedMovieCustomization>;
    media?:MediaCustomization;
}
export interface PresetShelf {
    version:1;
    items:{id:string;name:string;image:PresetImage}[];
    previous?:PresetImage;
}

const invalid=()=>new DocumentIssue('Library cannot safely use these presets. Check their version and settings.');
function shape(value:unknown,...keys:string[]) {
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k))) throw invalid();
}
function decode(image:PresetImage) {
    shape(image,'movie','media');
    const movieCustomization=readMovieCustomization(image.movie);
    if(!movieCustomization||image.movie.fields.some(field=>!Object.hasOwn(field,'propertyName'))||
        !Object.hasOwn(image.movie,'template')||Object.keys(image.movie.widgets).length!==6||
        typeof image.movie.widgets.runtime!=='string'||typeof image.movie.widgets.director!=='string') throw invalid();
    const mediaCustomization=readMediaCustomization(image.media,movieCustomization);
    if('media' in image&&!mediaCustomization) throw invalid();
    return {movieCustomization,mediaCustomization};
}

export function validateShelf(shelf:PresetShelf) {
    shape(shelf,'version','items','previous');
    if(shelf.version!==1||!Array.isArray(shelf.items)) throw invalid();
    if(shelf.items.length>8) throw new DocumentIssue('Keep up to eight presets. Delete one before making another.');
    const text=JSON.stringify(shelf),limit=4*1024*1024;
    if(text.length>limit||new TextEncoder().encode(text).length>limit)
        throw new DocumentIssue('Presets and Previous setup must fit within 4 MB. Delete a preset to make space.');
    const names=new Set<string>(),ids=new Set<string>();
    for(const item of shelf.items) {
        shape(item,'name','id','image');
        const {name,id}=item;
        if(typeof id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id)||ids.has(id)) throw invalid();
        ids.add(id);
        if(typeof name!=='string'||name!==name.trim()||!name||name.length>64||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(name))
            throw new DocumentIssue('Use a preset name of 1 to 64 characters without leading or trailing spaces.');
        const key=name.normalize('NFKD').replace(/\p{M}/gu,'').replace(/\s+/gu,' ').toLowerCase();
        if(!key||names.has(key)) throw new DocumentIssue('Give each preset a distinct name.');
        names.add(key);
        decode(item.image);
    }
    if('previous' in shelf) decode(shelf.previous!);
}

export function capturePreset(draft:CustomizationDraft):PresetImage {
    const media=storedMediaCustomization(draft);
    return {movie:storedMovieCustomization(moviePart(draft.profiles.movie)),...media?{media}:{}};
}

/** Rebuild a fresh draft without sharing mutable settings or replacing inert legacy choices. */
export function applyPreset(draft:CustomizationDraft,image:PresetImage):CustomizationDraft {
    const settings=decode(image);
    const {options={},devices}=settings.mediaCustomization??{};
    preserveDormantWidgets(draft.options,options);
    const profiles={} as CustomizationDraft['profiles'];
    for(const kind of TITLE_KINDS) profiles[kind]=profileFromSettings(settings,kind);
    profiles['tv-episode'].labels=profiles['tv-season'].labels=profiles['tv-show'].labels;
    return {...draft,...structuredClone({profiles,options,devices})};
}
