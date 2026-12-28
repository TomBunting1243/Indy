import {bookPagePercent} from './book-progress-model';
import {displayDate, displayGrade, MARK_FINISHED} from './display-format';
import {validReleaseDay} from './finish-date-default';
import type {FinishRow, FinishScreen} from './finish-sheet';
import {button} from './kit/button';
import {GRADES} from './media-lens-schemas';
import {guideCatalog} from './setup-guide-catalog';
import {guideAirDates, guideEpisodes, guidePages, type GuideContext, type GuideExample} from './setup-guide-model';
import {guideFinish, guideToday} from './setup-guide-playing-sheet';
import {guideThumbnails} from './setup-guide-thumbnails';
import {tvEpisodeCode} from './tv-schema';

const line = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');

function record(ctx: GuideContext, patch: Partial<GuideExample>, message: string) {
    if (ctx.signal.aborted) return;
    if (ctx.example.inLibrary) ctx.save(patch, message);
    else ctx.add({...ctx.example, ...patch, inLibrary: true}, message);
}

function setValidity(screen: FinishScreen, message: string) {
    screen.setError(message);
    screen.setPrimary('', !message);
    return !message;
}

function dateError(value: string): string {
    return validReleaseDay(value, guideToday()) ? '' : 'Choose a date no later than today.';
}

// The native progress sheet uses a plain, optional Started date, unlike the finish sheet.
function progress(parent: HTMLElement, ctx: GuideContext) {
    const item = ctx.example, pages = item.manual ? 0 : guidePages;
    let page = item.page, started = item.started ?? '', note = '';
    const inRange = () => Number.isSafeInteger(page) && page >= 0 && (!pages || page <= pages);
    const description = () => {
        if (!inRange()) return pages ? 'Enter a whole number from 0 to ' + pages + '.' : 'Enter a whole number of 0 or more.';
        if (!pages) return 'You can log pages now. To see a percentage, set Pages in Properties.';
        if (page === pages) return 'of ' + pages + ' · finished';
        return line('of ' + pages, bookPagePercent(page, pages) + '%', (pages - page) + ' to go');
    };
    ctx.hint(pages ? 'Enter your current page or use page ' + pages + ' to finish the book.' : 'Enter the page you reached.');
    const screen: FinishScreen = guideFinish(parent, ctx, {
        heading: 'Update progress', labelFields: true, quickDates: false,
        image: item.manual ? '' : guideThumbnails.book, icon: 'book-open', meta: item.creator,
        groups: [[
            {key: 'page', name: 'Current page', cls: 'ls-reading-page', type: 'number', min: 0, ...(pages ? {max: pages} : {}), step: 1,
                value: page, desc: description(), onChange: (value: string, setting) => {
                    page = value.trim() ? Number(value) : NaN;
                    setting.setDesc(description());
                    validate();
                }},
            {key: 'started', name: 'Started', type: 'date', value: started, max: guideToday(),
                onChange: (value: string) => {started = value; validate();}},
        ]],
        review: {key: 'note', name: 'Note', placeholder: 'Add a reading log entry', rows: 2,
            value: '', onChange: (value: string) => {note = value;}},
        primaryText: 'Save', onPrimary: () => {
            if (!validate()) return;
            const finished = pages > 0 && page === pages;
            const entry = line(displayDate(guideToday()), 'Page ' + page, finished ? 'Finished' : '',
                finished && started ? 'Started ' + displayDate(started) : '', note.trim());
            const log = item.log[0] === entry && item.page === page ? item.log : [entry, ...item.log];
            record(ctx, {page, started, status: finished ? 'Finished' : 'Reading', log,
                ...(finished ? {lastFinished: guideToday()} : {})}, item.title + ' → p. ' + page);
        },
    });
    const field = screen.root.querySelector<HTMLInputElement>('input[type="number"]');
    const hint = field?.closest('.setting-item')?.querySelector<HTMLElement>('.setting-item-description');
    if (field && hint) {
        hint.id ||= 'ls-guide-page-description';
        hint.setAttribute('role', 'status');
        field.setAttribute('aria-describedby', hint.id);
    }
    function validate(): boolean {
        const message = started ? dateError(started) : '';
        field?.setAttribute('aria-invalid', String(!inRange()));
        screen.setError(message);
        screen.setPrimary('', inRange() && !message);
        return inRange() && !message;
    }
    validate();
}

// Marking the show finished is separate from logging one episode. Never infer episode watches.
function finish(parent: HTMLElement, ctx: GuideContext) {
    const item = ctx.example, book = item.medium === 'book';
    const readingAgain = book && (item.status === 'Finished' || !!item.lastFinished);
    const heading = book ? (readingAgain ? 'Read again' : 'Log finished') : MARK_FINISHED;
    const {network, seasons, premiered} = guideCatalog.tv;
    const release = !book && !item.manual && !item.lastFinished && (!item.started || item.started <= premiered) ? premiered : undefined;
    let date = guideToday(), grade = item.grade ?? '', favorite = !!item.favorite, review = '';
    const earliest = book && item.status !== 'Finished' ? item.started : undefined;
    const validate = () => setValidity(screen, dateError(date) ||
        (earliest && date < earliest ? 'Choose a finish date on or after ' + displayDate(earliest) + '.' : ''));
    const grades: [string, string][] = [['', book && grade ? 'Keep ' + displayGrade(grade) : 'No grade']];
    for (const value of GRADES) grades.push([value, displayGrade(value)]);
    const rows: FinishRow[] = [
        {key: 'date', name: 'Finished', type: 'date', value: date, max: date, release,
            onChange: (value: string) => {date = value; validate();}},
        {key: 'grade', name: 'Grade', type: 'dropdown', value: grade, options: grades,
            onChange: (value: string) => {grade = value;}},
    ];
    if (book) rows.push({key: 'favorite', name: 'Favourite', type: 'toggle', value: favorite,
        onChange: (value: boolean) => {favorite = value;}});
    ctx.hint(readingAgain ? 'Log another finish here or choose Reading on the note to start over.' :
        book ? 'Choose the day you finished the book.' : 'This records a series finish and keeps individual episode dates unchanged.');
    const screen: FinishScreen = guideFinish(parent, ctx, {
        heading, labelFields: true, groups: [rows], icon: book ? 'book-open' : 'tv',
        image: item.manual ? '' : book ? guideThumbnails.book : guideThumbnails.tv,
        meta: book || item.manual ? item.creator : line(network, seasons + ' seasons'),
        review: {key: 'review', name: 'Review', rows: 4, value: '', onChange: (value: string) => {review = value;}},
        primaryText: book ? 'Save' : MARK_FINISHED, onPrimary: () => {
            if (!validate()) return;
            const label = readingAgain ? 'Read again' : 'Finished';
            const entry = line(displayDate(date), label, grade && displayGrade(grade),
                earliest ? 'Started ' + displayDate(earliest) : '', review.trim());
            record(ctx, {
                status: 'Finished', grade: grade || item.grade, log: [entry, ...item.log],
                lastFinished: book && item.lastFinished && item.lastFinished > date ? item.lastFinished : date,
                ...(book ? {favorite, page: item.manual ? item.page : guidePages,
                    started: item.manual || item.status === 'Finished' ? undefined : item.started} : {}),
            }, line(item.title + ' → ' + label, grade && displayGrade(grade)));
        },
    });
}

function watch(parent: HTMLElement, ctx: GuideContext) {
    const item = ctx.example, index = item.episode;
    const name = guideEpisodes[index], aired = guideAirDates[index];
    let date = guideToday();
    if (item.manual || !name || !validReleaseDay(aired, date)) {
        ctx.hint('Return to the show to see its watch history.');
        const empty = parent.createDiv('ls-reading-empty');
        empty.createEl('p', {text: item.manual || index < guideEpisodes.length ? 'No unwatched episode with a confirmed air date is available yet.' :
            'All season 1 episodes in this sample are watched.'});
        button(empty, {label: 'Back', kind: 'secondary', signal: ctx.signal, onClick: () => ctx.back()});
        return;
    }
    const code = tvEpisodeCode(1, index + 1);
    ctx.hint('Choose the day you watched this episode.');
    const screen: FinishScreen = guideFinish(parent, ctx, {
        heading: 'Mark episode watched', title: name, year: '', image: '', labelFields: true,
        meta: line(item.title, code, 'Aired ' + displayDate(aired)),
        groups: [[{key: 'date', name: 'Watched', type: 'date', value: date, max: date, release: aired,
            onChange: (value: string) => {date = value; setValidity(screen, dateError(date));}}]],
        primaryText: 'Mark watched', onPrimary: () => {
            if (!setValidity(screen, dateError(date))) return;
            const entry = line(displayDate(date), code, name);
            record(ctx, {episode: index + 1, log: [entry, ...item.log]}, name + ' watched');
        },
    });
    screen.root.addClass('ls-reading-episode');
}

export function mountGuideReading(parent: HTMLElement, ctx: GuideContext): void {
    if (ctx.state.view === 'finish') return finish(parent, ctx);
    if (ctx.example.medium === 'tv') return watch(parent, ctx);
    if (ctx.example.status === 'Finished') return finish(parent, ctx);
    progress(parent, ctx);
}
