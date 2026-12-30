import type {WidgetOption, WidgetSpec} from './widget-settings';

const show = (id:string,label:string,value=true):WidgetOption=>({id,label,default:value});
const choose = (id:string,label:string,choices:Record<string,string>):WidgetOption=>({id,label,choices,default:'auto'});
const widget = (id:string,label:string,options:WidgetOption[],description?:string):WidgetSpec=>({id,label,kinds:['library'],options,description});
const year=show('year','Show year'), status=show('status','Show status'), grade=show('grade','Show grade');
const art=show('art','Show cover'), details=show('details','Show secondary facts'), rank=show('rank','Show rank');
const base=(id:string,name:string,options:WidgetOption[],native:string)=>widget('library-'+id,'Library '+name,options,
    'Edit this view in Bases for '+native+'. Explicit view options take priority.');
export const discoveryWidgets:WidgetSpec[]=[
    widget('search-results','Search results and title cards',[art,year,status,show('grade','Show grade in Collection Search'),show('creator','Show creator')]),
    widget('collection-search','Collection Search',[
        choose('layout','Initial layout',{auto:'Grid on desktop, list on phone',grid:'Grid',list:'List'}),
        choose('group','Initial grouping',{auto:'No grouping',status:'Status'}),
        show('facets','Show filter shortcuts'),{...show('preview','Preview on desktop'),desktopOnly:true},
    ],'Your saved layout and grouping on this device take priority.'),
    widget('saved-search','Saved search embed',[
        choose('limit','Initial results',{auto:'12 results','3':'3 results','5':'5 results','10':'10 results','20':'20 results'}),
        choose('layout','Layout',{auto:'Posters',list:'List'}),choose('sort','Order',{auto:'Query order',title:'Title A–Z',year:'Newest year first'}),
        year,status,{...show('grade','Show grade on posters'),description:'Applies to Posters. List rows omit grades.'},
    ],'The options written in each embed take priority.'),
    widget('quick-actions','Quick actions',[
        {...show('compact','Use a compact status picker on desktop',false),desktopOnly:true},
        show('fields','Expand Quick note and playlists'),
        choose('order','Show first',{auto:'Quick note',playlists:'Playlists'}),
    ],'Applies the next time you open Quick actions. Edits still save immediately.'),
    widget('link-suggestions','Link cards and suggestions',[art,year,show('status','Show status on cards and suggestions'),show('creator','Show creator in suggestions',false),show('grade','Show grade in suggestions',false),
        show('preview','Allow Page preview on Library cards')],'For dots beside links, go to Settings → Library → Media pages → Link status dots in Live Preview. Obsidian controls the Page preview modifier.'),
    base('posters','posters',[choose('size','Cover size',{auto:'Standard',small:'Smaller',large:'Larger'}),details],
        'badge, detail property, progress, favourite and downloaded games first'),
    base('up-next','up next',[rank,details,choose('move','Move handle',{auto:'At end',start:'At start'})],'read-only playlist order'),
    base('timeline','watch timeline',[year,grade,show('log','Show eligible monthly log shortcut')],'activity date fields and grouping'),
    base('chart','chart',[show('legend','Expand legend'),show('values','Show values in unsplit legend')],'chart type, measure, grouping, split and date bucket'),
    base('year-ranking','best of the year',[rank,details,show('unranked','Expand unranked titles')],'ranking presentation'),
    base('year-calendar','upcoming releases',[choose('layout','Layout',{auto:'Calendar and agenda',agenda:'Agenda only'}),details,status,
        show('weekday','Show weekday')],'release date property'),
];
