export const movieWritingSlot = 'writing-f1daba90-8ec6-41e8-af15-b76e32514ee7';
export const movieWritingStamp = '<!-- library-movie-writing:v1:';

/** Display only. Keep the marker hidden as the user types. The writer separately
 * verifies the checksum before offering to replace any personal writing. */
export function movieWritingStampAt(body: string, slot: {name: string; from: number; to: number}) {
    if (slot.name !== movieWritingSlot) return;
    const at = body.indexOf(movieWritingStamp,slot.from);
    if (at < slot.from || at >= slot.to || !/\r?\n\r?\n$/u.test(body.slice(slot.from,at))) return;
    if (/^[a-f0-9]{16} -->\r?\n\r?\n$/u.test(body.slice(at + movieWritingStamp.length,slot.to))) return at;
}
