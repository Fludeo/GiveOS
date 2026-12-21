import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getOperationalCapabilities } from '#lib/features/businesses/domain/permissions';
import type { StockLossReason } from '#lib/features/items/domain/stock-loss.entity';

export async function createManualProductionOrderAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness, activeMembership } = await resolveBusinessOrRedirect(
		locals.user.id,
		businessIdParam,
		{
			requiredSection: ['production', 'planning', 'inventory'],
			isStaffAccount: locals.user.isStaffAccount
		}
	);
	const capabilities = getOperationalCapabilities(activeMembership);
	if (!capabilities.canCreateManualProductionOrder) {
		return fail(403, { error: 'No tienes permiso para crear órdenes de producción.' });
	}

	const itemId = String(formData.get('itemId') ?? '').trim();
	const quantity = Number(formData.get('quantity') ?? 0);
	const scheduledForRaw = String(formData.get('scheduledFor') ?? '').trim();
	const scheduledFor = scheduledForRaw ? new Date(`${scheduledForRaw}T23:59:59`) : new Date();
	const generateSubOrders =
		formData.get('generateSubOrders') === 'true' || formData.get('generateSubOrders') === 'on';
	const notes = String(formData.get('notes') ?? '').trim() || null;

	if (!itemId || !Number.isFinite(quantity) || quantity <= 0) {
		return fail(400, { error: 'Selecciona un artículo y una cantidad mayor a 0.' });
	}

	const { productionOrderService } = getServices();
	try {
		const res = await productionOrderService.createManualProductionOrder(activeBusiness.id, {
			itemId,
			quantity,
			scheduledFor: Number.isNaN(scheduledFor.getTime()) ? new Date() : scheduledFor,
			generateSubOrders,
			notes
		});
		const subMsg =
			res.subOrders.length > 0 ? ` (+${res.subOrders.length} sub-órdenes faltantes)` : '';
		return {
			success: true,
			message: `Orden de producción creada${subMsg}.`,
			parentOrderId: res.parentOrder.id
		};
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'Error al crear la orden de producción.'
		});
	}
}

export async function startProductionOrderAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, {
		requiredSection: 'production',
		isStaffAccount: locals.user.isStaffAccount
	});

	const id = String(formData.get('id') ?? '').trim();
	const { productionOrderService } = getServices();
	try {
		await productionOrderService.startProductionOrder(activeBusiness.id, id);
		return { success: true, message: 'Orden marcada en curso.' };
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'No se pudo iniciar la orden.'
		});
	}
}

export async function cancelProductionOrderAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness, activeMembership } = await resolveBusinessOrRedirect(
		locals.user.id,
		businessIdParam,
		{
			requiredSection: ['production', 'planning', 'inventory'],
			isStaffAccount: locals.user.isStaffAccount
		}
	);
	const capabilities = getOperationalCapabilities(activeMembership);
	if (!capabilities.canCancelProductionOrder) {
		return fail(403, { error: 'No tienes permiso para cancelar órdenes de producción.' });
	}

	const id = String(formData.get('id') ?? '').trim();
	const { productionOrderService } = getServices();
	try {
		await productionOrderService.cancelProductionOrder(activeBusiness.id, id);
		return { success: true, message: 'Orden de producción cancelada.' };
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'No se pudo cancelar la orden.'
		});
	}
}

export async function completeProductionOrderAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, {
		requiredSection: 'production',
		isStaffAccount: locals.user.isStaffAccount
	});

	const productionOrderId = String(formData.get('productionOrderId') ?? '').trim();
	const producedQuantity = Number(formData.get('producedQuantity') ?? 0);
	const consumptionsRaw = String(formData.get('actualConsumptionsJson') ?? '[]');
	const scrapsRaw = String(formData.get('scrapsJson') ?? '[]');
	const notes = String(formData.get('notes') ?? '').trim() || null;

	let actualConsumptions: Array<{ itemId: string; quantity: number }> = [];
	let scraps: Array<{ itemId: string; quantity: number; reason: StockLossReason; notes?: string }> =
		[];

	try {
		const parsed = JSON.parse(consumptionsRaw);
		if (Array.isArray(parsed)) actualConsumptions = parsed;
	} catch {
		return fail(400, { error: 'Formato inválido de consumos reales.' });
	}
	try {
		const parsed = JSON.parse(scrapsRaw);
		if (Array.isArray(parsed)) scraps = parsed;
	} catch {
		scraps = [];
	}

	const { productionOrderService } = getServices();
	try {
		const res = await productionOrderService.completeProductionOrder(activeBusiness.id, {
			productionOrderId,
			producedQuantity,
			actualConsumptions,
			scraps,
			recordedByUserId: locals.user.id,
			notes
		});
		return {
			success: true,
			message: `Orden completada: +${res.generatedBatch.initialQuantity} ${res.targetItem.baseUnit} de "${res.targetItem.name}" en stock.`
		};
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'Error al completar la orden de producción.'
		});
	}
}
