/** Keep the complete, formatted passage in the disclosure. The label is plain text. */
export function excerptHost(parent: HTMLElement, text: string, choice: string, label: string) {
    const limit = Number(choice);
    if (!limit || text.length <= limit) return parent;
    const chars = Array.from(text);
    if (chars.length <= limit) return parent;
    const details = parent.createEl('details', {cls: 'library-excerpt'});
    const summary = details.createEl('summary');
    summary.createSpan({text: label});
    summary.createSpan({text: ' · ' + chars.slice(0, limit).join('') + '…'});
    for (const event of ['click','keydown','touchstart']) details.addEventListener(event, e => e.stopPropagation());
    return details.createDiv();
}
