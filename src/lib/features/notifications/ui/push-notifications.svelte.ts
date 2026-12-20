import { toast } from '#lib/components/ui/toast/toast.svelte';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
	const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
	const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
	const rawData = window.atob(base64);
	const buffer = new ArrayBuffer(rawData.length);
	const outputArray = new Uint8Array(buffer);
	for (let i = 0; i < rawData.length; ++i) {
		outputArray[i] = rawData.charCodeAt(i);
	}
	return outputArray;
}

export function syncAppIconBadge(count: number): void {
	if (typeof navigator === 'undefined') return;
	const nav = navigator as Navigator & {
		setAppBadge?: (count?: number) => Promise<void>;
		clearAppBadge?: () => Promise<void>;
	};
	if (count > 0 && typeof nav.setAppBadge === 'function') {
		nav.setAppBadge(count).catch(() => {});
	} else if (count <= 0 && typeof nav.clearAppBadge === 'function') {
		nav.clearAppBadge().catch(() => {});
	}
}

class PushNotificationsStore {
	supported = $state(false);
	configured = $state(false);
	loading = $state(true);
	busy = $state(false);
	testing = $state(false);
	permission = $state<NotificationPermission>('default');
	subscribed = $state(false);
	notifyOrders = $state(true);
	notifyMessages = $state(true);
	notifyOnlyPausedMessages = $state(false);
	topicPreferences = $state<Record<string, boolean>>({});
	deviceCount = $state(0);
	isIos = $state(false);
	isStandalone = $state(false);
	private publicKey: string | null = null;
	private currentEndpoint: string | null = null;

	get needsIosInstall(): boolean {
		return this.isIos && !this.isStandalone;
	}

	async init() {
		if (typeof window === 'undefined') return;
		this.loading = true;

		const ua = window.navigator.userAgent.toLowerCase();
		this.isIos = /iphone|ipad|ipod/.test(ua);
		this.isStandalone =
			window.matchMedia('(display-mode: standalone)').matches ||
			(window.navigator as Navigator & { standalone?: boolean }).standalone === true;

		this.supported =
			'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

		if ('Notification' in window) {
			this.permission = Notification.permission;
		}

		try {
			let endpoint: string | null = null;
			if (this.supported) {
				const reg = await navigator.serviceWorker.getRegistration();
				const existingSub = await reg?.pushManager.getSubscription();
				endpoint = existingSub?.endpoint ?? null;
			}
			this.currentEndpoint = endpoint;

			const params = new URLSearchParams();
			if (endpoint) params.set('endpoint', endpoint);

			const res = await fetch(`/api/push/status?${params.toString()}`);
			if (res.ok) {
				const data = (await res.json()) as {
					configured: boolean;
					publicKey: string | null;
					subscribed: boolean;
					notifyOrders: boolean;
					notifyMessages: boolean;
					notifyOnlyPausedMessages?: boolean;
					topicPreferences?: Record<string, boolean>;
					deviceCount: number;
					badgeCount: number;
				};
				this.configured = data.configured;
				this.publicKey = data.publicKey;
				this.subscribed = Boolean(endpoint && data.subscribed);
				this.notifyOrders = data.notifyOrders;
				this.notifyMessages = data.notifyMessages;
				this.notifyOnlyPausedMessages = data.notifyOnlyPausedMessages ?? false;
				this.topicPreferences = data.topicPreferences ?? {};
				this.deviceCount = data.deviceCount;
				syncAppIconBadge(data.badgeCount);
			}
		} catch (err) {
			console.error('[PushStore] Error inicializando estado push:', err);
		} finally {
			this.loading = false;
		}
	}

	async enable() {
		if (!this.supported || !this.publicKey) {
			toast.error(
				'No disponible',
				'Tu navegador o servidor todavía no tiene habilitadas las notificaciones push.'
			);
			return;
		}

		this.busy = true;
		try {
			const perm = await Notification.requestPermission();
			this.permission = perm;
			if (perm !== 'granted') {
				toast.info(
					'Permiso no otorgado',
					'Podés habilitar las notificaciones cuando quieras desde la configuración del navegador.'
				);
				return;
			}

			const reg = await navigator.serviceWorker.ready;
			let sub = await reg.pushManager.getSubscription();
			if (!sub) {
				sub = await reg.pushManager.subscribe({
					userVisibleOnly: true,
					applicationServerKey: urlBase64ToUint8Array(this.publicKey)
				});
			}

			const subJson = sub.toJSON();
			if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
				throw new Error('No se pudieron leer las claves de suscripción del navegador.');
			}

			const res = await fetch('/api/push/subscribe', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					endpoint: subJson.endpoint,
					keys: {
						p256dh: subJson.keys.p256dh,
						auth: subJson.keys.auth
					},
					notifyOrders: this.notifyOrders,
					notifyMessages: this.notifyMessages,
					notifyOnlyPausedMessages: this.notifyOnlyPausedMessages,
					topicPreferences: this.topicPreferences
				})
			});

			if (!res.ok) {
				const err = (await res.json().catch(() => ({}))) as { error?: string };
				throw new Error(err.error || 'No se pudo guardar la suscripción.');
			}

			this.currentEndpoint = subJson.endpoint;
			this.subscribed = true;
			await this.init();
			toast.success(
				'¡Notificaciones activadas!',
				'Este dispositivo recibirá alertas de órdenes por confirmar y mensajes.'
			);
		} catch (err) {
			toast.error(
				'No se pudieron activar',
				err instanceof Error ? err.message : 'Ocurrió un error al suscribir este dispositivo.'
			);
		} finally {
			this.busy = false;
		}
	}

	async disable() {
		this.busy = true;
		try {
			const reg = await navigator.serviceWorker.getRegistration();
			const sub = await reg?.pushManager.getSubscription();
			const endpoint = sub?.endpoint ?? this.currentEndpoint;

			if (sub) {
				await sub.unsubscribe().catch(() => {});
			}

			if (endpoint) {
				await fetch('/api/push/unsubscribe', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ endpoint })
				});
			}

			this.currentEndpoint = null;
			this.subscribed = false;
			await this.init();
			toast.info('Notificaciones desactivadas', 'Este dispositivo ya no recibirá alertas push.');
		} catch (err) {
			toast.error(
				'Error al desactivar',
				err instanceof Error ? err.message : 'Intentá de nuevo.'
			);
		} finally {
			this.busy = false;
		}
	}

	async togglePreference(field: 'notifyOrders' | 'notifyMessages' | 'notifyOnlyPausedMessages') {
		if (!this.currentEndpoint || !this.subscribed) return;

		const nextOrders = field === 'notifyOrders' ? !this.notifyOrders : this.notifyOrders;
		const nextMessages = field === 'notifyMessages' ? !this.notifyMessages : this.notifyMessages;
		const nextOnlyPaused =
			field === 'notifyOnlyPausedMessages'
				? !this.notifyOnlyPausedMessages
				: this.notifyOnlyPausedMessages;

		this.notifyOrders = nextOrders;
		this.notifyMessages = nextMessages;
		this.notifyOnlyPausedMessages = nextOnlyPaused;

		try {
			const res = await fetch('/api/push/preferences', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					endpoint: this.currentEndpoint,
					notifyOrders: nextOrders,
					notifyMessages: nextMessages,
					notifyOnlyPausedMessages: nextOnlyPaused
				})
			});
			if (!res.ok) {
				throw new Error('No se pudieron actualizar las preferencias.');
			}
		} catch (err) {
			// Revertir en caso de error
			await this.init();
			toast.error(
				'Error',
				err instanceof Error ? err.message : 'No se pudieron guardar tus preferencias.'
			);
		}
	}

	async toggleTopicPreference(topicId: string) {
		if (!this.currentEndpoint || !this.subscribed) return;
		const currentVal = this.topicPreferences[topicId] !== false;
		const nextPrefs = { ...this.topicPreferences, [topicId]: !currentVal };
		this.topicPreferences = nextPrefs;

		try {
			const res = await fetch('/api/push/preferences', {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					endpoint: this.currentEndpoint,
					topicPreferences: nextPrefs
				})
			});
			if (!res.ok) {
				throw new Error('No se pudieron actualizar las alertas personalizadas.');
			}
		} catch (err) {
			await this.init();
			toast.error(
				'Error',
				err instanceof Error ? err.message : 'No se pudieron guardar tus preferencias.'
			);
		}
	}

	async sendTest(businessId?: string | null) {
		this.testing = true;
		try {
			const res = await fetch('/api/push/test', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ businessId: businessId ?? null })
			});
			const data = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				sent?: number;
				error?: string;
			};
			if (!res.ok) {
				throw new Error(data.error || 'No se pudo enviar la notificación de prueba.');
			}
			toast.success(
				'Notificación enviada',
				`Se envió una alerta de prueba a ${data.sent ?? 1} dispositivo(s).`
			);
		} catch (err) {
			toast.error(
				'No se pudo enviar la prueba',
				err instanceof Error ? err.message : 'Verificá los permisos de notificaciones.'
			);
		} finally {
			this.testing = false;
		}
	}
}

export const pushStore = new PushNotificationsStore();
