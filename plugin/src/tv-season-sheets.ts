import {guardDraft, type DraftGuard} from './draft-guard';
import {MobileModal, MobileFuzzySuggestModal} from './mobile-sheet';



import {ButtonComponent, Notice, SettingGroup, type App, type FuzzyMatch, type Setting, type TFile} from 'obsidian';
import {GRADES} from './media-lens-schemas';
import {displayDate, displayGrade} from './display-format';
import {tvToday, validateTvDate} from './tv-writer';
import {attachQuickDates} from './quick-dates';
import {finishArt} from './finish-identity';

export interface PickerEpisode {n: number; title: string; code: string; aired: string; watched: boolean; watchedDate: string; grade: string}

const shortDate = (iso: string) => displayDate(iso, false) || iso;
/** "watched 12 Oct · B+", "not watched", "airs 3 Nov". */
export function episodeState(e: PickerEpisode, aired: boolean): string {
    if (!aired) return e.aired ? `airs ${shortDate(e.aired)}` : 'not aired';
    return [e.watched ? (e.watchedDate ? `watched ${shortDate(e.watchedDate)}` : 'watched') : 'not watched', e.grade ? displayGrade(e.grade) : ''].filter(Boolean).join(' · ');
}
export class EpisodePicker extends MobileFuzzySuggestModal<PickerEpisode> {
    constructor(app: App, private readonly episodes: PickerEpisode[], private readonly isAired: (e: PickerEpisode) => boolean, private readonly choose: (e: PickerEpisode) => void, private readonly prompt?: string) {
        super(app);
        this.modalEl.addClass('library-tv-episode-picker');
        this.setPlaceholder(prompt ?? 'Review which episode?');
        this.emptyStateText = 'No episode matches';
    }
    getItems(): PickerEpisode[] {return this.episodes;}
    private code(e: PickerEpisode) {return this.prompt && e.code ? e.code : `E${e.n}`;}
    getItemText(e: PickerEpisode): string {return `${this.code(e)} ${e.title}`;}
    renderSuggestion(match: FuzzyMatch<PickerEpisode>, el: HTMLElement): void {
        const e = match.item;
        el.addClass('mod-complex');
        const content = el.createDiv({cls: 'suggestion-content'});
        content.createDiv({cls: 'suggestion-title', text: `${this.code(e)} · ${e.title}`});
        content.createDiv({cls: 'suggestion-note', text: episodeState(e, this.isAired(e))});
    }
    onChooseItem(e: PickerEpisode): void {this.choose(e);}
}

export interface DatesValue {started: string; finished: string}
export interface SeasonWatchedValue extends DatesValue {grade: string}

interface DateIssue {message: string; field?: keyof DatesValue}
function dateIssue(value: DatesValue, limits?: {latest: string; today: string}): DateIssue | undefined {
    for (const field of ['started', 'finished'] as const) {
        try {if (value[field]) validateTvDate(value[field]);}
        catch {return {field, message: 'Choose a valid date'};}
    }
    if (limits && !value.finished) return {field: 'finished', message: 'Choose when you finished'};
    // Only the ordering error belongs to whichever of the two dates was edited.
    if (value.started && value.finished && value.finished < value.started) return {message: 'Finished can’t be before Started'};
    if (limits && value.finished > limits.today) return {field: 'finished', message: 'Choose today or an earlier finish date.'};
    if (limits && value.finished < limits.latest) return {field: 'finished', message: 'Choose ' + (displayDate(limits.latest) || limits.latest) + ' or later to include all remaining aired episodes.'};
}

export function seasonDateError(value: DatesValue, latest: string, today: string): string {
    return dateIssue(value, {latest, today})?.message ?? '';
}
/** Reveal just the missing edge in the sheet, never scroll an enclosing note. */
function revealInSheet(root: HTMLElement, start: HTMLElement, end: HTMLElement): void {
    if (!root.isConnected || root.closest('[inert], .library-sheet-suspended')) return;
    const port = root.getBoundingClientRect(), top = start.getBoundingClientRect().top, bottom = end.getBoundingClientRect().bottom;
    if (!port.height) return;
    if (top < port.top || bottom - top > port.height) root.scrollTop += top - port.top;
    else if (bottom > port.bottom) root.scrollTop += Math.ceil(bottom - port.bottom);
}

let dateWarningId = 0;
abstract class TvActivitySheet extends MobileModal {
    protected abstract value: DatesValue;
    protected issue(): DateIssue | undefined {return dateIssue(this.value);}
    private readonly dates: Partial<Record<keyof DatesValue, HTMLInputElement>> = {};
    protected primary?: ButtonComponent;
    protected error!: HTMLElement;
    private clearDateWarning?: () => void;

    protected dateRow(name: string, key: keyof DatesValue, max?: string): (setting: Setting) => void {
        return setting => setting.setName(name).addText(text => {
            const input = this.dates[key] = text.inputEl;
            input.type = 'date';
            if (max) input.max = max;
            const commit = (day: string) => {
                this.value[key] = day;
                this.validate(input);
            };
            text.setValue(this.value[key]).onChange(day => {
                this.value[key] = day;
                this.validate();
            });
            input.addEventListener('change', () => commit(input.value));
            attachQuickDates(setting, text, undefined, new Date(), {pick: commit});
        });
    }
    protected validate(committed?: HTMLInputElement): void {
        const issue = this.issue(), message = issue?.message ?? '';
        const owner = issue?.field ? this.dates[issue.field] : committed;
        this.primary?.setDisabled(Boolean(message) || this.busy);
        if (!message || committed) {
            this.clearDateWarning?.();
            this.clearDateWarning = undefined;
        }
        if (committed && message && owner) {
            const field = owner, status = this.error;
            const description = field.getAttribute('aria-describedby');
            if (!status.id) status.id = 'library-tv-date-warning-' + ++dateWarningId;
            field.setAttribute('aria-describedby', [description, status.id].filter(Boolean).join(' '));
            field.setAttribute('aria-invalid', 'true');
            field.closest('.library-quick-date-navigator')?.after(status);
            this.clearDateWarning = () => {
                if (description === null) field.removeAttribute('aria-describedby');
                else field.setAttribute('aria-describedby', description);
                field.removeAttribute('aria-invalid');
                this.contentEl.insertBefore(status, this.contentEl.querySelector(':scope > .library-finish-actions'));
            };
        }
        this.error.textContent = message;
        if (committed && message && owner) revealInSheet(this.contentEl, owner.closest<HTMLElement>('.has-quick-dates') ?? owner, this.error);
    }
    protected draft?: DraftGuard;
    protected busy = false;
    protected closeAfterSave(): void {super.close();}
    close(): void {
        if (this.busy) return;
        if (this.draft) this.draft.dismiss(() => super.close());
        else super.close();
    }
    dispose(): void {this.draft?.dispose(); this.busy = false; super.dispose();}
    onClose(): void {this.draft?.dispose(); this.contentEl.empty();}
}
export class TvDatesSheet extends TvActivitySheet {
    protected value: DatesValue;
    constructor(app: App, private readonly options: {itemTitle: string; subtitle: string; image?: string; value: DatesValue; save: (value: DatesValue) => Promise<unknown>}) {
        super(app); this.value = {...options.value};
    }
    onOpen(): void {
        this.setTitle('Edit dates');
        this.modalEl.addClass('library-tv-native', 'library-finish-modal', 'library-ui');
        const root = this.contentEl; root.empty(); root.addClass('library-finish');
        const item = root.createDiv({cls: 'library-finish-item'}), art = item.createDiv({cls: 'library-finish-art'});
        // The bridge resolves TMDB or vault resources; preserve the platform's resource scheme.
        finishArt(art, this.options.image, 'tv');
        const identity = item.createDiv({cls: 'library-finish-identity'});
        identity.createEl('h3', {text: this.options.itemTitle});
        identity.createDiv({cls: 'library-finish-meta', text: this.options.subtitle});
        new SettingGroup(root.createDiv({cls: 'library-finish-group'})).addSetting(this.dateRow('Started', 'started')).addSetting(this.dateRow('Finished', 'finished'));
        this.error = root.createDiv({cls: 'library-finish-error', attr: {role: 'status'}});
        const actions = root.createDiv({cls: 'modal-button-container library-finish-actions'});
        this.primary = new ButtonComponent(actions).setButtonText('Save').setCta().onClick(() => {void this.submit();});
        this.draft = guardDraft(this, 'dates');
        this.validate();
    }
    private async submit(): Promise<void> {
        if (this.busy || this.draft?.confirming || this.issue()) return;
        this.busy = true; this.contentEl.inert = true; this.validate();
        try {await this.options.save({...this.value}); super.closeAfterSave();}
        catch (error) {
            this.error.textContent = error instanceof Error ? error.message : 'Couldn’t save';
            this.busy = false; this.contentEl.inert = false;
            if (this.modalEl.isConnected) this.primary?.setDisabled(Boolean(this.issue()));
        }
    }
}




export class SeasonWatchedSheet extends TvActivitySheet {
    protected value: SeasonWatchedValue;
    constructor(app: App, private readonly options: {itemTitle: string; subtitle: string; image?: string; value: SeasonWatchedValue; remaining: number; latest: string; save: (value: SeasonWatchedValue) => Promise<unknown>}) {
        super(app); this.value = {...options.value};
    }
    onOpen(): void {
        this.setTitle('Mark season watched');
        this.modalEl.addClass('library-tv-native', 'library-finish-modal', 'library-ui');
        const root = this.contentEl; root.empty(); root.addClass('library-finish');
        const item = root.createDiv({cls: 'library-finish-item'}), art = item.createDiv({cls: 'library-finish-art'});
        finishArt(art, this.options.image, 'tv');
        const identity = item.createDiv({cls: 'library-finish-identity'});
        identity.createEl('h3', {text: this.options.itemTitle});
        identity.createDiv({cls: 'library-finish-meta', text: this.options.subtitle});
        const n = this.options.remaining;
        root.createDiv({cls: 'setting-item-description', text: n === 0 ? 'No remaining aired episodes. Only the season will change.'
            : n + (n === 1 ? ' remaining episode will use the finish date.' : ' remaining episodes will use the finish date.')});
        const grade = (setting: Setting): void => {setting.setName('Grade').addDropdown(d => {d.addOption('', 'No grade'); for (const g of GRADES) d.addOption(g, displayGrade(g)); d.setValue(this.value.grade).onChange(v => {this.value.grade = v;});});};
        new SettingGroup(root.createDiv({cls: 'library-finish-group'})).addSetting(grade).addSetting(this.dateRow('Started', 'started', tvToday())).addSetting(this.dateRow('Finished', 'finished', tvToday()));
        this.error = root.createDiv({cls: 'library-finish-error', attr: {role: 'status'}});
        const actions = root.createDiv({cls: 'modal-button-container library-finish-actions'});
        new ButtonComponent(actions).setButtonText('Cancel').onClick(() => this.close());
        this.primary = new ButtonComponent(actions).setButtonText('Mark watched').setCta().onClick(() => {void this.submit();});
        this.draft = guardDraft(this, 'activity');
        this.validate();
    }
    protected issue(): DateIssue | undefined {
        return dateIssue(this.value, {latest: this.options.latest, today: tvToday()});
    }
    private async submit(): Promise<void> {
        if (this.busy || this.draft?.confirming || this.issue()) return;
        this.busy = true; this.contentEl.inert = true; this.validate();
        try {await this.options.save({...this.value}); super.closeAfterSave();}
        catch (error) {
            this.error.textContent = error instanceof Error ? error.message : 'Couldn’t save';
            this.busy = false; this.contentEl.inert = false;
            if (this.modalEl.isConnected) this.primary?.setDisabled(Boolean(this.issue()));
        }
    }
}

export interface SeasonFlowEpisode {n: number; label: string; grade: string; favorite: boolean}
export interface SeasonFlowStep {season: TFile; title: string; subtitle: string; image?: string; grade: string; favorite: boolean}
export interface SeasonFlowAnswer {grade: string; favorite: boolean; review: string}
export interface SeasonFlowOptions {
    showDraft?: boolean;
    title: string; steps: readonly SeasonFlowStep[]; completesShow: boolean;
    episodes(season: TFile): Promise<SeasonFlowEpisode[]>;
    rate(season: TFile, n: number, grade: string | undefined, current: () => boolean, shown: string): Promise<unknown>;
    favorite(season: TFile, n: number, on: boolean, current: () => boolean): Promise<unknown>;
    review(season: TFile, n: number, current: () => boolean): Promise<unknown>;
    /** An empty map confirms all skips. Dismissal cancels the entire pending group. */
    done(answers: Map<TFile, SeasonFlowAnswer> | null): void;
}
/** Next stages a season. Only the last Save or Skip confirms show completion.
 *  Controls under Episodes make their own independent edits. */
export class SeasonFlowSheet extends MobileModal {
    private at = 0;
    private draft?: DraftGuard;
    private changed(step: SeasonFlowStep, value: SeasonFlowAnswer): boolean {
        return step.grade !== value.grade || step.favorite !== value.favorite || value.review !== '';
    }
    private dirty(): boolean {
        return this.options.showDraft || this.changed(this.step, this.value) || this.options.steps.some(step => {
            const staged = this.answers.get(step.season);
            return staged && this.changed(step, staged);
        });
    }
    private value!: SeasonFlowAnswer;
    private footer?: HTMLElement;
    private reviewGroup?: HTMLElement;
    private state: 'editing' | 'confirmed' | 'cancelled' | 'settled' = 'editing';
    private readonly answers = new Map<TFile, SeasonFlowAnswer>();
    constructor(app: App, private readonly options: SeasonFlowOptions) {super(app);}
    private get step(): SeasonFlowStep {return this.options.steps[this.at];}
    private current(step: SeasonFlowStep): boolean {
        return this.state === 'editing' && step === this.step && this.modalEl.isConnected
            && !this.modalEl.inert && !this.containerEl.inert;
    }
    onOpen(): void {
        this.setTitle(this.options.title);
        this.modalEl.addClass('library-tv-native', 'library-finish-modal', 'library-ui');
        this.scope.register(['Mod'], 'Enter', () => {this.advance(this.step, true); return false;});
        this.scope.register([], 'Enter', event => {if (['TEXTAREA', 'SELECT', 'BUTTON', 'SUMMARY'].includes((event.target as HTMLElement | null)?.tagName ?? '')) return; this.advance(this.step, true); return false;});
        this.render();
        this.draft = guardDraft(this, 'activity', () => this.dirty());
    }
    private render(): void {
        const {step} = this, {steps} = this.options, later = steps[this.at + 1];
        const value = this.value = {grade: step.grade, favorite: step.favorite, review: ''};
        const root = this.contentEl; root.empty(); root.addClass('library-finish', 'library-season-flow');
        const item = root.createDiv({cls: 'library-finish-item'}), art = item.createDiv({cls: 'library-finish-art'});
        finishArt(art, step.image, 'tv');
        const identity = item.createDiv({cls: 'library-finish-identity'});
        identity.createEl('h3', {text: step.title});
        identity.createDiv({cls: 'library-finish-meta', text: steps.length > 1 ? `${step.subtitle} · ${this.at + 1} of ${steps.length}` : step.subtitle});
        let grade: HTMLSelectElement | undefined;
        const group = new SettingGroup(root.createDiv({cls: 'library-finish-group'}));
        group.addSetting(setting => {
            setting.setName('Grade').setClass('library-season-grade');
            if (this.options.completesShow) setting.setDesc(later
                ? 'Skip to leave this season unrated.' : 'Skip to finish the show without rating this season.');
            setting.addDropdown(d => {
                d.addOption('', 'Choose…');
                for (const g of GRADES) d.addOption(g, displayGrade(g));
                d.setValue(value.grade).onChange(v => {value.grade = v; primary.setDisabled(!GRADES.includes(v));});
                grade = d.selectEl;
            });
        });
        group.addSetting(setting => setting.setName('Favourite').addToggle(toggle => {
            toggle.setValue(value.favorite).onChange(v => {value.favorite = v;});
        }));
        // The sheet watches the original editor for keyboard and caret changes.
        if (!this.reviewGroup) {
            this.reviewGroup = root.createDiv({cls: 'library-finish-group is-review'});
            new SettingGroup(this.reviewGroup).addSetting(setting => {
                setting.setName('Review').setClass('library-tv-review').addTextArea(area => {
                    area.inputEl.rows = 4;
                    area.inputEl.setAttribute('aria-label', 'Review');
                    area.onChange(v => {this.value.review = v;});
                });
            });
        } else {
            const editor = this.reviewGroup.querySelector('textarea')!;
            editor.value = '';
            editor.scrollTop = 0;
            root.append(this.reviewGroup);
        }
        this.renderEpisodes(root.createEl('details', {cls: 'library-season-flow-episodes'}));
        // Mobile moves the footer outside the scroll body. Reuse that same element on every step.
        const actions = this.footer ??= root.createDiv({cls: 'modal-button-container library-finish-actions'});
        if (!actions.parentElement) root.append(actions);
        actions.empty();
        actions.classList.toggle('library-season-skip-actions', this.options.completesShow);
        new ButtonComponent(actions).setButtonText('Cancel').onClick(() => {if (this.current(step)) this.close();});
        if (this.options.completesShow) new ButtonComponent(actions).setButtonText('Skip').onClick(() => this.advance(step, false));
        const primary = new ButtonComponent(actions).setButtonText(later ? `Next: ${later.title}` : 'Save')
            .setCta().setDisabled(!GRADES.includes(value.grade)).onClick(() => this.advance(step, true));
        root.scrollTop = 0;
        grade?.focus({preventScroll: this.modalEl.classList.contains('library-mobile-sheet')});
    }
    /** A disclosure, as no native control folds a list away; its rows are native Settings, built when first opened. */
    private renderEpisodes(host: HTMLDetailsElement): void {
        const step = this.step, {season} = step, current = () => this.current(step) && host.isConnected;
        const summary = host.createEl('summary', {text: 'Episodes'});
        const list = host.createDiv({cls: 'library-finish-group'});
        // The bridge captures episode identities when it returns the rows. A rapid
        // reopen must share that read so a later response cannot replace its targets.
        let loading = false, origin = 0;
        const scroller = this.contentEl, active = () => current() && host.open;
        host.addEventListener('toggle', () => {
            if (!active()) return;
            origin = scroller.scrollTop;
            if (loading) return;
            const reveal = () => {
                const row = list.querySelector<HTMLElement>('.library-season-flow-episode');
                if (row && active() && scroller.scrollTop === origin && this.modalEl.classList.contains('library-mobile-sheet')) {
                    revealInSheet(scroller, summary, row);
                }
            };
            if (list.childElementCount) {reveal(); return;}
            loading = true;
            void this.options.episodes(season).then(episodes => {
                loading = false;
                if (!active()) return;
                const group = new SettingGroup(list);
                for (const episode of episodes) group.addSetting(setting => {
                    setting.setName(episode.label).setClass('library-season-flow-episode');
                    setting.addDropdown(d => {
                        d.addOption('', 'Grade');
                        for (const g of GRADES) d.addOption(g, displayGrade(g));
                        let was = episode.grade;
                        d.setValue(was).onChange(v => {
                            if (!current()) return;
                            const back = was;
                            was = v;
                            void this.options.rate(season, episode.n, v || undefined, current, back).catch((error: unknown) => {
                                was = back; d.setValue(back); this.fail(error);
                            });
                        });
                    });
                    let on = episode.favorite;
                    setting.addExtraButton(b => {
                        const paint = () => {
                            const label = on ? 'Remove from favourites' : 'Add to favourites';
                            b.extraSettingsEl.setAttr('aria-label', label);
                            b.extraSettingsEl.setAttr('title', label);
                            b.extraSettingsEl.toggleClass('is-on', on); b.extraSettingsEl.setAttr('aria-pressed', String(on));};
                        b.setIcon('heart').onClick(() => {
                            if (!current()) return;
                            on = !on; paint();
                            void this.options.favorite(season, episode.n, on, current).catch((error: unknown) => {on = !on; paint(); this.fail(error);});
                        });
                        paint();
                    });
                    setting.addExtraButton(b => {
                        b.setIcon('notebook-pen').onClick(() => {
                            if (current()) void this.options.review(season, episode.n, current).catch((error: unknown) => this.fail(error));
                        });
                        b.extraSettingsEl.setAttr('aria-label', 'Review episode');
                        b.extraSettingsEl.setAttr('title', 'Review episode');
                    });
                });
                reveal();
            }, (error: unknown) => {loading = false; if (active()) this.fail(error);});
        });
    }
    private fail(error: unknown): void {new Notice(error instanceof Error ? error.message : 'Couldn’t save');}
    private advance(step: SeasonFlowStep, save: boolean): void {
        if (!this.current(step) || this.draft?.confirming) return;
        if (!save && this.draft && this.changed(step, this.value)) {
            this.draft.dismiss(() => this.next());
            return;
        }
        if (save) {
            if (!GRADES.includes(this.value.grade)) return;
            this.answers.set(step.season, {...this.value});
        }
        this.next();
    }
    private next(): void {
        if (this.at + 1 < this.options.steps.length) {this.at++; this.render(); return;}
        this.state = 'confirmed';
        this.close();
    }
    close(): void {
        if (this.state === 'editing' && this.draft) this.draft.dismiss(() => this.finish());
        else this.finish();
    }
    dispose(): void {this.draft?.dispose(); super.dispose();}
    private finish(): void {
        if (this.state === 'editing') this.state = 'cancelled';
        super.close();
        if (!this.footer) this.onClose(); // Cancelled while queued behind a mobile exit.
    }
    onClose(): void {
        if (this.state === 'settled') return;
        this.draft?.dispose();
        const result = this.state === 'confirmed' ? this.answers : null;
        this.state = 'settled';
        this.contentEl.empty();
        this.options.done(result);
    }
}
