import type {FieldValue,MediaField} from './media-fields';
import type {TitleProfile} from './media-customization';
import {titleFields} from './title-catalog';
import {localTitleValue} from './title-local-value';

export interface TitleResult {
    value?:FieldValue;
    via?:string;
    reason?:string;
    absence?:'missing'|'blank';
}

export function titleValue(profile:TitleProfile,field:MediaField,fm:Record<string,unknown>):TitleResult {
    return localTitleValue(profile,titleFields(profile),field.id,fm);
}
