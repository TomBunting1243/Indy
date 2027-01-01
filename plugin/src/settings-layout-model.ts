/** The stored layout and visible shortcut catalogue contain no runtime/UI dependencies. */
export type PageKind = "movie" | "tv-show" | "tv-season" | "tv-episode" | "book" | "game" | "article" | "podcast" | "podcast-show" | "youtube-channel" | "podcast-episode" | "youtube-video" | "playlist";
export type Block = { id: string; on: boolean };

/** Every section a page can have. `widget` sections are interactive; the rest are your Markdown. */
export const BLOCKS: Record<string, { label: string; widget: boolean }> = {
    nav: { label: "Episode navigation", widget: true },
    hero: { label: "Hero", widget: true },
    "quick-note": { label: "Quick note", widget: false },
    notes: { label: "Notes", widget: false },
    review: { label: "Review", widget: false },
    "series-review": { label: "Series review", widget: false },
    "season-review": { label: "Season review", widget: false },
    seasons: { label: "Seasons", widget: true },
    episodes: { label: "Episodes", widget: true },
    playthroughs: { label: "Playthroughs", widget: false },
    "episodes-played": { label: "Episodes played", widget: true },
    transcript: { label: "Transcript", widget: false },
    members: { label: "Playlist members", widget: true },
    plex: { label: "Plex", widget: true },
    details: { label: "Details", widget: false },
    summary: { label: "Summary", widget: false },
    "box-office": { label: "Box office", widget: false },
    screenshots: { label: "Screenshots", widget: false },
    credits: { label: "Credits", widget: false },
    connections: { label: "Connections", widget: true },
    marginalia: { label: "Marginalia", widget: true },
    highlights: { label: "Highlights", widget: false },
    "full-document": { label: "Full document", widget: false },
    supporting: { label: "Supporting material and dossier", widget: false }
};

const order = (...ids: string[]): Block[] => ids.map((id) => ({ id, on: true }));
export const DEFAULT_LAYOUTS: Record<PageKind, Block[]> = {
    movie: order("hero", "quick-note", "notes", "review", "plex", "details", "connections", "box-office", "credits", "marginalia", "supporting"),
    "tv-show": order("hero", "quick-note", "series-review", "seasons", "plex", "connections", "credits", "marginalia", "supporting"),
    "tv-season": order("hero", "quick-note", "season-review", "episodes", "plex", "marginalia", "supporting"),
    "tv-episode": order("nav", "hero", "review", "plex", "summary", "credits", "marginalia"),
    book: order("hero", "quick-note", "notes", "details", "connections", "marginalia", "highlights", "supporting"),
    game: order("hero", "quick-note", "notes", "playthroughs", "review", "details", "screenshots", "connections", "credits", "marginalia", "supporting"),
    article: order("hero", "notes", "summary", "marginalia", "highlights", "full-document"),
    podcast: order("hero", "notes", "marginalia"),
    "podcast-show": order("hero", "quick-note", "review", "notes", "episodes-played", "marginalia"),
    "youtube-channel": order("hero", "quick-note", "review", "notes", "episodes-played", "marginalia"),
    "podcast-episode": order("hero", "quick-note", "review", "notes", "transcript", "marginalia"),
    "youtube-video": order("hero", "quick-note", "review", "notes", "transcript", "marginalia"),
    playlist: order("hero", "members", "marginalia")
};
export const KIND_LABELS: Record<PageKind, string> = { movie: "Movie", "tv-show": "Show", "tv-season": "Season", "tv-episode": "Episode", book: "Book", game: "Game", article: "Article", podcast: "Podcast", "podcast-show": "Podcast show", "youtube-channel": "YouTube channel", "podcast-episode": "Podcast episode", "youtube-video": "YouTube video", playlist: "Playlist" };

export const TITLE_KINDS = ['movie', 'tv-show', 'tv-season', 'tv-episode', 'book', 'game'] as const;
export type TitleKind = typeof TITLE_KINDS[number];
/** The persisted lists also contain controls, retired widgets and future or cross-kind IDs.
 * Only these sections can have their own native heading. Keep the actual spelling for the jump. */
export function titleShortcuts(kind: PageKind, blocks: readonly Block[]) {
    if (!TITLE_KINDS.some(value => value === kind)) return [];
    const allowed = new Set(DEFAULT_LAYOUTS[kind].map(block => block.id));
    return blocks.flatMap(({id, on}) => {
        if (!allowed.delete(id) || !on || id === 'hero' || id === 'nav' || id === 'plex') return [];
        const label = id === 'supporting' ? 'Supporting material' : id === 'marginalia' ? 'Readwise' : BLOCKS[id].label;
        return [{id, label}];
    });
}
