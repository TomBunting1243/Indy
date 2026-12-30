import {DropdownComponent, TextComponent} from 'obsidian';
import {button} from './kit/button';
import type {Destination} from './customization-routes';
import type {TitleKind,CustomizationDraft} from './media-customization';
import {
    setWidgetPreference, resolveWidget, widgetDevice, resolveMovieWidget, factModes, movieDefault, movieWidgets,
    type Layer, type WidgetLayers, type MovieKey, widgetOptions, widgetScopes, widgetSpecs,
    type WidgetScope, type WidgetSettings, type WidgetSpec, type WidgetValue,
} from './widget-settings';

export interface WidgetEditorState {
    layer?: Layer;
    context?: Destination['context'];
    query?: string;
    changedOnly?: boolean;
    selected?: string;
    scopes?: Record<string, WidgetScope>;
    example?: string;
}

const layers = {base:'All devices',desktop:'Desktop',mobile:'Mobile',default:'Default'};
const names = {
    movie: 'Movies', book: 'Books', game: 'Games', 'tv-show': 'TV shows', 'tv-season': 'TV seasons',
    'tv-episode': 'TV episodes', playlist: 'Playlists', library: 'Library', all: 'All supported types', default: 'Default',
};
function group(spec: WidgetSpec, kind: TitleKind) {
    const id = spec.id;
    if (id.startsWith('hub-')) return 'Collections';
    if (spec.kinds.includes(kind)) return names[kind];
    if (spec.kinds.includes('playlist')) return names.playlist;
    if (id.startsWith('library-')) return 'Bases';
    if (/search|link-suggestions|quick-actions/u.test(id)) return 'Search';
    if (/^now$|^recent-changes$|sidebar/u.test(id)) return 'Sidebar';
    if (id.startsWith('person-')) return 'People';
    if (id.startsWith('theater-')) return 'Theaters';
    if (/^annual|^recap|^busiest-month/u.test(id)) return 'Years';
    if (/^(home|continue|followed-playlists|new-episodes|highlighted-lately|recently-added|coming-up|this-year|last-twelve-months|past-years|recently-finished)$/u.test(id)) return 'Home';
    return names.library;
}

function scopes(spec: WidgetSpec, kind: TitleKind, state: WidgetEditorState) {
    const available = widgetScopes(spec);
    const targets: WidgetScope[] = available.filter(item => item === kind || item === 'playlist' || item === 'library');
    if (!targets.length) return;
    if (available.includes('all')) targets.push('all');
    const current = state.scopes?.[spec.id];
    return {targets, scope: current && targets.includes(current) ? current : targets.includes(kind) ? kind : targets[0]};
}

const format = (option: WidgetSpec['options'][number], value: WidgetValue) =>
    typeof value === 'boolean' ? value ? 'On' : 'Off' : option.choices?.[value] ?? value;

// Resolve from the draft, including explicit choices equal to the value below them.
function explainWidget(settings:WidgetSettings, kind:TitleKind, spec:WidgetSpec, option:WidgetSpec['options'][number],
    scope:WidgetScope, devices:WidgetLayers|undefined, layer:Layer) {
    const key=spec.id+'.'+option.id;
    const applies=scope!=='all'||widgetScopes(spec,option).includes(kind);
    const target=scope==='all'&&applies?kind:scope;
    const resolve=(scope:WidgetScope,key:string)=>resolveWidget(settings,devices,layer,scope,key);
    const {source,value,layer:origin}=resolve(target,key);
    const local=layer==='base'?settings:devices?.[layer]?.options;
    const without=(remove:WidgetScope)=>{
        const copy={...local,[remove]:{...local?.[remove]}};
        setWidgetPreference(copy,remove,key);
        return layer==='base'?resolveWidget(copy,undefined,'base',target,key):
            resolveWidget(settings,{[layer]:{options:copy}},layer,target,key);
    };
    const text=format(option,value), name=names[target];
    const lines:string[]=[];
    if(!applies) lines.push('This choice does not apply to '+names[kind]+'.');
    if(source==='all') lines.push((!applies?'The shared choice is ':name+' inherit the shared choice of ')+text+'.');
    else if(source==='default') lines.push(name+' '+(target==='library'?'uses':'use')+' the built-in default of '+text+'.');
    else if(origin===layer) {
        lines.push('You chose '+text+' specifically for '+name+'.');
        const next=without(target);
        lines.push('Removing it would '+(next.source==='all'?'use the shared choice of ':next.source==='default'?'restore the built-in default of ':'use ')+
            format(option,next.value)+' ('+layers[next.layer]+').');
    } else lines.push(name+' · '+text+' from '+layers[origin]+'.');
    if(scope==='all'&&local?.all?.[key]!==undefined) {
        const next=without('all');
        lines.push('Resetting the shared choice restores '+format(option,next.value)+' ('+layers[next.layer]+')'+
            (source===kind&&origin===layer?' and keeps the explicit choice for '+name:'')+'.');
    }
    const device=widgetDevice();
    if(!(option.desktopOnly&&device==='mobile')) {
        const actual=resolveWidget(settings,devices,device,target,key);
        lines.push('On this device ('+layers[device]+') · '+format(option,actual.value)+' · '+names[actual.source]+
            (actual.layer==='default'?'':' · '+layers[actual.layer])+'.');
    }
    const read=(id:string)=>resolve(target,spec.id+'.'+id).value;
    if(spec.id==='connections'&&['rows','year','status','grade','count'].includes(option.id)) lines.push('Choose Table to see this. Narrow tables may hide some columns.');
    if(spec.id==='details') lines.push('Choose properties in Details to see this.');
    if(spec.id==='history') lines.push('Your history stays in the note.');
    if (key==='header.reverse' && !read('facts')) lines.push('Turn on Secondary facts to see the order.');
    if (spec.id==='more-like-this' && option.id!=='enabled' && !read('enabled')) lines.push('Turn on Show recommendations to use this choice.');
    if (spec.id==='wikipedia' && option.id!=='mode' && read('mode')==='off') lines.push('The reference row is off.');
    if (key==='wikipedia.excerpt' && read('mode')==='link') lines.push('A link alone has no article preview.');
    if (key==='saved-search.grade' && read('layout')==='list') lines.push('List rows omit grades.');
    if (key==='collection-search.layout' || key==='collection-search.group') lines.push('A saved choice on this device takes priority.');
    return lines.join(' ');
}

type Toggle = (parent: HTMLElement, name: string, id: string, value: boolean, change: (next: boolean) => void) => (context?: string) => void;
type Confirm = (control: HTMLButtonElement, title: string, warning: string, label: string, apply: () => void) => void;

export function paintWidgetEditor(parent: HTMLElement, kind: TitleKind, settings: WidgetSettings,
    state: WidgetEditorState, signal: AbortSignal, changed: () => void, toggle: Toggle, confirm: Confirm, draft?:CustomizationDraft) {
    const root = parent.createDiv({cls: 'mc-widgets'});
    const device=new DropdownComponent(root.createEl('label',{cls:'mc-field',text:'Devices'}));
    device.addOptions({base:layers.base,desktop:layers.desktop,mobile:layers.mobile}).setValue(state.layer??'base');
    device.selectEl.dataset.fdControl='widget-device';
    device.onChange(next=>{
        if(signal.aborted||!(next==='base'||next==='mobile'||next==='desktop')) return;
        state.layer=next;
        render();
        changed();
    });
    root.createEl('p',{cls:'mc-hint',text:'Desktop and mobile choices are saved in settings and can sync.'});
    const label = root.createEl('label', {cls:'mc-field', text:'Find a widget'});
    const search = new TextComponent(label).setPlaceholder('Name, option or location').setValue(state.query ?? '').inputEl;
    search.type = 'text';
    search.dataset.fdControl = 'widget-search';
    search.setAttribute('role','searchbox');
    toggle(root, 'Changed only', 'widget-changed', !!state.changedOnly, next => {
        state.changedOnly = next;
        render();
    });
    const results = root.createDiv();
    // Keep the labelled buttons and Lucide icons across keystrokes. Only the open
    // widget needs active controls, each bound to its current scope.
    const groups = new Map<string, {spec:WidgetSpec; index:Map<WidgetScope,string>; opener:HTMLButtonElement; hint:HTMLElement}[]>();
    for (const spec of widgetSpecs) {
        const eligible = scopes(spec,kind,state);
        if (!eligible) continue;
        const {id,label} = spec;
        const location = group(spec,kind);
        const index = new Map<WidgetScope,string>();
        for (const scope of eligible.targets) {
            const terms = widgetOptions(spec,scope).flatMap(option => [option.label, option.description, ...Object.values(option.choices ?? {})]);
            index.set(scope,[location, names[scope], label, id, spec.description, ...terms].join(' ').toLowerCase());
        }
        const identity = 'widget-' + id;
        const opener = button(results, {label, kind:'quiet', signal, identity, icon:'chevron-right', onClick: () => {
            if (!results.contains(opener)) return;
            state.selected = state.selected === id ? undefined : id;
            render(identity);
            changed();
        }});
        opener.addClass('mc-widget-open');
        const hint = opener.createSpan({cls:'mc-hint'});
        if (!groups.has(location)) groups.set(location, []);
        groups.get(location)!.push({spec,index,opener,hint});
    }

    let session: AbortController | undefined;
    signal.addEventListener('abort', () => session?.abort(), {once:true});
    function render(focus?: string) {
        if (signal.aborted) return;
        session?.abort();
        session = new AbortController();
        const live = session.signal;
        const open=new Set([...results.querySelectorAll('details[open]')].map(el=>el.getAttribute('data-option')));
        results.empty();
        const words = (state.query ?? '').trim().toLowerCase().split(/\s+/u);
        const layer=state.layer??'base';
        const local=layer==='base'?settings:draft?.devices?.[layer]?.options??{};
        const syncLayer=()=>{
            if(layer==='base'||!draft) return;
            const layers=draft.devices??={}, part=layers[layer]??={};
            if(Object.keys(local).length) part.options=local;
            else delete part.options;
            if(part.movie&&!Object.keys(part.movie).length) delete part.movie;
            if(!Object.keys(part).length) delete layers[layer];
            if(!Object.keys(layers).length) delete draft.devices;
        };
        let visible = false;
        const select = (container: HTMLElement, title: string, key: string, choices: Record<string,string>, value: string, apply: (next:string) => void, inherit = '') => {
            const field = container.createEl('label', {cls:'mc-field',text:title});
            const dropdown = new DropdownComponent(field);
            if (inherit) dropdown.addOption('', inherit);
            dropdown.addOptions(choices).setValue(value);
            dropdown.selectEl.dataset.fdControl = key;
            dropdown.onChange(next => {if (!live.aborted && (Object.hasOwn(choices,next) || inherit && next === '')) apply(next);});
        };
        const explain=(row:HTMLElement,key:string,title:string,text:string,keep?:()=>void)=>{
            const info=row.createEl('details',{cls:'mc-hint',attr:{'data-option':key}});
            info.open=open.has(key);
            info.createEl('summary',{text:'Explain this result',attr:{'aria-label':'Explain this result · '+title}});
            const body=info.createEl('p');
            const update=()=>{
                const overrides=state.context?.()?.overrides;
                const host=overrides?.[key];
                const layout=key.startsWith('connections.')&&overrides?.['connections.layout'];
                body.textContent=text+(host?' This view selects '+host+' and takes priority.'+
                    (key.startsWith('library-')?' Select Use Library default in this view to follow Library.':''):
                    layout?' This shelf uses '+layout+'.':'');
            };
            update();
            info.addEventListener('toggle',update,{signal:live});
            if(keep) button(info,{kind:'link',label:'Keep this value',signal:live,onClick:()=>{keep();changed();}});
        };
        if(kind==='movie'&&draft) {
            const base=draft.profiles.movie.widgets;
            const matches=(key:MovieKey)=>layer==='base'?base[key]!==movieDefault(key):draft.devices?.[layer]?.movie?.[key]!==undefined;
            const set=(key:MovieKey,next?:WidgetValue)=>{
                if(layer==='base') Object.assign(base,{[key]:next??movieDefault(key)});
                else {
                    const part=(draft.devices??={})[layer]??={};
                    if(next===undefined) delete part.movie?.[key];
                    else Object.assign(part.movie??={},{[key]:next});
                    syncLayer();
                }
            };
            let section:HTMLElement|undefined,previous='';
            for(const [key,label] of movieWidgets) {
                const group=key==='stills'||key==='playlist'?'Movie header':'Details';
                const own=matches(key);
                if((state.changedOnly&&!own)||!words.every(word=>(group+' '+label+' Movie').toLowerCase().includes(word))) continue;
                if(!section||previous!==group) {
                    section=results.createEl('section');
                    section.createEl('h3',{text:group});
                    previous=group;
                }
                const row=section.createDiv({cls:'mc-widget-option'});
                const {value,layer:origin}=resolveMovieWidget(base,draft.devices,layer,key);
                const change=(next?:WidgetValue)=>{
                    if(live.aborted) return;
                    set(key,next);
                    render(key);
                    if(typeof next!=='boolean') changed();
                };
                if(typeof value==='boolean') toggle(row,label,key,value,change)();
                else select(row,label,key,factModes,origin===layer?value:'',next=>change(next||undefined),layer==='base'?'':'Use All devices');
                const source=row.createDiv({cls:'mc-between'});
                const format=(v:typeof value)=>typeof v==='boolean'?v?'On':'Off':factModes[v];
                source.createSpan({cls:'mc-hint',text:format(value)+' · '+layers[origin]});
                if(own) button(source,{kind:'link',label:layer==='base'?'Use default':'Use All devices',signal:live,onClick:()=>change()})
                    .setAttribute('aria-label','Reset '+label);
                const fallback=layer==='base'?movieDefault(key):base[key];
                const actual=resolveMovieWidget(base,draft.devices,widgetDevice(),key);
                explain(row,key,label,(own?'Resetting restores '+format(fallback)+' from '+(layer==='base'?'Library defaults':'All devices')+'. ':
                    'Using '+layers[origin]+'. ')+'On this device · '+format(actual.value)+' · '+layers[actual.layer]+'. '+
                    (group==='Details'?'Manually formatted rows are preserved.':'Hidden shortcuts remain in Page actions.'),
                    !own&&layer!=='base'&&typeof value==='boolean'?()=>change(value):undefined);
            }
            if(section&&!state.query&&movieWidgets.some(([key])=>matches(key))) {
                const reset=button(section,{kind:'secondary',label:'Reset Movie header and Details',signal:live,onClick:()=>
                    confirm(reset,'Reset Movie header and Details?',layers[layer]+' only. Other device choices stay in place.','Reset',()=>{
                        if(live.aborted) return;
                        for(const [key] of movieWidgets) set(key);
                        render('stills');
                        changed();
                    })});
            }
        }
        for (const [location, specs] of groups) {
            let section: HTMLElement | undefined;
            for (const {spec,index,opener,hint} of specs) {
                const {id, label} = spec;
                const {scope, targets} = scopes(spec,kind,state)!;
                const full = (key: string) => id + '.' + key;
                const owns = (target:WidgetScope) => !!local[target] && widgetOptions(spec,target).some(option =>
                    Object.hasOwn(local[target] ?? {},full(option.id)));
                const matches = (target:WidgetScope) => {
                    const text = index.get(target)!;
                    return (!state.changedOnly || owns(target)) && words.every(word =>
                        text.includes(word.replace('favorite','favourite').replace('rating','grade')) || text.includes(word));
                };
                const match = matches(scope) ? scope : targets.find(matches);
                if (!match) continue;
                const own = owns(scope);
                if (!section) {
                    section = results.createEl('section');
                    section.createEl('h3', {text: location});
                }
                const active = state.selected === id;
                const identity = 'widget-' + id;
                const repaint = (key: string, refresh = true) => {
                    if (live.aborted) return;
                    render(key);
                    if (refresh) changed();
                };
                section.append(opener);
                hint.textContent = (scope === match ? '' : 'Apply to · ') + names[match] + (owns(match) ? ' · Changed' : '');
                opener.setAttribute('aria-expanded',String(active));
                if (!active) continue;
                visible = true;
                const box = section.createDiv({cls:'mc-box'});
                const context = label + ' · ' + names[scope];
                box.setAttribute('role','group');
                box.setAttribute('aria-label',context);
                if(targets.length>1) box.createEl('p',{cls:'mc-hint',text:'Applies to '+names[scope]+'. Existing notes stay unchanged.'});
                if (spec.description) box.createEl('p', {cls:'mc-hint', text:spec.description});
                if (targets.length > 1) select(box, 'Apply to', 'widget-scope', Object.fromEntries(targets.map(key => [key,names[key]])), scope, next => {
                    (state.scopes ??= {})[id] = next as WidgetScope;
                    repaint('widget-scope');
                });
                if (id === 'history' && scope === 'all') box.createEl('p',{cls:'mc-hint',text:'Order and row count apply to movies, TV shows and seasons.'});
                const options = widgetOptions(spec,scope).filter(option=>layer!=='mobile'||!option.desktopOnly);
                for (const option of options) {
                    const key = full(option.id);
                    const {value, source,layer:origin} = resolveWidget(settings,draft?.devices,layer,scope,key);
                    const explicit=origin===layer&&source===scope;
                    const row = box.createDiv({cls:'mc-widget-option'});
                    const change = (next?: WidgetValue) => {
                        if (live.aborted) return;
                        setWidgetPreference(local, scope, key, next);
                        syncLayer();
                        repaint(key, typeof next !== 'boolean');
                    };
                    const shared=scope!=='all'&&local.all?.[key]!==undefined&&widgetScopes(spec,option).includes('all');
                    const inherit=shared?'Use shared choice':layer==='base'?'Use default':'Use All devices';
                    if (typeof value === 'boolean') toggle(row, option.label, key, value, change)(context);
                    else select(row, option.label, key, option.choices!, explicit ? value : '',
                        next => change(next || undefined), inherit);
                    if (option.description) row.createEl('p', {text:option.description, cls:'mc-hint'});
                    const sourceRow = row.createDiv({cls:'mc-between'});
                    sourceRow.createSpan({cls:'mc-hint', text: format(option,value) + ' · ' + names[source] + (origin==='default'?'':' · '+layers[origin])});
                    if(explicit) {
                        const reset=button(sourceRow,{kind:'link',label:inherit,signal:live,onClick:()=>change()});
                        reset.setAttribute('aria-label',inherit+' for '+option.label+' · '+context);
                    }
                    explain(row,key,option.label+' · '+names[scope],explainWidget(settings,kind,spec,option,scope,draft?.devices,layer),
                        !explicit&&typeof value==='boolean'?()=>change(value):undefined);
                }
                select(box,'Preview example','widget-example',{short:'Short',long:'Long',sparse:'Missing values',empty:'Empty'},state.example ?? 'short',
                    next => {state.example = next; changed();});
                if (own) {
                    const title = 'Reset ' + label + ' for ' + names[scope];
                    const reset = button(box,{kind:'secondary',label:title,signal:live,onClick:() =>
                        confirm(reset, title + '?', layers[layer]+' only. Other device choices stay in place.', 'Reset', () => {
                            if (live.aborted) return;
                            for (const option of options) setWidgetPreference(local,scope,full(option.id));
                            syncLayer();
                            repaint(identity);
                        })});
                }
            }
        }
        if (!results.childElementCount) results.createEl('p',{cls:'mc-hint', text:'No matching widgets. Try another name or clear the filters.'});
        if (!visible) state.selected = undefined;
        if (focus) {
            const el = results.querySelector<HTMLElement>('[data-fd-control="' + focus + '"]');
            (el?.querySelector<HTMLElement>('[role=switch]') ?? el ?? search).focus();
        }
    }
    search.addEventListener('input', () => {
        const before = state.selected;
        state.query = search.value;
        render();
        if (before !== state.selected) changed();
    }, {signal});
    render();
}

// Settings never loads a live view, contacts a provider or runs the sample as Markdown.
export function paintWidgetSample(parent: HTMLElement, kind: TitleKind, settings: WidgetSettings, state: WidgetEditorState, queue = 'Queue', devices?:WidgetLayers) {
    const spec = widgetSpecs.find(item => item.id === state.selected);
    if (!spec) return;
    const target = scopes(spec,kind,state);
    if (!target) return;
    const box = parent.createDiv({cls:'mc-box mc-widget-sample'});
    box.createEl('h3',{text:'Widget example · ' + spec.label + ' · ' + names[target.scope]});
    const {id} = spec, global = target.scope === 'library' || target.scope === 'playlist' || id.startsWith('hub-');
    const long = state.example === 'long', sparse = state.example === 'sparse';
    const v: Record<string,WidgetValue> = {};
    const options = widgetOptions(spec,target.scope).filter(option=>state.layer!=='mobile'||!option.desktopOnly);
    for (const option of options) v[option.id] = resolveWidget(settings,devices,state.layer??'base',target.scope,id + '.' + option.id).value;
    const line = (...pieces: unknown[]) => {
        const text = pieces.filter(Boolean).join(' · ');
        if (text) box.createEl('p',{text});
    };
    if (state.example === 'empty' || v.enabled === false || v.mode === 'off' || v.show === false) {
        line(state.example === 'empty' ? 'Nothing to show in this example.' : 'Hidden with these choices.');
        return global;
    }
    const title = target.scope === 'library' ? 'The Last Ferry' : kind === 'game' ? 'River Run' : kind === 'book' ? 'Paper Boats' : 'The Last Ferry';
    const grade = !sparse && v.grade && 'A−';
    const date = !sparse && v.date && (id === 'highlighted-lately' ? '2 days ago' : 'Dec 12');
    const choose = (key:string) => options.find(item => item.id === key)?.choices?.[String(v[key])];
    const ordered = (first: string, last: string, reverse = v.reverse) => line(...(reverse ? [last,first] : [first,last]));
    const art = (label: string, shape = 'cover') => {
        if (!sparse) box.createSpan({cls:'mc-widget-art mc-widget-' + shape, text:label});
    };
    const excerpt = () => {
        if (sparse) return;
        const text = 'The ferry crossed the harbour before dawn. ' + (long
            ? 'From the far shore the lights looked like a single thread. The captain counted the buoys in the fog and listened for the bell. At the pier, the first passengers waited for the sun to rise over the city. The tide had turned before the last boat returned. A gull followed us to the breakwater. Beyond it, a red kite bobbed above the roofs. I wondered if the boy who held the string could see our boat at all. He waved as we passed the last house. For a moment the harbour seemed close enough to touch.' : '');
        const length = Number(v.excerpt) || (v.length === 'short' ? 250 : v.length === 'auto' ? 520 : text.length);
        line(text.length > length ? text.slice(0,length) + '…' : text);
    };
    if (sparse) line('Some details are missing in this example.');
    if (id.startsWith('library-')) line('Library default · Explicit choices in this Bases view take priority.');
    if (id === 'collection-search') line('Library default · Saved layout and grouping on this device take priority.');
    if (id === 'saved-search') line('Library default · Options in the embed take priority.');
    if (v.art) art(id === 'tv-episodes' ? 'Still' : 'Cover');
    switch (id) {
        case 'header':
            if (v.banner) art('Banner','banner');
            if (v.crumbs) line('Library › ' + names[kind]);
            if (v.cover) art('Cover');
            line(title);
            if (v.facts && !sparse) ordered('2025','Adventure');
            break;
        case 'header-actions': {
            const action = {movie:'Log watch…',book:'Update progress…',game:'Start playing…',
                'tv-show':'Mark finished','tv-season':'Mark season watched…','tv-episode':'Mark watched'}[kind];
            if (v.primary) line(action);
            if (kind === 'book') ordered('Reading log','Highlights');
            else if (kind === 'game') ordered('Playthroughs','Journal');
            else if (kind === 'movie') ordered('Note','Playlist');
            else ordered('Review',kind === 'tv-episode' ? 'Note' : 'Calendar');
            line(v.primary ? 'More' : 'More › ' + action);
            break;
        }
        case 'title-badges': line(queue, !sparse && (v['grade-label'] ? 'Grade A−' : 'A−'),v.heart ? '♥' : 'More › Favourite'); break;
        case 'header-links':
            if (kind === 'book') ordered('Open Library','Goodreads',v.alphabetical);
            else if (kind === 'game') ordered('Metacritic','IGDB',v.alphabetical);
            else ordered('TMDB','IMDb',v.alphabetical);
            break;
        case 'quick-note': excerpt(); line(v.shortcut ? 'Quick note' : 'More › Quick note'); break;
        case 'summary': case 'viewing-notes': excerpt(); break;
        case 'review': case 'reviews': line('The quiet ending stayed with me.',grade,date); break;
        case 'details': ordered('Genres · Adventure',v.keys ? 'Release Date · 2025' : 'Released · 2025',v.first); break;
        case 'credits': case 'game-credits': {
            const games = id === 'game-credits';
            const items = games
                ? ['Windward','High Tide','Hollow Bay','Lookout','Pier 4','Lighthouse','Breakwater','Dockside','Lost at Sea','North Point','Fog']
                : ['Ari Bell','Jo Tan','Ian Cole','Max Noor','Mae Day','Ada Shah','Rae Fox','Leo Klein','Eva Chang','Alex Lee','Bo Yuan'];
            const roles = ['Captain','Passenger','Pilot','Guide','Clerk','Cook','Guard','Driver','Doctor','Sailor','Diver'];
            if (games) line('Harbour Studio',v.roles && 'Developer');
            const choice = games ? v.limit : v.names;
            const count = long ? Number(choice) || (choice === 'all' ? items.length : 4) : 2;
            line(items.slice(0,count).map((item,i) => !games && v.roles ? item + ' (' + roles[i] + ')' : item).join(' · '));
            if (long && choice === 'auto') line(games ? 'More games appear as space allows.' : '4 names in compact view or 6 in a wide grid.');
            else if (long && count < items.length) line(games ? 'More games' : 'More cast');
            break;
        }
        case 'linked-facts':
            line(v.genres ? 'Find more Adventure titles' : 'Adventure',v.search && 'Find titles by creator');
            line(v['award-icons'] ? '★ Winner' : 'Winner');
            break;
        case 'history': case 'reading-log': {
            const book = id === 'reading-log', tv = kind.startsWith('tv-');
            const events = [
                [(!book || v.date) && 'Dec 12',book ? 'Finished reading' : tv ? 'S01E02' : 'Rewatched',(tv || book) && grade],
                [(!book || v.date) && 'Dec 1',book ? 'Started' : tv ? 'S01E01' : 'Watched',!book && !tv && grade],
            ];
            if (target.scope === 'tv-episode') {
                line(...events[0]);
                break;
            }
            if (book && v.progress) events.splice(1,0,[v.date && 'Dec 5','Read to page 82']);
            if (v.reverse || v.newest === false) events.reverse();
            for (const event of events) line(...event);
            break;
        }
        case 'artwork': case 'library-posters': art('Cover',String(v.size)); line(title,v.details && 'Adventure'); break;
        case 'connections':
            line(v.groups === 'none' ? 'Pinned titles only' : 'Suggestions · ' + choose('groups'),choose('sort'));
            line(title,v.year && '2025',v.status && queue,grade,v.count && (kind === 'book' ? '2 reads' : kind === 'game' ? '2 attempts' : '2 views'));
            if (long) line('Up to ' + v.cards + ' cards per group.');
            break;
        case 'more-like-this': line(title,v.year && '2025',v.badges && names[kind]); line(v.hide === 'more' ? 'More › Hide' : 'Hide in More and on each card'); break;
        case 'wikipedia':
            line(choose('label'));
            if (v.mode === 'article') line('A coastal town keeps an overnight ferry service.',v.excerpt === 'all' ? 'Full article' :
                (v.excerpt === 'auto' ? '2 or 3' : v.excerpt) + ' paragraphs before expansion');
            else line('Open article');
            break;
        case 'media-chart':
            line(kind === 'game' ? 'PC' : 'Worldwide',v.series === 'all' && (kind === 'game' ? 'Console' : 'Domestic'),v.totals && (kind === 'game' ? '3,200 units' : '$2.4 million'));
            line(v.dates === 'ends' ? 'Jan · Mar' : 'Jan · Feb · Mar',v.details && 'Values on hover');
            break;
        case 'book-highlights':
            ordered('Chapter 1','Chapter 2');
            excerpt(); line(v.location && 'Page 24',v.source && 'View highlight',v.notes && 'My note · A turning point.');
            break;
        case 'highlight-actions': ordered(choose('style') + ' · Make a note','Highlighted passage',v.below); line(v.stats && '6 highlights'); break;
        case 'game-progress': line(v.platform && 'PC',v.hours && '12 h',v.completion && '60%',v.run && 'Playthrough 2',v.last && 'Last played Dec 12'); break;
        case 'playthroughs':
            line(v.stats && 'Two playthroughs',v.gap && '6 days between playthroughs');
            line(v.dates ? 'Dec 12, 2026' : '2026-12-12',v.detail && 'Playthrough 2 · 1 h',v.jump && 'Go to session');
            if (v.recent !== '0') line('Latest ' + v.recent + ' sessions');
            break;
        case 'tv-seasons': line('Season 1',choose('layout'),v.count && '8 episodes',v.progress && '50%',v.next && 'Next · S01E05'); break;
        case 'tv-episodes': line('S01E03',v.runtime && '42 min',date,v.watched && 'Watched',v.menu ? 'More › Grade' : 'Grade'); break;
        case 'in-season':
            if (v.previous) line('Previous ' + v.count,'S01E03',v.names && 'Homeward');
            line('S01E04');
            if (v.next) line('Next ' + v.count,'S01E05',v.names && 'First light');
            break;
        case 'air-dates': line(v.style === 'iso' ? '2026-12-12' : v.style === 'local' ? 'Dec 12, 2026' : 'Dec 12','S01E03',choose('range'),v.compact && 'Less space between rows'); break;
        case 'episode-review': line('S01E04',grade,v.favorite && '♥','Edit · ' + choose('edit')); excerpt(); break;
        case 'home': line(choose('first'),v.total && '128 titles',v.add && 'Add',v.log && 'Log'); break;
        case 'continue': line('Paper Boats',v.progress && '60%',v.movies && 'The Last Ferry'); break;
        case 'followed-playlists': line('Festival picks',v.progress && '60%',v.next && 'Next · North Point'); break;
        case 'new-episodes': line('Harbour Lights · S01E03',date); break;
        case 'highlighted-lately': line('Paper Boats',date); break;
        case 'recently-added': case 'theater-visits': line('The Last Ferry',date); break;
        case 'coming-up': line('North Point','Within ' + v.days + ' days'); break;
        case 'this-year': line('42 movies',v.compare && '8 more than last year',v.hours && '72 h of film'); break;
        case 'last-twelve-months': case 'library-chart': line('Dec · 18',v.legend && 'Movies · Books',v.legend && v.values && 'Movies 12 · Books 6'); break;
        case 'hub-overview': line(names[kind],v.total && '82 titles'); break;
        case 'hub-counts': line(queue + ' · 5',v.empty && 'Upcoming · 0'); break;
        case 'hub-lengths': line('Under 5 h · 3',v.empty && 'Over 50 h · 0'); break;
        case 'hub-waiting': line('Missing grade',v.limit === 'all' && 'Missing review'); break;
        case 'hub-progress': line(title,v.bar && '60%'); break;
        case 'annual': line('2026',v.upcoming && '4 upcoming',v.collections && 'Movies · Games · Books · TV'); break;
        case 'recap': ordered('Your number ones','Busiest month',v.order === 'month'); line(v.featured && 'The Last Ferry'); break;
        case 'recap-winners': line(v.medium && 'Movies','The Last Ferry'); break;
        case 'busiest-month': line('March · 14',v.titles && 'North Point · Paper Boats'); break;
        case 'recap-first-last': line('First · The Last Ferry',grade); line('Last · Paper Boats',grade); break;
        case 'past-years': line('December 2024 · The Last Ferry'); break;
        case 'recap-quotation': line('“I kept thinking about that last shot.”'); break;
        case 'playlist-header': line('Friday nights',v.remaining && '3 h left'); break;
        case 'playlist-members': line('The Last Ferry',v.year && '2025',v.runtime && '1 h 42 min'); break;
        case 'person-profile': line('Ari Bell',v.description && 'Known for The Last Ferry'); break;
        case 'theater-header': line('The Port',v.address && '17 Harbour Road · Map'); break;
        case 'now': line('Paper Boats',v.step && 'Continue on page 42'); break;
        case 'recent-changes': line('Graded The Last Ferry'); if (Number(v.limit) > 1) line('Added Paper Boats'); break;
        case 'highlights': line('“The tide had already turned.”'); break;
        case 'search-results': line('Collection Search',title,v.year && '2025',v.creator && 'Alex Chen',v.status && queue,grade); break;
        case 'saved-search': line(choose('layout'),title,v.year && '2025',v.status && queue,v.layout !== 'list' && grade,choose('sort')); break;
        case 'collection-search': line(choose('layout'),v.group === 'status' && queue,v.facets && 'Filter',v.preview && 'Desktop preview'); break;
        case 'quick-actions': line(state.layer!=='mobile'&&(v.compact ? 'Compact status menu' : 'Status choices'),v.fields ? 'Expanded' : 'Collapsed'); ordered('Quick note','Playlists',v.order === 'playlists'); break;
        case 'library-up-next': ordered([v.rank && '1',title,v.details && '2025'].filter(Boolean).join(' · '),'Move',v.move === 'start'); break;
        case 'library-year-ranking': line(v.rank && '1',title,v.details && '2025'); line(v.unranked && 'Unranked · North Point'); break;
        case 'library-year-calendar': line(v.layout !== 'agenda' && 'December calendar',v.weekday && 'Fri','Dec 11','North Point',v.details && 'Adventure',v.status && queue); break;
        case 'library-timeline': line('The Last Ferry',v.year && '2025',grade,v.log && 'Log in December'); break;
        default: line(title,v.year && '2025',v.status && queue,grade,v.creator && 'Alex Chen',v.details && 'Adventure',
            v.preview && 'Page preview',choose('layout'),choose('sort'));
    }
    const limit = Number(v.limit ?? v.queue ?? v.rows) || (id === 'saved-search' && v.limit === 'auto' ? 12 : 0);
    if (long && limit && id !== 'hub-waiting') line('Up to ' + limit + ' shown initially');
    for (const option of options) {
        const row = box.createDiv({cls:'mc-between'});
        row.createSpan({text:option.label});
        row.createSpan({text:format(option,v[option.id]), cls:'mc-hint'});
    }
    return global;
}
