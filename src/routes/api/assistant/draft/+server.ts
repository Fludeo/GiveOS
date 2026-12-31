import { json, type RequestHandler } from '@sveltejs/kit';
import {
	createEmptyDraftSummary,
	type DraftScope
} from '#lib/features/drafts/domain/draft.entity';
import {
	assistantDraftGetQuerySchema,
	assistantDraftPostSchema
} from '#lib/features/mcp/domain/assistant-api.schema';
import {
	createBusinessMcpApiKey,
	revokeBusinessMcpApiKey
} from '#lib/features/mcp/application/mcp-tenant-auth';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';

export const GET: RequestHandler = async ({ url, locals }) => {
	const parsedQuery = assistantDraftGetQuerySchema.safeParse({
		businessId: url.searchParams.get('businessId') || url.searchParams.get('business') || undefined,
		sessionId: url.searchParams.get('sessionId') || null,
		scope: url.searchParams.get('scope') || undefined
	});
	if (!parsedQuery.success) {
		return json(
			{ error: parsedQuery.error.issues[0]?.message || 'Parámetros de consulta inválidos' },
			{ status: 400 }
		);
	}

	const { businessId, sessionId = null, scope: requestedScope } = parsedQuery.data;
	const access = await requireBusinessApiAccess(locals, businessId, 'assistant');
	if (!access.ok) return access.response;
	const { activeBusiness } = access;

	const { draftService } = getServices();
	const activeDrafts = await draftService.listActiveDrafts(activeBusiness.id, sessionId, {
		onlyNonEmpty: true
	});
	const summary =
		(requestedScope
			? activeDrafts.find((d) => d.draft.scope === requestedScope)
			: activeDrafts[0]) ??
		createEmptyDraftSummary(activeBusiness.id, sessionId, requestedScope ?? 'general');

	return json({
		success: true,
		summary,
		activeDrafts
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const rawBody = await request.json().catch(() => ({}));
	const parsedBody = assistantDraftPostSchema.safeParse(rawBody);
	if (!parsedBody.success) {
		return json(
			{ error: parsedBody.error.issues[0]?.message || 'Solicitud inválida para el borrador' },
			{ status: 400 }
		);
	}

	const data = parsedBody.data;
	const isMcpKeyAction =
		data.action === 'generate_mcp_key' ||
		data.action === 'rotate_mcp_key' ||
		data.action === 'revoke_mcp_key';
	const access = await requireBusinessApiAccess(
		locals,
		data.businessId,
		isMcpKeyAction ? 'integrations' : 'assistant'
	);
	if (!access.ok) return access.response;
	const { activeBusiness } = access;
	const { draftService } = getServices();

	try {
		if (data.action === 'generate_mcp_key' || data.action === 'rotate_mcp_key') {
			const parsedDuration =
				data.durationDays !== undefined && data.durationDays !== null && data.durationDays > 0
					? data.durationDays
					: null;
			const generated = await createBusinessMcpApiKey(activeBusiness.id, parsedDuration);
			return json({
				success: true,
				rawApiKey: generated.rawApiKey,
				mcpKeyStatus: generated.status
			});
		}

		if (data.action === 'revoke_mcp_key') {
			const status = await revokeBusinessMcpApiKey(activeBusiness.id);
			return json({
				success: true,
				mcpKeyStatus: status
			});
		}

		const sessionId = data.sessionId ?? null;

		if (data.action === 'commit') {
			const scope = (data.scope ?? undefined) as DraftScope | undefined;
			const draftId = data.draftId ?? undefined;
			const commitResult = await draftService.commitDraft(
				activeBusiness.id,
				draftId,
				sessionId,
				scope
			);
			const activeDrafts = await draftService.listActiveDrafts(activeBusiness.id, sessionId, {
				onlyNonEmpty: true
			});
			const summary =
				activeDrafts[0] ??
				createEmptyDraftSummary(activeBusiness.id, sessionId, scope ?? 'general');
			return json({
				success: true,
				commitResult,
				summary,
				activeDrafts
			});
		}

		if (data.action === 'remove_entry') {
			const scope = (data.scope ?? undefined) as DraftScope | undefined;
			const draftId = data.draftId ?? undefined;
			const updatedSummary = await draftService.removeEntry(
				activeBusiness.id,
				data.entryId,
				draftId,
				sessionId,
				scope
			);
			const activeDrafts = await draftService.listActiveDrafts(activeBusiness.id, sessionId, {
				onlyNonEmpty: true
			});
			const summary =
				activeDrafts.find((d) => d.draft.id === updatedSummary.draft.id) ??
				activeDrafts[0] ??
				createEmptyDraftSummary(activeBusiness.id, sessionId, scope ?? updatedSummary.draft.scope);
			return json({
				success: true,
				summary,
				activeDrafts
			});
		}

		if (data.action === 'clear') {
			const scope = (data.scope ?? undefined) as DraftScope | undefined;
			const draftId = data.draftId ?? undefined;
			await draftService.clearDraft(activeBusiness.id, draftId, sessionId, scope);
			const activeDrafts = await draftService.listActiveDrafts(activeBusiness.id, sessionId, {
				onlyNonEmpty: true
			});
			const summary =
				activeDrafts[0] ??
				createEmptyDraftSummary(activeBusiness.id, sessionId, scope ?? 'general');
			return json({
				success: true,
				summary,
				activeDrafts
			});
		}

		if (data.action === 'upsert_entry') {
			const scope = (data.scope ?? undefined) as DraftScope | undefined;
			const draftId = data.draftId ?? undefined;
			const res = await draftService.upsertEntry({
				businessId: activeBusiness.id,
				draftId,
				sessionId,
				scope,
				entryId: data.entry.entryId,
				entityType: data.entry.entityType,
				action: data.entry.action,
				targetId: data.entry.targetId,
				data: data.entry.data,
				merge: data.entry.merge ?? true
			});
			const activeDrafts = await draftService.listActiveDrafts(activeBusiness.id, sessionId, {
				onlyNonEmpty: true
			});
			return json({
				success: true,
				entry: res.entry,
				summary: res.summary,
				activeDrafts
			});
		}

		if (data.action === 'upsert_batch') {
			let lastSummary = createEmptyDraftSummary(activeBusiness.id, sessionId, 'general');
			for (const item of data.entries) {
				const res = await draftService.upsertEntry({
					businessId: activeBusiness.id,
					sessionId,
					entryId: item.entryId,
					entityType: item.entityType,
					action: item.action,
					targetId: item.targetId,
					data: item.data,
					merge: item.merge ?? true
				});
				lastSummary = res.summary;
			}
			const activeDrafts = await draftService.listActiveDrafts(activeBusiness.id, sessionId, {
				onlyNonEmpty: true
			});
			return json({
				success: true,
				summary: lastSummary,
				activeDrafts
			});
		}

		return json({ error: 'Acción desconocida' }, { status: 400 });
	} catch (err: any) {
		return json(
			{
				error: err?.message || 'Error ejecutando operación en el borrador'
			},
			{ status: 400 }
		);
	}
};
