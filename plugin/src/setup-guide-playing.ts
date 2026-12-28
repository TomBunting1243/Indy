import {SettingGroup} from 'obsidian';
import {displayDate, displayGrade} from './display-format';
import {validReleaseDay} from './finish-date-default';
import type {FinishRow, FinishScreen, FinishSpec} from './finish-sheet';
import {gameNotesError, gameReviewError} from './game-library-edits';
import {GRADES} from './media-lens-schemas';
import {movieViewingNoteError} from './movie-viewing-note';
import {guideCatalog, vertigo2019} from './setup-guide-catalog';
import type {GuideContext, GuideExample, GuideWatchDraft} from './setup-guide-model';
import {guideFinish, guideToday, pickerWatchFields} from './setup-guide-playing-sheet';
import {guideThumbnails} from './setup-guide-thumbnails';
import {CHOOSE_THEATER, serviceName, WATCH_MODES} from './watch-source';

const grades: FinishRow['options'] = [['', 'No grade'], ...GRADES.map(g => [g, displayGrade(g)] as const)];
const line = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(' · ');

/** Picker drafts are data only. A note-initiated watch never reads or changes them. */
export function createGuideWatch(ctx: GuideContext, item: Readonly<GuideExample>) {
    const picker = ctx.state.view === 'add';
    const adding = picker || !item.inLibrary;
    const rewatch = item.inLibrary && (item.status === 'Watched' || item.log.length > 0);
    const title = rewatch ? 'Log rewatch' : 'Log watch';
    const today = guideToday();
    const initial: GuideWatchDraft = {
        title: item.title,
        date: today, mode: '', name: '', theater: '', grade: rewatch ? '' : item.grade ?? '',
        favorite: Boolean(item.favorite), review: '', notes: '', later: false,
    };
    const drafts = adding ? (ctx.state.add.watchDrafts ??= {}) : undefined;
    const pending = drafts?.[item.id];
    const d = pending?.title === item.title ? pending : initial;
    if (drafts) drafts[item.id] = d;
    const error = () => {
        if (!validReleaseDay(d.date, today)) return 'Choose a valid date on or before today.';
        if (d.mode === 'Service or format' && !serviceName(d.name)) return d.name.trim() ? 'Use a name without links, brackets or vertical bars.' : 'Enter a name.';
        if (d.mode === 'Theater' && !d.theater) return CHOOSE_THEATER;
        return movieViewingNoteError(d.notes);
    };
    const valid = () => !ctx.signal.aborted && !error();
    function save() {
        if (!valid() || (picker && ctx.state.add.destination !== 'Completed')) return;
        const source = d.mode === 'Theater' ? d.theater : d.mode ? serviceName(d.name) : '';
        const entry = line(d.date, rewatch ? 'Rewatched' : 'Watched', source, displayGrade(d.grade), d.review.trim(),
            d.notes.trim(), d.later && !d.review.trim() ? 'Review later' : '');
        // Match the history table: a same-day repeat goes before the earlier entry.
        const log = [...item.log];
        const index = log.findIndex(previous => previous.slice(0, 10) <= d.date);
        log.splice(index < 0 ? log.length : index, 0, entry);
        const patch = {status: 'Watched', grade: rewatch ? item.grade : item.grade || d.grade, favorite: d.favorite, log};
        const message = item.title + (rewatch ? ' · Rewatch logged' : ' · Watch logged');
        if (adding) {
            // Manual activity receives a record with its quick note already applied.
            const quick = picker ? ctx.state.add.quickNotes?.[item.id]?.trim() : '';
            const note = quick ? [item.note, quick].filter(Boolean).join('\n') : item.note;
            ctx.add({...item, ...patch, inLibrary: true, note}, item.inLibrary ? message : item.title + ' · Watched');
        } else ctx.save(patch, message);
    }
    function mount(parent: HTMLElement, changed?: () => void, compact = false) {
        const record = item.manual ? undefined : item.id === 'alternate' ? vertigo2019 : guideCatalog.movie;
        const image = item.manual ? undefined : item.id === 'alternate' ? guideThumbnails.alternate : guideThumbnails.movie;
        const primaryText = adding ? title : 'Save';
        let screen: FinishScreen;
        const refresh = () => {
            const message = error();
            screen.setError(message);
            if (!picker) screen.setPrimary(primaryText, !message);
        };
        function bind<K extends Exclude<keyof GuideWatchDraft, 'title'>>(key: K) {
            return (value: GuideWatchDraft[K]) => {
                if (ctx.signal.aborted || !screen.root.isConnected || screen.root.closest('[hidden], [inert]')) return;
                d[key] = value;
                if (key === 'mode') {
                    screen.show('service', d.mode === 'Service or format');
                    screen.show('theater', d.mode === 'Theater');
                }
                refresh();
                changed?.();
            };
        }
        const spec: FinishSpec = {
            heading: title, title: item.title, year: item.year ? String(item.year) : '', image, icon: 'film',
            meta: line(item.creator, record?.match[1][1]), primaryText, onPrimary: save,
            groups: [[
                {key: 'date', name: 'Watched', type: 'date', max: today, value: d.date,
                    release: item.id === 'alternate' ? vertigo2019.released : undefined, onChange: bind('date')},
                {key: 'mode', name: 'Watched on', type: 'dropdown', value: d.mode,
                    options: [['', 'Not recorded'], ...WATCH_MODES.map(value => [value, value] as const)], onChange: bind('mode')},
                {key: 'service', name: 'Name', type: 'text', placeholder: 'Enter a name', value: d.name,
                    hidden: d.mode !== 'Service or format', onChange: bind('name')},
                {key: 'theater', name: 'Theater', type: 'dropdown', options: [['', CHOOSE_THEATER], ['Castro Theatre', 'Castro Theatre · Sample']],
                    value: d.theater, hidden: d.mode !== 'Theater', onChange: bind('theater')},
                {key: 'grade', name: 'Grade', type: 'dropdown', options: grades, value: d.grade, onChange: bind('grade')},
                {key: 'favorite', name: 'Favourite', type: 'toggle', value: d.favorite, onChange: bind('favorite')},
            ]],
            review: [
                {key: 'review', name: 'Review', rows: adding ? 3 : 4, value: d.review, onChange: bind('review')},
                {key: 'notes', name: 'Viewing notes', rows: 2, value: d.notes, placeholder: adding ? 'Format, crowd, seat…' : undefined, onChange: bind('notes')},
            ],
        };
        screen = picker ? pickerWatchFields(parent, spec, compact) : guideFinish(parent, ctx, spec);
        screen.settings.date.controlEl.querySelector('input')!.required = true;
        if (adding && (!item.manual || picker)) {
            const group = screen.root.createDiv({cls: 'library-finish-group'});
            screen.error.before(group);
            new SettingGroup(group).addSetting(setting => setting.setName('Review later').addToggle(toggle => {
                toggle.toggleEl.setAttribute('aria-label', 'Review later');
                toggle.setValue(d.later).onChange(bind('later'));
            }));
        }
        refresh();
    }
    return {title, valid, save, mount};
}

export function mountGuidePlaying(parent: HTMLElement, ctx: GuideContext): void {
    if (ctx.example.medium === 'movie') {
        ctx.hint('Choose when you watched, then add a grade or a note about this viewing.');
        createGuideWatch(ctx, ctx.example).mount(parent);
    } else game(parent, ctx);
}

function game(parent: HTMLElement, ctx: GuideContext) {
    const item = ctx.example;
    const today = guideToday();
    const playing = item.status === 'In progress';
    const fullFinish = ctx.state.view === 'finish';
    const session = playing && !fullFinish;
    const again = !fullFinish && item.status === 'Finished';
    const heading = fullFinish ? playing ? 'Finish playthrough' : 'Log finished'
        : session ? 'Log session' : again ? 'Play again' : 'Start playing';
    const primary = fullFinish || session ? 'Save' : again ? 'Start playthrough' : 'Start';
    const finishFrom = playing ? item.lastPlayed || item.started : undefined;
    let date = today, platform = item.platform ?? '', grade = item.grade ?? '';
    let hours = '', review = '', notes = '', finishing = false;
    let screen: FinishScreen;
    const rows: FinishRow[] = [];
    const minimum = () => fullFinish || finishing ? finishFrom : session ? item.started : item.lastFinished;
    const hundredths = () => Math.round(Number(String(Number(hours)) + 'e2'));
    const error = () => {
        if (!validReleaseDay(date, today)) return 'Choose a date no later than today.';
        const first = minimum();
        if (first && date < first) return 'Choose ' + displayDate(first) + ' or a later date.';
        if (session && !finishing && hours) {
            const count = hundredths();
            if (count <= 0) return 'Enter at least 0.005 hours for this session.';
            if (!Number.isSafeInteger(count) || !Number.isSafeInteger(count + Math.round(item.minutes * 100 / 60))) return 'The total hours are too large.';
        }
        return gameNotesError(notes) || gameReviewError(review);
    };
    const sync = () => {
        const message = error();
        screen.setError(message);
        screen.setPrimary(finishing ? 'Finish playthrough' : primary, !message && (!session || finishing || Boolean(hours)));
    };
    if (session && item.started && finishFrom) {
        rows.push({key: 'action', name: 'Action', type: 'dropdown', value: 'session',
            options: [['session', 'Log session'], ['finish', 'Finish this playthrough']],
            onChange: (value: string, setting) => {
                const input = screen.settings.hours.controlEl.querySelector('input')!;
                if (value === 'finish' && (hours || notes || input.validity.badInput)) {
                    setting.controlEl.querySelector<HTMLSelectElement>('select[aria-label="Action"]')!.value = 'session';
                    screen.setError('Save this session first or clear Hours and Notes before finishing.');
                    return;
                }
                finishing = value === 'finish';
                const field = screen.settings.date;
                const name = finishing ? 'Finished' : 'Played';
                field.setName(name);
                const picker = field.controlEl.querySelector('input')!;
                picker.setAttribute('aria-label', name);
                picker.min = minimum() ?? '';
                screen.show('hours', !finishing);
                screen.root.querySelector<HTMLElement>('.library-finish-group.is-review')!.hidden = finishing;
                sync();
            }});
    }
    const release = fullFinish && !item.manual && !item.log.length ? guideCatalog.game.humbleRelease : undefined;
    rows.push({key: 'date', name: fullFinish ? 'Finished' : session ? 'Played' : 'Started', type: 'date',
        value: date, min: minimum(), max: today, release, onChange: (v: string) => {date = v; sync();}});
    if (!playing && !item.manual) {
        const options: Array<[string, string]> = guideCatalog.game.platforms.map(p => [p, p]);
        if (!platform) options.unshift(['', 'Not set']);
        rows.push({key: 'platform', name: 'Platform', type: 'dropdown', options, value: platform, onChange: (v: string) => {platform = v;}});
    }
    if (session) rows.push({key: 'hours', name: 'Hours', type: 'number', min: 0, step: 0.25, placeholder: '1.5',
        onChange: (v: string) => {hours = v; sync();}});
    if (fullFinish) rows.push({key: 'grade', name: 'Grade', type: 'dropdown', options: grades, value: grade, onChange: (v: string) => {grade = v;}});
    const writing: FinishRow[] = [];
    if (fullFinish) writing.push({key: 'review', name: 'Review', rows: 4, onChange: (v: string) => {review = v; sync();}});
    writing.push({key: 'notes', name: 'Notes', rows: 3, placeholder: session ? 'How it went' : 'Notes', onChange: (v: string) => {notes = v; sync();}});
    ctx.hint(fullFinish ? 'Choose when you finished and add a grade or review if you like.'
        : session ? 'Enter the hours you played this session, or choose Finish this playthrough.'
            : 'Choose the day you started to move the game to In progress.');
    screen = guideFinish(parent, ctx, {
        heading, icon: 'gamepad-2', image: item.manual ? undefined : guideThumbnails.game,
        meta: line(item.creator, playing ? platform : ''), groups: [rows], review: writing, primaryText: primary,
        onPrimary: () => {
            if (error() || (session && !finishing && !hours)) {sync(); return;}
            let patch: Partial<GuideExample>, entry: string, message: string;
            if (fullFinish || finishing) {
                entry = line(date, 'Finished', fullFinish ? displayGrade(grade) : '', review.trim(), notes.trim());
                patch = {status: 'Finished', lastFinished: date, grade: grade || item.grade, platform};
                message = 'Playthrough finished';
            } else if (session) {
                const played = hundredths() / 100;
                entry = line(date, 'Session', played + ' h', notes.trim());
                patch = {minutes: (Math.round(item.minutes * 100 / 60) + hundredths()) * 60 / 100,
                    lastPlayed: item.lastPlayed && item.lastPlayed > date ? item.lastPlayed : date};
                message = 'Session logged';
            } else {
                entry = line(date, 'Started', platform, notes.trim());
                patch = {status: 'In progress', started: date, lastPlayed: undefined, platform};
                message = 'Playing';
            }
            const change = {...patch, log: [entry, ...item.log]};
            if (item.inLibrary) ctx.save(change, line(item.title, message));
            else ctx.add({...item, ...change, inLibrary: true}, line(item.title, message));
        },
    });
    sync();
}
