import {DocumentIssue} from './document-defaults';
import {applyPreset,capturePreset,validateShelf,type PresetImage,type PresetShelf} from './customization-presets';
import {copyDraft,type CustomizationDraft} from './media-customization';
import {button} from './kit/button';

type Named = PresetShelf['items'][number];
type Draft = CustomizationDraft;
type Host = {
    root: HTMLElement;
    signal: AbortSignal;
    draft: Draft;
    pending: boolean;
    compare: (body:HTMLElement,before:Draft,after:Draft)=>void;
    replace: (draft:Draft)=>void;
    redraw: ()=>void;
    confirm: (el:HTMLButtonElement,title:string,warning:string,action:string,apply:()=>void)=>void;
    form: (input:HTMLInputElement)=>void;
    check: (baseline?:Draft)=>void;
    error: (message:string)=>void;
};

const sameSetup = (a:Draft,b:Draft) => JSON.stringify(capturePreset(a))===JSON.stringify(capturePreset(b));
const empty = ():PresetShelf => ({version:1,items:[]});

// Keep images immutable and defer capture until Review. No image contains the shelf itself.
export class PresetSession {
    private capture?:Pick<Named,'id'|'name'>;
    private replaced?: {draft:Draft;baseline?:Draft};
    baseline?: Draft;
    get dirty() {return !!this.capture;}

    review(saved:Draft,draft:Draft):Draft {
        const value=copyDraft(draft);
        if (!this.capture && !this.baseline) return value;
        const shelf={...value.shelf??empty()};
        if (this.baseline && !sameSetup(saved,value)) shelf.previous=capturePreset(saved);
        else if (!this.capture) return value;
        if (this.capture) {
            const item={...this.capture,image:capturePreset(value)};
            shelf.items=shelf.items.some(i=>i.id===item.id)
                ? shelf.items.map(i=>i.id===item.id?item:i) : [...shelf.items,item];
        }
        validateShelf(shelf);
        value.shelf=shelf;
        return value;
    }

    static changes(before:Draft,after:Draft):string[] {
        const rows:string[]=[];
        if (before.shelf===after.shelf) return rows;
        const old=before.shelf?.items??[], next=after.shelf?.items??[];
        for (const item of old) {
            const saved=next.find(i=>i.id===item.id);
            if (!saved) rows.push('Delete '+item.name);
            else {
                if (saved.name!==item.name) rows.push(item.name+' → '+saved.name);
                if (saved.image!==item.image) rows.push('Replace '+saved.name+' with the reviewed setup');
            }
        }
        for (const item of next) if (!old.some(i=>i.id===item.id)) rows.push('Make '+item.name);
        if (after.shelf?.previous!==before.shelf?.previous)
            rows.push(before.shelf?.previous?'Replace Previous setup with your last saved settings':'Keep your last saved settings as Previous setup');
        return rows;
    }

    paint(host:Host) {
        const {root,draft,signal,redraw}=host;
        const shelf=draft.shelf??empty();
        const hint=(el:HTMLElement,text:string)=>el.createEl('p',{text,cls:'mc-hint'});
        if (draft.shelfInvalid) {
            hint(root,'These presets could not be read. You can still edit your current setup.');
            return;
        }
        const run=(fn:()=>void)=>{
            try {fn();}
            catch (e) {host.error(e instanceof DocumentIssue?e.message:'Could not check this preset. Check your settings.');}
        };
        const action=(el:HTMLElement,label:string,id:string,fn:()=>void)=>button(el,{
            kind:'secondary',identity:'preset-'+id,label,signal,onClick:event=>{
                if (root.contains(event.currentTarget as Node)) run(fn);
            },
        });
        const update=(items:Named[])=>{
            const next={...shelf,items};
            validateShelf(next);
            draft.shelf=items.length || next.previous ? next : undefined;
            redraw();
        };
        const box=(text:string)=>{
            const panel=root.createDiv({cls:'mc-box mc-preset mc-actions'});
            panel.createEl('h3',{text});
            return panel;
        };
        const subpage=(title:string)=>{
            root.empty();
            action(root,'Back','back',redraw).focus();
            root.createEl('h2',{text:title});
            root.scrollTop=0;
        };
        const nameForm=(edit?:Named,previous?:PresetImage)=>{
            subpage(edit?'Rename '+edit.name:previous?'Keep Previous setup':'Make preset');
            if (!edit&&!previous) hint(root,'Includes the setup you review before saving.');
            const field=root.createEl('label',{text:'Preset name',cls:'mc-field'}).createEl('input',{type:'text'});
            field.dataset.fdControl='preset-name';
            field.value=edit?.name??'';
            host.form(field);
            const submit=action(root,edit?'Rename':'Make preset','submit',()=>{
                const name=field.value.trim();
                if (edit?.name===name) return redraw();
                if (edit) return update(shelf.items.map(i=>i.id===edit.id?{...i,name}:i));
                const id=crypto.randomUUID();
                if (previous) return update([...shelf.items,{id,name,image:previous}]);
                validateShelf({...shelf,items:[...shelf.items,{id,name,image:capturePreset(draft)}]});
                this.capture={id,name};
                redraw();
            });
            field.addEventListener('keydown',e=>{
                if (e.key==='Enter'&&!e.isComposing) {e.preventDefault();submit.click();}
            },{signal});
            field.focus();
        };
        const preview=(image:PresetImage,name:string)=>{
            if (host.pending || this.capture) throw new DocumentIssue('Finish your new property or save or cancel the pending preset first.');
            host.check();
            const candidate=applyPreset(draft,image);
            host.check(candidate);
            const same=sameSetup(draft,candidate);
            subpage(name);
            host.compare(root,draft,candidate);
            if (same) {hint(root,'This matches your current draft.');return;}
            const use=action(root,'Use in draft','use',()=>host.confirm(use,'Use '+name+'?',
                'This replaces unsaved settings for all six types. Return to your draft from Presets before saving.'
                +(shelf.previous?' Saving will replace Previous setup. Make a named copy first to keep it.':''),
                'Use in draft',()=>run(()=>{
                    host.check(candidate);
                    this.replaced={draft,baseline:this.baseline};
                    this.baseline=candidate;
                    host.replace(copyDraft(candidate));
                })));
        };
        const current=box('Current setup');
        hint(current,'Includes status names, properties and widget controls across all six types and devices. Changing settings leaves named copies alone.');
        if (this.replaced) {
            const restore=action(current,'Return to replaced draft','return',()=>host.confirm(restore,'Return to replaced draft?',
                'This discards settings changed since the switch. Your preset list stays as it is.','Return to draft',()=>{
                    const {draft:previous,baseline}=this.replaced!;
                    previous.shelf=draft.shelf;
                    this.replaced=undefined;
                    this.baseline=baseline;
                    host.replace(previous);
                }));
            restore.disabled=host.pending || !!this.capture;
        }
        if (this.capture) {
            hint(current,'Pending · '+this.capture.name+' · Includes the setup you review before saving.');
            action(current,'Cancel capture','cancel',()=>{this.capture=undefined;redraw();});
        } else action(current,'Make preset…','make',()=>nameForm());
        if (shelf.previous) {
            const previous=box('Previous setup');
            action(previous,'Preview changes','previous',()=>preview(shelf.previous!,'Previous setup'));
            if (!this.capture) action(previous,'Keep as named preset…','keep',()=>nameForm(undefined,shelf.previous));
        }
        for (const item of shelf.items) {
            const {name,id,image}=item;
            const row=box(name);
            row.setAttribute('role','group');
            row.setAttribute('aria-label',name);
            action(row,'Preview changes','preview-'+id,()=>preview(image,name));
            if (this.capture) continue;
            action(row,'Rename','rename-'+id,()=>nameForm(item));
            const replace=action(row,'Replace with this setup…','replace-'+id,()=>host.confirm(replace,'Replace '+name+'?',
                'Includes the setup you review before saving.','Replace',()=>{this.capture={id,name};redraw();}));
            const remove=action(row,'Delete…','delete-'+id,()=>host.confirm(remove,'Delete '+name+'?',
                'Your current setup stays the same.','Delete',()=>run(()=>update(shelf.items.filter(i=>i.id!==id)))));
        }
    }
}
