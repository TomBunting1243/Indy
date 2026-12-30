import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {Component, type TFile} from 'obsidian';
import {createMockApp, installObsidianDom} from './obsidian-mock';
import {bindMediaCustomization} from '../src/media-customization';
import {DEFAULT_SETTINGS} from '../src/settings';
import {mountGameNoteBody} from '../src/game-note-body';
import {mountTvNoteBody} from '../src/tv-note-body';
import {bindWidgetSettings, type WidgetSettings} from '../src/widget-settings';

beforeEach(() => installObsidianDom());
afterEach(() => document.body.empty());

function example(kind: 'tv-show' | 'game', placed: boolean, choices: WidgetSettings) {
    const m = createMockApp(), scope = new Component(), root = document.body.createDiv();
    const text = '## Notes\nMy writing.';
    const file = m.addFile((kind === 'game' ? 'Library/Games/' : 'Library/TV/') + 'Example.md', text) as unknown as TFile;
    const reset = bindWidgetSettings(m.app, {read: () => choices, revision: () => 'test'});
    const options = {kind, file, app: m.app, text, current: () => true, scope,
        includes: placed ? (key: string) => key === 'credits' : undefined};
    const checkSource = async () => {
        expect(await m.app.vault.read(file)).toBe(text);
        expect(m.writes).toHaveLength(0);
    };
    return {m, root, options, reset, checkSource};
}

for (const placed of [false, true]) describe(placed ? 'placed Credits' : 'automatic Credits', () => {
    it('expands only cast, keeps crew, follows the person link and resets presentation', async () => {
        const {m, root, options, reset, checkSource} = example('tv-show', placed, {
            all: {'credits.names': '5'}, 'tv-show': {'credits.names': '3', 'credits.roles': false}
        });
        const target = m.addFile('People/Four.md', '');
        const fm = {Series: true, Starring: ['One', 'Two', 'Three', '[[People/Four|Fourth]]'], Director: 'Director name'};
        const render = () => mountTvNoteBody(root, {...options, fm, tv: null});
        await render();
        expect(root.querySelector('dt')?.classList.contains('library-visually-hidden')).toBe(true);
        const disclosure = root.querySelector('details')!;
        expect(disclosure.open).toBe(false);
        expect(disclosure.querySelectorAll('dd')).toHaveLength(1);
        expect(root.querySelector('dt:not(.library-visually-hidden)')?.textContent).toBe('Director');
        expect(disclosure.textContent).not.toContain('Director name');
        disclosure.querySelector('summary')!.click();
        expect(disclosure.open).toBe(true);
        const person = disclosure.querySelector('button')!;
        expect(person.textContent).toContain('Fourth');
        person.click();
        expect(m.opened[0]?.file).toBe(target);
        reset();
        await render();
        expect(root.querySelector('details')).toBeNull();
        expect(root.querySelectorAll('.tvb-credits dd')).toHaveLength(5);
        expect(root.querySelector('dt:not(.library-visually-hidden)')?.textContent).toBe('Series cast');
        person.click();
        expect(m.opened).toHaveLength(1);
        await checkSource();
    });
    it('keeps both company headings and links when repeated labels are off and after reset', async () => {
        const {m, root, options, reset, checkSource} = example('game', placed, {
            game: {'game-credits.roles': false, 'game-credits.limit': '3'}
        });
        const target = m.addFile('Groups/Four.md', '');
        const fm = {Type: 'game', Developer: ['One', 'Two'], Publisher: ['Three', '[[Groups/Four|Fourth]]']};
        const render = () => mountGameNoteBody(root, {...options, fm, separateCredits: placed});
        render();
        expect([...root.querySelectorAll('dt')].map(node => node.textContent)).toEqual(['Developer', 'Publisher']);
        expect([...root.querySelectorAll('dd')].map(node => node.textContent)).toEqual(['One, Two', 'Three, Fourth']);
        const link = root.querySelector<HTMLButtonElement>('dd button')!;
        link.click();
        expect(m.opened[0]?.file).toBe(target);
        reset();
        render();
        expect([...root.querySelectorAll('dt')].map(node => node.textContent)).toEqual(['Developer', 'Publisher']);
        expect(root.querySelectorAll('dd button')).toHaveLength(1);
        link.click();
        expect(m.opened).toHaveLength(1);
        await checkSource();
    });
    it('retains the explicit dual role when the same company did both jobs', async () => {
        const {root, options, checkSource, reset} = example('game', placed, {});
        reset();
        const settings = structuredClone(DEFAULT_SETTINGS);
        settings.mediaCustomization = {version: 1, titles: {game: {facts: ['developer', 'publisher']}},
            options: {game: {'game-credits.roles': false, 'details.first': true}}};
        const unbind = bindMediaCustomization(options.app, () => settings);
        const fm = {Type: 'game', Developer: ['Studio'], Publisher: ['Studio']};
        mountGameNoteBody(root, {...options, fm, separateCredits: placed});
        if (placed) {
            const details = root.createDiv();
            mountGameNoteBody(details, {...options, fm, separateCredits: true, includes: key => key === 'details'});
        }
        unbind();
        expect([...root.querySelectorAll('dt')].map(node => node.textContent)).toEqual(['Developer and publisher']);
        expect([...root.querySelectorAll('dd')].map(node => node.textContent)).toEqual(['Studio']);
        await checkSource();
    });
});
