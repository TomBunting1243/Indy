import {artName} from './art-model';
import {actions, button} from './kit/button';
import {icon} from './kit/icon';
import {drawGuideCover, drawGuideStill} from './setup-guide-images';
import {guideBase, guideFolder, type GuideContext} from './setup-guide-model';

type Side = 'left' | 'right';

function footer(panel: HTMLElement, ctx: GuideContext) {
    const row = actions(panel);
    row.addClass('modal-button-container');
    button(row, {kind: 'secondary', label: 'Cancel', signal: ctx.signal, onClick: () => ctx.back()});
    return row;
}

function poster(panel: HTMLElement, ctx: GuideContext) {
    const {example, signal} = ctx;
    const {medium, local} = example;
    const base = guideBase(example);
    const folder = guideFolder(medium) + (medium === 'tv' ? '/' + base : '') + '/Artwork';
    const path = folder + '/' + artName(base, 'poster', []);
    ctx.hint(local ? 'The current image is already saved beside this note.' : 'Download the current image to keep a copy beside the note.');
    panel.createEl('p', {cls: 'library-document-path', text: 'Save in ' + folder});
    const body = panel.createDiv('library-art-body');
    body.createDiv({cls: 'library-art-heading', text: 'Current'});
    const grid = body.createDiv('library-shots-grid library-art-grid');
    const tile = grid.createDiv('library-shot-tile library-art-current is-loaded');
    drawGuideCover(tile, medium, example.id === 'alternate');
    body.createDiv({cls: 'library-shots-empty', text: 'No other posters found'});
    if (local) body.createDiv({cls: 'library-document-path', text: path});
    else button(panel, {kind: 'secondary', signal, label: 'Download current poster',
        onClick: () => ctx.save({local: true}, 'Saved ' + path)}).addClass('library-art-download');
    // The archive has only the current poster. Production keeps replacement disabled.
    button(footer(panel, ctx), {kind: 'primary', signal, label: 'Use this poster', disabled: true,
        onClick: () => {}}).addClass('mod-cta');
}

function shots(panel: HTMLElement, ctx: GuideContext, medium: 'movie' | 'game') {
    const {example, signal} = ctx;
    const game = medium === 'game';
    const folder = guideFolder(medium) + '/Screenshots';
    if (game) panel.createEl('p', {cls: 'library-document-path', text: 'Save in ' + folder});
    const grid = panel.createDiv('library-shots-grid');
    const picked: Side[] = [];
    const tiles = new Map<Side, HTMLButtonElement>();
    for (const side of ['left', 'right'] as const) {
        // Movie picks exclude existing URLs. Game downloads allocate fresh filenames.
        if (!game && example.images.includes(side)) continue;
        const label = (game ? 'Screenshot ' : 'Still ') + (tiles.size + 1);
        const tile = button(grid, {kind: 'quiet', label, signal, onClick: () => {
            const at = picked.indexOf(side);
            if (at < 0) picked.push(side);
            else picked.splice(at, 1);
            sync();
        }});
        tile.classList.add('library-shot-tile', 'is-loaded');
        tile.setAttr('aria-label', label);
        drawGuideStill(tile, medium, side);
        if (game) icon(tile, 'check', 'library-shot-check');
        tile.createSpan({cls: 'library-shot-order', attr: {'aria-hidden': 'true'}});
        tiles.set(side, tile);
    }
    if (!tiles.size) {
        grid.addClass('is-empty');
        grid.createDiv({cls: 'library-shots-empty', text: 'There are no new stills for this example.'});
        ctx.hint('Return to the note to see the stills you added.');
        footer(panel, ctx);
        return;
    }
    ctx.hint(game ? 'Choose screenshots in the order they should appear in the note.'
        : 'Choose stills in order to add them as online images.');
    const save = button(footer(panel, ctx), {kind: 'primary', label: game ? 'Use screenshots' : 'Add stills', signal,
        onClick: () => {
            if (!picked.length) return;
            const message = game ? 'Saved ' + picked.length + (picked.length === 1 ? ' screenshot' : ' screenshots') + ' in ' + folder
                : 'Stills added · Online';
            ctx.save({images: [...example.images, ...picked]}, message);
        }});
    save.addClass('mod-cta');
    function sync() {
        save.disabled = !picked.length;
        if (game) save.querySelector('.fd-btn__label')?.setText(picked.length
            ? 'Use ' + picked.length + (picked.length === 1 ? ' screenshot' : ' screenshots') : 'Use screenshots');
        for (const [side, tile] of tiles) {
            const order = picked.indexOf(side) + 1;
            tile.classList.toggle('is-picked', !!order);
            tile.setAttr('aria-pressed', String(!!order));
            tile.querySelector('.library-shot-order')?.setText(order ? String(order) : '');
        }
    }
    sync();
}

export function mountGuideArtwork(parent: HTMLElement, ctx: GuideContext) {
    const {example, state} = ctx;
    const panel = parent.createDiv('library-guide-artwork');
    if (example.inLibrary && !example.manual) {
        if (state.view === 'poster') {
            panel.classList.add('library-art-modal', 'is-poster');
            return poster(panel, ctx);
        }
        if ((state.view === 'screenshots' && example.id === 'game' && example.medium === 'game')
            || (state.view === 'stills' && example.id === 'movie' && example.medium === 'movie')) {
            panel.addClass('library-shots-modal');
            return shots(panel, ctx, example.medium);
        }
    }
    ctx.hint('No images are available for this title.');
    footer(panel, ctx);
}
