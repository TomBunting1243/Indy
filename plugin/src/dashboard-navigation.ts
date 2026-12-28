import type {Medium} from './media-lens-schemas';

export interface StatusDef {status: string; label: string; heading: string; tone: string;}
interface NavigationDef {key: Medium; label: string; icon: string; hubNote: string; statuses: StatusDef[];}

function status(status: string, tone: string, label = status): StatusDef {
    return {status, label, heading: label, tone};
}

// Keep navigation synchronous without loading the dashboard's search and export settings.
function navigation(key: Medium, label: string, icon: string, hubNote: string, active?: StatusDef): NavigationDef {
    const statuses = active ? [active] : [];
    statuses.push(status('Queue', 'blue'), status('Backlog', 'orange'));
    if (key === 'book' || key === 'game') statuses.push(status('Wishlist', 'orange'));
    statuses.push(status('Index', 'purple'), status('Completed', 'green', key === 'movie' ? 'Watched' : 'Finished'));
    return {key, label, icon, hubNote, statuses};
}

export const NAVIGATION: Record<Medium, NavigationDef> = {
    movie: navigation('movie', 'Movies', 'film', 'Library/Movies/Movies.md'),
    tv: navigation('tv', 'TV', 'tv', 'Library/TV/TV.md', status('Watching', 'green')),
    book: navigation('book', 'Books', 'book-open', 'Library/Books/Books.md', status('Reading', 'green')),
    game: navigation('game', 'Games', 'gamepad-2', 'Library/Video Games/Video Games.md', status('In Progress', 'green', 'Playing')),
};
