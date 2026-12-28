/* global module -- The Add picker loads this helper through CommonJS. */
// The picker passes parsed bare text. Pinned results and unfinished filters
// are handled by the picker before starting any secondary provider request.
function creditQuery(text) {
    if (typeof text !== "string" || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(text)) return "";
    const query = text.trim();
    if ([...query].length > 120 || !/\p{L}/u.test(query) || !/[\p{L}\p{Nd}].*[\p{L}\p{Nd}]/u.test(query)) return "";
    if (/[:/\\@#<>=[\]{}|^]|^[-,]|,$/u.test(query) || (query.match(/["“”]/gu) || []).length % 2) return "";
    if (/(?:^|\s)(?:www\.|[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b)/iu.test(query)) return "";
    if (/\b(?:(?:tt|nm|ol|tmdb|imdb|igdb|steam(?:[ -]*app)?(?:[ -]*id)?|app(?:[ -]*id)?|id)[ -]*\d+[amw]?|isbn(?:-1[03])?\b|\d{9}[x])\b/iu.test(query)
        || /^\d{9}x$/iu.test(query.replace(/[-\s]/gu, ""))) return "";
    return query;
}

function normalized(value) {
    return typeof value === "string" ? value.trim().toLowerCase().normalize("NFD")
        .replace(/\p{Diacritic}/gu, "").replace(/\s+/gu, " ")
        .replace(/[‘’]/gu, "'").replace(/[“”]/gu, '"').replace(/[‐‑‒–—]/gu, "-") : "";
}

const validId = id => Number.isSafeInteger(id) && id > 0;

function exactCreditChoice(candidates, text) {
    return chooseCredit(candidates, text, false);
}

function automaticCreditChoice(candidates, text) {
    return chooseCredit(candidates, text, true);
}

function chooseCredit(candidates, text, allowPartial) {
    const name = normalized(creditQuery(text));
    if (!name) return null;
    let choice = null;
    for (const row of candidates) {
        if (!validId(row?.id) || normalized(row.name) !== name) continue;
        if (choice && choice.id !== row.id) return null;
        choice ??= row;
    }
    // A duplicate exact name already returned null above. For partial
    // matches only the provider's first suggestion can win.
    const first = candidates[0];
    if (choice || !allowPartial || !validId(first?.id)) return choice;
    const full = normalized(first.name);
    const length = (name.match(/[\p{L}\p{Nd}]/gu) || []).length;
    if (length < 3 || candidates.some(row => validId(row?.id) && row.id !== first.id && normalized(row.name) === full)) return null;
    for (let at = full.indexOf(name); at >= 0; at = full.indexOf(name, at + 1)) {
        if (/[\p{L}\p{M}\p{Nd}]$/u.test(full.slice(0, at))) continue;
        if (length >= 4 || !/^[\p{L}\p{M}\p{Nd}]/u.test(full.slice(at + name.length))) return first;
    }
    return null;
}

function mergeCreditRows(ordinaryRows, autoCreditRows, query, kind) {
    const fields = kind === "movie" ? ["title", "original_title"] : kind === "tv" ? ["name", "original_name"] : ["name"];
    const target = normalized(query);
    // Recompute from all ordinary pages first so a later provider hit always
    // replaces its credit copy, including the row's original selection data.
    const seen = new Set();
    function first(row) {
        if ((row.media_type && row.media_type !== kind) || seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
    }
    const ordinary = ordinaryRows.filter(row => !validId(row?.id) || first(row));
    const extra = autoCreditRows.filter(row => validId(row?.id) && first(row));
    let at = 0;
    while (target && at < ordinary.length && fields.some(key => normalized(ordinary[at]?.[key]) === target)) at++;
    at = Math.max(1, at);
    return [...ordinary.slice(0, at), ...extra.slice(0, 3), ...ordinary.slice(at), ...extra.slice(3)];
}

module.exports = {automaticCreditChoice, creditQuery, exactCreditChoice, mergeCreditRows};
