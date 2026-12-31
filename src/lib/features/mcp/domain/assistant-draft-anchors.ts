import type {
	DraftEntry,
	DraftScope,
	DraftSummaryStatus
} from '#lib/features/drafts/domain/draft.entity';

export interface AnchorableAssistantMessage {
	id: string;
	role: 'user' | 'assistant';
	toolsExecuted?: Array<{ name: string; args: Record<string, any>; result: any }>;
}

export interface AnchoredDraftCardItem {
	cardKey: string;
	draft: DraftSummaryStatus;
	entry: DraftEntry;
	anchorMessageId: string | null;
}

export interface AnchoredDraftScopeGroup {
	groupKey: string;
	anchorMessageId: string | null;
	draft: DraftSummaryStatus;
	entries: DraftEntry[];
	/** true únicamente en el grupo cronológicamente más reciente de cada borrador/ámbito */
	isLatestGroupForDraft: boolean;
}

export interface AnchoredDraftLayout {
	byMessageId: Map<string, AnchoredDraftScopeGroup[]>;
	tailGroups: AnchoredDraftScopeGroup[];
	allCards: AnchoredDraftCardItem[];
}

export interface TouchedDraftRefs {
	entryIds: Set<string>;
	scopes: Set<DraftScope>;
	draftIds: Set<string>;
}

const DRAFT_MUTATION_TOOLS = new Set([
	'upsert_draft_entry',
	'create_flow',
	'update_flow',
	'remove_draft_entry'
]);

function addStringId(target: Set<string>, value: unknown) {
	if (typeof value === 'string' && value.trim()) {
		target.add(value.trim().toLowerCase());
	}
}

export function getDraftKey(draft: DraftSummaryStatus): string {
	return draft.draft.id || draft.draft.scope;
}

export function makeDraftCardKey(draft: DraftSummaryStatus, entryId: string): string {
	return `${getDraftKey(draft)}::${entryId.toLowerCase()}`;
}

export function extractTouchedDraftRefsFromTools(
	toolsExecuted?: AnchorableAssistantMessage['toolsExecuted']
): TouchedDraftRefs {
	const entryIds = new Set<string>();
	const scopes = new Set<DraftScope>();
	const draftIds = new Set<string>();

	if (!Array.isArray(toolsExecuted)) {
		return { entryIds, scopes, draftIds };
	}

	for (const log of toolsExecuted) {
		if (!log || !DRAFT_MUTATION_TOOLS.has(log.name)) continue;
		const res = log.result;
		if (res?.error) continue;

		if (typeof res?.draftId === 'string' && res.draftId.trim()) {
			draftIds.add(res.draftId.trim());
		}
		if (typeof res?.scope === 'string' && res.scope.trim()) {
			scopes.add(res.scope.trim() as DraftScope);
		}
		if (Array.isArray(res?.touchedScopes)) {
			for (const s of res.touchedScopes) {
				if (typeof s === 'string' && s.trim()) scopes.add(s.trim() as DraftScope);
			}
		}
		if (log.name === 'create_flow' || log.name === 'update_flow') {
			scopes.add('flows');
		}

		// Solo anclamos entradas de mutaciones de creación/actualización (no remove_draft_entry)
		if (log.name === 'remove_draft_entry') continue;

		if (Array.isArray(res?.updatedEntryIds)) {
			for (const id of res.updatedEntryIds) addStringId(entryIds, id);
		}
		addStringId(entryIds, res?.entryId);
		addStringId(entryIds, log.args?.entryId);

		if (Array.isArray(log.args?.entries)) {
			for (const item of log.args.entries) {
				addStringId(entryIds, item?.entryId);
			}
		}
		if (Array.isArray(res?.entries)) {
			for (const item of res.entries) {
				addStringId(entryIds, item?.entryId);
			}
		}
	}

	return { entryIds, scopes, draftIds };
}

/**
 * Ancla cada entrada de los borradores activos al mensaje más reciente del asistente
 * que la creó o actualizó. Si no hay mensaje coincidente (ej. borrador previo cargado al entrar),
 * la ubica en `tailGroups` al final del chat.
 */
export function buildAnchoredDraftGroups(
	messages: AnchorableAssistantMessage[],
	activeDrafts: DraftSummaryStatus[]
): AnchoredDraftLayout {
	const byMessageId = new Map<string, AnchoredDraftScopeGroup[]>();
	const tailGroups: AnchoredDraftScopeGroup[] = [];
	const allCards: AnchoredDraftCardItem[] = [];

	if (!Array.isArray(activeDrafts) || activeDrafts.length === 0) {
		return { byMessageId, tailGroups, allCards };
	}

	const assistantMessages = messages
		.map((msg, index) => ({
			msg,
			index,
			refs: msg.role === 'assistant' ? extractTouchedDraftRefsFromTools(msg.toolsExecuted) : null
		}))
		.filter((item) => item.refs !== null) as Array<{
		msg: AnchorableAssistantMessage;
		index: number;
		refs: TouchedDraftRefs;
	}>;

	const messageOrderIndex = new Map<string, number>();
	for (const item of assistantMessages) {
		messageOrderIndex.set(item.msg.id, item.index);
	}

	// Mapa temporal: `${anchorKey}::${draftKey}` -> grupo
	const groupsByKey = new Map<
		string,
		{
			group: AnchoredDraftScopeGroup;
			orderRank: number;
		}
	>();

	for (const draft of activeDrafts) {
		const entries = draft.draft.payload.entries ?? [];
		if (entries.length === 0) continue;
		const draftKey = getDraftKey(draft);
		const draftId = draft.draft.id;
		const draftScope = draft.draft.scope;

		for (const entry of entries) {
			const entryIdLower = entry.entryId.trim().toLowerCase();
			let anchorMessageId: string | null = null;

			// 1. Coincidencia exacta por entryId (de más reciente a más antiguo)
			for (let i = assistantMessages.length - 1; i >= 0; i--) {
				const candidate = assistantMessages[i];
				if (candidate.refs.entryIds.has(entryIdLower)) {
					anchorMessageId = candidate.msg.id;
					break;
				}
			}

			// 2. Fallback por draftId o scope (o create_flow/update_flow para agent_flow)
			if (!anchorMessageId) {
				for (let i = assistantMessages.length - 1; i >= 0; i--) {
					const candidate = assistantMessages[i];
					if (draftId && candidate.refs.draftIds.has(draftId)) {
						anchorMessageId = candidate.msg.id;
						break;
					}
					if (candidate.refs.scopes.has(draftScope)) {
						anchorMessageId = candidate.msg.id;
						break;
					}
				}
			}

			const anchorKey = anchorMessageId ?? '__tail__';
			const groupKey = `${anchorKey}::${draftKey}`;
			const orderRank = anchorMessageId
				? (messageOrderIndex.get(anchorMessageId) ?? Number.MAX_SAFE_INTEGER)
				: Number.MAX_SAFE_INTEGER;

			let bucket = groupsByKey.get(groupKey);
			if (!bucket) {
				bucket = {
					group: {
						groupKey,
						anchorMessageId,
						draft,
						entries: [],
						isLatestGroupForDraft: false
					},
					orderRank
				};
				groupsByKey.set(groupKey, bucket);
			}
			bucket.group.entries.push(entry);
		}
	}

	// Determinar el grupo cronológicamente más reciente de cada borrador/ámbito
	const latestByDraftKey = new Map<string, { group: AnchoredDraftScopeGroup; orderRank: number }>();
	for (const bucket of groupsByKey.values()) {
		const dk = getDraftKey(bucket.group.draft);
		const prev = latestByDraftKey.get(dk);
		if (!prev || bucket.orderRank >= prev.orderRank) {
			latestByDraftKey.set(dk, bucket);
		}
	}
	for (const latest of latestByDraftKey.values()) {
		latest.group.isLatestGroupForDraft = true;
	}

	// Ordenar grupos cronológicamente y distribuirlos en byMessageId / tailGroups / allCards
	const sortedBuckets = Array.from(groupsByKey.values()).sort((a, b) => a.orderRank - b.orderRank);
	for (const { group } of sortedBuckets) {
		if (group.anchorMessageId) {
			const list = byMessageId.get(group.anchorMessageId) ?? [];
			list.push(group);
			byMessageId.set(group.anchorMessageId, list);
		} else {
			tailGroups.push(group);
		}
		for (const entry of group.entries) {
			allCards.push({
				cardKey: makeDraftCardKey(group.draft, entry.entryId),
				draft: group.draft,
				entry,
				anchorMessageId: group.anchorMessageId
			});
		}
	}

	return { byMessageId, tailGroups, allCards };
}
