import {TextComponent} from 'obsidian';
import {button} from './kit/button';
import type {Destination} from './customization-routes';
import {TITLE_KINDS,titleStatuses,type CustomizationDraft,type TitleKind} from './media-customization';
import {titleFields} from './title-catalog';
import {factModes,movieDefault,movieWidgets,widgetOptions,widgetSpecs} from './widget-settings';

const names={movie:'Movie',book:'Book',game:'Game','tv-show':'TV show','tv-season':'TV season','tv-episode':'TV episode',library:'Library',playlist:'Playlists'};
const normalize=(text:string)=>text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/favorite/gu,'favourite').replace(/rating/gu,'grade').replace(/[\s._-]+/gu,' ').trim();

type Result={label:string;path:string;text:string;terms:string[];to:Destination};
export function customizationIndex(draft:CustomizationDraft,current:TitleKind) {
    const rows:Result[]=[];
    const add=(parts:string[],to:Destination,...terms:string[])=>{
        const path=parts.join(' · ');
        rows.push({label:normalize(parts.at(-1)!),path,text:normalize([path,...terms].join(' ')),terms,to});
    };
    add(['Presets'],{kind:current,area:'widgets',presets:true},'Previous setup Make preset');
    add(['Widget controls','Devices'],{kind:current,area:'widgets',focus:'widget-device'},'Desktop Mobile All devices');
    for(const kind of TITLE_KINDS) {
        const profile=draft.profiles[kind];
        const tv=kind.startsWith('tv-');
        if(!tv||kind==='tv-show') for(const key of titleStatuses(kind)) {
            add([tv?'TV':names[kind],'Status names',profile.labels[key]],{
                kind:tv&&current.startsWith('tv-')?current:kind,area:'status',focus:'label-'+key,
            },key,tv?'show season episode':'');
        }
        for(const field of titleFields(profile)) {
            add([names[kind],'Properties',field.label],{kind,area:'properties',focus:'property-'+field.id},
                field.id,field.key,...field.aliases,field.details?'Show in Details':'');
        }
    }
    for(const [movie,label] of movieWidgets) {
        add(['Movie','Widget controls',movie==='stills'||movie==='playlist'?'Movie header':'Details',label],
            {kind:'movie',area:'widgets',widget:{movie},focus:movie},movie,movieDefault(movie)===true?'On Off':Object.values(factModes).join(' '));
    }
    for(const spec of widgetSpecs) for(const scope of spec.kinds) {
        const kind=scope==='library'||scope==='playlist'?current:scope;
        for(const option of widgetOptions(spec,scope)) {
            const key=spec.id+'.'+option.id;
            add([names[scope],'Widget controls',spec.label,option.label],
                {kind,area:'widgets',widget:{id:spec.id,scope,option:option.id},focus:key,layer:option.desktopOnly?'desktop':undefined},key,...Object.values(option.choices??{}));
        }
    }
    return rows;
}

export function matchSettings(rows:Result[],query:string,current:TitleKind) {
    const text=normalize(query),words=text.split(' ');
    const rank=(row:Result)=>(row.label===text?0:row.label.startsWith(text)?2:4)+Number(row.to.kind!==current);
    return text?rows.filter(row=>words.every(word=>row.text.includes(word))).sort((a,b)=>rank(a)-rank(b)):[];
}

// Native settings supplies its own text field. In the editor the same results
// stay inside the existing navigation pane and never open a second modal.
export function paintCustomizationSearch(parent:HTMLElement,draft:CustomizationDraft,kind:TitleKind,signal:AbortSignal,
    go:(destination:Destination,valid?:()=>boolean)=>void,close:()=>void,query='',native?:HTMLInputElement,read=()=>draft) {
    const root=parent.createDiv({cls:'mc-find'});
    const input=native??new TextComponent(root.createEl('label',{cls:'mc-field',text:'Find a setting'})).setValue(query).inputEl;
    input.dataset.fdControl='customization-search';
    input.setAttribute('role','searchbox');
    const count=root.createDiv({cls:'mc-hint',attr:{role:'status',tabindex:'-1'}});
    const results=root.createDiv();
    let rows=customizationIndex(draft,kind),limit=12;
    const buttons:HTMLButtonElement[]=[];
    let session:AbortController|undefined;
    signal.addEventListener('abort',()=>session?.abort(),{once:true});
    const render=()=>{
        session?.abort();
        const live=(session=new AbortController()).signal;
        results.empty();
        buttons.length=0;
        const queryAtPaint=input.value;
        const matches=matchSettings(rows,queryAtPaint,kind);
        count.textContent=!input.value?'':matches.length===1?'1 matching setting':matches.length?matches.length+' matching settings':'No matching settings. Try another name.';
        const activate=(row:Result)=>{
            // Native Settings can still change while the editor chunk loads.
            const valid=()=>{
                if(signal.aborted||live.aborted) return false;
                try {rows=customizationIndex(read(),kind);}
                catch {rows=[];}
                if(input.value===queryAtPaint&&matchSettings(rows,input.value,kind).some(item=>
                    item.path===row.path&&JSON.stringify(item.terms)===JSON.stringify(row.terms)&&JSON.stringify(item.to)===JSON.stringify(row.to))) return true;
                render();
                count.textContent='This setting changed. Choose a result again.';
                count.focus();
                return false;
            };
            if(!valid()) return;
            if(native) go(row.to,valid);
            else go(row.to);
        };
        for(const row of matches.slice(0,limit)) {
            buttons.push(button(results,{kind:'quiet',block:true,label:row.path,signal:live,onClick:()=>activate(row)}));
        }
        if(matches.length>limit) button(results,{kind:'secondary',label:'Show more',signal:live,onClick:()=>{
            const first=limit;
            limit+=12;
            render();
            buttons[first]?.focus();
        }});
        if(input.value) button(results,{kind:'link',label:'Clear',signal:live,onClick:()=>{input.value='';render();input.focus();}});
    };
    const search=()=>{limit=12;render();};
    input.addEventListener('input',event=>{if(!(event as InputEvent).isComposing) search();},{signal});
    input.addEventListener('compositionend',search,{signal});
    const keys=(event:KeyboardEvent)=>{
        if(event.isComposing) return;
        const i=buttons.indexOf(event.target as HTMLButtonElement);
        if(event.key==='Escape') {
            if(native) {input.value='';render();input.focus();}
            close();
        } else if(event.target===input&&event.key==='Enter') buttons[0]?.click();
        else if((event.target===input||i>=0)&&buttons.length&&['ArrowUp','ArrowDown'].includes(event.key)) {
            const next=event.key==='ArrowUp'?(i<0?buttons.length-1:i-1):i+1;
            (buttons[next]??input).focus();
        } else return;
        event.preventDefault();
        event.stopPropagation();
    };
    root.addEventListener('keydown',keys,{signal,capture:true});
    if(native) input.addEventListener('keydown',keys,{signal,capture:true});
    render();
    return input;
}
