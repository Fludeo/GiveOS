import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { getServices } from '#lib/server/container';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { updateBusinessSchema } from '#lib/schemas/business.schema';

export async function updateBusinessAction({ request, locals, url }: RequestEvent) {
	if (!locals.user) throw redirect(302, '/login');

	const form = await superValidate(request, zod4(updateBusinessSchema));
	if (!form.valid) {
		return fail(400, { form });
	}

	const businessIdParam =
		form.data.businessId || url.searchParams.get('business');
	const { activeBusiness } = await resolveBusinessOrRedirect(locals.user.id, businessIdParam, {
		requiredSection: 'settings',
		isStaffAccount: locals.user.isStaffAccount
	});

	const { businessService } = getServices();
	try {
		const trimmedSlug = form.data.slug?.trim().toLowerCase();
		const hasSettingsPatch =
			form.data.settings !== undefined &&
			form.data.settings !== null &&
			Object.keys(form.data.settings).length > 0;
		await businessService.updateBusinessForUser(locals.user.id, activeBusiness.id, {
			name: form.data.name.trim(),
			...(trimmedSlug ? { slug: trimmedSlug } : {}),
			description: form.data.description?.trim() ?? '',
			whatsapp: form.data.whatsapp?.trim() ?? '',
			openingHours: form.data.openingHours?.trim() ?? '',
			...(hasSettingsPatch
				? {
						settings: {
							...(activeBusiness.settings ?? {}),
							...form.data.settings
						}
					}
				: {})
		});
		return {
			form,
			success: true,
			message: 'Los datos y horarios del negocio se actualizaron correctamente.'
		};
	} catch (e) {
		return fail(400, {
			form,
			error: e instanceof Error ? e.message : 'No se pudo actualizar la configuración.'
		});
	}
}
