import {afterEach, expect, it, vi} from 'vitest';
import type {TFile} from 'obsidian';
import {coverShelf} from '../src/credits-widget';
import {createMockApp, installObsidianDom} from './obsidian-mock';

installObsidianDom();
afterEach(() => document.body.replaceChildren());

function shelf(folder: string, source: string) {
    const h = createMockApp();
    const file = h.addFile(`Library/${folder}/One (2020).md`, '') as unknown as TFile;
    const frontmatter = {Title: 'One (2020)', Status: 'Completed', Rating: 'A', Favorite: true, Downloaded: true};
    Object.assign(h.raw.metadataCache, {getFileCache: () => ({frontmatter})});
    const item = document.body.createDiv(), cover = vi.fn(() => source);
    coverShelf(item, item.createDiv(), [file], {app: h.app, cover}, 'movie');
    const link = item.querySelector<HTMLAnchorElement>('.library-company-cover')!;
    return {h, file, cover, link, art: link.querySelector<HTMLElement>('.library-company-art')!};
}

it.each([['Movies','film'], ['TV','tv'], ['Books','book-open'], ['Video Games','gamepad-2']])(
    'renders a decorative %s glyph beside the title and signals when artwork is absent', (folder, icon) => {
        const {art, link, cover} = shelf(folder, '');
        expect(art.querySelector('img')).toBeNull();
        const glyph = art.querySelector(':scope > .library-company-fallback');
        expect(glyph?.getAttribute('data-icon')).toBe(icon);
        expect(glyph?.getAttribute('aria-hidden')).toBe('true');
        expect(art.querySelector('.library-cover-grade')?.textContent).toBe('A');
        expect(link.querySelector('.library-company-cover-title')?.textContent).toBe('One');
        expect(cover).toHaveBeenCalledTimes(1);
    });

it('replaces only a failed image once and preserves all badges and the original note link', () => {
    const {art, link, cover, file, h} = shelf('Books', 'app://local/cover.jpg');
    const image = art.querySelector('img')!, badges = art.querySelector('.library-cover-signals')!;
    expect(art.querySelector('.library-company-fallback')).toBeNull();
    expect(image.getAttribute('alt')).toBe('');
    expect(image.getAttribute('loading')).toBe('lazy');
    expect(image.getAttribute('draggable')).toBe('false');
    image.dispatchEvent(new Event('error'));
    image.dispatchEvent(new Event('error'));
    expect(art.querySelector('img')).toBeNull();
    expect(art.querySelectorAll('.library-company-fallback')).toHaveLength(1);
    expect(art.querySelector('.library-company-fallback')?.getAttribute('data-icon')).toBe('book-open');
    expect(art.querySelector('.library-cover-signals')).toBe(badges);
    expect(badges.querySelector('.is-favorite')).not.toBeNull();
    expect(badges.querySelector('.is-downloaded')).not.toBeNull();
    expect(link.dataset.path).toBe(file.path);
    link.click();
    expect(h.opened[0].file).toBe(file);
    expect(cover).toHaveBeenCalledTimes(1);
    expect(h.writes).toEqual([]);
});

it('ignores a late error from a cover that has already been replaced', () => {
    const {art, cover} = shelf('Movies', 'app://local/cover.jpg');
    const stale = art.querySelector('img')!;
    const current = document.createElement('img');
    stale.replaceWith(current);
    stale.dispatchEvent(new Event('error'));
    expect(art.querySelector('img')).toBe(current);
    expect(art.querySelector('.library-company-fallback')).toBeNull();
    expect(art.querySelector('.library-cover-signals')).not.toBeNull();
    expect(cover).toHaveBeenCalledTimes(1);
});
