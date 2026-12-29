import {credentialText} from './media-fields';
import {displayDate} from './display-format';
import {directMediaProperty} from './media-frontmatter';
import {localTitleValue} from './title-local-value';
import {titleFields} from './title-catalog';
import {titleProfile, type TitleProfile} from './media-customization';
import {addTitleFacts, selectedTitleFacts, factIdentity} from './title-widget-facts';
import {appMovieWidgets,widgetEnabled} from './widget-settings';
import type {App} from 'obsidian';
import {names} from './media-lens-schemas';
import {movieCustomization, type MovieCustomization} from './movie-customization';
import {movieFieldText, readMovieValues} from './movie-custom-properties';
import type {TitleFact} from './title-note-body-model';

type Fields = Record<string, unknown>;
type DetailRow = {label: string; value: string};

type MovieDetails = MovieCustomization & {selected?:TitleProfile; keys?:boolean; first?:boolean};

export function customMovieDetails(app: App): MovieDetails | undefined {
    const base = movieCustomization(app);
    const config = {...base,widgets:appMovieWidgets(app,base.widgets)};
    const selected = titleProfile(app,'movie');
    if (selected.facts.length || selected.reads?.some(r=>r.target && ['runtime','director','genres','release_date'].includes(r.target))) return {...config, selected, keys:widgetEnabled(app,'movie','details.keys'), first:widgetEnabled(app,'movie','details.first')};
    const {runtime, release, genres, director} = config.widgets;
    return runtime !== 'default' || director !== 'default' || !release || !genres || config.fields.some(field => field.show)
        ? config : undefined;
}

// In Default mode the stock renderer decides whether to deduplicate Runtime.
// A change to a different fact must not override that decision.
export function overrideMovieRuntime(config?: MovieCustomization): boolean {
    return config?.widgets.runtime === 'show' || config?.widgets.runtime === 'hide';
}

// The stock definition-list conversion unwraps a bold label, moving its
// text nodes. Remember their origin so Hide still respects authored markup.
const formattedLabels = new WeakSet<Node>();

const excluded = '.callout,.internal-embed,.markdown-embed,blockquote,td,th,li';

/** Obsidian may mount a table directly or inside its table wrapper. Only
 * those top-level shapes belong to the note's Details section. */
export function movieDetailsTable(host: HTMLElement): HTMLTableElement | null {
    if (host.closest(excluded)) return null;
    const tables = host.querySelectorAll<HTMLTableElement>(
        ':scope > table, :scope > .table-wrapper > table, :scope > .el-table > table, :scope > .el-table > .table-wrapper > table');
    if (tables.length !== 1) return null;
    const table = tables[0];
    if (table.closest(excluded) || table.querySelector('table,caption,tfoot,[rowspan],[colspan]')) return null;
    if (table.parentElement?.matches('.table-wrapper') && table.parentElement.childElementCount !== 1) return null;
    for (const bold of table.querySelectorAll('tbody tr > :first-child > strong')) {
        for (const node of bold.childNodes) formattedLabels.add(node);
    }
    return table;
}

function factKey(label: string) {
    const key = label.trim().toLowerCase();
    return key === 'runtime (minutes)' ? 'runtime' : key;
}

function visible(config: MovieCustomization, label: string): boolean {
    switch (factKey(label)) {
        case 'runtime': return config.widgets.runtime !== 'hide';
        case 'release date': return config.widgets.release;
        case 'genres': return config.widgets.genres;
        case 'director': return config.widgets.director !== 'hide';
        default: return true;
    }
}

function extraRows(config: MovieDetails, fm: Fields): DetailRow[] {
    const stock = movieRows(config,fm);
    if (!config.selected) return stock;
    const extra = selectedTitleFacts(config.selected,fm,config.keys).filter(row => visible(config,row.label));
    return addTitleFacts(stock,extra,config.first);
}

function movieRows(config: MovieDetails, fm: Fields, resolved?: Map<string,TitleFact|null>): DetailRow[] {
    const rows: DetailRow[] = [];
    const profile=config.selected;
    const fields=profile?.reads?.length && titleFields(profile);
    const mapped=(id:string, key:string) => profile && fields && profile.reads?.some(r=>r.target===id && Object.hasOwn(fm,r.propertyName))
        ? localTitleValue(profile,fields,id,fm).value
        : Object.hasOwn(fm,key) && directMediaProperty(fm,key) ? fm[key] : undefined;
    const duration = config.widgets.runtime === 'show' ? mapped('runtime','Runtime') : undefined;
    const runtime = typeof duration === 'string' ? duration.trim() : duration;
    const minutes = typeof runtime === 'string' && /^\d+$/u.test(runtime) ? Number(runtime) : runtime;
    if (typeof minutes === 'number' && Number.isSafeInteger(minutes) && minutes > 0) {
        rows.push({label: 'Runtime', value: minutes + ' min'});
    } else if (typeof minutes === 'string' && /[1-9]/u.test(minutes) && plainFact('runtime', minutes)) {
        rows.push({label: 'Runtime', value: minutes});
    }
    const directors = config.widgets.director === 'show' ? mapped('director','Director') : undefined;
    if (typeof directors === 'string' || (Array.isArray(directors) && directors.every(v => typeof v === 'string'))) {
        const value = names(directors).join(', ');
        if (value) rows.push({label: 'Director', value});
    }
    if (profile && fields) {
        for (const [id,label] of [['genres','Genres'],['release_date','Release date']]) {
            if (!visible(config,label) || !profile.reads?.some(r=>r.target===id && Object.hasOwn(fm,r.propertyName))) continue;
            const {value,reason}=localTitleValue(profile,fields,id,fm);
            if (reason) resolved?.set(label,null);
            if (value!==undefined) {
                const row={label,value:Array.isArray(value)?value.join(', '):displayDate(value)||value};
                rows.push(row);
                resolved?.set(label,id==='release_date'?{...row,paired:true,fieldId:id}:row);
            }
        }
    }
    const shown = config.fields.filter(field => field.show && directMediaProperty(fm, field.key));
    if (!shown.length) return rows;
    const read = (fields: MovieCustomization['fields']) => {
        // The v1 validator intentionally rejects extra presentation keys.
        const {version,labels,widgets} = config;
        const values = readMovieValues({version,labels,widgets,fields}, fm);
        for (const field of fields) {
            const value = values[field.id];
            if (value !== undefined && !(Array.isArray(value)?value.some(credentialText):typeof value==='string'&&credentialText(value))) rows.push({label: field.key, value: movieFieldText(value)});
        }
    };
    try {read(shown);} catch {
        // A malformed or ambiguous personal property must not suppress other facts.
        if (shown.length > 1) for (const field of shown) {
            try {read([field]);} catch { /* Leave invalid values in the author's properties. */ }
        }
    }
    return rows;
}

// Keep the editor comparison key limited to visible values. Entire YAML
// objects can contain cycles and unrelated private properties.
export function movieDetailsKey(config: MovieCustomization, fm: Fields): string {
    const {runtime, director, genres, release} = config.widgets;
    return JSON.stringify([runtime, director, genres, release, extraRows(config, fm)]);
}

export function generatedMovieFacts(config: MovieDetails, fm: Fields, facts: TitleFact[], authored=false): TitleFact[] {
    // Stock facts know neither the mapped alternatives nor their conflicts.
    // Reconcile in place before deduplication, leaving authored cells alone.
    const resolved = !authored && config.selected?.reads?.length ? new Map<string,TitleFact|null>() : undefined;
    const additions = movieRows(config,fm,resolved);
    const rows = facts.flatMap(fact => {
        const mapped = resolved?.get(fact.label);
        return mapped===null || !visible(config,fact.label) ? [] : [mapped??fact];
    });
    const present = new Set(facts.map(fact => factKey(fact.label)));
    const stock = rows.concat(additions.filter(row => !present.has(factKey(row.label))));
    if (!config.selected) return stock;
    return addTitleFacts(stock,selectedTitleFacts(config.selected,fm,config.keys).filter(row=>visible(config,row.label)),config.first);
}

// Treat ambiguous text as authored content. Only a simple name, date, list
// of genres or duration can be withdrawn by a display preference.
function plainFact(key: string, text: string): boolean {
    if (key === 'runtime') return /^(?:\d+(?:\s*(?:m|min|minutes))?|\d+\s*h(?:\s*\d+\s*m)?)$/iu.test(text);
    if (key === 'release date') return /^(?:\d{4}(?:-\d{2}(?:-\d{2})?)?|(?:\d{1,2} )?\p{L}+ \d{4})$/u.test(text);
    if (key === 'director' || key === 'genres') {
        return text.split(',').every(item => {
            const words = item.trim().split(/\s+/u);
            return words.length <= 8 && words.every((word, index) =>
                /^[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}’'-]*$/u.test(word) || /^\p{Lu}\.$/u.test(word)
                || index > 0 && /^(?:de|del|der|di|la|van|von|da|du|dos|y|the|of|and)$/u.test(word));
        });
    }
    return false;
}

/** Change only a recognized Details presentation. Keep every Markdown cell
 * and link in place. Remove only the rows this mount added on retirement. */
export function customizeMovieTable(list: HTMLElement, config: MovieDetails, fm: Fields, register: (dispose: () => void) => void): void {
    if (list.closest(excluded + ',details')) return;
    const table = list.tagName === 'TABLE';
    if (table) {
        const head = list.querySelector(':scope > thead > tr');
        if (!head || head.children.length !== 2 || head.parentElement?.children.length !== 1 || head.querySelector('th > *') ||
            !/^(?:Fact|Property|Field|Detail)$/iu.test(head.children[0].textContent?.trim() ?? '') ||
            head.children[1].textContent?.trim() !== 'Value' || list.querySelector('caption,tfoot,table,[rowspan],[colspan]')) return;
    }
    const rows = [...list.querySelectorAll<HTMLElement>(table ? ':scope > tbody > tr' : ':scope > .library-credits-row')];
    if (!rows.length || rows.some(row => row.children.length !== 2)) return;
    const labels = new Map<string, number>();
    for (const row of rows) {
        const key = factKey(row.children[0].textContent ?? '');
        labels.set(key, (labels.get(key) ?? 0) + 1);
    }
    const hidden: HTMLElement[] = [];
    for (const row of rows) {
        const [key, value] = row.children;
        const label = factKey(key.textContent ?? '');
        if (row.hidden || (key.firstChild && formattedLabels.has(key.firstChild)) || labels.get(label) !== 1 || visible(config, label) ||
            [key, value].some(cell => cell.childNodes.length !== 1 || cell.firstChild?.nodeType !== 3) ||
            !plainFact(label, value.textContent?.trim() ?? '')) continue;
        hidden.push(row);
        row.hidden = true;
        row.classList.add('library-movie-detail-hidden');
    }
    if (table && !list.hidden && hidden.length === rows.length) {
        list.hidden = true;
        list.classList.add('library-movie-detail-hidden');
        hidden.push(list);
    }
    const added: HTMLElement[] = [];
    const present = config.selected ? new Set([...labels.keys()].map(factIdentity)) : undefined;
    const extra = extraRows(config, fm).filter(row => !labels.has(factKey(row.label)) && !present?.has(factIdentity(row.label)));
    if (extra.length) {
        let host = list;
        if (table) {
            host = list.ownerDocument.createElement('dl');
            host.className = 'library-credits-crew library-facts library-ui';
            const anchor = list.closest('.table-wrapper') ?? list;
            if (config.first) anchor.before(host);
            else anchor.after(host);
            added.push(host);
        }
        for (const fact of extra) {
            const row = host.createDiv({cls: 'library-credits-row'});
            row.createEl('dt', {text: fact.label});
            row.createEl('dd', {text: fact.value});
            added.push(row);
        }
        if (config.first && !table) host.prepend(...added);
    }
    if (!added.length && !hidden.length) return;
    register(() => {
        for (const node of added) node.remove();
        for (const row of hidden) {
            row.hidden = false;
            row.classList.remove('library-movie-detail-hidden');
        }
    });
}
