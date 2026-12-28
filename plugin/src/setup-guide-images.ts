import {drawGuideArt} from './setup-guide-art';
import type {GuideMedium} from './setup-guide-model';
import {guideThumbnails} from './setup-guide-thumbnails';

function thumbnail(parent: HTMLElement, key: keyof typeof guideThumbnails, cls: string, fallback: () => void) {
    const source = guideThumbnails[key];
    if (!/^data:image\/(?:jpeg|png|webp);base64,/.test(source)) {
        fallback();
        return;
    }
    const image = parent.ownerDocument.createElement('img');
    image.alt = '';
    image.className = cls;
    image.addEventListener('error', () => {
        // A replay may already have replaced this example.
        if (image.parentNode !== parent) return;
        image.remove();
        fallback();
    }, {once: true});
    parent.append(image);
    image.src = source;
}

export function drawGuideCover(parent: HTMLElement, medium: GuideMedium, alternate = false): void {
    thumbnail(parent, alternate && medium === 'movie' ? 'alternate' : medium, 'ls-guide-cover-image', () => drawGuideArt(parent, medium));
}

export function drawGuideStill(parent: HTMLElement, medium: 'movie' | 'game', choice: 'left' | 'right'): void {
    thumbnail(parent, `${medium}${choice === 'left' ? 1 : 2}`, 'ls-guide-still-image', () => {
        const svg = drawGuideArt(parent, medium);
        svg.setAttribute('viewBox', choice === 'left' ? '10 28 440 264' : '410 24 440 264');
    });
}
