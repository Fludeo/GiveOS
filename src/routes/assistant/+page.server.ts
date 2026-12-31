import { dev } from '$app/env';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { canAccessSection } from '#lib/features/businesses/domain/permissions';
import { getDefaultAiProviderType } from '#lib/features/ai/application/ai-provider-factory';
import { createEmptyDraftSummary } from '#lib/features/drafts/domain/draft.entity';
import { getAllDraftEntityJsonSchemas } from '#lib/features/drafts/domain/draft-schema-registry';
import { getMcpRegistry } from '#lib/features/mcp/application/mcp-registry.service';
import { getBusinessMcpKeyStatus } from '#lib/features/mcp/application/mcp-tenant-auth';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const businessIdParam = url.searchParams.get('business');
	const { activeBusiness, activeMembership, businessesForShell } = await resolveBusinessOrRedirect(
		locals.user.id,
		businessIdParam,
		{ requiredSection: 'assistant', isStaffAccount: locals.user.isStaffAccount }
	);
	const businesses = businessesForShell;
	const canManageIntegrations = canAccessSection(activeMembership, 'integrations');

	const { draftService } = getServices();
	const [initialActiveDrafts, mcpKeyStatus] = await Promise.all([
		draftService.listActiveDrafts(activeBusiness.id, null, { onlyNonEmpty: true }),
		getBusinessMcpKeyStatus(activeBusiness.id)
	]);
	const initialDraftSummary =
		initialActiveDrafts[0] ?? createEmptyDraftSummary(activeBusiness.id, null, 'general');
	const mcpRegistry = getMcpRegistry();

	return {
		user: locals.user,
		activeBusiness,
		businesses,
		canManageIntegrations,
		initialDraftSummary,
		initialActiveDrafts,
		mcpKeyStatus,
		mcpTools: mcpRegistry.getMcpProtocolToolsList(),
		entitySchemas: getAllDraftEntityJsonSchemas(),
		isDev: dev,
		defaultAiProvider: getDefaultAiProviderType()
	};
};
