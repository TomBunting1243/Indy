import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {installObsidianDom, Platform} from './obsidian-mock';
import {NOTE_COMMANDS} from '../src/note-commands';
import {NotePicker} from '../src/note-picker';
import {pageGroups} from '../src/note-page-actions';

type Options = Parameters<typeof pageGroups>[0];

describe('Page actions prompt', () => {
    async function open(mobile: boolean, title: string, year: string) {
        installObsidianDom();
        const initial = Platform.isMobile;
        onTestFinished(() => {Platform.isMobile = initial;});
        Platform.isMobile = mobile;
        vi.spyOn(NotePicker.prototype, 'setPlaceholder').mockImplementation(function(this: NotePicker, text) {
            this.inputEl.placeholder = text;
        });
        let picker!: NotePicker;
        vi.spyOn(NotePicker.prototype, 'open').mockImplementation(function(this: NotePicker) {picker = this;});
        const command = NOTE_COMMANDS.find(c => c.id === 'note-page-actions')!;
        await command.run({
            kind: year ? 'tv-episode' : 'tv-season', file: {basename: title + ' (2016) (Folio)'}, fm: {},
            media: {title, year, fm: {}}, actions: {supports: (action: string) => action === 'note:note'}, ports: {},
            app: {workspace: {containerEl: document.body, getActiveViewOfType: () => null}, metadataCache: {getFileCache: () => null}},
        } as unknown as Parameters<typeof command.run>[0]);
        return picker;
    }

    it.each([
        [true, 'Everything Is Fine', '2016', 'Everything Is Fine (2016)'],
        [true, 'The Good Place (Season 1)', '', 'The Good Place (Season 1) (2016)'],
        [true, 'Everything Is Fine (2016)', '2016', 'Everything Is Fine (2016)'],
        [false, 'Everything Is Fine', '2016', 'Everything Is Fine (2016)'],
    ] as const)('keeps the full note identity for %s mobile, %s', async (mobile, title, year, label) => {
        const picker = await open(mobile, title, year);
        const input = picker.inputEl;
        expect(input.placeholder).toBe(mobile ? label : 'Page actions · ' + label);
        input.value = 'quick';
        input.dispatchEvent(new Event('input'));
        expect(picker.getSuggestions(input.value).map(row => row.label)).toEqual(['Quick note…']);
        expect(input.getAttribute('aria-label')).toBe(mobile ? 'Page actions · ' + label : null);
    });

    it.each([
        ['The Last Telegraph Office at the End of the Line', 'The Last Telegraph Office… (2024)'],
        ['The Last Telegraph Office at the End (Season 1)', 'The Last… (Season 1) (2024)'],
        ['👩🏾‍🚀👩🏾‍🚀👩🏾‍🚀', '👩🏾‍🚀… (2024)'],
    ])('fits %s to the clear button, restores on resize and disconnects on close', async (title, fitted) => {
        let resize!: () => void;
        const disconnect = vi.fn();
        vi.stubGlobal('ResizeObserver', class {
            constructor(callback: () => void) {resize = callback;}
            observe() {} disconnect = disconnect;
        });
        Object.defineProperty(NotePicker.prototype, 'onClose', {configurable: true, value: vi.fn()});
        onTestFinished(() => {vi.unstubAllGlobals(); Reflect.deleteProperty(NotePicker.prototype, 'onClose');});
        const ctx = {font: '', measureText: (s: string) => ({width: s.length * 8})};
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
        const picker = await open(true, title, '2024'), input = picker.inputEl;
        const container = document.body.createDiv('prompt-input-container');
        onTestFinished(() => container.remove());
        container.append(input);
        const clear = container.createDiv('search-input-clear-button');
        input.style.cssText = 'padding: 0 8px; border: 1px solid; text-indent: 4px';
        const computed = window.getComputedStyle.bind(window);
        vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => pseudo === '::placeholder'
            ? {font: '500 16px sans-serif', letterSpacing: 'normal'} as CSSStyleDeclaration : computed(el));
        vi.spyOn(input, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 700, 44));
        let edge = 13 + fitted.length * 8 + 4;
        vi.spyOn(clear, 'getBoundingClientRect').mockImplementation(() => new DOMRect(edge, 0, 44, 44));
        resize();
        expect(ctx.font).toBe('500 16px sans-serif');
        expect(input.placeholder).toBe(fitted);
        input.value = 'quick';
        edge = 640;
        resize();
        expect(input.placeholder).toBe(title + ' (2024)');
        expect(input.value).toBe('quick');
        expect(input.getAttribute('aria-label')).toBe('Page actions · ' + title + ' (2024)');
        picker.onClose();
        expect(disconnect).toHaveBeenCalledOnce();
    });
});

describe.each([{surface: 'Page actions', picker: true}, {surface: 'More', picker: false}])('$surface heading navigation', ({picker}) => {
    function groups(stills?: string, kind = 'movie', jump = vi.fn()) {
        const browse = vi.fn();
        const file = {} as Options['file'];
        const actions = {stills: browse} as unknown as Options['actions'];
        const rows = pageGroups({file, actions, kind, status: 'Queue', fm: {'IGDB ID': 18}, picker,
            gameScreenshots: true, stills, jump, current: () => true, reread: false, art: vi.fn()}).flat();
        return {rows, browse, file, jump};
    }

    it.each([['Stills', 'Jump to stills'], ['Screenshots', 'Jump to screenshots']])('jumps to the original %s heading', (heading, label) => {
        const {rows, browse, file, jump} = groups(heading);
        expect(rows.map(row => row.id)).toEqual(['poster', 'banner', ...(picker ? ['choose-stills'] : []), 'stills']);
        expect(rows.at(-1)).toMatchObject({label, icon: 'image'});
        rows.at(-1)!.run();
        expect(jump).toHaveBeenCalledExactlyOnceWith(heading);
        expect(browse).not.toHaveBeenCalled();
        if (picker) {
            expect(rows[2].label).toBe('Browse stills…');
            rows[2].run();
            expect(browse).toHaveBeenCalledExactlyOnceWith(file);
        }
    });

    it('adds no jump without a heading or for games', () => {
        expect(groups().rows.map(row => row.id)).toEqual(['poster', 'banner', ...(picker ? ['choose-stills'] : [])]);
        expect(groups('Screenshots', 'game').rows.map(row => row.label)).toEqual(['Change poster…', 'Choose screenshots…']);
    });
});
