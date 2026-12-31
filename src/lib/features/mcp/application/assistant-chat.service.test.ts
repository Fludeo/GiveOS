import { describe, expect, it, vi } from 'vitest';
import type { DraftSummaryStatus } from '#lib/features/drafts/domain/draft.entity';
import type { AiChatRequest, AiChatResponse } from '#lib/features/ai/domain/ai-provider.interface';

const chatMock = vi.fn<(params: AiChatRequest) => Promise<AiChatResponse>>();

vi.mock('#lib/server/container', () => ({ getServices: () => ({}) }));
vi.mock('#lib/server/db', () => ({ getDb: () => ({}) }));
vi.mock('#lib/features/ai/application/ai-provider-factory', () => ({
	getAiProvider: () => ({
		id: 'gemini',
		model: 'test-model',
		chat: chatMock
	})
}));

import { AssistantChatService } from './assistant-chat.service';

function makeSummary(
	id: string,
	scope: DraftSummaryStatus['draft']['scope'],
	entries: DraftSummaryStatus['draft']['payload']['entries']
): DraftSummaryStatus {
	const now = new Date();
	const invalidCount = entries.filter((e) => !e.isValid).length;
	return {
		draft: {
			id,
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			chatSessionId: null,
			scope,
			title: `Borrador ${scope}`,
			status: 'active',
			payload: { entries },
			createdAt: now,
			updatedAt: now
		},
		totalEntries: entries.length,
		validEntriesCount: entries.length - invalidCount,
		invalidEntriesCount: invalidCount,
		readyToCommit: entries.length > 0 && invalidCount === 0,
		pendingQuestionsSummary: []
	};
}

describe('AssistantChatService multi-scope prompt isolation', () => {
	it('inyecta solo el borrador enfocado y resume los demás en una línea', async () => {
		chatMock.mockReset();
		chatMock.mockResolvedValue({
			content: 'Listo.',
			usage: { inputTokens: 10, outputTokens: 5, cachedTokens: 0, totalTokens: 15 }
		});

		const flowDraft = makeSummary('d-flows', 'flows', [
			{
				entryId: 'agent_flow:ventas',
				entityType: 'agent_flow',
				action: 'create',
				data: {
					name: 'Flujo Ultra Secreto',
					initialStateId: 'estado_unico_flujo',
					states: [
						{
							id: 'estado_unico_flujo',
							name: 'Bienvenida Secreta',
							mode: 'ai',
							transitions: []
						}
					]
				},
				isValid: true,
				missingOrInvalidFields: [],
				updatedAt: new Date().toISOString()
			}
		]);
		const catalogDraft = makeSummary('d-catalog', 'catalog', [
			{
				entryId: 'item:harina',
				entityType: 'item',
				action: 'create',
				data: { name: 'Harina 0000', replenishmentMode: 'buy', baseUnit: 'kg', referenceCost: 1500 },
				isValid: true,
				missingOrInvalidFields: [],
				updatedAt: new Date().toISOString()
			}
		]);

		const service = new AssistantChatService({
			mcpRegistry: {
				getAiTools: () => [],
				executeTool: vi.fn()
			} as any,
			draftService: {
				getOrCreateActiveDraft: vi.fn(),
				listActiveDrafts: vi.fn(async () => [flowDraft, catalogDraft])
			},
			businessRepo: {
				findById: vi.fn(async () => ({
					id: 'biz-1',
					name: 'Panadería Test',
					settings: { currencySymbol: '$' }
				}))
			} as any,
			recordAiUsage: vi.fn(async () => {})
		});

		await service.processMessage({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			messageText: '¿Cuánto cuesta la harina?',
			activeDraftScope: 'catalog',
			chatHistory: []
		});

		expect(chatMock).toHaveBeenCalledTimes(1);
		const sentMessages = chatMock.mock.calls[0][0].messages;
		const userTurn = sentMessages[sentMessages.length - 1].content;

		expect(userTurn).toContain('Harina 0000');
		expect(userTurn).not.toContain('estado_unico_flujo');
		expect(userTurn).not.toContain('Flujo Ultra Secreto');
		expect(userTurn).toContain('Otros borradores en pausa');
		expect(userTurn).toContain('Flujos [scope="flows"]');
	});

	it('no inyecta el borrador de flows cuando la ruta actual es /orders sin foco explícito', async () => {
		chatMock.mockReset();
		chatMock.mockResolvedValue({
			content: 'Contame el pedido.',
			usage: { inputTokens: 10, outputTokens: 5, cachedTokens: 0, totalTokens: 15 }
		});

		const flowDraft = makeSummary('d-flows', 'flows', [
			{
				entryId: 'agent_flow:ventas',
				entityType: 'agent_flow',
				action: 'create',
				data: {
					name: 'Flujo Pesado',
					initialStateId: 'estado_pesado_1',
					states: [{ id: 'estado_pesado_1', name: 'Paso 1', mode: 'ai', transitions: [] }]
				},
				isValid: true,
				missingOrInvalidFields: [],
				updatedAt: new Date().toISOString()
			}
		]);

		const service = new AssistantChatService({
			mcpRegistry: {
				getAiTools: () => [],
				executeTool: vi.fn()
			} as any,
			draftService: {
				getOrCreateActiveDraft: vi.fn(),
				listActiveDrafts: vi.fn(async () => [flowDraft])
			},
			businessRepo: {
				findById: vi.fn(async () => ({
					id: 'biz-1',
					name: 'Panadería Test',
					settings: { currencySymbol: '$' }
				}))
			} as any,
			recordAiUsage: vi.fn(async () => {})
		});

		await service.processMessage({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			currentRoute: '/orders',
			messageText: 'Nuevo pedido',
			chatHistory: []
		});

		const userTurn = chatMock.mock.calls[0][0].messages.at(-1)!.content;
		expect(userTurn).toContain('vacío (0 entradas)');
		expect(userTurn).not.toContain('estado_pesado_1');
		expect(userTurn).toContain('Flujos [scope="flows"]');
	});

	it('cambia focusedScope al scope modificado por una herramienta y devuelve activeDrafts', async () => {
		chatMock.mockReset();
		chatMock
			.mockResolvedValueOnce({
				content: '',
				toolCalls: [
					{
						id: 'call-1',
						name: 'upsert_draft_entry',
						arguments: { entityType: 'customer', data: { name: 'Lucía', phone: '1155667788' } }
					}
				],
				usage: { inputTokens: 10, outputTokens: 5, cachedTokens: 0, totalTokens: 15 }
			})
			.mockResolvedValueOnce({
				content: 'Cliente cargado en pedidos.',
				usage: { inputTokens: 10, outputTokens: 5, cachedTokens: 0, totalTokens: 15 }
			});

		const flowDraft = makeSummary('d-flows', 'flows', [
			{
				entryId: 'agent_flow:ventas',
				entityType: 'agent_flow',
				action: 'create',
				data: { name: 'Flujo', initialStateId: 's1', states: [] },
				isValid: true,
				missingOrInvalidFields: [],
				updatedAt: new Date().toISOString()
			}
		]);
		const ordersDraft = makeSummary('d-orders', 'orders', [
			{
				entryId: 'customer:lucia',
				entityType: 'customer',
				action: 'create',
				data: { name: 'Lucía', phone: '1155667788' },
				isValid: true,
				missingOrInvalidFields: [],
				updatedAt: new Date().toISOString()
			}
		]);

		const listActiveDrafts = vi
			.fn()
			.mockResolvedValueOnce([flowDraft])
			.mockResolvedValueOnce([flowDraft, ordersDraft]);

		const executeTool = vi.fn(async () => ({
			savedInDraft: true,
			draftId: 'd-orders',
			scope: 'orders',
			scopeLabel: 'Pedidos',
			readyToCommit: true
		}));

		const service = new AssistantChatService({
			mcpRegistry: {
				getAiTools: () => [],
				executeTool
			} as any,
			draftService: {
				getOrCreateActiveDraft: vi.fn(),
				listActiveDrafts
			},
			businessRepo: {
				findById: vi.fn(async () => ({
					id: 'biz-1',
					name: 'Panadería Test',
					settings: { currencySymbol: '$' }
				}))
			} as any,
			recordAiUsage: vi.fn(async () => {})
		});

		const output = await service.processMessage({
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			activeDraftScope: 'flows',
			messageText: 'Creá el cliente Lucía 1155667788',
			chatHistory: []
		});

		expect(executeTool).toHaveBeenCalledWith(
			'upsert_draft_entry',
			expect.objectContaining({ activeDraftScope: 'flows' }),
			expect.any(Object)
		);
		expect(output.focusedScope).toBe('orders');
		expect(output.draftSummary.draft.scope).toBe('orders');
		expect(output.activeDrafts).toHaveLength(2);
	});
});
