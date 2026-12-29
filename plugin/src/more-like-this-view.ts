import {mountCustomize} from './widget-actions';
import {button as kitButton} from './kit/button';
import {recommendationsOn} from './related-widget-runtime';
import {widgetChoice, widgetEnabled} from './widget-settings';
import {collectionPosterSignals, watchMediaLabels} from './movie-status-display';
import {motionClass} from './motion-runtime';
import {Menu, Notice, setIcon, type App, type TFile} from 'obsidian';
import type {MediaRow} from './library-index';
import type {HiddenStore} from './hidden-store';
import type {Providers} from './providers';
import {mergeLikes, titlesBack, type LikeItem, type LikeMedium, type LikeSource} from './more-like-this';
import {paintPosterSignals} from './poster-signals';
import {undoToast} from './undo-toast';

export interface AddRecommendation {
    medium: LikeMedium;
    provider: 'tmdb' | 'igdb';
    id: number;
    current(): boolean;
}

export interface MoreLikeDeps {
    app: App;
    kindOf(file: TFile): string;
    providers: Pick<Providers, 'tmdb' | 'igdb'>;
    rows(medium: LikeMedium): readonly MediaRow[];
    hidden: HiddenStore;
    cover(file: TFile): string;
    openAdd(medium: LikeMedium, title: string, recommendation: AddRecommendation): Promise<void>;
    retained?: {held: boolean};
    session: {sources: Map<string, LikeSource[]>; pending: Map<string, Promise<LikeSource[]>>; empty: Set<string>; painted: Set<string>};
}

// Recent changes can outlive the shelf. Retain the note identity without its DOM or menu.
function sourceGuard(app: App, kindOf: MoreLikeDeps['kindOf'], file: TFile, kind: string, field: string, id: number) {
    const path = file.path;
    return () => {
        if (file.path !== path || app.vault.getFileByPath(path) !== file || kindOf(file) !== kind ||
            Number(app.metadataCache.getFileCache(file)?.frontmatter?.[field]) !== id) {
            throw new Error('Library: newer changes prevent Undo');
        }
    };
}

export function mountMoreLikeThis(host: HTMLElement, file: TFile, deps: MoreLikeDeps): {destroy(): void} {
    const win = host.ownerDocument.defaultView!, kind = deps.kindOf(file), path = file.path;
    const enabled = () => deps.kindOf(file) === kind && recommendationsOn(deps.app, kind);
    if ((kind !== 'movie' && kind !== 'game' && kind !== 'tv-show') || !enabled()) {host.remove(); return {destroy: () => host.remove()};}
    const limit = Number(widgetChoice(deps.app, kind, 'more-like-this.limit'));
    const year = widgetEnabled(deps.app, kind, 'more-like-this.year');
    const badges = widgetEnabled(deps.app, kind, 'more-like-this.badges');
    const cards = widgetChoice(deps.app, kind, 'more-like-this.hide') === 'both';
    const medium: LikeMedium = kind === 'tv-show' ? 'tv' : kind === 'game' ? 'game' : 'movie';
    const field = medium === 'game' ? 'IGDB ID' : 'tmdb_id';
    const id = Number(deps.app.metadataCache.getFileCache(file)?.frontmatter?.[field]);
    const guard = sourceGuard(deps.app, deps.kindOf.bind(deps), file, kind, field, id);
    const identity = `${medium}:${id}`, session = deps.session, cached = session.sources.get(identity);
    let alive = true, loaded = false, sources = cached ?? [], items: LikeItem[] = [];
    const destroyers: Array<() => void> = [];
    let cardTimers: Array<() => void> = [];
    const clearCards = () => {for (const clear of cardTimers) clear(); cardTimers = [];};
    destroyers.push(clearCards);
    const destroy = () => {alive = false; for (const fn of destroyers) fn();};
    if (!Number.isSafeInteger(id) || id <= 0 || (session.empty.has(file.path) && !deps.retained) || win.navigator.onLine === false && !cached) {host.remove(); return {destroy};}
    host.addClass('library-more-like', 'library-ui', 'library-kit');
    if (deps.retained?.held && !cached) {host.addClass('is-empty'); return {destroy};}
    const row = host.createDiv({cls: 'library-more-like-heading'});
    if(kind==='movie'||kind==='tv-show'||kind==='game') destroyers.push(mountCustomize(deps.app,row,'more-like-this',kind,()=>alive&&file.path===path&&deps.kindOf(file)===kind));
    row.createDiv({cls: 'library-more-like-title', text: 'More like this', attr: {role: 'heading', 'aria-level': '2'}});
    const controls = new win.AbortController();
    destroyers.push(() => controls.abort());
    let expanded = false, shelfLeft = 0, paneTop = 0;
    const count = kitButton(row, {
        kind: 'link', label: '', signal: controls.signal,
        onClick: () => {
            if (!items.length || !row.contains(count)) return;
            const pane = host.closest<HTMLElement>('.markdown-preview-view, .cm-scroller');
            if (!expanded) {
                shelfLeft = scroller.scrollLeft;
                paneTop = pane?.scrollTop ?? 0;
            }
            expanded = !expanded;
            updateLayout();
            count.focus({preventScroll: true});
            if (!expanded) {
                scroller.scrollLeft = shelfLeft;
                if (pane) pane.scrollTop = paneTop;
            }
        }
    });
    count.addClass('library-more-like-count');
    count.hidden = true;
    const updateLayout = () => {
        host.toggleClass('is-expanded', expanded);
        count.setAttribute('aria-expanded', String(expanded));
        const label = items.length === 1 ? (expanded ? 'Show less' : 'Show details')
            : (expanded ? 'Show fewer' : `Show all ${items.length}`);
        count.querySelector<HTMLElement>('.fd-btn__label')?.setText(label);
        count.hidden = false;
    };
    const options = row.createEl('button', {cls: 'clickable-icon library-more-like-options', attr: {type: 'button'}});
    options.setAttribute('aria-disabled', 'true');
    setIcon(options, 'more-horizontal'); options.createSpan({cls: 'library-visually-hidden', text: 'More like this options'});
    const scroller = host.createDiv({cls: 'library-more-like-scroller'});
    for (let i = 0; i < limit; i++) scroller.createDiv({cls: 'library-more-like-cover is-placeholder'});
    const visible = () => {const box = host.getBoundingClientRect(); const pane = host.closest('.markdown-preview-view, .cm-scroller')?.getBoundingClientRect(); return box.bottom > Math.max(0, pane?.top ?? 0) && box.top < Math.min(win.innerHeight, pane?.bottom ?? win.innerHeight);};
    const empty = (remember: boolean) => {if (remember) session.empty.add(file.path); if (!visible() && !deps.retained?.held) host.remove(); else {if (deps.retained) deps.retained.held = true; host.addClass('is-empty');}};
    let saving = false;
    let recovery: {hidden: ReadonlySet<string>; keys: string[]} | undefined;
    const restore = kitButton(row, {
        kind: 'link', label: 'Show hidden', signal: controls.signal,
        onClick: () => {if (recovery) void change(items, recovery.hidden, undefined, recovery.keys);}
    });
    restore.addClass('library-more-like-restore');
    restore.remove();
    const change = async (offered: LikeItem[], hidden: ReadonlySet<string>, target?: LikeItem, restoreKeys?: string[]) => {
        if (saving || !alive || !host.isConnected || !host.contains(restoreKeys ? restore : scroller) ||
            items !== offered || session.sources.get(identity) !== sources) return;
        const current = deps.hidden.keys(path);
        if (current.size !== hidden.size || [...hidden].some(key => !current.has(key))) return;
        saving = true;
        restore.setAttribute('aria-disabled', 'true');
        try {
            const changes = target ? {[target.key]: true} : Object.fromEntries((restoreKeys ?? [...hidden]).map(key => [key, false]));
            const undo = await deps.hidden.update(path, changes, guard);
            undoToast(target ? `${target.title} hidden here` : restoreKeys ? 'Suggestions restored' : titlesBack(hidden.size), undo);
        } catch {new Notice('Couldn’t save that · try again');}
        finally {saving = false; restore.removeAttribute('aria-disabled');}
    };
    const menu = (event: MouseEvent, item?: LikeItem) => {
        if (!alive || !host.isConnected || !items.length || (item && !items.includes(item))) return;
        const menu = new Menu(), offered = items, hidden = deps.hidden.keys(path);
        let used = false;
        const mutate = (target?: LikeItem) => {
            if (used) return;
            used = true;
            void change(offered, hidden, target);
        };
        if (item) menu.addItem(entry => entry.setTitle('Hide here').onClick(() => {void mutate(item);}));
        else {
            for (const current of items) {
                const year = current.year ? ` (${current.year})` : '';
                menu.addItem(entry => entry.setTitle(`Hide ${current.title}${year}`).onClick(() => {void mutate(current);}));
            }
            if (hidden.size) {menu.addSeparator(); menu.addItem(entry => entry.setTitle(`Show ${hidden.size} hidden`).onClick(() => {void mutate();}));}
        }
        menu.showAtMouseEvent(event);
    };
    options.addEventListener('click', event => {if (loaded) menu(event);});
    const paint = () => {
        if (!alive || !enabled() || !loaded) return;
        const active = host.ownerDocument.activeElement;
        const focused = Array.from(scroller.children).indexOf(active!);
        const previousKey = items[focused]?.key;
        const rows = deps.rows(medium), hidden = deps.hidden.keys(path);
        items = mergeLikes(sources, medium, id, rows, hidden, limit);
        clearCards();
        scroller.empty();
        recovery = undefined;
        if (!items.length) {
            // A full shelf can hide more than twelve entries over successive visits.
            // Restore only eligible matches from this source, with no additional fetch.
            const eligible = hidden.size ? mergeLikes(sources, medium, id, rows, new Set(), sources.length) : [];
            expanded = false;
            host.removeClass('is-expanded');
            host.toggleClass('is-all-hidden', eligible.length > 0);
            if (!eligible.length) {restore.remove(); empty(true); return;}
            recovery = {hidden, keys: eligible.map(item => item.key)};
            session.empty.delete(path);
            host.removeClass('is-empty');
            count.remove(); options.remove(); scroller.remove();
            if (!row.contains(restore)) row.append(restore);
            if (previousKey || active === options || active === count) restore.focus({preventScroll: true});
            return;
        }
        if (!row.contains(count)) {
            restore.remove();
            row.append(count, options);
            host.append(scroller);
        }
        session.empty.delete(path);
        host.removeClass('is-empty', 'is-all-hidden');
        options.removeAttribute('aria-disabled');
        updateLayout();
        if (active === restore) count.focus({preventScroll: true});
        for (const item of items) {
            const button = scroller.createEl('button', {cls: 'library-more-like-card', attr: {type: 'button'}});
            const cover = button.createSpan({cls: 'library-more-like-cover'}), glyph = cover.createSpan({cls: 'library-more-like-fallback'});
            setIcon(glyph, medium === 'game' ? 'gamepad-2' : medium === 'tv' ? 'tv' : 'film');
            const url = item.row ? deps.cover(item.row.file) : item.cover;
            if (url) {
                const image = cover.createEl('img', {attr: {src: url, alt: '', loading: 'lazy'}});
                const first = !session.painted.has(`${file.path}:${item.key}`);
                image.addEventListener('load', () => {if (!alive) return; if (first && !session.painted.has(`${file.path}:${item.key}`)) motionClass(image, 'is-first-load', 120); session.painted.add(`${file.path}:${item.key}`);});
                image.addEventListener('error', () => image.remove());
            }
            if (item.row) {if (badges) paintPosterSignals(cover, collectionPosterSignals(deps.app, item.row.frontmatter, medium));}
            else {const plus = cover.createSpan({cls: 'library-more-like-add'}); setIcon(plus, 'plus'); plus.createSpan({cls: 'library-visually-hidden', text: `Add ${item.title}`});}
            button.createSpan({cls: 'library-more-like-name', text: item.title});
            if(year) button.createSpan({cls: 'library-more-like-year', text: item.year});
            button.createSpan({cls: 'library-more-like-action', text: item.row ? 'Open note' : 'Add…'});
            const target = item.row?.file, targetPath = target?.path;
            const current = () => {
                if (!alive || !enabled() || !button.isConnected || !scroller.contains(button)) return false;
                try {
                    guard();
                    const match = mergeLikes(sources, medium, id, deps.rows(medium), deps.hidden.keys(path), limit).find(candidate => candidate.key === item.key);
                    return session.sources.get(identity) === sources && match?.id === item.id && match.title === item.title &&
                        Number.isSafeInteger(item.id) && item.id > 0 && match.row?.file === target &&
                        (!target || (target.path === targetPath && deps.app.vault.getFileByPath(target.path) === target &&
                            deps.kindOf(target) === kind && Number(deps.app.metadataCache.getFileCache(target)?.frontmatter?.[field]) === item.id));
                } catch {return false;}
            };
            button.addEventListener('click', () => {
                if (!alive || !button.isConnected || !scroller.contains(button)) return;
                if (!current()) {new Notice('Recommendations changed · reopen the note'); return;}
                if (target) void deps.app.workspace.getLeaf('tab').openFile(target);
                else void deps.openAdd(medium, item.title, {medium, provider: medium === 'game' ? 'igdb' : 'tmdb', id: item.id, current});
            });
            if (!cards) continue;
            button.addEventListener('contextmenu', event => {event.preventDefault(); menu(event, item);});
            let timer: number | undefined, pressed = false, x = 0, y = 0;
            button.addEventListener('pointerdown', event => {if (event.pointerType === 'mouse') return; pressed = false; x = event.clientX; y = event.clientY; win.clearTimeout(timer); timer = win.setTimeout(() => {pressed = true; menu(new MouseEvent('contextmenu', {clientX: event.clientX, clientY: event.clientY}), item);}, 500);});
            const clear = () => {win.clearTimeout(timer);};
            button.addEventListener('pointerup', clear); button.addEventListener('pointercancel', clear); button.addEventListener('pointermove', event => {if (Math.hypot(event.clientX - x, event.clientY - y) > 8) clear();});
            button.addEventListener('click', event => {if (pressed) {event.preventDefault(); event.stopImmediatePropagation(); pressed = false;}}, {capture: true});
            cardTimers.push(clear);
        }
        if (previousKey) {
            const match = items.findIndex(item => item.key === previousKey);
            const next = match < 0 ? Math.min(focused, items.length - 1) : match;
            scroller.querySelectorAll<HTMLButtonElement>('.library-more-like-card')[next]?.focus({preventScroll: true});
        }
    };
    destroyers.push(deps.hidden.subscribe(paint));
    if (badges) destroyers.push(watchMediaLabels(deps.app, paint, medium));
    const fetch = async () => {
        if (!alive || !enabled() || loaded) return;
        try {
            // Another shelf can finish loading between mount and the first intersection.
            // Reuse its exact source array so both shelves keep the same guarded identity.
            const available = session.sources.get(identity);
            let pending = session.pending.get(identity);
            if (!available && !pending) {
                pending = (medium === 'game' ? deps.providers.igdb.similar(id).then(games => games.map(game => ({id: game.id, title: game.name, year: game.first_release_date ? String(new Date(game.first_release_date * 1000).getUTCFullYear()) : '', cover: game.cover?.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${game.cover.image_id}.jpg` : ''}))) : deps.providers.tmdb.recommendations(medium, id).then(titles => titles.map(title => ({id: title.id, title: title.title ?? title.name ?? '', year: (title.release_date ?? title.first_air_date ?? '').slice(0, 4), cover: title.poster_path ? `https://image.tmdb.org/t/p/w342${title.poster_path}` : ''})))).finally(() => session.pending.delete(identity));
                session.pending.set(identity, pending);
            }
            sources = available ?? await pending!;
            if (alive && enabled()) {session.sources.set(identity, sources); loaded = true; paint();}
        } catch {if (alive && enabled()) empty(false);}
    };
    if (cached) void fetch();
    else {
        const observer = new win.IntersectionObserver(entries => {if (entries.some(entry => entry.isIntersecting)) {observer.disconnect(); void fetch();}}, {rootMargin: '400px 0px'});
        observer.observe(host); destroyers.push(() => observer.disconnect());
    }
    return {destroy};
}
