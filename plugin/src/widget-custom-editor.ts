import {DropdownComponent, TextComponent} from 'obsidian';
import {button} from './kit/button';
import type {TitleKind} from './media-customization';
import {
    setWidgetPreference, widgetPreference, widgetOptions, widgetScopes, widgetSpecs,
    type WidgetScope, type WidgetSettings, type WidgetSpec, type WidgetValue,
} from './widget-settings';

export interface WidgetEditorState {
    query?: string;
    changedOnly?: boolean;
    selected?: string;
    scopes?: Record<string, WidgetScope>;
    example?: string;
}

const names = {
    movie: 'Movies', book: 'Books', game: 'Games', 'tv-show': 'TV shows', 'tv-season': 'TV seasons',
    'tv-episode': 'TV episodes', playlist: 'Playlists', library: 'Library', all: 'All supported types', default: 'Default',
};
function group(spec: WidgetSpec, kind: TitleKind) {
    const id = spec.id;
    if (id.startsWith('hub-')) return 'Collections';
    if (spec.kinds.includes(kind)) return names[kind];
    if (spec.kinds.includes('playlist')) return names.playlist;
    if (id.startsWith('library-')) return 'Bases';
    if (/search|link-suggestions|quick-actions/u.test(id)) return 'Search';
    if (/^now$|^recent-changes$|sidebar/u.test(id)) return 'Sidebar';
    if (id.startsWith('person-')) return 'People';
    if (id.startsWith('theater-')) return 'Theaters';
    if (/^annual|^recap|^busiest-month/u.test(id)) return 'Years';
    if (/^(home|continue|followed-playlists|new-episodes|highlighted-lately|recently-added|coming-up|this-year|last-twelve-months|past-years|recently-finished)$/u.test(id)) return 'Home';
    return names.library;
}

function scopes(spec: WidgetSpec, kind: TitleKind, state: WidgetEditorState) {
    const available = widgetScopes(spec);
    const targets: WidgetScope[] = available.filter(item => item === kind || item === 'playlist' || item === 'library');
    if (!targets.length) return;
    if (available.includes('all')) targets.push('all');
    const current = state.scopes?.[spec.id];
    return {targets, scope: current && targets.includes(current) ? current : targets.includes(kind) ? kind : targets[0]};
}

const format = (option: WidgetSpec['options'][number], value: WidgetValue) =>
    typeof value === 'boolean' ? value ? 'On' : 'Off' : option.choices?.[value] ?? value;

type Toggle = (parent: HTMLElement, name: string, id: string, value: boolean, change: (next: boolean) => void) => (context?: string) => void;
type Confirm = (control: HTMLButtonElement, title: string, warning: string, label: string, apply: () => void) => void;

export function paintWidgetEditor(parent: HTMLElement, kind: TitleKind, settings: WidgetSettings,
    state: WidgetEditorState, signal: AbortSignal, changed: () => void, toggle: Toggle, confirm: Confirm) {
    const root = parent.createDiv({cls: 'mc-widgets'});
    const label = root.createEl('label', {cls:'mc-field', text:'Find a widget'});
    const search = new TextComponent(label).setPlaceholder('Name, option or location').setValue(state.query ?? '').inputEl;
    search.type = 'text';
    search.dataset.fdControl = 'widget-search';
    search.setAttribute('role','searchbox');
    toggle(root, 'Changed only', 'widget-changed', !!state.changedOnly, next => {
        state.changedOnly = next;
        render();
    });
    const results = root.createDiv();
    // Keep the labelled buttons and Lucide icons across keystrokes. Only the open
    // widget needs active controls, each bound to its current scope.
    const groups = new Map<string, {spec:WidgetSpec; index:Map<WidgetScope,string>; opener:HTMLButtonElement; hint:HTMLElement}[]>();
    for (const spec of widgetSpecs) {
        const eligible = scopes(spec,kind,state);
        if (!eligible) continue;
        const {id,label} = spec;
        const location = group(spec,kind);
        const index = new Map<WidgetScope,string>();
        for (const scope of eligible.targets) {
            const terms = widgetOptions(spec,scope).flatMap(option => [option.label, option.description, ...Object.values(option.choices ?? {})]);
            index.set(scope,[location, names[scope], label, id, spec.description, ...terms].join(' ').toLowerCase());
        }
        const identity = 'widget-' + id;
        const opener = button(results, {label, kind:'quiet', signal, identity, icon:'chevron-right', onClick: () => {
            if (!results.contains(opener)) return;
            state.selected = state.selected === id ? undefined : id;
            render(identity);
            changed();
        }});
        opener.addClass('mc-widget-open');
        const hint = opener.createSpan({cls:'mc-hint'});
        if (!groups.has(location)) groups.set(location, []);
        groups.get(location)!.push({spec,index,opener,hint});
    }

    let session: AbortController | undefined;
    signal.addEventListener('abort', () => session?.abort(), {once:true});
    function render(focus?: string) {
        if (signal.aborted) return;
        session?.abort();
        session = new AbortController();
        const live = session.signal;
        results.empty();
        const words = (state.query ?? '').trim().toLowerCase().split(/\s+/u);
        let visible = false;
        const select = (container: HTMLElement, title: string, key: string, choices: Record<string,string>, value: string, apply: (next:string) => void, allowDefault = false) => {
            const field = container.createEl('label', {cls:'mc-field',text:title});
            const dropdown = new DropdownComponent(field);
            if (allowDefault) dropdown.addOption('', 'Default');
            dropdown.addOptions(choices).setValue(value);
            dropdown.selectEl.dataset.fdControl = key;
            dropdown.onChange(next => {if (!live.aborted && (Object.hasOwn(choices,next) || allowDefault && next === '')) apply(next);});
        };
        for (const [location, specs] of groups) {
            let section: HTMLElement | undefined;
            for (const {spec,index,opener,hint} of specs) {
                const {id, label} = spec;
                const {scope, targets} = scopes(spec,kind,state)!;
                const full = (key: string) => id + '.' + key;
                const owns = (target:WidgetScope) => !!settings[target] && widgetOptions(spec,target).some(option =>
                    Object.hasOwn(settings[target] ?? {},full(option.id)));
                const matches = (target:WidgetScope) => {
                    const text = index.get(target)!;
                    return (!state.changedOnly || owns(target)) && words.every(word =>
                        text.includes(word.replace('favorite','favourite').replace('rating','grade')) || text.includes(word));
                };
                const match = matches(scope) ? scope : targets.find(matches);
                if (!match) continue;
                const own = owns(scope);
                if (!section) {
                    section = results.createEl('section');
                    section.createEl('h3', {text: location});
                }
                const active = state.selected === id;
                const identity = 'widget-' + id;
                const repaint = (key: string, refresh = true) => {
                    if (live.aborted) return;
                    render(key);
                    if (refresh) changed();
                };
                section.append(opener);
                hint.textContent = (scope === match ? '' : 'Apply to · ') + names[match] + (owns(match) ? ' · Changed' : '');
                opener.setAttribute('aria-expanded',String(active));
                if (!active) continue;
                visible = true;
                const box = section.createDiv({cls:'mc-box'});
                const context = label + ' · ' + names[scope];
                box.setAttribute('role','group');
                box.setAttribute('aria-label',context);
                if (spec.description) box.createEl('p', {cls:'mc-hint', text:spec.description});
                if (targets.length > 1) select(box, 'Apply to', 'widget-scope', Object.fromEntries(targets.map(key => [key,names[key]])), scope, next => {
                    (state.scopes ??= {})[id] = next as WidgetScope;
                    repaint('widget-scope');
                });
                if (id === 'history' && scope === 'all') box.createEl('p',{cls:'mc-hint',text:'Order and row count apply to movies, TV shows and seasons.'});
                const options = widgetOptions(spec,scope);
                for (const option of options) {
                    const key = full(option.id);
                    const {value, source} = widgetPreference(settings, scope, key);
                    const row = box.createDiv({cls:'mc-widget-option'});
                    const change = (next?: WidgetValue) => {
                        if (live.aborted) return;
                        setWidgetPreference(settings, scope, key, next);
                        repaint(key, typeof next !== 'boolean');
                    };
                    if (typeof value === 'boolean') toggle(row, option.label, key, value, change)(context);
                    else select(row, option.label, key, option.choices!, source === scope ? value : '',
                        next => change(next || undefined), true);
                    if (option.description) row.createEl('p', {text:option.description, cls:'mc-hint'});
                    const sourceRow = row.createDiv({cls:'mc-between'});
                    sourceRow.createSpan({cls:'mc-hint', text: format(option,value) + ' · ' + names[source]});
                    if (source === scope) {
                        const reset = button(sourceRow, {kind:'link',label:'Use default',signal:live,onClick:() => change()});
                        reset.setAttribute('aria-label','Use default for ' + option.label + ' · ' + context);
                    }
                }
                select(box,'Preview example','widget-example',{short:'Short',long:'Long',sparse:'Missing values',empty:'Empty'},state.example ?? 'short',
                    next => {state.example = next; changed();});
                if (own) {
                    const title = 'Reset ' + label + ' for ' + names[scope];
                    const reset = button(box,{kind:'secondary',label:title,signal:live,onClick:() =>
                        confirm(reset, title + '?', 'Only this widget’s choices in this scope will be reset.', 'Reset', () => {
                            if (live.aborted) return;
                            for (const option of options) setWidgetPreference(settings,scope,full(option.id));
                            repaint(identity);
                        })});
                }
            }
        }
        if (!results.childElementCount) results.createEl('p',{cls:'mc-hint', text:'No matching widgets. Try another name or clear the filters.'});
        if (!visible) state.selected = undefined;
        if (focus) {
            const el = results.querySelector<HTMLElement>('[data-fd-control="' + focus + '"]');
            (el?.querySelector<HTMLElement>('[role=switch]') ?? el ?? search).focus();
        }
    }
    search.addEventListener('input', () => {
        const before = state.selected;
        state.query = search.value;
        render();
        if (before !== state.selected) changed();
    }, {signal});
    render();
}

// Settings never loads a live view, contacts a provider or runs the sample as Markdown.
export function paintWidgetSample(parent: HTMLElement, kind: TitleKind, settings: WidgetSettings, state: WidgetEditorState, queue = 'Queue') {
    const spec = widgetSpecs.find(item => item.id === state.selected);
    if (!spec) return;
    const target = scopes(spec,kind,state);
    if (!target) return;
    const box = parent.createDiv({cls:'mc-box mc-widget-sample'});
    box.createEl('h3',{text:'Widget example · ' + spec.label + ' · ' + names[target.scope]});
    const {id} = spec, global = target.scope === 'library' || target.scope === 'playlist' || id.startsWith('hub-');
    const long = state.example === 'long', sparse = state.example === 'sparse';
    const v: Record<string,WidgetValue> = {};
    const options = widgetOptions(spec,target.scope);
    for (const option of options) v[option.id] = widgetPreference(settings,target.scope,id + '.' + option.id).value;
    const line = (...pieces: unknown[]) => {
        const text = pieces.filter(Boolean).join(' · ');
        if (text) box.createEl('p',{text});
    };
    if (state.example === 'empty' || v.enabled === false || v.mode === 'off' || v.show === false) {
        line(state.example === 'empty' ? 'Nothing to show in this example.' : 'Hidden with these choices.');
        return global;
    }
    const title = target.scope === 'library' ? 'The Last Ferry' : kind === 'game' ? 'River Run' : kind === 'book' ? 'Paper Boats' : 'The Last Ferry';
    const grade = !sparse && v.grade && 'A−';
    const date = !sparse && v.date && (id === 'highlighted-lately' ? '2 days ago' : 'Dec 12');
    const choose = (key:string) => options.find(item => item.id === key)?.choices?.[String(v[key])];
    const ordered = (first: string, last: string, reverse = v.reverse) => line(...(reverse ? [last,first] : [first,last]));
    const art = (label: string, shape = 'cover') => {
        if (!sparse) box.createSpan({cls:'mc-widget-art mc-widget-' + shape, text:label});
    };
    const excerpt = () => {
        if (sparse) return;
        const text = 'The ferry crossed the harbour before dawn. ' + (long
            ? 'From the far shore the lights looked like a single thread. The captain counted the buoys in the fog and listened for the bell. At the pier, the first passengers waited for the sun to rise over the city. The tide had turned before the last boat returned. A gull followed us to the breakwater. Beyond it, a red kite bobbed above the roofs. I wondered if the boy who held the string could see our boat at all. He waved as we passed the last house. For a moment the harbour seemed close enough to touch.' : '');
        const length = Number(v.excerpt) || (v.length === 'short' ? 250 : v.length === 'auto' ? 520 : text.length);
        line(text.length > length ? text.slice(0,length) + '…' : text);
    };
    if (sparse) line('Some details are missing in this example.');
    if (id.startsWith('library-')) line('Library default · Explicit choices in this Bases view take priority.');
    if (id === 'collection-search') line('Library default · Saved layout and grouping on this device take priority.');
    if (id === 'saved-search') line('Library default · Options in the embed take priority.');
    if (v.art) art(id === 'tv-episodes' ? 'Still' : 'Cover');
    switch (id) {
        case 'header':
            if (v.banner) art('Banner','banner');
            if (v.crumbs) line('Library › ' + names[kind]);
            if (v.cover) art('Cover');
            line(title);
            if (v.facts && !sparse) ordered('2025','Adventure');
            break;
        case 'header-actions': {
            const action = {movie:'Log watch…',book:'Update progress…',game:'Start playing…',
                'tv-show':'Mark finished','tv-season':'Mark season watched…','tv-episode':'Mark watched'}[kind];
            if (v.primary) line(action);
            if (kind === 'book') ordered('Reading log','Highlights');
            else if (kind === 'game') ordered('Playthroughs','Journal');
            else if (kind === 'movie') ordered('Note','Playlist');
            else ordered('Review',kind === 'tv-episode' ? 'Note' : 'Calendar');
            line(v.primary ? 'More' : 'More › ' + action);
            break;
        }
        case 'title-badges': line(queue, !sparse && (v['grade-label'] ? 'Grade A−' : 'A−'),v.heart ? '♥' : 'More › Favourite'); break;
        case 'header-links':
            if (kind === 'book') ordered('Open Library','Goodreads',v.alphabetical);
            else if (kind === 'game') ordered('Metacritic','IGDB',v.alphabetical);
            else ordered('TMDB','IMDb',v.alphabetical);
            break;
        case 'quick-note': excerpt(); line(v.shortcut ? 'Quick note' : 'More › Quick note'); break;
        case 'summary': case 'viewing-notes': excerpt(); break;
        case 'review': case 'reviews': line('The quiet ending stayed with me.',grade,date); break;
        case 'details': ordered('Genres · Adventure',v.keys ? 'Release Date · 2025' : 'Released · 2025',v.first); break;
        case 'credits': case 'game-credits': {
            const games = id === 'game-credits';
            const items = games
                ? ['Windward','High Tide','Hollow Bay','Lookout','Pier 4','Lighthouse','Breakwater','Dockside','Lost at Sea','North Point','Fog']
                : ['Ari Bell','Jo Tan','Ian Cole','Max Noor','Mae Day','Ada Shah','Rae Fox','Leo Klein','Eva Chang','Alex Lee','Bo Yuan'];
            const roles = ['Captain','Passenger','Pilot','Guide','Clerk','Cook','Guard','Driver','Doctor','Sailor','Diver'];
            if (games) line('Harbour Studio',v.roles && 'Developer');
            const choice = games ? v.limit : v.names;
            const count = long ? Number(choice) || (choice === 'all' ? items.length : 4) : 2;
            line(items.slice(0,count).map((item,i) => !games && v.roles ? item + ' (' + roles[i] + ')' : item).join(' · '));
            if (long && choice === 'auto') line(games ? 'More games appear as space allows.' : '4 names in compact view or 6 in a wide grid.');
            else if (long && count < items.length) line(games ? 'More games' : 'More cast');
            break;
        }
        case 'linked-facts':
            line(v.genres ? 'Find more Adventure titles' : 'Adventure',v.search && 'Find titles by creator');
            line(v['award-icons'] ? '★ Winner' : 'Winner');
            break;
        case 'history': case 'reading-log': {
            const book = id === 'reading-log', tv = kind.startsWith('tv-');
            const events = [
                [(!book || v.date) && 'Dec 12',book ? 'Finished reading' : tv ? 'S01E02' : 'Rewatched',(tv || book) && grade],
                [(!book || v.date) && 'Dec 1',book ? 'Started' : tv ? 'S01E01' : 'Watched',!book && !tv && grade],
            ];
            if (target.scope === 'tv-episode') {
                line(...events[0]);
                break;
            }
            if (book && v.progress) events.splice(1,0,[v.date && 'Dec 5','Read to page 82']);
            if (v.reverse || v.newest === false) events.reverse();
            for (const event of events) line(...event);
            break;
        }
        case 'artwork': case 'library-posters': art('Cover',String(v.size)); line(title,v.details && 'Adventure'); break;
        case 'connections':
            line(v.groups === 'none' ? 'Pinned titles only' : 'Suggestions · ' + choose('groups'),choose('sort'));
            line(title,v.year && '2025',v.status && queue,grade,v.count && (kind === 'book' ? '2 reads' : kind === 'game' ? '2 attempts' : '2 views'));
            if (long) line('Up to ' + v.cards + ' cards per group.');
            break;
        case 'more-like-this': line(title,v.year && '2025',v.badges && names[kind]); line(v.hide === 'more' ? 'More › Hide' : 'Hide in More and on each card'); break;
        case 'wikipedia':
            line(choose('label'));
            if (v.mode === 'article') line('A coastal town keeps an overnight ferry service.',v.excerpt === 'all' ? 'Full article' :
                (v.excerpt === 'auto' ? '2 or 3' : v.excerpt) + ' paragraphs before expansion');
            else line('Open article');
            break;
        case 'media-chart':
            line(kind === 'game' ? 'PC' : 'Worldwide',v.series === 'all' && (kind === 'game' ? 'Console' : 'Domestic'),v.totals && (kind === 'game' ? '3,200 units' : '$2.4 million'));
            line(v.dates === 'ends' ? 'Jan · Mar' : 'Jan · Feb · Mar',v.details && 'Values on hover');
            break;
        case 'book-highlights':
            ordered('Chapter 1','Chapter 2');
            excerpt(); line(v.location && 'Page 24',v.source && 'View highlight',v.notes && 'My note · A turning point.');
            break;
        case 'highlight-actions': ordered(choose('style') + ' · Make a note','Highlighted passage',v.below); line(v.stats && '6 highlights'); break;
        case 'game-progress': line(v.platform && 'PC',v.hours && '12 h',v.completion && '60%',v.run && 'Playthrough 2',v.last && 'Last played Dec 12'); break;
        case 'playthroughs':
            line(v.stats && 'Two playthroughs',v.gap && '6 days between playthroughs');
            line(v.dates ? 'Dec 12, 2026' : '2026-12-12',v.detail && 'Playthrough 2 · 1 h',v.jump && 'Go to session');
            if (v.recent !== '0') line('Latest ' + v.recent + ' sessions');
            break;
        case 'tv-seasons': line('Season 1',choose('layout'),v.count && '8 episodes',v.progress && '50%',v.next && 'Next · S01E05'); break;
        case 'tv-episodes': line('S01E03',v.runtime && '42 min',date,v.watched && 'Watched',v.menu ? 'More › Grade' : 'Grade'); break;
        case 'in-season':
            if (v.previous) line('Previous ' + v.count,'S01E03',v.names && 'Homeward');
            line('S01E04');
            if (v.next) line('Next ' + v.count,'S01E05',v.names && 'First light');
            break;
        case 'air-dates': line(v.style === 'iso' ? '2026-12-12' : v.style === 'local' ? 'Dec 12, 2026' : 'Dec 12','S01E03',choose('range'),v.compact && 'Less space between rows'); break;
        case 'episode-review': line('S01E04',grade,v.favorite && '♥','Edit · ' + choose('edit')); excerpt(); break;
        case 'home': line(choose('first'),v.total && '128 titles',v.add && 'Add',v.log && 'Log'); break;
        case 'continue': line('Paper Boats',v.progress && '60%',v.movies && 'The Last Ferry'); break;
        case 'followed-playlists': line('Festival picks',v.progress && '60%',v.next && 'Next · North Point'); break;
        case 'new-episodes': line('Harbour Lights · S01E03',date); break;
        case 'highlighted-lately': line('Paper Boats',date); break;
        case 'recently-added': case 'theater-visits': line('The Last Ferry',date); break;
        case 'coming-up': line('North Point','Within ' + v.days + ' days'); break;
        case 'this-year': line('42 movies',v.compare && '8 more than last year',v.hours && '72 h of film'); break;
        case 'last-twelve-months': case 'library-chart': line('Dec · 18',v.legend && 'Movies · Books',v.legend && v.values && 'Movies 12 · Books 6'); break;
        case 'hub-overview': line(names[kind],v.total && '82 titles'); break;
        case 'hub-counts': line(queue + ' · 5',v.empty && 'Upcoming · 0'); break;
        case 'hub-lengths': line('Under 5 h · 3',v.empty && 'Over 50 h · 0'); break;
        case 'hub-waiting': line('Missing grade',v.limit === 'all' && 'Missing review'); break;
        case 'hub-progress': line(title,v.bar && '60%'); break;
        case 'annual': line('2026',v.upcoming && '4 upcoming',v.collections && 'Movies · Games · Books · TV'); break;
        case 'recap': ordered('Your number ones','Busiest month',v.order === 'month'); line(v.featured && 'The Last Ferry'); break;
        case 'recap-winners': line(v.medium && 'Movies','The Last Ferry'); break;
        case 'busiest-month': line('March · 14',v.titles && 'North Point · Paper Boats'); break;
        case 'recap-first-last': line('First · The Last Ferry',grade); line('Last · Paper Boats',grade); break;
        case 'past-years': line('December 2024 · The Last Ferry'); break;
        case 'recap-quotation': line('“I kept thinking about that last shot.”'); break;
        case 'playlist-header': line('Friday nights',v.remaining && '3 h left'); break;
        case 'playlist-members': line('The Last Ferry',v.year && '2025',v.runtime && '1 h 42 min'); break;
        case 'person-profile': line('Ari Bell',v.description && 'Known for The Last Ferry'); break;
        case 'theater-header': line('The Port',v.address && '17 Harbour Road · Map'); break;
        case 'now': line('Paper Boats',v.step && 'Continue on page 42'); break;
        case 'recent-changes': line('Graded The Last Ferry'); if (Number(v.limit) > 1) line('Added Paper Boats'); break;
        case 'highlights': line('“The tide had already turned.”'); break;
        case 'search-results': line('Collection Search',title,v.year && '2025',v.creator && 'Alex Chen',v.status && queue,grade); break;
        case 'saved-search': line(choose('layout'),title,v.year && '2025',v.status && queue,v.layout !== 'list' && grade,choose('sort')); break;
        case 'collection-search': line(choose('layout'),v.group === 'status' && queue,v.facets && 'Filter',v.preview && 'Desktop preview'); break;
        case 'quick-actions': line(v.compact ? 'Compact status menu' : 'Status choices',v.fields ? 'Expanded' : 'Collapsed'); ordered('Quick note','Playlists',v.order === 'playlists'); break;
        case 'library-up-next': ordered([v.rank && '1',title,v.details && '2025'].filter(Boolean).join(' · '),'Move',v.move === 'start'); break;
        case 'library-year-ranking': line(v.rank && '1',title,v.details && '2025'); line(v.unranked && 'Unranked · North Point'); break;
        case 'library-year-calendar': line(v.layout !== 'agenda' && 'December calendar',v.weekday && 'Fri','Dec 11','North Point',v.details && 'Adventure',v.status && queue); break;
        case 'library-timeline': line('The Last Ferry',v.year && '2025',grade,v.log && 'Log in December'); break;
        default: line(title,v.year && '2025',v.status && queue,grade,v.creator && 'Alex Chen',v.details && 'Adventure',
            v.preview && 'Page preview',choose('layout'),choose('sort'));
    }
    const limit = Number(v.limit ?? v.queue ?? v.rows) || (id === 'saved-search' && v.limit === 'auto' ? 12 : 0);
    if (long && limit && id !== 'hub-waiting') line('Up to ' + limit + ' shown initially');
    for (const option of options) {
        const row = box.createDiv({cls:'mc-between'});
        row.createSpan({text:option.label});
        row.createSpan({text:format(option,v[option.id]), cls:'mc-hint'});
    }
    return global;
}
