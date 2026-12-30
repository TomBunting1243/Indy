import {Menu, Notice, type App} from 'obsidian';
import {icon} from './kit/icon';
import type LibraryPlugin from './main';
import {currentTitleKind, type Destination, type WidgetTarget} from './customization-routes';
import {movieWidgets, widgetLayer, widgetOptions, widgetSpecs, type WidgetScope} from './widget-settings';

type Live = () => boolean;
type Context = Destination['context'];
type Part = string | WidgetTarget;
const owners = new WeakMap<App, ReturnType<typeof connect>>();
const targets=new WeakMap<HTMLElement,(target:WidgetTarget)=>boolean>();
const slots = new WeakMap<HTMLElement, () => void>();

function connect(plugin:LibraryPlugin) {
    const {app} = plugin, {workspace} = app;
    const buttons = new WeakMap<EventTarget, () => void>();
    const docs = new Map<Document, () => void>();
    let active: Menu | undefined;
    const click = (event:MouseEvent) => {
        for (const node of event.composedPath()) {
            const open = buttons.get(node);
            if (!open) continue;
            event.stopPropagation();
            open();
            return;
        }
    };
    function attach(doc?:Document) {
        if (!doc || docs.has(doc)) return;
        doc.addEventListener('click',click,true);
        docs.set(doc,()=>doc.removeEventListener('click',click,true));
    }
    attach(workspace.containerEl.ownerDocument);
    workspace.iterateAllLeaves(leaf=>attach(leaf.getContainer?.()?.doc));
    const opened=workspace.on('window-open',({doc})=>attach(doc));
    const closed=workspace.on('window-close',({doc})=>{
        docs.get(doc)?.();
        docs.delete(doc);
        active?.hide();
    });
    return {plugin, buttons, docs, menu(next:Menu) {
        active?.hide();
        active=next;
        next.onHide(()=>{if(active===next) active=undefined;});
    }, dispose() {
        active?.hide();
        workspace.offref(opened);
        workspace.offref(closed);
        for (const release of docs.values()) release();
        docs.clear();
        if (owners.get(app)?.plugin===plugin) owners.delete(app);
    }};
}

export function bindWidgetActions(plugin:LibraryPlugin) {
    owners.get(plugin.app)?.dispose();
    const owner=connect(plugin);
    owners.set(plugin.app,owner);
    return () => owner.dispose();
}

const pending=new WeakSet<HTMLElement>();
const always=()=>true;
const movieLabels=Object.fromEntries(movieWidgets);

function entries(parts:Part|Part[],scope:WidgetScope) {
    return (Array.isArray(parts)?parts:[parts]).flatMap(part=>{
        const target:WidgetTarget=typeof part==='string'?{id:part,scope}:part;
        let label:string|undefined;
        if ('movie' in target) label=movieLabels[target.movie];
        else {
            const spec=widgetSpecs.find(s=>s.id===target.id);
            if(spec && target.scope!=='all' && widgetOptions(spec,target.scope).some(o=>!target.option||o.id===target.option)) label=spec.label;
        }
        return label?[{target,label}]:[];
    });
}

function chooser(owner:ReturnType<typeof connect>, anchor:HTMLElement, choices:ReturnType<typeof entries>, current:Live, context?:Context, opened?:()=>void) {
    const {plugin}=owner, doc=anchor.ownerDocument, parent=anchor.parentElement;
    const live=()=>owners.get(plugin.app)===owner && plugin.runtimeReady && !plugin.disposed &&
        owner.docs.has(doc) && anchor.isConnected && anchor.ownerDocument===doc && anchor.parentElement===parent && current();
    let menu:Menu|undefined;
    const choose=(widget:WidgetTarget)=>{
        if(!live() || pending.has(anchor)) return;
        pending.add(anchor);
        void import('./movie-custom-editor').then(({openMovieCustomization})=>{
            if(!live()) return;
            const scope='movie' in widget?'movie':widget.scope;
            const kind=scope==='library'||scope==='playlist'||scope==='all'?currentTitleKind(plugin):scope;
            const pane=anchor.closest('.workspace-leaf'), file=plugin.app.workspace.getActiveFile?.();
            openMovieCustomization(plugin,'widgets',anchor,kind,{
                kind,area:'widgets',widget,layer:widgetLayer(plugin.settings.mediaCustomization?.devices,widget),
                returnTo:()=>{
                    if(live()) return anchor;
                    if(!pane?.isConnected || pane.ownerDocument!==doc || plugin.app.workspace.getActiveFile?.()!==file) return null;
                    const matches=[...pane.querySelectorAll<HTMLElement>('.library-customize')].filter(el=>targets.get(el)?.(widget));
                    return matches.length===1?matches[0]:null;
                },
                context:context?()=>live()?context():undefined:undefined
            });
            opened?.();
        }).catch(()=>{if(live()) new Notice('Library couldn’t open widget controls.');}).finally(()=>pending.delete(anchor));
    };
    return {close:()=>menu?.hide(), open:()=>{
        if(!live() || pending.has(anchor) || !choices.length) return;
        if(choices.length===1) return choose(choices[0].target);
        menu=new Menu();
        owner.menu(menu);
        for(const {target,label} of choices) menu.addItem(item=>item.setTitle(label).onClick(()=>choose(target)));
        const rect=anchor.getBoundingClientRect();
        menu.showAtPosition({x:rect.left,y:rect.bottom+4},doc);
    }};
}

// Existing More menus retain their native invoker and paint lifetime.
export function requestWidgetEditor(app:App,anchor:HTMLElement,parts:Part|Part[],scope:WidgetScope,current:Live) {
    const owner=owners.get(app);
    if(owner) chooser(owner,anchor,entries(parts,scope),current).open();
}

// Only renderer-owned toolbars can register an action. A cloned button has no entry.
export function mountCustomize(app:App,toolbar:HTMLElement,parts:Part|Part[],scope:WidgetScope='library',current:Live=always,context?:Context,opened?:()=>void) {
    const owner=owners.get(app);
    if(!owner) return ()=>{};
    slots.get(toolbar)?.();
    const choices=entries(parts,scope);
    if(!choices.length) return ()=>{};
    const label='Customize '+('id' in choices[0].target && choices[0].target.id==='book-highlights'?'Highlights':choices[0].label)+'…';
    const button=toolbar.createEl('button',{cls:'fd-btn fd-btn--quiet library-customize',attr:{type:'button','aria-label':label,title:label}});
    icon(button,'sliders-horizontal');
    if(choices.length>1) button.setAttribute('aria-haspopup','menu');
    const handle=chooser(owner,button,choices,()=>slots.get(toolbar)===release&&current(),context,opened);
    function release(){
        handle.close();
        targets.delete(button);
        owner!.buttons.delete(button);
        button.remove();
        if(slots.get(toolbar)===release) slots.delete(toolbar);
    }
    targets.set(button,target=>owners.get(app)===owner && current() && choices.some(item=>JSON.stringify(item.target)===JSON.stringify(target)));
    slots.set(toolbar,release);
    owner.buttons.set(button,handle.open);
    return release;
}

// Keep a generated section's label and action in one grid cell.
export function recordHeading(section: HTMLElement, label: string) {
    const heading = section.createDiv({cls: 'library-record-heading'});
    if (label) heading.createEl('h2', {text: label});
    return heading;
}

export function mountDetails(app:App,toolbar:HTMLElement,scope:WidgetScope,current?:Live,linked=false) {
    const parts:Part[]=['details'];
    if(scope==='movie') {
        for (const [movie] of movieWidgets) if(movie!=='playlist'&&movie!=='stills') parts.push({movie});
        if(linked) parts.push('linked-facts');
    }
    return mountCustomize(app,toolbar,parts,scope,current);
}
