import { z } from 'zod';

export const draftStatusSchema = z.enum(['active', 'committed', 'discarded']);
export const DRAFT_STATUSES = draftStatusSchema.options;
export type DraftStatus = z.infer<typeof draftStatusSchema>;

export const draftEntityTypeSchema = z.enum([
	'item',
	'recipe_line',
	'sales_product',
	'order',
	'customer',
	'agent_flow'
]);
export const DRAFT_ENTITY_TYPES = draftEntityTypeSchema.options;
export type DraftEntityType = z.infer<typeof draftEntityTypeSchema>;

export const draftActionSchema = z.enum(['create', 'update', 'delete']);
export const DRAFT_ACTIONS = draftActionSchema.options;
export type DraftAction = z.infer<typeof draftActionSchema>;

export const draftScopeSchema = z.enum(['catalog', 'orders', 'flows', 'general']);
export const DRAFT_SCOPES = draftScopeSchema.options;
export type DraftScope = z.infer<typeof draftScopeSchema>;

export const draftActivityScopeSchema = z.enum(['catalog', 'orders', 'flows']);
export const DRAFT_ACTIVITY_SCOPES = draftActivityScopeSchema.options;
export type DraftActivityScope = z.infer<typeof draftActivityScopeSchema>;

export const DRAFT_SCOPE_LABELS: Record<DraftScope, string> = {
	catalog: 'Catálogo',
	orders: 'Pedidos',
	flows: 'Flujos',
	general: 'General'
};

export const DRAFT_SCOPE_ENTITY_TYPES: Record<DraftActivityScope, readonly DraftEntityType[]> = {
	catalog: ['item', 'recipe_line', 'sales_product'],
	orders: ['order', 'customer'],
	flows: ['agent_flow']
};

export const DRAFT_ENTITY_LABELS: Record<DraftEntityType, string> = {
	item: 'Artículo de Inventario',
	recipe_line: 'Ingrediente de Receta',
	sales_product: 'Producto de Venta (Catálogo)',
	order: 'Pedido / Orden',
	customer: 'Cliente',
	agent_flow: 'Flujo del Bot'
};

export const DRAFT_ACTION_LABELS: Record<DraftAction, string> = {
	create: 'Crear',
	update: 'Actualizar',
	delete: 'Eliminar'
};

export const draftFieldIssueSchema = z.object({
	field: z.string(),
	message: z.string(),
	description: z.string().optional()
});
export type DraftFieldIssue = z.infer<typeof draftFieldIssueSchema>;

export const draftTargetPreviewSchema = z.object({
	name: z.string(),
	code: z.string().nullable().optional(),
	currentValues: z.record(z.string(), z.any()).optional()
});
export type DraftTargetPreview = z.infer<typeof draftTargetPreviewSchema>;

export const draftEntrySchema = z.object({
	/** Identificador o alias simbólico dentro del borrador (ej: "harina", "bizcochuelo") para poder referenciarlo entre entidades del mismo borrador */
	entryId: z.string().min(1),
	entityType: draftEntityTypeSchema,
	action: draftActionSchema,
	/** ID o código real en la base de datos cuando action es 'update' o 'delete' */
	targetId: z.string().nullable().optional(),
	/** Resumen visual de la entidad existente en DB (solo UI; no se envía al modelo) */
	targetPreview: draftTargetPreviewSchema.nullable().optional(),
	/** Datos dinámicos de la entidad (pueden estar parciales mientras se conversa con el usuario) */
	data: z.record(z.string(), z.any()),
	/** Indica si los datos actuales cumplen el schema de Zod completo para hacer commit */
	isValid: z.boolean(),
	/** Lista de campos que faltan completar o tienen errores según el schema de Zod y sus .describe() */
	missingOrInvalidFields: z.array(draftFieldIssueSchema),
	updatedAt: z.string()
});
export type DraftEntry = z.infer<typeof draftEntrySchema>;

export const draftPayloadSchema = z.object({
	entries: z.array(draftEntrySchema),
	notes: z.string().nullable().optional()
});
export type DraftPayload = z.infer<typeof draftPayloadSchema>;

export interface Draft {
	id: string;
	businessId: string;
	sessionId?: string | null;
	chatSessionId?: string | null;
	scope: DraftScope;
	title: string;
	status: DraftStatus;
	payload: DraftPayload;
	createdAt: Date;
	updatedAt: Date;
}

export interface DraftSummaryStatus {
	draft: Draft;
	totalEntries: number;
	validEntriesCount: number;
	invalidEntriesCount: number;
	readyToCommit: boolean;
	pendingQuestionsSummary: Array<{
		entryId: string;
		entityType: DraftEntityType;
		action: DraftAction;
		label: string;
		issues: DraftFieldIssue[];
	}>;
}

export function resolveDraftScopeForEntityType(entityType: DraftEntityType): DraftActivityScope {
	switch (entityType) {
		case 'item':
		case 'recipe_line':
		case 'sales_product':
			return 'catalog';
		case 'order':
		case 'customer':
			return 'orders';
		case 'agent_flow':
			return 'flows';
	}
}

export function resolveDefaultDraftScopeForRoute(
	pathname: string | null | undefined
): DraftActivityScope | null {
	if (!pathname) return null;
	if (pathname.startsWith('/ai')) return 'flows';
	if (pathname.startsWith('/orders') || pathname.startsWith('/customers')) return 'orders';
	if (
		pathname.startsWith('/inventory') ||
		pathname.startsWith('/recipes') ||
		pathname.startsWith('/catalog') ||
		pathname.startsWith('/products')
	) {
		return 'catalog';
	}
	return null;
}

export function getDefaultDraftTitleForScope(scope: DraftScope): string {
	switch (scope) {
		case 'catalog':
			return 'Borrador de Catálogo';
		case 'orders':
			return 'Borrador de Pedidos';
		case 'flows':
			return 'Borrador de Flujos';
		case 'general':
			return 'Borrador activo';
	}
}

export function createEmptyDraftSummary(
	businessId: string,
	sessionId?: string | null,
	scope: DraftScope = 'general'
): DraftSummaryStatus {
	const now = new Date();
	return {
		draft: {
			id: '',
			businessId,
			sessionId: sessionId ?? null,
			chatSessionId: null,
			scope,
			title: getDefaultDraftTitleForScope(scope),
			status: 'active',
			payload: { entries: [] },
			createdAt: now,
			updatedAt: now
		},
		totalEntries: 0,
		validEntriesCount: 0,
		invalidEntriesCount: 0,
		readyToCommit: false,
		pendingQuestionsSummary: []
	};
}
