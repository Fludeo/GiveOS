import { redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Actions, PageServerLoad } from './$types';
import { loginSchema, staffLoginSchema } from '#lib/schemas/auth.schema';
import { loginAction, staffLoginAction } from './_actions';

export const load: PageServerLoad = async ({ locals, url }) => {
	const errorParam = url.searchParams.get('error');
	const hasBlockingError = errorParam === 'account_disabled' || errorParam === 'no_permissions';

	if (locals.user && !hasBlockingError) {
		throw redirect(302, '/');
	}

	const modeParam = url.searchParams.get('mode') === 'staff' ? 'staff' : 'email';
	const shopParam = url.searchParams.get('shop')?.trim().toLowerCase() ?? '';

	const [form, staffForm] = await Promise.all([
		superValidate(zod4(loginSchema)),
		superValidate(
			{
				businessSlug: shopParam,
				username: '',
				password: ''
			},
			zod4(staffLoginSchema),
			{ errors: false }
		)
	]);

	return {
		form,
		staffForm,
		initialMode: modeParam as 'email' | 'staff',
		errorCode: hasBlockingError ? errorParam : null,
		hasActiveSession: Boolean(locals.user)
	};
};

export const actions: Actions = {
	default: loginAction,
	staff: staffLoginAction
};
