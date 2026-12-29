import {mountCustomize} from './widget-actions';
import {addTitleFacts, conflictingTitleFacts, historyLimit, selectedTitleFacts, titleAdditions} from './title-widget-facts';
import {titleKind, titleProfile} from './media-customization';
import {watchMediaLabels} from './movie-status-display';
import {widgetChoice, widgetEnabled} from './widget-settings';
import {excerptHost} from './widget-excerpt';
import type {DocumentBlock} from './document-derived';
import {Keymap, type TFile} from 'obsidian';
import {displayDate} from './display-format';
import {openEpisodeDetail} from './episode-detail';
import {button} from './kit/button';
import {row} from './kit/row';
import {icon} from './kit/icon';
import {resolveFrontmatter} from './props';
import {tvToday} from './tv-writer-core';
import {
    authoredSections, count, countLabel, join, labelOf, localContext, names, tvBodyFacts, tvContext, words,
    type Entry, type TvContext, type TvNoteOptions
} from './tv-note-body-model';

const mounts = new WeakMap<HTMLElement, AbortController>();

function credits(options: TvNoteOptions, data: TvContext) {
    const result: {role: string; name: string; episodes: number[]; source: TFile}[] = [];
    const {kind, file, fm} = options;
    const roles = kind === 'tv-show' ? [['Starring', 'Series cast'], ['Created By', 'Creator']] : [];
    roles.push(['Director', 'Director'], ['Writer', 'Writer']);
    for (const [key, role] of roles) {
        const supplied = names(fm[key]);
        for (const name of supplied) result.push({role, name, episodes: [], source: file});
        if (kind !== 'tv-season' || supplied.length) continue;
        const byName = new Map<string, typeof result[number]>();
        for (const {ep, fields, n} of data.rows) {
            if (!ep?.note) continue;
            for (const name of names(fields[key])) {
                const credit = byName.get(name) ?? {role, name, episodes: [], source: ep.note};
                credit.episodes.push(n);
                byName.set(name, credit);
            }
        }
        result.push(...byName.values());
    }
    return result;
}

/** A detached supplement commits once. The host owns its placement and removes
 * it in Source and Plain Markdown. There are no source replacements or writes. */
export async function mountTvNoteBody(root: HTMLElement, input: TvNoteOptions & {includes?: (block: DocumentBlock) => boolean}): Promise<void> {
    if (!input.current()) return;
    mounts.get(root)?.abort();
    if (!['tv-show', 'tv-season', 'tv-episode'].includes(input.kind) || /^RESUME_SESSION\.md$/iu.test(input.file.name)) return;
    const {app, file, kind, scope, showOf, seasonOfEpisode, includes = () => true} = input;
    const Controller = root.ownerDocument.defaultView?.AbortController ?? AbortController;
    const owner = new Controller(), signal = owner.signal;
    mounts.set(root, owner);
    const path = file.path, stamp = file.stat?.mtime;
    const current = () => !signal.aborted && input.current() && file.path === path && file.stat?.mtime === stamp
        && app.vault.getFileByPath(path) === file;
    const options = {...input, current, fm: resolveFrontmatter(input.fm)};
    const body = root.ownerDocument.createElement('div');
    body.className = 'library-tv-body library-kit fd';
    signal.addEventListener('abort', () => body.remove(), {once: true});
    scope.register(() => owner.abort());
    if (!current()) return;
    const today = tvToday();
    const data = await tvContext(options, today).catch(() => localContext(options, today));
    if (!current()) return;
    const {fm} = options, {guides, rows, me, next} = data;
    const has = authoredSections(input.text);
    const section = (label: string, record = false, id?:string) => {
        const el = body.createEl('section', {cls: record ? 'tvb-record' : 'tvb-section'});
        el.createEl('h2', {text: label});
        if (id && titleKind(kind)) mountCustomize(app,el,id,kind,current);
        return el.createDiv({cls: 'tvb-content'});
    };
    const pinned = (target: TFile) => {
        const initial = target.path, stamp = target.stat?.mtime;
        return () => current() && target.path === initial && target.stat?.mtime === stamp
            && app.vault.getFileByPath(initial) === target;
    };
    const showCurrent = data.show && pinned(data.show);
    const guidesCurrent = new Map(guides.map(g => [g.file, pinned(g.file)]));
    const linked = (guide: TFile) => guidesCurrent.get(guide)?.() && (!showCurrent || showCurrent())
        && (!showOf || showOf(guide) === data.show) && (!me || seasonOfEpisode?.(file) === guide);
    const open = (target: TFile, event: MouseEvent) => {
        void app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(target);
    };
    const action = (item: Entry) => {
        const {ep, season} = item;
        if (!ep || !season || item === me) return undefined;
        const sameNote = ep.note && pinned(ep.note);
        return (event: MouseEvent) => {
            if (!linked(season)) return;
            if (ep.note) {
                if (sameNote?.() && (!seasonOfEpisode || seasonOfEpisode(ep.note) === season)) open(ep.note, event);
            } else {
                openEpisodeDetail(app, season, ep, event.currentTarget as HTMLElement, today);
            }
        };
    };
    const guideRow = (parent: HTMLElement, item: Entry, meta: string,
        {thumbnail, direction = '', named = true, calendar}: {thumbnail?: boolean; direction?: string; named?: boolean; calendar?: AbortSignal}) => {
        // The model supplies “Episode N” for missing titles and spaces the guide code.
        const title = named ? item.title : '';
        const hasDistinctTitle = title && (!item.code || (title !== 'Episode ' + item.n
            && title.replace(/^S0*(\d+)\s*E0*(\d+)$/iu, 'S$1 E$2') !== item.code));
        const code = hasDistinctTitle ? item.code : '';
        const el = row(parent, {title: hasDistinctTitle ? title : item.code, meta: join(direction, calendar ? '' : code, meta),
            signal: calendar ?? signal, onClick: action(item)});
        if (calendar && code) el.prepend(el.createSpan({cls: 'tvb-code', text: code}));
        if (thumbnail) {
            el.addClass('tvb-adjacent');
            const thumb = el.createSpan({cls: 'tvb-thumb', attr: {'aria-hidden': 'true'}});
            const src = item.ep?.still ?? '';
            if (/^(?:app:\/\/local\/|capacitor:\/\/localhost\/|data:image\/(?:png|jpe?g|webp|avif);base64,)/iu.test(src)) {
                thumb.createEl('img', {attr: {src, alt: ''}});
            } else icon(thumb, 'tv');
            el.prepend(thumb);
        }
        return el;
    };

    const guide = guides[0];
    const summary = words(fm.Summary) || words(me?.ep?.summary);
    const overviewMissing = !has('Summary', 'Synopsis', 'Overview', 'Season overview');
    if (includes('summary') && summary && overviewMissing) {
        const content = section(kind === 'tv-season' ? 'Season overview' : 'Summary', false, 'summary');
        const short = titleKind(kind) && widgetChoice(app,kind,'summary.length') === 'short';
        excerptHost(content,summary,short ? '250' : 'all','Full summary').createEl('p', {text: summary});
    }

    if (includes('summary') && kind === 'tv-season' && !summary && overviewMissing && rows.length && rows.length === count(fm.Episodes)
        && rows.every((item, i) => item.n === i + 1 && item.aired && item.aired <= today && (!i || item.aired >= rows[i - 1].aired))) {
        const first = rows[0].aired, launch = rows.filter(e => e.aired === first).length, rest = rows.slice(launch);
        const weekly = rest.length > 1 && rest.every((e, i) => Date.parse(e.aired) - Date.parse(first) === 604800000 * (i + 1));
        const opening = launch === 1 ? 'The season opened on ' : (launch === 2 ? 'Two episodes' : countLabel(launch, 'episode')) + ' premiered together on ';
        const interval = weekly ? ' The next ' + rest.length + ' aired weekly through ' + displayDate(rest.at(-1)?.aired) + '.' : '';
        section('Season overview').createEl('p', {text: opening + displayDate(first) + '.' + interval});
    }
    if (includes('in-season') && me && guide && !has('In this season', 'Nearby episodes', 'Episode guide', 'Episodes')) {
        const context = section('In this season', false, 'in-season');
        for (const step of [-1, 1]) {
            if (!widgetEnabled(app, 'tv-episode', step < 0 ? 'in-season.previous' : 'in-season.next')) continue;
            const neighbors = Number(widgetChoice(app, 'tv-episode', 'in-season.count'));
            const named = widgetEnabled(app, 'tv-episode', 'in-season.names');
            for (let i = 1; i <= neighbors; i++) {
                const target = guide.entries.find(e => e.n === me.n + step * i);
                if (!target) break;
                const direction = step < 0 ? 'Previous episode' : 'Next episode';
                guideRow(context, target, target === next ? 'Up next' : '', {thumbnail: true, direction: i === 1 ? direction : '', named});
            }
        }
        button(context, {kind: 'link', label: join('Season ' + guide.number, countLabel(guide.total, 'episode')),
            icon: 'list', signal, onClick: e => {if (linked(guide.file)) open(guide.file, e);}});
    }
    // An authored guide keeps its own watch, grade, favourite and review controls.
    if (includes('seasons') && kind === 'tv-show' && guides.length && !has('Seasons', 'Season guide')) {
        const seasons = section('Seasons', false, 'tv-seasons');
        const showCount = widgetEnabled(app, 'tv-show', 'tv-seasons.count');
        if (widgetChoice(app, 'tv-show', 'tv-seasons.layout') === 'grid') seasons.addClass('library-guide-grid');
        for (const g of guides) row(seasons, {title: 'Season ' + g.number,
            meta: join(showCount ? countLabel(g.total, 'episode') : '', next?.season === g.file && widgetEnabled(app, 'tv-show', 'tv-seasons.next') ? 'Up next · ' + next.code : ''), signal,
            onClick: e => {if (linked(g.file)) open(g.file, e);}});
    }
    if (includes('episodes') && kind === 'tv-season' && rows.length && !has('Episodes', 'Episode guide')) {
        const entries = section('Episodes', false, 'tv-episodes');
        const show = (key: string) => widgetEnabled(app, 'tv-season', 'tv-episodes.' + key);
        for (const item of rows) guideRow(entries, item, join(show('date') ? displayDate(item.aired) : '',
            show('runtime') ? item.runtime : '', item === next ? 'Up next' : ''), {thumbnail: show('art')});
    }
    const review = words(fm.Review) || words(me?.ep?.legacyText);
    if (includes('review') && me && review && !has('Review', 'Episode review', 'Series review', 'Season review')) {
        excerptHost(section('Review', false, 'episode-review'), review, widgetChoice(app, 'tv-episode', 'episode-review.excerpt'), 'Full review').createEl('p', {text: review});
    }

    const history = (me ? [me] : rows).filter(item => item.date).sort((a, b) => b.date.localeCompare(a.date) || b.n - a.n);
    if (titleKind(kind) && includes('history') && history.length && !has('History', 'Watch history', 'Viewing history', 'Watched', 'Rewatches', 'Completion history')) {
        const table = section('History', true, 'history').createEl('table');
        const head = table.createEl('thead').createEl('tr'), log = table.createEl('tbody');
        const grades = widgetEnabled(app,kind,'history.grade') && history.some(item => item.grade);
        if (widgetEnabled(app,kind,'history.reverse')) history.reverse();
        head.createEl('th', {text: 'Watched', attr: {scope: 'col'}});
        head.createEl('th', {text: 'Episode', attr: {scope: 'col'}});
        if (grades) head.createEl('th', {text: 'Grade', attr: {scope: 'col'}});
        for (const item of history) {
            const tr = log.createEl('tr');
            tr.createEl('td').createEl('time', {text: displayDate(item.date), attr: {datetime: item.date}});
            const title = tr.createEl('td'), label = join(item.code, item.title), onClick = action(item);
            if (onClick) button(title, {kind: 'link', label, signal, onClick});
            else title.setText(label || file.basename);
            if (grades) tr.createEl('td', {text: item.grade});
        }
        historyLimit(table,app,kind);
    }
    let details:ReturnType<typeof tvBodyFacts> = [];
    if (titleKind(kind) && includes('details') && !has('Details', 'Facts', 'Episode details', 'Season details', 'Series details')) {
        const profile = titleProfile(app,kind);
        const extra = selectedTitleFacts(profile,input.fm,widgetEnabled(app,kind,'details.keys'));
        const stock = tvBodyFacts(options,data,conflictingTitleFacts(profile,input.fm),extra);
        details = addTitleFacts(stock,extra,widgetEnabled(app,kind,'details.first'));
    }
    if (details.length) {
        const dl = section('Details', true, 'details').createEl('dl', {cls: 'tvb-facts'});
        for (const {label, value:text, fieldId} of details) {
            const pair = dl.createDiv();
            pair.createEl('dt', {text: label});
            const value = pair.createEl('dd', {text});
            if (fieldId === 'status.label' && titleKind(kind)) {
                // The current guide can have a reader-selected month and expanded
                // History. Repaint just this word after the settings snapshot settles.
                const release = watchMediaLabels(app, () => queueMicrotask(() => {
                    if (!current()) return;
                    const next = titleAdditions(app, kind, input.fm).find(row => row.fieldId === fieldId);
                    if (next && next.value !== value.textContent) value.setText(next.value);
                }), kind);
                signal.addEventListener('abort', release, {once: true});
            }
        }
    }

    const calendarScope = kind === 'tv-show' || kind === 'tv-season' ? kind : 'tv-episode';
    const range = widgetChoice(app, calendarScope, 'air-dates.range');
    const dated = rows.filter(e => e.aired && (e.title || e.code)
        && (range === 'all' || (range === 'future' ? e.aired > today : e.aired <= today))).sort((a, b) => a.aired.localeCompare(b.aired) || a.n - b.n);
    if (includes('air-dates') && dated.length && !has('Air dates', 'Air date', 'Calendar', 'Air calendar', 'Airing schedule', 'Original air dates')) {
        const calendar = section('Air dates', true, 'air-dates');
        const style = widgetChoice(app, calendarScope, 'air-dates.style');
        if (widgetEnabled(app, calendarScope, 'air-dates.compact')) calendar.addClass('library-calendar-compact');
        if (style !== 'auto') calendar.addClass('library-calendar-wide');
        const months = [...new Set(dated.map(e => e.aired.slice(0, 7)))];
        const monthLabel = (month: string) => new Date(month + '-01T00:00:00Z').toLocaleDateString(style === 'local' ? undefined : 'en-US', {timeZone: 'UTC', month: 'long', year: 'numeric'});
        let rendered = new Controller();
        signal.addEventListener('abort', () => rendered.abort(), {once: true});
        const showMonth = (index: number, focus = false) => {
            if (!current()) return;
            rendered.abort();
            rendered = new Controller();
            calendar.empty();
            calendar.createEl('small', {text: join(guides.length === 1 ? 'Season ' + guide.number : '', 'Original air dates')});
            const bar = calendar.createDiv({cls: 'tvb-month'});
            const arrow = (step: number) => {
                const target = months[index + step];
                if (!target) {bar.createSpan(); return;}
                const control = button(bar, {kind: 'quiet', label: '', icon: step < 0 ? 'chevron-left' : 'chevron-right',
                    signal: rendered.signal, onClick: () => showMonth(index + step, true)});
                const name = join(step < 0 ? 'Previous month with air dates' : 'Next month with air dates', monthLabel(target));
                control.setAttribute('aria-label', name);
                control.setAttribute('title', name);
            };
            arrow(-1);
            const label = bar.createEl('h3', {text: monthLabel(months[index]), attr: {tabindex: '-1', 'aria-live': 'polite'}});
            arrow(1);
            let previous = '', list: HTMLElement;
            for (const item of dated) {
                if (!item.aired.startsWith(months[index])) continue;
                if (previous !== item.aired) {
                    const group = calendar.createDiv({cls: 'tvb-day'});
                    const day = style === 'iso' ? item.aired : style === 'local'
                        ? new Date(item.aired + 'T00:00:00Z').toLocaleDateString(undefined, {timeZone: 'UTC'}) : displayDate(item.aired, false);
                    group.createEl('time', {text: day, attr: {datetime: item.aired}});
                    list = group.createDiv();
                    previous = item.aired;
                }
                const el = guideRow(list!, item, join(item.runtime, item === next ? 'Up next' : item.watched ? 'Watched' : ''),
                    {calendar: rendered.signal});
                if (item === me) el.setAttribute('aria-current', 'page');
            }
            if (focus) label.focus({preventScroll: true});
        };
        const preferred = me?.aired || next?.aired || dated[0].aired;
        showMonth(Math.max(0, months.indexOf(preferred.slice(0, 7))));
    }

    const people = credits(options, data);
    if (includes('credits') && people.length && !has('Credits', 'Cast and crew', 'Cast & crew', 'Cast', 'Crew', 'Production', 'Episode credits')) {
        const content = section('Credits');
        const list = (parent: HTMLElement) => parent.createEl('dl', {cls: 'tvb-credits'});
        const roles = kind !== 'tv-show' || widgetEnabled(app, kind, 'credits.roles');
        const limit = kind === 'tv-show' && Number(widgetChoice(app, kind, 'credits.names')) || people.length;
        const cast = people.filter(person => person.role === 'Series cast').length;
        if(cast && kind==='tv-show') mountCustomize(app,content.parentElement!,'credits',kind,current);
        // Series cast precedes the crew. Never collapse a crew credit or its episode references.
        let dl = list(content), last = '';
        for (const [i, {role, name, episodes, source}] of people.entries()) {
            if (cast > limit && i === limit) {
                const more = content.createEl('details');
                more.createEl('summary', {text: 'More cast (' + (cast - limit) + ')'});
                dl = list(more);
            } else if (cast > limit && i === cast) dl = list(content);
            const pair = dl.createDiv();
            const title = pair.createEl('dt', {text: role});
            if (role === last || (!roles && role === 'Series cast')) title.addClass('library-visually-hidden');
            last = role;
            const value = pair.createEl('dd'), label = labelOf(name);
            const target = /^\[\[([^#|\]]+)(?:\|[^\]]+)?\]\]$/u.exec(name)?.[1];
            const note = target && app.metadataCache.getFirstLinkpathDest(target, source.path);
            if (note && note.extension === 'md' && note !== file && !/^RESUME_SESSION\.md$/iu.test(note.name)) {
                const live = pinned(note);
                button(value, {kind: 'link', label, signal, onClick: e => {if (live()) open(note, e);}});
            } else value.append(label);
            if (episodes.length) value.createEl('small', {text: 'E ' + episodes.join(', ')});
        }
    }
    if (current() && body.childElementCount) root.append(body);
}
