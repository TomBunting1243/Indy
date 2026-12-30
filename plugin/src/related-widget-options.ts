import type {WidgetSpec} from './widget-settings';

const titles = ['movie', 'tv-show', 'book', 'game'] as const;
export const relatedWidgets: WidgetSpec[] = [
    {id: 'connections', label: 'Connections', kinds: titles,
        description: 'Switch between Cards and Table on the shelf. That choice stays on this device. Pins keep their order.',
        options: [
            {id: 'groups', label: 'Automatic groups', default: 'all', choices: {all: 'All groups', year: 'Same year only', other: 'All except same year', none: 'Pinned titles only'}},
            {id: 'sort', label: 'Initial order of suggestions', default: 'grades', choices: {grades: 'Your grades first', count: 'Highest count first', newest: 'Newest first', title: 'Title'}},
            {id: 'cards', label: 'Cards per group before See all', default: '24', choices: {'6': '6', '12': '12', '24': '24'}},
            {id: 'rows', label: 'Table rows before See all', default: '5', choices: {'5': '5', '10': '10', '20': '20', all: 'All rows'}},
            {id: 'year', label: 'Year column', default: true},
            {id: 'status', label: 'Status column on wider screens', default: true},
            {id: 'grade', label: 'Grade column', default: true},
            {id: 'count', label: 'Views, reads or attempts column', default: true}
        ]},
    {id: 'more-like-this', label: 'More like this', kinds: ['movie', 'tv-show', 'game'],
        description: 'Only for titles you’ve finished and graded B or higher with a recommendation source.',
        options: [
            {id: 'enabled', label: 'Show recommendations', default: true, description: 'Turn off to stop new recommendation requests.'},
            {id: 'limit', label: 'Maximum titles', default: '12', choices: {'6': '6', '9': '9', '12': '12'}},
            {id: 'year', label: 'Year under each title', default: true},
            {id: 'badges', label: 'Collection badges', default: true},
            {id: 'hide', label: 'Where to find Hide', default: 'both', choices: {both: 'More and card menus', more: 'More menu only'}}
        ]},
    {id: 'wikipedia', label: 'Wikipedia', kinds: titles, description: 'Leaves saved sections and header links alone.',
        options: [
            {id: 'mode', label: 'Reference row', default: 'article', choices: {article: 'Expandable article', link: 'Link only when known', off: 'Off'}},
            {id: 'label', label: 'Source label', default: 'from', choices: {from: 'From Wikipedia', short: 'Wikipedia'}},
            {id: 'excerpt', label: 'Paragraphs before Show all', default: 'auto', choices: {auto: '2 or 3 to fit the screen', '1': '1', '4': '4', all: 'All paragraphs'}}
        ]},
    {id: 'media-chart', label: 'Media chart', kinds: ['movie', 'game'], description: 'Box office and game sales. Figures stay in the note.',
        options: [
            {id: 'series', label: 'Initial series', default: 'all', choices: {all: 'All series', first: 'First available series'}},
            {id: 'totals', label: 'Show totals above the graph', default: true},
            {id: 'dates', label: 'Date labels', default: 'auto', choices: {auto: 'Fit the graph', ends: 'Start and end only'}},
            {id: 'details', label: 'Show values under the pointer', default: true}
        ]}
];
