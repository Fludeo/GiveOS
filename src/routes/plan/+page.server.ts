import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { resolveBusinessOrRedirect } from '#lib/server/business-resolver';
import { getServices } from '#lib/server/container';

export const load: PageServerLoad = async ({ url, locals }) => {
	if (!locals.user) {
		throw redirect(302, '/login');
	}

	const requestedBusinessId = url.searchParams.get('business');
	const { activeBusiness, businessesForShell } = await resolveBusinessOrRedirect(
		locals.user.id,
		requestedBusinessId,
		{ requiredSection: 'billing', isStaffAccount: locals.user.isStaffAccount }
	);

	const { entitlementService, subscriptionCatalogService, subscriptionRepository } = getServices();
	await entitlementService.ensureBusinessLinkedToAccount(
		locals.user.id,
		activeBusiness.id,
		activeBusiness.name
	);

	const entitlements = await entitlementService.getEntitlementsForBusiness(activeBusiness.id);
	const countryCode = entitlements?.account.countryCode ?? 'AR';

	const [catalog, payments] = await Promise.all([
		subscriptionCatalogService.listCatalogForCountry(countryCode),
		entitlements
			? subscriptionRepository.listPaymentsByAccountId(entitlements.account.id, 25)
			: Promise.resolve([])
	]);

	const rawReturnStatus = url.searchParams.get('payment');
	const paymentReturnStatus =
		rawReturnStatus === 'success' || rawReturnStatus === 'pending' || rawReturnStatus === 'failure'
			? rawReturnStatus
			: null;

	return {
		user: locals.user,
		activeBusiness,
		businesses: businessesForShell,
		entitlements,
		catalog,
		payments,
		mercadoPagoConfigured: Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()),
		paymentReturnStatus
	};
};
