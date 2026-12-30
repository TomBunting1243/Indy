import {propertyRegistry} from './property-registry';

// Creation and existing-note edits must agree on fields another service owns,
// including names that are not registered yet.
const prefix = /^(?:plex_|arr_|radarr_|sonarr_|download_status$)/iu;
const spellings = new Set(propertyRegistry.filter(entry => prefix.test(entry.key))
    .flatMap(entry => [entry.key, ...entry.aliases]).map(name => name.toLowerCase()));

export function serviceOwnedProperty(name: string): boolean {
    return prefix.test(name) || spellings.has(name.toLowerCase());
}
