import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';
import {bindNativePrompt} from '../src/native-prompt';

it('gives remaining keyboard space to results only in short landscape native Library prompts', () => {
    const source = readFileSync('src/interaction.css', 'utf8');
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(source);
    const media = [...sheet.cssRules].find(rule => 'conditionText' in rule &&
        rule.conditionText === '(orientation: landscape) and (max-height: 320px)') as CSSMediaRule;
    const shell = [...media.cssRules].find(rule => rule.cssText.includes('.library-reference-picker')) as CSSStyleRule;
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = '<div class="prompt"><div class="prompt-input-container"><input></div>' +
        '<div class="prompt-results"><div class="suggestion-item">Nora Vale<br>Areas/People</div></div></div>';
    const prompt = doc.body.firstElementChild!;
    const children = [...shell.cssRules] as CSSStyleRule[];
    const results = children.find(rule => rule.selectorText.endsWith('> .prompt-results'))!;
    const input = children.find(rule => rule.selectorText.endsWith('> .prompt-input-container'))!;
    for (const kind of ['library-reference-picker', 'library-highlight-picker']) {
        prompt.className = 'prompt ' + kind;
        doc.body.className = '';
        expect(prompt.matches(shell.selectorText)).toBe(false);
        doc.body.className = 'is-mobile';
        expect(prompt.matches(shell.selectorText)).toBe(true);
        expect(prompt.lastElementChild!.matches(results.selectorText.replace('&', shell.selectorText))).toBe(true);
        expect(prompt.firstElementChild!.matches(input.selectorText.replace('&', shell.selectorText))).toBe(true);
        prompt.classList.add('library-mobile-sheet');
        expect(prompt.matches(shell.selectorText)).toBe(false);
    }
    prompt.className = 'prompt';
    expect(prompt.matches(shell.selectorText)).toBe(false);
    // CSSOM can omit env() values. Inspect the dynamic height in the shipped rule.
    const block = source.split(shell.selectorText)[1].split('}')[0];
    expect(block).toContain('min(100%, 100dvh) - env(safe-area-inset-top');
    expect(block).not.toMatch(/safe-area-inset-(left|right|bottom)/u);
    expect(shell.style.paddingTop).toBe('18px');
    expect(input.style.flexShrink).toBe('0');
    expect(results.style.flexGrow).toBe('1');
    expect(results.style.minHeight).toBe('0px');
    expect(results.style.overflowY).toBe('auto');
});

it('follows the owner visual viewport, subtracts a moved host once and releases pending work', async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const win = frame.contentWindow!, doc = win.document;
    doc.body.className = 'is-mobile';
    const host = doc.body.appendChild(doc.createElement('div'));
    const root = host.appendChild(doc.createElement('div'));
    root.className = 'prompt library-reference-picker';
    const viewport = Object.assign(new EventTarget(), {width: 852, height: 393, offsetTop: 0});
    const layout = (width: number, height: number) => Object.defineProperties(win, {
        innerWidth: {configurable: true, value: width}, innerHeight: {configurable: true, value: height}
    });
    layout(852, 393);
    Object.defineProperty(win, 'visualViewport', {value: viewport});
    Object.defineProperty(root, 'offsetParent', {value: host});
    let origin = 0;
    host.getBoundingClientRect = () => new DOMRect(0, origin, 852, 393);
    const tick = () => new Promise<void>(resolve => win.requestAnimationFrame(() => resolve()));
    const top = () => root.style.getPropertyValue('--library-prompt-top');
    const height = () => root.style.getPropertyValue('--library-prompt-height');
    const released = () => {
        expect(root.classList.contains('library-prompt-short')).toBe(false);
        expect([top(), height()]).toEqual(['', '']);
    };
    try {
        const close = bindNativePrompt(root);
        await tick();
        released();
        Object.assign(viewport, {height: 208, offsetTop: 37});
        viewport.dispatchEvent(new Event('resize'));
        await tick();
        expect(win.innerHeight).toBe(393);
        expect(root.classList.contains('library-prompt-short')).toBe(true);
        expect([top(), height()]).toEqual(['37px', '208px']);
        origin = 37;
        viewport.dispatchEvent(new Event('scroll'));
        await tick();
        expect(top()).toBe('0px');
        origin = 0;
        Object.assign(viewport, {height: 393, offsetTop: 0});
        viewport.dispatchEvent(new Event('resize'));
        await tick();
        released();
        layout(852, 208);
        viewport.height = 208;
        win.dispatchEvent(new Event('resize'));
        await tick();
        expect([top(), height()]).toEqual(['0px', '208px']);
        layout(393, 852);
        viewport.width = 393;
        win.dispatchEvent(new Event('orientationchange'));
        await tick();
        released();
        layout(852, 393);
        viewport.width = 852;
        viewport.dispatchEvent(new Event('resize'));
        close();
        await tick();
        released();
        const reopen = bindNativePrompt(root);
        expect(height()).toBe('208px');
        reopen();
        viewport.dispatchEvent(new Event('scroll'));
        win.dispatchEvent(new Event('resize'));
        await tick();
        released();
    } finally {frame.remove();}
});
