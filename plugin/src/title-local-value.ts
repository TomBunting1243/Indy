import {bookPageProgress} from './book-progress-model';
import {directMediaProperty} from './media-frontmatter';
import {readField,readType,type MediaField} from './media-fields';
import type {TitleProfile} from './media-customization';
import type {TitleResult} from './title-values';

export function localTitleValue(profile:TitleProfile, fields:readonly MediaField[], id:string, fm:Record<string,unknown>,
    check?:(field:MediaField)=>void, statusLabel?:(value:string)=>string):TitleResult {
    const field=fields.find(item=>item.id===id);
    if (!field) return {reason:'Choose a property.'};
    if (id==='remaining_pages') {
        const [pages,page]=['pages','current_page'].map(key=>localTitleValue(profile,fields,key,fm,check));
        if (pages.reason || page.reason) return pages.reason ? pages : page;
        if (pages.value===undefined || page.value===undefined) return pages.value===undefined ? pages : page;
        const progress=bookPageProgress(page.value,pages.value);
        return progress ? {value:String(progress.pages-progress.page),via:pages.via+' − '+page.via}
            : {reason:'Use a positive page count and a whole current page within the book.'};
    }
    const yaml='Use a plain property or list without YAML anchors, aliases or tags for this field.';
    let reason=yaml;
    try {
        check?.(field);
        const keys=[field.key,...field.aliases].filter(key=>Object.hasOwn(fm,key));
        if (!keys.length) return {absence:'missing'};
        if (keys.some(key=>!directMediaProperty(fm,key))) return {reason:yaml};
        reason='Check this property’s type and size.';
        for (const read of profile.reads??[]) {
            if ((read.target??'property.'+read.id)!==id || !keys.includes(read.propertyName)) continue;
            const raw=fm[read.propertyName], type=readType(raw);
            if (!type && keys.length===1) return {absence:'blank',via:keys[0]};
            if (type && type!==read.type) {
                const items:unknown[]=Array.isArray(raw)?raw:[raw];
                let size=0;
                if (items.length>256 || items.some(item=>typeof item==='string' && (size+=item.length)>16384))
                    return {reason:'Shorten this property to 256 items and 16,384 characters or fewer.'};
                return {reason:'Check the type and contents of the mapped property.'};
            }
            if (type==='number' && (id==='pages' || id==='current_page' || id==='runtime') &&
                (!Number.isSafeInteger(raw) || Number(raw)<(id==='current_page'?0:1)))
                return {reason:'Use a whole, positive page count or runtime. Current page can also be zero.'};
        }
        const labels:Record<string,string>=profile.labels;
        const label=statusLabel??(status=>Object.hasOwn(labels,status)?labels[status]:status);
        const value=readField(field,fm,message=>{reason=message;throw Error();},label);
        const via=keys[0];
        return value===undefined ? {absence:'blank',via} : {value,via};
    } catch {return {reason};}
}
