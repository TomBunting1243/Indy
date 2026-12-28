import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('removes only transitions from Metadata links and buttons when Library reduces motion', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(readFileSync('src/interaction.css', 'utf8'));
    const layer = [...sheet.cssRules].find(rule => rule.cssText.startsWith('@layer library-motion')) as CSSLayerBlockRule;
    const controls = [...layer.cssRules].find(rule => rule.cssText.includes('.library-setup-metadata')) as CSSStyleRule;
    expect(controls).toBeDefined();
    expect(controls.style.cssText).toBe('transition: none !important;');

    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = `
        <div class="modal-bg"></div>
        <div class="modal library-setup-metadata">
            <button class="modal-close-button"></button>
            <div class="modal-content"><p><a>Help</a></p><button>Link</button><input></div>
            <div class="metadata-actions"><button>Back</button><button>Done</button></div>
        </div>
        <div class="modal"><div class="modal-content"><button>Save</button></div></div>`;
    expect(doc.querySelectorAll(controls.selectorText)).toHaveLength(0);
    doc.documentElement.setAttribute('data-library-reduced-motion', '');
    expect([...doc.querySelectorAll(controls.selectorText)].map(el => el.textContent))
        .toEqual(['Help', 'Link', 'Back', 'Done']);
});
