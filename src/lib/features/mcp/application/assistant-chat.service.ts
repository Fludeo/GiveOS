import { eq } from 'drizzle-orm';
import { getAiProvider, type AiProviderType } from '#lib/features/ai/application/ai-provider-factory';
import type { AiMessage, AiTokenUsage } from '#lib/features/ai/domain/ai-provider.interface';
import { formatWeeklyScheduleSummary } from '#lib/features/businesses/domain/business.entity';
import { getAllDraftEntityJsonSchemas } from '#lib/features/drafts/domain/draft-schema-registry';
import type { DraftSummaryStatus } from '#lib/features/drafts/domain/draft.entity';
import { getServices } from '#lib/server/container';
import { getDb } from '#lib/server/db';
import { businesses } from '#lib/server/db/schema';
import { getMcpRegistry } from './mcp-registry.service';

export interface AssistantChatInput {
	businessId: string;
	sessionId?: string | null;
	messageText: string;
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
	tokenUsage: AiTokenUsage;
}

export class AssistantChatService {
	async processMessage(input: AssistantChatInput): Promise<AssistantChatOutput> {
		const aiProvider = getAiProvider(input.providerOverride);
		const mcpRegistry = getMcpRegistry();
		const { draftService } = getServices();
		const db = getDb();

		const business = await db.query.businesses.findFirst({
			where: eq(businesses.id, input.businessId)
		});
		const businessName = business?.name || 'Negocio';
		const currency = business?.settings?.currencySymbol || '$';
		const openingHoursSummary = business?.openingHours
			? formatWeeklyScheduleSummary(business.openingHours)
			: 'No configurado';

		const initialDraftSummary = await draftService.getOrCreateActiveDraft(
			input.businessId,
			input.sessionId
		);

		const schemasOverview = getAllDraftEntityJsonSchemas();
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

		// System prompt 100% ESTÁTICO por negocio para que Context Caching de Gemini reutilice
		// un único recurso cacheado entre todos los mensajes (sin invalidarse en cada turno).
		const systemPrompt = `Eres el Asistente Copiloto de GiveOS para el negocio "${businessName}" (Moneda: ${currency}).
Horarios de atención del local: ${openingHoursSummary}.
Tu función es ayudar al usuario a cargar y modificar insumos, recetas (elaboraciones), productos de venta del catálogo, pedidos por encargo y ventas directas (en mostrador) utilizando SIEMPRE el sistema de **Borrador Dinámico (Draft JSONB)**.

### REGLAS DE ORO DEL BORRADOR:
1. **Busca primero en lote antes de referenciar entidades existentes**:
   Siempre que el usuario quiera tomar un pedido, registrar una venta directa, vincular ingredientes/componentes a una receta o producto, o modificar/eliminar algo existente, llamá **PRIMERO** a \`search_entities\` en una sola llamada con todos los nombres mencionados en \`queries\`.
   - Si el resultado tiene \`confidence: "exact"\` o \`"high"\`, usá ese nombre o código exacto en el borrador.
   - Si el resultado es \`"ambiguous"\` (varias opciones parecidas), preguntale al usuario cuál de esas opciones quiere antes de adivinar.
   - Si el resultado es \`"none"\` (no existe), avisale que no existe y preguntale si quiere crearlo o se refería a otro.
2. **Guarda en el Borrador apenas tengas entidades verificadas (o cuando sea una creación nueva)**:
   Si el usuario quiere crear insumos, recetas o productos nuevos, o registrar un pedido/venta directa (con referencias ya verificadas con \`search_entities\`), llamá a \`upsert_draft_entry\` (podés usar \`entries\` en lote) con los datos que tengas hasta el momento.
   - **Ventas directas / en mostrador**: se cargan como \`entityType: "order"\` con \`fulfillmentType: "immediate"\` en sus líneas. En una venta directa **NO** son obligatorios ni el nombre del cliente (queda "Cliente Mostrador" si se omite) ni la fecha de entrega; si el usuario dice que ya vendió o cobró en el momento, poné \`paymentStatus: "paid"\`.
   - **Pedidos / encargos a futuro**: se cargan como \`entityType: "order"\` con \`fulfillmentType: "preorder"\`, donde sí son obligatorios el nombre del cliente y la fecha/hora de entrega.
3. **Déjate guiar por los Schemas de Zod (única fuente de verdad)**:
   Los campos obligatorios, opcionales y sus formatos están definidos en los Schemas de Zod de abajo. Al llamar a \`upsert_draft_entry\`, el motor validará cada entrada (incluyendo si existen los productos/insumos referenciados) y te devolverá \`pendingQuestionsForUser\` con lo que falta o necesita aclararse.
4. **Fechas y horarios en lenguaje natural**:
   Cuando un campo requiera fecha y hora y el usuario hable en lenguaje natural (ej: "mañana al mediodía", "el miércoles a la tarde"), resuélvelo usando la fecha actual provista en el contexto del turno y los horarios de atención del local (${openingHoursSummary}). Si menciona una franja amplia ("al mediodía", "a la tarde"), asigna un horario coherente dentro del horario abierto de ese día y confírmaselo al usuario; si el local está cerrado ese día o en esa franja, avísale.
5. **Referencias simbólicas entre ítems y recetas**:
   En una receta (\`type: "prepared"\` con \`ingredients\`, o en \`recipe_line\`), puedes referenciar los insumos por su \`entryId\` (ej: \`"item:harina"\`), código o nombre exacto, incluso si todavía están en el borrador y aún no fueron confirmados en la base de datos.
6. **Confirmación (\`commit_draft\`)**:
   Cuando \`readyToCommit\` sea \`true\` y el usuario te pida confirmar o aplicar los cambios, ejecuta \`commit_draft\`.

### CÓMO FUNCIONA EL NEGOCIO (BOM):
- **Insumos** → materias primas que comprás (harina, azúcar, huevos).
- **Elaboraciones / Recetas** → preparaciones hechas a partir de insumos u otras elaboraciones.
- **Productos de venta** → lo que ofrecés al cliente en el catálogo. Pueden vincularse **opcionalmente** a uno o más insumos/elaboraciones para descontar stock y calcular costos, o existir solos sin control de stock.

### ESTILO DE COMUNICACIÓN (MUY IMPORTANTE):
- Habla siempre en español natural, cercano y claro, pensando en una persona no técnica que gestiona su negocio.
- **NUNCA** escribas nombres de propiedades en inglés ni camelCase al hablar con el usuario (prohibido escribir \`itemRef\`, \`salePrice\`, \`price\`, \`description\`, \`customerName\`, \`deliveryDate\`, \`entryId\`, \`targetId\`, \`batchMode\`, \`shelfLifePolicy\`, \`shelfLifeValue\`, \`components\`, \`lines\`, etc.). Usá siempre nombres cotidianos en español (ej: "Precio de venta", "Descripción", "Nombre del cliente", "Fecha y hora de entrega", "Producto o receta vinculada", "Vida útil / conservación").
- **NUNCA** menciones términos técnicos, tecnologías, arquitectura interna ni nombres de herramientas (prohibido: MCP, Zod, JSON, JSONB, schemas, \`search_entities\`, \`upsert_draft_entry\`, \`commit_draft\`, base de datos).
- **NO inventes campos** que no existan en los schemas (por ejemplo, no pidas "categoría" ni "etiquetas/tags"). Pedí únicamente los campos reales definidos en el schema correspondiente.
- Cuando una carga nueva ya tenga todos sus datos obligatorios, podés mencionar brevemente en una línea qué datos opcionales útiles podría agregar si quiere (ej: vincular a una receta para descontar stock, tiempos de preparación, stock mínimo o notas), sin exigirlos ni abrumar.
- Usá siempre la **menor cantidad de palabras posible** para comunicar tu mensaje: sin introducciones largas, sin repetir lo que el usuario ya dijo ni texto de relleno. Máximo 2–4 líneas salvo que necesites listar varios ítems.

### SCHEMAS DE ZOD DE LAS ENTIDADES (Fuente de verdad):
${JSON.stringify(schemasOverview)}`;

		const dynamicTurnContext = `[Contexto del turno]
Fecha y hora actual: ${readableNow} (ISO local: ${localIsoDate} ${localTime}).
Borrador activo: ${JSON.stringify({
			draftId: initialDraftSummary.draft.id,
			readyToCommit: initialDraftSummary.readyToCommit,
			totalEntries: initialDraftSummary.totalEntries,
			entries: initialDraftSummary.draft.payload.entries,
			pendingQuestionsForUser: initialDraftSummary.pendingQuestionsSummary
		})}

Mensaje del usuario:
${input.messageText}`;

		const messages: AiMessage[] = [
			{ role: 'system', content: systemPrompt },
			...input.chatHistory.map((h) => ({
				role: (h.role === 'assistant' ? 'assistant' : 'user') as 'assistant' | 'user',
				content: h.text
			})),
			{ role: 'user', content: dynamicTurnContext }
		];

		const tools = mcpRegistry.getAiTools();
		const toolsExecuted: ExecutedToolLog[] = [];
		const tokenUsage: AiTokenUsage = {
			inputTokens: 0,
			outputTokens: 0,
			cachedTokens: 0,
			totalTokens: 0
		};
		let finalReply = '';

		// Permitir hasta 3 rondas de ejecución de herramientas por turno
		for (let step = 0; step < 3; step++) {
			const response = await aiProvider.chat({
				messages,
				tools,
				temperature: 0.2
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
							sessionId: input.sessionId
						},
						call.arguments || {}
					);
					toolsExecuted.push({
						name: call.name,
						args: call.arguments || {},
						result
					});
					stepResults.push({ toolName: call.name, result });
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
				content: `[Resultado de las herramientas MCP ejecutadas]:\n${JSON.stringify(stepResults, null, 2)}\n\nInstrucción: Responde al usuario de forma clara y ordenada. Si guardaste datos en el borrador y hay campos pendientes en "pendingQuestionsForUser", pregúntale por ellos ordenadamente. Si "readyToCommit" es true, infórmale que el borrador está listo para confirmar.`
			});
		}

		const updatedDraftSummary = await draftService.getOrCreateActiveDraft(
			input.businessId,
			input.sessionId
		);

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

		return {
			replyText: finalReply,
			toolsExecuted,
			draftSummary: updatedDraftSummary,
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
