import {expect, it, vi} from 'vitest';

vi.mock('obsidian', () => {throw Error('Index metadata must not import the Obsidian host');});
vi.mock('../src/module-loader', () => {throw Error('Index metadata must not load the settings chunk');});
import {SETTINGS_SECTIONS, SETTINGS_ROWS, settingsRow, METADATA_CREDENTIALS} from '../src/settings-catalog';
import {HEADER_LINKS} from '../src/header-links';
import {DEFAULT_LAYOUTS, TITLE_KINDS, titleShortcuts} from '../src/settings-layout-model';

it('describes the actual full settings group order and labels, including credential and compound rows', () => {
    const groups = SETTINGS_SECTIONS.map(section => section.kind === 'group'
        ? [section.heading, ...section.rows.map(id => settingsRow(id).name)]
        : [settingsRow(section.row).name]);
    expect(groups).toEqual([
        ['Collections', 'Media folders', 'Wishlist for books and games', 'Collection section commands', 'Checkup'],
        ['Metadata services', 'Where keys are kept', 'TMDB API key', 'Check for new TV episodes', 'IGDB client ID', 'IGDB client secret', 'Google Books API key', 'Open Library', 'Wikipedia', 'Download posters for new titles', 'Metadata cache'],
        ['Notes and logging', 'Note templates', 'Markdown only for new media notes', 'Write letter grade in Markdown', 'Default finish date'],
        ['Appearance', 'Folio appearance', 'No animations'],
        ['Media pages', 'Plain view for media notes', 'Automatic headers and widgets', 'Always show titles in headers', 'Interactive Indy blocks'],
        ['Header links'], ['Jump to section'], ['About', 'Version', 'Credits'],
    ]);
    const ids = SETTINGS_SECTIONS.flatMap(section => section.kind === 'group' ? [...section.rows] : [section.row]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter(id => id.startsWith('credential:'))).toEqual(METADATA_CREDENTIALS.map(row => `credential:${row.id}`));
});

it('uses the existing real link and reading-menu labels as compound search metadata', () => {
    expect(SETTINGS_ROWS.headerLinks.aliases).toEqual(expect.arrayContaining([
        SETTINGS_ROWS.linkStyle.name, SETTINGS_ROWS.linkMedium.name, ...Object.values(HEADER_LINKS).flat(),
    ]));
    expect(SETTINGS_ROWS.jump.aliases).toEqual(expect.arrayContaining([
        SETTINGS_ROWS.pageType.name, SETTINGS_ROWS.menuPreview.name, 'Reset order',
        ...TITLE_KINDS.flatMap(kind => titleShortcuts(kind, DEFAULT_LAYOUTS[kind]).map(row => row.label)),
    ]));
    expect(SETTINGS_ROWS.jump.aliases).not.toContain('Plex');
    expect(SETTINGS_ROWS.jump.aliases).not.toContain('Hero');
});
