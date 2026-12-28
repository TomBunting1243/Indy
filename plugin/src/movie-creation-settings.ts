import type {App} from 'obsidian';
import {defaultFor, markdownGradeSetting, writesPlainTitles} from './document-defaults';
import {assertMovieCustomization} from './movie-customization';

/** The Add sheet and forward writer must agree on every Movie document setting. */
export function movieSettings(app: App) {
    const config = assertMovieCustomization(app), layout = defaultFor(app,'movie'), plain = writesPlainTitles(app);
    return {config, layout, plain, signature:JSON.stringify([config,layout,plain,markdownGradeSetting(app)])};
}
