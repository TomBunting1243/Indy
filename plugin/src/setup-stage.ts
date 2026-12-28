import {drawGuideArt} from './setup-guide-art';
import type {GuideMedium} from './setup-guide-model';

export function createSetupPreview(parent: HTMLElement) {
    const element = parent.createDiv('ls-stage-preview');
    const art = element.createDiv('ls-stage-art');
    art.hidden = true;
    const copy = element.createDiv('ls-stage-copy');
    const title = copy.createEl('h3', {cls: 'ls-stage-heading'});
    const body = copy.createDiv('ls-stage-body');
    let selected: GuideMedium | undefined;

    function show(medium: GuideMedium | undefined, heading: string): HTMLElement {
        title.textContent = heading;
        body.empty();
        if (selected === medium) return body;
        selected = medium;
        art.hidden = !medium;
        if (!medium) {
            art.empty();
            return body;
        }

        // Keep only the latest pair during quick changes. The old scene
        // dissolves over an opaque replacement, so the surface never flashes.
        art.querySelector('.is-outgoing')?.remove();
        const previous = art.firstElementChild;
        drawGuideArt(art, medium);
        if (previous) {
            previous.classList.add('is-outgoing');
            const fade = previous.getAnimations?.().find(animation =>
                'animationName' in animation && animation.animationName === 'ls-guide-art-out');
            const retire = () => previous.remove();
            if (fade) void fade.finished.then(retire, retire);
            else retire();
        }
        return body;
    }

    return {element, show};
}
