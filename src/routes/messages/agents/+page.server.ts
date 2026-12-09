import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import {
	AGENT_FLOW_TOOLS,
	type AgentFlowState,
	type AgentFlowToolId
} from '#lib/features/ai/domain/agent-flow.entity';
import { getDefaultAiProviderType } from '#lib/features/ai/application/ai-provider-factory';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { memberships, activeBusiness } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId
	);

	const { agentFlowService, orderService } = getServices();
	const [flows, salesProducts] = await Promise.all([
		agentFlowService.listFlows(activeBusiness.id),
		orderService.listSalesProducts(activeBusiness.id)
	]);

	return {
		user: locals.user,
		activeBusiness,
		businesses: memberships.map((m: any) => ({ ...m.business, role: m.role })),
		flows,
		salesProducts,
		defaultAiProvider: getDefaultAiProviderType(),
		botSettings: activeBusiness.settings?.integrations?.bot ?? null
	};
};

function normalizeStates(rawStates: unknown): AgentFlowState[] {
	if (!Array.isArray(rawStates)) return [];
	const validToolSet = new Set<string>(AGENT_FLOW_TOOLS);
	return rawStates
		.filter((s) => s && typeof s === 'object')
		.map((s: any, idx: number) => {
			const id = String(s.id || `state_${idx + 1}`).trim();
			const name = String(s.name || `Paso ${idx + 1}`).trim();
			const objective = String(s.objective || '').trim();
			const enabled = s.enabled !== false;
			const catalogMode =
				s.catalogMode === 'selected' || s.catalogMode === 'none' ? s.catalogMode : 'all';
			const allowedProductIds = Array.isArray(s.allowedProductIds)
				? s.allowedProductIds.map((p: any) => String(p))
				: [];
			const allowedTools = Array.isArray(s.allowedTools)
				? (s.allowedTools.filter((t: any) => validToolSet.has(String(t))) as AgentFlowToolId[])
				: [];
			const transitions = Array.isArray(s.transitions)
				? s.transitions
						.filter((t: any) => t && typeof t === 'object' && t.targetId)
						.map((t: any, tIdx: number) => {
							const tPos = t.position;
							const trPosition =
								tPos &&
								typeof tPos === 'object' &&
								Number.isFinite(Number(tPos.x)) &&
								Number.isFinite(Number(tPos.y))
									? { x: Math.round(Number(tPos.x)), y: Math.round(Number(tPos.y)) }
									: undefined;
							const groupId =
								typeof t.groupId === 'string' && t.groupId.trim() ? t.groupId.trim() : undefined;
							return {
								id: String(t.id || `tr_${idx}_${tIdx}`),
								when: String(t.when || '').trim(),
								targetType: (t.targetType === 'flow' ? 'flow' : 'state') as 'state' | 'flow',
								targetId: String(t.targetId).trim(),
								...(groupId ? { groupId } : {}),
								...(trPosition ? { position: trPosition } : {})
							};
						})
				: [];
			const rawPos = s.position;
			const position =
				rawPos &&
				typeof rawPos === 'object' &&
				Number.isFinite(Number(rawPos.x)) &&
				Number.isFinite(Number(rawPos.y))
					? { x: Math.round(Number(rawPos.x)), y: Math.round(Number(rawPos.y)) }
					: undefined;
			return {
				id,
				name,
				objective,
				enabled,
				catalogMode,
				allowedProductIds,
				allowedTools,
				transitions,
				...(position ? { position } : {})
			};
		});
}

export const actions: Actions = {
	createFlow: async ({ request, locals, url }) => {
		if (!locals.user) throw redirect(302, '/login');
		const formData = await request.formData();
		const businessIdParam =
			String(formData.get('businessId') ?? '').trim() || url.searchParams.get('business');
		const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam);
		const { agentFlowService } = getServices();

		const mode = String(formData.get('mode') ?? 'template');
		if (mode === 'template') {
			const created = await agentFlowService.createFromDefaultTemplate(activeBusiness.id);
			return {
				success: true,
				createdId: created.id,
				message: `Flujo "${created.name}" creado con plantilla inicial.`
			};
		}

		const name = String(formData.get('name') ?? 'Nuevo Flujo').trim() || 'Nuevo Flujo';
		const initialStateId = 'start';
		const created = await agentFlowService.createFlow({
			businessId: activeBusiness.id,
			name,
			description: '',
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

	saveFlow: async ({ request, locals, url }) => {
		if (!locals.user) throw redirect(302, '/login');
		const formData = await request.formData();
		const businessIdParam =
			String(formData.get('businessId') ?? '').trim() || url.searchParams.get('business');
		const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam);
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
		const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam);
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
		const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam);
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
		const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam);
		const { agentFlowService } = getServices();

		const flowId = String(formData.get('flowId') ?? '').trim();
		if (!flowId) return fail(400, { error: 'ID de flujo faltante.' });

		const ok = await agentFlowService.deleteFlow(activeBusiness.id, flowId);
		if (!ok) return fail(404, { error: 'Flujo no encontrado.' });

		return {
			success: true,
			message: 'Flujo eliminado.'
		};
	},

	duplicateFlow: async ({ request, locals, url }) => {
		if (!locals.user) throw redirect(302, '/login');
		const formData = await request.formData();
		const businessIdParam =
			String(formData.get('businessId') ?? '').trim() || url.searchParams.get('business');
		const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam);
		const { agentFlowService } = getServices();

		const flowId = String(formData.get('flowId') ?? '').trim();
		if (!flowId) return fail(400, { error: 'ID de flujo faltante.' });

		const duplicated = await agentFlowService.duplicateFlow(activeBusiness.id, flowId);
		if (!duplicated) return fail(404, { error: 'Flujo no encontrado.' });

		return {
			success: true,
			createdId: duplicated.id,
			message: `Flujo "${duplicated.name}" duplicado correctamente.`
		};
	}
};
