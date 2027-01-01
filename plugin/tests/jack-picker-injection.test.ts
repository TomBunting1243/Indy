import {afterEach, expect, it, vi} from 'vitest';
import JackPicker from '../vendor/add-media/JackPicker.js';
import {JackLens, defineSchema} from '../src/lens';
import {installObsidianDom, setIcon} from './obsidian-mock';

afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

function fixture() {
    installObsidianDom();
    const host = document.body.createDiv();
    const icon = vi.fn(setIcon), constructed = vi.fn(), opened = vi.fn();
    class Modal {
        constructor() {constructed();}
        open() {opened();}
    }
    const obsidian = {setIcon: icon, Modal, Notice: vi.fn()};
    const config = {
        id: 'injection-test', title: 'Pick', inline: true,
        Lens: JackLens, schema: defineSchema({text: ['title']}), rows: [], item: (row: unknown) => row,
    };
    const spec = {
        id: 'injection-test', title: 'Choose',
        sources: {local: {label: 'Library', schema: config.schema, rows: () => [], item: config.item}},
    };
    return {host, obsidian, icon, constructed, opened, config, spec};
}

it.each(['mount', 'showStep', 'form', 'openSheet'] as const)(
    'fails closed before %s can use a global Obsidian fallback', method => {
        const f = fixture(), picker = JackPicker();
        vi.stubGlobal('__JackObsidian', f.obsidian);
        let cleanup: (() => void) | undefined;
        try {
            const missing = () => {
                if (method === 'mount') {const c = picker.mount(f.host, f.config); cleanup = () => c.destroy();}
                else if (method === 'showStep') {const c = picker.showStep(f.host, {title: 'Review', onBack: vi.fn()}); cleanup = () => c.close();}
                else if (method === 'form') Reflect.apply(picker.form, undefined, []);
                else picker.openSheet({}, f.spec);
            };
            expect(missing).toThrow(/explicit Obsidian API/u);
            expect(f.host.childElementCount).toBe(0);
            expect(f.icon).not.toHaveBeenCalled();
            expect(f.constructed).not.toHaveBeenCalled();
            expect(f.opened).not.toHaveBeenCalled();
        } finally {cleanup?.();}
    },
);

it('retains the explicitly injected icon API, conditional generic mount and minimal modal construction', () => {
    const f = fixture(), picker = JackPicker(), unwanted = vi.fn();
    vi.stubGlobal('__JackObsidian', {setIcon: unwanted, Modal: class {constructor() {unwanted();}}});
    const view = picker.mount(f.host, {...f.config, obsidian: {setIcon: f.icon}});
    try {
        expect(view.root.hasAttribute('data-media-kind')).toBe(false);
        expect(f.icon).toHaveBeenCalled();
        const step = picker.showStep(f.host, {obsidian: {setIcon: f.icon}, title: 'Review', onBack: vi.fn()});
        expect(step.root.querySelector('.jp-back')).toBeTruthy();
        step.close();
        picker.form({setIcon: f.icon}).pickList(f.host, {items: [{value: 'a', label: 'A'}], value: 'a', onChange: vi.fn()});
        expect(f.host.querySelector('.jp-picklist-check')).toBeTruthy();
        picker.openSheet({}, {...f.spec, obsidian: {Modal: f.obsidian.Modal, Notice: f.obsidian.Notice}});
        expect(f.constructed).toHaveBeenCalledOnce();
        expect(f.opened).toHaveBeenCalledOnce();
        expect(unwanted).not.toHaveBeenCalled();
    } finally {view.destroy();}
});
