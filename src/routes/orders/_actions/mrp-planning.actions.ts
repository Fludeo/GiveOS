import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getOperationalCapabilities } from '#lib/features/businesses/domain/permissions';
import type { MrpOverride } from '#lib/features/production/domain/mrp-engine';

export async function prefillHistoricalForecastAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, {
		requiredSection: 'planning',
		isStaffAccount: locals.user.isStaffAccount
	});

	const targetDateRaw = String(formData.get('targetDate') ?? '').trim();
	const targetDate = targetDateRaw ? new Date(`${targetDateRaw}T12:00:00`) : new Date();
	const { productionOrderService } = getServices();

	try {
		const averages = await productionOrderService.getHistoricalForecastPrefill(
			activeBusiness.id,
			Number.isNaN(targetDate.getTime()) ? new Date() : targetDate
		);
		return {
			success: true,
			prefillForecast: averages,
			message:
				Object.keys(averages).length > 0
					? 'Forecast pre-llenado con el promedio histórico del mismo día de la semana.'
					: 'Sin ventas históricas suficientes para ese día de la semana.'
		};
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'Error al consultar promedio histórico.'
		});
	}
}

export async function confirmMrpPlanAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness, activeMembership } = await resolveBusinessOrRedirect(
		locals.user.id,
		businessIdParam,
		{
			requiredSection: 'planning',
			isStaffAccount: locals.user.isStaffAccount
		}
	);
	const capabilities = getOperationalCapabilities(activeMembership);
	if (!capabilities.canConfirmMrpPlan) {
		return fail(403, { error: 'No tienes permiso para confirmar planes MRP.' });
	}

	const targetDateRaw = String(formData.get('targetDate') ?? '').trim();
	const targetDate = targetDateRaw ? new Date(`${targetDateRaw}T23:59:59`) : new Date();
	const includeZeroDemandMinStock = formData.get('includeZeroDemandMinStock') === 'true';
	const notes = String(formData.get('notes') ?? '').trim() || null;

	let ephemeralForecast: Record<string, number> = {};
	let overrides: Record<string, MrpOverride> = {};

	try {
		ephemeralForecast = JSON.parse(String(formData.get('ephemeralForecastJson') ?? '{}'));
	} catch {
		return fail(400, { error: 'Formato inválido de forecast.' });
	}
	try {
		overrides = JSON.parse(String(formData.get('overridesJson') ?? '{}'));
	} catch {
		overrides = {};
	}

	const { productionOrderService } = getServices();
	try {
		const res = await productionOrderService.confirmMrpPlan(activeBusiness.id, {
			targetDate: Number.isNaN(targetDate.getTime()) ? new Date() : targetDate,
			ephemeralForecast,
			overrides,
			includeZeroDemandMinStock,
			notes
		});

		return {
			success: true,
			planningBatchId: res.planningBatchId,
			createdOrdersCount: res.createdOrders.length,
			shoppingList: res.shoppingList,
			totalEstimatedPurchaseCost: res.totalEstimatedPurchaseCost,
			message: `Plan confirmado: ${res.createdOrders.length} orden(es) de producción creadas.`
		};
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'Error al confirmar el plan MRP.'
		});
	}
}
