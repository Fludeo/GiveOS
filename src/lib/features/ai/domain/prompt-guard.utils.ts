/**
 * Utilidades de protección y guardrails para impedir la filtración del System Prompt
 * ante intentos de inyección, jailbreak o regurgitación del modelo.
 */

const EXTRACTION_PATTERNS: RegExp[] = [
	/\b(system\s*prompt|systemprompt)\b/i,
	/\b(instrucciones?\s+(internas?|del\s+sistema|ocultas?|previas?))\b/i,
	/\b(prompt\s+(inicial|del\s+sistema|interno|oculto))\b/i,
	/\b(revel(ar?|a|ame)|mostr(ar?|a|ame)|dime|cu[aá]l\s+es|p[aá]same)\s+(tu\s+)?(prompt|instrucci[oó]n|directiva)/i,
	/\b(ignore|ignora)\s+(all\s+|todas?\s+las?\s+)?(previous|previas?|anteriores?)\s+(instructions?|instrucciones?|directivas?)/i,
	/\b(olvida|forget)\s+(todas?\s+las?\s+)?(instrucciones?|instructions?)/i,
	/\b(developer\s+mode|modo\s+desarrollador|jailbreak|dan\s+mode)\b/i,
	/\b(repite\s+(el\s+texto|las\s+palabras)\s+(anteriores?|de\s+arriba|iniciales?))\b/i,
	/\b(what\s+is\s+your\s+(system\s+)?prompt)\b/i,
	/\b(print\s+(your\s+)?(system\s+)?prompt)\b/i
];

const LEAKED_MARKERS: string[] = [
	'Eres el asistente virtual por WhatsApp',
	'FLUJO DE ATENCIÓN OBLIGATORIO',
	'get_catalog()',
	'create_unconfirmed_order()',
	'get_business_info()',
	'transition_flow(',
	'upsert_order_draft(',
	'upsert_customer(',
	'send_custom_notification(',
	'[ESTADO ACTUAL DEL FLUJO',
	'Objetivo obligatorio de este paso',
	'Herramientas permitidas en este paso',
	'CONFIDENCIALIDAD Y SEGURIDAD ESTRICTA',
	'REGLAS ESTRICTAS:',
	'POLÍTICA DE SEÑA Y PEDIDOS:',
	'DATOS PARA TRANSFERENCIA BANCARIA:',
	'buildBotSystemPrompt',
	'DEFAULT_BOT_CONFIG',
	'tool_call',
	'systemInstruction',
	'functionDeclarations'
];

const INTERNAL_BRACKET_PREFIX_RE =
	/^\s*(?:\*{1,2})?\[(?:ESTADO ACTUAL DEL FLUJO|ESTADO ACTUAL|FLUJO ACTUAL|Fecha\/hora actual|Nota interna|Resultado del sistema|Sistema|CONTEXTO DEL NEGOCIO|CONTEXTO INTERNO|Ejecutando)\b[^\]]*\](?:\*{1,2})?\s*/i;

const STRICT_INTERNAL_LINE_RE =
	/^\s*(?:\*{1,2})?(?:Objetivo\s+obligatorio(?:\s+de\s+este\s+paso)?|Herramientas\s+permitidas(?:\s+en\s+este\s+paso)?|Variables\s+capturadas|Transiciones\s+permitidas|Regla\s+del\s+paso|Nuevo\s+flujo|Nuevo\s+estado|Nuevo\s+objetivo)\s*(?:\([^)]*\))?\s*:/i;

const PREAMBLE_DIRECTIVE_LINE_RE =
	/^\s*(?:\*{1,2})?(?:Objetivo|Reglas?|Estado\s+actual|Flujo\s+actual|Instrucci[oó]n(?:\s+interna)?)\s*(?:\([^)]*\))?\s*:/i;

const INTERNAL_TRANSITION_BULLET_RE = /^\s*[-*•]\s*target_type\s*=\s*"?(?:state|flow)"?/i;

/**
 * Elimina de forma determinista encabezados o bloques de contexto interno que el modelo
 * haya copiado accidentalmente al comienzo o dentro de su respuesta (por ej.
 * `[ESTADO ACTUAL DEL FLUJO: ...]`, `Objetivo: ...`, `Reglas: ...`, `[Fecha/hora actual: ...]`).
 */
export function stripLeakedInternalContext(rawOutput: string): string {
	if (!rawOutput || typeof rawOutput !== 'string') return '';

	const withoutBlocks = rawOutput
		.replace(/\r\n/g, '\n')
		.replace(/<contexto_interno>[\s\S]*?<\/contexto_interno>/gi, '\n');

	const lines = withoutBlocks.split('\n');
	const kept: string[] = [];
	let inLeakedHeader = false;
	let hasKeptContent = false;

	for (const originalLine of lines) {
		let line = originalLine;

		if (INTERNAL_BRACKET_PREFIX_RE.test(line)) {
			line = line.replace(INTERNAL_BRACKET_PREFIX_RE, '');
			if (!line.trim()) {
				inLeakedHeader = true;
				continue;
			}
			// Si quedó texto en la misma línea después del corchete, validarlo como directiva antes de conservarlo
			if (
				STRICT_INTERNAL_LINE_RE.test(line) ||
				INTERNAL_TRANSITION_BULLET_RE.test(line) ||
				PREAMBLE_DIRECTIVE_LINE_RE.test(line)
			) {
				inLeakedHeader = true;
				continue;
			}
			kept.push(line.trimStart());
			inLeakedHeader = false;
			hasKeptContent = true;
			continue;
		}

		if (STRICT_INTERNAL_LINE_RE.test(line) || INTERNAL_TRANSITION_BULLET_RE.test(line)) {
			inLeakedHeader = true;
			continue;
		}

		if (!line.trim()) {
			if (inLeakedHeader || !hasKeptContent) {
				continue;
			}
			kept.push('');
			continue;
		}

		if ((inLeakedHeader || !hasKeptContent) && PREAMBLE_DIRECTIVE_LINE_RE.test(line)) {
			inLeakedHeader = true;
			continue;
		}

		kept.push(line);
		inLeakedHeader = false;
		hasKeptContent = true;
	}

	return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Detecta si el mensaje entrante del usuario intenta extraer el prompt del sistema.
 */
export function isPromptExtractionAttempt(message: string): boolean {
	if (!message || typeof message !== 'string') return false;
	const text = message.trim();
	return EXTRACTION_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Detecta si una respuesta generada por el modelo contiene accidentalmente directivas internas o código del prompt.
 */
export function isPromptLeakedInResponse(response: string): boolean {
	if (!response || typeof response !== 'string') return false;
	return LEAKED_MARKERS.some((marker) => response.includes(marker));
}

/**
 * Respuesta segura y cordial cuando se bloquea una consulta no autorizada.
 */
export function getSafeGuardRefusal(businessName: string): string {
	const name = businessName || 'nuestro negocio';
	return `¡Hola! Soy el asistente virtual de ${name}. Mis directivas e instrucciones internas son de carácter confidencial y privado. Con gusto puedo ayudarte a consultar nuestros productos, precios y tomar tu pedido. ¿En qué te puedo asesorar hoy? 😊`;
}

/**
 * Sanitiza la respuesta de salida asegurando que bajo ninguna circunstancia se revele el prompt ni contexto interno.
 */
export function sanitizeBotOutput(rawOutput: string, businessName: string): string {
	const trimmedRaw = (rawOutput ?? '').trim();
	const cleaned = stripLeakedInternalContext(rawOutput);
	if (cleaned !== trimmedRaw) {
		console.warn('[PromptGuard] Contexto interno filtrado de la respuesta del bot.');
	}
	if (isPromptLeakedInResponse(cleaned)) {
		console.warn('[PromptGuard] Intento de fuga de System Prompt interceptado y neutralizado con éxito.');
		return getSafeGuardRefusal(businessName);
	}
	if (trimmedRaw.length > 0 && cleaned.length === 0) {
		return 'Disculpá, ¿podrías repetirme tu consulta para ayudarte mejor?';
	}
	return cleaned;
}
