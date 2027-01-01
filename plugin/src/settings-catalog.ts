import {metadataCredentialRow, type MetadataCredentialId} from './settings-metadata-model';
export {METADATA_CREDENTIALS, metadataCredentialRow} from './settings-metadata-model';
import {HEADER_LINKS} from './header-links';
import {DEFAULT_LAYOUTS, KIND_LABELS, TITLE_KINDS, titleShortcuts} from './settings-layout-model';
import {posterSetting, posterDescription} from './poster-storage-help';

/** Actual settings metadata only. No plugin instance, secret store, renderer or I/O. */
export interface SettingsRowMetadata {
    readonly name: string;
    readonly desc?: string;
    readonly aliases?: readonly string[];
}

const links = 'Choose which links and actions appear on each collection’s titles.';
const jump = 'Choose and reorder shortcuts in the Reading view menu.';
const distinct = (values: readonly string[]) => [...new Set(values)];
const linkStyle = {name: 'Link style', desc: 'Applies to all collections. Quick note keeps its label.'} as const;
const linkMedium = {name: 'Show links for', desc: 'Links appear when available.'} as const;
const pageType = {name: 'Page type', desc: 'This changes the menu only. Your note stays as written.'} as const;
const menuPreview = {name: 'Menu preview'} as const;
export const RESET_SECTION_ORDER_LABEL = 'Reset order';

export const SETTINGS_ROWS = {
    folders: {name: 'Media folders', desc: 'Choose where Indy finds and adds titles.'},
    wishlist: {name: 'Wishlist for books and games', desc: 'Use Wishlist for titles you want to get and Backlog for titles you already have. Turning this off keeps existing wishlist entries.'},
    sectionCommands: {name: 'Collection section commands', desc: 'Add commands such as Books: Reading and Games: Playlists to the command palette.'},
    checkup: {name: 'Checkup', desc: 'Check your collections for duplicates and missing details.'},
    keyStorage: {name: 'Where keys are kept'},
    tvAiring: {name: 'Check for new TV episodes', desc: 'Send show IDs to TMDB daily, including queued and finished shows. Failed checks retry hourly. Requires a TMDB key.'},
    openLibrary: {name: 'Open Library', desc: 'Receives book searches and requests for details and covers. No key needed.'},
    wikipedia: {name: 'Wikipedia', desc: 'Indy looks up articles by title on English Wikipedia and by ID on Wikidata. No key needed.'},
    posters: {name: posterSetting, desc: posterDescription},
    metadataCache: {name: 'Metadata cache', desc: 'Reuse results from TMDB, IGDB and Open Library on this device for the selected number of hours.'},
    templates: {name: 'Note templates', desc: 'Choose the sections and text for new notes. Preview changes before applying a layout to existing notes.'},
    markdownNew: {name: 'Markdown only for new media notes', desc: 'Save properties and plain Markdown without Indy or Bases blocks. Existing notes and indexes stay the same.'},
    markdownGrade: {name: 'Write letter grade in Markdown', desc: 'Include your personal grade in the body of Markdown-only media notes. Changing this option does not rewrite existing notes or remove the Rating property.'},
    finishDate: {name: 'Default finish date', desc: 'Suggest a date when you first finish a title. You can change it before saving. Indy uses today if the release date is missing, incomplete or in the future.'},
    appearance: {name: 'Folio appearance', desc: 'Obsidian follows your theme. Apple groups related controls. This choice applies to Folio and Indy in this vault on this device.'},
    motion: {name: 'No animations', desc: 'Skip animations and fades in Indy on this device. Your system’s reduced motion setting still applies.'},
    plainView: {name: 'Plain view for media notes', desc: 'Hide headers and widgets and show Indy blocks as text in Reading view and Live Preview. Your files stay the same.'},
    automaticHeaders: {name: 'Automatic headers and widgets', desc: 'Add a header and controls to supported notes. Embedded Indy blocks have their own setting.'},
    showTitles: {name: 'Always show titles in headers', desc: 'Show the title beside the cover even when Obsidian shows the filename.'},
    renderBlocks: {name: 'Interactive Indy blocks', desc: 'Show embedded Indy views, including Home and collection pages. Turn this off to see their code.'},
    headerLinks: {name: 'Header links', desc: links, aliases: distinct([linkStyle.name, linkMedium.name, ...Object.values(HEADER_LINKS).flat()])},
    linkStyle,
    linkMedium,
    jump: {name: 'Jump to section', desc: jump, aliases: distinct([pageType.name, menuPreview.name, RESET_SECTION_ORDER_LABEL, ...TITLE_KINDS.map(kind => kind === 'tv-show' ? 'TV show' : KIND_LABELS[kind]), ...TITLE_KINDS.flatMap(kind => titleShortcuts(kind, DEFAULT_LAYOUTS[kind]).map(row => row.label))])},
    pageType,
    menuPreview,
    version: {name: 'Version'},
    credits: {name: 'Credits'},
} as const satisfies Record<string, SettingsRowMetadata>;

export type SettingsRowId = keyof typeof SETTINGS_ROWS | `credential:${MetadataCredentialId}`;

export type SettingsSection = {readonly kind: 'group'; readonly heading: string; readonly rows: readonly SettingsRowId[]}
    | {readonly kind: 'compound'; readonly row: 'headerLinks' | 'jump'};

export const SETTINGS_GROUP_HEADINGS = {collections: 'Collections', metadata: 'Metadata services', notes: 'Notes and logging', appearance: 'Appearance', media: 'Media pages', about: 'About'} as const;

/** The actual visible grouping order. Compound disclosures own real subordinate controls. */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
    {kind: 'group', heading: SETTINGS_GROUP_HEADINGS.collections, rows: ['folders', 'wishlist', 'sectionCommands', 'checkup']},
    {kind: 'group', heading: SETTINGS_GROUP_HEADINGS.metadata, rows: ['keyStorage', 'credential:jack-library-tmdb', 'tvAiring', 'credential:jack-library-igdb-client-id', 'credential:jack-library-igdb-client-secret', 'credential:jack-library-google-books', 'openLibrary', 'wikipedia', 'posters', 'metadataCache']},
    {kind: 'group', heading: SETTINGS_GROUP_HEADINGS.notes, rows: ['templates', 'markdownNew', 'markdownGrade', 'finishDate']},
    {kind: 'group', heading: SETTINGS_GROUP_HEADINGS.appearance, rows: ['appearance', 'motion']},
    {kind: 'group', heading: SETTINGS_GROUP_HEADINGS.media, rows: ['plainView', 'automaticHeaders', 'showTitles', 'renderBlocks']},
    {kind: 'compound', row: 'headerLinks'},
    {kind: 'compound', row: 'jump'},
    {kind: 'group', heading: SETTINGS_GROUP_HEADINGS.about, rows: ['version', 'credits']},
];

export function settingsRow(id: SettingsRowId): SettingsRowMetadata {
    return id.startsWith('credential:') ? metadataCredentialRow(id.slice('credential:'.length) as MetadataCredentialId) : SETTINGS_ROWS[id as keyof typeof SETTINGS_ROWS];
}
