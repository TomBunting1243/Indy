import {describe, expect, it} from 'vitest';
import {propertyChangeText} from '../src/tv-sheets';

describe('metadata review text', () => {
    it('formats both precision values without rewriting the property change', () => {
        const change = Object.freeze({group: 'Changed', label: 'release_date_precision', before: 'year', after: 'month'} as const);
        expect(propertyChangeText(change, true)).toEqual({label: 'Release date precision', description: 'Year → Month'});
        expect(change.label).toBe('release_date_precision');
        expect(propertyChangeText({...change, after: 'day'}, true).description).toBe('Year → Day');
        expect(propertyChangeText({...change, after: 'user-defined'}, true).description).toBe('Year → user-defined');
    });

    it.each([
        ['release_date_type', 'Release type', 'Publication date (edition)'],
        ['release_date_source', 'Release date source', 'https://openlibrary.org/works/OL20893680W'],
        ['release_date_region', 'Release region', 'US'],
        ['Open Library Key', 'Open Library Key', '/books/OL28439584M'],
        ['Director', 'Director', '[[Library/People/Greta Gerwig|Greta Gerwig]]'],
    ])('preserves the exact value for %s', (key, label, after) => {
        expect(propertyChangeText({group: 'Changed', label: key, after}, true)).toEqual({label, description: after});
    });

    it('keeps percentage formatting specific to book progress', () => {
        const change = {group: 'Changed', label: 'Progress', before: '10', after: '11.5'} as const;
        expect(propertyChangeText(change, true).description).toBe('10% → 11.5%');
        expect(propertyChangeText(change, false).description).toBe('10 → 11.5');
    });
});
