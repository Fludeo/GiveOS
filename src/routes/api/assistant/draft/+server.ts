import { json, type RequestHandler } from '@sveltejs/kit';
import {
	createBusinessMcpApiKey,
	revokeBusinessMcpApiKey
} from '#lib/features/mcp/application/mcp-tenant-auth';
import { requireBusinessApiAccess } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';

export const GET: RequestHandler = async ({ url, locals }) => {
	const businessId = url.searchParams.get('businessId') || url.searchParams.get('business');
	const sessionId = url.searchParams.get('sessionId') || null;
	const access = await requireBusinessApiAccess(locals, businessId, 'assistant');
	if (!access.ok) return access.response;
	const { activeBusiness } = access;

	const { draftService } = getServices();
	const summary = await draftService.getOrCreateActiveDraft(activeBusiness.id, sessionId);

	return json({
		success: true,
		summary
	});
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => ({}));
	const { businessId, sessionId = null, action, entryId, entries, entry, durationDays } = body;

	const isMcpKeyAction =
		action === 'generate_mcp_key' ||
		action === 'rotate_mcp_key' ||
		action === 'revoke_mcp_key';
	const access = await requireBusinessApiAccess(
		locals,
		businessId,
		isMcpKeyAction ? 'integrations' : 'assistant'
	);
	if (!access.ok) return access.response;
	const { activeBusiness } = access;
	const { draftService } = getServices();

	try {
		if (action === 'generate_mcp_key' || action === 'rotate_mcp_key') {
			const parsedDuration =
				durationDays !== undefined && durationDays !== null && Number(durationDays) > 0
					? Number(durationDays)
					: null;
			const generated = await createBusinessMcpApiKey(activeBusiness.id, parsedDuration);
			return json({
				success: true,
				rawApiKey: generated.rawApiKey,
				mcpKeyStatus: generated.status
			});
		}

		if (action === 'revoke_mcp_key') {
			const status = await revokeBusinessMcpApiKey(activeBusiness.id);
			return json({
				success: true,
				mcpKeyStatus: status
			});
		}

		if (action === 'commit') {
			const commitResult = await draftService.commitDraft(activeBusiness.id, undefined, sessionId);
			const nextSummary = await draftService.getOrCreateActiveDraft(activeBusiness.id, sessionId);
			return json({
				success: true,
				commitResult,
				summary: nextSummary
			});
		}

		if (action === 'remove_entry') {
			if (!entryId) {
				return json({ error: 'entryId es requerido' }, { status: 400 });
			}
			const summary = await draftService.removeEntry(activeBusiness.id, entryId, undefined, sessionId);
			return json({
				success: true,
				summary
			});
		}

		if (action === 'clear') {
			const summary = await draftService.clearDraft(activeBusiness.id, undefined, sessionId);
			return json({
				success: true,
				summary
			});
		}

		if (action === 'upsert_entry' && entry) {
			const res = await draftService.upsertEntry({
				businessId: activeBusiness.id,
				sessionId,
				entryId: entry.entryId,
				entityType: entry.entityType,
				action: entry.action ?? 'create',
				targetId: entry.targetId,
				data: entry.data ?? {},
				merge: entry.merge ?? true
			});
			return json({
				success: true,
				entry: res.entry,
				summary: res.summary
			});
		}

		if (action === 'upsert_batch' && Array.isArray(entries)) {
			let summary = await draftService.getOrCreateActiveDraft(activeBusiness.id);
			for (const item of entries) {
				const res = await draftService.upsertEntry({
					businessId: activeBusiness.id,
					entryId: item.entryId,
					entityType: item.entityType,
					action: item.action ?? 'create',
					targetId: item.targetId,
					data: item.data ?? {},
					merge: true
				});
				summary = res.summary;
			}
			return json({
				success: true,
				summary
			});
		}

		return json({ error: `Acción desconocida: ${action}` }, { status: 400 });
	} catch (err: any) {
		return json(
			{
				error: err?.message || 'Error ejecutando operación en el borrador'
			},
			{ status: 400 }
		);
	}
};
