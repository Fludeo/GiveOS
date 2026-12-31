import { describe, expect, it, vi } from 'vitest';
import { DraftService } from './draft.service';
import type { Draft, DraftScope, DraftStatus } from '../domain/draft.entity';
import type {
	CreateDraftInput,
	IDraftRepository,
	UpdateDraftInput
} from '../domain/draft.repository';

function createInMemoryDraftRepo(): IDraftRepository & { drafts: Draft[] } {
	let seq = 1;
	const store: Draft[] = [];

	const matchesSession = (draft: Draft, sessionId?: string | null) => {
		if (sessionId === undefined) return true;
		if (sessionId === null) return draft.sessionId === null;
		return draft.sessionId === sessionId;
	};

	return {
		drafts: store,
		async findById(id, businessId) {
			return store.find((d) => d.id === id && d.businessId === businessId) ?? null;
		},
		async findActiveByBusiness(businessId, sessionId, scope) {
			const matches = store
				.filter(
					(d) =>
						d.businessId === businessId &&
						d.status === 'active' &&
						matchesSession(d, sessionId) &&
						(scope === undefined || d.scope === scope)
				)
				.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
			return matches[0] ?? null;
		},
		async findActiveListByBusiness(businessId, sessionId) {
			return store
				.filter(
					(d) => d.businessId === businessId && d.status === 'active' && matchesSession(d, sessionId)
				)
				.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
		},
		async findAllByBusiness(businessId, status?: DraftStatus) {
			return store.filter(
				(d) => d.businessId === businessId && (status === undefined || d.status === status)
			);
		},
		async create(input: CreateDraftInput) {
			const now = new Date(Date.now() + seq);
			const created: Draft = {
				id: `draft-${seq++}`,
				businessId: input.businessId,
				sessionId: input.sessionId ?? null,
				chatSessionId: null,
				scope: (input.scope ?? 'general') as DraftScope,
				title: input.title ?? 'Borrador activo',
				status: 'active',
				payload: input.payload ?? { entries: [] },
				createdAt: now,
				updatedAt: now
			};
			store.push(created);
			return created;
		},
		async update(id, businessId, input: UpdateDraftInput) {
			const idx = store.findIndex((d) => d.id === id && d.businessId === businessId);
			if (idx < 0) return null;
			const next: Draft = {
				...store[idx],
				...(input.scope !== undefined ? { scope: input.scope } : {}),
				...(input.title !== undefined ? { title: input.title } : {}),
				...(input.status !== undefined ? { status: input.status } : {}),
				...(input.payload !== undefined ? { payload: input.payload } : {}),
				updatedAt: new Date(store[idx].updatedAt.getTime() + 10)
			};
			store[idx] = next;
			return next;
		},
		async delete(id, businessId) {
			const idx = store.findIndex((d) => d.id === id && d.businessId === businessId);
			if (idx < 0) return false;
			store.splice(idx, 1);
			return true;
		}
	};
}

function createDraftServiceFixture() {
	const repo = createInMemoryDraftRepo();
	const itemService = {
		listItems: vi.fn(async () => []),
		createItem: vi.fn(async (input: any) => ({
			id: `item-${input.name}`,
			code: 'ART-001',
			name: input.name,
			replenishmentMode: input.replenishmentMode,
			baseUnit: input.baseUnit
		})),
		updateItem: vi.fn(),
		deleteItem: vi.fn()
	};
	const recipeService = {
		addRecipeLine: vi.fn()
	};
	const orderService = {
		listSalesProducts: vi.fn(async () => []),
		listOrders: vi.fn(async () => []),
		createSalesProduct: vi.fn(async (input: any) => ({
			id: `prod-${input.name}`,
			code: 'PRD-001',
			name: input.name,
			salePrice: input.salePrice,
			isActive: true,
			components: [],
			optionGroups: []
		})),
		createOrder: vi.fn(async (input: any) => ({
			id: 'ord-1',
			orderNumber: 'ORD-001',
			customerName: input.customerName || 'Cliente',
			totalAmount: 1000
		})),
		deleteSalesProduct: vi.fn()
	};
	const customerService = {
		listCustomers: vi.fn(async () => []),
		createCustomer: vi.fn(async (input: any) => ({
			id: 'cust-1',
			code: 'CLI-001',
			name: input.name,
			phone: input.phone,
			phoneNormalized: input.phone.replace(/\D/g, '')
		})),
		updateCustomer: vi.fn(),
		deleteCustomer: vi.fn()
	};
	const agentFlowService = {
		listFlows: vi.fn(async () => []),
		createFlow: vi.fn(async (input: any) => ({
			id: 'flow-1',
			name: input.name,
			initialStateId: input.initialStateId,
			states: input.states
		})),
		updateFlow: vi.fn(),
		getFlowById: vi.fn()
	};

	const service = new DraftService(
		repo,
		itemService as any,
		recipeService as any,
		orderService as any,
		agentFlowService as any,
		customerService as any
	);

	return { repo, service, itemService, orderService, customerService, agentFlowService };
}

describe('DraftService multi-scope isolation', () => {
	it('separa borradores por actividad y agrupa entidades relacionadas en el mismo borrador', async () => {
		const { repo, service } = createDraftServiceFixture();

		const itemRes = await service.upsertEntry({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			entityType: 'item',
			data: { name: 'Harina', replenishmentMode: 'buy', baseUnit: 'kg', referenceCost: 1200 }
		});
		const productRes = await service.upsertEntry({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			entityType: 'sales_product',
			data: { name: 'Pan casero', salePrice: 2500, components: [{ itemRef: 'item:harina', quantity: 1 }] }
		});
		const customerRes = await service.upsertEntry({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			entityType: 'customer',
			data: { name: 'Ana Pérez', phone: '1122334455' }
		});
		const flowRes = await service.upsertEntry({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			entityType: 'agent_flow',
			data: {
				name: 'Ventas',
				initialStateId: 'inicio',
				states: [{ id: 'inicio', name: 'Inicio', objective: 'Saludar', transitions: [] }]
			}
		});

		expect(itemRes.summary.draft.scope).toBe('catalog');
		expect(productRes.summary.draft.id).toBe(itemRes.summary.draft.id);
		expect(productRes.summary.draft.payload.entries).toHaveLength(2);
		expect(customerRes.summary.draft.scope).toBe('orders');
		expect(customerRes.summary.draft.id).not.toBe(itemRes.summary.draft.id);
		expect(flowRes.summary.draft.scope).toBe('flows');
		expect(flowRes.summary.draft.id).not.toBe(customerRes.summary.draft.id);
		expect(repo.drafts).toHaveLength(3);
	});

	it('listActiveDrafts con onlyNonEmpty no crea filas vacías', async () => {
		const { repo, service } = createDraftServiceFixture();

		const emptyList = await service.listActiveDrafts('biz-1', 'assistant:empty', {
			onlyNonEmpty: true
		});
		expect(emptyList).toEqual([]);
		expect(repo.drafts).toHaveLength(0);
	});

	it('commitDraft con scope confirma solo ese ámbito y deja los demás intactos', async () => {
		const { service, customerService } = createDraftServiceFixture();

		await service.upsertEntry({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			entityType: 'customer',
			data: { name: 'Ana', phone: '1122334455' }
		});
		await service.upsertEntry({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			entityType: 'item',
			data: { name: 'Azúcar', replenishmentMode: 'buy', baseUnit: 'kg', referenceCost: 900 }
		});

		const result = await service.commitDraft('biz-1', undefined, 'assistant:s1', 'orders');
		expect(result.createdCustomers).toHaveLength(1);
		expect(result.createdItems).toHaveLength(0);
		expect(customerService.createCustomer).toHaveBeenCalledTimes(1);

		const remaining = await service.listActiveDrafts('biz-1', 'assistant:s1', { onlyNonEmpty: true });
		expect(remaining).toHaveLength(1);
		expect(remaining[0].draft.scope).toBe('catalog');
	});

	it('commitDraft sin draftId ni scope lanza error de desambiguación si hay >1 borrador activo', async () => {
		const { service } = createDraftServiceFixture();

		await service.upsertEntry({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			entityType: 'customer',
			data: { name: 'Ana', phone: '1122334455' }
		});
		await service.upsertEntry({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			entityType: 'item',
			data: { name: 'Azúcar', replenishmentMode: 'buy', baseUnit: 'kg', referenceCost: 900 }
		});

		await expect(service.commitDraft('biz-1', undefined, 'assistant:s1')).rejects.toThrow(
			/varios borradores activos/i
		);
	});

	it('removeEntry sin scope encuentra y elimina la entrada en el borrador correcto', async () => {
		const { service } = createDraftServiceFixture();

		await service.upsertEntry({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			entryId: 'item:harina',
			entityType: 'item',
			data: { name: 'Harina', replenishmentMode: 'buy', baseUnit: 'kg', referenceCost: 1000 }
		});
		await service.upsertEntry({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			entryId: 'cust:ana',
			entityType: 'customer',
			data: { name: 'Ana', phone: '1122334455' }
		});

		const updated = await service.removeEntry('biz-1', 'item:harina', undefined, 'assistant:s1');
		expect(updated.draft.scope).toBe('catalog');
		expect(updated.totalEntries).toBe(0);

		const remaining = await service.listActiveDrafts('biz-1', 'assistant:s1', { onlyNonEmpty: true });
		expect(remaining).toHaveLength(1);
		expect(remaining[0].draft.scope).toBe('orders');
	});

	it('preserva actualización exacta por draftId (patrón del bot de WhatsApp)', async () => {
		const { repo, service } = createDraftServiceFixture();

		const botDraft = await service.getOrCreateActiveDraft(
			'biz-1',
			'bot:whatsapp:5491112345678',
			'Pedido WHATSAPP 5491112345678'
		);
		const res = await service.upsertEntry({
			businessId: 'biz-1',
			draftId: botDraft.draft.id,
			sessionId: 'bot:whatsapp:5491112345678',
			entryId: 'order-1',
			entityType: 'order',
			action: 'create',
			data: { customerName: 'Juan', lines: [] },
			merge: false
		});

		expect(res.summary.draft.id).toBe(botDraft.draft.id);
		expect(repo.drafts).toHaveLength(1);
	});
});
