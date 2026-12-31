import { z } from 'zod';
import { AGENT_FLOW_TOOLS, type AgentFlowToolId } from './bot-tool-registry';
import { CHAT_EVENT_COLORS } from '#lib/features/messaging/domain/chat-event.entity';

export const AGENT_FLOW_LIFECYCLE_ACTION_TYPES = [
	'notify',
	'pause_bot',
	'resume_bot',
	'set_variables',
	'discard_draft',
	'commit_draft',
	'reset_flow',
	'log_event'
] as const;

export type AgentFlowLifecycleActionType = (typeof AGENT_FLOW_LIFECYCLE_ACTION_TYPES)[number];

export const AGENT_FLOW_LIFECYCLE_ACTION_LABELS: Record<AgentFlowLifecycleActionType, string> = {
	notify: 'Notificar categoría',
	pause_bot: 'Pausar bot',
	resume_bot: 'Reanudar bot',
	set_variables: 'Guardar variables',
	discard_draft: 'Descartar borrador',
	commit_draft: 'Crear pedido desde borrador',
	reset_flow: 'Reiniciar flujo (volver al inicio)',
	log_event: 'Registrar evento'
};

export function createStateLifecycleActionSchema<T extends z.ZodTypeAny>(idSchema: T) {
	return z.discriminatedUnion('type', [
		z.object({
			id: idSchema,
			type: z.literal('notify'),
			topicId: z
				.string()
				.min(1)
				.describe('ID de la categoría de notificación (ver get_flow_building_blocks).'),
			messageTemplate: z
				.string()
				.optional()
				.describe(
					'Plantilla opcional con variables: {{customerName}}, {{customerPhone}} o variables del flujo.'
				),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('pause_bot'),
			mode: z
				.enum(['minutes', 'end_of_day'])
				.describe('"minutes" o "end_of_day" (23:59 del negocio).'),
			durationMinutes: z
				.number()
				.int()
				.min(1)
				.max(240)
				.optional()
				.describe('Solo si mode es "minutes".'),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('resume_bot'),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('set_variables'),
			values: z
				.record(z.string(), z.string())
				.describe('Mapa clave-valor de variables a guardar en el chat.'),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('discard_draft'),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('commit_draft'),
			orderStatus: z
				.enum(['pending', 'unconfirmed'])
				.optional()
				.describe('"pending" (confirmado/en producción, default) o "unconfirmed" (por confirmar pago en chat).'),
			paidAmountVar: z
				.string()
				.optional()
				.describe('Nombre opcional de variable del flujo con el monto pagado/señado.'),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('reset_flow'),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('log_event'),
			eventKey: z.string().optional().describe('Clave técnica opcional (ej. lead_calificado).'),
			title: z
				.string()
				.describe('Título visible en el historial de eventos (soporta {{variables}}).'),
			description: z
				.string()
				.optional()
				.describe('Detalle opcional (soporta {{variables}}).'),
			color: z.enum(CHAT_EVENT_COLORS).optional(),
			enabled: z.boolean().optional()
		})
	]);
}

export const STATE_ON_ENTER_ACTION_TYPES = [
	'notify',
	'pause_bot',
	'resume_bot',
	'set_variables',
	'log_event'
] as const;

export type StateOnEnterActionType = (typeof STATE_ON_ENTER_ACTION_TYPES)[number];

export function createStateOnEnterActionSchema<T extends z.ZodTypeAny>(idSchema: T) {
	return z.discriminatedUnion('type', [
		z.object({
			id: idSchema,
			type: z.literal('notify'),
			topicId: z
				.string()
				.min(1)
				.describe('ID de la categoría de notificación (ver get_flow_building_blocks).'),
			messageTemplate: z
				.string()
				.optional()
				.describe(
					'Plantilla opcional con variables: {{customerName}}, {{customerPhone}} o variables del flujo.'
				),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('pause_bot'),
			mode: z
				.enum(['minutes', 'end_of_day'])
				.describe('"minutes" o "end_of_day" (23:59 del negocio).'),
			durationMinutes: z
				.number()
				.int()
				.min(1)
				.max(240)
				.optional()
				.describe('Solo si mode es "minutes".'),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('resume_bot'),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('set_variables'),
			values: z
				.record(z.string(), z.string())
				.describe('Mapa clave-valor de variables a guardar en el chat.'),
			enabled: z.boolean().optional()
		}),
		z.object({
			id: idSchema,
			type: z.literal('log_event'),
			eventKey: z.string().optional().describe('Clave técnica opcional (ej. lead_calificado).'),
			title: z
				.string()
				.describe('Título visible en el historial de eventos (soporta {{variables}}).'),
			description: z
				.string()
				.optional()
				.describe('Detalle opcional (soporta {{variables}}).'),
			color: z.enum(CHAT_EVENT_COLORS).optional(),
			enabled: z.boolean().optional()
		})
	]);
}

export const stateLifecycleActionSchema = createStateLifecycleActionSchema(z.string().min(1));
export const stateLifecycleActionInputSchema = createStateLifecycleActionSchema(
	z.string().optional()
);
export const stateOnEnterActionInputSchema = createStateOnEnterActionSchema(
	z.string().optional()
);

export const agentFlowManualInputFieldSchema = z.object({
	key: z.string().min(1).describe('Clave de variable (ej. "precio_cotizado").'),
	label: z.string().min(1).describe('Etiqueta visible del campo en el modal.'),
	placeholder: z.string().optional(),
	required: z.boolean().optional(),
	applyToDraftUnitPrice: z
		.boolean()
		.optional()
		.describe('Si true, aplica este valor numérico como precio unitario del borrador.')
});

export const agentFlowTransitionInputSchema = z.object({
	id: z.string().optional(),
	when: z
		.string()
		.default('')
		.describe(
			'Condición en lenguaje natural para pasar al destino (opcional en modo "manual" si indicás buttonLabel).'
		),
	targetType: z.enum(['state', 'flow']).default('state'),
	targetId: z.string().min(1).describe('Id del estado (o del flujo si targetType es "flow").'),
	enabled: z
		.boolean()
		.default(true)
		.describe('Si es false, la transición se desactiva y no se envía al prompt.'),
	mode: z
		.enum(['ai', 'deterministic', 'manual'])
		.default('ai')
		.describe(
			'Tipo de transición: "ai" (evaluada por el LLM), "deterministic" (sin IA: texto o multimedia) o "manual" (botón en el chat para el operador).'
		),
	matchType: z
		.enum(['exact', 'contains', 'regex', 'media_any', 'media_image', 'media_audio', 'media_video'])
		.default('exact')
		.describe(
			'Solo si mode es "deterministic": por texto ("exact", "contains", "regex") o por adjunto ("media_image" para comprobantes/fotos, "media_any", "media_audio", "media_video").'
		),
	patterns: z
		.array(z.string().min(1))
		.optional()
		.describe(
			'Solo si mode es "deterministic" y matchType es exact/contains/regex: textos o patrones que disparan la transición. No hace falta en matchType media_*.'
		),
	buttonLabel: z
		.string()
		.optional()
		.describe('Solo si mode es "manual": texto del botón que aparece al operador en el chat.'),
	replyMessage: z
		.string()
		.optional()
		.describe(
			'Solo si mode es "manual": mensaje fijo opcional (0 tokens, soporta {{variables}} como {{nombreCliente}}, {{order_number}}, {{order_total}} y claves de inputFields) que se envía al cliente al presionar el botón.'
		),
	autoRespond: z
		.boolean()
		.optional()
		.describe('Solo si mode es "manual": si true (default), el bot responde automáticamente al avanzar.'),
	requireConfirmation: z
		.boolean()
		.optional()
		.describe(
			'Solo si mode es "manual": si true (default), pide confirmación en un modal antes de ejecutar cuando el botón no tiene inputFields.'
		),
	inputFields: z
		.array(agentFlowManualInputFieldSchema)
		.optional()
		.describe('Solo si mode es "manual": campos que completa el operador al presionar el botón.'),
	actions: z
		.array(stateLifecycleActionInputSchema)
		.optional()
		.describe(
			'Acciones programáticas (0 tokens) ejecutadas al disparar la transición en cualquier modo (ai, deterministic o manual): commit_draft, discard_draft, log_event, resume_bot, pause_bot, set_variables, notify, reset_flow.'
		),
	groupId: z
		.string()
		.optional()
		.describe(
			'Opcional: id compartido (snake_case) para agrupar en un solo bloque visual varias transiciones con la misma condición y destino.'
		)
});

export const agentFlowStateInputSchema = z.object({
	id: z
		.string()
		.min(1)
		.describe(
			'Id único y estable del estado en snake_case (ej: "collect_order"). Las transiciones lo referencian.'
		),
	name: z.string().min(1).describe('Nombre visible del estado (ej: "2. Armado del pedido")'),
	mode: z
		.enum(['ai', 'static'])
		.default('ai')
		.describe(
			'Tipo de estado: "ai" (responde el LLM con objective/tools) o "static" (mensaje fijo sin IA, 0 tokens).'
		),
	objective: z
		.string()
		.default('')
		.describe('Instrucción del estado (obligatorio si mode es "ai"): qué debe lograr o preguntar el bot.'),
	staticMessage: z
		.string()
		.optional()
		.describe(
			'Mensaje fijo a responder (obligatorio si mode es "static", ej: menú con opciones 1, 2, 3).'
		),
	fallbackMessage: z
		.string()
		.optional()
		.describe(
			'Opcional (si mode es "static"): mensaje cuando el cliente no coincide con ninguna opción determinista.'
		),
	enabled: z
		.boolean()
		.default(true)
		.describe('Si es false, el estado se deshabilita y nunca se envía al prompt.'),
	endResetMode: z
		.enum(['manual', 'timeout', 'next_day'])
		.optional()
		.describe(
			'Modo de reinicio del estado: "manual" (se reinicia manualmente), "timeout" (tras endResetMinutes de inactividad) o "next_day" (al cambiar de día, después de las 00:00).'
		),
	endResetMinutes: z
		.number()
		.int()
		.min(1)
		.optional()
		.describe(
			'Solo si endResetMode es "timeout": minutos de inactividad tras el último mensaje para reiniciar al estado inicial.'
		),
	catalogMode: z
		.enum(['all', 'selected', 'none'])
		.default('all')
		.describe('Productos visibles: "all" (todos los activos), "selected" (solo allowedProductIds) o "none".'),
	allowedProductIds: z
		.array(z.string())
		.default([])
		.describe('Ids de productos activos (ver get_flow_building_blocks). Solo si catalogMode es "selected".'),
	allowedTools: z
		.array(z.enum(AGENT_FLOW_TOOLS as unknown as [AgentFlowToolId, ...AgentFlowToolId[]]))
		.default([])
		.describe('Herramientas que el bot puede usar en este estado.'),
	allowedNotificationTopicIds: z
		.array(z.string())
		.optional()
		.describe(
			'Opcional: limita qué IDs de alertas personalizadas con IA puede disparar send_custom_notification en este estado. Vacío u omitido = todas las alertas IA activas.'
		),
	allowImages: z
		.boolean()
		.optional()
		.describe('Si es false, rechaza imágenes en este estado sin gastar tokens (default: true).'),
	allowAudio: z
		.boolean()
		.optional()
		.describe('Si es false, rechaza audios en este estado sin gastar tokens (default: true).'),
	allowVideo: z
		.boolean()
		.optional()
		.describe('Si es false, rechaza videos en este estado sin gastar tokens (default: true).'),
	onEnter: z
		.array(stateOnEnterActionInputSchema)
		.optional()
		.describe(
			'Acciones automáticas (0 tokens) ejecutadas al entrar al estado: notify, pause_bot, resume_bot, set_variables o log_event. Para commit_draft, discard_draft o reset_flow usá transitions[].actions.'
		),
	transitions: z
		.array(agentFlowTransitionInputSchema)
		.default([])
		.describe('Salidas del estado. Deben apuntar a estados existentes del mismo flujo.')
});

export type StateLifecycleActionSchema = z.infer<typeof stateLifecycleActionSchema>;
export type AgentFlowManualInputFieldSchema = z.infer<typeof agentFlowManualInputFieldSchema>;
export type AgentFlowTransitionInputSchema = z.infer<typeof agentFlowTransitionInputSchema>;
export type AgentFlowStateInputSchema = z.infer<typeof agentFlowStateInputSchema>;
