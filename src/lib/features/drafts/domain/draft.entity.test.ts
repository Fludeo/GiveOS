import { describe, expect, it } from 'vitest';
import {
	createEmptyDraftSummary,
	DRAFT_ACTIONS,
	DRAFT_ENTITY_TYPES,
	DRAFT_SCOPES,
	DRAFT_STATUSES,
	draftActionSchema,
	draftEntityTypeSchema,
	draftEntrySchema,
	draftScopeSchema,
	draftStatusSchema,
	resolveDefaultDraftScopeForRoute,
	resolveDraftScopeForEntityType
} from './draft.entity';
import {
	assistantChatPostSchema,
	assistantDraftGetQuerySchema,
	assistantDraftPostSchema
} from '#lib/features/mcp/domain/assistant-api.schema';
import {
	getDraftEntryShortSummary,
	getDraftEntrySubject,
	humanizeDraftEntryId,
	resolveDraftRefLabel
} from './draft-display';

describe('draft.entity Zod single source of truth', () => {
	it('deriva constantes desde las opciones de cada schema Zod', () => {
		expect(DRAFT_STATUSES).toEqual(draftStatusSchema.options);
		expect(DRAFT_ENTITY_TYPES).toEqual(draftEntityTypeSchema.options);
		expect(DRAFT_ACTIONS).toEqual(draftActionSchema.options);
		expect(DRAFT_SCOPES).toEqual(draftScopeSchema.options);
	});

	it('valida draftEntrySchema correctamente', () => {
		const valid = draftEntrySchema.safeParse({
			entryId: 'item:harina',
			entityType: 'item',
			action: 'create',
			data: { name: 'Harina' },
			isValid: false,
			missingOrInvalidFields: [{ field: 'baseUnit', message: 'Falta unidad' }],
			updatedAt: new Date().toISOString()
		});
		expect(valid.success).toBe(true);

		const invalid = draftEntrySchema.safeParse({
			entryId: '',
			entityType: 'unknown_entity',
			action: 'create',
			data: {},
			isValid: false,
			missingOrInvalidFields: [],
			updatedAt: new Date().toISOString()
		});
		expect(invalid.success).toBe(false);
	});

	it('enruta cada entityType al ámbito de actividad correcto', () => {
		expect(resolveDraftScopeForEntityType('item')).toBe('catalog');
		expect(resolveDraftScopeForEntityType('recipe_line')).toBe('catalog');
		expect(resolveDraftScopeForEntityType('sales_product')).toBe('catalog');
		expect(resolveDraftScopeForEntityType('order')).toBe('orders');
		expect(resolveDraftScopeForEntityType('customer')).toBe('orders');
		expect(resolveDraftScopeForEntityType('agent_flow')).toBe('flows');
	});

	it('resuelve el ámbito por defecto según la ruta actual', () => {
		expect(resolveDefaultDraftScopeForRoute('/ai/flows')).toBe('flows');
		expect(resolveDefaultDraftScopeForRoute('/orders')).toBe('orders');
		expect(resolveDefaultDraftScopeForRoute('/customers/123')).toBe('orders');
		expect(resolveDefaultDraftScopeForRoute('/inventory')).toBe('catalog');
		expect(resolveDefaultDraftScopeForRoute('/recipes')).toBe('catalog');
		expect(resolveDefaultDraftScopeForRoute('/catalog')).toBe('catalog');
		expect(resolveDefaultDraftScopeForRoute('/products')).toBe('catalog');
		expect(resolveDefaultDraftScopeForRoute('/dashboard')).toBeNull();
		expect(resolveDefaultDraftScopeForRoute('/assistant')).toBeNull();
		expect(resolveDefaultDraftScopeForRoute(null)).toBeNull();
	});

	it('crea un resumen de borrador vacío consistente con el scope indicado', () => {
		const summary = createEmptyDraftSummary('biz-1', 'assistant:s1', 'flows');
		expect(summary.draft.id).toBe('');
		expect(summary.draft.businessId).toBe('biz-1');
		expect(summary.draft.sessionId).toBe('assistant:s1');
		expect(summary.draft.scope).toBe('flows');
		expect(summary.draft.title).toBe('Borrador de Flujos');
		expect(summary.totalEntries).toBe(0);
		expect(summary.readyToCommit).toBe(false);
	});
});

describe('assistant-api.schema Zod validation', () => {
	it('valida queries GET de /api/assistant/draft', () => {
		expect(
			assistantDraftGetQuerySchema.safeParse({
				businessId: 'biz-1',
				sessionId: 'assistant:1',
				scope: 'catalog'
			}).success
		).toBe(true);

		expect(
			assistantDraftGetQuerySchema.safeParse({
				businessId: 'biz-1',
				scope: 'invalid_scope'
			}).success
		).toBe(false);
	});

	it('valida acciones discriminadas POST de /api/assistant/draft', () => {
		expect(
			assistantDraftPostSchema.safeParse({
				action: 'commit',
				businessId: 'biz-1',
				scope: 'orders',
				draftId: 'draft-1'
			}).success
		).toBe(true);

		expect(
			assistantDraftPostSchema.safeParse({
				action: 'remove_entry',
				businessId: 'biz-1'
			}).success
		).toBe(false);

		expect(
			assistantDraftPostSchema.safeParse({
				action: 'upsert_batch',
				businessId: 'biz-1',
				entries: []
			}).success
		).toBe(false);

		expect(
			assistantDraftPostSchema.safeParse({
				action: 'unknown_action',
				businessId: 'biz-1'
			}).success
		).toBe(false);
	});

	it('valida payloads POST de /api/assistant/chat', () => {
		const valid = assistantChatPostSchema.safeParse({
			businessId: 'biz-1',
			messageText: '  Crear pedido  ',
			activeDraftScope: 'orders'
		});
		expect(valid.success).toBe(true);
		if (valid.success) {
			expect(valid.data.messageText).toBe('Crear pedido');
			expect(valid.data.chatHistory).toEqual([]);
			expect(valid.data.persistSession).toBe(false);
			expect(valid.data.activeDraftScope).toBe('orders');
		}

		expect(
			assistantChatPostSchema.safeParse({
				businessId: 'biz-1',
				messageText: '   '
			}).success
		).toBe(false);
	});
});

describe('draft-display name resolution', () => {
	it('humaniza slugs de entryId y descarta valores genéricos o numéricos', () => {
		expect(humanizeDraftEntryId('item:harina-0000')).toBe('Harina 0000');
		expect(humanizeDraftEntryId('sales_product:torta_oreo')).toBe('Torta oreo');
		expect(humanizeDraftEntryId('item:1')).toBeNull();
		expect(humanizeDraftEntryId('order:actual')).toBeNull();
		expect(humanizeDraftEntryId('item:item')).toBeNull();
		expect(humanizeDraftEntryId('item:550e8400-e29b-41d4-a716-446655440000')).toBeNull();
	});

	it('resuelve referencias simbólicas contra entradas hermanas del mismo borrador', () => {
		const entries = [
			{
				entryId: 'item:coca-cola',
				entityType: 'item' as const,
				action: 'create' as const,
				data: { name: 'Coca Cola 500ml', replenishmentMode: 'buy', baseUnit: 'unit' },
				isValid: true,
				missingOrInvalidFields: [],
				updatedAt: new Date().toISOString()
			}
		];

		expect(resolveDraftRefLabel('item:coca-cola', entries)).toBe('Coca Cola 500ml');
		expect(resolveDraftRefLabel('item:coca-zero', entries)).toBe('Coca zero');
		expect(resolveDraftRefLabel('', entries, 'Ítem')).toBe('Ítem');
	});

	it('usa el nombre real o slug humanizado en getDraftEntrySubject y arma resumen breve', () => {
		const entry = {
			entryId: 'item:alfajor-maicena',
			entityType: 'item' as const,
			action: 'create' as const,
			data: { replenishmentMode: 'buy', baseUnit: 'unit' },
			isValid: false,
			missingOrInvalidFields: [],
			updatedAt: new Date().toISOString()
		};

		expect(getDraftEntrySubject(entry)).toBe('Alfajor maicena');
		expect(getDraftEntryShortSummary(entry)).toBe('Compra · unidad(es)');
	});
});
