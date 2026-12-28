import {afterEach, describe, expect, it, vi} from 'vitest';
import {DropdownComponent, Setting, TextComponent, type App} from 'obsidian';
import {installObsidianDom} from './obsidian-mock';
import {seasonDateError, SeasonWatchedSheet, TvDatesSheet} from '../src/tv-season-sheets';

vi.mock('../src/mobile-sheet', () => {
    class Modal {
        modalEl = document.createElement('div'); contentEl = this.modalEl.appendChild(document.createElement('div'));
        scope = {register: (mods: string[], key: string, run: (event: KeyboardEvent) => unknown) => {
            if (!mods.length) this.modalEl.addEventListener('keydown', event => {
                if (event.key === key && run(event) === false) event.preventDefault();
            }, true);
        }};
        setTitle() {} close() {}
    }
    return {MobileModal: Modal, MobileFuzzySuggestModal: Modal};
});
installObsidianDom();

// Synthetic key events have no browser default activation in the test DOM.
function pressReturn(control: HTMLElement) {
    control.focus();
    const key = new KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true});
    if (control.dispatchEvent(key) && control instanceof HTMLButtonElement) control.click();
}
afterEach(() => {document.body.replaceChildren(); vi.restoreAllMocks();});
describe('TV season quick-date fields', () => {
    it('formats the minimum finish day while comparing stored ISO dates inclusively', () => {
        const error = (finished: string) => seasonDateError({started: '', finished}, '2026-12-02', '2026-12-03');
        expect(error('2026-12-01')).toBe('Choose 2 Dec 2026 or later to include all remaining aired episodes.');
        expect(error('2026-12-02')).toBe('');
    });
    it.each([SeasonWatchedSheet, TvDatesSheet])('%s leaves Return to the focused control', Sheet => {
        vi.spyOn(Setting.prototype, 'addText').mockImplementation(function (this: Setting, build) {
            build(new TextComponent(this.controlEl) as never); return this;
        });
        vi.spyOn(Setting.prototype, 'addDropdown').mockImplementation(function (this: Setting, build) {
            build(new DropdownComponent(this.controlEl) as never); return this;
        });
        const save = vi.fn(async () => {});
        const open = () => {
            const sheet = new Sheet({} as App, {itemTitle: 'Season', subtitle: '', latest: '', remaining: 1,
                value: {started: '', finished: '2025-01-01', grade: ''}, save});
            sheet.onOpen(); document.body.append(sheet.modalEl);
            return sheet;
        };
        const sheet = open();
        const dates = sheet.contentEl.querySelectorAll<HTMLInputElement>('input[type=date]');
        expect(dates).toHaveLength(2);
        for (const date of dates) pressReturn(date);
        expect(save).not.toHaveBeenCalled();
        if (sheet instanceof SeasonWatchedSheet) {
            pressReturn(sheet.contentEl.querySelector('select')!);
            expect(save).not.toHaveBeenCalled();
            const cancel = sheet.contentEl.querySelector<HTMLButtonElement>('.library-finish-actions button:not(.mod-cta)')!;
            const close = vi.spyOn(sheet, 'close');
            pressReturn(cancel);
            expect(save).not.toHaveBeenCalled();
            expect(close).toHaveBeenCalledTimes(1);
            sheet.modalEl.remove();
        }
        const primary = (sheet instanceof SeasonWatchedSheet ? open() : sheet).contentEl.querySelector<HTMLButtonElement>('.mod-cta')!;
        expect(primary.textContent).toBe(Sheet === SeasonWatchedSheet ? 'Mark watched' : 'Save');
        pressReturn(primary);
        expect(save).toHaveBeenCalledTimes(1);
    });
    it.each([SeasonWatchedSheet, TvDatesSheet])('%s attaches rows to Started and Finished and saves a picked day', async Sheet => {
        vi.spyOn(Setting.prototype, 'addText').mockImplementation(function (this: Setting, build) {
            const text = new TextComponent(this.controlEl);
            Object.assign(text, {onChanged: () => text.inputEl.dispatchEvent(new Event('input'))});
            build(text as never); return this;
        });
        const save = vi.fn(async () => {});
        const sheet = new Sheet({} as App, {itemTitle: 'Season', subtitle: '', latest: '', remaining: 0, value: {started: '', finished: '', grade: ''}, save});
        sheet.onOpen(); document.body.append(sheet.modalEl);
        const rows = [...sheet.contentEl.querySelectorAll<HTMLElement>('.has-quick-dates')];
        expect(rows).toHaveLength(2);
        expect(rows.every(row => row.querySelectorAll('.library-quick-step').length === 4)).toBe(true);
        const finished = rows[1];
        [...finished.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === 'Yesterday')!.click();
        const day = new Date(); day.setDate(day.getDate() - 1);
        const yesterday = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
        expect(finished.querySelector('input')!.value).toBe(yesterday);
        expect(save).not.toHaveBeenCalled();
        sheet.contentEl.querySelector<HTMLButtonElement>('.mod-cta')!.click();
        await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
        expect(save.mock.calls[0]).toEqual([expect.objectContaining({finished: yesterday, started: ''})]);
    });
});

it.each([SeasonWatchedSheet, TvDatesSheet])('%s reveals one associated warning only on committed date edits', Sheet => {
    vi.spyOn(Setting.prototype, 'addText').mockImplementation(function (this: Setting, build) {
        build(new TextComponent(this.controlEl) as never); return this;
    });
    const sheet = new Sheet({} as App, {itemTitle: 'Season', subtitle: '', latest: '', remaining: 0,
        value: {started: '2016-09-19', finished: '2016-10-01', grade: ''}, save: vi.fn()});
    sheet.onOpen();
    document.body.append(sheet.modalEl);
    const root = sheet.contentEl;
    const [started, finished] = root.querySelectorAll<HTMLInputElement>('input[type=date]');
    const warning = root.querySelector<HTMLElement>('[role=status]')!;
    const submit = root.querySelector<HTMLButtonElement>('.mod-cta')!;
    const row = finished.closest<HTMLElement>('.has-quick-dates')!;
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 60, 700, 240));
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 210, 700, 160));
    vi.spyOn(warning, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 301, 700, 19));
    finished.setAttribute('aria-describedby', 'native-description');
    finished.value = '2000-01-01';
    finished.dispatchEvent(new Event('input'));
    expect(root.scrollTop).toBe(0);
    expect(submit.disabled).toBe(true);
    finished.dispatchEvent(new Event('change'));
    expect(root.scrollTop).toBe(20);
    expect(warning.textContent).toBe('Finished can’t be before Started');
    expect(finished.getAttribute('aria-describedby')).toBe('native-description ' + warning.id);
    expect(row.contains(warning)).toBe(true);
    const preset = (field: HTMLElement, name: string) => [...field.closest('.has-quick-dates')!.querySelectorAll('button')].find(b => b.textContent === name)!.click();
    preset(started, 'Today');
    expect(started.getAttribute('aria-invalid')).toBe('true');
    expect(finished.getAttribute('aria-describedby')).toBe('native-description');
    expect(root.querySelectorAll('[role=status]')).toHaveLength(1);
    preset(finished, 'Today');
    expect(warning.textContent).toBe('');
    expect(started.hasAttribute('aria-invalid')).toBe(false);
    expect(submit.disabled).toBe(false);
    row.querySelector<HTMLButtonElement>('.is-day-earlier')!.click();
    expect(row.contains(warning)).toBe(true);
    expect(submit.disabled).toBe(true);
});

it('keeps required and last-episode errors on Finished after editing Started, then clears them', () => {
    vi.spyOn(Setting.prototype, 'addText').mockImplementation(function (this: Setting, build) {
        build(new TextComponent(this.controlEl) as never); return this;
    });
    const now = new Date();
    const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    const sheet = new SeasonWatchedSheet({} as App, {itemTitle: 'Season', subtitle: '', latest: today, remaining: 1,
        value: {started: '', finished: today, grade: ''}, save: vi.fn()});
    sheet.onOpen();
    document.body.append(sheet.modalEl);
    const [started, finished] = sheet.contentEl.querySelectorAll<HTMLInputElement>('input[type=date]');
    const warning = sheet.contentEl.querySelector<HTMLElement>('[role=status]')!;
    const submit = sheet.contentEl.querySelector<HTMLButtonElement>('.mod-cta')!;
    const preset = (field: HTMLElement, name: string) => [...field.closest('.has-quick-dates')!.querySelectorAll('button')].find(b => b.textContent === name)!.click();
    const checkFinished = () => {
        expect(finished.closest('.has-quick-dates')!.contains(warning)).toBe(true);
        expect(finished.getAttribute('aria-describedby')).toBe(warning.id);
        expect(finished.getAttribute('aria-invalid')).toBe('true');
        expect(started.hasAttribute('aria-invalid')).toBe(false);
        expect(submit.disabled).toBe(true);
    };
    finished.value = '';
    finished.dispatchEvent(new Event('change'));
    preset(started, 'Yesterday');
    expect(warning.textContent).toBe('Choose when you finished');
    checkFinished();
    preset(finished, 'Yesterday');
    preset(started, 'Last week');
    expect(warning.textContent).toContain('to include all remaining aired episodes.');
    checkFinished();
    preset(finished, 'Today');
    expect(submit.disabled).toBe(false);
    expect(warning.textContent).toBe('');
    expect(finished.hasAttribute('aria-invalid')).toBe(false);
    expect(finished.hasAttribute('aria-describedby')).toBe(false);
});
