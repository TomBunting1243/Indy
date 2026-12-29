import type {WidgetOption, WidgetSpec} from './widget-settings';

const toggle = (id: string, label: string): WidgetOption => ({id, label, default: true});
const count = (id: string, label: string, value: number, ...sizes: number[]): WidgetOption => ({
    id, label, default: String(value), choices: Object.fromEntries(sizes.map(n => [n, String(n)])),
});
const cards = count('limit', 'Cards before expansion', 16, 4, 8, 16);
const grade = toggle('grade', 'Show grades');
const library = (id: string, label: string, ...options: WidgetOption[]): WidgetSpec => ({id, label, kinds:['library'], options});
const collections = ['movie', 'tv-show', 'book', 'game'] as const;
const hub = (id: string, label: string, ...options: WidgetOption[]): WidgetSpec => ({id, label, kinds:collections, options});

export const homeSections = [
    library('home', 'Home', toggle('total', 'Show total titles'), toggle('add', 'Show Add'), toggle('log', 'Show Log'),
        {id:'first', label:'First collection', default:'movie', choices:{movie:'Movies',tv:'TV shows',book:'Books',game:'Games'}}),
    library('continue', 'Continue', cards, toggle('progress', 'Show progress bars'), toggle('movies', 'Include queued movies')),
    library('followed-playlists', 'Followed playlists', toggle('progress', 'Show progress bars'), toggle('next', 'Show the next title')),
    library('new-episodes', 'New episodes', count('limit', 'Shows before expansion', 5, 3, 5, 10), toggle('date', 'Show air dates')),
    library('highlighted-lately', 'Highlighted lately', count('limit', 'Books before expansion', 5, 3, 5), toggle('date', 'Show highlight age')),
    library('recently-added', 'Recently added', cards, toggle('date', 'Show date added')),
    library('coming-up', 'Coming up', count('days', 'Days ahead', 30, 7, 14, 30), count('limit', 'Titles before expansion', 8, 4, 8, 16)),
    library('this-year', 'This year', toggle('compare', 'Compare with last year'), toggle('hours', 'Show hours of film')),
    library('last-twelve-months', 'Last twelve months', toggle('legend', 'Show chart key')),
    library('past-years', 'This month in past years', {id:'limit', label:'Cards before expansion', default:'all', choices:{4:'4',8:'8',all:'All'}}),
    library('recently-finished', 'Recently finished', count('limit', 'Recent titles', 8, 4, 8, 16), grade),
];
export const hubSections = [
    hub('hub-overview', 'Collection overview', toggle('total', 'Show total titles')),
    hub('hub-counts', 'Section counts', toggle('empty', 'Show empty sections')),
    hub('hub-waiting', 'Waiting on you', {id:'limit', label:'Reasons before expansion', default:'all', choices:{1:'1',all:'All'}}),
    hub('hub-shelf', 'Active shelf and Up next', cards, toggle('details', 'Show secondary details')),
    {id:'hub-progress',label:'Shelf progress',kinds:['tv-show','book'],options:[toggle('bar', 'Show progress bars')]},
    {id:'hub-lengths',label:'Backlog by length',kinds:['game'],options:[toggle('empty', 'Show empty time ranges')]},
] satisfies WidgetSpec[];
export const annualSections = [
    library('annual', 'Annual page', toggle('upcoming', 'Show upcoming count'), toggle('collections', 'Show collection shortcuts')),
];
export const recapSections = [
    library('recap', 'Year recap', {id:'order', label:'First section', default:'winners', choices:{winners:'Your number ones',month:'Busiest month'}},
        toggle('featured', 'Show number one titles')),
    library('recap-winners', 'Your number ones', toggle('medium', 'Show collection names')),
    library('busiest-month', 'Busiest month', toggle('titles', 'Show finished titles')),
    library('recap-first-last', 'First and last finishes', grade),
    library('recap-quotation', 'Your line', toggle('show', 'Show the quotation card')),
];
export const homeWidgets: WidgetSpec[] = [...homeSections, ...hubSections, ...annualSections, ...recapSections];
