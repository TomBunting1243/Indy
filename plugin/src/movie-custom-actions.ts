import type LibraryPlugin from './main';
import {DocumentIssue} from './document-defaults';
import {SettingsEdit} from './settings-edit';
import type {LibrarySettings} from './settings';
import {prepareCreationSync} from './media-creation-core';
import {splitMediaFrontmatter} from './media-frontmatter';
import {reconcileMarkdownGrade} from './markdown-grade';
import {renderMovieWriting} from './movie-template';
import {compileMovieCustomization} from './movie-custom-document';
import {
    defaultMovieCustomization, readMovieCustomization, refreshMovieCustomization,
    validateMovieCustomization, type MovieCustomization, type MovieValues,
} from './movie-customization';

function sample() {
    return prepareCreationSync({
        medium:'movie',status:'Queue',today:'2024-08-16',queuePosition:1,
        metadata:{
            title:'The Last Ferry',release_date:'2024-08-09',runtime:102,
            genres:[{id:1,name:'Drama'},{id:2,name:'Adventure'}],
            credits:{cast:[],crew:[{id:1,name:'Mira Chen',job:'Director'}]},
            overview:'On the last crossing of the summer, two old friends meet again.',
        },
    },'production').content;
}

/** Typed offline sample through exactly the same native Markdown compiler as Add. */
export function previewMovieCustomization(plugin:LibraryPlugin, draft:MovieCustomization, values:MovieValues) {
    const {documentTemplates,markdownOnlyNewNotes:plain}=plugin.settings;
    const layout=documentTemplates?.movie;
    if(layout?.revision===0) throw new DocumentIssue('Check the saved Movie layout in Note templates before continuing.');
    const built=compileMovieCustomization(draft,sample(),layout?.body,plain,values);
    const content=plain?reconcileMarkdownGrade(plugin.app,built,built,true):built;
    const {fm}=splitMediaFrontmatter(content);
    return {content,writing:renderMovieWriting(draft,fm),fm};
}

const conflict=()=>new DocumentIssue('Movie settings changed. Keep a copy of your draft and reopen Customize Library.');
const encode=(config?:MovieCustomization)=>JSON.stringify(readMovieCustomization(config??defaultMovieCustomization()));

function reviewContext(settings: LibrarySettings): string {
    return JSON.stringify([settings.documentTemplates?.movie, settings.markdownOnlyNewNotes, settings.writeMarkdownGrade]);
}

/** Capture dependencies when entering Review. Saving and Undo both use that same snapshot. */
export function movieReviewContext(plugin: LibraryPlugin): string {
    return reviewContext(plugin.settings);
}

export async function saveMovieCustomization(
    plugin: LibraryPlugin, expected: MovieCustomization, next: MovieCustomization, reviewed: string,
) {
    validateMovieCustomization(expected);
    validateMovieCustomization(next);
    if (plugin.disposed || !plugin.runtimeReady || reviewed !== movieReviewContext(plugin)) throw conflict();
    previewMovieCustomization(plugin,next,{});
    const before=encode(expected),after=encode(next),reset=after===encode();
    const snapshot=structuredClone(next);
    const edit=new SettingsEdit(settings=>{
        if (plugin.disposed || !plugin.runtimeReady || settings.movieCustomizationInvalid ||
            encode(settings.movieCustomization)!==before || reviewed!==reviewContext(settings)) throw conflict();
        if(reset) delete settings.movieCustomization;
        else settings.movieCustomization=structuredClone(snapshot);
    }, 'allow-identical');
    try {
        await edit.save(plugin);
    } catch(error) {
        if(error instanceof DocumentIssue)throw error;
        if(!plugin.disposed) {
            try {await plugin.onExternalSettingsChange();}
            catch { /* Keep the draft and report an unconfirmed save. */ }
        }
        throw new DocumentIssue('Library couldn’t confirm the save. Keep a copy of your draft and reopen Movie settings to check.');
    }
    if(!edit.confirmed || plugin.disposed || plugin.settings.movieCustomizationInvalid ||
        encode(plugin.settings.movieCustomization)!==after) throw conflict();
    if(refreshMovieCustomization(plugin.app)) plugin.refreshMediaPages?.();
}
