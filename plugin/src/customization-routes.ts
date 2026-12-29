import type LibraryPlugin from './main';
import {interactivePageKind} from './interactive-page-kind';
import {titleKind,type TitleKind} from './media-customization';
import type {MovieCustomization} from './movie-customization';
import type {Layer,WidgetScope} from './widget-settings';

export type MovieArea = 'status'|'properties'|'widgets';
export type WidgetTarget = {id:string; scope:WidgetScope; option?:string} | {movie:keyof MovieCustomization['widgets']};
export type WidgetContext = {overrides: Record<string,string>};
export type Destination = {
    kind:TitleKind;
    area:MovieArea;
    focus?:string;
    widget?:WidgetTarget;
    layer?:Layer;
    context?:()=>WidgetContext|undefined;
    presets?:boolean;
    returnTo?:()=>HTMLElement|null;
};

export function currentTitleKind(plugin:LibraryPlugin):TitleKind {
    const file=plugin.app.workspace.getActiveFile?.();
    const kind=file && interactivePageKind(plugin,file);
    return kind && titleKind(kind) ? kind : 'movie';
}
