import {mountCustomize} from './widget-actions';
import {widgetEnabled} from './widget-settings';



import {openLibraryPage} from './library-pages';
import {Keymap, Notice, type App, type TFile} from 'obsidian';
import type {MediaRow} from './lens-index';
import type {Medium as LensMedium} from './media-lens-schemas';
import {beginFolio} from './dashboard-hub';
import {hubAddCommand, mediaDef} from './dashboard-media';
import {glyph} from './dashboard-ui';
import {names} from './media-lens-schemas';
import {yearStats, type Medium} from './year-model';
import {isResearchRunPath, isTrackingPath} from './tracking-fence';
import {pluginById} from './host-seams';
import {resolveMediaFolders, type MediaFolderRevision} from './media-folders';
import {isLegacyAwardsPath} from './playlist-target';

export interface YearHeaderDeps {app: App; rows(medium: LensMedium): MediaRow[]; runCommand(id: string, options: {targetFilePath: string}): Promise<void>;}
const today = (now = new Date()): string => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const MEDIA: Medium[] = ['movie', 'tv', 'book', 'game'];
const OF_NOTE: Record<string, Medium> = {movie: 'movie', tv: 'tv', book: 'book', game: 'game', 'video game': 'game'};
const LABEL: Record<Medium, string> = {movie: 'Movies', tv: 'TV', book: 'Books', game: 'Games'};
const FINISHED: Record<Medium, string> = {movie: 'seen', tv: 'watched', book: 'read', game: 'played'};

const word = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : '';
const mediumOf = (value: unknown) => Object.hasOwn(OF_NOTE, word(value)) ? OF_NOTE[word(value)] : undefined;

/** Keep only unambiguous annual playlists in the currently selected collection. */
export function annualNotes(app: App, genre = ''): Map<string, TFile> {
    const notes = new Map<string, TFile>(), ambiguous = new Set<string>();
    const owner = pluginById<{readMediaFolderRevision(): MediaFolderRevision; disposed: boolean}>(app, 'jack-library');
    if (!owner || owner.disposed) return notes;
    try {
        const {selection} = owner.readMediaFolderRevision();
        const roots = resolveMediaFolders(app.vault, selection);
        for (const file of app.vault.getMarkdownFiles()) {
            const medium = MEDIA.find(key => {
                const root = roots[key];
                return 'folder' in root && file.path.startsWith(root.path + '/');
            });
            if (!medium || isTrackingPath(file.path) || isResearchRunPath(file.path) || isLegacyAwardsPath(file.path)) continue;
            const fm = app.metadataCache.getFileCache(file)?.frontmatter;
            if (!fm || Object.hasOwn(fm, 'jack_preview_of') || word(fm['Playlist Kind']) !== 'annual'
                || mediumOf(fm['Media Type']) !== medium || word(fm['Require Genre']) !== word(genre)
                || (fm['Require Genre'] != null && typeof fm['Require Genre'] !== 'string')
                || (fm['Exclude Genre'] != null && fm['Exclude Genre'] !== '')
                || (Object.hasOwn(fm, 'Playlist Source Folder') && fm['Playlist Source Folder'] !== roots[medium].path)) continue;
            const types = Object.keys(fm).filter(key => /^type$/iu.test(key)).map(key => word(fm[key]));
            if (!['playlist', 'folio playlist'].includes(types[0]) || types.some(value => value !== types[0])) continue;
            if ((typeof fm.Year !== 'number' && typeof fm.Year !== 'string') || !/^[1-9]\d{3}$/u.test(String(fm.Year))) continue;
            const key = medium + ':' + String(fm.Year);
            if (notes.has(key)) ambiguous.add(key);
            notes.set(key, file);
        }
    } catch {return new Map();}
    for (const key of ambiguous) notes.delete(key);
    return notes;
}

export function openAnnual(app: App, key: string, target: TFile, event: MouseEvent | KeyboardEvent, genre = ''): void {
    if (annualNotes(app, genre).get(key) === target && app.vault.getFileByPath(target.path) === target) {
        void app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(target);
    }
}

const annualName = (title: string) => title.trim().normalize('NFC').toLowerCase();

/** Only the native title in this block's own sizer can replace the generated heading. */
function bindAnnualTitle(card: HTMLElement, heading: HTMLElement, file: TFile, name: string) {
    const win = heading.ownerDocument.defaultView;
    if (!win) return;
    let title: HTMLElement | undefined;
    const sync = () => {
        const matches = heading.isConnected && title?.isConnected && annualName(file.basename) === name
            && annualName(title.textContent ?? '') === name && !title.closest('[hidden],[aria-hidden="true"]')
            && title.checkVisibility?.({opacityProperty: true, visibilityProperty: true}) && title.getClientRects().length > 0;
        heading.classList.toggle('library-year-duplicate', !!matches);
    };
    const size = win.ResizeObserver && new win.ResizeObserver(sync);
    const changes = new win.MutationObserver(records => {
        if (records.some(record => [...record.addedNodes, ...record.removedNodes].some(node =>
            node.nodeType === 1 && (node as Element).matches('.inline-title,.mod-header')))) mount();
        else if (records.some(record => title?.contains(record.target))) sync();
    });
    function mount() {
        changes.disconnect();
        size?.disconnect();
        title = undefined;
        const sizer = heading.closest('.markdown-preview-sizer,.cm-sizer');
        const host = sizer?.closest('.markdown-preview-view,.markdown-source-view');
        const reading = sizer?.matches('.markdown-preview-sizer');
        if (heading.isConnected && sizer && host?.matches(reading ? '.markdown-preview-view' : '.markdown-source-view.is-live-preview')
            && !heading.closest('.markdown-embed,.internal-embed,.markdown-embed-content')) {
            const headers = sizer.querySelectorAll(':scope > .mod-header');
            const parent = !reading ? sizer : headers.length === 1 ? headers[0] : null;
            changes.observe(sizer, {childList: true});
            if (parent) {
                if (reading) changes.observe(parent, {childList: true});
                const titles = parent.querySelectorAll<HTMLElement>(':scope > .inline-title');
                if (titles.length === 1) {
                    title = titles[0];
                    changes.observe(title, {subtree: true, childList: true, characterData: true, attributes: true,
                        attributeFilter: ['hidden', 'aria-hidden', 'class', 'style']});
                    size?.observe(title);
                }
            }
        }
        sync();
    }
    const off = card.onNodeInserted?.(mount);
    mount();
    return () => {off?.(); changes.disconnect(); size?.disconnect(); heading.classList.remove('library-year-duplicate');};
}

export function renderYearHeader(root: HTMLElement, file: TFile, args: Record<string, unknown>, deps: YearHeaderDeps): (() => void) | undefined {
    const {app} = deps, fm = app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    const medium = mediumOf(fm['Media Type']), year = Number(fm.Year);
    const genre = String(fm['Require Genre'] ?? '').trim();
    const notes = annualNotes(app, genre);
    if (!medium || (args.medium !== undefined && mediumOf(args.medium) !== medium) || notes.get(`${medium}:${year}`) !== file) {
        root.setText('This older Library block is unavailable.');
        return;
    }
    const def = mediaDef(medium);
    const box = beginFolio(root, 'fp-hub-host');
    const card = box.createDiv({cls: 'fp-card fp-hub library-ui library-year-header'});
    const top = card.createDiv({cls: 'fp-hub-top'});
    const titles = top.createDiv({cls: 'fp-copy'});
    const heading = titles.createDiv({cls: 'fp-hub-title', text: Number.isInteger(year) ? `${year} in ${genre || (medium === 'tv' ? 'TV' : LABEL[medium].toLowerCase())}` : LABEL[medium]});
    if (Number.isInteger(year)) {
        const stats = yearStats(medium, year, deps.rows(medium).filter(row => !genre || names(row.frontmatter.Genres).some(name => name.toLowerCase() === genre.toLowerCase())).map(row => row.frontmatter as Record<string, unknown>), today());
        titles.createDiv({cls: 'fp-identity', text: [`${stats.finished} ${FINISHED[medium]}`, stats.coming && widgetEnabled(app, 'library', 'annual.upcoming') ? `${stats.coming} upcoming` : ''].filter(Boolean).join(' · ')});
    }
    const actions = top.createDiv({cls: 'fp-actions fp-hub-actions'});
    mountCustomize(app,actions,'annual');
    const add = actions.createEl('button', {cls: 'mod-cta', attr: {type: 'button'}});
    glyph(add, 'plus');
    add.appendText(`Add ${def.noun[0]}`);
    add.addEventListener('click', () => {
        if (annualNotes(app, genre).get(`${medium}:${year}`) !== file) return;
        void Promise.resolve().then(() => deps.runCommand(hubAddCommand(def.addTemplate), {targetFilePath: file.path}))
            .catch(() => { new Notice('Couldn’t open the add sheet · wait for syncing to finish, then try again'); });
    });
    if (!Number.isInteger(year)) return;
    const nav = card.createDiv({cls: 'library-year-nav'});
    const media = genre || !widgetEnabled(app, 'library', 'annual.collections') ? null : nav.createDiv({cls: 'library-year-segmented', attr: {role: 'group'}});
    for (const other of media ? MEDIA : []) {
        const target = notes.get(`${other}:${year}`);
        if (!target && other !== medium) continue;
        const button = media!.createEl('button', {text: LABEL[other], attr: {type: 'button', 'aria-pressed': String(other === medium)}});
        if (target && other !== medium) button.addEventListener('click', event => {openAnnual(app, `${other}:${year}`, target, event, genre);});
    }
    const years = nav.createDiv({cls: 'library-year-years'});
    for (const [step, icon] of [[-1, 'chevron-left'], [1, 'chevron-right']] as const) {
        const target = notes.get(`${medium}:${year + step}`), button = years.createEl('button', {cls: 'clickable-icon', attr: {type: 'button'}});
        glyph(button, icon);
        button.createSpan({cls: 'library-visually-hidden', text: String(year + step)});
        if (target) button.addEventListener('click', event => {openAnnual(app, `${medium}:${year + step}`, target, event, genre);});
        else button.disabled = true;
        if (step === -1) years.createSpan({cls: 'library-year-current', text: String(year)});
    }
    nav.createEl('button', {cls: 'library-wrap lhm-clear', text: `Your ${year}`, attr: {type: 'button'}}).addEventListener('click', event => {void openLibraryPage(app, year, event);});
    const name = annualName(heading.textContent ?? '');
    if (!genre && name === annualName(file.basename)) return bindAnnualTitle(card, heading, file, name);
    return undefined;
}
