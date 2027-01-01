import type {SecretId} from './keys';

/** Credentials shown under Metadata services. IDs identify links, never secret values. */
export const METADATA_CREDENTIALS = [
    {id: 'jack-library-tmdb', label: 'TMDB API key', service: 'Movies and TV metadata'},
    {id: 'jack-library-igdb-client-id', label: 'IGDB client ID', service: 'Games metadata'},
    {id: 'jack-library-igdb-client-secret', label: 'IGDB client secret', service: 'Games metadata'},
    {id: 'jack-library-google-books', label: 'Google Books API key', service: 'Optional book searches'},
] as const satisfies readonly {id: SecretId; label: string; service: string}[];
export type MetadataCredentialId = typeof METADATA_CREDENTIALS[number]['id'];

const serviceDescriptions: Partial<Record<MetadataCredentialId, string>> = {
    'jack-library-google-books': 'Books · Google Books first when linked; Open Library if it is temporarily unavailable',
    'jack-library-tmdb': 'Movies and TV · v3 API key',
    'jack-library-igdb-client-id': 'Games · Twitch app',
    'jack-library-igdb-client-secret': 'Games · Same Twitch app',
};

export function metadataCredentialRow(id: MetadataCredentialId): {name: string; desc: string} {
    const credential = METADATA_CREDENTIALS.find(row => row.id === id);
    if (!credential) throw new Error('Unknown metadata credential');
    return {name: credential.label, desc: serviceDescriptions[id] ?? credential.service};
}
