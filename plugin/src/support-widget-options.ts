import type {WidgetSpec} from './widget-settings';

const show = (id: string, label: string) => ({id, label, default: true});
const limit = (label: string, values: string[], id = 'limit') => ({
    id, label, default: values[values.length - 1], choices: Object.fromEntries(values.map(value => [value, value]))
});

export const supportWidgets: WidgetSpec[] = [
    {id: 'playlist-header', label: 'Playlist header', kinds: ['playlist'], options: [show('remaining', 'Show time remaining')]},
    {id: 'playlist-members', label: 'Playlist members', kinds: ['playlist'], options: [show('year', 'Show year'), show('runtime', 'Show runtime')]},
    {id: 'person-profile', label: 'Person profile', kinds: ['library'], options: [show('description', 'Show description or Known For')]},
    {id: 'person-shelf', label: 'In your library', kinds: ['library'], options: [limit('Related titles before expansion on a person’s page', ['8', '16', '40'])]},
    {id: 'theater-header', label: 'Theater header', kinds: ['library'], options: [show('address', 'Show street address and map link')]},
    {id: 'theater-visits', label: 'Seen here', kinds: ['library'], options: [show('date', 'Show latest visit date')]},
    {id: 'now', label: 'Now sidebar', kinds: ['library'], options: [limit('Titles in Up next', ['3', '5'], 'queue'), show('step', 'Show next step')]},
    {id: 'recent-changes', label: 'Recent changes in Now', kinds: ['library'], options: [limit('Changes before See all', ['1', '3'])]},
    {id: 'reviews', label: 'Reviews', kinds: ['library'], options: [show('grade', 'Show grade'), show('date', 'Show date')]},
    {id: 'highlights', label: 'Highlights collection', kinds: ['library'], options: [limit('Highlights per year before expansion', ['5', '10', '20'])]}
];
