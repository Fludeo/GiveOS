import { getDb } from '#lib/server/db';
import { businesses } from '#lib/server/db/schema';
import type { BusinessSettings } from '#lib/features/businesses/domain/business.entity';
import type { EntitlementService } from './entitlement.service';

export interface ChannelDisconnector {
	disconnect(businessId: string): Promise<void>;
}

export interface ExpiredChannelsCleanupResult {
	checked: number;
	disconnected: number;
	errors: number;
}

/**
 * Revisa negocios con canal Zernio conectado cuyo plan efectivo ya no incluye
 * canales de mensajería (`maxMessagingChannels === 0`, por ejemplo al vencer
 * el período de gracia y caer a Plan Free) y los desconecta para evitar cargos
 * diarios innecesarios en Zernio.
 */
export async function cleanupExpiredMessagingChannels(deps: {
	entitlementService: Pick<EntitlementService, 'getEntitlementsForBusiness'>;
	channelDisconnector: ChannelDisconnector;
	now?: Date;
}): Promise<ExpiredChannelsCleanupResult> {
	const db = getDb();
	const rows = await db
		.select({
			id: businesses.id,
			name: businesses.name,
			settings: businesses.settings
		})
		.from(businesses);

	const connectedBusinesses = rows.filter((row) => {
		const settings = row.settings as BusinessSettings | null | undefined;
		return Boolean(settings?.integrations?.whatsapp?.zernioAccountId);
	});

	let disconnected = 0;
	let errors = 0;
	const now = deps.now ?? new Date();

	for (const biz of connectedBusinesses) {
		try {
			const entitlements = await deps.entitlementService.getEntitlementsForBusiness(biz.id, now);
			if (!entitlements) continue;

			const maxChannels = entitlements.features.maxMessagingChannels;
			if (maxChannels !== null && maxChannels <= 0) {
				await deps.channelDisconnector.disconnect(biz.id);
				disconnected++;
				console.info(
					`[expired-channels-cleanup] Canal Zernio desconectado por plan vencido: business=${biz.id} (${biz.name}), plan=${entitlements.plan.code}`
				);
			}
		} catch (err) {
			errors++;
			console.error(
				`[expired-channels-cleanup] Error desconectando canal para business=${biz.id}:`,
				err
			);
		}
	}

	return {
		checked: connectedBusinesses.length,
		disconnected,
		errors
	};
}
