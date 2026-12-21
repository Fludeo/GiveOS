import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { superValidate, message } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { updateSalesProductSchema } from '#lib/schemas/sales-product.schema';

export async function updateSalesProductAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');

	const form = await superValidate(request, zod4(updateSalesProductSchema));
	if (!form.valid) {
		return fail(400, { form });
	}

	const businessIdParam =
		form.data.businessId || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, { requiredSection: 'products', isStaffAccount: locals.user?.isStaffAccount });

	const id = form.data.id;
	if (!id) {
		return fail(400, { form, error: 'ID del producto no especificado.' });
	}

	const { orderService } = getServices();

	try {
		const updated = await orderService.updateSalesProduct(id, activeBusiness.id, {
			name: form.data.name.trim(),
			components: form.data.components,
			pricingTiers: form.data.pricingTiers,
			optionGroups: form.data.optionGroups,
			salePrice: form.data.salePrice,
			description: form.data.description?.trim() || null,
			isActive: form.data.isActive,
			isShortcut: form.data.isShortcut,
			defaultFulfillmentMode:
				form.data.components.length > 0 ? form.data.defaultFulfillmentMode : 'stock',
			directStock: form.data.components.length > 0 ? null : (form.data.directStock ?? null),
			directCost: form.data.components.length > 0 ? null : (form.data.directCost ?? null)
		});
		return message(form, `Producto de venta "${updated.name}" (${updated.code}) actualizado.`);
	} catch (e) {
		return fail(400, {
			form,
			error: e instanceof Error ? e.message : 'Error al actualizar el producto de venta.'
		});
	}
}
