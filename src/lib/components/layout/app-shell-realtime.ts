import { toast } from '#lib/components/ui/toast';

export interface UnattendedAlertItem {
	phone: string;
	topicId: string;
}

export function normalizeAlertPhone(phone: string): string {
	return String(phone || '').replace(/\D/g, '') || String(phone || '').trim();
}

export function upsertOrRemoveAlert(
	current: UnattendedAlertItem[],
	phone: string,
	topicId?: string | null,
	acknowledged?: boolean
): UnattendedAlertItem[] {
	const normPhone = normalizeAlertPhone(phone);
	if (!normPhone) return current;
	const filtered = current.filter((a) => normalizeAlertPhone(a.phone) !== normPhone);
	if (topicId && !acknowledged) {
		return [{ phone: String(phone), topicId: String(topicId) }, ...filtered];
	}
	return filtered;
}

export function playHighPriorityAlertChime(): void {
	try {
		const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
		if (!AudioCtx) return;
		const ctx = new AudioCtx();
		[660, 880].forEach((freq, idx) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'sine';
			osc.frequency.value = freq;
			gain.gain.value = 0.08;
			osc.connect(gain);
			gain.connect(ctx.destination);
			const start = ctx.currentTime + idx * 0.14;
			osc.start(start);
			osc.stop(start + 0.12);
		});
	} catch (_) {}
}

export function subscribeAppShellAlerts(
	businessId: string,
	callbacks: {
		onUnconfirmedSnapshot: (alerts?: UnattendedAlertItem[], businessCount?: number) => void;
		onAlertUpdated: (phone: string, topicId?: string | null, acknowledged?: boolean) => void;
		onCustomNotification: (phone: string, topicId?: string | null) => void;
	}
): () => void {
	const es = new EventSource(`/api/realtime?business=${businessId}`);

	es.addEventListener('whatsapp:unconfirmed_count', (e) => {
		try {
			const payload = JSON.parse(e.data);
			callbacks.onUnconfirmedSnapshot(
				Array.isArray(payload.unattendedAlerts) ? payload.unattendedAlerts : undefined,
				typeof payload.businessCount === 'number' ? Math.max(0, payload.businessCount) : undefined
			);
		} catch (_) {}
	});

	es.addEventListener('whatsapp:alert_updated', (e) => {
		try {
			const payload = JSON.parse(e.data);
			callbacks.onAlertUpdated(payload.phone, payload.topicId, Boolean(payload.acknowledgedAt));
		} catch (_) {}
	});

	es.addEventListener('whatsapp:custom_notification', (e) => {
		try {
			const payload = JSON.parse(e.data);
			callbacks.onCustomNotification(payload.phone, payload.topicId);
			const label = String(payload.senderName || payload.phone || 'Un cliente');
			const topicName = String(payload.topicName || 'Alerta');
			const message = String(payload.message || '');
			if (payload.priority === 'high') {
				playHighPriorityAlertChime();
				toast.warning(`${topicName} · ${label}`, message);
			} else {
				toast.info(`${topicName} · ${label}`, message);
			}
		} catch (_) {}
	});

	return () => {
		es.close();
	};
}
