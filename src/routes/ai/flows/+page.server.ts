import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import {
	buildFlowFromTemplate,
	describeSalesTemplateConfig,
	isFlowTemplateId,
	normalizeSalesTemplateConfig,
	resolveSalesTemplateConfig,
	type SalesCashConfirmationMode,
	type SalesDeliveryMode
} from '#lib/features/ai/domain/agent-flow-templates';
import { getEffectiveNotificationTopics } from '#lib/features/notifications/domain/notification-topic.entity';

function parseBoolField(formData: FormData, key: string): boolean {
	const val = String(formData.get(key) ?? '').trim().toLowerCase();
	return val === 'true' || val === '1' || val === 'on';
}

export const load: PageServerLoad = async ({ parent }) => {
	const { activeBusiness } = await parent();
	const { orderService } = getServices();
	const salesProducts = await orderService.listSalesProducts(activeBusiness.id);

	return {
		salesProducts,
		defaultSalesConfig: resolveSalesTemplateConfig(activeBusiness.settings)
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

		const enableTransferProof = parseBoolField(formData, 'enableTransferProof');
		const enableCash = parseBoolField(formData, 'enableCash');
		const enablePaymentLink = parseBoolField(formData, 'enablePaymentLink');

		if (!enableTransferProof && !enableCash && !enablePaymentLink) {
			return fail(400, { error: 'Elegí al menos una forma de pago para el flujo.' });
		}

		const deliveryMode = String(formData.get('deliveryMode') ?? 'pickup_only') as SalesDeliveryMode;
		const cashConfirmationMode = String(
			formData.get('cashConfirmationMode') ?? 'automatic'
		) as SalesCashConfirmationMode;
		const enableHumanHandoff = formData.has('enableHumanHandoff')
			? parseBoolField(formData, 'enableHumanHandoff')
			: true;

		const config = normalizeSalesTemplateConfig({
			deliveryMode,
			enableTransferProof,
			enableCash,
			cashConfirmationMode,
			enablePaymentLink,
			enableHumanHandoff
		});

		const topics = getEffectiveNotificationTopics(activeBusiness.settings);
		const firstTopicId = topics.find((t) => t.enabled)?.id ?? topics[0]?.id ?? 'human_attention';
		const built = buildFlowFromTemplate(templateId, { topicId: firstTopicId, ...config });
		const preview = describeSalesTemplateConfig(config);

		const name = String(formData.get('name') ?? '').trim() || preview.defaultName;
		const description =
			String(formData.get('description') ?? '').trim() || preview.defaultDescription;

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
