import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getDefaultAiProviderType } from '#lib/features/ai/application/ai-provider-factory';
import { getEffectiveNotificationTopics } from '#lib/features/notifications/domain/notification-topic.entity';

export const load: LayoutServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { businessesForShell, activeBusiness } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{ requiredSection: 'agents', isStaffAccount: locals.user.isStaffAccount }
	);

	const { agentFlowService } = getServices();
	const flows = await agentFlowService.listFlows(activeBusiness.id);

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		flows,
		defaultAiProvider: getDefaultAiProviderType(),
		botSettings: activeBusiness.settings?.integrations?.bot ?? null,
		notificationTopics: getEffectiveNotificationTopics(activeBusiness.settings)
	};
};
