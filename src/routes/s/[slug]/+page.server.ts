import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getServices } from '#lib/server/container';
import {
	getBusinessOpenStatus,
	parseWeeklySchedule
} from '#lib/features/businesses/domain/business.entity';
import {
	getEnabledDeliveryMethods,
	getEnabledPaymentMethods
} from '#lib/features/businesses/domain/commerce-methods.entity';
import { DEFAULT_BUSINESS_TIMEZONE } from '#lib/features/orders/domain/order.entity';
import { PUBLIC_ROOT_DOMAIN } from '#lib/utils/tenant-host';

function getLocalDateInTimeZone(timeZone: string): Date {
	try {
		const formatter = new Intl.DateTimeFormat('en-CA', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			hour12: false
		});
		const parts = formatter.formatToParts(new Date());
		const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
		const year = Number(map.year);
		const month = Number(map.month);
		const day = Number(map.day);
		const hour = Number(map.hour === '24' ? '0' : map.hour);
		const minute = Number(map.minute);
		const second = Number(map.second);
		if (
			Number.isFinite(year) &&
			Number.isFinite(month) &&
			Number.isFinite(day) &&
			Number.isFinite(hour) &&
			Number.isFinite(minute)
		) {
			return new Date(year, month - 1, day, hour, minute, Number.isFinite(second) ? second : 0);
		}
	} catch {
		// Fallback seguro si el entorno no soporta la zona horaria
	}
	return new Date();
}

export const load: PageServerLoad = async ({ params, url }) => {
	const host = url.hostname.toLowerCase();

	// En producción raíz (giveo.net/s/slug), redirigir al subdominio canónico (slug.giveo.net)
	if (host === PUBLIC_ROOT_DOMAIN || host === `www.${PUBLIC_ROOT_DOMAIN}`) {
		throw redirect(302, `https://${params.slug.toLowerCase()}.${PUBLIC_ROOT_DOMAIN}`);
	}

	const { businessService, orderService } = getServices();
	const business = await businessService.findBySlug(params.slug);

	if (!business || !business.slug) {
		throw error(404, 'No encontramos una tienda con esta dirección.');
	}

	const allProducts = await orderService.listSalesProducts(business.id);
	const publicProducts = allProducts
		.filter((p) => p.isActive)
		.map((p) => ({
			id: p.id,
			name: p.name,
			description: p.description ?? '',
			salePrice: p.salePrice,
			isCombo: p.isCombo,
			pricingTiers: p.pricingTiers ?? []
		}));

	const timezone = business.settings?.timezone || DEFAULT_BUSINESS_TIMEZONE;
	const nowInBusinessTz = getLocalDateInTimeZone(timezone);
	const schedule = parseWeeklySchedule(business.openingHours) ?? [];
	const openStatus = getBusinessOpenStatus(business.openingHours, nowInBusinessTz);

	return {
		store: {
			name: business.name,
			slug: business.slug,
			description: business.description,
			whatsapp: business.whatsapp,
			openingHours: business.openingHours,
			currencySymbol: business.settings?.currencySymbol || '$',
			canonicalUrl: `https://${business.slug}.${PUBLIC_ROOT_DOMAIN}`
		},
		schedule,
		openStatus,
		products: publicProducts,
		deliveryMethods: getEnabledDeliveryMethods(business.settings),
		paymentMethods: getEnabledPaymentMethods(business.settings)
	};
};
