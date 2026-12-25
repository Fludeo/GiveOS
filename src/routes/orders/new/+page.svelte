<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { superForm } from 'sveltekit-superforms';
	import type { PageProps } from './$types';
	import {
		calculateEffectiveUnitPrice,
		getProductAvailableStock,
		hasProductStockTracking,
		type PaymentStatus
	} from '#lib/features/orders/domain/order.entity';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Repeat from '@lucide/svelte/icons/repeat';
	import Tag from '@lucide/svelte/icons/tag';
	import X from '@lucide/svelte/icons/x';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import { toast } from '#lib/components/ui/toast';
	import { draftOrderStore } from '#lib/features/orders/ui/draft-order.svelte';
	import { formatCurrency, type DraftOrderLine } from '../_components/utils';
	import PosCatalog from './_components/pos-catalog.svelte';
	import PosItemConfig from './_components/pos-item-config.svelte';
	import PosCart from './_components/pos-cart.svelte';

	let { data }: PageProps = $props();

	interface ProductAvailabilityInfo {
		shelfStock: number;
		maxProducibleNow: number;
		hasImmediateComponent: boolean;
		atpWarningMaterials: string[];
	}

	const newOrderPageData = $derived(
		data as typeof data & {
			productAvailabilityMap?: Record<string, ProductAvailabilityInfo>;
		}
	);
	const baseProductAvailabilityMap = $derived<Record<string, ProductAvailabilityInfo>>(
		newOrderPageData.productAvailabilityMap ?? {}
	);

	let stayInPos = $state(
		typeof window !== 'undefined' && window.localStorage.getItem('giveos_pos_stay') === '1'
	);

	function toggleStayInPos() {
		stayInPos = !stayInPos;
		if (typeof window !== 'undefined') {
			window.localStorage.setItem('giveos_pos_stay', stayInPos ? '1' : '0');
		}
	}

	function resetTerminalForNextSale() {
		draftLines = [];
		draftCustomerId = null;
		draftCustomerName = 'Cliente Mostrador';
		draftCustomerPhone = '';
		draftPaidAmount = 0;
		draftPaymentStatus = 'paid';
		draftDeliveryDate = '';
		draftNotes = '';
		draftTransactionId = '';
		draftCreateAsUnconfirmed = false;
		isMobileCartOpen = false;
		configuringProductId = null;
		draftOrderStore.clear();
	}

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, delayed, message } = superForm(data.form, {
		dataType: 'json',
		taintedMessage: null,
		onResult: async ({ result }) => {
			if (result.type === 'redirect') {
				draftOrderStore.clear();
			} else if (result.type === 'success') {
				const orderNumber = (result.data as { createdOrderNumber?: string } | undefined)?.createdOrderNumber;
				if (orderNumber) {
					resetTerminalForNextSale();
					toast.success(`Orden ${orderNumber} registrada`, 'Terminal lista para la siguiente venta.');
					await invalidateAll();
				}
			}
		}
	});

	let configuringProductId = $state<string | null>(null);
	let shortcutOverrides = $state<Record<string, boolean>>({});

	let draftLines = $state<DraftOrderLine[]>([]);
	let draftCustomerId = $state<string | null>(null);
	let draftCustomerName = $state('Cliente Mostrador');
	let draftCustomerPhone = $state('');
	let draftPaymentStatus = $state<PaymentStatus>('paid');
	let draftPaidAmount = $state(0);
	let draftDeliveryDate = $state('');
	let draftNotes = $state('');
	let draftTransactionId = $state('');
	let draftCreateAsUnconfirmed = $state(false);
	let isMobileCartOpen = $state(false);
	let isLoadedFromStorage = $state(false);

	$effect(() => {
		const bizId = data.activeBusiness?.id;
		if (bizId) {
			untrack(() => {
				draftOrderStore.init(bizId);
				if (!isLoadedFromStorage) {
					draftLines = [...draftOrderStore.lines];
					draftCustomerId = draftOrderStore.customerId;
					draftCustomerName = draftOrderStore.customerName;
					draftCustomerPhone = draftOrderStore.customerPhone;
					draftPaymentStatus = draftOrderStore.paymentStatus;
					draftPaidAmount = draftOrderStore.paidAmount;
					draftDeliveryDate = draftOrderStore.deliveryDate;
					draftNotes = draftOrderStore.notes;
					draftTransactionId = draftOrderStore.transactionId;
					draftCreateAsUnconfirmed = draftOrderStore.createAsUnconfirmed;
					isLoadedFromStorage = true;
				}
			});
		}
	});

	$effect(() => {
		if (isLoadedFromStorage && data.activeBusiness?.id) {
			const lines = draftLines;
			const customerId = draftCustomerId;
			const customerName = draftCustomerName;
			const customerPhone = draftCustomerPhone;
			const paymentStatus = draftPaymentStatus;
			const paidAmount = draftPaidAmount;
			const deliveryDate = draftDeliveryDate;
			const notes = draftNotes;
			const transactionId = draftTransactionId;
			const createAsUnconfirmed = draftCreateAsUnconfirmed;

			untrack(() => {
				draftOrderStore.updateFromTerminal({
					lines,
					customerId,
					customerName,
					customerPhone,
					paymentStatus,
					paidAmount,
					deliveryDate,
					notes,
					transactionId,
					createAsUnconfirmed
				});
			});
		}
	});

	// Sincronizar el estado del terminal con el form de superforms
	$effect(() => {
		$form.businessId = data.activeBusiness.id;
		$form.customerId = draftCustomerId;
		$form.customerName = draftCustomerName;
		$form.customerPhone = draftCustomerPhone || null;
		$form.paymentStatus = draftPaymentStatus;
		$form.paidAmount = draftPaidAmount;
		$form.deliveryDate = draftDeliveryDate || null;
		$form.notes = draftNotes || null;
		$form.transactionId = draftTransactionId || null;
		$form.status = draftCreateAsUnconfirmed ? 'unconfirmed' : null;
		$form.lines = draftLines.map((l) => ({
			salesProductId: l.salesProductId,
			quantity: l.quantity,
			unitPrice: l.unitPrice,
			notes: l.notes || null,
			fulfillmentType: l.fulfillmentType,
			deliveryDate: l.deliveryDate || null,
			configuration: l.configuration ?? null
		}));
		if (draftLines.length > 0 && $errors.lines) {
			$errors.lines = undefined;
		}
	});

	const draftTotalAmount = $derived(
		draftLines.reduce((sum, l) => sum + (l.quantity > 0 ? l.quantity : 0) * (l.unitPrice >= 0 ? l.unitPrice : 0), 0)
	);

	// Mapa de stock reservado por componente (itemId) según las líneas de VENTA INMEDIATA en el carrito
	const reservedItemStockInCart = $derived.by(() => {
		const reserved: Record<string, number> = {};
		const byId = new Map(data.salesProducts.map((p) => [p.id, p]));
		for (const line of draftLines) {
			if (line.fulfillmentType !== 'immediate' || line.quantity <= 0) continue;
			const prod = byId.get(line.salesProductId);
			if (!prod?.components) continue;
			for (const comp of prod.components) {
				if (comp.quantity <= 0 || !comp.itemId) continue;
				reserved[comp.itemId] = (reserved[comp.itemId] ?? 0) + comp.quantity * line.quantity;
			}
		}
		return reserved;
	});

	// Productos con stock disponible EN VIVO (descontando lo ya reservado en el carrito, incluso entre combos)
	const liveSalesProducts = $derived.by(() =>
		data.salesProducts.map((prod) => ({
			...prod,
			isShortcut: shortcutOverrides[prod.id] ?? prod.isShortcut,
			components: prod.components.map((comp) => ({
				...comp,
				item: comp.item
					? {
							...comp.item,
							currentStock: Math.max(
								0,
								Number(((comp.item.currentStock ?? 0) - (reservedItemStockInCart[comp.itemId] ?? 0)).toFixed(4))
							)
						}
					: comp.item
			}))
		}))
	);

	const liveProductsById = $derived(new Map(liveSalesProducts.map((p) => [p.id, p])));

	// Cantidad ya agregada al carrito por producto en modalidad inmediata
	const immediateQtyInCartByProduct = $derived.by(() => {
		const map: Record<string, number> = {};
		for (const line of draftLines) {
			if (line.fulfillmentType !== 'immediate' || line.quantity <= 0) continue;
			map[line.salesProductId] = Number(((map[line.salesProductId] ?? 0) + line.quantity).toFixed(4));
		}
		return map;
	});

	// Disponibilidad en vivo (descontando del mostrador y de la capacidad JIT lo ya cargado en carrito)
	const liveProductAvailabilityMap = $derived.by<Record<string, ProductAvailabilityInfo>>(() => {
		const map: Record<string, ProductAvailabilityInfo> = {};
		for (const prod of liveSalesProducts) {
			const base = baseProductAvailabilityMap[prod.id];
			const inCart = immediateQtyInCartByProduct[prod.id] ?? 0;
			if (base) {
				const remShelf = Math.max(0, Number((base.shelfStock - inCart).toFixed(4)));
				const jitUsed = Math.max(0, inCart - base.shelfStock);
				const remProducible = Math.max(0, Number((base.maxProducibleNow - jitUsed).toFixed(4)));
				map[prod.id] = {
					shelfStock: Math.floor(remShelf + 1e-9),
					maxProducibleNow: Math.floor(remProducible + 1e-9),
					hasImmediateComponent: base.hasImmediateComponent,
					atpWarningMaterials: base.atpWarningMaterials ?? []
				};
			} else {
				const fallbackShelf = Math.max(0, getProductAvailableStock(prod));
				map[prod.id] = {
					shelfStock: fallbackShelf,
					maxProducibleNow: 0,
					hasImmediateComponent: false,
					atpWarningMaterials: []
				};
			}
		}
		return map;
	});

	function getMaxImmediateQty(productId: string): number {
		const liveProd = liveProductsById.get(productId);
		if (!liveProd || !hasProductStockTracking(liveProd)) return Infinity;
		const avail = liveProductAvailabilityMap[productId];
		if (!avail) return getProductAvailableStock(liveProd);
		return avail.hasImmediateComponent
			? avail.maxProducibleNow
			: avail.shelfStock + avail.maxProducibleNow;
	}

	const configuringProduct = $derived(
		configuringProductId ? (liveProductsById.get(configuringProductId) ?? null) : null
	);
	const configuringProductAvailability = $derived(
		configuringProductId ? (liveProductAvailabilityMap[configuringProductId] ?? null) : null
	);

	let saleMode = $state<'immediate' | 'order'>('order');

	const cartQtyByProduct = $derived.by<Record<string, number>>(() => {
		const map: Record<string, number> = {};
		for (const line of draftLines) {
			if (line.quantity <= 0) continue;
			map[line.salesProductId] = Number(((map[line.salesProductId] ?? 0) + line.quantity).toFixed(2));
		}
		return map;
	});

	function handleQuickRemoveOne(product: (typeof data.salesProducts)[number]) {
		const idx = draftLines.findIndex(
			(l) => l.salesProductId === product.id && !l.notes && !l.configuration
		);
		const fallbackIdx = idx >= 0 ? idx : draftLines.findIndex((l) => l.salesProductId === product.id);
		if (fallbackIdx < 0) return;
		const line = draftLines[fallbackIdx];
		if (line.quantity <= 1) {
			handleRemoveLine(fallbackIdx);
		} else {
			handleChangeLineQuantity(fallbackIdx, -1);
		}
	}

	function handleChangeSaleMode(mode: 'immediate' | 'order') {
		saleMode = mode;
		if (mode === 'immediate') {
			const insufficientNames: string[] = [];
			draftLines = draftLines.map((l) => {
				if (l.fulfillmentType === 'immediate') return { ...l, deliveryDate: '' };
				const liveProd = liveProductsById.get(l.salesProductId);
				if (liveProd && hasProductStockTracking(liveProd)) {
					const maxImmediate = getMaxImmediateQty(l.salesProductId);
					if (l.quantity > maxImmediate) {
						insufficientNames.push(l.productName);
						return l;
					}
				}
				return {
					...l,
					fulfillmentType: 'immediate',
					deliveryDate: ''
				};
			});
			if (insufficientNames.length > 0) {
				saleMode = 'order';
				toast.info(
					'Stock insuficiente para venta inmediata',
					`Se mantienen por encargo: ${insufficientNames.join(', ')}.`
				);
			}
		}
	}

	function canToggleLineFulfillment(index: number): boolean {
		if (saleMode === 'immediate') return false;
		const line = draftLines[index];
		if (!line) return false;
		const prod = liveProductsById.get(line.salesProductId);
		return Boolean(prod && prod.components && prod.components.length > 0);
	}

	function handleToggleLineFulfillment(index: number) {
		if (!canToggleLineFulfillment(index)) return;
		const line = draftLines[index];
		if (!line) return;
		const nextType = line.fulfillmentType === 'immediate' ? 'preorder' : 'immediate';
		if (nextType === 'immediate') {
			const liveProduct = liveProductsById.get(line.salesProductId);
			if (liveProduct && hasProductStockTracking(liveProduct)) {
				const maxImmediate = getMaxImmediateQty(line.salesProductId);
				if (line.quantity > maxImmediate) {
					toast.info(
						'Stock insuficiente para pasar a Stock',
						`Disponible inmediato para "${line.productName}": ${maxImmediate} u.`
					);
					return;
				}
			}
		}
		draftLines = draftLines.map((l, idx) =>
			idx === index
				? {
						...l,
						fulfillmentType: nextType,
						deliveryDate: nextType === 'preorder' ? (l.deliveryDate || draftDeliveryDate || '') : ''
					}
				: l
		);
	}

	function handleSelectProduct(product: (typeof data.salesProducts)[number]) {
		configuringProductId = product.id;
	}

	function handleQuickAddOne(product: (typeof data.salesProducts)[number]) {
		const liveProduct = liveProductsById.get(product.id) ?? product;
		if ((liveProduct.optionGroups ?? []).some((g) => g.enabled !== false && g.required)) {
			configuringProductId = product.id;
			return;
		}
		const tracksStock = hasProductStockTracking(liveProduct);
		const hasInventoryComponents = Boolean(liveProduct.components && liveProduct.components.length > 0);
		const targetFulfillment: 'immediate' | 'preorder' =
			saleMode === 'immediate'
				? 'immediate'
				: hasInventoryComponents && liveProduct.defaultFulfillmentMode === 'jit'
					? 'preorder'
					: 'immediate';

		if (targetFulfillment === 'immediate') {
			const maxImmediate = getMaxImmediateQty(product.id);
			if (tracksStock && maxImmediate < 1) {
				toast.info(
					'Máximo inmediato alcanzado',
					`Ya cargaste todo el disponible inmediato de "${product.name}". Toca la tarjeta para agregarlo por encargo.`
				);
				return;
			}
		}

		const existingIndex = draftLines.findIndex(
			(l) => l.salesProductId === product.id && l.fulfillmentType === targetFulfillment && !l.notes
		);
		const nextQty = existingIndex >= 0 ? draftLines[existingIndex].quantity + 1 : 1;

		const priceCalc = calculateEffectiveUnitPrice(
			product.salePrice,
			nextQty,
			product.pricingTiers ?? []
		);

		if (existingIndex >= 0) {
			draftLines = draftLines.map((l, idx) =>
				idx === existingIndex ? { ...l, quantity: nextQty, unitPrice: priceCalc.unitPrice } : l
			);
		} else {
			draftLines = [
				...draftLines,
				{
					key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
					salesProductId: product.id,
					productName: product.name,
					productCode: product.code,
					isCombo: product.isCombo,
					quantity: 1,
					unitPrice: priceCalc.unitPrice,
					fulfillmentType: targetFulfillment,
					deliveryDate: targetFulfillment === 'preorder' ? (draftDeliveryDate || '') : '',
					notes: ''
				}
			];
		}

		toast.success(
			`+1 ${product.name}`,
			`${targetFulfillment === 'preorder' ? 'JIT · ' : ''}Total en orden: ${formatCurrency(draftLines.reduce((s, l) => s + l.quantity * l.unitPrice, 0))}`
		);
	}

	async function handleToggleShortcut(product: (typeof data.salesProducts)[number]) {
		const currentVal = shortcutOverrides[product.id] ?? product.isShortcut;
		shortcutOverrides = {
			...shortcutOverrides,
			[product.id]: !currentVal
		};
		const formEl = new FormData();
		formEl.set('productId', product.id);
		formEl.set('businessId', data.activeBusiness.id);
		try {
			await fetch('?/toggleShortcut', { method: 'POST', body: formEl });
		} catch (e) {
			console.error(e);
		}
	}

	function handleAddImmediate(line: Omit<DraftOrderLine, 'key'>) {
		const liveProduct = liveProductsById.get(line.salesProductId);
		if (liveProduct && hasProductStockTracking(liveProduct)) {
			const maxImmediate = getMaxImmediateQty(line.salesProductId);
			if (line.quantity > maxImmediate) {
				toast.info(
					'Disponible inmediato insuficiente',
					`Solo quedan ${maxImmediate} u. disponibles de "${line.productName}" para venta inmediata.`
				);
				return;
			}
		}

		const existingIndex = draftLines.findIndex(
			(l) =>
				l.salesProductId === line.salesProductId &&
				l.fulfillmentType === 'immediate' &&
				!l.notes &&
				!line.notes &&
				!l.configuration &&
				!line.configuration
		);

		if (existingIndex >= 0 && liveProduct) {
			const nextQty = Number((draftLines[existingIndex].quantity + line.quantity).toFixed(2));
			const priceCalc = calculateEffectiveUnitPrice(
				liveProduct.salePrice,
				nextQty,
				liveProduct.pricingTiers ?? []
			);
			draftLines = draftLines.map((l, idx) =>
				idx === existingIndex ? { ...l, quantity: nextQty, unitPrice: priceCalc.unitPrice } : l
			);
		} else {
			draftLines = [
				...draftLines,
				{
					...line,
					key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
				}
			];
		}
		configuringProductId = null;
	}

	function handleAddPreorder(line: Omit<DraftOrderLine, 'key'>) {
		if (line.deliveryDate && !draftDeliveryDate) {
			draftDeliveryDate = line.deliveryDate;
		}
		draftLines = [
			...draftLines,
			{
				...line,
				key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
			}
		];
		configuringProductId = null;
	}

	function canIncrementLine(index: number): boolean {
		const line = draftLines[index];
		if (!line) return false;
		if (line.fulfillmentType !== 'immediate') return true;
		const liveProduct = liveProductsById.get(line.salesProductId);
		if (!liveProduct || !hasProductStockTracking(liveProduct)) return true;
		return getMaxImmediateQty(line.salesProductId) >= 1;
	}

	function handleChangeLineQuantity(index: number, delta: number) {
		const line = draftLines[index];
		if (!line) return;

		const liveProduct = liveProductsById.get(line.salesProductId);
		if (delta > 0 && line.fulfillmentType === 'immediate' && liveProduct && hasProductStockTracking(liveProduct)) {
			const maxImmediate = getMaxImmediateQty(line.salesProductId);
			if (delta > maxImmediate) {
				toast.info(
					'Máximo inmediato alcanzado',
					`No hay más unidades disponibles de "${line.productName}" para venta inmediata. Puedes sumar más como encargo.`
				);
				return;
			}
		}

		const next = Math.max(1, Number((line.quantity + delta).toFixed(2)));
		const nextUnitPrice = liveProduct
			? calculateEffectiveUnitPrice(liveProduct.salePrice, next, liveProduct.pricingTiers ?? []).unitPrice
			: line.unitPrice;

		draftLines = draftLines.map((l, idx) =>
			idx === index ? { ...l, quantity: next, unitPrice: nextUnitPrice } : l
		);
	}

	function handleRemoveLine(index: number) {
		draftLines = draftLines.filter((_, idx) => idx !== index);
	}

	function handleClearOrder() {
		draftLines = [];
		draftCustomerName = 'Cliente Mostrador';
		draftPaidAmount = 0;
		draftPaymentStatus = 'paid';
		draftDeliveryDate = '';
		draftNotes = '';
		draftTransactionId = '';
		draftCreateAsUnconfirmed = false;
		draftOrderStore.clear();
		toast.info('Comanda vaciada', 'Se han eliminado todos los productos de la orden en borrador.');
	}
</script>

<svelte:head>
	<title>Terminal de Órdenes de Compra — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="orders"
	title="Nueva Orden"
	description="Registro rápido de ventas y pedidos por encargo"
	hideMobileDock={true}
>
	{#snippet headerActions()}
		<div class="flex items-center gap-1.5 sm:gap-2">
			<button
				type="button"
				onclick={toggleStayInPos}
				title="Al guardar una orden, limpia el carrito y te deja en la terminal para la siguiente venta"
				class="inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors cursor-pointer {stayInPos
					? 'border-primary/40 bg-primary/10 text-primary'
					: 'border-border bg-background text-muted-foreground hover:text-foreground'}"
			>
				<Repeat class="size-3.5 shrink-0" />
				<span class="hidden sm:inline">Seguir vendiendo</span>
				<span class="sm:hidden">Continuo</span>
				<span
					class="size-2 rounded-full {stayInPos ? 'bg-primary' : 'bg-muted-foreground/30'}"
				></span>
			</button>
			<Button variant="outline" size="sm" href="/orders" class="h-9 gap-1.5">
				<ArrowLeft class="size-4" />
				<span>Órdenes</span>
			</Button>
		</div>
	{/snippet}

	{#if data.salesProducts.length === 0}
		<div class="rounded-2xl border border-dashed border-border bg-card p-12 text-center">
			<Tag class="mx-auto size-12 text-muted-foreground/60" />
			<h3 class="mt-4 text-lg font-bold text-foreground">
				No hay Productos para Venta habilitados
			</h3>
			<p class="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
				Ve al Catálogo de Productos para asignar precios comerciales a tus productos terminados.
			</p>
			<Button href="/products" class="mt-6">
				Ir a Catálogo de Productos →
			</Button>
		</div>
	{:else}
		<!-- Layout Dividido de Pantalla Completa (Estilo POS / Terminal de Ventas) -->
		<div class="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
			<!-- COLUMNA IZQUIERDA: CATÁLOGO, ATAJOS Y ASISTENTE (7 cols) -->
			<div class="space-y-6 lg:col-span-7 pb-24 lg:pb-0">
				{#if configuringProduct}
					<PosItemConfig
						product={configuringProduct}
						availability={configuringProductAvailability}
						defaultDeliveryDate={draftDeliveryDate}
						onAddImmediate={handleAddImmediate}
						onAddPreorder={handleAddPreorder}
						onCancel={() => (configuringProductId = null)}
					/>
				{:else}
					<PosCatalog
						salesProducts={liveSalesProducts}
						productAvailabilityMap={liveProductAvailabilityMap}
						{cartQtyByProduct}
						onSelectProduct={handleSelectProduct}
						onQuickAddOne={handleQuickAddOne}
						onQuickRemoveOne={handleQuickRemoveOne}
						onToggleShortcut={handleToggleShortcut}
					/>
				{/if}
			</div>

			<!-- COLUMNA DERECHA: COMANDERO / CARRITO EN VIVO (5 cols Desktop) -->
			<div class="hidden lg:block lg:col-span-5">
				{#if $message}
					<div class="mb-4 flex items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive">
						<AlertTriangle class="size-4 shrink-0" />
						<p class="text-xs font-semibold">{$message}</p>
					</div>
				{/if}

				{#if $errors.lines?._errors && draftLines.length === 0}
					<div class="mb-4 flex items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive">
						<AlertTriangle class="size-4 shrink-0" />
						<p class="text-xs font-semibold">{$errors.lines._errors[0]}</p>
					</div>
				{/if}

				<form
					method="POST"
					action={stayInPos ? '?/createOrder&stay=1' : '?/createOrder'}
					use:enhance
					class="sticky top-6 rounded-2xl border border-border bg-card p-6 shadow-lg space-y-5"
				>
					<PosCart
						activeBusinessId={data.activeBusiness.id}
						bind:draftLines
						bind:draftCustomerId
						bind:draftCustomerName
						bind:draftCustomerPhone
						bind:draftPaymentStatus
						bind:draftPaidAmount
						bind:draftDeliveryDate
						bind:draftNotes
						bind:draftTransactionId
						bind:draftCreateAsUnconfirmed
						isSubmitting={$delayed}
						isMobileDrawer={false}
						{saleMode}
						onChangeSaleMode={handleChangeSaleMode}
						{canToggleLineFulfillment}
						onToggleLineFulfillment={handleToggleLineFulfillment}
						{canIncrementLine}
						onChangeLineQuantity={handleChangeLineQuantity}
						onRemoveLine={handleRemoveLine}
						onClearCart={handleClearOrder}
					/>
				</form>
			</div>

			<!-- Versión Mobile: Barra Inferior Fija de Carrito (sin colisión con Dock) -->
			{#if draftLines.length > 0}
				<div
					class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md shadow-[0_-6px_24px_-6px_rgba(0,0,0,0.15)] lg:hidden"
				>
					<button
						type="button"
						onclick={() => (isMobileCartOpen = true)}
						class="flex w-full items-center justify-between rounded-2xl bg-primary p-3.5 text-primary-foreground shadow-md transition-all active:scale-[0.98] cursor-pointer"
					>
						<div class="flex items-center gap-3">
							<div class="relative flex size-10 items-center justify-center rounded-xl bg-white/20">
								<ShoppingCart class="size-5" />
								<span class="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-destructive text-[11px] font-bold text-white shadow-xs">
									{draftLines.reduce((s, l) => s + l.quantity, 0)}
								</span>
							</div>
							<div class="text-left">
								<p class="text-[11px] font-medium text-primary-foreground/85">
									{draftLines.length} {draftLines.length === 1 ? 'producto' : 'productos'} en la orden
								</p>
								<p class="font-mono text-base font-bold leading-none">{formatCurrency(draftTotalAmount)}</p>
							</div>
						</div>
						<div class="flex items-center gap-1.5 font-bold text-xs bg-white/20 px-3 py-2 rounded-xl">
							<span>Ver Orden</span>
							<ChevronUp class="size-4" />
						</div>
					</button>
				</div>
			{/if}

			<!-- Versión Mobile: Drawer / Modal Deslizable de la Comanda -->
			{#if isMobileCartOpen}
				<div class="fixed inset-0 z-50 flex flex-col justify-end lg:hidden">
					<!-- Backdrop -->
					<button
						type="button"
						class="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity cursor-default"
						onclick={() => (isMobileCartOpen = false)}
						aria-label="Cerrar carrito"
					></button>

					<!-- Panel Drawer -->
					<div class="relative z-10 max-h-[92dvh] flex flex-col rounded-t-3xl border-t border-border bg-card px-5 pt-5 pb-0 shadow-2xl overflow-hidden">
						<div class="flex items-center justify-between pb-3 border-b border-border">
							<div class="flex items-center gap-2">
								<ShoppingCart class="size-5 text-primary" />
								<h3 class="text-base font-bold text-foreground">Orden de Compra</h3>
								<div class="flex items-center gap-1.5">
									<span class="rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-bold text-primary">
										{draftLines.length} {draftLines.length === 1 ? 'producto' : 'productos'}
									</span>
									{#if draftLines.length > 0}
										<button
											type="button"
											onclick={handleClearOrder}
											class="inline-flex items-center gap-1 rounded-lg border border-destructive/20 bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive hover:bg-destructive hover:text-white transition-all cursor-pointer active:scale-95"
											title="Vaciar comanda completa"
										>
											<Trash2 class="size-3" />
											<span>Vaciar</span>
										</button>
									{/if}
								</div>
							</div>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								class="size-8 cursor-pointer"
								onclick={() => (isMobileCartOpen = false)}
							>
								<X class="size-5" />
							</Button>
						</div>

						{#if $message}
							<div class="mt-3 flex items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-destructive">
								<AlertTriangle class="size-4 shrink-0" />
								<p class="text-xs font-semibold">{$message}</p>
							</div>
						{/if}

						<form
							method="POST"
							action={stayInPos ? '?/createOrder&stay=1' : '?/createOrder'}
							use:enhance
							class="overflow-y-auto space-y-5 pt-3"
						>
							<PosCart
								activeBusinessId={data.activeBusiness.id}
								bind:draftLines
								bind:draftCustomerId
								bind:draftCustomerName
								bind:draftCustomerPhone
								bind:draftPaymentStatus
								bind:draftPaidAmount
								bind:draftDeliveryDate
								bind:draftNotes
								bind:draftTransactionId
								bind:draftCreateAsUnconfirmed
								isSubmitting={$delayed}
								isMobileDrawer={true}
								{saleMode}
								onChangeSaleMode={handleChangeSaleMode}
								{canToggleLineFulfillment}
								onToggleLineFulfillment={handleToggleLineFulfillment}
								{canIncrementLine}
								onChangeLineQuantity={handleChangeLineQuantity}
								onRemoveLine={handleRemoveLine}
								onClearCart={handleClearOrder}
							/>
						</form>
					</div>
				</div>
			{/if}
		</div>
	{/if}
</AppShell>
