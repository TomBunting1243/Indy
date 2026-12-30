import type {WidgetOption, WidgetSpec} from './widget-settings';

const titles = ['movie','book','game','tv-show','tv-season','tv-episode'] as const;
const multiple = ['movie','tv-show','tv-season'] as const;
const screen = [...multiple,'tv-episode'] as const;
const flag = (id:string,label:string,value=true):WidgetOption => ({id,label,default:value});
const choice = (id:string,label:string,choices:Record<string,string>,value='auto'):WidgetOption => ({id,label,choices,default:value});
const excerpt = () => choice('excerpt','Initial length',{all:'Full text','120':'120 characters','300':'300 characters'},'all');

export const titleWidgets:WidgetSpec[] = [
    {id:'header',label:'Header and navigation',kinds:titles,options:[
        flag('cover','Cover'), flag('banner','Banner'), flag('crumbs','Breadcrumbs'), flag('facts','Secondary facts'),
        flag('reverse','Reverse secondary facts',false)
    ]},
    {id:'header-actions',label:'Header actions',kinds:titles,options:[
        flag('primary','Show primary action outside More'), flag('reverse','Reverse shortcut order',false)
    ]},
    {id:'title-badges',label:'Status, grade and favourite',kinds:titles,options:[
        flag('grade-label','Include the word Grade with a rating',false), flag('heart','Keep the favourite button in the header')
    ]},
    {id:'header-links',label:'Header links',kinds:titles,description:'Choose sites and icons in Header links.',options:[
        flag('alphabetical','List available sites alphabetically',false)
    ]},
    {id:'quick-note',label:'Quick note',kinds:titles,options:[excerpt(),flag('shortcut','Keep the Quick note shortcut outside More')]},
    {id:'summary',label:'Summary and season overview',kinds:titles,options:[
        {...choice('length','Long summaries',{auto:'Automatic',full:'Start expanded',short:'Short preview'}),description:'For summaries over 250 characters. The preview depends on the note layout.'}
    ]},
    {id:'review',label:'Review',kinds:titles,options:[flag('grade','Grade beside the review')]},
    {id:'viewing-notes',label:'Movie viewing notes',kinds:['movie'],options:[excerpt()]},
    {id:'details',label:'Details',kinds:titles,description:'Choose existing facts in Properties.',options:[
        flag('first','Put selected properties first',false),flag('keys','Use note keys for added properties',false)
    ]},
    {id:'credits',label:'Credits',kinds:screen,options:[
        flag('roles','Cast roles'),choice('names','Cast before expansion',{auto:'Automatic','3':'3 names','5':'5 names','10':'10 names',all:'All names'})
    ]},
    {id:'game-credits',label:'Game credits',kinds:['game'],options:[
        flag('roles','Repeat developer and publisher roles under each heading'),
        choice('limit','Other games before expansion',{auto:'Automatic','3':'3 games','5':'5 games','10':'10 games'})
    ]},
    {id:'linked-facts',label:'Linked facts, Genres and Awards',kinds:['movie'],options:[
        flag('genres','Show available genre lookups'), flag('search','Find titles with matching header facts'),
        flag('award-icons','Icons beside award results')
    ]},
    {id:'history',label:'History',kinds:screen,options:[
        flag('grade','Show grade'), {...flag('reverse','Reverse the usual order',false),kinds:multiple},
        {...choice('rows','Rows before expansion',{all:'All rows','3':'3 rows','5':'5 rows','10':'10 rows'},'all'),kinds:multiple}
    ]},
    {id:'artwork',label:'Artwork, Stills and Screenshots',kinds:['movie','book','game','tv-show','tv-season'],options:[
        choice('size','Image chooser thumbnails',{auto:'Automatic',small:'Small',large:'Large'})
    ]}
];
