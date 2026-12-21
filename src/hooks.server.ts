import type { RequestEvent } from '@sveltejs/kit';
import { building } from '$app/env';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import { getServices } from '#lib/server/container';
import { getDb } from '#lib/server/db';
import { runMigrations } from '#lib/server/db/migrate';
import { ensureSuperAdminAccount } from '#lib/server/superadmin';
import { ensureDefaultSubscriptionCatalogAndAccounts } from '#lib/features/subscriptions/infrastructure/subscription-seed';
import { startBackgroundWorkers } from '#lib/server/workers';
import { extractStorefrontSubdomain } from '#lib/utils/tenant-host';

export const init = async () => {
	if (!building) {
		await runMigrations();
		try {
			await ensureSuperAdminAccount(getDb());
		} catch (err) {
			console.error('[Hooks] Error inicializando cuenta superadmin:', err);
		}
		try {
			await ensureDefaultSubscriptionCatalogAndAccounts(getDb());
		} catch (err) {
			console.error('[Hooks] Error inicializando catálogo de suscripciones:', err);
		}
		try {
			await startBackgroundWorkers();
		} catch (err) {
			console.error('[Hooks] Error iniciando background workers (pg-boss/queue):', err);
		}
	}
};

export const handle = async ({
	event,
	resolve
}: {
	event: RequestEvent;
	resolve: (event: RequestEvent) => Promise<Response>;
}) => {
	if (building) {
		return resolve(event);
	}

	const storefrontSlug = extractStorefrontSubdomain(event.url.hostname);
	event.locals.storefrontSlug = storefrontSlug;

	// Las páginas públicas por subdominio no requieren sesión de BetterAuth
	if (storefrontSlug && !event.url.pathname.startsWith('/api/')) {
		event.locals.user = null;
		event.locals.session = null;
		return resolve(event);
	}

	const { authService, betterAuth } = getServices();
	const sessionData = await authService.getSession(event.request.headers);

	if (sessionData) {
		event.locals.user = sessionData.user;
		event.locals.session = sessionData.session;
	} else {
		event.locals.user = null;
		event.locals.session = null;
	}

	return svelteKitHandler({ event, resolve, auth: betterAuth, building });
};
