import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { discardStockSchema } from '#lib/schemas/stock-loss.schema';
import { StockDiscardValidationError } from '#lib/features/items/application/item.service';

export async function discardStockAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');

	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '').trim() || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: 'inventory', isStaffAccount: locals.user?.isStaffAccount });

	const parsed = discardStockSchema.safeParse({
		itemId: formData.get('itemId'),
		batchId: formData.get('batchId'),
		quantity: formData.get('quantity'),
		reason: formData.get('reason'),
		notes: formData.get('notes'),
		skipCostImpact: formData.get('skipCostImpact')
	});

	if (!parsed.success) {
		const firstMessage =
			parsed.error.issues[0]?.message ?? 'Datos inválidos para registrar el descarte.';
		return fail(400, { error: firstMessage });
	}

	const { itemService } = getServices();

	try {
		const { item, loss } = await itemService.discardStock({
			businessId: activeBusiness.id,
			itemId: parsed.data.itemId,
			batchId: parsed.data.batchId ?? null,
			quantity: parsed.data.quantity,
			reason: parsed.data.reason,
			source: 'manual',
			notes: parsed.data.notes ?? null,
			skipCostImpact: parsed.data.skipCostImpact,
			recordedByUserId: locals.user.id
		});

		const lossCost = loss?.totalLossCost ?? 0;
		const discardedQty = loss?.quantity ?? parsed.data.quantity;
		const formattedCost = new Intl.NumberFormat('es-AR', {
			minimumFractionDigits: 2,
			maximumFractionDigits: 2
		}).format(lossCost);

		return {
			success: true,
			message: parsed.data.skipCostImpact
				? `Ajuste de stock registrado: -${discardedQty} ${item.baseUnit} de "${item.name}" (sin impacto en costos).`
				: `Merma registrada: -${discardedQty} ${item.baseUnit} de "${item.name}" ($ ${formattedCost}).`,
			lossCost
		};
	} catch (e) {
		if (e instanceof StockDiscardValidationError) {
			return fail(400, { error: e.message });
		}
		return fail(500, {
			error: e instanceof Error ? e.message : 'Error al registrar el descarte de stock.'
		});
	}
}
