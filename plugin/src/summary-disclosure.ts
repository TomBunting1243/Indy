const expanded = new WeakSet<HTMLElement>();
const unsafe = '[hidden],[aria-hidden="true"],[inert],[style],a,button,input,select,textarea,summary,[tabindex],[contenteditable],img,picture,video,audio,iframe,object,embed,svg,canvas,.internal-embed,.external-embed,.media-embed';

/** Keep Markdown intact. Only the clamped paragraph reports its actual line overflow. */
export function foldSummary(root: HTMLElement, host: HTMLElement, content: HTMLElement, threshold: number) {
    const paragraph = content === host ? host.querySelector(':scope > p') : content.firstElementChild;
    const body = content === host ? paragraph : content;
    const eligible = () => paragraph?.tagName === 'P' && host.contains(paragraph) &&
        // Reading can strip a standalone field label and leave an empty first paragraph.
        !!paragraph.textContent?.trim() && !paragraph.matches(unsafe) &&
        (content === host || content.firstElementChild === paragraph && !content.querySelector(':scope > :not(p)')) &&
        (body?.textContent?.trim().length ?? 0) > threshold && !body?.querySelector(unsafe);
    if (!paragraph || !eligible() || expanded.has(host) || host.querySelector(':scope > .library-lede-more')) return;
    root.classList.add('is-folded');
    root.classList.toggle('is-short-summary',threshold === 250);
    const more = host.createEl('button',{cls:'library-lede-more',text:'More',attr:{type:'button'}});
    const win = root.ownerDocument.defaultView;
    const measure = () => {
        const height = paragraph.clientHeight;
        // During a hidden mount or a layout change, never suppress sibling prose
        // until the first paragraph has a visible box of its own.
        if (content !== host && paragraph.nextElementSibling) root.classList.toggle('is-folded',height > 0);
        const hidden = !paragraph.isConnected || !height || !(paragraph.scrollHeight > height + 1 ||
            content !== host && [...content.children].some(child => child !== paragraph && !child.hasAttribute('hidden') && child.textContent?.trim()
                && win?.getComputedStyle(child).display === 'none'));
        if (more.hidden !== hidden) more.hidden = hidden;
    };
    const Resize = win?.ResizeObserver;
    const observer = Resize && new Resize(measure);
    observer?.observe(paragraph);
    measure();
    let active = true;
    const release = () => {
        if (!active) return;
        active = false;
        observer?.disconnect();
        root.classList.remove('is-folded','is-short-summary');
        more.remove();
    };
    more.addEventListener('click',event => {
        event.stopPropagation();
        expanded.add(host);
        release();
    },{once:true});
    return {more,release,refresh:()=>{
        if (!eligible() || !host.contains(more)) return false;
        measure();
        return true;
    }};
}
