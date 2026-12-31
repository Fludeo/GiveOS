import { describe, expect, it } from 'vitest';
import type { DraftEntry, DraftSummaryStatus } from '#lib/features/drafts/domain/draft.entity';
import {
	buildAnchoredDraftGroups,
	extractTouchedDraftRefsFromTools
} from './assistant-draft-anchors';

function makeEntry(
	entryId: string,
	entityType: DraftEntry['entityType'],
	name: string,
	isValid = true
): DraftEntry {
	return {
		entryId,
		entityType,
		action: 'create',
		data: { name },
		isValid,
		missingOrInvalidFields: isValid ? [] : [{ field: 'price', message: 'Falta precio' }],
		updatedAt: new Date().toISOString()
	};
}

function makeDraft(
	id: string,
	scope: DraftSummaryStatus['draft']['scope'],
	entries: DraftEntry[]
): DraftSummaryStatus {
	const now = new Date();
	const invalidCount = entries.filter((e) => !e.isValid).length;
	return {
		draft: {
			id,
			businessId: 'biz-1',
			sessionId: 'assistant:s1',
			scope,
			title: scope,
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

describe('assistant-draft-anchors', () => {
	it('extrae entryIds, scopes y draftIds desde toolsExecuted', () => {
		const refs = extractTouchedDraftRefsFromTools([
			{
				name: 'upsert_draft_entry',
				args: { entries: [{ entryId: 'item:harina' }] },
				result: {
					draftId: 'd-cat',
					scope: 'catalog',
					updatedEntryIds: ['item:harina', 'sales_product:pan']
				}
			},
			{
				name: 'create_flow',
				args: {},
				result: { draftId: 'd-flow', scope: 'flows', entryId: 'agent_flow:ventas' }
			}
		]);

		expect(refs.entryIds.has('item:harina')).toBe(true);
		expect(refs.entryIds.has('sales_product:pan')).toBe(true);
		expect(refs.entryIds.has('agent_flow:ventas')).toBe(true);
		expect(refs.scopes.has('catalog')).toBe(true);
		expect(refs.scopes.has('flows')).toBe(true);
		expect(refs.draftIds.has('d-cat')).toBe(true);
		expect(refs.draftIds.has('d-flow')).toBe(true);
	});

	it('ancla cada entrada a su respuesta más reciente sin duplicarla y marca isLatestGroupForDraft solo una vez', () => {
		const item = makeEntry('item:coca', 'item', 'Coca Cola 500ml');
		const product = makeEntry('sales_product:combo', 'sales_product', 'Combo Coca');
		const catalogDraft = makeDraft('d-cat', 'catalog', [item, product]);

		const messages = [
			{ id: 'u1', role: 'user' as const },
			{
				id: 'a1',
				role: 'assistant' as const,
				toolsExecuted: [
					{
						name: 'upsert_draft_entry',
						args: {},
						result: {
							draftId: 'd-cat',
							scope: 'catalog',
							updatedEntryIds: ['item:coca']
						}
					}
				]
			},
			{ id: 'u2', role: 'user' as const },
			{
				id: 'a2',
				role: 'assistant' as const,
				toolsExecuted: [
					{
						name: 'upsert_draft_entry',
						args: {},
						result: {
							draftId: 'd-cat',
							scope: 'catalog',
							updatedEntryIds: ['sales_product:combo']
						}
					}
				]
			}
		];

		const layout = buildAnchoredDraftGroups(messages, [catalogDraft]);
		const g1 = layout.byMessageId.get('a1');
		const g2 = layout.byMessageId.get('a2');

		expect(g1).toHaveLength(1);
		expect(g1![0].entries.map((e) => e.entryId)).toEqual(['item:coca']);
		expect(g1![0].isLatestGroupForDraft).toBe(false);

		expect(g2).toHaveLength(1);
		expect(g2![0].entries.map((e) => e.entryId)).toEqual(['sales_product:combo']);
		expect(g2![0].isLatestGroupForDraft).toBe(true);

		expect(layout.tailGroups).toEqual([]);
		expect(layout.allCards.map((c) => c.entry.entryId)).toEqual(['item:coca', 'sales_product:combo']);
	});

	it('mueve una entrada actualizada al mensaje más reciente sin duplicarla', () => {
		const item = makeEntry('item:coca', 'item', 'Coca Cola 500ml');
		const catalogDraft = makeDraft('d-cat', 'catalog', [item]);

		const messages = [
			{
				id: 'a1',
				role: 'assistant' as const,
				toolsExecuted: [
					{
						name: 'upsert_draft_entry',
						args: {},
						result: { draftId: 'd-cat', scope: 'catalog', updatedEntryIds: ['item:coca'] }
					}
				]
			},
			{
				id: 'a2',
				role: 'assistant' as const,
				toolsExecuted: [
					{
						name: 'upsert_draft_entry',
						args: {},
						result: { draftId: 'd-cat', scope: 'catalog', updatedEntryIds: ['item:coca'] }
					}
				]
			}
		];

		const layout = buildAnchoredDraftGroups(messages, [catalogDraft]);
		expect(layout.byMessageId.get('a1')).toBeUndefined();
		expect(layout.byMessageId.get('a2')?.[0].entries).toHaveLength(1);
		expect(layout.allCards).toHaveLength(1);
	});

	it('ubica en tailGroups los borradores previos sin mensaje ancla', () => {
		const customer = makeEntry('customer:ana', 'customer', 'Ana Pérez');
		const ordersDraft = makeDraft('d-ord', 'orders', [customer]);

		const layout = buildAnchoredDraftGroups([], [ordersDraft]);
		expect(layout.byMessageId.size).toBe(0);
		expect(layout.tailGroups).toHaveLength(1);
		expect(layout.tailGroups[0].entries).toHaveLength(1);
		expect(layout.tailGroups[0].isLatestGroupForDraft).toBe(true);
	});
});
