import type {App} from 'obsidian';
import {onTestFinished} from 'vitest';
import {bindMediaCustomization, defaultCustomizationDraft, moviePart, refreshMediaCustomization, storedMediaCustomization, type TitleKind} from '../src/media-customization';
import {bindMovieCustomization, refreshMovieCustomization} from '../src/movie-customization';
import {DEFAULT_SETTINGS} from '../src/settings';
import {setWidgetPreference, type WidgetValue} from '../src/widget-settings';

export function supportFixture(app: App) {
    const settings = structuredClone(DEFAULT_SETTINGS), draft = defaultCustomizationDraft();
    onTestFinished(bindMovieCustomization(app, () => settings.movieCustomization));
    onTestFinished(bindMediaCustomization(app, () => settings));
    const update = () => {
        settings.movieCustomization = moviePart(draft.profiles.movie);
        settings.mediaCustomization = storedMediaCustomization(draft);
        refreshMediaCustomization(app); refreshMovieCustomization(app);
    };
    return {
        set(scope: 'playlist'|'library', options: Record<string, WidgetValue|undefined>) {
            for (const [key, value] of Object.entries(options)) setWidgetPreference(draft.options, scope, key, value);
            update();
        },
        label(kind: TitleKind, status: string, label: string) {
            draft.profiles[kind].labels[status] = label;
            update();
        }
    };
}
