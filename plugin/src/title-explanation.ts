import {durationText} from './display-format';
import type {TitleProfile} from './media-customization';
import type {MediaField} from './media-fields';
import {canReadProperty,titleFields} from './title-catalog';
import type {TitleResult} from './title-values';

// Only known reader messages are display text. An unexpected error, file
// location or conflicting value must never become part of the explanation.
const remedies=new Set([
    'Use a plain property or list without YAML anchors, aliases or tags for this field.',
    'Use a positive page count and a whole current page within the book.',
    'Shorten this property to 256 items and 16,384 characters or fewer.',
    'Check the type and contents of the mapped property.',
    'Use a whole, positive page count or runtime. Current page can also be zero.',
]);
const placements=new Set([
    'Plain view hides Details widgets.',
    'Details widgets are turned off.',
    'A matching row already appears in the note.',
    'This note already has a Details section. Library keeps your text in place.',
]);

function details(profile:TitleProfile, field:MediaField, issue?:string) {
    const {id}=field, {kind,widgets}=profile;
    const mode=kind==='movie' ? id==='runtime'||id==='director'||id==='genres' ? widgets[id]
        : id==='release_date' ? widgets.release : undefined : undefined;
    if (mode===false || mode==='hide') return 'Widget controls hide this field in Details.';
    if (mode==='default') return 'Widget controls use the default for '+field.label+'.';
    const personal=profile.fields.find(f=>'field.'+f.id===id);
    if (!field.details && !mode && !personal) return 'This property cannot appear in Details.';
    if (!mode && !(personal?.show??profile.facts.includes(id))) return 'Show in Details is off.';
    if (issue) return placements.has(issue)?issue:'Check Details in Reading view.';
    return mode?'Widget controls allow this field in Details.':'Show in Details is on.';
}

/** Describe the selected result without copying prose, identifiers, links,
 * list items or raw note values into a second part of the editor. */
export function explainField(profile:TitleProfile, chosen:MediaField, result:TitleResult, detailsIssue?:string):string {
    const fields=titleFields(profile);
    const field=fields.find(f=>f.id===chosen.id);
    if (!field || /^(?:field|property)\./u.test(field.id) && !canReadProperty(field.key))
        return 'Choose a property.';
    const {label,id,kind}=field, {value,reason,absence,via}=result;
    const keys=(name:string)=>{
        const item=fields.find(f=>f.id===name);
        return item?[item.key,...item.aliases].filter(k=>!profile.reads?.some(r=>r.propertyName===k)||canReadProperty(k)):[];
    };
    const names=keys(id);
    if (reason) {
        if (reason==='Two spellings of this property disagree. Resolve the conflict first.') {
            const pair=names.length===2?names.join(' and '):'Two property names for '+label;
            return pair+' disagree. Check both values.';
        }
        return label+' is unavailable. '+(remedies.has(reason)?reason:'Check the property type, size and contents.');
    }
    const from=via && names.includes(via)?via:field.key;
    if (absence || value===undefined) {
        if (id==='remaining_pages') {
            const blank=absence==='blank' && via && [...keys('pages'),...keys('current_page')].includes(via);
            return (blank?via+' is empty. ':'')+'Remaining pages needs both Pages and Current Page.';
        }
        return absence==='blank'?from+' is empty.':label+' is missing. Check '+field.key+'.';
    }
    const numeric=typeof value==='string' && /^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(value) &&
        value.length<=24 && Number.isFinite(Number(value));
    let text=from!==label?label+' uses '+from+'. ': '';
    if (id==='remaining_pages' && numeric) {
        const [pages,page]=via?.split(' − ')??[];
        const formula=keys('pages').includes(pages)&&keys('current_page').includes(page)?pages+' − '+page:'Pages − Current Page';
        text='Remaining pages uses '+formula+'. The result is '+value+'.';
    } else if (kind==='minutes' && numeric && Number.isSafeInteger(Number(value)) && Number(value)>=0) {
        text+=(text?'Its value':label)+' is '+value+(value==='1'?' minute. ':' minutes. ')+'That’s '+durationText(Number(value)*60000)+'.';
    } else if (kind==='checkbox' && (value==='true'||value==='false')) {
        text+=label+' is '+(value==='true'?'checked':'unchecked')+'.';
    } else if (Array.isArray(value)) {
        text=label+' has '+value.length+(value.length===1?' item':' items')+(from===label?'':' from '+from)+'.';
    } else if (kind==='number' && numeric && field.source!=='Identifier') {
        text+=label+' is '+value+(field.unit?' '+field.unit:'')+'.';
    } else text+=label+' has a value.';
    return text+' '+details(profile,field,detailsIssue);
}
