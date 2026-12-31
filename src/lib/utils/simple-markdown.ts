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

export interface AnimatedMarkdownResult {
	html: string;
	totalDelayMs: number;
	chunkCount: number;
}

interface MarkdownSegment {
	kind: 'raw' | 'chunk';
	html: string;
}

/**
 * Envuelve el HTML seguro generado por `renderSimpleMarkdown` en bloques inline
 * con `--chunk-delay` escalonado para revelar respuestas nuevas suavemente,
 * preservando etiquetas HTML, entidades y bloques `<code>` atómicos.
 */
export function renderAnimatedSimpleMarkdown(
	input: string,
	options?: { maxDurationMs?: number; maxChunks?: number }
): AnimatedMarkdownResult {
	const baseHtml = renderSimpleMarkdown(input);
	if (!baseHtml) {
		return { html: '', totalDelayMs: 0, chunkCount: 0 };
	}

	const maxDurationMs = options?.maxDurationMs ?? 720;
	const maxChunks = options?.maxChunks ?? 56;
	const parts = baseHtml.split(/(<code\b[^>]*>[\s\S]*?<\/code>|<[^>]+>)/g);

	// Paso 1: contar unidades atómicas (palabras y bloques <code>)
	let totalUnits = 0;
	for (const part of parts) {
		if (!part) continue;
		if (/^<code\b/i.test(part)) {
			totalUnits += 1;
			continue;
		}
		if (/^</.test(part)) {
			continue;
		}
		const tokens = part.match(/^\s+|\S+\s*/g) ?? [];
		for (const token of tokens) {
			if (!/^\s+$/.test(token)) {
				totalUnits += 1;
			}
		}
	}

	const wordsPerChunk = Math.max(1, Math.ceil(totalUnits / maxChunks));

	// Paso 2: agrupar texto en chunks sin cruzar etiquetas ni romper entidades
	const segments: MarkdownSegment[] = [];
	for (const part of parts) {
		if (!part) continue;

		if (/^<code\b/i.test(part)) {
			segments.push({ kind: 'chunk', html: part });
			continue;
		}

		if (/^</.test(part)) {
			segments.push({ kind: 'raw', html: part });
			continue;
		}

		const tokens = part.match(/^\s+|\S+\s*/g) ?? [];
		let buffer = '';
		let bufferWords = 0;

		const flushBuffer = () => {
			if (!buffer) return;
			segments.push({ kind: 'chunk', html: buffer });
			buffer = '';
			bufferWords = 0;
		};

		for (const token of tokens) {
			if (/^\s+$/.test(token)) {
				if (bufferWords === 0) {
					segments.push({ kind: 'raw', html: token });
				} else {
					buffer += token;
				}
				continue;
			}

			buffer += token;
			bufferWords += 1;
			if (bufferWords >= wordsPerChunk) {
				flushBuffer();
			}
		}

		flushBuffer();
	}

	const chunkCount = segments.reduce((acc, s) => acc + (s.kind === 'chunk' ? 1 : 0), 0);
	const totalDelayMs =
		chunkCount <= 1 ? 0 : Math.min(maxDurationMs, Math.max(140, (chunkCount - 1) * 24));

	let chunkIdx = 0;
	const html = segments
		.map((seg) => {
			if (seg.kind === 'raw') return seg.html;
			const delayMs =
				chunkCount <= 1 ? 0 : Math.round((chunkIdx / (chunkCount - 1)) * totalDelayMs);
			chunkIdx += 1;
			return `<span class="assistant-reveal-chunk" style="--chunk-delay: ${delayMs}ms">${seg.html}</span>`;
		})
		.join('');

	return { html, totalDelayMs, chunkCount };
}
