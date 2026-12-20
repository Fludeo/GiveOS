import type { AiTool, AiToolParameters } from './ai-provider.interface';

/**
 * REGISTRO ÚNICO de herramientas conversacionales del bot.
 *
 * Para agregar una herramienta nueva:
 *  1. Defínela acá (id, etiqueta, descripción y parámetros para el modelo).
 *  2. Implementa su ejecución en `ecommerce-bot.service.ts` (rama por `toolCall.name`).
 *
 * Todo lo demás se deriva de este archivo: ids válidos para los estados del flujo,
 * etiquetas de la UI, validación del servidor, definiciones enviadas al modelo y
 * textos de progreso / instrucción posterior al resultado.
 */
export interface BotToolDefinition<Id extends string = string> {
	id: Id;
	/** Etiqueta mostrada en la UI de flujos. */
	label: string;
	/** Descripción que lee el modelo para decidir cuándo usarla. */
	description: string;
	parameters: AiToolParameters;
	/** Texto de progreso mientras se ejecuta (si el modelo no emitió texto propio). */
	progressText?: string;
	/** Instrucción que se le da al modelo tras recibir el resultado de la herramienta. */
	resultInstruction?: string;
}

function defineBotTool<Id extends string>(def: BotToolDefinition<Id>): BotToolDefinition<Id> {
	return def;
}

const emptyParams: AiToolParameters = { type: 'object', properties: {}, required: [] };

export const BOT_TOOL_REGISTRY = [
	defineBotTool({
		id: 'get_catalog',
		label: 'Consultar catálogo',
		description:
			'Devuelve la lista de productos y servicios disponibles en el catálogo de venta del negocio, con sus códigos, nombres, precios y disponibilidad inmediata / stock actual. Úsala cuando el cliente pregunte por productos, precios o si hay stock disponible hoy / para entrega inmediata.',
		parameters: emptyParams,
		progressText: 'Consultando el catálogo de productos disponibles...',
		resultInstruction:
			'Presenta amablemente estos productos al cliente de forma clara y ordenada, o continúa con la siguiente herramienta si el cliente ya indicó su pedido. Si hay varios productos (más de 2) en una consulta general, muestra primero solo la lista de productos principales (nombre y precio, o "según variante") sin desplegar todas las opciones para no saturar con texto. Cuando el catálogo tenga 1 o 2 productos, o cuando el cliente consulte o elija un producto específico con "opciones", presenta SIEMPRE todos sus grupos y opciones en líneas separadas (una opción por línea, nunca pegadas en la misma línea) respetando el orden devuelto, aclarando qué es obligatorio u opcional (y mínimos/máximos si aplican). Si un grupo es de variantes (modo_precio "reemplaza_precio_base"), muestra TODOS los precios disponibles de cada variante sin omitir ninguno; en adicionales indica si están incluidos o cuánto suman. Acepta las respuestas del cliente en lenguaje natural sin exigirle que copie el texto exacto de la opción.'
	}),
	defineBotTool({
		id: 'get_business_info',
		label: 'Info y horarios del negocio',
		description:
			'Devuelve información general sobre el negocio: nombre, descripción, horarios de atención y datos de contacto.',
		parameters: emptyParams,
		progressText: 'Consultando la información del negocio...',
		resultInstruction:
			'Brinda amablemente los datos del negocio al cliente o continúa con el flujo.'
	}),
	defineBotTool({
		id: 'get_customer_orders',
		label: 'Consultar pedidos del cliente',
		description:
			'Consulta los últimos pedidos de este cliente (estado actual, fecha de entrega, productos, monto total, monto pagado y saldo pendiente). Úsala cuando el cliente pregunte por el estado de su pedido, su pago o quiera repetir un pedido anterior.',
		parameters: emptyParams
	}),
	defineBotTool({
		id: 'upsert_order_draft',
		label: 'Armar borrador de pedido',
		description:
			'Guarda o actualiza progresivamente el borrador del pedido del cliente mientras conversan. Permite enviar datos parciales (productos, cantidades, fecha de entrega, nombre o notas) y devuelve qué datos faltan y el total estimado.',
		parameters: {
			type: 'object',
			properties: {
				customer_name: {
					type: 'string',
					description: 'Nombre del cliente o persona que retira/recibe'
				},
				items: {
					type: 'array',
					description:
						'Ítems a agregar o actualizar en el borrador. Por defecto SE COMBINAN (merge) con los productos que ya están en el borrador sin borrar los anteriores. Para eliminar un producto existente envía quantity: 0. Omite este campo si solo actualizas nombre, fecha o notas generales.',
					items: {
						type: 'object',
						properties: {
							product_code_or_name: {
								type: 'string',
								description: 'Código o nombre del producto o servicio'
							},
							quantity: {
								type: 'number',
								description:
									'Cantidad total deseada de este producto (usa 0 para quitarlo del borrador)'
							},
							notes: {
								type: 'string',
								description:
									'Personalización o aclaración general de ESTE ítem.'
							},
							options: {
								type: 'array',
								description:
									'Opciones, variantes o campos requeridos/opcionales del producto (ver campo "opciones" en get_catalog). Si un grupo es obligatorio, debes pedirle el dato al cliente y enviarlo aquí. Interpreta la respuesta natural del cliente y envía aquí el nombre exacto del grupo y de cada opción según get_catalog.',
								items: {
									type: 'object',
									properties: {
										group: {
											type: 'string',
											description: 'Nombre del grupo de opciones o campo (ej. "Tamaño", "Rellenos", "Dedicatoria")'
										},
										values: {
											type: 'array',
											description: 'Lista de opciones elegidas o el texto ingresado en un campo de entrada (ej. ["24 cm"] o ["Feliz cumple"])',
											items: { type: 'string' }
										}
									}
								}
							}
						}
					}
				},
				replace_items: {
					type: 'boolean',
					description:
						'Opcional (false por defecto). Usa true únicamente si el cliente quiere reemplazar toda la lista de productos desde cero o si incluye dos ítems del mismo producto con personalizaciones distintas.'
				},
				delivery_date: {
					type: 'string',
					description: 'Fecha y hora estimada de retiro, entrega o turno (ej: 2026-10-30 16:00)'
				},
				notes: {
					type: 'string',
					description: 'Notas adicionales, especificaciones o detalles del pedido'
				}
			},
			required: []
		}
		// La instrucción posterior es dinámica (depende del borrador): se arma en el servicio.
	}),
	defineBotTool({
		id: 'finalize_order_draft',
		label: 'Confirmar comprobante / crear orden',
		description:
			'Registra el pedido del borrador activo como orden pendiente de confirmación humana cuando el cliente informa que ya realizó el pago/transferencia o envía su comprobante.',
		parameters: {
			type: 'object',
			properties: {
				payment_notes: {
					type: 'string',
					description: 'Detalle opcional del aviso de pago o comprobante enviado por el cliente'
				}
			},
			required: []
		},
		resultInstruction:
			'Agradece brevemente al cliente, confirma que recibiste su aviso de pago/comprobante y avísale que un encargado verificará la acreditación para confirmar su pedido.'
	}),
	defineBotTool({
		id: 'request_human_attention',
		label: 'Derivar a atención humana',
		description:
			'Notifica a un encargado humano que este chat requiere asistencia personal. Úsala cuando el cliente pida hablar con una persona, tenga un reclamo, requiera una cotización especial o necesite asistencia humana.',
		parameters: {
			type: 'object',
			properties: {
				reason: {
					type: 'string',
					description:
						'Motivo breve de la derivación para el encargado (ej. reclamo, pedido personalizado complejo, solicitud del cliente)'
				},
				pause_bot: {
					type: 'boolean',
					description:
						'Opcional. Solo aplica si el negocio tiene activada la pausa automática al derivar.'
				}
			},
			required: ['reason']
		},
		resultInstruction:
			'Infórmale brevemente y con amabilidad al cliente que ya avisaste a un encargado humano, quien se pondrá en contacto por este mismo chat a la brevedad. Si botPaused es false, puedes seguir ayudándolo con consultas generales mientras tanto.'
	}),
	defineBotTool({
		id: 'send_custom_notification',
		label: 'Enviar alerta personalizada',
		description:
			'Envía una notificación interna al equipo del negocio usando una de las categorías habilitadas en [CONTEXTO DEL NEGOCIO] (sin cambiar de estado). Úsala solo cuando ocurra una situación relevante que amerite avisar al equipo.',
		parameters: {
			type: 'object',
			properties: {
				topic_id: {
					type: 'string',
					description: 'ID exacto de la categoría de notificación listada en [CONTEXTO DEL NEGOCIO]'
				},
				summary: {
					type: 'string',
					description: 'Resumen corto (1 oración) con el motivo o detalle para el encargado'
				}
			},
			required: ['topic_id', 'summary']
		},
		resultInstruction:
			'Continúa atendiendo al cliente normalmente sin mencionar alertas ni categorías internas.'
	})
];

export type AgentFlowToolId = (typeof BOT_TOOL_REGISTRY)[number]['id'];

/** Ids válidos para `allowedTools` de un estado. */
export const AGENT_FLOW_TOOLS: readonly AgentFlowToolId[] = BOT_TOOL_REGISTRY.map((t) => t.id);

export const AGENT_FLOW_TOOL_LABELS = Object.fromEntries(
	BOT_TOOL_REGISTRY.map((t) => [t.id, t.label])
) as Record<AgentFlowToolId, string>;

export function getBotToolDefinition(id: string): BotToolDefinition | undefined {
	return BOT_TOOL_REGISTRY.find((t) => t.id === id);
}

/** Definiciones en el formato que consumen los proveedores de IA. */
export function getBotAiTools(): AiTool[] {
	return BOT_TOOL_REGISTRY.map((t) => ({
		name: t.id,
		description: t.description,
		parameters: t.parameters
	}));
}

/** Catálogo legible (id, etiqueta, descripción) para asistentes que configuran flujos. */
export function describeBotToolsForAssistant(): Array<{
	id: string;
	label: string;
	description: string;
}> {
	return BOT_TOOL_REGISTRY.map((t) => ({ id: t.id, label: t.label, description: t.description }));
}
