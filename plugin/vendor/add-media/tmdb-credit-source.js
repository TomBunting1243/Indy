const { tmdbCreditPeople, tmdbCreditTitles } = require("../../src/add-credit-catalog.ts");

// Resolve the configured provider when searching for people. Recheck
// the sheet and folder before handing a late response to the ordinary picker.
module.exports = function tmdbCreditSource(kind, tp, scoped, current, annotate) {
    const check = () => {
        scoped.check();
        const sheet = current();
        if (sheet?.source !== "tmdb" || sheet.retired || !sheet.modalEl.isConnected || sheet.modalEl.inert) {
            throw new Error("Library: Add Media closed");
        }
    };
    const request = async (method, value) => {
        check();
        const provider = tp.user.addProviders()?.tmdb;
        if (typeof provider?.[method] !== "function") throw new Error("Library: TMDB unavailable");
        const result = await provider[method](value);
        check();
        return result;
    };
    return {
        kind,
        lookup: async text => tmdbCreditPeople(await request("searchPeople", text)),
        titles: async ({id}) => {
            const person = await request("person", id);
            if (person?.id !== id) throw new Error("Library: TMDB returned a different person");
            return annotate(tmdbCreditTitles(person, kind));
        }
    };
};
