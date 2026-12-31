import { describe, expect, it } from 'vitest';
import { renderAnimatedSimpleMarkdown, renderSimpleMarkdown } from './simple-markdown';

describe('simple-markdown', () => {
	it('escapes HTML against XSS in both renderers', () => {
		const input = '<script>alert("xss")</script> & <b>bold</b>';
		const plain = renderSimpleMarkdown(input);
		const animated = renderAnimatedSimpleMarkdown(input);

		expect(plain).not.toContain('<script>');
		expect(plain).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
		expect(plain).toContain('&amp;');
		expect(animated.html).not.toContain('<script>');
		expect(animated.html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
		expect(animated.html).toContain('&amp;');
	});

	it('returns empty result for empty input', () => {
		expect(renderAnimatedSimpleMarkdown('')).toEqual({
			html: '',
			totalDelayMs: 0,
			chunkCount: 0
		});
	});

	it('wraps chunks with non-decreasing delays ending at totalDelayMs', () => {
		const result = renderAnimatedSimpleMarkdown('Uno dos tres cuatro cinco seis');
		const delays = Array.from(result.html.matchAll(/--chunk-delay:\s*(\d+)ms/g), (m) =>
			Number(m[1])
		);

		expect(result.chunkCount).toBe(6);
		expect(delays).toHaveLength(6);
		expect(delays[0]).toBe(0);
		expect(delays[delays.length - 1]).toBe(result.totalDelayMs);
		for (let i = 1; i < delays.length; i++) {
			expect(delays[i]).toBeGreaterThanOrEqual(delays[i - 1]);
		}
	});

	it('preserves HTML tags, entities, and whitespace after closing tags', () => {
		const input = '**Hola** mundo A & B\n- Item uno\n- Item dos';
		const result = renderAnimatedSimpleMarkdown(input);

		expect(result.html).toContain('<p class="mb-2 last:mb-0">');
		expect(result.html).toContain('<strong class="font-semibold">');
		expect(result.html).toContain('</strong> <span class="assistant-reveal-chunk"');
		expect(result.html).toContain('<ul class="my-1.5 list-disc space-y-1 pl-5">');
		expect(result.html).toContain('<li>');
		expect(result.html).toContain('&amp;');
		expect(result.html).not.toMatch(/<span class="assistant-reveal-chunk"[^>]*>[^<]*<\/p>/);
		expect(result.html).not.toMatch(/<span class="assistant-reveal-chunk"[^>]*>[^<]*<\/strong>/);
	});

	it('keeps inline code blocks atomic inside a single chunk', () => {
		const input = 'Usa `code_example con espacio` ahora';
		const result = renderAnimatedSimpleMarkdown(input);

		const codeMatches = result.html.match(
			/<span class="assistant-reveal-chunk" style="--chunk-delay: \d+ms"><code class="[^"]+">code_example con espacio<\/code><\/span>/g
		);
		expect(codeMatches).toHaveLength(1);
	});

	it('caps chunkCount and totalDelayMs for long texts', () => {
		const longText = Array.from({ length: 240 }, (_, i) => `palabra${i}`).join(' ');
		const result = renderAnimatedSimpleMarkdown(longText, { maxChunks: 40, maxDurationMs: 600 });

		expect(result.chunkCount).toBeLessThanOrEqual(40);
		expect(result.totalDelayMs).toBeLessThanOrEqual(600);
	});
});
