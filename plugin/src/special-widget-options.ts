import type {WidgetOption, WidgetSpec} from './widget-settings';

const flag = (id: string, label: string, value = true): WidgetOption => ({id, label, default: value});
const choice = (id: string, label: string, choices: Record<string, string>, value: string): WidgetOption =>
    ({id, label, choices, default: value});

export const specialWidgets: WidgetSpec[] = [
    {id: 'reading-log', label: 'Reading log', kinds: ['book'], description: 'The reading summary leaves your Markdown log in place.', options: [
        flag('date', 'Date'), flag('grade', 'Grade'), flag('progress', 'Include logged pages', false),
        flag('newest', 'Newest first'), choice('rows', 'Rows before expansion', {'3':'3 rows','5':'5 rows',all:'All rows'}, 'all')
    ]},
    {id: 'book-highlights', label: 'Highlights in a note', kinds: ['book'], options: [
        flag('location', 'Location'), flag('source', 'View highlight link'), flag('notes', 'Expand annotations'),
        flag('reverse', 'Reverse passage order in grouped Highlights', false),
        choice('excerpt', 'Passage length', {'120':'120 characters','300':'300 characters',all:'Full passage'}, 'all')
    ]},
    {id: 'highlight-actions', label: 'Highlight actions and statistics', kinds: ['book'], options: [
        choice('style', 'Make a note and Open note', {auto:'Automatic', text:'Text', icon:'Icon'}, 'auto'),
        flag('below', 'Place actions below grouped passages', false), flag('stats', 'Reading statistics')
    ]},
    {id: 'game-progress', label: 'Game progress', kinds: ['game'], options: [
        flag('platform','Include played platform', false), flag('hours','Hours played'), flag('completion','Completion percentage'),
        flag('run','Current playthrough'), flag('last','Last session')
    ]},
    {id: 'playthroughs', label: 'Playthroughs and journal', kinds: ['game'], options: [
        flag('stats','Playthrough totals'), flag('gap','Days between playthroughs'), flag('dates','Format recorded dates'),
        flag('detail','Run and hours in journal captions'),
        choice('recent','Recent session summary', {'0':'Off','3':'3 sessions','5':'5 sessions'}, '0'), flag('jump','Jump to unique session headings')
    ]},
    {id: 'tv-seasons', label: 'Seasons', kinds: ['tv-show'], options: [
        choice('layout','Season cards',{auto:'Automatic', list:'List', grid:'Grid'},'auto'), flag('art','Season artwork'),
        flag('count','Episode count'), flag('progress','Watch progress'), flag('next','Show the next episode',false)
    ]},
    {id: 'tv-episodes', label: 'Episodes', kinds: ['tv-season'], options: [
        flag('art','Thumbnail'), flag('runtime','Runtime'), flag('date','Air date'), flag('watched','Watched indicator'),
        flag('menu','Move row actions to More', false)
    ]},
    {id: 'in-season', label: 'In this season', kinds: ['tv-episode'], options: [
        flag('previous','Previous episodes'), flag('next','Next episodes'), flag('names','Episode names'),
        choice('count','Episodes on each side', {'1':'1 episode','2':'2 episodes','3':'3 episodes'},'1')
    ]},
    {id: 'air-dates', label: 'Air dates and calendar', kinds: ['tv-show','tv-season','tv-episode'], options: [
        choice('style','Date style',{auto:'Automatic',local:'Local date',iso:'Year-month-day'},'auto'),
        choice('range','Episodes',{all:'All',past:'Aired through today',future:'Upcoming'},'all'), flag('compact','Compact rows',false)
    ]},
    {id: 'episode-review', label: 'Episode review', kinds: ['tv-episode'], options: [
        flag('grade','Grade on episode rows'), flag('favorite','Favourite on episode rows'),
        choice('excerpt','Review length',{auto:'Automatic','100':'100 characters','250':'250 characters'},'auto'),
        choice('edit','Review shortcut',{auto:'Automatic', icon:'Icon', text:'Text'},'auto')
    ]}
];
