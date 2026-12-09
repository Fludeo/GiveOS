/**
 * Normalización determinista de respuestas del bot para asegurar Markdown válido
 * en la web (/messages, /chat-test) y conversión limpia al formato nativo de WhatsApp.
 */

const EMOJI_REGEX = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu;

export interface NormalizeBotMarkdownOptions {
	useEmojis?: boolean;
}

/**
 * Normaliza la salida del LLM a Markdown canónico limpio (`**negrita**` y listas `- `):
 * - Convierte encabezados (# Título) en negrita (**Título**)
 * - Colapsa asteriscos rotos (****texto****, ***texto***) en **texto**
 * - Quita espacios internos inválidos en negritas (** texto ** -> **texto**)
 * - Elimina líneas o bloques vacíos de asteriscos (****)
 * - Normaliza viñetas (* item / • item -> - item)
 * - Si useEmojis === false, elimina deterministamente cualquier emoji/ícono Unicode
 */
export function normalizeBotMarkdown(
	rawText: string,
	options: NormalizeBotMarkdownOptions = {}
): string {
	if (!rawText) return '';

	const useEmojis = options.useEmojis === true;
	let text = rawText.replace(/\r\n/g, '\n');

	// 1. Eliminar emojis deterministamente primero si useEmojis es false
	// (evita dejar espacios sueltos dentro de **negritas** o encabezados)
	if (!useEmojis) {
		text = text.replace(EMOJI_REGEX, '');
	}

	// 2. Convertir encabezados Markdown (#, ##, ###) a negrita limpia
	text = text.replace(/^[ \t]*#{1,6}[ \t]+(.+?)[ \t]*$/gm, (_, heading: string) => {
		const cleanHeading = heading.replace(/^\*+|\*+$/g, '').trim();
		return cleanHeading ? `**${cleanHeading}**` : '';
	});

	// 3. Normalizar listas con * o • al inicio de línea a guion (- ) para evitar colisiones con negrita/cursiva
	text = text.replace(/^[ \t]*[*•][ \t]+/gm, '- ');

	// 4. Colapsar 3 o más asteriscos alrededor de texto (***texto***, ****texto****) a **texto**
	text = text.replace(/\*{3,}([^*\n]+?)\*{3,}/g, '**$1**');

	// 5. Corregir espacios internos en negritas (** texto ** -> **texto**)
	text = text.replace(/\*\*([ \t]*[^*\n]+?[ \t]*)\*\*/g, (_, inner: string) => {
		const trimmed = inner.trim();
		return trimmed ? `**${trimmed}**` : '';
	});

	// 6. Eliminar líneas o tokens sueltos de 2+ asteriscos vacíos (ej. "****" sin contenido)
	text = text.replace(/^[ \t]*\*{2,}[ \t]*$/gm, '');
	text = text.replace(/(^|\s)\*{2,}(?=\s|$)/g, '$1');

	// 7. Limpiar espacios múltiples por línea y limitar saltos de línea a máximo 2
	text = text
		.split('\n')
		.map((line) => line.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([.,!?;:])/g, '$1').trimEnd())
		.join('\n');

	text = text.replace(/\n{3,}/g, '\n\n').trim();

	return text;
}

/**
 * Convierte Markdown canónico (**negrita**, __negrita__, - lista) al formato nativo de WhatsApp
 * (*negrita*, _cursiva_, - lista), evitando que WhatsApp muestre asteriscos literales (**).
 */
export function formatMarkdownForWhatsApp(canonicalMarkdown: string): string {
	if (!canonicalMarkdown) return '';
	return canonicalMarkdown
		.replace(/\*\*([^*\n]+?)\*\*/g, '*$1*')
		.replace(/__([^_\n]+?)__/g, '*$1*');
}

/**
 * Convierte Markdown canónico a texto limpio para canales que no soportan Markdown
 * (como Instagram DM o Facebook Messenger):
 * - Quita delimitadores de negrita (**texto**, __texto__) para no mostrar asteriscos literales
 * - Convierte viñetas "- " en "• " para mejor lectura
 * - Preserva listas numeradas (1. 2. ...) y saltos de línea
 */
export function formatMarkdownForPlainTextChannel(canonicalMarkdown: string): string {
	if (!canonicalMarkdown) return '';
	return canonicalMarkdown
		.replace(/\*\*([^*\n]+?)\*\*/g, '$1')
		.replace(/__([^_\n]+?)__/g, '$1')
		.replace(/^[ \t]*-[ \t]+/gm, '• ');
}

export type OutboundMessageChannel = 'web' | 'whatsapp' | 'instagram' | 'messenger' | (string & {});

/**
 * Adaptador de salida por canal a partir del Markdown canónico interno.
 * Se aplica únicamente al enviar al canal externo (nunca modifica el prompt ni el historial del LLM,
 * por lo que no afecta el prompt caching).
 */
export function formatMessageForChannel(
	canonicalMarkdown: string,
	channel: OutboundMessageChannel
): string {
	if (!canonicalMarkdown) return '';
	switch (channel) {
		case 'whatsapp':
			return formatMarkdownForWhatsApp(canonicalMarkdown);
		case 'instagram':
		case 'messenger':
			return formatMarkdownForPlainTextChannel(canonicalMarkdown);
		case 'web':
		default:
			return canonicalMarkdown;
	}
}
