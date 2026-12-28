import {bookPagePercent} from './book-progress-model';
import {displayDate, durationText} from './display-format';
import {chipWhen} from './header-dates';
import {button} from './kit/button';
import {icon} from './kit/icon';
import {episodeLead, episodeSequence, recordFacts} from './media-record';
import {guideCatalog, vertigo2019} from './setup-guide-catalog';
import {drawGuideCover, drawGuideStill} from './setup-guide-images';
import {guideAirDates, guideEpisodes, guideFolder, guidePages, guideRecord, type GuideContext, type GuideExample} from './setup-guide-model';
import {mountGuideGrade, mountGuideMore, mountGuideStatus} from './setup-guide-status';
import {tvEpisodeCode} from './tv-schema';

type Item = Readonly<GuideExample>;

function headlineFacts(item: Item): string[] {
    if (item.manual) return [];
    switch (item.medium) {
        case 'movie': {
            const film = item.id === 'alternate' ? vertigo2019 : guideCatalog.movie;
            return [durationText(film.runtime * 60000), film.genres.join(', ')];
        }
        case 'tv': {
            const show = guideCatalog.tv;
            return [show.network, show.seasons + ' seasons', show.episodes + ' episodes'];
        }
        case 'book':
            return [guideCatalog.book.format, guideCatalog.book.publisher, ...recordFacts('book',
                {Pages: guidePages, 'Current Page': item.page}, item.status === 'Reading' ? 'In Progress' : item.status)];
        case 'game':
            return [guideCatalog.game.genres.join(', ')];
    }
}

function identity(header: HTMLElement, ctx: GuideContext) {
    const {example: item, signal} = ctx;
    const {id, medium, title, year, creator, favorite} = item;
    const crumbs = header.createEl('nav', {cls: 'library-header-crumbs', attr: {'aria-label': 'Library navigation'}});
    for (const name of guideFolder(medium).split('/')) {
        if (crumbs.childElementCount) crumbs.createSpan({cls: 'lh-sep', text: '›'});
        crumbs.createSpan('lh-crumb').createSpan({cls: 'lh-crumb-label', text: name});
    }
    const group = header.createDiv('library-header-id');
    const cover = group.createDiv('library-header-cover');
    if (item.manual) {
        cover.addClass('is-typographic');
        icon(cover, {movie: 'film', tv: 'tv', book: 'book-open', game: 'gamepad-2'}[medium], 'lh-typo-icon');
    } else drawGuideCover(cover, medium, id === 'alternate');

    const text = group.createDiv('library-header-text');
    const heading = text.createEl('h1', {cls: 'library-header-title', text: title});
    if (title.length > 32) heading.addClass('is-long');
    if (year) {
        const end = medium === 'tv' && !item.manual ? '–' + guideCatalog.tv.ended.slice(0, 4) : '';
        heading.createSpan({cls: 'library-header-year', text: ' ' + year + end});
    }
    if (creator) text.createDiv('lh-record-byline').createSpan({cls: 'lh-credit', text: creator});
    const options = text.createDiv('lh-record-options');
    const heart = button(options, {
        kind: 'quiet', label: 'Favourite', icon: 'heart', signal,
        onClick: () => ctx.save({favorite: !favorite}, favorite ? 'Removed from favourites' : 'Added to favourites'),
    });
    heart.addClass('library-header-chip', 'is-favorite');
    heart.toggleClass('is-on', !!favorite);
    heart.setAttr('aria-pressed', String(!!favorite));
    heart.setAttr('aria-label', favorite ? 'Remove from favourites' : 'Add to favourites');
    heart.querySelector('.fd-icon')?.classList.add('lh-chip-icon');
    heart.querySelector('.fd-btn__label')?.classList.add('lh-chip-label');
    mountGuideMore(options, ctx);
    const facts = text.createDiv('library-header-facts');
    for (const fact of headlineFacts(item)) facts.createSpan({cls: 'lh-fact', text: fact});
    return {group, text};
}

function marks(host: HTMLElement, ctx: GuideContext) {
    const chips = host.createDiv('library-header-chips');
    const {platform, medium, status, started, lastFinished, log} = ctx.example;
    const recent = medium === 'movie' ? log[0]?.split(' · ')[0] : '';
    const end = recent && displayDate(recent) ? recent : lastFinished ?? '';
    const when = chipWhen(medium, status, {start: started ?? '', end});
    mountGuideStatus(chips, ctx, when?.menu);
    const anchor = chips.querySelector<HTMLElement>('.is-status');
    if (when && anchor) {
        anchor.addClass('has-when');
        const date = anchor.createSpan('lh-chip-when');
        date.createSpan({cls: 'lh-chip-dot', text: '·'});
        date.createSpan({cls: 'lh-chip-date', text: when.text});
        anchor.querySelector('.lh-chip-caret')?.before(date);
        anchor.setAttr('aria-label', 'Status ' + status + ', ' + when.text);
    }
    mountGuideGrade(chips, ctx);
    if (platform) chips.createSpan({cls: 'library-header-chip is-static is-platform', text: platform});
}

function season(group: HTMLElement, controls: HTMLElement, item: Item) {
    const rows = guideEpisodes.map((title, index) => ({
        n: index + 1, code: tvEpisodeCode(1, index + 1), title,
        watched: index < item.episode, aired: guideAirDates[index], runtime: '',
    }));
    const next = canWatch(item) ? rows[item.episode] : undefined;
    const count = 'Season 1 · ' + item.episode + ' of ' + rows.length + ' watched';
    if (next) episodeLead(group, next, '', count, false);
    else group.createDiv({cls: 'lh-record-counts', text: count});
    episodeSequence(controls.createDiv('library-header-progress lh-record-progress'), rows, next);
}

function progress(group: HTMLElement, text: HTMLElement, controls: HTMLElement, ctx: GuideContext) {
    const {example: item} = ctx;
    const {medium, page, minutes, status} = item;
    if (medium === 'movie') return marks(controls, ctx);
    const book = medium === 'book' && page > 0 && status !== 'Finished';
    const game = medium === 'game' && minutes > 0 && status === 'In progress';
    if (book || game) {
        const line = text.createDiv('library-header-progress');
        marks(line, ctx);
        if (book && item.manual) line.createDiv({cls: 'lh-progress-label', text: 'Page ' + page});
        else if (book) {
            const bar = line.createDiv('lh-bar');
            bar.setCssProps({'--lh-progress': String(page / guidePages)});
            bar.createDiv();
            line.createDiv({cls: 'lh-progress-label', text: 'Page ' + page + ' of ' + guidePages});
            line.createSpan({cls: 'lh-progress-percent', text: bookPagePercent(page, guidePages) + '%'});
        } else line.createDiv({cls: 'lh-progress-label', text: durationText(minutes * 60000) + ' played'});
    } else marks(group, ctx);
    if (medium === 'tv' && !item.manual) season(group, controls, item);
}

function canWatch(item: Item) {
    return !item.manual && item.episode < guideEpisodes.length && item.status !== 'Finished' && item.status !== 'Abandoned';
}

function primaryLabel(item: Item) {
    const {medium, status} = item;
    switch (medium) {
        case 'movie': return status === 'Watched' || item.log.length ? 'Log rewatch…' : 'Log watch…';
        case 'game': return status === 'In progress' ? 'Log session…' : status === 'Finished' ? 'Play again…' : 'Start playing…';
        case 'book': return status === 'Finished' ? 'Read again…' : 'Update progress…';
        case 'tv': return canWatch(item) ? 'Mark S1 E' + (item.episode + 1) + ' watched' : '';
    }
}

function noteActions(controls: HTMLElement, ctx: GuideContext) {
    const {example: item, signal} = ctx;
    const tools = controls.createDiv('library-header-tools');
    function tool(label: 'Quick note' | 'Stills', symbol: string, active: boolean, view: 'quick-note' | 'stills') {
        const control = button(tools, {kind: 'quiet', icon: symbol, label, signal, onClick: () => ctx.go(view)});
        control.addClass('library-header-tool');
        control.dataset.tool = label === 'Quick note' ? 'Note' : label;
        control.toggleClass('is-on', active);
        control.querySelector('.fd-icon')?.classList.add('lh-btn-icon');
        control.querySelector('.fd-btn__label')?.classList.add('lh-tool-label');
    }
    tool('Quick note', 'sticky-note', !!item.note?.trim(), 'quick-note');
    if (item.id === 'movie' && !item.manual) {
        const selected = item.images.length > 0;
        tool('Stills', selected ? 'images' : 'image-plus', selected, 'stills');
    }
    const label = primaryLabel(item);
    if (label) {
        const actions = controls.createDiv('library-header-actions');
        button(actions, {label, kind: 'primary', signal, onClick: () => ctx.go('activity')})
            .addClass('mod-cta', 'library-header-primary');
    }
}

function section(body: HTMLElement, title: string) {
    const part = body.createEl('section');
    part.createEl('h2', {text: title});
    return part.createDiv('title-record');
}

function history(body: HTMLElement, item: Item) {
    const {medium, log, started} = item;
    if (!log.length && !started) return;
    const records = section(body, {movie: 'Watch history', book: 'Reading log', game: 'Session journal', tv: 'History'}[medium]);
    const entries = medium === 'book' && started && !log.some(entry => entry.includes('Started ' + displayDate(started)))
        ? [...log, started + ' · Started'] : log;
    for (const entry of entries) {
        const date = entry.split(' · ')[0];
        const shown = displayDate(date) || (/^\d{1,2} [A-Z][a-z]{2} \d{4}$/u.test(date) ? date : '');
        const row = records.createDiv('title-reading');
        if (shown && entry.startsWith(date + ' · ')) {
            row.createSpan({text: entry.slice(date.length + 3)});
            const time = row.createEl('time', {text: shown});
            if (date !== shown) time.setAttr('datetime', date);
        } else row.createSpan({text: entry});
    }
}

function noteBody(root: HTMLElement, item: Item) {
    const body = root.createDiv('library-title-body library-kit fd');
    const {medium, images, note} = item;
    if (note?.trim()) {
        // Use the Reading view callout skin without resolving Markdown, embeds or vault links.
        const wrapper = body.createDiv('library-has-header library-quick-note-section');
        const host = wrapper.createDiv('library-quick-note-host library-quick-note');
        host.setAttr('data-folio-appearance', root.dataset.folioAppearance ?? 'obsidian');
        const callout = host.createDiv({cls: 'callout', attr: {'data-callout': 'quick-note'}});
        callout.createDiv('callout-title').createDiv({cls: 'callout-title-inner', text: 'Quick note'});
        callout.createDiv('callout-content').createEl('p', {cls: 'ls-note-writing', text: note});
    }
    if (!item.manual && images.length && (item.id === 'movie' || item.id === 'game') && (medium === 'movie' || medium === 'game')) {
        const gallery = section(body, medium === 'game' ? 'Screenshots' : 'Stills');
        gallery.addClass('ls-note-gallery');
        for (const choice of images) {
            if (choice !== 'left' && choice !== 'right') continue;
            const frame = gallery.createDiv();
            drawGuideStill(frame, medium, choice);
            frame.setAttr('role', 'img');
            frame.setAttr('aria-label', item.title + (medium === 'game' ? ' screenshot ' : ' still ') + (choice === 'left' ? '1' : '2'));
        }
    }
    history(body, item);
    const {rows} = guideRecord(item);
    if (rows.length) {
        const list = section(body, 'Details').createEl('dl');
        for (const [name, value] of rows) {
            const pair = list.createDiv('title-fact');
            pair.createEl('dt', {text: name});
            pair.createEl('dd', {text: value});
        }
    }
}

function hint(item: Item) {
    const {medium, manual, status, images, local, log} = item;
    const action = primaryLabel(item);
    const search = 'Use Search to find another title.';
    switch (medium) {
        case 'movie':
            if (log.length && status === 'Watched') return 'Watch history shows each viewing. ' + search;
            return 'Select ' + status + ' to change the status, or choose ' + action;
        case 'tv':
            if (manual) return 'Select ' + status + ' to change the status. Manual series have no episode guide.';
            if (status === 'Finished' || status === 'Abandoned') return 'Select ' + status + ' to change the status. ' + search;
            if (!action) return 'Season 1 is complete. ' + search;
            return 'Choose ' + action + ' to record the date.';
        case 'book':
            if (status === 'Finished') return 'Choose Reading to start over or ' + action + ' to log another finish.';
            if (log.length && status === 'Reading') return 'Your reading log shows each update. ' + search;
            return 'Choose ' + action + ' to save your page.';
        case 'game':
            if (!manual && local) return 'Artwork holds local posters. Screenshots go in their own folder.';
            if (!manual && images.length) return 'Find the poster under More (…).';
            if (status === 'In progress' || status === 'Finished') return 'Choose ' + action + ' or use Search to find another title.';
            if (!manual) return 'Open More (…) to add screenshots.';
            return 'Select ' + status + ' to change the status, or choose ' + action;
    }
}

/** The guide owns only this in-memory note. Reuse the Reading view layout
 * without mounting a file, resolving links or registering live page actions. */
export function mountGuideNote(parent: HTMLElement, ctx: GuideContext): void {
    const {example: item} = ctx;
    ctx.hint(hint(item));
    const appearance = parent.closest('[data-folio-appearance]')?.getAttribute('data-folio-appearance') ?? 'obsidian';
    const root = parent.createEl('article', {cls: 'ls-note', attr: {'data-folio-appearance': appearance}});
    const header = root.createDiv('library-header library-ui');
    header.setAttr('data-folio-appearance', appearance);
    header.setAttr('data-library-header-kind', item.medium === 'tv' ? 'tv-show' : item.medium);
    if (item.medium !== 'movie') header.addClass('library-title-panel');
    const {group, text} = identity(header, ctx);
    const controls = header.createDiv('lh-record-controls');
    progress(group, text, controls, ctx);
    noteActions(controls, ctx);
    noteBody(root, item);
}
