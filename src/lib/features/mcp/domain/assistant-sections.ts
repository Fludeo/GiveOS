/**
 * Secciones de la app para el asistente global.
 * Una sola fuente: sirve para darle contexto al asistente (como pista, nunca como límite)
 * y para mostrar sugerencias rápidas en el panel flotante según la ruta actual.
 */
export interface AssistantSection {
	/** Prefijo de ruta que activa la sección (se evalúa en orden, gana la más específica). */
	prefix: string;
	label: string;
	suggestions: string[];
}

export const ASSISTANT_SECTIONS: AssistantSection[] = [
	{
		prefix: '/messages/agents',
		label: 'Flujos del bot',
		suggestions: [
			'Crear un flujo del bot a partir de una descripción',
			'Revisar un flujo existente',
			'Publicar un flujo'
		]
	},
	{
		prefix: '/orders',
		label: 'Ventas y pedidos',
		suggestions: ['Cargar pedido', 'Registrar venta en mostrador', 'Consultar un pedido']
	},
	{
		prefix: '/planning',
		label: 'Planificación MRP',
		suggestions: [
			'Calcular plan MRP para hoy',
			'Ver lista de compras para mañana',
			'Pre-llenar forecast con promedio histórico'
		]
	},
	{
		prefix: '/production',
		label: 'Órdenes de Producción',
		suggestions: [
			'Ver cola de producción activa',
			'Crear orden de producción manual',
			'Completar una orden en curso'
		]
	},
	{
		prefix: '/inventory',
		label: 'Inventario',
		suggestions: ['Cargar artículo', 'Crear una receta', 'Crear producto de venta']
	},
	{
		prefix: '/dashboard',
		label: 'Panel principal',
		suggestions: ['Cargar pedido', 'Cargar artículo', 'Calcular plan MRP para hoy']
	}
];

const FALLBACK_SECTION: AssistantSection = {
	prefix: '/',
	label: 'General',
	suggestions: ['Cargar pedido', 'Cargar artículo', 'Ver cola de producción activa']
};

export function resolveAssistantSection(pathname: string | null | undefined): AssistantSection {
	if (!pathname) return FALLBACK_SECTION;
	const match = ASSISTANT_SECTIONS.filter((s) => pathname.startsWith(s.prefix)).sort(
		(a, b) => b.prefix.length - a.prefix.length
	)[0];
	return match ?? FALLBACK_SECTION;
}
