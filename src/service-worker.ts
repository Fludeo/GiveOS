/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';

const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE_NAME = `giveos-cache-${version}`;
const ASSETS = [...immutable, ...assets];

sw.addEventListener('install', (event) => {
	async function addFilesToCache() {
		const cache = await caches.open(CACHE_NAME);
		await Promise.allSettled(ASSETS.map((asset) => cache.add(asset)));
	}

	event.waitUntil(addFilesToCache().then(() => sw.skipWaiting()));
});

sw.addEventListener('activate', (event) => {
	async function deleteOldCaches() {
		for (const key of await caches.keys()) {
			if (key !== CACHE_NAME) {
				await caches.delete(key);
			}
		}
	}

	event.waitUntil(deleteOldCaches().then(() => sw.clients.claim()));
});

sw.addEventListener('fetch', (event) => {
	// No interceptar métodos POST/PUT/DELETE (Form Actions de SvelteKit, login, mutaciones)
	if (event.request.method !== 'GET') return;

	const url = new URL(event.request.url);

	// Solo manejar peticiones del mismo origen con protocolo http/https
	if (url.origin !== sw.location.origin || !url.protocol.startsWith('http')) return;

	// Evitar cachear rutas de autenticación, APIs dinámicas / SSE, o health-check
	if (
		url.pathname.startsWith('/api/') ||
		url.pathname.startsWith('/login') ||
		url.pathname.startsWith('/register') ||
		url.pathname.startsWith('/health-check') ||
		url.pathname === '/manifest.webmanifest'
	) {
		return;
	}

	async function respond(): Promise<Response> {
		const cache = await caches.open(CACHE_NAME);

		// 1. Assets compilados y archivos estáticos: Estrategia Cache-First
		if (ASSETS.includes(url.pathname)) {
			const cachedAsset = await cache.match(url.pathname);
			if (cachedAsset) {
				return cachedAsset;
			}
		}

		// 2. Páginas y datos SSR: Estrategia Network-First (datos frescos siempre que haya red)
		try {
			const response = await fetch(event.request);

			if (response instanceof Response && response.status === 200 && response.type === 'basic') {
				cache.put(event.request, response.clone());
			}

			return response;
		} catch (err) {
			const cachedResponse = await cache.match(event.request);
			if (cachedResponse) {
				return cachedResponse;
			}
			throw err;
		}
	}

	event.respondWith(respond());
});

// ==========================================
// Web Push Notifications + App Badging API
// ==========================================

interface PushEventPayload {
	title?: string;
	body?: string;
	url?: string;
	tag?: string;
	icon?: string;
	badge?: string;
	badgeCount?: number;
}

sw.addEventListener('push', (event) => {
	let data: PushEventPayload = {};
	try {
		data = event.data ? (event.data.json() as PushEventPayload) : {};
	} catch {
		const text = event.data?.text();
		if (text) {
			data = { title: 'GiveOS', body: text };
		}
	}

	const title = data.title || 'GiveOS';
	const options: NotificationOptions = {
		body: data.body || 'Tenés una nueva actualización en tu negocio.',
		icon: data.icon || '/icon-192.png',
		badge: data.badge || '/icon-192.png',
		tag: data.tag || 'giveos-notification',
		data: {
			url: data.url || '/orders'
		}
	};

	const tasks: Promise<unknown>[] = [sw.registration.showNotification(title, options)];

	// Actualizar el contador numérico en el ícono de la app instalada (iOS PWA / Desktop / Android compatible)
	if (typeof data.badgeCount === 'number' && 'setAppBadge' in sw.navigator) {
		const nav = sw.navigator as Navigator & {
			setAppBadge?: (count?: number) => Promise<void>;
			clearAppBadge?: () => Promise<void>;
		};
		if (data.badgeCount > 0 && nav.setAppBadge) {
			tasks.push(nav.setAppBadge(data.badgeCount).catch(() => {}));
		} else if (data.badgeCount <= 0 && nav.clearAppBadge) {
			tasks.push(nav.clearAppBadge().catch(() => {}));
		}
	}

	event.waitUntil(Promise.all(tasks));
});

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const targetUrl =
		(event.notification.data as { url?: string } | undefined)?.url || '/orders';

	event.waitUntil(
		(async () => {
			const absoluteTarget = new URL(targetUrl, sw.location.origin).href;
			const windowClients = await sw.clients.matchAll({
				type: 'window',
				includeUncontrolled: true
			});

			// Si ya hay una ventana abierta de GiveOS, enfocarla y navegar a la URL de la notificación
			for (const client of windowClients) {
				if (client.url.startsWith(sw.location.origin) && 'focus' in client) {
					await client.focus();
					if ('navigate' in client && client.url !== absoluteTarget) {
						await client.navigate(absoluteTarget).catch(() => {});
					}
					return;
				}
			}

			// Si no había ventana abierta, abrir una nueva
			if (sw.clients.openWindow) {
				await sw.clients.openWindow(absoluteTarget);
			}
		})()
	);
});
