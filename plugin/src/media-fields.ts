import type {TitleKind} from './media-customization';
import type {MovieFieldType} from './movie-customization';
import {propertyRegistry} from './property-registry';

type Kind = MovieFieldType | 'minutes';
export type MediaField = {
    id:string; key:string; label:string; kind:Kind; example:string;
    aliases:readonly string[]; source:string; details:boolean; unit?:string; minuteWords?:boolean;
};
export type FieldValue = string | string[] | undefined;
type Fail = (message:string) => never;
type Spec = [key:string, kind:Kind, example:string, label?:string, id?:string];

// Keys are opt-in per note kind. The registry contributes spellings, never eligibility.
const title:Spec = ['Title','text','Friday Night'];
const genres:Spec = ['Genres','list','Drama, Comedy'];
const release:Spec = ['Release Date','date','2026-10-16','Release date'];
const releaseType:Spec = ['release_date_type','text','Theatrical','Release type'];
const precision:Spec = ['release_date_precision','text','month','Release date precision'];
const grade:Spec = ['Rating','text','A','My grade'];
const favorite:Spec = ['Favorite','checkbox','false'];
const status:Spec[] = [['Status','text','Queue','Status label','status.label'],['Status','text','Queue','Stored status','status.value']];
const added:Spec[] = [['Date Added','date','2026-10-10','Date added'],['Date Modified','date','2026-10-17','Date modified']];
const start:Spec = ['Date Started','date','2026-10-11','Date started'];
const finish:Spec = ['Date Completed','date','2026-10-16','Date finished'];
const position:Spec = ['Queue Position','number','3','Queue position'];
const quick:Spec = ['Quick Note','text','Recommended by Jo','Quick note'];
const playlist:Spec = ['Playlists','list','Friday night'];
const director:Spec = ['Director','list','Alex Lee'];
const writer:Spec = ['Writer','list','Taylor Park'];
const cast:Spec = ['Starring','list','Sam Ellis, Jo Lee'];
const tmdb:Spec = ['tmdb_id','number','12345','TMDB ID'];
const progress:Spec = ['Progress','number','70'];
const times:Spec = ['TimesCompleted','number','2','Times finished','times_completed'];
const season:Spec = ['Season','text','2/6'];
const summary:Spec = ['Summary','text','A new arrival'];
const aired:Spec = ['Date Aired','date','2025-03-02','Date aired'];
const tv:Spec[] = [['Network','list','North TV'],['Created By','list','Alex Lee','Created by'],genres,director,writer,favorite,quick,tmdb];
const specs:Record<TitleKind,Spec[]> = {
    movie:[title,['Year','number','2026'],director,genres,['Runtime','minutes','102'],release,grade,...status,favorite,
        writer,cast,['Production Companies','list','Moon Pictures','Production companies'],['Distributor','list','West Coast Films'],
        releaseType,['release_date_region','text','US','Release region'],['tmdb_rating','number','7.8','TMDB rating'],tmdb,
        ['imdb_id','text','tt1234567','IMDb ID'],['production_budget_usd','number','3000000','Production budget (USD)'],
        ['domestic_gross_usd','number','4000000','Domestic gross (USD)'],['international_gross_usd','number','1000000','International gross (USD)'],
        ['worldwide_gross_usd','number','5000000','Worldwide gross (USD)'],...added,['Date Completed','date','2026-10-16','Date watched'],
        position,['Theater','list','Grand Cinema'],['Movie Playlist','list','Friday night','Movie playlist'],quick,
        ['Viewing Notes','text','Opening night','Viewing notes'],['Rewatches','list','2026-11-04'],times,['Rotten Tomatoes','number','87']],
    book:[title,['Subtitle','text','A journey'],['Author','list','Lee West'],['Series','list','North Road'],['Publisher','list','Bay Press'],
        ['Publish Year','number','2025','Publish year','year'],release,['release_date_type','text','First published','Release type'],precision,
        ['Format','text','Hardcover'],['Pages','number','328'],genres,['Current Page','number','45','Current page'],progress,...status,grade,favorite,
        start,finish,['Date Last Read','date','2026-10-15','Date last read'],['Rereads','list','2026-11-04'],times,['Reviewed','checkbox','true'],...added,position,quick,playlist,
        ['ISBN 10','text','0141439513'],['ISBN 13','text','9780141439518'],['Google Books ID','text','AbC123'],
        ['Open Library Key','text','OL123W','Open Library ID'],['Readwise Book ID','text','12345']],
    game:[title,['Release Year','number','2025','Release year','year'],release,['Developer','list','River Games'],['Publisher','list','Bay Studio'],
        genres,['Platforms','list','PC, Switch'],['Primary Platform','list','PC','Primary platform'],['Owned Platforms','list','PC','Owned platforms'],
        ['HLTB Main','number','11.5','HLTB main story'],['Time Played','number','2.5','Time played'],
        ['Completion Percentage','number','40','Completion percentage'],['In Progress Count','number','2','In progress count'],
        ...status,grade,favorite,start,finish,['Played On','list','2026-10-11','Played on'],['Last Session Date','date','2026-10-14','Last session date'],
        ...added,position,quick,playlist,['Original Release','date','2023','Original release'],['First Platform','list','PC','First platform'],
        ['My Copy','list','Cartridge','My copy'],['Edition','list','Deluxe'],['Game Modes','list','Single player','Game modes'],['Franchise','list','River Paths'],
        ['IGDB Rating','number','80','IGDB rating'],['Metacritic Rating','number','83','Metacritic rating'],['IGDB ID','number','12345']],
    'tv-show':[title,['First Aired','date','2025-03-02','First aired'],['Last Aired','date','2025-05-11','Last aired'],...tv,cast,release,summary,
        ['Airing Status','text','Returning series','Airing status'],['Total Seasons','number','3','Total seasons'],
        ['Total Episodes','number','30','Total episodes'],progress,...status,grade,['Started','date','2026-10-11','Date started','date_started'],
        finish,...added,position,['Collections','list','Weekend'],playlist,['Release Phase','text','Released','Release phase'],
        precision,['release_date_type','text','Series first air date','Release type']],
    'tv-season':[title,['Show','text','Far Harbors'],season,['Episodes','number','10'],aired,
        ['season-started','date','2026-10-11','Season started','date_started'],finish,...status,grade,...tv,summary],
    'tv-episode':[title,['Code','text','S02E03'],season,['Episode Number','number','3','Episode number'],aired,
        ['Date Watched','date','2026-10-12','Date watched'],['Completed','checkbox','true','Finished'],grade,...status,...tv,summary,['Runtime','minutes','48']],
};

const registry = new Map<string,readonly string[]>(propertyRegistry.map(row=>[row.key,row.aliases]));
const extra:Partial<Record<TitleKind,Record<string,string[]>>> = {
    movie:{'Movie Playlist':['Playlists']},
    book:{Author:['author','Authors','authors'],Subtitle:['subtitle'],Genres:['Categories'],'ISBN 10':['ISBN10'],'ISBN 13':['ISBN13'],
        'Google Books ID':['google_books_id'],'Open Library Key':['open_library_key'],'Readwise Book ID':['readwise_book_id']},
    game:{'My Copy':['My copy'],'Original Release':['Original release'],'First Platform':['First platform'],'Metacritic Rating':['Metacritic']},
    'tv-show':{Started:['SeriesStarted','StartedWatching','Date Started'],'Date Completed':['SeriesFinished']},
    'tv-season':{'season-started':['Started','StartedWatching','Date Started'],'Date Completed':['FinishedWatching'],'Date Aired':['Aired']},
    'tv-episode':{'Date Aired':['Aired']},
};
const catalog = new Map<TitleKind,readonly MediaField[]>();
export function mediaFields(type:TitleKind):readonly MediaField[] {
    const known = catalog.get(type);
    if (known) return known;
    if (!Object.hasOwn(specs,type)) return [];
    const fields = specs[type].map(([key,kind,example,label=key,id=key.toLowerCase().replaceAll(' ','_')])=>{
        const aliases = new Set([...(registry.get(key) ?? []),...(extra[type]?.[key] ?? [])]);
        // On Game notes this is also the date a run was abandoned.
        if (type === 'game' || type.startsWith('tv-')) aliases.delete('In Progress Ended');
        if (key === 'Status' && type === 'tv-season') example = 'Watching';
        if (key === 'Status' && type === 'tv-episode') example = 'Completed';
        const prose = ['quick_note','viewing_notes','summary'].includes(id);
        const source = prose ? 'Personal writing' : /_id$|^isbn_|^open_library_key$/u.test(id) ? 'Identifier'
            : /^(?:date_(?!aired)|status\.|rating$|favorite$|queue_position|current_page|progress|played_on|time_played|last_session|completion|in_progress|owned_platforms|my_copy|playlists|collections|theater|movie_playlist|rewatches|rereads|reviewed|times_completed|completed$|primary_platform)/u.test(id)
                ? 'My activity' : 'Catalog';
        const unit = kind === 'minutes' ? 'minutes' : id.endsWith('_usd') ? 'USD'
            : ['hltb_main','time_played'].includes(id) ? 'hours'
            : ['progress','completion_percentage','rotten_tomatoes'].includes(id) ? 'percent' : undefined;
        // These four are already controlled by Movie widgets.
        const owned = type === 'movie' && ['director','runtime','genres','release_date'].includes(id);
        return {id,key,label,kind,example,aliases:[...aliases],source,unit,details:!prose && !owned,
            minuteWords:type === 'tv-episode' && kind === 'minutes'};
    });
    catalog.set(type,fields);
    return fields;
}

function day(value:string) {
    return !value.startsWith('0000-') && /^\d{4}-\d{2}-\d{2}$/u.test(value)
        && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
// Extract visible names without resolving a target or evaluating Markdown.
// Keep ordinary slash titles. A slash alone is not evidence of a vault path.
function nameOnly(value:string, invalid:()=>never, title=false) {
    const label = value.replace(/!?\[\[([^[\]|\r\n]+)(?:\|([^[\]|\r\n]+))?\]\]|!?\[([^[\]\r\n]+)\]\([^()\r\n]+\)/gu,
        (_, target:string|undefined, alias:string|undefined, caption:string|undefined) => {
            const text = (caption ?? alias ?? target?.split('#',1)[0].split('/').at(-1)?.replace(/\.md$/iu,''))?.trim();
            return text || invalid();
        });
    if (/\[\[|\]\]|\]\(|\\|:\/\/[^/\s]+@|\.(?:md|base)(?=$|[\s#?,;)])/iu.test(label)
        || /(?:^|[\s("'<>])(?:\.{1,2}\/|~\/|\/(?!\/|\s)|[a-z]:\/|(?:obsidian|file):|(?:private|hidden|vault|library|people|areas|projects|resources|\.obsidian|secrets|notes|folder)\/\S|[^\s/:]{2,}\/[^\s/]+\/\S)/iu.test(label)
        || (!title && label.includes('://'))) invalid();
    return label;
}

// Strict writing and fail-soft Details use the same typed value. No recursive
// lookup, path resolution or vault access. Only read a requested property.
export function readField(field:MediaField, fm:Record<string,unknown>, fail:Fail, statusLabel?:(status:string)=>string):FieldValue {
    const personal = field.id.startsWith('field.');
    const values = [field.key,...field.aliases].filter(key => Object.hasOwn(fm,key)).map(key => fm[key]);
    const first = values[0];
    if (values.some(value => !Object.is(value,first) && !(Array.isArray(value) && Array.isArray(first)
        && value.length === first.length && value.every((v,i) => v === first[i]))))
        fail('Two spellings of this property disagree. Resolve the conflict first.');
    const invalid = () => fail('Check the type and size of this Movie property.');
    // Legacy seasons store their Show as a single-item list. Never choose among multiple links.
    let raw = first;
    if (field.id === 'show' && Array.isArray(first)) {
        if (first.length !== 1 || typeof first[0] !== 'string') return invalid();
        raw = first[0];
    }
    if (raw == null || typeof raw === 'string' && !raw.trim()) return;
    const checkValue = (value:string) => {
        if (value.includes('<%') || value.includes('\0') || personal && /[\r\n]/u.test(value))
            fail('Remove the command or invalid characters from this Movie property.');
    };
    if (typeof raw === 'string') checkValue(raw);
    if (field.kind === 'list') {
        if (personal && !Array.isArray(raw)) invalid();
        const list = Array.isArray(raw) ? raw : [raw];
        if (list.length > 256) invalid();
        let size = 0;
        const text = list.map(item => {
            if (typeof item !== 'string' || (size += item.length) > 16384 || (personal && !item.trim())) return invalid();
            checkValue(item);
            const value = item.trim();
            if (value && ['played_on','rewatches','rereads'].includes(field.id) && !day(value)) invalid();
            if (personal) return value;
            const label = nameOnly(value,invalid);
            return field.id === 'my_copy' && label.includes('/') ? invalid() : label;
        }).filter(Boolean);
        return text.length ? text : undefined;
    }
    if (typeof raw !== 'string' && typeof raw !== 'number' && typeof raw !== 'boolean') return invalid();
    const text = String(raw).trim();
    if (text.length > 16384) invalid();
    switch (field.kind) {
        case 'checkbox':
            if (field.id === 'reviewed' && /^(?:yes|no|true|false|1|0)$/iu.test(text)) return String(/^(?:true|yes|1)$/iu.test(text));
            if (typeof raw !== 'boolean') invalid();
            break;
        case 'number':
            if (personal && (typeof raw !== 'number' || Math.abs(raw) > Number.MAX_SAFE_INTEGER)) invalid();
            if (!/^[+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(text) || !Number.isFinite(Number(text))) invalid();
            if (field.unit === 'percent' && (Number(text)<0 || Number(text)>100)) invalid();
            break;
        case 'date':
            if (['release_date','original_release','first_aired','last_aired'].includes(field.id)
                && /^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/u.test(text) && !text.startsWith('0000')) return text;
            if (!day(text)) invalid();
            break;
        case 'minutes': {
            const duration = field.minuteWords ? text.replace(/^(\d+)\s*min(?:ute)?s?$/iu,'$1m') : text;
            const parts = /^(?:(\d+)\s*h\s*)?(?:(\d+)\s*m)?$/iu.exec(duration);
            const total = parts ? Number(parts[1] ?? 0)*60 + Number(parts[2] ?? 0) : /^\d+$/u.test(text) ? Number(text) : NaN;
            if (!Number.isSafeInteger(total)) invalid();
            return String(total);
        }
        case 'text': {
            if (field.id === 'season') return /^\d+(?:\/(?:\d+|\?))?$/u.test(text) ? text : invalid();
            if (field.id === 'readwise_book_id') return /^\d+$/u.test(text) ? text : invalid();
            if (field.id === 'open_library_key') {
                const id = /^(?:(?:\/works\/)?(OL\d+W)|(?:\/books\/)?(OL\d+M))$/iu.exec(text);
                return id?.[1] ?? id?.[2] ?? invalid();
            }
            if (field.id.startsWith('isbn_')) {
                const code = text.replace(/[- ]/gu,'');
                return (field.id === 'isbn_10' ? /^\d{9}[0-9X]$/iu : /^\d{13}$/u).test(code) ? text : invalid();
            }
            if (typeof raw !== 'string') invalid();
            if (field.id === 'show' && (/[\r\n]/u.test(text) || text.includes('[[') && !/^!?\[\[[^[\]]+\]\]$/u.test(text))) return invalid();
            if (field.id === 'show' || field.id === 'format') {
                const label = nameOnly(text,invalid);
                return label.includes('/') ? invalid() : label;
            }
            if (field.id === 'google_books_id') return /^(?:google:)?([a-z0-9_-]{1,128})$/iu.exec(text)?.[1] ?? invalid();
            if (field.id === 'status.label' && statusLabel) {
                const label = statusLabel(text);
                checkValue(label);
                if (label.length > 16384) invalid();
                return nameOnly(label,invalid);
            }
            if (!personal) return nameOnly(text,invalid,field.id === 'title');
        }
    }
    return text;
}

export function readMediaField(type:TitleKind, id:string, fm:Record<string,unknown>, statusLabel?:(status:string)=>string):FieldValue {
    const field = mediaFields(type).find(item=>item.id===id);
    if (!field) return;
    try {return readField(field,fm,()=>{throw Error();},statusLabel);}
    catch {return;}
}

// Discovery and approved reads use the same strict, non-coercing classification.
// A list remains a list even when it contains one day or one numeric-looking string.
export const credentialText=(text:string)=>/\bbearer\s+\S+|\bbasic\s+[a-z0-9+/]{12,}|(?:password|token|api[-_ ]?key|client[-_ ]?secret|authorization)\s*(?:["']\s*)?[:=]/iu.test(text);
export function readType(value:unknown):MovieFieldType|'invalid'|undefined {
    if (value==null) return;
    if (typeof value==='boolean') return 'checkbox';
    if (typeof value==='number') return Math.abs(value)<=Number.MAX_SAFE_INTEGER?'number':'invalid';
    const list=Array.isArray(value);
    const items:unknown[]=list?value:[value];
    if (!items.length) return;
    if (items.length>256) return 'invalid';
    let size=0;
    for (const item of items) {
        if (typeof item!=='string'||(size+=item.length)>16384||credentialText(item)||
            /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]|<%|<\/?[a-z]|<!--|\[\[|\]\(|\bwww\.|\\|:\/\/|(?:obsidian|file|javascript|data):|(?:^|\s)[.~]?\/\S|\S\/\S|\.(?:md|base)(?:$|[\s#?])/iu.test(item)) return 'invalid';
        if (!item.trim()) return list?'invalid':undefined;
    }
    return list?'list':typeof value==='string'&&day(value)?'date':'text';
}
