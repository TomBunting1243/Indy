import type {App} from 'obsidian';
import {displayDate} from './display-format';
import {titleProfile} from './media-customization';
import type {NoteLines} from './page-rhythm';
import {sectionProperties} from './ready-section';
import {gameBodyFacts} from './game-note-body-model';
import {gameCompanyAdditions,factIdentity, generatedFactIdentity, gameDetailLabels, selectedTitleFacts} from './title-widget-facts';
import {widgetEnabled} from './widget-settings';

// Live Preview also recomputes decorations when the caret moves. Keep at
// most one recognition result per parsed buffer, independent of settings.
type RecognizedTable = {game?:ReturnType<typeof gameBodyFacts>;stock:Row[];present:Set<string>;fm:Record<string,unknown>};
const recognized = new WeakMap<NoteLines,{kind:string;start:number;table?:RecognizedTable}>();

type Row = {label:string; value:string};
export type TableFacts = {stock:Row[]; added:Row[]; first:boolean};

// Only the plain Property/Value table emitted by renderBook or renderGame.
// Check the complete section against this buffer's versioned properties.
// A heading, an example table, or a recognizable subset of labels isn't enough.
function recognize(kind:'book'|'game',note:NoteLines,start:number):RecognizedTable|undefined {
    const {lines,h2} = note;
    const at = h2[start];
    const line = (i:number) => lines[i]?.replace(/\r$/u,'');
    if (at < 0 || line(at) !== '## Details' || start !== at+2 || line(at+1) !== ''
        || line(start) !== '| Property | Value |' || line(start+1) !== '| --- | --- |'
        || lines.some((value,i)=>i!==at && /^ {0,3}##[ \t]+Details(?:[ \t]+#+)?\s*$/iu.test(value))) return;
    const fm = sectionProperties(note.text);
    if (!fm || fm.Type !== kind || Object.hasOwn(fm,'type') || Object.hasOwn(fm,'jack_preview_of')
        || fm[kind === 'book' ? 'Book Schema Version' : 'Game Schema Version'] !== 1) return;
    const publication = fm.release_date_type === 'First published' ? 'First published' : 'Publication date';
    const fields = kind === 'book' ? ['Author','Publisher','Release Date','Pages','ISBN 13','ISBN 10'] : ['Release Date','Platforms','Genres'];
    const stock:Row[] = [];
    for (const key of fields) {
        const raw = fm[key];
        if (raw === undefined) continue;
        const label = key === 'Release Date' ? kind === 'book' ? publication : 'Release date' : key;
        const value = Array.isArray(raw) && raw.every(item=>typeof item === 'string') ? raw.join(', ')
            : typeof raw === 'string' || typeof raw === 'number' ? String(raw) : '';
        const index = start+2+stock.length;
        if (!value.trim() || /[<>|\r\n]/u.test(value) || note.protected.has(index)
            || line(index) !== '| '+label+' | '+value.replace(/&/gu,'&amp;')+' |') return;
        stock.push({label,value});
    }
    if (!stock.length) return;
    for (let i=start+2+stock.length; i<lines.length && h2[i]===at; i++) if (lines[i].trim()) return;
    const present = new Set(fields.filter(key=>fm[key]!==undefined).map(factIdentity));
    const game=kind==='game'?gameBodyFacts(note.text,fm):undefined;
    if (game) for (const label of gameDetailLabels(note.text,fm,game)) present.add(label);
    return {stock,present,fm,game};
}

export {recognize as recognizeTitleTable};

export function tableFacts(app:App,kind:'book'|'game',note:NoteLines,start:number):TableFacts|undefined {
    const profile = titleProfile(app,kind);
    if (!profile.facts.length) return;
    let saved = recognized.get(note);
    if (!saved || saved.start!==start || saved.kind!==kind) {
        saved = {kind,start,table:recognize(kind,note,start)};
        recognized.set(note,saved);
    }
    if (!saved.table) return;
    const {fm,stock,present,game} = saved.table;
    const selected=selectedTitleFacts(profile,fm,widgetEnabled(app,kind,'details.keys'));
    const added = (game?gameCompanyAdditions(game,selected):selected)
        .filter(row=>!present.has(generatedFactIdentity(row)));
    if (added.length) return {stock,added,first:widgetEnabled(app,kind,'details.first')};
}

// The stock table renderer owns existing nodes. Check its output too, in
// case the host was reused, nested, or enriched by a different renderer.
export function supplementTable(host:HTMLElement,list:HTMLElement,facts:TableFacts|undefined,register:(cleanup:()=>void)=>void) {
    if (!facts || list.closest('blockquote,li,.callout,.internal-embed,.markdown-embed,table')
        || (list.parentElement!==host && !(list.parentElement?.matches('.el-table') && list.parentElement.parentElement===host))
        || list.childElementCount!==facts.stock.length) return;
    for (const [i,{label,value}] of facts.stock.entries()) {
        const row = list.children[i];
        const [key,cell] = row.children;
        if (row.childElementCount!==2 || key.tagName!=='DT' || cell.tagName!=='DD' || key.children.length || cell.children.length
            || key.textContent?.trim()!==label || cell.textContent?.trim()!==
                (/^\d{4}-\d{2}-\d{2}$/u.test(value) ? displayDate(value) : value.trim())) return;
    }
    const added = facts.added.map(({label,value})=>{
        const row = list.createDiv({cls:'library-credits-row'});
        row.createEl('dt',{text:label});
        row.createEl('dd',{text:value});
        return row;
    });
    if (facts.first) list.prepend(...added);
    register(()=>{for (const row of added) row.remove();});
}
