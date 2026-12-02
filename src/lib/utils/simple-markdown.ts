function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function renderInlineMarkdown(escapedLine: string): string {
	return escapedLine
		.replace(/\*{3,}([^*\n]+?)\*{3,}/g, '**$1**')
		.replace(/(^|\s)\*{2,}(?=\s|$)/g, '$1')
		.replace(/`([^`]+)`/g, '<code class="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">$1</code>')
		.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold">$1</strong>')
		.replace(/__([^_]+)__/g, '<strong class="font-semibold">$1</strong>')
		.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<strong class="font-semibold">$2</strong>');
}

/**
 * Convierte un subconjunto seguro de Markdown (negritas, cursivas, código inline,
 * títulos, listas con viñetas/numeradas y párrafos) en HTML escapado contra XSS.
 */
export function renderSimpleMarkdown(input: string): string {
	if (!input) return '';

	const lines = escapeHtml(input).replace(/\r\n/g, '\n').split('\n');
	const htmlParts: string[] = [];

	let i = 0;
	while (i < lines.length) {
		const rawLine = lines[i];
		const trimmed = rawLine.trim();

		if (!trimmed) {
			i++;
			continue;
		}

		// Encabezados (#, ##, ###)
		const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
		if (headingMatch) {
			htmlParts.push(`<p class="mb-1.5 font-semibold">${renderInlineMarkdown(headingMatch[1])}</p>`);
			i++;
			continue;
		}

		// Lista con viñetas (- o *)
		if (/^[-*•]\s+/.test(trimmed)) {
			const items: string[] = [];
			while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
				const content = lines[i].trim().replace(/^[-*•]\s+/, '');
				items.push(`<li>${renderInlineMarkdown(content)}</li>`);
				i++;
			}
			htmlParts.push(`<ul class="my-1.5 list-disc space-y-1 pl-5">${items.join('')}</ul>`);
			continue;
		}

		// Lista numerada (1. 2. ...)
		if (/^\d+\.\s+/.test(trimmed)) {
			const items: string[] = [];
			while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
				const content = lines[i].trim().replace(/^\d+\.\s+/, '');
				items.push(`<li>${renderInlineMarkdown(content)}</li>`);
				i++;
			}
			htmlParts.push(`<ol class="my-1.5 list-decimal space-y-1 pl-5">${items.join('')}</ol>`);
			continue;
		}

		// Párrafo normal (agrupa líneas seguidas que no sean lista ni encabezado)
		const paragraphLines: string[] = [];
		while (
			i < lines.length &&
			lines[i].trim() !== '' &&
			!/^#{1,3}\s+/.test(lines[i].trim()) &&
			!/^[-*•]\s+/.test(lines[i].trim()) &&
			!/^\d+\.\s+/.test(lines[i].trim())
		) {
			paragraphLines.push(renderInlineMarkdown(lines[i].trim()));
			i++;
		}
		htmlParts.push(`<p class="mb-2 last:mb-0">${paragraphLines.join('<br />')}</p>`);
	}

	return htmlParts.join('');
}
