import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import {
	FLOW_TEMPLATES,
	buildFlowFromTemplate,
	isFlowTemplateId,
	resolveSalesTemplateFlags
} from '#lib/features/ai/domain/agent-flow-templates';
import { getEffectiveNotificationTopics } from '#lib/features/notifications/domain/notification-topic.entity';

export const load: PageServerLoad = async ({ parent }) => {
	const { activeBusiness } = await parent();
	const { orderService } = getServices();
	const salesProducts = await orderService.listSalesProducts(activeBusiness.id);

	return {
		salesProducts,
		salesTemplateFlags: resolveSalesTemplateFlags(activeBusiness.settings)
	};
};

export const actions: Actions = {
	createFlow: async ({ request, locals, url }) => {
		if (!locals.user) throw redirect(302, '/login');
		const formData = await request.formData();
		const businessIdParam =
			String(formData.get('businessId') ?? '').trim() || url.searchParams.get('business');
		const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, {
			requiredSection: 'agents',
			isStaffAccount: locals.user.isStaffAccount
		});
		const { agentFlowService } = getServices();

		const rawTemplateId = String(formData.get('templateId') ?? 'sales_orders').trim();
		const templateId = isFlowTemplateId(rawTemplateId) ? rawTemplateId : 'sales_orders';
		const templateMeta = FLOW_TEMPLATES.find((t) => t.id === templateId) ?? FLOW_TEMPLATES[0];

		const topics = getEffectiveNotificationTopics(activeBusiness.settings);
		const firstTopicId = topics.find((t) => t.enabled)?.id ?? topics[0]?.id ?? 'human_attention';
		const flags = resolveSalesTemplateFlags(activeBusiness.settings);
		const built = buildFlowFromTemplate(templateId, { topicId: firstTopicId, ...flags });

		const name = String(formData.get('name') ?? '').trim() || templateMeta.defaultName;
		const description =
			String(formData.get('description') ?? '').trim() || templateMeta.defaultDescription;

		const created = await agentFlowService.createFlow({
			businessId: activeBusiness.id,
			name,
			description,
			isActive: true,
			initialStateId: built.initialStateId,
			states: built.states
		});

		return {
			success: true,
			createdId: created.id,
			message: `Flujo "${created.name}" creado.`
		};
	},

	duplicateFlow: async ({ request, locals, url }) => {
		if (!locals.user) throw redirect(302, '/login');
		const formData = await request.formData();
		const businessIdParam =
			String(formData.get('businessId') ?? '').trim() || url.searchParams.get('business');
		const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, {
			requiredSection: 'agents',
			isStaffAccount: locals.user.isStaffAccount
		});
		const { agentFlowService } = getServices();

		const flowId = String(formData.get('flowId') ?? '').trim();
		if (!flowId) return fail(400, { error: 'ID de flujo faltante.' });

		const duplicated = await agentFlowService.duplicateFlow(activeBusiness.id, flowId);
		if (!duplicated) return fail(404, { error: 'No se encontró el flujo origen.' });

		return {
			success: true,
			duplicatedId: duplicated.id,
			message: `Flujo "${duplicated.name}" duplicado correctamente.`
		};
	},

	setDefaultFlow: async ({ request, locals, url }) => {
		if (!locals.user) throw redirect(302, '/login');
		const formData = await request.formData();
		const businessIdParam =
			String(formData.get('businessId') ?? '').trim() || url.searchParams.get('business');
		const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, {
			requiredSection: 'agents',
			isStaffAccount: locals.user.isStaffAccount
		});
		const { agentFlowService } = getServices();

		const flowId = String(formData.get('flowId') ?? '').trim();
		if (!flowId) return fail(400, { error: 'ID de flujo faltante.' });

		const updated = await agentFlowService.updateFlow(activeBusiness.id, flowId, {
			isDefault: true
		});
		if (!updated) return fail(404, { error: 'Flujo no encontrado.' });

		return {
			success: true,
			message: `Flujo "${updated.name}" marcado como inicial.`
		};
	},

	deleteFlow: async ({ request, locals, url }) => {
		if (!locals.user) throw redirect(302, '/login');
		const formData = await request.formData();
		const businessIdParam =
			String(formData.get('businessId') ?? '').trim() || url.searchParams.get('business');
		const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, {
			requiredSection: 'agents',
			isStaffAccount: locals.user.isStaffAccount
		});
		const { agentFlowService } = getServices();

		const flowId = String(formData.get('flowId') ?? '').trim();
		if (!flowId) return fail(400, { error: 'ID de flujo faltante.' });

		const ok = await agentFlowService.deleteFlow(activeBusiness.id, flowId);
		if (!ok) return fail(404, { error: 'Flujo no encontrado.' });

		return {
			success: true,
			message: 'Flujo eliminado.'
		};
	}
};
