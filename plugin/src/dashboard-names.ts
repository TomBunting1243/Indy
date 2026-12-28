

export type DashboardView = 'media-hub' | 'media-lens' | 'media-library-lens' | 'library-home' | 'library-year' | 'library-wrap' | 'library-reviews' | 'library-highlights';
const VIEWS = new Set<string>(['media-hub', 'media-lens', 'media-library-lens', 'library-home', 'library-year', 'library-wrap', 'library-reviews', 'library-highlights']);
/** "media-hub", "Resources/Views/media-hub" (and its view.js) → "media-hub"; anything else → null. */
export function dashboardViewName(view: string): DashboardView | null {
    const name = view.trim().replace(/^Resources\/Views\//u, '').replace(/\/view\.js$/u, '').replace(/\/+$/u, '');
    if (name === 'library-margins' || name === 'library-highlights') return view.includes('//') ? null : 'library-highlights';
    return VIEWS.has(name) ? name as DashboardView : null;
}
export function isDashboardView(view: string): boolean { return dashboardViewName(view) !== null; }

/** Only Highlights aliases may cross the fence processor's bare-name boundary. */
export function parseLibraryDirective(source: string): RegExpExecArray | null {
    const match = /^view\s+(\S+)(?:\s+([\s\S]+))?$/u.exec(source.trim());
    if (match && dashboardViewName(match[1]) === 'library-highlights') match[1] = 'library-highlights';
    return match;
}
