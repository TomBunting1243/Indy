import {mountCustomize, mountDetails, recordHeading} from './widget-actions';
import {titleProfile} from './media-customization';
import {historyLimit, titleAdditions} from './title-widget-facts';
import {widgetChoice, widgetEnabled} from './widget-settings';
import {customMovieDetails} from './movie-widget-details';
import {registerWatch} from './review-history';
import type {DocumentBlock} from './document-derived';
import type {App, Component, TFile} from 'obsidian';
import {displayDate, displayGrade} from './display-format';
import {icon} from './kit/icon';
import {registerGeneratedMovieDetails} from './movie-display-integrity';
import {linkMovieGenres, type MovieGenreOpener} from './movie-genre';
import {titleNoteBody, type TitleEvent, type TitleFact} from './title-note-body-model';

export interface TitleNoteOptions {
    app: App;
    file: TFile;
    kind: string;
    text: string;
    fm: Record<string, unknown>;
    scope: Component;
    current: () => boolean;
    movieGenre?: MovieGenreOpener;
    includes?: (block: DocumentBlock) => boolean;
    explicitPlacement?: boolean;
}

function section(parent: HTMLElement, label: string) {
    const part = parent.createEl('section');
    const heading = recordHeading(part, label);
    return {heading, host: part.createDiv({cls: 'title-record'})};
}

function date(parent: HTMLElement, value: string) {
    parent.createEl('time', {text: displayDate(value), attr: {datetime: value}});
}

function watches(host: HTMLElement, events: TitleEvent[], app:App) {
    const graded = widgetEnabled(app,'movie','history.grade') && events.some(row => row.grade);
    const table = host.createEl('table');
    const head = table.createEl('thead').createEl('tr');
    for (const text of graded ? ['Date', 'Activity', 'Grade'] : ['Date', 'Activity']) head.createEl('th', {text, attr: {scope: 'col'}});
    const body = table.createEl('tbody');
    for (const row of widgetEnabled(app,'movie','history.reverse') ? [...events].reverse() : events) {
        const tr = body.createEl('tr');
        date(tr.createEl('td'), row.date);
        const activity = tr.createEl('td', {text: row.label});
        if (row.place) activity.createEl('small', {text: row.place});
        if (row.note) activity.createDiv({cls: 'title-viewing-note', text: row.note});
        if (graded) tr.createEl('td', {text: displayGrade(row.grade ?? '')});
    }
    historyLimit(table,app,'movie');
}

function readings(host: HTMLElement, events: TitleEvent[], app: App) {
    const limit = Number(widgetChoice(app, 'book', 'reading-log.rows')) || events.length;
    const rows = widgetEnabled(app, 'book', 'reading-log.newest') ? events : [...events].reverse();
    const dates = widgetEnabled(app, 'book', 'reading-log.date'), grades = widgetEnabled(app, 'book', 'reading-log.grade');
    let parent = host;
    for (const [i, event] of rows.entries()) {
        if (i === limit) {
            parent = host.createEl('details');
            parent.createEl('summary', {text: 'More entries (' + (rows.length - limit) + ')'});
        }
        const row = parent.createDiv({cls: 'title-reading'});
        const label = row.createSpan();
        if (event.label === 'Started') icon(label, 'book-open');
        label.append(event.label);
        if (grades && event.grade) label.append(' · ' + displayGrade(event.grade));
        if (dates) date(row, event.date);
    }
}

function details(host: HTMLElement, facts: TitleFact[], options: TitleNoteOptions) {
    const list = host.createEl('dl');
    for (const fact of facts) {
        const item = list.createDiv({cls: fact.paired ? 'title-pair' : 'title-fact'});
        item.createEl('dt', {text: fact.label});
        if (Array.isArray(fact.value)) {
            item.className = 'title-genres';
            const open = widgetEnabled(options.app,'movie','linked-facts.genres') && options.movieGenre?.(options.file);
            for (const genre of fact.value) {
                const value = item.createEl('dd', {text: genre});
                if (!open || genre.includes(',')) continue;
                const dispose = linkMovieGenres(value, options.file, () => open, options.current);
                if (dispose) options.scope.register(dispose);
                const button = value.querySelector('button');
                if (button) icon(button, 'chevron-right');
            }
        } else if (fact.url) {
            const a = item.createEl('dd').createEl('a', {text: fact.value, cls: 'external-link',
                attr: {href: fact.url, target: '_blank', rel: 'noopener noreferrer'}});
            icon(a, 'arrow-up-right');
            options.scope.registerDomEvent(a, 'click', event => {
                if (!options.current()) event.preventDefault();
            });
        } else item.createEl('dd', {text: fact.value});
    }
    if (options.kind === 'movie') registerGeneratedMovieDetails(list, options.current);
}

const mounted = new WeakMap<HTMLElement, HTMLElement>();

/** The host owns admission, the end-of-note slot and its lifetime. Never
 * replace a sibling, render user Markdown a second time or read a file here. */
export function mountTitleNoteBody(root: HTMLElement, options: TitleNoteOptions): void {
    const {kind, text, fm, file, current, scope, includes = () => true} = options;
    if ((kind !== 'movie' && kind !== 'book') || !current()) return;
    const model = titleNoteBody(kind, text, fm, file.path, options.explicitPlacement, kind === 'movie' ? customMovieDetails(options.app) : undefined,
        kind === 'book' && widgetEnabled(options.app, 'book', 'reading-log.progress'),
        kind === 'book' && includes('details') ? titleAdditions(options.app,kind,fm) : undefined,
        widgetEnabled(options.app,kind,'details.first'), widgetEnabled(options.app,kind,'review.grade'),
        kind==='book'?titleProfile(options.app,kind):undefined);
    const showEvents = model.events.length && includes(kind === 'movie' ? 'history' : 'reading-log');
    const showDetails = model.facts.length && includes('details');
    const previous = mounted.get(root);
    if (!showEvents && !showDetails) {
        previous?.remove();
        mounted.delete(root);
        return;
    }
    const body = root.ownerDocument.createElement('div');
    body.className = 'library-title-body library-kit fd';
    if (showEvents) {
        const {heading, host} = section(body, model.historyLabel);
        scope.register(mountCustomize(options.app,heading,kind==='movie'?'history':'reading-log',kind,current));
        if (kind === 'movie') watches(host, model.events, options.app);
        else readings(host, model.events, options.app);
    }
    if (showDetails) {
        const {heading, host} = section(body, model.factsLabel);
        scope.register(mountDetails(options.app,heading,kind,current,!!options.movieGenre));
        details(host, model.facts,
        {...options, current: () => mounted.get(root) === body && body.parentElement === root && current()});
    }
    if (!current()) return;
    previous?.remove();
    mounted.set(root, body);
    root.append(body);
    if (showEvents && kind === 'movie' && options.explicitPlacement && model.events.length === 1) {
        const event = model.events[0];
        if (event.label === 'Watched' && event.note) registerWatch(body, file, fm, event.date, event.note, scope, current);
    }
    scope.register(() => {
        if (mounted.get(root) === body) mounted.delete(root);
        body.remove();
    });
}
