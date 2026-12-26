import { v7 as uuidv7 } from 'uuid';
import { createHash } from 'crypto';
import { eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db';
import { getServices } from '#lib/server/container';
import { aiPromptCaches } from '#lib/server/db/schema';
import type {
	AiChatRequest,
	AiChatResponse,
	AiProvider,
	AiToolCall
} from '../domain/ai-provider.interface';

export interface GeminiProviderOptions {
	apiKey?: string;
	model?: string;
	enableCache?: boolean;
}

interface CachedContentEntry {
	resourceName: string;
	expiresAt: number;
}

// Registro en memoria de recursos cacheados para reutilizar entre peticiones y reducir consumo de tokens
const geminiCacheRegistry = new Map<string, CachedContentEntry>();
// Caché negativo en memoria: evita reintentar POST /cachedContents en cada turno si el prefijo
// fue rechazado por Gemini (ej. por debajo del umbral mínimo de tokens para caché explícito)
const geminiCacheSkipRegistry = new Map<string, number>();
const CACHE_SKIP_TTL_MS = 60 * 60 * 1000;

const UNSUPPORTED_GEMINI_SCHEMA_KEYS = new Set([
	'propertyNames',
	'additionalProperties',
	'$schema',
	'$id',
	'default',
	'examples',
	'exclusiveMinimum',
	'exclusiveMaximum'
]);

function sanitizeSchemaForGemini(schema: any): any {
	if (Array.isArray(schema)) {
		return schema.map(sanitizeSchemaForGemini);
	}
	if (schema && typeof schema === 'object') {
		const cleaned: Record<string, any> = {};
		for (const [key, value] of Object.entries(schema)) {
			if (UNSUPPORTED_GEMINI_SCHEMA_KEYS.has(key)) continue;
			if (key === 'const') {
				cleaned.enum = [String(value)];
				continue;
			}
			cleaned[key] = sanitizeSchemaForGemini(value);
		}
		return cleaned;
	}
	return schema;
}

export class GeminiAiProvider implements AiProvider {
	readonly id = 'gemini';
	readonly model: string;
	private apiKey: string;
	private enableCache: boolean;

	constructor(options?: GeminiProviderOptions) {
		this.apiKey = options?.apiKey || process.env.GEMINI_API_KEY || '';
		this.model = options?.model || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
		this.enableCache = options?.enableCache ?? (process.env.GEMINI_ENABLE_CACHE !== 'false');
	}

	/**
	 * Crea u obtiene un recurso de Context Caching en la API de Gemini si está habilitado y es admitido.
	 * Persiste el resourceName en DB (con caché L1 en RAM) para sobrevivir reinicios/deploys.
	 */
	private async getOrSetCachedContent(
		systemInstruction: string,
		toolsConfig?: Array<Record<string, any>>,
		ttlSeconds?: number
	): Promise<string | null> {
		if (!this.enableCache || !systemInstruction) return null;

		const defaultTtl = Number(process.env.GEMINI_CACHE_TTL_SECONDS) || 3600;
		const effectiveTtlSeconds = Math.max(300, Math.round(ttlSeconds ?? defaultTtl));
		const safetyMarginMs = Math.min(10 * 60 * 1000, Math.round(effectiveTtlSeconds * 1000 * 0.1));

		const normalizedModel = this.model.startsWith('models/')
			? this.model
			: `models/${this.model}`;

		const cacheKey = createHash('sha256')
			.update(`${normalizedModel}::${systemInstruction}::${JSON.stringify(toolsConfig || [])}`)
			.digest('hex');

		const nowMs = Date.now();
		const skipUntil = geminiCacheSkipRegistry.get(cacheKey);
		if (skipUntil && skipUntil > nowMs) {
			return null;
		}
		const existingMem = geminiCacheRegistry.get(cacheKey);
		if (existingMem && existingMem.expiresAt > nowMs) {
			return existingMem.resourceName;
		}

		// Buscar en DB si no está en RAM (ej. tras reinicio del servidor)
		try {
			const db = getDb();
			const row = await db.query.aiPromptCaches.findFirst({
				where: eq(aiPromptCaches.cacheKey, cacheKey)
			});
			if (row && row.expiresAt.getTime() - safetyMarginMs > nowMs) {
				geminiCacheRegistry.set(cacheKey, {
					resourceName: row.resourceName,
					expiresAt: row.expiresAt.getTime() - safetyMarginMs
				});
				return row.resourceName;
			}
		} catch {
			// Si la tabla aún no existe o falla DB, continuar con RAM
		}

		try {
			const cacheUrl = `https://generativelanguage.googleapis.com/v1beta/cachedContents?key=${this.apiKey}`;
			const res = await fetch(cacheUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					model: normalizedModel,
					contents: [],
					systemInstruction: {
						parts: [{ text: systemInstruction }]
					},
					tools: toolsConfig,
					ttl: `${effectiveTtlSeconds}s`
				})
			});

			if (res.ok) {
				const data = await res.json();
				if (data.name) {
					const expiresAtDate = new Date(nowMs + effectiveTtlSeconds * 1000);
					geminiCacheRegistry.set(cacheKey, {
						resourceName: data.name,
						expiresAt: expiresAtDate.getTime() - safetyMarginMs
					});
					try {
						const db = getDb();
						await db
							.insert(aiPromptCaches)
							.values({
								cacheKey,
								provider: this.id,
								model: normalizedModel,
								resourceName: data.name,
								expiresAt: expiresAtDate,
								updatedAt: new Date()
							})
							.onConflictDoUpdate({
								target: aiPromptCaches.cacheKey,
								set: {
									resourceName: data.name,
									expiresAt: expiresAtDate,
									updatedAt: new Date()
								}
							});
					} catch {
						// Fallback silencioso a RAM
					}
					console.log(
						`[GeminiAiProvider] Context Caching activado en API: "${data.name}" (TTL ${effectiveTtlSeconds}s).`
					);
					return data.name;
				}
			} else {
				// Si la API rechaza el caché explícito (ej: prefijo por debajo del umbral mínimo de tokens),
				// memoizamos la omisión por 1h para no repetir un POST /cachedContents innecesario en cada turno
				// y delegamos al caché implícito automático de Gemini.
				if (res.status === 400 || res.status === 403 || res.status === 404) {
					geminiCacheSkipRegistry.set(cacheKey, nowMs + CACHE_SKIP_TTL_MS);
					const reason = await res.text().catch(() => '');
					console.info(
						`[GeminiAiProvider] Caché explícito omitido (HTTP ${res.status}); usando caché implícito automático. ${reason.slice(0, 160)}`
					);
				}
			}
		} catch (_) {
			// En caso de fallo de red al crear el cache, fallback transparente
		}

		return null;
	}

	async chat(request: AiChatRequest): Promise<AiChatResponse> {
		if (!this.apiKey) {
			throw new Error(
				'[GeminiAiProvider] GEMINI_API_KEY no está configurada en las variables de entorno.'
			);
		}

		const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;

		// Formatear mensajes para el formato de Gemini API
		const contents: Array<{ role: string; parts: Array<Record<string, any>> }> = [];
		let systemInstruction: string | undefined = undefined;

		for (const m of request.messages) {
			if (m.role === 'system') {
				systemInstruction = m.content;
			} else if (m.role === 'tool') {
				contents.push({
					role: 'function',
					parts: [
						{
							functionResponse: {
								name: m.toolCallId || 'tool_response',
								response: { content: m.content }
							}
						}
					]
				});
			} else {
				contents.push({
					role: m.role === 'assistant' ? 'model' : 'user',
					parts: [{ text: m.content }]
				});
			}
		}

		// Herramientas en formato Gemini
		const toolsConfig =
			request.tools && request.tools.length > 0
				? [
						{
							functionDeclarations: request.tools.map((t) => ({
								name: t.name,
								description: t.description,
								parameters: sanitizeSchemaForGemini(t.parameters)
							}))
						}
				  ]
				: undefined;

		// Intentar obtener o crear cache en el servidor de la API de Gemini
		let cachedContentName: string | null = null;
		if (systemInstruction) {
			cachedContentName = await this.getOrSetCachedContent(
				systemInstruction,
				toolsConfig,
				request.cacheTtlSeconds
			);
		}

		const generationConfig: Record<string, any> = {
			temperature: request.temperature ?? 0.2,
			thinkingConfig: {
				thinkingLevel: request.thinkingLevel ?? 'LOW'
			}
		};
		if (typeof request.topP === 'number') {
			generationConfig.topP = request.topP;
		}
		if (typeof request.maxOutputTokens === 'number') {
			// Con thinking activo, los tokens de razonamiento comparten presupuesto con maxOutputTokens
			generationConfig.maxOutputTokens = Math.max(1024, request.maxOutputTokens);
		}

		const body: Record<string, any> = {
			contents,
			generationConfig
		};

		if (cachedContentName) {
			// Al usar cachedContent, la API de Gemini requiere omitir systemInstruction y tools repetidos
			body.cachedContent = cachedContentName;
		} else {
			if (systemInstruction) {
				body.systemInstruction = {
					parts: [{ text: systemInstruction }]
				};
			}
			if (toolsConfig) {
				body.tools = toolsConfig;
			}
		}

		let res = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		});

		// Si falla usando un cache expirado o revocado en el servidor (404/400), invalidar y reintentar inmediatamente
		if (!res.ok && cachedContentName) {
			console.warn(
				'[GeminiAiProvider] cachedContent inválido o expirado. Reintentando con prompt directo...'
			);
			for (const [key, val] of geminiCacheRegistry.entries()) {
				if (val.resourceName === cachedContentName) {
					geminiCacheRegistry.delete(key);
				}
			}
			try {
				const db = getDb();
				await db
					.delete(aiPromptCaches)
					.where(eq(aiPromptCaches.resourceName, cachedContentName));
			} catch {
				// silencioso
			}
			delete body.cachedContent;
			if (systemInstruction) {
				body.systemInstruction = {
					parts: [{ text: systemInstruction }]
				};
			}
			if (toolsConfig) {
				body.tools = toolsConfig;
			}
			res = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
		}

		if (!res.ok) {
			const err = await res.text();
			throw new Error(`[GeminiAiProvider] Error HTTP ${res.status}: ${err}`);
		}

		const data = await res.json();
		const candidate = data.candidates?.[0];
		const parts = candidate?.content?.parts || [];

		let content = '';
		const toolCalls: AiToolCall[] = [];

		for (const part of parts) {
			if (part.text) {
				content += part.text;
			}
			if (part.functionCall) {
				toolCalls.push({
					id: uuidv7(),
					name: part.functionCall.name,
					arguments: part.functionCall.args || {}
				});
			}
		}

		const meta = data.usageMetadata;
		const usage = meta
			? {
					inputTokens: Number(meta.promptTokenCount ?? 0),
					outputTokens: Number(meta.candidatesTokenCount ?? 0),
					cachedTokens: Number(meta.cachedContentTokenCount ?? 0),
					totalTokens: Number(
						meta.totalTokenCount ??
							Number(meta.promptTokenCount ?? 0) + Number(meta.candidatesTokenCount ?? 0)
					)
				}
			: undefined;

		return {
			content,
			toolCalls,
			usage
		};
	}
}

export async function transcribeAudioWithGemini(params: {
	audioBuffer: Buffer;
	mimeType: string;
	businessId: string;
}): Promise<{ text: string } | null> {
	const apiKey = (process.env.GEMINI_API_KEY || '').trim();
	if (!apiKey || !params.audioBuffer || params.audioBuffer.length === 0) {
		return null;
	}

	const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
	const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

	try {
		const res = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				contents: [
					{
						role: 'user',
						parts: [
							{
								inlineData: {
									mimeType: params.mimeType || 'audio/ogg',
									data: params.audioBuffer.toString('base64')
								}
							},
							{
								text: 'Transcribe literalmente este audio en español. Devuelve únicamente el texto transcrito, sin comillas ni explicaciones.'
							}
						]
					}
				],
				generationConfig: {
					temperature: 0,
					maxOutputTokens: 512
				}
			})
		});

		if (!res.ok) {
			return null;
		}

		const data = await res.json();
		const parts = data.candidates?.[0]?.content?.parts || [];
		const transcript = parts
			.map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
			.join(' ')
			.trim();

		const meta = data.usageMetadata;
		if (meta) {
			const inputTokens = Number(meta.promptTokenCount ?? 0);
			const cachedTokens = Number(meta.cachedContentTokenCount ?? 0);
			const outputTokens = Number(meta.candidatesTokenCount ?? 0);
			const totalTokens = Number(meta.totalTokenCount ?? inputTokens + outputTokens);
			await getServices().aiCreditsService.recordAiUsage({
				businessId: params.businessId,
				source: 'bot',
				operation: 'audio_transcription',
				promptPreview: transcript || '[audio]',
				provider: 'gemini',
				model,
				inputTokens,
				cachedTokens,
				outputTokens,
				totalTokens
			});
		}

		return transcript ? { text: transcript } : null;
	} catch (err) {
		console.warn('[transcribeAudioWithGemini] Error transcribiendo audio:', err);
		return null;
	}
}
