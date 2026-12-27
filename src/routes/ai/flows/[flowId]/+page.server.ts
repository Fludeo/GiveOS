import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import type { AgentFlowState } from '#lib/features/ai/domain/agent-flow.entity';
import { normalizeStates, validateFlowGraph } from '#lib/features/ai/domain/agent-flow-validation';

export const load: PageServerLoad = async ({ parent, params, url }) => {
	const { activeBusiness, flows } = await parent();
	const flow = flows.find((f) => f.id === params.flowId);
	if (!flow) {
		const businessParam = url.searchParams.get('business');
		const suffix = businessParam ? `?business=${encodeURIComponent(businessParam)}` : '';
		throw redirect(302, `/ai/flows${suffix}`);
	}

	const { orderService } = getServices();
	const salesProducts = await orderService.listSalesProducts(activeBusiness.id);

	return {
		flow,
		salesProducts
	};
};

export const actions: Actions = {
	saveFlow: async ({ request, locals, url }) => {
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
		const name = String(formData.get('name') ?? '').trim();
		const description = String(formData.get('description') ?? '').trim();
		const isDefault = String(formData.get('isDefault') ?? 'false') === 'true';
		const isActive = String(formData.get('isActive') ?? 'true') === 'true';
		const initialStateId = String(formData.get('initialStateId') ?? '').trim();
		const statesRaw = String(formData.get('statesJson') ?? '[]');

		if (!flowId || !name) {
			return fail(400, { error: 'El nombre del flujo es obligatorio.' });
		}

		let parsedStates: AgentFlowState[] = [];
		try {
			parsedStates = normalizeStates(JSON.parse(statesRaw));
		} catch {
			return fail(400, { error: 'Formato inválido en los estados del flujo.' });
		}

		if (parsedStates.length === 0) {
			return fail(400, { error: 'El flujo debe tener al menos un estado.' });
		}

		const resolvedInitial = parsedStates.some((s) => s.id === initialStateId)
			? initialStateId
			: parsedStates[0].id;

		const updated = await agentFlowService.updateFlow(activeBusiness.id, flowId, {
			name,
			description: description || null,
			isDefault,
			isActive,
			initialStateId: resolvedInitial,
			states: parsedStates
		});

		if (!updated) {
			return fail(404, { error: 'Flujo no encontrado.' });
		}

		return {
			success: true,
			message: `Borrador de "${updated.name}" guardado (sin afectar producción).`
		};
	},

	publishFlow: async ({ request, locals, url }) => {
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
		const name = String(formData.get('name') ?? '').trim();
		const description = String(formData.get('description') ?? '').trim();
		const isDefault = String(formData.get('isDefault') ?? 'false') === 'true';
		const isActive = String(formData.get('isActive') ?? 'true') === 'true';
		const initialStateId = String(formData.get('initialStateId') ?? '').trim();
		const statesRaw = String(formData.get('statesJson') ?? '[]');

		if (!flowId || !name) {
			return fail(400, { error: 'El nombre del flujo es obligatorio.' });
		}

		let parsedStates: AgentFlowState[] = [];
		try {
			parsedStates = normalizeStates(JSON.parse(statesRaw));
		} catch {
			return fail(400, { error: 'Formato inválido en los estados del flujo.' });
		}

		if (parsedStates.length === 0) {
			return fail(400, { error: 'El flujo debe tener al menos un estado.' });
		}

		const resolvedInitial = parsedStates.some((s) => s.id === initialStateId)
			? initialStateId
			: parsedStates[0].id;

		const { orderService } = getServices();
		const [allFlows, salesProducts] = await Promise.all([
			agentFlowService.listFlows(activeBusiness.id),
			orderService.listSalesProducts(activeBusiness.id)
		]);
		const validation = validateFlowGraph(parsedStates, resolvedInitial, {
			activeProductIds: new Set(salesProducts.filter((p) => p.isActive !== false).map((p) => p.id)),
			otherFlowIds: new Set(allFlows.filter((f) => f.id !== flowId).map((f) => f.id))
		});
		if (validation.errors.length > 0) {
			return fail(400, {
				error: `El grafo tiene errores de coherencia y no se puede publicar: ${validation.errors[0]}`
			});
		}

		const published = await agentFlowService.publishFlow(activeBusiness.id, flowId, {
			name,
			description: description || null,
			isDefault,
			isActive,
			initialStateId: resolvedInitial,
			states: parsedStates
		});

		if (!published) {
			return fail(404, { error: 'Flujo no encontrado.' });
		}

		return {
			success: true,
			message: `Flujo "${published.name}" publicado en vivo correctamente.`
		};
	},

	discardDraft: async ({ request, locals, url }) => {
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

		const restored = await agentFlowService.discardDraft(activeBusiness.id, flowId);
		if (!restored) return fail(404, { error: 'Flujo no encontrado.' });

		return {
			success: true,
			message: `Borrador descartado. Se restauró la versión publicada de "${restored.name}".`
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
