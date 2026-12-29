import type { OrderWithItems } from '#lib/features/orders/domain/order.entity';
import {
	hasOrderPendingBalance,
	isOrderReadyToDeliver
} from '#lib/features/orders/domain/order.entity';
import type { ActionMenuItem } from '#lib/components/ui/action-menu';
import Check from '@lucide/svelte/icons/check';
import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
import PackageCheck from '@lucide/svelte/icons/package-check';
import DollarSign from '@lucide/svelte/icons/dollar-sign';
import Eye from '@lucide/svelte/icons/eye';
import MessageSquare from '@lucide/svelte/icons/message-square';
import X from '@lucide/svelte/icons/x';
import {
	normalizeCustomerPhone,
	phonesMatchCustomer
} from '#lib/features/customers/domain/customer.entity';
import { formatCurrency } from '../utils';

export type SimpleFilter = 'active' | 'unconfirmed' | 'production' | 'ready' | 'unpaid' | 'history';

export const VALID_FILTERS: readonly SimpleFilter[] = [
	'active',
	'unconfirmed',
	'production',
	'ready',
	'unpaid',
	'history'
];

export interface OrderActionHandlers {
	onViewOrder: (order: OrderWithItems) => void;
	onPayOrder: (order: OrderWithItems) => void;
	onDeliverOrder: (order: OrderWithItems) => void;
	onCancelOrder: (order: OrderWithItems) => void;
	onConfirmOrder: (order: OrderWithItems) => void;
	onProduceOrders?: (orders: OrderWithItems[], periodLabel: string) => void;
}

export function isInProduction(order: OrderWithItems): boolean {
	return order.status === 'pending' && !isOrderReadyToDeliver(order);
}

export function isActiveOrder(order: OrderWithItems): boolean {
	return order.status === 'unconfirmed' || order.status === 'pending';
}

export function getRemainingBalance(order: OrderWithItems): number {
	return Math.max(0, Number((order.totalAmount - order.paidAmount).toFixed(2)));
}

export function buildOrderActions(
	order: OrderWithItems,
	handlers: OrderActionHandlers
): ActionMenuItem[] {
	const ready = isOrderReadyToDeliver(order);
	const inProd = isInProduction(order);
	const balance = getRemainingBalance(order);
	const hasBalance = hasOrderPendingBalance(order);
	const items: ActionMenuItem[] = [];

	if (order.status === 'unconfirmed') {
		items.push({
			label: 'Confirmar pedido',
			icon: Check,
			variant: 'primary',
			onclick: () => handlers.onConfirmOrder(order)
		});
	} else if (inProd && handlers.onProduceOrders) {
		items.push({
			label: 'Marcar listo',
			icon: CheckCircle2,
			variant: 'primary',
			onclick: () => handlers.onProduceOrders!([order], order.orderNumber)
		});
	} else if (ready || inProd) {
		items.push({
			label: hasBalance ? 'Cobrar y entregar' : 'Entregar',
			icon: PackageCheck,
			variant: 'primary',
			onclick: () => handlers.onDeliverOrder(order)
		});
	} else if (order.status === 'completed' && hasBalance) {
		items.push({
			label: `Cobrar saldo (${formatCurrency(balance)})`,
			icon: DollarSign,
			variant: 'warning',
			onclick: () => handlers.onPayOrder(order)
		});
	}

	if (inProd && handlers.onProduceOrders) {
		items.push({
			label: 'Entregar directo',
			icon: PackageCheck,
			title: 'Entregar sin paso intermedio',
			onclick: () => handlers.onDeliverOrder(order)
		});
	}

	if (hasBalance && order.status !== 'completed' && order.status !== 'cancelled') {
		items.push({
			label: `Registrar cobro (${formatCurrency(balance)})`,
			icon: DollarSign,
			variant: 'warning',
			onclick: () => handlers.onPayOrder(order)
		});
	}

	items.push({
		label: 'Ver detalle',
		icon: Eye,
		separatorBefore: items.length > 0,
		onclick: () => handlers.onViewOrder(order)
	});

	if (order.transactionId) {
		items.push({
			label: 'Ver chat',
			icon: MessageSquare,
			href: `/messages?chat=${encodeURIComponent(order.transactionId)}`
		});
	}

	if (order.status === 'unconfirmed' || order.status === 'pending') {
		items.push({
			label: 'Cancelar orden',
			icon: X,
			variant: 'destructive',
			separatorBefore: true,
			onclick: () => handlers.onCancelOrder(order)
		});
	}

	return items;
}

function normalizeSearchText(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.trim();
}

export function filterAndSortOrders(params: {
	orders: OrderWithItems[];
	activeFilter: SimpleFilter;
	searchQuery: string;
	includeCancelledInHistory: boolean;
}): OrderWithItems[] {
	const { orders, activeFilter, searchQuery, includeCancelledInHistory } = params;

	const list = orders.filter((order) => {
		switch (activeFilter) {
			case 'active':
				if (!isActiveOrder(order)) return false;
				break;
			case 'unconfirmed':
				if (order.status !== 'unconfirmed') return false;
				break;
			case 'production':
				if (!isInProduction(order)) return false;
				break;
			case 'ready':
				if (!isOrderReadyToDeliver(order)) return false;
				break;
			case 'unpaid':
				if (!hasOrderPendingBalance(order)) return false;
				break;
			case 'history':
				if (order.status !== 'completed' && order.status !== 'cancelled') return false;
				if (!includeCancelledInHistory && order.status === 'cancelled') return false;
				break;
		}

		if (searchQuery.trim()) {
			const q = normalizeSearchText(searchQuery);
			const qDigits = normalizeCustomerPhone(searchQuery);
			const qLetters = q.replace(/[^a-z\s]+/g, ' ').replace(/\s+/g, ' ').trim();

			const matchHeader =
				normalizeSearchText(order.orderNumber).includes(q) ||
				normalizeSearchText(order.customerName).includes(q) ||
				normalizeSearchText(order.notes ?? '').includes(q);
			const matchItems = order.items.some((i) => normalizeSearchText(i.productName).includes(q));

			const phoneNorm = normalizeCustomerPhone(order.customerPhone);
			const txNorm = normalizeCustomerPhone(order.transactionId);
			const matchPhone =
				qDigits.length >= 2 &&
				(phoneNorm.includes(qDigits) ||
					txNorm.includes(qDigits) ||
					(qDigits.length >= 7 &&
						(phonesMatchCustomer(order.customerPhone, qDigits) ||
							phonesMatchCustomer(order.transactionId, qDigits))));

			if (qLetters && qDigits.length >= 2) {
				return (
					matchHeader ||
					matchItems ||
					(normalizeSearchText(order.customerName).includes(qLetters) && matchPhone)
				);
			}

			return matchHeader || matchItems || matchPhone;
		}
		return true;
	});

	return [...list].sort((a, b) => {
		if (activeFilter === 'history') {
			return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
		}
		const tA = a.deliveryDate ? new Date(a.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER;
		const tB = b.deliveryDate ? new Date(b.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER;
		if (tA !== tB) return tA - tB;
		return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
	});
}
