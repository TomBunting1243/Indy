import {readFileSync} from 'node:fs';
import {expect, it, vi} from 'vitest';
import type {App, TFile} from 'obsidian';
import {installObsidianDom} from './obsidian-mock';
import {SlotboxSheet} from '../src/slotbox-sheet';
import type {SlotboxIndex} from '../src/slotbox-note';

// Supply only the native controls used by the opening path.
vi.mock('obsidian', async original => {
    const host = await original<typeof import('./obsidian-mock')>();
    class Field {
        constructor(readonly inputEl: HTMLElement) {}
        setValue() {return this;}
        setDisabled() {return this;}
        setPlaceholder() {return this;}
        onChange() {return this;}
    }
    return {...host,
        Modal: class {
            modalEl = document.body.createDiv();
            titleEl = this.modalEl.createDiv();
            contentEl = this.modalEl.createDiv({cls:'modal-content'});
            constructor(readonly app: App) {}
            setTitle(value: string) {this.titleEl.setText(value);}
        },
        Setting: class {
            settingEl: HTMLElement;
            controlEl: HTMLElement;
            constructor(parent: HTMLElement) {this.settingEl = parent.createDiv(); this.controlEl = this.settingEl.createDiv();}
            setName() {return this;}
            setClass() {return this;}
            addText(build: (field: Field) => void) {build(new Field(this.controlEl.createEl('input')));}
        },
        DropdownComponent: class extends Field {
            constructor(parent: HTMLElement) {super(parent.createEl('select'));}
            get selectEl() {return this.inputEl;}
            addOption() {return this;}
        },
        TextAreaComponent: class extends Field {
            constructor(parent: HTMLElement) {super(parent.createEl('textarea'));}
        },
        ButtonComponent: class extends Field {
            constructor(parent: HTMLElement) {super(parent.createEl('button'));}
            setButtonText() {return this;}
            setCta() {return this;}
            onClick() {return this;}
        }
    };
});

it.each([true, false])('opens the selected highlight once without moving later editing focus (mobile %s)', async mobile => {
    installObsidianDom();
    const index = {book: () => ({current: () => true}), folder: () => undefined,
        subscribe: () => () => {}} as unknown as SlotboxIndex;
    const sheet = new SlotboxSheet({vault:{getAllFolders: () => []}} as unknown as App, {} as TFile,
        {quote:'The first line of the passage', lineStart:1, lineEnd:1, readwise:null}, index);
    const tick = () => new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
    try {
        sheet.modalEl.classList.toggle('library-mobile-sheet', mobile);
        sheet.contentEl.scrollTop = 123;
        const focus = vi.spyOn(sheet.titleEl, 'focus');
        sheet.onOpen();
        if (mobile) {
            expect(focus).toHaveBeenCalledWith({preventScroll:true});
            expect(sheet.titleEl.tabIndex).toBe(-1);
            expect(document.activeElement).toBe(sheet.titleEl);
            expect(sheet.contentEl.scrollTop).toBe(0);
            const thought = sheet.contentEl.querySelector('textarea')!;
            thought.focus();
            sheet.contentEl.scrollTop = 95;
            await tick();
            expect(document.activeElement).toBe(thought);
            expect(sheet.contentEl.scrollTop).toBe(95);
            expect(focus).toHaveBeenCalledTimes(1);
        } else {
            await tick();
            expect(document.activeElement).toBe(sheet.contentEl.querySelector('select'));
        }
    } finally {sheet.onClose(); sheet.modalEl.remove();}
});

it('keeps the quote and settings at natural height and scrolls long passages', () => {
    const css = new CSSStyleSheet();
    css.replaceSync(readFileSync('src/page.css', 'utf8'));
    const rules = [...css.cssRules].filter((r): r is CSSStyleRule => 'selectorText' in r);
    const group = rules.find(r => r.selectorText.includes('.library-slotbox-quote') && r.selectorText.includes('.library-sheet-group'))!;
    expect(group.style.flexShrink).toBe('0');
    const quote = rules.find(r => r.selectorText === '.library-slotbox-quote')!;
    expect(quote.style.overflow).toBe('auto');
    expect(quote.style.maxHeight).toBe('9em');
    expect(quote.style.marginBottom).toBe('16px');
    const compact = rules.find(r => r.selectorText === '.is-mobile .library-slotbox-sheet.library-sheet-compact .library-slotbox-quote')!;
    expect(compact.style.marginBottom).toBe('12px');
    expect(rules.find(r => r.selectorText.endsWith(' .library-slotbox-quote'))?.style.overflowWrap).toBe('anywhere');
});

it('aligns the native Title row with the nested thought label only with a compact mobile keyboard', () => {
    const css = new CSSStyleSheet();
    css.replaceSync(readFileSync('src/page.css', 'utf8'));
    const shell = [...css.cssRules].find(r => 'selectorText' in r &&
        String(r.selectorText).includes('.library-slotbox-sheet.library-sheet-short.library-sheet-compact')) as CSSStyleRule;
    const doc = document.implementation.createHTMLDocument();
    doc.body.className = 'is-mobile';
    doc.body.innerHTML = '<div class="modal library-slotbox-sheet library-sheet-short">' +
        '<div class="setting-item"><div class="setting-item-info">Title</div><div class="setting-item-control"><input type="text"></div></div>' +
        '<div class="setting-item library-slotbox-thought"><label><span>Your thought</span><textarea></textarea></label></div>' +
        '<div class="setting-item library-slotbox-folder"><select></select></div></div>';
    const modal = doc.body.firstElementChild!;
    expect(modal.matches(shell.selectorText)).toBe(false);
    modal.classList.add('library-sheet-compact');
    expect(modal.matches(shell.selectorText)).toBe(true);
    const rules = [...shell.cssRules] as CSSStyleRule[];
    const grid = rules.find(r => r.style.display === 'grid')!;
    expect([...doc.querySelectorAll(grid.selectorText.replaceAll('&', shell.selectorText))]).toEqual([
        modal.firstElementChild, doc.querySelector('label')
    ]);
    expect(grid.style.gridTemplateColumns).toContain('minmax(0, 1fr)');
    expect(grid.style.gap).toBe('12px');
    expect(grid.style.alignItems).toBe('center');
    const title = rules.find(r => r.selectorText.endsWith('input[type="text"]') || r.selectorText.endsWith('input[type=text]'))!;
    const thought = rules.find(r => r.selectorText.endsWith('textarea'))!;
    expect(title.style.height).toBe('44px');
    expect(thought.style.height).toContain('2lh');
    expect(thought.style.paddingBlock).toBe('8px');
    expect(thought.style.maxHeight).toContain('--library-sheet-field-max-height');
    doc.body.className = '';
    expect(modal.matches(shell.selectorText)).toBe(false);
});
