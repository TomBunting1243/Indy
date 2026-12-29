import type LibraryPlugin from './main';
import {TextComponent,type TFile} from 'obsidian';
import {button} from './kit/button';
import {captureTitlePreview,titlePreviewChoices,type TitlePreview} from './title-preview';
import type {TitleKind} from './media-customization';

const stale = 'The note changed. Load its saved values again.';

/** The editor owns one transient image, never part of a draft or a receipt. */
export class EditorSource {
    private sequence = 0;
    private picker?:AbortController;
    private target?:{file:TFile; path:string; kind:TitleKind};
    private selected:HTMLOptionElement;
    private readonly holder:HTMLElement;
    private controls?:AbortController;
    image?:TitlePreview;
    private message = '';

    constructor(private plugin:LibraryPlugin, pane:HTMLElement, private select:HTMLSelectElement,
        private sample:()=>string, private refresh:()=>void) {
        this.selected = select.createEl('option',{text:'Selected note',attr:{value:'selected'}});
        this.selected.hidden = true;
        select.createEl('option',{text:'Choose a note…',attr:{value:'choose'}});
        this.holder = pane.createDiv({cls:'mc-note-picker'});
    }

    get active() {return !!this.target;}

    dismiss(focus = true) {
        if (!this.picker) return false;
        this.picker.abort();
        this.picker = undefined;
        this.holder.empty();
        this.sync();
        if (focus) this.select.focus();
        return true;
    }

    sync() {
        this.selected.hidden = !this.active;
        this.select.value = this.active ? 'selected' : this.sample();
    }

    clear() {
        this.sequence++;
        this.dismiss(false);
        this.controls?.abort();
        this.image?.release();
        this.image = this.target = undefined;
        this.message = '';
        this.sync();
    }

    choose(kind:TitleKind) {
        this.dismiss(false);
        this.sync();
        const pane = this.holder, {signal} = this.picker = new AbortController();
        pane.createEl('h3',{text:'Choose a note'});
        const search = new TextComponent(pane).setPlaceholder('Search notes').inputEl;
        search.dataset.fdControl = 'note-search';
        search.setAttribute('aria-label','Search notes');
        const list = pane.createDiv({cls:'mc-picker'});
        button(pane,{kind:'quiet',identity:'note-cancel',signal,label:'Cancel',onClick:()=>this.dismiss()});
        try {
            const choices = titlePreviewChoices(this.plugin,kind);
            let limit = 30;
            const paint = () => {
                const term = search.value.trim().toLowerCase();
                const matches = choices.filter(c=>(c.label+' '+c.hint).toLowerCase().includes(term));
                list.empty();
                for (const [i,c] of matches.slice(0,limit).entries()) {
                    const item = button(list,{kind:'quiet',identity:'note-choice-'+i,label:c.label,signal,onClick:()=>{
                        if (!item.isConnected || signal.aborted) return;
                        if (!c.current()) {list.textContent = stale; return;}
                        this.dismiss();
                        void this.load({file:c.file,path:c.file.path,kind});
                    }});
                    if (c.hint) item.createSpan({cls:'mc-hint',text:c.hint});
                }
                if (!matches.length) list.createEl('p',{text:'No matching notes.'});
                if (limit < matches.length) button(list,{kind:'quiet',identity:'note-more',label:'Show more',signal,onClick:()=>{
                    const first = limit;
                    limit += 30;
                    paint();
                    list.querySelector<HTMLButtonElement>('[data-fd-control="note-choice-'+first+'"]')?.focus();
                }});
            };
            search.addEventListener('input',()=>{limit=30;paint();},{signal});
            paint();
        } catch {list.textContent = 'Check this folder and wait for indexing to finish.';}
        search.focus();
    }

    private async load(target:NonNullable<EditorSource['target']>) {
        this.clear();
        this.target = target;
        this.sync();
        const request = this.sequence;
        const alive = () => this.sequence === request && !this.plugin.disposed;
        this.message = 'Loading saved values…';
        this.refresh();
        const invalidate = () => {
            if (!alive()) return;
            this.image?.release();
            this.image = undefined;
            this.message = stale;
            this.refresh();
        };
        try {
            if (target.file.path !== target.path || this.plugin.app.vault.getFileByPath(target.path) !== target.file) {
                invalidate();
                return;
            }
            const image = await captureTitlePreview(this.plugin,target.kind,target.file,alive,invalidate);
            if (!alive()) {image.release(); return;}
            if (!image.current()) {image.release();invalidate();return;}
            this.image = image;
            this.message = '';
            this.refresh();
        } catch {invalidate();}
    }

    heading(parent:HTMLElement, name:string) {
        this.controls?.abort();
        const {signal} = this.controls = new AbortController();
        const target = this.target;
        if (this.image && !this.image.current()) {
            this.image.release();
            this.image = undefined;
            this.message = stale;
        }
        if (this.image) {
            parent.createEl('h2',{text:'Preview with '+this.image.label});
            parent.createEl('p',{cls:'mc-hint',text:'Using this '+name+'’s saved values. Your note stays unchanged.'});
        } else parent.createEl('p',{attr:{role:'status'},text:this.message});
        const row = parent.createDiv({cls:'mc-actions mc-links'});
        if (target && this.message===stale) button(row,{kind:'quiet',label:'Reload note',identity:'reload-note',signal,onClick:()=>{
            this.select.focus();
            void this.load(target);
        }});
        button(row,{kind:'link',label:'Use sample',identity:'use-sample',signal,onClick:()=>{
            this.clear();
            this.select.focus();
            this.refresh();
        }});
    }
}
