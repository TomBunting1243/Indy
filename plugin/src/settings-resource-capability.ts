import {type App, SecretComponent} from 'obsidian';
import type {SettingsRowId} from './settings-catalog';

/** Safe during native Settings indexing: inspect capability only, never probe
 * encryption, read a link/key, load the renderer or access note storage. */
export function availableMetadataStore(app: App) {
    try {
        const store = app.secretStorage;
        if (typeof store?.getSecret === 'function' && typeof store.setSecret === 'function' && typeof SecretComponent === 'function') {
            return store;
        }
    } catch { /* Key controls may be unavailable even when other services work. */ }
    return undefined;
}

export function resourceSettingVisible(id: SettingsRowId, app: App,
    preferences: {folioAppearance?: unknown; motionPreference?: unknown}): boolean {
    if (id.startsWith('credential:')) return availableMetadataStore(app) !== undefined;
    if (id === 'appearance') return !!preferences.folioAppearance;
    if (id === 'motion') return !!preferences.folioAppearance && !!preferences.motionPreference;
    return true;
}
