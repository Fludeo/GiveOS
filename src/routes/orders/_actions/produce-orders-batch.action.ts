import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { runInTransaction } from '#lib/server/db/index';
import { isImmediateShelfLife } from '#lib/features/items/domain/item.entity';

export async function produceOrdersBatchAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');
	const formData = await request.formData();
	const businessIdParam =
		String(formData.get('businessId') ?? '') || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: ['orders', 'inventory'], isStaffAccount: locals.user?.isStaffAccount });

	const { itemService, orderService, recipeService } = getServices();
	const singleOrderId = String(formData.get('orderId') ?? '').trim();
	const orderIdsJson = String(formData.get('orderIdsJson') ?? '[]');
	const extraStockJson = String(formData.get('extraStockJson') ?? '{}');
	const useDisplayStock = formData.get('useDisplayStock') !== 'false';

	let orderIds: string[] = [];
	if (singleOrderId) {
		orderIds = [singleOrderId];
	} else {
		try {
			const parsed = JSON.parse(orderIdsJson);
			if (Array.isArray(parsed)) {
				orderIds = parsed.map((id) => String(id).trim()).filter(Boolean);
			}
		} catch {
			return fail(400, { error: 'Formato de pedidos seleccionados inválido.' });
		}
	}

	if (orderIds.length === 0) {
		return fail(400, { error: 'Debes seleccionar al menos un pedido pendiente para producir.' });
	}

	let extraEntries: Array<[string, number]> = [];
	const trimmedExtra = extraStockJson.trim();
	if (trimmedExtra && trimmedExtra !== '{}') {
		let parsedExtra: unknown;
		try {
			parsedExtra = JSON.parse(trimmedExtra);
		} catch {
			return fail(400, { error: 'Formato de excedentes de producción inválido.' });
		}
		if (!parsedExtra || typeof parsedExtra !== 'object' || Array.isArray(parsedExtra)) {
			return fail(400, { error: 'Formato de excedentes de producción inválido.' });
		}
		for (const [itemIdStr, extraQtyVal] of Object.entries(parsedExtra as Record<string, unknown>)) {
			const extraQty = Number(extraQtyVal);
			if (!itemIdStr || !Number.isFinite(extraQty)) {
				return fail(400, { error: 'Cantidad de excedente inválida.' });
			}
			if (extraQty < 0) {
				return fail(400, { error: 'La cantidad de excedente no puede ser negativa.' });
			}
			if (extraQty > 0) {
				extraEntries.push([itemIdStr, extraQty]);
			}
		}
	}

	try {
		await itemService.reconcileBusinessExpiredStock(activeBusiness.id);

		const { processedOrdersCount, processedLinesCount, extraBatchesCount } =
			await runInTransaction(async () => {
				// Validar que ningún excedente extra corresponda a elaboraciones de uso inmediato ('immediate')
				for (const [itemIdStr] of extraEntries) {
					const targetItem = await itemService.getItemById(itemIdStr, activeBusiness.id);
					if (!targetItem) {
						throw new Error('Uno de los ítems seleccionados para excedente no existe.');
					}
					if (isImmediateShelfLife(targetItem)) {
						throw new Error(
							`No se puede producir stock extra para "${targetItem.name}" porque es una elaboración de uso inmediato (sin stock físico).`
						);
					}
				}

				const batchResult = await orderService.produceOrdersBatch(
					activeBusiness.id,
					orderIds,
					useDisplayStock
				);

				let producedExtras = 0;
				for (const [itemIdStr, extraQty] of extraEntries) {
					await recipeService.produceItemBatch(
						activeBusiness.id,
						itemIdStr,
						extraQty,
						'Excedente de tanda de producción'
					);
					producedExtras++;
				}

				return {
					...batchResult,
					extraBatchesCount: producedExtras
				};
			});

		const extraSuffix =
			extraBatchesCount > 0
				? ` Además se sumaron ${extraBatchesCount} ${extraBatchesCount === 1 ? 'excedente' : 'excedentes'} al stock libre.`
				: '';

		return {
			success: true,
			message:
				(processedOrdersCount === 1
					? `Pedido producido y marcado como Listo para entregar (${processedLinesCount} ${processedLinesCount === 1 ? 'ítem' : 'ítems'} descontados de inventario).`
					: `${processedOrdersCount} pedidos producidos y marcados como Listos para entregar (${processedLinesCount} ítems descontados de inventario).`) +
				extraSuffix
		};
	} catch (e) {
		return fail(400, {
			error: e instanceof Error ? e.message : 'Error al registrar la producción de los pedidos.'
		});
	}
}
