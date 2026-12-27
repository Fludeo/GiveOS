import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';

export const load: PageServerLoad = async ({ parent }) => {
	const { activeBusiness } = await parent();
	const { orderService } = getServices();
	const salesProducts = await orderService.listSalesProducts(activeBusiness.id);

	return {
		salesProducts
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

		const name = String(formData.get('name') ?? '').trim() || 'Nuevo Flujo';
		const description = String(formData.get('description') ?? '').trim();
		const initialStateId = 'start';

		const created = await agentFlowService.createFlow({
			businessId: activeBusiness.id,
			name,
			description,
			isActive: true,
			initialStateId,
			states: [
				{
					id: initialStateId,
					name: '1. Inicio',
					objective: 'Saludar al cliente y entender su consulta.',
					enabled: true,
					catalogMode: 'all',
					allowedProductIds: [],
					allowedTools: ['get_catalog', 'get_business_info'],
					transitions: []
				}
			]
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
