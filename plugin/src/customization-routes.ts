import {Notice,type TFile} from 'obsidian';
import type LibraryPlugin from './main';
import {interactivePageKind} from './interactive-page-kind';
import {titleKind,titleProfile,type TitleKind} from './media-customization';

export function currentTitleKind(plugin:LibraryPlugin):TitleKind {
    const file=plugin.app.workspace.getActiveFile?.();
    const kind=file && interactivePageKind(plugin,file);
    return kind && titleKind(kind) ? kind : 'movie';
}

/** Commands and More both recheck the active title after loading the editor. */
export function requestTitleUpdate(plugin:LibraryPlugin,file:TFile,kind:TitleKind,live:()=>boolean=()=>true) {
    const {app}=plugin,{path}=file;
    const current=()=>!plugin.disposed&&plugin.runtimeReady&&live()&&file.path===path&&
        app.workspace.getActiveFile()===file&&interactivePageKind(plugin,file)===kind&&
        (kind==='movie'||!!titleProfile(app,kind).template.trim());
    if(!current()) return;
    void import('./movie-custom-update').then(({openTitleUpdate})=>{
        if(current()) openTitleUpdate(plugin,file,kind);
    }).catch(()=>{if(current()) new Notice('Library couldn’t open the title editor.');});
}
