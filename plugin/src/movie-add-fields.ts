import type {App, Setting} from 'obsidian';
import {DocumentIssue} from './document-defaults';
import {displayStatus} from './display-format';
import {parseMovieValue} from './movie-custom-properties';
import {defaultMovieCustomization, MOVIE_STATUSES, type MovieValues} from './movie-customization';
import {resolveStatusName, mediaStatusLabel, statusKind, titleStatuses} from './media-customization';
import {movieSettings} from './movie-creation-settings';

type Draft = Record<string, string>;

// Both directions belong to the reviewed sheet. A rename cannot retarget a pending filter.
function snapshot<T extends string>(medium: string, statuses: readonly T[], override: (status:T) => string) {
    const names = new Map<string, string>();
    for (const status of statuses) {
        const name = override(status);
        if (name) names.set(status, name);
    }
    return {
        changed: names.size > 0,
        label: (value: string, fallback = displayStatus(value, medium)) => names.get(value) ?? fallback,
        action: (value: string) => names.get(value) ?? displayStatus(value, medium).toLowerCase(),
        canonicalize: (text: string) => resolveStatusName(text, statuses, status => names.get(status)),
    };
}

export function addStatusLabels(app: App, medium: string) {
    const kind = statusKind(medium);
    if (!kind) return;
    const labels = snapshot(medium, titleStatuses(kind), value => mediaStatusLabel(app, medium, value, ''));
    return labels.changed ? labels : undefined;
}

/** Each Add sheet captures its own labels and field definitions. Keep incomplete input as text
 * until enqueue, including an explicit No (false) and numeric zero. */
export function movieAddFields(app: App) {
    const {config, signature: movieSettingsSnapshot} = movieSettings(app);
    const {labels, fields: definitions} = structuredClone(config);
    const fields = definitions.filter(field => field.ask);
    const defaults = defaultMovieCustomization().labels;
    const names = snapshot('movie', MOVIE_STATUSES, status => labels[status] !== defaults[status] ? labels[status] : '');
    const values = (draft: Draft): MovieValues => {
        const result: MovieValues = {};
        for (const field of fields) {
            const value = parseMovieValue(field, Object.hasOwn(draft, field.id) ? draft[field.id] : '');
            if (value !== undefined) result[field.id] = value;
        }
        return result;
    };
    return {
        label: names.label, canonicalize: names.canonicalize,
        ask: fields.length > 0,
        valid(draft: Draft) {
            try { values(draft); return true; }
            catch { return false; }
        },
        request(draft: Draft) {
            const movieValues = values(draft);
            return {movieSettingsSnapshot, ...(Object.keys(movieValues).length ? {movieValues} : {})};
        },
        mount(add: (build: (setting: Setting) => void) => void, draft: Draft, changed: () => void) {
            for (const field of fields) add(setting => {
                setting.setName(field.key).setClass('library-movie-add-field');
                const value = Object.hasOwn(draft, field.id) ? draft[field.id] : '';
                const connect = (el: HTMLInputElement | HTMLSelectElement) => {
                    el.setAttribute('aria-label', field.key);
                    const error = setting.settingEl.createDiv({cls: 'library-movie-add-error', attr: {role: 'alert'}});
                    const validate = (raw: string) => {
                        try {
                            parseMovieValue(field, raw);
                            el.removeAttribute('aria-invalid');
                            error.empty();
                        } catch (issue) {
                            el.setAttribute('aria-invalid', 'true');
                            error.setText(issue instanceof DocumentIssue ? issue.message : 'Check this value.');
                        }
                    };
                    validate(value);
                    return (raw: string) => {
                        if (!el.isConnected || el.closest('[hidden], [inert], [aria-hidden=true]')) return;
                        draft[field.id] = raw;
                        validate(raw);
                        changed();
                    };
                };
                const type = field.type;
                if (type === 'checkbox') {
                    setting.addDropdown(input => input.addOption('', 'Not set').addOption('true', 'Yes')
                        .addOption('false', 'No').setValue(value).onChange(connect(input.selectEl)));
                } else {
                    setting.addText(input => {
                        input.inputEl.type = 'text';
                        if (type === 'number') input.inputEl.inputMode = 'decimal';
                        const hint = {list: 'Separate items with commas', date: 'YYYY-MM-DD', number: 'Number', text: 'Optional'};
                        input.setPlaceholder(hint[type]).setValue(value).onChange(connect(input.inputEl));
                    });
                }
            });
        },
    };
}
