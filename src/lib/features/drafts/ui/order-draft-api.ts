import type {
	ChatOrderDraftItem,
	ChatOrderDraftSummary
} from '#lib/features/messaging/domain/chat.entity';

export async function updateOrderDraft(params: {
	businessId: string;
	draftId: string;
	contactId: string;
	channel: string;
	customerName: string;
	deliveryDate: string;
	notes: string;
	items: ChatOrderDraftItem[];
}): Promise<ChatOrderDraftSummary> {
	const res = await fetch('/api/integrations/whatsapp/draft/action', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			action: 'update',
			...params
		})
	});
	const result = await res.json();
	if (!res.ok || !result.success) {
		throw new Error(result.error || 'No se pudo guardar el borrador');
	}
	return result.draft;
}

export async function convertOrderDraft(params: {
	businessId: string;
	draftId: string;
	contactId: string;
	channel: string;
	customerName: string;
}): Promise<any> {
	const res = await fetch('/api/integrations/whatsapp/draft/action', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			action: 'convert',
			...params
		})
	});
	const result = await res.json();
	if (!res.ok || !result.success) {
		throw new Error(result.error || 'No se pudo convertir el borrador en pedido');
	}
	return result.order;
}

export async function discardOrderDraft(params: {
	businessId: string;
	draftId: string;
	contactId: string;
	channel: string;
}): Promise<void> {
	const res = await fetch('/api/integrations/whatsapp/draft/action', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			action: 'discard',
			...params
		})
	});
	const result = await res.json();
	if (!res.ok || !result.success) {
		throw new Error(result.error || 'No se pudo descartar el borrador');
	}
}
