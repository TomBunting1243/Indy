export function articleURL(title: string): string {
    return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /gu, '_')).replace(/[!'()*]/gu, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}
/** Only English article identities, never searches, namespaces, credentials or a different host. */
export function articleIdentity(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const raw = value.trim().replace(/^\[[^\]]*\]\((https:\/\/[^)]+)\)$/u, '$1');
    try {
        const url = new URL(raw);
        if (url.protocol !== 'https:' || url.hostname !== 'en.wikipedia.org' || url.port || url.username || url.password || url.search || !url.pathname.startsWith('/wiki/')) return null;
        const title = decodeURIComponent(url.pathname.slice(6)).replace(/_/gu, ' ').trim();
        return title && !/[:|<>{}[\]\p{Cc}]/u.test(title) ? title : null;
    } catch {return null;}
}
export function linkedArticle(fm: Record<string, unknown>): string | null {
    for (const key of ['Wikipedia', 'Wikipedia URL', 'wikipedia_url', 'wikipedia']) {const title = articleIdentity(fm[key]); if (title) return title;}
    return null;
}

export function articleFromLinks(fm: Record<string, unknown>, body: string): string | null {
    const saved = linkedArticle(fm);
    if (saved) return saved;
    const text = body.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '');
    for (const match of text.matchAll(/https:\/\/en\.wikipedia\.org\/wiki\/[^\s<>\]]+/gu)) {
        // A Markdown link's final parenthesis isn't part of the URL; balanced title parentheses are.
        let url = match[0];
        while (url.endsWith(')') && (url.match(/\)/gu)?.length ?? 0) > (url.match(/\(/gu)?.length ?? 0)) url = url.slice(0, -1);
        const title = articleIdentity(url); if (title) return title;
    }
    return null;
}
