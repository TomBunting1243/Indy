import {localTitleValue} from './title-local-value';
import {gameBodyFacts} from './game-note-body-model';
import {eligibleStatusMedium} from './movie-status-display';
import type {App} from 'obsidian';
import {titleProfile, type TitleKind, type TitleProfile} from './media-customization';
import {titleFields} from './title-catalog';
import {widgetChoice, widgetEnabled} from './widget-settings';

type Fact = {label:string; value:string; fieldId?:string};
type Fields = Record<string,unknown>;

// Keep unrelated stock rows and unselected settings independent. An
// approved alternative cannot override a conflict with the original key.
export function conflictingTitleFacts(profile:TitleProfile,fm:Fields):Set<string> {
    const blocked=new Set<string>();
    if (!profile.reads?.length || !profile.facts.length) return blocked;
    const fields=titleFields(profile);
    for (const {target} of profile.reads) {
        if (target && profile.facts.includes(target) && localTitleValue(profile,fields,target,fm).reason) blocked.add(target);
    }
    return blocked;
}

const companies=new WeakMap<Fact,string[]>();
export function gameCompanyAdditions(model:ReturnType<typeof gameBodyFacts>,extra:Fact[]):Fact[] {
    return extra.flatMap(row=>{
        const items=companies.get(row);
        if (!items) return [row];
        const missing=model.uncredited(row.fieldId!,items);
        return missing.length?[{...row,value:missing.join(', ')}]:[];
    });
}

// Use the same selected IDs and validated values for the draft and the open
// buffer. Do not enumerate unrelated note properties or interpret them as HTML.
export function selectedTitleFacts(profile:TitleProfile, fm:Fields, keys = false): Fact[] {
    if (!profile.facts.length) return [];
    const fields = titleFields(profile);
    const rows:Fact[] = [];
    for (const id of profile.facts) {
        const field = fields.find(item => item.id === id && item.details);
        if (!field) continue;
        const {value} = localTitleValue(profile,fields,id,fm,undefined,status =>
            eligibleStatusMedium(profile.kind,fm) && Object.hasOwn(profile.labels,status) ? profile.labels[status] : status);
        if (value === undefined) continue;
        let label = keys && !id.startsWith('status.') ? field.key : field.label;
        if (id.startsWith('property.') && fields.some(other=>!other.id.startsWith('property.') &&
            [other.id,other.label,other.key].some(name=>factIdentity(name)===factIdentity(label)))) label+=' (from my notes)';
        const unit = field.unit === 'percent' ? '%' : field.unit === 'hours' ? ' h' : field.unit === 'minutes' ? ' min' : '';
        const fact={fieldId:id, label, value:Array.isArray(value) ? value.join(', ') : value + unit};
        if (profile.kind==='game' && (id==='developer' || id==='publisher') && Array.isArray(value)) companies.set(fact,value);
        rows.push(fact);
    }
    return rows;
}

export function factIdentity(label:string) {
    const key = label.trim().toLowerCase().replace(/[-_]/gu,' ');
    if (key === 'runtime (minutes)') return 'runtime';
    if (key === 'tmdb rating') return 'tmdb';
    if (key === 'pages') return 'length';
    return key;
}

// Stock rows may be named for their presentation rather than their source.
// Only generated surfaces use field IDs. Authored tables keep their labels.
export function generatedFactIdentity(row:{label:string; fieldId?:string}) {
    return row.fieldId?.startsWith('property.') ? row.fieldId : factIdentity(row.fieldId ?? row.label);
}

export function gameFactId(label:string,fm:Fields):string|undefined {
    if (label === 'Played on') return 'primary_platform';
    if (label === 'Original release') {
        if ((fm['Original Release'] ?? fm['Original release']) != null) return 'original_release';
        return fm['Release Date'] != null ? 'release_date' : 'year';
    }
}

// Developer and Publisher are covered by the named credits or by the
// fallback company rows. The Game and copy row called Played on is hardware,
// distinct from the Played On ledger of dates.
export function gameDetailLabels(text:string, fm:Fields, model = gameBodyFacts(text,fm)):Set<string> {
    const labels = new Set(model.details.map(([label])=>factIdentity(gameFactId(label,fm) ?? label)));
    if (fm.Developer) labels.add('developer');
    if (fm.Publisher) labels.add('publisher');
    return labels;
}

// Only generated rows enter here. Preserve the original formatted object
// (including a link or unit) when a selected property already has a row.
export function mergeGeneratedFacts<T>(rows:T[], extra:Fact[], first:boolean,
    key:(row:T)=>string, make:(row:Fact)=>T):T[] {
    if (!extra.length) return rows;
    const existing = new Map(rows.map(row => [key(row),row]));
    const chosen = new Map<string,T>();
    for (const fact of extra) {
        const id = generatedFactIdentity(fact);
        if (chosen.has(id) || (!first && existing.has(id))) continue;
        chosen.set(id,existing.get(id) ?? make(fact));
    }
    return first ? [...chosen.values(),...rows.filter(row=>!chosen.has(key(row)))] : [...rows,...chosen.values()];
}

export function addTitleFacts<T extends {label:string}>(rows:T[], extra:Fact[], first = false):(T|Fact)[] {
    return mergeGeneratedFacts<T|Fact>(rows,extra,first,generatedFactIdentity,row=>row);
}

export function titleAdditions(app:App, kind:TitleKind, fm:Fields) {
    return selectedTitleFacts(titleProfile(app,kind),fm,widgetEnabled(app,kind,'details.keys'));
}

export function historyLimit(table:HTMLTableElement, app:App, kind:TitleKind) {
    const limit = Number(widgetChoice(app,kind,'history.rows'));
    const rows = table.tBodies[0]?.rows;
    if (!limit || !rows || rows.length <= limit) return;
    const more = table.ownerDocument.createElement('button');
    more.type = 'button';
    more.className = 'library-see-all';
    table.after(more);
    const toggle = (open:boolean) => {
        more.textContent = open ? 'Show less' : 'See all ' + rows.length;
        more.setAttribute('aria-expanded',String(open));
        for (let i=limit; i<rows.length; i++) rows[i].hidden = !open;
    };
    toggle(false);
    more.addEventListener('click',() => toggle(more.getAttribute('aria-expanded') !== 'true'));
}
