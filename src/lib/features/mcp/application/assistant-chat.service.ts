import { eq } from 'drizzle-orm';
import { getAiProvider, type AiProviderType } from '#lib/features/ai/application/ai-provider-factory';
import {
	recordAiUsage,
	type RecordAiUsageInput
} from '#lib/features/ai/application/ai-credits.service';
import type { AiMessage, AiTokenUsage } from '#lib/features/ai/domain/ai-provider.interface';
import { formatWeeklyScheduleSummary } from '#lib/features/businesses/domain/business.entity';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import { getAllDraftEntityJsonSchemas } from '#lib/features/drafts/domain/draft-schema-registry';
import {
	createEmptyDraftSummary,
	DRAFT_SCOPE_LABELS,
	resolveDefaultDraftScopeForRoute,
	type DraftScope,
	type DraftSummaryStatus
} from '#lib/features/drafts/domain/draft.entity';
import type { DraftService } from '#lib/features/drafts/application/draft.service';
import { getServices } from '#lib/server/container';
import { getDb } from '#lib/server/db';
import { businesses } from '#lib/server/db/schema';
import { getMcpRegistry, type McpRegistryService } from './mcp-registry.service';
import { resolveAssistantSection } from '../domain/assistant-sections';
import { GIVEOS_MCP_CORE_INSTRUCTIONS } from '../domain/mcp-instructions';
import { cleanJsonSchemaForAi } from '../domain/mcp-tool.entity';
import { sliceHistoryByBlocks } from '#lib/features/ai/domain/prompt-cache.utils';

/** Máximo de rondas de herramientas por turno. */
const MAX_TOOL_ROUNDS = 5;
/** Historial enviado al modelo recortado por bloques (crece hasta 20 y descarta 10 de golpe para mantener caché). */
const MAX_HISTORY_MESSAGES = 20;
const HISTORY_BLOCK_SIZE = 10;
const MAX_HISTORY_CHARS = 1200;
const MAX_OUTPUT_TOKENS = 4096;
/** TTL (1h por defecto, configurable vía env para subir en prod) para el caché global único del Asistente. */
const ASSISTANT_CACHE_TTL_SECONDS = Number(process.env.ASSISTANT_CACHE_TTL_SECONDS) || 3600;

/**
 * Convierte automáticamente un JSON Schema generado desde Zod a una representación compacta
 * manteniendo a Zod (.describe(), tipos, enums, required) como única fuente de verdad,
 * pero eliminando la verbosidad sintáctica de JSON Schema para ahorrar tokens.
 */
function formatCompactJsonSchema(schema: any, indent = 0): string {
	if (!schema || typeof schema !== 'object') return 'any';
	const pad = '  '.repeat(indent);

	if (Array.isArray(schema.enum)) {
		return schema.enum.map((v: any) => JSON.stringify(v)).join('|');
	}
	if (Array.isArray(schema.anyOf)) {
		const nonNull = schema.anyOf.filter((s: any) => s?.type !== 'null');
		const nullable = nonNull.length < schema.anyOf.length;
		const inner = nonNull.map((s: any) => formatCompactJsonSchema(s, indent)).join(' | ');
		return nullable ? `${inner}|null` : inner;
	}
	if (schema.type === 'array') {
		const itemStr = formatCompactJsonSchema(schema.items, indent);
		return itemStr.includes('\n') ? `[\n${pad}  ${itemStr.replace(/\n/g, `\n${pad}  `)}\n${pad}]` : `${itemStr}[]`;
	}
	if (schema.type === 'object' && schema.properties) {
		const requiredSet = new Set<string>(Array.isArray(schema.required) ? schema.required : []);
		const lines = Object.entries(schema.properties).map(([key, prop]: [string, any]) => {
			const reqMark = requiredSet.has(key) ? '*' : '?';
			const typeStr = formatCompactJsonSchema(prop, indent + 1);
			const desc = typeof prop?.description === 'string' ? ` // ${prop.description}` : '';
			return `${pad}  ${key}${reqMark}: ${typeStr}${desc}`;
		});
		return `{\n${lines.join('\n')}\n${pad}}`;
	}
	return String(schema.type || 'any');
}

function formatCompactSchemasOverview(schemasOverview: Record<string, any>): string {
	return Object.entries(schemasOverview)
		.map(([entityType, schema]) => `${entityType}: ${formatCompactJsonSchema(schema, 0)}`)
		.join('\n');
}

/**
 * Versión reducida de un resultado de herramienta para el modelo. El resultado completo se
 * conserva en `toolsExecuted` (UI/logs); al modelo no le hace falta releer el borrador entero
 * en cada upsert/remove. Para `get_draft_status` sí devolvemos las entradas compactadas para
 * permitir consultar borradores en pausa bajo demanda.
 */
function slimToolResultForModel(name: string, result: any): any {
	if (!result || typeof result !== 'object') return result;
	if (name === 'upsert_draft_entry' || name === 'remove_draft_entry') {
		const { entries: _entries, ...rest } = result;
		return rest;
	}
	if (name === 'get_draft_status' && Array.isArray(result.entries)) {
		return {
			...result,
			entries: compactDraftEntriesForModel(result.entries)
		};
	}
	return result;
}

/**
 * Compacta entradas grandes del borrador (como `agent_flow`) antes de inyectarlas en el contexto
 * del modelo para evitar reenviar todo el grafo en cada turno. La UI sigue recibiendo el borrador completo.
 */
function compactDraftEntriesForModel(entries: any[]): any[] {
	return entries.map((rawEntry) => {
		const { targetPreview: _targetPreview, ...entry } = rawEntry ?? {};
		if (entry?.entityType !== 'agent_flow' || !Array.isArray(entry?.data?.states)) {
			return entry;
		}
		const states = entry.data.states;
		const transitionsCount = states.reduce(
			(acc: number, s: any) => acc + (Array.isArray(s?.transitions) ? s.transitions.length : 0),
			0
		);
		return {
			entryId: entry.entryId,
			entityType: entry.entityType,
			action: entry.action,
			targetId: entry.targetId,
			isValid: entry.isValid,
			data: {
				name: entry.data.name,
				description: entry.data.description,
				initialStateId: entry.data.initialStateId,
				statesCount: states.length,
				transitionsCount,
				states: states.map((s: any) => ({
					id: s.id,
					name: s.name,
					mode: s.mode ?? 'ai',
					allowedTools: Array.isArray(s.allowedTools) ? s.allowedTools : [],
					...(Array.isArray(s.onEnter) && s.onEnter.length > 0
						? { onEnterTypes: s.onEnter.map((a: any) => a.type) }
						: {}),
					transitions: Array.isArray(s.transitions)
						? s.transitions.map((t: any) => ({
								mode: t.mode ?? 'ai',
								...(t.matchType ? { matchType: t.matchType } : {}),
								targetId: t.targetId
							}))
						: []
				}))
			}
		};
	});
}

function formatPausedDraftsLine(otherDrafts: DraftSummaryStatus[]): string {
	const parts = otherDrafts.map((d) => {
		const label = DRAFT_SCOPE_LABELS[d.draft.scope];
		const countText = `${d.totalEntries} ${d.totalEntries === 1 ? 'cambio' : 'cambios'}`;
		const statusText = d.readyToCommit
			? 'listo'
			: `${d.invalidEntriesCount} ${d.invalidEntriesCount === 1 ? 'pendiente' : 'pendientes'}`;
		return `${label} [scope="${d.draft.scope}"] (${countText}, ${statusText})`;
	});
	return `Otros borradores en pausa (no cargados para ahorrar tokens; usa get_draft_status con scope si el usuario pregunta): ${parts.join(' | ')}`;
}

async function loadActiveDraftsSafe(
	draftService: Pick<DraftService, 'getOrCreateActiveDraft'> &
		Partial<Pick<DraftService, 'listActiveDrafts'>>,
	businessId: string,
	sessionId?: string | null
): Promise<DraftSummaryStatus[]> {
	if (typeof draftService.listActiveDrafts === 'function') {
		return draftService.listActiveDrafts(businessId, sessionId, { onlyNonEmpty: true });
	}
	const fallback = await draftService.getOrCreateActiveDraft(businessId, sessionId);
	return fallback.totalEntries > 0 ? [fallback] : [];
}

export interface AssistantChatInput {
	businessId: string;
	sessionId?: string | null;
	userId?: string | null;
	messageText: string;
	/** Ruta actual de la app (solo como pista de contexto, no limita lo que puede hacer). */
	currentRoute?: string | null;
	/** Ámbito de borrador enfocado por la UI para inyectar solo ese borrador en el prompt. */
	activeDraftScope?: DraftScope | null;
	chatHistory: Array<{ role: 'user' | 'assistant'; text: string }>;
	providerOverride?: AiProviderType;
}

export interface ExecutedToolLog {
	name: string;
	args: Record<string, any>;
	result: any;
}

export interface AssistantChatOutput {
	replyText: string;
	toolsExecuted: ExecutedToolLog[];
	draftSummary: DraftSummaryStatus;
	activeDrafts: DraftSummaryStatus[];
	focusedScope: DraftScope | null;
	tokenUsage: AiTokenUsage;
}

export interface AssistantChatServiceDeps {
	mcpRegistry?: McpRegistryService;
	draftService?: Pick<DraftService, 'getOrCreateActiveDraft'> &
		Partial<Pick<DraftService, 'listActiveDrafts'>>;
	businessRepo?: Pick<IBusinessRepository, 'findById'>;
	recordAiUsage?: (input: RecordAiUsageInput) => Promise<void>;
}

export class AssistantChatService {
	constructor(private readonly deps?: AssistantChatServiceDeps) {}

	async processMessage(input: AssistantChatInput): Promise<AssistantChatOutput> {
		const aiProvider = getAiProvider(input.providerOverride);
		const mcpRegistry = this.deps?.mcpRegistry ?? getMcpRegistry();
		const draftService = this.deps?.draftService ?? getServices().draftService;

		const business = this.deps?.businessRepo
			? await this.deps.businessRepo.findById(input.businessId)
			: await getDb().query.businesses.findFirst({
					where: eq(businesses.id, input.businessId)
				});
		const businessName = business?.name || 'Negocio';
		const currency = business?.settings?.currencySymbol || '$';
		const openingHoursSummary = business?.openingHours
			? formatWeeklyScheduleSummary(business.openingHours)
			: 'No configurado';

		const activeDraftsBefore = await loadActiveDraftsSafe(
			draftService,
			input.businessId,
			input.sessionId
		);
		const routeScope = resolveDefaultDraftScopeForRoute(input.currentRoute);
		const effectiveScope: DraftScope | null =
			input.activeDraftScope ??
			routeScope ??
			(activeDraftsBefore.length > 0 ? activeDraftsBefore[0].draft.scope : null);
		const focusedDraftBefore = effectiveScope
			? (activeDraftsBefore.find((d) => d.draft.scope === effectiveScope) ?? null)
			: null;
		const otherActiveDrafts = activeDraftsBefore.filter(
			(d) => d.draft.id !== focusedDraftBefore?.draft.id
		);

		const allSchemas = cleanJsonSchemaForAi(getAllDraftEntityJsonSchemas());
		// Solo enviamos el schema de "create" por entidad (update usa los mismos campos como opcionales y delete solo targetId).
		// Excluimos agent_flow porque ya recibe el schema autoritativo completo en las tools create_flow / update_flow.
		const schemasOverview = Object.fromEntries(
			Object.entries(allSchemas)
				.filter(([entityType]) => entityType !== 'agent_flow')
				.map(([entityType, actions]: [string, any]) => [
					entityType,
					actions?.create ?? actions
				])
		);
		const section = resolveAssistantSection(input.currentRoute);
		const now = new Date();
		const localIsoDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
		const localTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
		const readableNow = new Intl.DateTimeFormat('es-AR', {
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		}).format(now);

		// System prompt 100% GLOBAL y ESTÁTICO para toda la app (sin datos por negocio)
		// para que Context Caching de Gemini reutilice un único recurso cacheado entre todos los negocios y turnos.
		const compactSchemasText = formatCompactSchemasOverview(schemasOverview);
		const systemPrompt = `Eres el Asistente Copiloto de GiveOS. Los datos del negocio actual (nombre, moneda, horarios) vienen en el contexto de cada turno.
Podés ejecutar cualquier tarea de la app desde cualquier pantalla (la sección actual es solo una pista).
Los borradores están separados por actividad (catalog, orders, flows); en cada turno solo se carga el borrador enfocado para ahorrar tokens. Si hay otros borradores en pausa y el usuario pregunta o pide confirmarlos, usá get_draft_status/commit_draft con scope.
Resolvé fechas en lenguaje natural usando la fecha actual del turno y los horarios del local.
Para minimizar rondas, agrupá búsquedas en un solo \`search_entities\` y múltiples cargas en un solo \`upsert_draft_entry\` usando \`entries\`.

${GIVEOS_MCP_CORE_INSTRUCTIONS}

### ESTILO DE COMUNICACIÓN:
- Español natural, cercano y breve (máximo 2–4 líneas salvo listados). Sin texto de relleno.
- **NUNCA** escribas nombres de propiedades en inglés/camelCase ni términos técnicos o nombres de herramientas (\`search_entities\`, \`upsert_draft_entry\`, \`commit_draft\`, MCP, Zod, JSON, schemas, base de datos). Usá nombres cotidianos en español.
- **NO inventes campos** que no existan en los schemas.

### SCHEMAS DE ENTIDADES (derivados de Zod; * = obligatorio en create; en update todo es opcional; en delete no hace falta data):
${compactSchemasText}`;

		const draftContext = focusedDraftBefore
			? JSON.stringify({
					draftId: focusedDraftBefore.draft.id,
					scope: focusedDraftBefore.draft.scope,
					scopeLabel: DRAFT_SCOPE_LABELS[focusedDraftBefore.draft.scope],
					readyToCommit: focusedDraftBefore.readyToCommit,
					totalEntries: focusedDraftBefore.totalEntries,
					entries: compactDraftEntriesForModel(focusedDraftBefore.draft.payload.entries),
					pendingQuestionsForUser: focusedDraftBefore.pendingQuestionsSummary
				})
			: 'vacío (0 entradas)';

		const pausedDraftsContext =
			otherActiveDrafts.length > 0 ? `\n${formatPausedDraftsLine(otherActiveDrafts)}` : '';

		const dynamicTurnContext = `[Contexto del turno]
Negocio: "${businessName}" | Moneda: ${currency} | Horarios: ${openingHoursSummary}
Fecha y hora actual: ${readableNow} (ISO local: ${localIsoDate} ${localTime}).
Sección actual: ${section.label} (${input.currentRoute ?? 'sin ruta'}).
Borrador enfocado${effectiveScope ? ` (${DRAFT_SCOPE_LABELS[effectiveScope]} [scope="${effectiveScope}"])` : ''}: ${draftContext}${pausedDraftsContext}

Mensaje del usuario:
${input.messageText}`;

		const stableHistory = sliceHistoryByBlocks(
			input.chatHistory,
			MAX_HISTORY_MESSAGES,
			HISTORY_BLOCK_SIZE
		);
		const messages: AiMessage[] = [
			{ role: 'system', content: systemPrompt },
			...stableHistory.map((h) => ({
				role: (h.role === 'assistant' ? 'assistant' : 'user') as 'assistant' | 'user',
				content:
					h.text.length > MAX_HISTORY_CHARS ? `${h.text.slice(0, MAX_HISTORY_CHARS)}…` : h.text
			})),
			{ role: 'user', content: dynamicTurnContext }
		];

		const tools = mcpRegistry.getAiTools({ excludeInternalRedundant: true });
		const toolsExecuted: ExecutedToolLog[] = [];
		const tokenUsage: AiTokenUsage = {
			inputTokens: 0,
			outputTokens: 0,
			cachedTokens: 0,
			totalTokens: 0
		};
		let finalReply = '';

		// Hasta MAX_TOOL_ROUNDS rondas. Las herramientas se envían SIEMPRE iguales: son parte de la
		// clave del cache de Gemini y variarlas crearía un recurso cacheado nuevo por cada combinación.
		for (let step = 0; step < MAX_TOOL_ROUNDS; step++) {
			const response = await aiProvider.chat({
				messages,
				tools,
				temperature: 0.2,
				maxOutputTokens: MAX_OUTPUT_TOKENS,
				cacheTtlSeconds: ASSISTANT_CACHE_TTL_SECONDS,
				thinkingLevel: 'LOW'
			});

			if (response.usage) {
				tokenUsage.inputTokens += response.usage.inputTokens;
				tokenUsage.outputTokens += response.usage.outputTokens;
				tokenUsage.cachedTokens += response.usage.cachedTokens;
				tokenUsage.totalTokens += response.usage.totalTokens;
			}

			if (!response.toolCalls || response.toolCalls.length === 0) {
				finalReply = response.content?.trim() || '';
				break;
			}

			const stepResults: Array<{ toolName: string; result: any }> = [];
			for (const call of response.toolCalls) {
				try {
					const result = await mcpRegistry.executeTool(
						call.name,
						{
							businessId: input.businessId,
							sessionId: input.sessionId,
							userId: input.userId ?? null,
							activeDraftScope: focusedDraftBefore?.draft.scope ?? effectiveScope ?? null
						},
						call.arguments || {}
					);
					toolsExecuted.push({
						name: call.name,
						args: call.arguments || {},
						result
					});
					stepResults.push({ toolName: call.name, result: slimToolResultForModel(call.name, result) });
				} catch (err: any) {
					const errorPayload = {
						error: true,
						message: err?.message || 'Error ejecutando herramienta'
					};
					toolsExecuted.push({
						name: call.name,
						args: call.arguments || {},
						result: errorPayload
					});
					stepResults.push({ toolName: call.name, result: errorPayload });
				}
			}

			messages.push({
				role: 'assistant',
				content:
					response.content?.trim() ||
					`Ejecutando herramientas: ${stepResults.map((s) => s.toolName).join(', ')}...`
			});

			messages.push({
				role: 'user',
				content: `[Resultado de las herramientas ejecutadas]:\n${JSON.stringify(stepResults)}\n\nInstrucción: Responde al usuario de forma clara y breve. Si guardaste datos en el borrador y hay campos pendientes en "pendingQuestionsForUser", pregúntale por ellos ordenadamente. Si "readyToCommit" es true, infórmale que el borrador está listo para confirmar.`
			});
		}

		let touchedScope: DraftScope | null = null;
		for (let i = toolsExecuted.length - 1; i >= 0; i--) {
			const log = toolsExecuted[i];
			if (log.result?.error) continue;
			if (typeof log.result?.scope === 'string') {
				touchedScope = log.result.scope as DraftScope;
				break;
			}
			if (log.name === 'create_flow' || log.name === 'update_flow') {
				touchedScope = 'flows';
				break;
			}
		}

		const activeDraftsAfter = await loadActiveDraftsSafe(
			draftService,
			input.businessId,
			input.sessionId
		);
		const updatedDraftSummary =
			(touchedScope
				? activeDraftsAfter.find((d) => d.draft.scope === touchedScope)
				: undefined) ??
			(effectiveScope
				? activeDraftsAfter.find((d) => d.draft.scope === effectiveScope)
				: undefined) ??
			activeDraftsAfter[0] ??
			createEmptyDraftSummary(
				input.businessId,
				input.sessionId,
				touchedScope ?? effectiveScope ?? 'general'
			);
		const resolvedFocusedScope: DraftScope | null =
			updatedDraftSummary.totalEntries > 0
				? updatedDraftSummary.draft.scope
				: (touchedScope ?? effectiveScope ?? null);

		if (!finalReply) {
			if (updatedDraftSummary.pendingQuestionsSummary.length > 0) {
				const pendingList = updatedDraftSummary.pendingQuestionsSummary
					.map(
						(p) =>
							`- **${p.label}**: ${p.issues.map((i) => i.message).join('; ')}`
					)
					.join('\n');
				finalReply = `Actualicé el borrador. Para completarlo nos falta definir:\n\n${pendingList}`;
			} else if (updatedDraftSummary.readyToCommit) {
				finalReply = `¡El borrador está completo y listo (${updatedDraftSummary.totalEntries} ${updatedDraftSummary.totalEntries === 1 ? 'registro' : 'registros'})! Podés confirmarlo con el botón de abajo o pedirme que lo confirme.`;
			} else {
				finalReply = 'Listo, ya procesé tu pedido.';
			}
		}

		const logUsage = this.deps?.recordAiUsage ?? recordAiUsage;
		await logUsage({
			businessId: input.businessId,
			source: 'assistant',
			sessionId: input.sessionId,
			operation: 'assistant_chat',
			promptPreview: input.messageText,
			toolsUsed: toolsExecuted.map((t) => t.name),
			rounds: Math.max(1, toolsExecuted.length > 0 ? Math.min(MAX_TOOL_ROUNDS, toolsExecuted.length + 1) : 1),
			provider: aiProvider.id,
			model: aiProvider.model,
			inputTokens: tokenUsage.inputTokens,
			cachedTokens: tokenUsage.cachedTokens,
			outputTokens: tokenUsage.outputTokens,
			totalTokens: tokenUsage.totalTokens
		});

		return {
			replyText: finalReply,
			toolsExecuted,
			draftSummary: updatedDraftSummary,
			activeDrafts: activeDraftsAfter,
			focusedScope: resolvedFocusedScope,
			tokenUsage
		};
	}
}

let assistantChatSingleton: AssistantChatService | null = null;

export function getAssistantChatService(): AssistantChatService {
	if (!assistantChatSingleton) {
		assistantChatSingleton = new AssistantChatService();
	}
	return assistantChatSingleton;
}
