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
			'Si el cliente hace una consulta general y hay varios productos (más de 2), muestra primero solo la lista de productos principales (nombre y precio, o "según variante") sin desplegar todas sus opciones. Si el cliente ya eligió un producto para pedir, llama de inmediato a upsert_order_draft() para ir mencionando y pidiendo TODOS sus grupos de opciones (requeridos y opcionales) de a 1 grupo por vez. Cuando muestres opciones de un producto, copia exactamente las líneas de opciones_formateadas (una opción por línea, con sus nombres y precios exactos).'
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
									'Opciones, variantes o campos del producto (requeridos u opcionales). Extrae TODAS las opciones que el cliente haya indicado en su mensaje o audio y envíalas aquí juntas; si no estás seguro del nombre exacto, envía igual lo que dijo el cliente en values para que el sistema lo valide o detecte ambigüedades.',
								items: {
									type: 'object',
									properties: {
										group: {
											type: 'string',
											description: 'Nombre del grupo de opciones o campo (ej. "Tamaño", "Rellenos", "Dedicatoria")'
										},
										values: {
											type: 'array',
											description: 'Lista de opciones elegidas o el texto ingresado en un campo de entrada (ej. ["24 cm"], ["10"] o ["Feliz cumple"])',
											items: { type: 'string' }
										},
										skipped: {
											type: 'boolean',
											description:
												'Usa true ÚNICAMENTE en un grupo opcional cuando el cliente confirmó explícitamente que no quiere nada de ese grupo (ej. "sin extras", "ninguno", "sin dedicatoria"). NUNCA lo envíes true si el cliente no mencionó ese grupo.'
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
		id: 'upsert_customer',
		label: 'Registrar / actualizar cliente',
		description:
			'Crea o actualiza la ficha del cliente en la base de datos del negocio usando el nombre indicado en la orden y automáticamente el número de teléfono desde el que escribió. Úsala cuando el cliente informe su nombre.',
		parameters: {
			type: 'object',
			properties: {
				name: {
					type: 'string',
					description: 'Nombre del cliente indicado en la conversación u orden'
				},
				notes: {
					type: 'string',
					description: 'Notas o preferencias opcionales del cliente'
				},
				email: {
					type: 'string',
					description: 'Email opcional del cliente'
				}
			},
			required: ['name']
		},
		progressText: 'Guardando datos del cliente...',
		resultInstruction:
			'Continúa normalmente con el objetivo del paso actual sin mencionar registros internos.'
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
