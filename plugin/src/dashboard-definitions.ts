import type {HubAction} from './native-hub-actions';
import type {Medium} from './media-lens-schemas';
import {MEDIA_NOUNS} from './dashboard-media-core';
import {LEGACY_MEDIA_FOLDERS} from './media-folders';
import {NAVIGATION, type StatusDef} from './dashboard-navigation';

export type {StatusDef} from './dashboard-navigation';
export interface BaseField {positive?: boolean; prop?: string; expr?: string; kind: 'enum' | 'text' | 'decade' | 'number' | 'bool' | 'flag';}
export interface MediaDef {
    key: Medium; label: string; noun: [string, string]; icon: string; folder: string; sheet: string; hubNote: string;
    facets: string[]; flags: string[]; statuses: StatusDef[];
    addTemplate: string; statusAddCommands?: Record<string, {id: string}>;
    create: Array<[label: string, command: HubAction, icon: string]>; sync: Array<[label: string, command: HubAction, icon: string]>;
    base: {scope: string[]; fields: Record<string, BaseField>; order: string[]; sorts: Record<string, [string, string]>};
}

function dashboard(key: Medium, details: Omit<MediaDef, 'key' | 'label' | 'noun' | 'icon' | 'folder' | 'hubNote' | 'statuses'>): MediaDef {
    const {label, icon, hubNote, statuses} = NAVIGATION[key];
    const {sheet, facets, flags, ...actions} = details;
    return {key, label, noun: MEDIA_NOUNS[key], icon, folder: LEGACY_MEDIA_FOLDERS[key], sheet, hubNote, facets, flags, statuses, ...actions};
}

export const WATCHED_EXPR = 'Status == "Completed"';
export const MEDIA: Record<Medium, MediaDef> = {
    movie: dashboard('movie', {
        sheet: 'movie-add:local',
        facets: ['status', 'genre', 'decade', 'director', 'grade', 'playlist'], flags: ['favorite', 'watched', 'oscar'],
        addTemplate: 'Resources/Templates/Lens Preview/Lens - Add Media.md',
        statusAddCommands: {
            Queue: {id: 'add-movie-to-queue'}, Backlog: {id: 'add-movie-to-backlog'},
            Index: {id: 'add-movie-to-index'}, Completed: {id: 'add-movie-to-completed'},
        },
        create: [['New person', 'person', 'user-plus'], ['New playlist', 'playlist', 'list-plus']],
        sync: [['Sync release dates', 'lifecycle', 'calendar-sync']],
        base: {
            scope: ['file.folder == "Library/Movies"', 'note.tmdb_id != null'],
            fields: {
                status: {prop: 'Status', kind: 'enum'}, genre: {prop: 'Genres', kind: 'text'}, director: {prop: 'Director', kind: 'text'},
                cast: {prop: 'Starring', kind: 'text'}, decade: {prop: 'Year', kind: 'decade'}, year: {prop: 'Year', kind: 'number'},
                grade: {prop: 'Rating', kind: 'enum'}, playlist: {prop: 'Playlists', kind: 'text'}, download: {prop: 'download_status', kind: 'enum'},
                favorite: {prop: 'Favorite', kind: 'bool'},
                watched: {expr: WATCHED_EXPR, kind: 'flag'},
            },
            order: ['file.name', 'Year', 'Director', 'Rating', 'Status'],
            sorts: {'': ['file.ctime', 'DESC'], title: ['file.name', 'ASC'], year: ['Year', 'DESC'], grade: ['Rating', 'ASC'], rt: ['Rotten Tomatoes', 'DESC'], runtime: ['Runtime', 'ASC']},
        },
    }),
    tv: dashboard('tv', {
        sheet: 'tv-add:local',
        facets: ['status', 'genre', 'network', 'decade', 'airing', 'grade', 'playlist'], flags: ['favorite'],
        addTemplate: 'Resources/Templates/Lens Preview/Lens - Add TV.md',
        create: [['New playlist', 'playlist', 'list-plus']],
        sync: [['Sync release dates', 'lifecycle', 'calendar-sync']],
        base: {
            scope: ['file.inFolder("Library/TV")', 'note.Series == true', 'note.Season == null'],
            fields: {
                status: {prop: 'Status', kind: 'enum'}, genre: {prop: 'Genres', kind: 'text'}, network: {prop: 'Network', kind: 'text'},
                creator: {prop: 'Created By', kind: 'text'}, airing: {prop: 'Airing Status', kind: 'enum'}, seasons: {prop: 'Total Seasons', kind: 'number'},
                grade: {prop: 'Rating', kind: 'enum'}, favorite: {prop: 'Favorite', kind: 'bool'},
            },
            order: ['file.name', 'Network', 'Status'],
            sorts: {'': ['file.ctime', 'DESC'], title: ['file.name', 'ASC'], seasons: ['Total Seasons', 'DESC']},
        },
    }),
    book: dashboard('book', {
        sheet: 'book-add:local',
        facets: ['status', 'author', 'genre', 'decade', 'playlist'], flags: ['favorite', 'started', 'reviewed', 'highlights'],
        addTemplate: 'Resources/Templates/Lens Preview/Lens - Add Book.md',
        create: [['New playlist', 'playlist', 'list-plus']],
        sync: [],
        base: {
            scope: ['file.inFolder("Library/Books")', 'note.Type == "book"'],
            fields: {
                status: {prop: 'Status', kind: 'enum'}, author: {prop: 'Author', kind: 'text'}, genre: {prop: 'Genres', kind: 'text'},
                decade: {prop: 'Publish Year', kind: 'decade'}, year: {prop: 'Publish Year', kind: 'number'}, pages: {prop: 'Pages', kind: 'number'},
                playlist: {prop: 'Playlists', kind: 'text'}, favorite: {prop: 'Favorite', kind: 'bool'}, reviewed: {prop: 'Reviewed', kind: 'bool'},
                highlights: {expr: 'note["Readwise Sync Status"] == "mapped"', kind: 'flag'},
            },
            order: ['file.name', 'Author', 'Publish Year', 'Status', 'Progress'],
            sorts: {'': ['file.ctime', 'DESC'], title: ['file.name', 'ASC'], author: ['Author', 'ASC'], year: ['Publish Year', 'DESC'], pages: ['Pages', 'ASC']},
        },
    }),
    game: dashboard('game', {
        sheet: 'game-add:local',
        facets: ['status', 'platform', 'genre', 'franchise', 'decade', 'mode', 'playlist'], flags: ['favorite', 'started', 'steam'],
        addTemplate: 'Resources/Templates/Lens Preview/Lens - Add Game.md',
        create: [['New playlist', 'playlist', 'list-plus']],
        sync: [['Sync release dates', 'lifecycle', 'calendar-sync']],
        base: {
            scope: ['file.folder == "Library/Video Games"'],
            fields: {
                status: {prop: 'Status', kind: 'enum'}, platform: {prop: 'Platforms', kind: 'text'}, genre: {prop: 'Genres', kind: 'text'},
                mode: {prop: 'Game Modes', kind: 'text'}, franchise: {prop: 'Franchise', kind: 'text'}, developer: {prop: 'Developer', kind: 'text'},
                decade: {prop: 'Release Year', kind: 'decade'}, year: {prop: 'Release Year', kind: 'number'}, rating: {prop: 'IGDB Rating', kind: 'number'},
                length: {prop: 'HLTB Main', kind: 'number', positive: true}, metacritic: {prop: 'Metacritic Rating', kind: 'number'}, favorite: {prop: 'Favorite', kind: 'bool'},
            },
            order: ['file.name', 'Release Year', 'Primary Platform', 'Status', 'Rating'],
            sorts: {'': ['file.ctime', 'DESC'], title: ['file.name', 'ASC'], year: ['Release Year', 'DESC'], rating: ['IGDB Rating', 'DESC'], length: ['HLTB Main', 'ASC']},
        },
    }),
};
