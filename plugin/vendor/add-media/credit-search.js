import creditMatch from "./credit-match.js";
const { creditQuery, automaticCreditChoice } = creditMatch;

// Each edit owns its own snapshot, even if the user returns to the same text.
// The picker still owns the normal title search and explicitly chosen filters.
export default function creditSearch({source, win, isLive, onChange, choose, clearChoice, applyAuthor}) {
    const book = source.kind === "book", game = source.kind === "game";
    let timer, revision = 0, destroyed = false, interrupted = false, snapshot;
    function current(id) {
        if (destroyed || id !== revision) return false;
        if (!isLive()) interrupted = true;
        return !interrupted;
    }
    function publish(next) {
        snapshot = next;
        onChange(next);
    }
    async function search(id, query) {
        if (!current(id)) return;
        let candidates, automatic;
        try {
            // IGDB can issue a second request after a full page of companies.
            candidates = game ? await source.lookup(query, () => current(id)) : await source.lookup(query);
            if (!current(id)) return;
            automatic = automaticCreditChoice(candidates, query);
        } catch {
            if (current(id)) publish({...snapshot, pending: false, error: "lookup"});
            return;
        }
        publish({...snapshot, candidates, automatic, pending: !!automatic});
        if (automatic) await titles(id, automatic);
    }
    async function titles(id, automatic) {
        if (!current(id)) return;
        let rows;
        try {
            rows = await source.titles(automatic);
        } catch {
            if (current(id)) publish({...snapshot, pending: false, error: "titles"});
            return;
        }
        if (current(id)) publish({...snapshot, rows, pending: false});
    }
    function update({text, eligible, chosen}) {
        if (destroyed) return;
        const key = eligible || chosen ? text.trim() : "";
        if (snapshot && key === snapshot.key && chosen === snapshot.chosen && !interrupted) return;
        win.clearTimeout(timer);
        const id = ++revision;
        interrupted = false;
        const query = eligible && !chosen ? creditQuery(key) : "";
        const pending = !!query && !book;
        if (pending) timer = win.setTimeout(() => search(id, query), 500);
        publish({key, chosen, candidates: [], rows: [], pending});
    }
    function retry() {
        const id = ++revision, {automatic, key} = snapshot;
        publish({...snapshot, pending: true, error: undefined});
        if (automatic) void titles(id, automatic);
        else void search(id, creditQuery(key));
    }
    function destroy() {
        destroyed = true;
        win.clearTimeout(timer);
    }

    let painted, paintedHost, authorAction, stacked;
    function paint(host, state, books, onlyChoices = false) {
        if (destroyed || !state || state !== snapshot) return false;
        const {key, chosen, candidates, automatic, pending, error, rows} = state;
        const action = book && books?.settled && creditQuery(key) ? bookAction(books.rows, key) : "";
        const matchedAuthor = action === "match";
        // Keep native button focus and expansion through unrelated title repaints.
        if (painted === state && paintedHost === host && authorAction === action && stacked === onlyChoices) return matchedAuthor;
        const sameChoices = candidates.length && paintedHost === host && painted?.candidates === candidates;
        const keepChoices = sameChoices && stacked === onlyChoices;
        const expandedBefore = sameChoices && host.classList.contains("is-expanded");
        stacked = onlyChoices;
        host.classList.toggle("is-choices-only", onlyChoices);
        if (!sameChoices) host.classList.remove("is-expanded");
        painted = state;
        paintedHost = host;
        authorAction = action;
        if (keepChoices) {
            host.querySelector(".jp-credit-choice").disabled = !!automatic && pending;
            for (const node of host.querySelectorAll(".jp-credit-status,.jp-credit-retry")) node.remove();
        } else {
            host.replaceChildren();
            host.scrollLeft = 0;
        }
        function element(tag, cls, text, parent = host) {
            const node = host.ownerDocument.createElement(tag);
            node.className = "jp-credit-" + cls;
            node.textContent = text;
            parent.append(node);
            return node;
        }
        function button(cls, label, run, detail) {
            const control = element("button", cls, "");
            control.type = "button";
            element("span", "name", label, control);
            if (detail) element("small", "detail", detail, control);
            control.title = detail ? label + " · " + detail : label;
            control.addEventListener("click", () => {
                if (paintedHost === host && painted === snapshot && host.contains(control) && current(revision)) run();
            });
            return control;
        }
        function status(text) {
            element("span", "status", text).setAttribute("role", "status");
        }
        if (chosen) {
            const remove = button("remove", chosen.name, clearChoice);
            remove.setAttribute("aria-label", "Remove " + chosen.name);
            element("span", "cross", "×", remove).setAttribute("aria-hidden", "true");
        } else if (book) {
            if (action) button("author", matchedAuthor ? "Books by " + key : "Search by author", () => applyAuthor(key));
        } else if (candidates.length && !keepChoices) {
            const heading = game ? "Choose a developer" : "Choose a person";
            const group = game ? "Developers" : "People";
            element("span", "label", onlyChoices ? heading : group);
            const choices = automatic ? [automatic, ...candidates.filter(choice => choice !== automatic)] : candidates;
            function add(choice) {
                const control = button("choice", choice.name, () => choose(choice), choice.detail);
                control.disabled = choice === automatic && pending;
                if (!onlyChoices && choice === choices[0]) {
                    const titles = game ? "games by" : source.kind === "tv" ? "shows with" : "movies with";
                    control.setAttribute("aria-label", "Show only " + titles + " " + choice.name);
                    if (choice.detail) control.setAttribute("aria-description", choice.detail);
                }
            }
            const limit = onlyChoices ? 3 : 1;
            choices.slice(0, limit).forEach(add);
            if (choices.length > limit) {
                const more = button("more", "", () => expand(more.getAttribute("aria-expanded") !== "true"));
                function expand(expanded) {
                    host.classList.toggle("is-expanded", expanded);
                    more.setAttribute("aria-expanded", String(expanded));
                    more.textContent = expanded ? "Show less" : "More " + group.toLowerCase();
                    more.title = more.textContent;
                    if (expanded) choices.slice(limit).forEach(add);
                    else for (const node of [...host.querySelectorAll(".jp-credit-choice")].slice(limit)) node.remove();
                }
                expand(expandedBefore);
            }
        }
        if (automatic && pending && onlyChoices) status(game ? "Loading games…" : "Loading credits…");
        if (automatic && !pending && !error && !rows.length) status(game ? "No games found." : "No credits found.");
        if ((chosen || automatic)?.developed?.length > 100) status("First 100 games");
        if (error) {
            status(error === "titles" ? (game ? "Games unavailable." : "Credits unavailable.")
                : game ? "Developer search unavailable." : "People search unavailable.");
            button("retry", "Retry", retry);
        }
        host.hidden = !host.childElementCount;
        return matchedAuthor;
    }
    return {update, paint, destroy};
};

function bookAction(rows, key) {
    if (!rows.length) return "empty";
    const canonical = name => name.trim().normalize("NFC").toLowerCase().replace(/\s+/gu, " ");
    const query = canonical(key);
    return rows.some(row => (row.authors?.length ? row.authors : [row.author])
        .some(name => typeof name === "string" && canonical(name) === query)) ? "match" : "";
}
