import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { superValidate, message } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { addStockBatchSchema } from '#lib/schemas/stock-batch.schema';
import {
	isImmediateShelfLife,
	parseExpirationDateInput
} from '#lib/features/items/domain/item.entity';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/features/orders/domain/order.entity';

export async function addStockBatchAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');

	const form = await superValidate(request, zod4(addStockBatchSchema));
	if (!form.valid) {
		return fail(400, { form });
	}

	const businessIdParam =
		form.data.businessId || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: ['inventory', 'orders'], isStaffAccount: locals.user?.isStaffAccount });

	const { itemService, recipeService } = getServices();
	const id = form.data.id;
	const quantity = form.data.quantity;
	const totalCost = form.data.totalCost;
	const supplier = form.data.supplier?.trim() || null;
	const notes = form.data.notes?.trim() || null;
	const timezone = activeBusiness.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;
	const parsedExpiresAt = parseExpirationDateInput(form.data.expiresAt, timezone);

	try {
		const existing = await itemService.getItemById(id, activeBusiness.id);
		if (!existing) {
			return fail(404, { form, error: 'Ítem no encontrado.' });
		}

		if (isImmediateShelfLife(existing)) {
			return message(
				form,
				`"${existing.name}" está configurado como Uso inmediato (sin stock físico) y se produce al momento del pedido.`,
				{ status: 400 }
			);
		}

		if (existing.type === 'prepared') {
			const prod = await recipeService.produceItemBatch(activeBusiness.id, id, quantity, notes);
			const hasDeducted = prod.consumedComponents.length > 0;
			return message(
				form,
				hasDeducted
					? `Producción registrada: +${quantity} ${prod.parent.baseUnit} de "${prod.parent.name}" e ingredientes de receta descontados.`
					: `Stock de elaboración aumentado: +${quantity} ${prod.parent.baseUnit} de "${prod.parent.name}".`
			);
		} else {
			const { item, addedBatch } = await itemService.addStockBatch(id, activeBusiness.id, {
				quantity,
				totalCost,
				supplier,
				notes,
				expiresAt: parsedExpiresAt,
				timezone
			});
			const formattedUnitCost = new Intl.NumberFormat('es-AR', {
				minimumFractionDigits: 2,
				maximumFractionDigits: 2
			}).format(addedBatch.unitCost);
			return message(
				form,
				`Carga exitosa: +${addedBatch.initialQuantity} ${item.baseUnit} de "${item.name}" ($ ${formattedUnitCost} / ${item.baseUnit}).`
			);
		}
	} catch (e) {
		return message(
			form,
			e instanceof Error ? e.message : 'Error al registrar la carga de stock.',
			{ status: 400 }
		);
	}
}
