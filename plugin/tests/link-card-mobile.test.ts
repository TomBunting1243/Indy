import {beforeAll, expect, it, vi} from 'vitest';
import {renderMediaCard} from '../src/editor-surfaces';
import type {EditorMedia} from '../src/editor-media';
import {installObsidianDom, TFile} from './obsidian-mock';

beforeAll(() => installObsidianDom());

function card(medium: EditorMedia['medium'], src = '', mobile = true, kind: string = medium) {
    const host = document.createElement('div');
    host.className = mobile ? 'library-card-sheet' : 'library-card-popover';
    const root = host.createDiv();
    const file = new TFile('Library/Harbour Lights.md') as unknown as EditorMedia['file'];
    const open = vi.fn();
    renderMediaCard(root, {medium, file, kind, title: 'Harbour Lights', year: '2025', status: '', fm: {}},
        {display: () => src, local: () => null}, Date.now(), open);
    return {host, root, open, cover: root.querySelector<HTMLAnchorElement>('.library-media-card-cover')};
}

it.each([
    ['movie', 'film'], ['tv', 'tv'], ['book', 'book-open'], ['game', 'gamepad-2']
] as const)('names the mobile %s cover link and uses a decorative glyph when no artwork resolves', (medium, icon) => {
    const {cover, open} = card(medium);
    expect(cover!.getAttribute('aria-label')).toBe('Open Harbour Lights');
    expect(cover!.querySelector('img')).toBeNull();
    expect(cover!.querySelector('[aria-hidden="true"]')?.getAttribute('data-icon')).toBe(icon);
    cover!.click();
    expect(open).toHaveBeenCalledOnce();
});

it('replaces a failed episode image once and keeps the original link and title', () => {
    const {root, cover, open} = card('tv', 'missing.jpg', true, 'tv-episode');
    const image = cover!.querySelector('img')!;
    const title = root.querySelector('.library-media-card-title');
    image.dispatchEvent(new Event('error'));
    image.dispatchEvent(new Event('error'));
    expect(cover!.querySelector('img')).toBeNull();
    expect(cover!.querySelectorAll('[data-icon="tv"]')).toHaveLength(1);
    expect(root.querySelector('.library-media-card-title')).toBe(title);
    expect(cover!.getAttribute('href')).toBe('Library/Harbour Lights.md');
    cover!.click();
    expect(open).toHaveBeenCalledOnce();
});

it('retains loaded cover art and ignores a stale error after the sheet closes', () => {
    const {cover, host} = card('book', 'cover.jpg');
    const image = cover!.querySelector('img')!;
    image.dispatchEvent(new Event('load'));
    expect(cover!.firstElementChild).toBe(image);
    expect(cover!.getAttribute('aria-label')).toBe('Open Harbour Lights');
    expect([image.width, image.height]).toEqual([72, 108]);
    expect(cover!.querySelector('[data-icon]')).toBeNull();
    const old = card('movie', 'late.jpg');
    old.host.replaceChildren(host);
    old.cover!.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(old.host.querySelector('img')).toBe(image);
    expect(old.host.querySelector('[data-icon]')).toBeNull();
});

it('keeps articles art-free and desktop popovers unchanged', () => {
    expect(card('book', 'unused.jpg', true, 'article').cover).toBeNull();
    const {cover} = card('movie', 'missing.jpg', false);
    cover!.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(cover!.childElementCount).toBe(0);
});
