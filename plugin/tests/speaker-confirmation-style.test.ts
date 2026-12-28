import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

const sheet = new CSSStyleSheet();
sheet.replaceSync(readFileSync('src/interaction.css', 'utf8'));
const rules = [...sheet.cssRules].filter((rule): rule is CSSStyleRule => 'selectorText' in rule);

it('preserves the blank line after the destination and allows a long path to wrap', () => {
    const paragraph = rules.find(rule => rule.selectorText.includes('.library-confirm-sheet') && rule.selectorText.endsWith('.modal-content p'))!;
    expect(paragraph.style.whiteSpace).toBe('pre-line');
    expect(paragraph.style.overflowWrap).toBe('anywhere');
});

it('shares mobile title spacing with Quick note and limits input styling to Speaker names', () => {
    const doc = document.implementation.createHTMLDocument();
    doc.body.className = 'is-mobile';
    doc.body.innerHTML = '<div class="modal library-mobile-sheet library-speaker-names">' +
        '<div class="modal-header"><div class="modal-title">Speaker names<span class="library-modal-context">Interview</span></div></div>' +
        '<div class="library-finish-group"><input placeholder="Name"></div></div>';
    const modal = doc.body.firstElementChild!;
    const context = doc.querySelector('span')!;
    const input = doc.querySelector('input')!;
    const speaker = rules.filter(rule => rule.selectorText.includes('.library-speaker-names'));
    const header = speaker.find(rule => rule.selectorText.endsWith('.modal-header'))!;
    const short = speaker.find(rule => rule.style.whiteSpace === 'nowrap')!;
    const field = speaker.find(rule => rule.selectorText.endsWith('input'))!;
    expect(header.style.paddingInline).toContain('48px');
    expect(context.matches(short.selectorText)).toBe(false);
    modal.classList.add('library-sheet-short');
    expect(context.matches(short.selectorText)).toBe(true);
    expect(input.matches(field.selectorText)).toBe(true);
    expect(field.style.minHeight).toBe('44px');
    expect(field.cssText).toContain('--personal-muted');
    expect(field.cssText).toContain('--personal-ring');
    modal.classList.replace('library-speaker-names', 'library-quick-note-modal');
    expect(context.matches(short.selectorText)).toBe(true);
    expect(input.matches(field.selectorText)).toBe(false);
    doc.body.className = '';
    expect(context.matches(short.selectorText)).toBe(false);
});
