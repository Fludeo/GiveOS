<script lang="ts">
	import { onMount } from 'svelte';
	import type { PageProps } from './$types';
	import {
		calculateEffectiveUnitPrice,
		type PriceTier
	} from '#lib/features/orders/domain/order.entity';
	import {
		PAYMENT_CONFIRMATION_LABELS,
		formatBankDetailsSummary,
		formatDeliveryCostLabel
	} from '#lib/features/businesses/domain/commerce-methods.entity';
	import { readUrlParam, syncUrlParams } from '#lib/utils/url-params';
	import Store from '@lucide/svelte/icons/store';
	import Clock from '@lucide/svelte/icons/clock';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import Share2 from '@lucide/svelte/icons/share-2';
	import Search from '@lucide/svelte/icons/search';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Check from '@lucide/svelte/icons/check';
	import Package from '@lucide/svelte/icons/package';
	import X from '@lucide/svelte/icons/x';
	import Plus from '@lucide/svelte/icons/plus';
	import Minus from '@lucide/svelte/icons/minus';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import ThemeToggle from '#lib/components/theme-toggle.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent } from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';

	let { data }: PageProps = $props();

	let searchQuery = $state<string>(readUrlParam('q') ?? '');
	let filterCombos = $state<'all' | 'combos'>(
		readUrlParam('filter') === 'combos' ? 'combos' : 'all'
	);
	let copied = $state(false);
	let showScheduleModal = $state(false);
	let showCartSheet = $state(false);
	let cartQuantities = $state<Record<string, number>>({});
	let cartHydrated = $state(false);
	let customerName = $state('');
	let selectedDeliveryMethodId = $state<string>('');
	let selectedPaymentMethodId = $state<string>('');
	let orderNote = $state('');
	let orderSentBanner = $state(false);

	const cartStorageKey = $derived(`giveos_store_cart_${data.store.slug}`);
	const customerNameStorageKey = 'giveos_store_customer_name';

	onMount(() => {
		try {
			const rawCart = localStorage.getItem(cartStorageKey);
			if (rawCart) {
				const parsed = JSON.parse(rawCart);
				if (parsed && typeof parsed === 'object') {
					const validIds = new Set(data.products.map((p) => p.id));
					const cleaned: Record<string, number> = {};
					for (const [id, qty] of Object.entries(parsed)) {
						const safeQty = Math.floor(Number(qty));
						if (validIds.has(id) && safeQty > 0) {
							cleaned[id] = safeQty;
						}
					}
					cartQuantities = cleaned;
				}
			}
			const savedName = localStorage.getItem(customerNameStorageKey);
			if (savedName) customerName = savedName;
		} catch {
			// Ignorar errores de almacenamiento (modo privado / cuota)
		} finally {
			cartHydrated = true;
		}
	});

	$effect(() => {
		if (!cartHydrated || typeof localStorage === 'undefined') return;
		try {
			if (Object.keys(cartQuantities).length === 0) {
				localStorage.removeItem(cartStorageKey);
			} else {
				localStorage.setItem(cartStorageKey, JSON.stringify(cartQuantities));
			}
		} catch {
			// Ignorar
		}
	});

	$effect(() => {
		if (!cartHydrated || typeof localStorage === 'undefined') return;
		try {
			const trimmed = customerName.trim();
			if (trimmed) {
				localStorage.setItem(customerNameStorageKey, trimmed);
			} else {
				localStorage.removeItem(customerNameStorageKey);
			}
		} catch {
			// Ignorar
		}
	});

	$effect(() => {
		syncUrlParams({
			q: searchQuery.trim() || null,
			filter: filterCombos !== 'all' ? filterCombos : null
		});
	});

	const currency = $derived(data.store.currencySymbol || '$');
	const whatsappDigits = $derived(data.store.whatsapp.replace(/\D/g, ''));
	const hasCombos = $derived(data.products.some((p) => p.isCombo));
	const selectedDeliveryMethod = $derived(
		data.deliveryMethods.find((m) => m.id === selectedDeliveryMethodId) ?? null
	);
	const selectedPaymentMethod = $derived(
		data.paymentMethods.find((m) => m.id === selectedPaymentMethodId) ?? null
	);

	function buildWhatsAppLink(message: string): string {
		if (!whatsappDigits) return '';
		return `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(message)}`;
	}

	const mainWhatsAppUrl = $derived(
		buildWhatsAppLink(
			`¡Hola ${data.store.name}! Te escribo desde tu página web para hacer una consulta.`
		)
	);

	function formatPrice(amount: number): string {
		const formatted = new Intl.NumberFormat('es-AR', {
			minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
			maximumFractionDigits: 2
		}).format(amount);
		return `${currency}${formatted}`;
	}

	function formatTierLabel(tier: PriceTier): string {
		if (tier.type === 'percentage') {
			return `${tier.minQuantity}+ u: ${tier.value}% OFF`;
		}
		return `${tier.minQuantity}+ u: ${formatPrice(tier.value)} c/u`;
	}

	function setCartQty(productId: string, nextQty: number) {
		const safeQty = Math.max(0, Math.floor(nextQty));
		orderSentBanner = false;
		if (safeQty === 0) {
			const next = { ...cartQuantities };
			delete next[productId];
			cartQuantities = next;
		} else {
			cartQuantities = {
				...cartQuantities,
				[productId]: safeQty
			};
		}
	}

	function clearCart() {
		cartQuantities = {};
		orderNote = '';
		selectedDeliveryMethodId = '';
		selectedPaymentMethodId = '';
		orderSentBanner = false;
		showCartSheet = false;
	}

	function handleWhatsAppOrderSent() {
		orderSentBanner = true;
		showCartSheet = false;
	}

	const cartItems = $derived.by(() => {
		const result: Array<{
			product: (typeof data.products)[number];
			quantity: number;
			unitPrice: number;
			subtotal: number;
			discountPct: number;
		}> = [];

		for (const product of data.products) {
			const qty = cartQuantities[product.id] ?? 0;
			if (qty <= 0) continue;
			const calc = calculateEffectiveUnitPrice(
				product.salePrice,
				qty,
				product.pricingTiers ?? []
			);
			result.push({
				product,
				quantity: qty,
				unitPrice: calc.unitPrice,
				subtotal: Number((calc.unitPrice * qty).toFixed(2)),
				discountPct: calc.discountPct
			});
		}

		return result;
	});

	const cartTotalUnits = $derived(cartItems.reduce((sum, item) => sum + item.quantity, 0));
	const cartTotalAmount = $derived(
		Number(cartItems.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2))
	);
	const deliveryFee = $derived(
		selectedDeliveryMethod?.costMode === 'fixed' &&
			typeof selectedDeliveryMethod.cost === 'number' &&
			selectedDeliveryMethod.cost > 0
			? selectedDeliveryMethod.cost
			: 0
	);
	const cartGrandTotal = $derived(Number((cartTotalAmount + deliveryFee).toFixed(2)));

	const cartWhatsAppUrl = $derived.by(() => {
		if (!whatsappDigits || cartItems.length === 0) return mainWhatsAppUrl;
		const lines = cartItems.map((item) => {
			const discountNote = item.discountPct > 0 ? ` (-${item.discountPct}%)` : '';
			return `• ${item.quantity}× ${item.product.name}${discountNote}: ${formatPrice(item.subtotal)}`;
		});
		const extraDetails: string[] = [];
		if (customerName.trim()) {
			extraDetails.push(`Nombre: ${customerName.trim()}`);
		}
		if (selectedDeliveryMethod) {
			const costNote =
				deliveryFee > 0
					? ` (+${formatPrice(deliveryFee)})`
					: selectedDeliveryMethod.costMode === 'to_coordinate'
						? ' (a coordinar)'
						: '';
			extraDetails.push(`Entrega: ${selectedDeliveryMethod.name}${costNote}`);
		}
		if (selectedPaymentMethod) {
			extraDetails.push(`Forma de pago: ${selectedPaymentMethod.name}`);
		}
		if (orderNote.trim()) {
			extraDetails.push(`Nota: ${orderNote.trim()}`);
		}
		const messageParts = [
			`¡Hola ${data.store.name}! Quisiera hacer este pedido:`,
			'',
			...lines,
			'',
			`Total estimado: ${formatPrice(cartGrandTotal)}`
		];
		if (extraDetails.length > 0) {
			messageParts.push('', ...extraDetails);
		}
		return buildWhatsAppLink(messageParts.join('\n'));
	});

	const filteredProducts = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		return data.products.filter((p) => {
			if (filterCombos === 'combos' && !p.isCombo) return false;
			if (!q) return true;
			return (
				p.name.toLowerCase().includes(q) ||
				(p.description && p.description.toLowerCase().includes(q))
			);
		});
	});

	const storeInitials = $derived.by(() => {
		const parts = data.store.name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return 'G';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
	});

	async function handleShare() {
		const shareUrl =
			typeof window !== 'undefined' ? window.location.href : data.store.canonicalUrl;
		if (typeof navigator !== 'undefined' && navigator.share) {
			try {
				await navigator.share({
					title: data.store.name,
					text: data.store.description || `Conoce ${data.store.name}`,
					url: shareUrl
				});
				return;
			} catch {
				// El usuario canceló el share sheet nativo
			}
		}

		try {
			await navigator.clipboard.writeText(shareUrl);
			copied = true;
			toast.success('Enlace copiado', 'Ya puedes compartir esta página donde quieras.');
			setTimeout(() => (copied = false), 2000);
		} catch {
			toast.info('Compartir enlace', shareUrl);
		}
	}
</script>

<svelte:head>
	<title>{data.store.name}</title>
	<meta
		name="description"
		content={data.store.description || `Página oficial de ${data.store.name}`}
	/>
	<meta property="og:title" content={data.store.name} />
	<meta
		property="og:description"
		content={data.store.description ||
			`Consulta horarios, productos y haz tu pedido en ${data.store.name}.`}
	/>
	<meta property="og:type" content="website" />
	<link rel="canonical" href={data.store.canonicalUrl} />
</svelte:head>

<div class="min-h-dvh bg-background text-foreground pb-28 sm:pb-20">
	<!-- Barra superior minimalista -->
	<header
		class="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur-md pt-[env(safe-area-inset-top)]"
	>
		<div class="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
			<div class="flex min-w-0 items-center gap-2.5">
				<div
					class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground shadow-2xs"
				>
					{storeInitials}
				</div>
				<span class="truncate text-sm font-semibold tracking-tight">{data.store.name}</span>
			</div>

			<div class="flex items-center gap-1.5">
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-9 sm:size-8 text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={handleShare}
					aria-label="Compartir página"
					title="Compartir tienda"
				>
					{#if copied}
						<Check class="size-4 text-primary" />
					{:else}
						<Share2 class="size-4" />
					{/if}
				</Button>
				<ThemeToggle />
			</div>
		</div>
	</header>

	<main class="mx-auto max-w-3xl space-y-6 sm:space-y-8 px-3.5 pt-5 sm:px-6 sm:pt-10">
		{#if orderSentBanner && cartItems.length > 0}
			<div
				role="status"
				class="flex flex-col gap-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
			>
				<div class="space-y-0.5">
					<p class="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
						¿Ya enviaste tu pedido por WhatsApp?
					</p>
					<p class="text-xs text-emerald-700/90 dark:text-emerald-300/90">
						Conservamos tus {cartTotalUnits} {cartTotalUnits === 1 ? 'producto' : 'productos'} por si necesitas reenviarlo o ajustarlo.
					</p>
				</div>
				<div class="flex items-center gap-2 shrink-0">
					<Button
						type="button"
						size="sm"
						variant="outline"
						class="h-9 border-emerald-500/40 bg-background text-xs cursor-pointer"
						onclick={clearCart}
					>
						<Trash2 class="size-3.5 mr-1.5" />
						Vaciar carrito
					</Button>
					<Button
						type="button"
						size="sm"
						variant="ghost"
						class="h-9 text-xs text-emerald-800 dark:text-emerald-200 cursor-pointer"
						onclick={() => (orderSentBanner = false)}
					>
						Listo
					</Button>
				</div>
			</div>
		{/if}

		<!-- Hero de Identidad del Negocio -->
		<section class="rounded-2xl border border-border bg-card p-5 shadow-xs sm:p-8">
			<div class="flex items-start gap-3.5 sm:gap-4">
				<div
					class="flex size-13 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-base font-bold text-primary ring-1 ring-primary/20 sm:size-16 sm:text-xl"
				>
					{storeInitials}
				</div>

				<div class="min-w-0 flex-1 space-y-2">
					<h1 class="text-xl font-bold tracking-tight sm:text-3xl leading-tight">
						{data.store.name}
					</h1>

					<div class="flex flex-wrap items-center gap-2">
						{#if data.schedule.length > 0}
							<button
								type="button"
								onclick={() => (showScheduleModal = true)}
								class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer {data
									.openStatus.isOpen
									? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
									: 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'}"
								title="Ver horarios de atención"
							>
								{#if data.openStatus.isOpen}
									<span class="size-2 rounded-full bg-emerald-500 animate-pulse"></span>
									<span>
										Abierto ahora
										{#if data.openStatus.activeBlock?.close}
											· hasta {data.openStatus.activeBlock.close}
										{/if}
									</span>
								{:else}
									<Clock class="size-3" />
									<span>Cerrado · Ver horarios</span>
								{/if}
							</button>
						{:else if data.openStatus.isOpen}
							<span
								class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
							>
								<span class="size-2 rounded-full bg-emerald-500 animate-pulse"></span>
								<span>Abierto ahora</span>
							</span>
						{/if}
					</div>
				</div>
			</div>

			{#if data.store.description}
				<p class="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
					{data.store.description}
				</p>
			{/if}

			<div class="mt-5 flex flex-wrap items-center gap-2.5">
				{#if mainWhatsAppUrl}
					<Button
						href={mainWhatsAppUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="hidden sm:inline-flex gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
					>
						<MessageCircle class="size-4" />
						<span>Escribir por WhatsApp</span>
					</Button>
				{/if}

				{#if data.schedule.length > 0}
					<Button
						type="button"
						variant="outline"
						onclick={() => (showScheduleModal = true)}
						class="h-10 sm:h-9 flex-1 sm:flex-initial gap-2 cursor-pointer"
					>
						<Clock class="size-4" />
						<span>Horarios</span>
					</Button>
				{/if}

				<Button
					type="button"
					variant="outline"
					onclick={handleShare}
					class="h-10 sm:h-9 flex-1 sm:flex-initial gap-2 cursor-pointer"
				>
					{#if copied}
						<Check class="size-4 text-primary" />
						<span>Enlace copiado</span>
					{:else}
						<Share2 class="size-4" />
						<span>Compartir</span>
					{/if}
				</Button>
			</div>
		</section>

		<!-- Catálogo de Productos -->
		<section class="space-y-4">
			<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<Store class="size-5 text-primary" />
						<h2 class="text-lg font-bold tracking-tight sm:text-xl">Productos</h2>
						{#if data.products.length > 0}
							<Badge variant="outline" class="font-mono text-xs">{data.products.length}</Badge>
						{/if}
					</div>

					{#if hasCombos}
						<div
							class="inline-flex rounded-xl border border-border bg-muted/40 p-0.5 text-xs"
							role="group"
							aria-label="Filtrar catálogo"
						>
							<button
								type="button"
								onclick={() => (filterCombos = 'all')}
								class="rounded-lg px-2.5 py-1 font-semibold transition-colors cursor-pointer {filterCombos ===
								'all'
									? 'bg-background text-foreground shadow-2xs'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								Todos
							</button>
							<button
								type="button"
								onclick={() => (filterCombos = 'combos')}
								class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold transition-colors cursor-pointer {filterCombos ===
								'combos'
									? 'bg-background text-foreground shadow-2xs'
									: 'text-muted-foreground hover:text-foreground'}"
							>
								<Sparkles class="size-3 text-primary" />
								<span>Combos</span>
							</button>
						</div>
					{/if}
				</div>

				{#if data.products.length >= 6}
					<div class="relative w-full sm:w-64">
						<Search
							class="pointer-events-none absolute left-3 top-3 sm:top-2.5 size-4 text-muted-foreground"
						/>
						<Input
							type="search"
							inputmode="search"
							placeholder="Buscar productos..."
							bind:value={searchQuery}
							class="h-10 sm:h-9 pl-9 pr-9 text-base sm:text-sm"
						/>
						{#if searchQuery}
							<button
								type="button"
								onclick={() => (searchQuery = '')}
								aria-label="Limpiar búsqueda"
								class="absolute right-2.5 top-2.5 sm:top-2 text-muted-foreground hover:text-foreground cursor-pointer p-0.5"
							>
								<X class="size-4" />
							</button>
						{/if}
					</div>
				{/if}
			</div>

			{#if data.products.length === 0}
				<Card class="border-dashed">
					<CardContent class="flex flex-col items-center justify-center gap-3 py-10 text-center">
						<div
							class="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground"
						>
							<Package class="size-5" />
						</div>
						<div class="space-y-1">
							<p class="text-sm font-semibold text-foreground">
								Catálogo disponible por consulta
							</p>
							<p class="max-w-sm text-xs text-muted-foreground">
								Escríbenos por WhatsApp para conocer las opciones del día, precios y encargos personalizados.
							</p>
						</div>
					</CardContent>
				</Card>
			{:else if filteredProducts.length === 0}
				<Card class="border-dashed">
					<CardContent class="py-8 text-center text-sm text-muted-foreground space-y-2">
						<p>No encontramos productos que coincidan con tu búsqueda.</p>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onclick={() => {
								searchQuery = '';
								filterCombos = 'all';
							}}
						>
							Ver todos los productos
						</Button>
					</CardContent>
				</Card>
			{:else}
				<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
					{#each filteredProducts as product (product.id)}
						{@const qty = cartQuantities[product.id] ?? 0}
						{@const effectiveCalc =
							qty > 0
								? calculateEffectiveUnitPrice(
										product.salePrice,
										qty,
										product.pricingTiers ?? []
									)
								: null}
						{@const productWaUrl = buildWhatsAppLink(
							`¡Hola ${data.store.name}! Quisiera consultar por "${product.name}" (${formatPrice(product.salePrice)}) que vi en tu página.`
						)}
						<Card
							class="flex flex-col justify-between transition-colors {qty > 0
								? 'border-primary/50 bg-primary/[0.02] ring-1 ring-primary/15'
								: 'hover:border-primary/40'}"
						>
							<CardContent class="flex h-full flex-col justify-between gap-4 p-4 sm:p-5">
								<div class="space-y-2">
									<div class="flex items-start justify-between gap-3">
										<h3 class="text-base font-semibold leading-snug text-foreground">
											{product.name}
										</h3>
										<span class="shrink-0 font-mono text-base font-bold text-primary">
											{formatPrice(product.salePrice)}
										</span>
									</div>

									{#if product.isCombo}
										<div>
											<Badge variant="secondary" class="gap-1 text-[11px]">
												<Sparkles class="size-3" />
												<span>Combo</span>
											</Badge>
										</div>
									{/if}

									{#if product.description}
										<p class="text-xs leading-relaxed text-muted-foreground">
											{product.description}
										</p>
									{/if}

									{#if product.pricingTiers.length > 0}
										<div class="flex flex-wrap gap-1.5 pt-1">
											{#each product.pricingTiers as tier}
												<span
													class="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
												>
													{formatTierLabel(tier)}
												</span>
											{/each}
										</div>
									{/if}
								</div>

								{#if whatsappDigits}
									<div class="pt-1">
										{#if qty === 0}
											<div class="flex items-center gap-2">
												<Button
													type="button"
													variant="secondary"
													size="sm"
													class="h-10 sm:h-9 flex-1 gap-1.5 font-semibold cursor-pointer"
													onclick={() => setCartQty(product.id, 1)}
												>
													<Plus class="size-4" />
													<span>Agregar al pedido</span>
												</Button>
												<Button
													href={productWaUrl}
													target="_blank"
													rel="noopener noreferrer"
													variant="outline"
													size="icon"
													class="size-10 sm:size-9 shrink-0 text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-400"
													title="Consultar solo este producto por WhatsApp"
													aria-label="Consultar por WhatsApp"
												>
													<MessageCircle class="size-4" />
												</Button>
											</div>
										{:else}
											<div
												class="flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-1.5"
											>
												<div class="flex items-center gap-1">
													<button
														type="button"
														onclick={() => setCartQty(product.id, qty - 1)}
														class="inline-flex size-9 sm:size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted cursor-pointer"
														aria-label="Restar 1 unidad"
													>
														<Minus class="size-3.5" />
													</button>
													<span class="w-8 text-center font-mono text-sm font-bold text-foreground">
														{qty}
													</span>
													<button
														type="button"
														onclick={() => setCartQty(product.id, qty + 1)}
														class="inline-flex size-9 sm:size-8 items-center justify-center rounded-lg border border-primary/30 bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer"
														aria-label="Sumar 1 unidad"
													>
														<Plus class="size-3.5" />
													</button>
												</div>

												<div class="text-right">
													{#if effectiveCalc && effectiveCalc.discountPct > 0}
														<span
															class="block text-[10px] font-bold text-emerald-700 dark:text-emerald-400"
														>
															-{effectiveCalc.discountPct}% aplicado
														</span>
													{/if}
													<span class="font-mono text-sm font-bold text-foreground">
														{formatPrice((effectiveCalc?.unitPrice ?? product.salePrice) * qty)}
													</span>
												</div>
											</div>
										{/if}
									</div>
								{/if}
							</CardContent>
						</Card>
					{/each}
				</div>
			{/if}
		</section>

		<!-- Footer discreto -->
		<footer class="border-t border-border/60 pt-6 text-center text-xs text-muted-foreground">
			<p>
				Página creada con
				<a
					href="https://giveo.net"
					target="_blank"
					rel="noopener noreferrer"
					class="font-semibold text-foreground hover:underline"
				>
					GiveOS
				</a>
			</p>
		</footer>
	</main>

	<!-- Modal de Horarios de Atención -->
	{#if showScheduleModal && data.schedule.length > 0}
		<div
			class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
			role="dialog"
			aria-modal="true"
			aria-labelledby="store-schedule-modal-title"
		>
			<button
				type="button"
				class="fixed inset-0 cursor-default"
				aria-label="Cerrar horarios"
				onclick={() => (showScheduleModal = false)}
			></button>

			<div
				class="relative z-10 w-full max-w-full sm:max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl pb-[env(safe-area-inset-bottom)] sm:pb-0"
			>
				<div class="flex items-start justify-between gap-4 border-b border-border p-5">
					<div class="space-y-1.5">
						<div class="flex items-center gap-2">
							{#if data.openStatus.isOpen}
								<span
									class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
								>
									<span class="size-2 rounded-full bg-emerald-500 animate-pulse"></span>
									<span>
										Abierto ahora
										{#if data.openStatus.activeBlock?.close}
											· hasta {data.openStatus.activeBlock.close}
										{/if}
									</span>
								</span>
							{:else}
								<Badge variant="outline" class="gap-1.5 text-[11px] text-muted-foreground">
									<Clock class="size-3" />
									<span>Cerrado ahora</span>
								</Badge>
							{/if}
						</div>
						<h2 id="store-schedule-modal-title" class="text-lg font-bold text-foreground">
							Horarios de atención
						</h2>
					</div>

					<Button
						type="button"
						size="icon"
						variant="ghost"
						class="size-8 text-muted-foreground hover:text-foreground cursor-pointer"
						onclick={() => (showScheduleModal = false)}
						aria-label="Cerrar"
					>
						<X class="size-4" />
					</Button>
				</div>

				<div class="overflow-y-auto p-5">
					<div class="divide-y divide-border rounded-xl border border-border bg-background">
						{#each data.schedule as day (day.day)}
							{@const isToday = day.day === data.openStatus.todayKey}
							<div
								class="flex items-center justify-between gap-4 px-4 py-3 text-sm {isToday
									? 'bg-primary/5 font-semibold'
									: ''}"
							>
								<div class="flex items-center gap-2">
									<span class={day.enabled ? 'text-foreground' : 'text-muted-foreground'}>
										{day.label}
									</span>
									{#if isToday}
										<Badge variant="secondary" class="px-1.5 py-0 text-[10px]">Hoy</Badge>
									{/if}
								</div>

								{#if day.enabled && day.blocks.length > 0}
									<div class="flex flex-wrap justify-end gap-1.5 font-mono text-xs text-foreground">
										{#each day.blocks as block, idx (idx)}
											<span class="rounded-md bg-muted/60 px-2 py-0.5">
												{block.open} – {block.close}
											</span>
										{/each}
									</div>
								{:else}
									<span class="text-xs italic text-muted-foreground">Cerrado</span>
								{/if}
							</div>
						{/each}
					</div>
				</div>

				<div class="flex justify-end border-t border-border bg-muted/20 px-5 py-3">
					<Button
						type="button"
						size="sm"
						class="cursor-pointer"
						onclick={() => (showScheduleModal = false)}
					>
						Cerrar
					</Button>
				</div>
			</div>
		</div>
	{/if}

	<!-- Bottom-Sheet / Modal de Resumen del Pedido antes de enviar a WhatsApp -->
	{#if showCartSheet && cartItems.length > 0}
		<div
			class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
			role="dialog"
			aria-modal="true"
			aria-labelledby="store-cart-title"
		>
			<button
				type="button"
				class="fixed inset-0 cursor-default"
				aria-label="Cerrar resumen de pedido"
				onclick={() => (showCartSheet = false)}
			></button>

			<div
				class="relative z-10 w-full max-w-full sm:max-w-md max-h-[88dvh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-2xl"
			>
				<div class="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
					<div class="flex items-center gap-2">
						<ShoppingBag class="size-5 text-primary" />
						<h2 id="store-cart-title" class="text-base font-bold text-foreground">
							Tu pedido ({cartTotalUnits})
						</h2>
					</div>
					<div class="flex items-center gap-1">
						<Button
							type="button"
							variant="ghost"
							size="sm"
							class="h-8 px-2 text-xs text-muted-foreground hover:text-destructive gap-1 cursor-pointer"
							onclick={clearCart}
						>
							<Trash2 class="size-3.5" />
							<span>Vaciar</span>
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							class="size-8 text-muted-foreground hover:text-foreground cursor-pointer"
							onclick={() => (showCartSheet = false)}
							aria-label="Cerrar"
						>
							<X class="size-4" />
						</Button>
					</div>
				</div>

				<div class="flex-1 min-h-0 overflow-y-auto px-5">
					<div class="divide-y divide-border">
						{#each cartItems as item (item.product.id)}
							<div class="py-3.5 flex items-center justify-between gap-3">
								<div class="min-w-0 flex-1">
									<p class="text-sm font-semibold text-foreground truncate">{item.product.name}</p>
									<p class="text-xs text-muted-foreground font-mono">
										{formatPrice(item.unitPrice)} c/u
										{#if item.discountPct > 0}
											<span class="text-emerald-700 dark:text-emerald-400 font-semibold">
												(-{item.discountPct}%)
											</span>
										{/if}
									</p>
								</div>

								<div class="flex items-center gap-1.5 shrink-0">
									<button
										type="button"
										onclick={() => setCartQty(item.product.id, item.quantity - 1)}
										class="inline-flex size-9 sm:size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted cursor-pointer"
										aria-label="Restar 1 unidad"
									>
										<Minus class="size-3.5" />
									</button>
									<span class="w-6 text-center font-mono text-xs font-bold">{item.quantity}</span>
									<button
										type="button"
										onclick={() => setCartQty(item.product.id, item.quantity + 1)}
										class="inline-flex size-9 sm:size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground hover:bg-muted cursor-pointer"
										aria-label="Sumar 1 unidad"
									>
										<Plus class="size-3.5" />
									</button>
								</div>

								<span class="font-mono text-sm font-bold text-foreground shrink-0 min-w-[4.5rem] text-right">
									{formatPrice(item.subtotal)}
								</span>
							</div>
						{/each}
					</div>

					<!-- Datos opcionales para incluir en el mensaje de WhatsApp -->
					<div class="border-t border-border py-4 space-y-4">
						<p class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
							Datos para el pedido (opcional)
						</p>

						{#if data.deliveryMethods.length > 0}
							<div class="space-y-2">
								<p class="text-xs font-semibold text-foreground">Método de entrega</p>
								<div class="grid gap-2 {data.deliveryMethods.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'}">
									{#each data.deliveryMethods as method (method.id)}
										{@const isSelected = selectedDeliveryMethodId === method.id}
										<button
											type="button"
											onclick={() =>
												(selectedDeliveryMethodId = isSelected ? '' : method.id)}
											class="min-h-11 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer {isSelected
												? 'border-primary bg-primary/10 text-primary'
												: 'border-border bg-background text-foreground hover:bg-muted/40'}"
										>
											<span class="block text-xs font-semibold leading-tight">
												{method.name}
											</span>
											<span class="block font-mono text-[10px] mt-0.5 {isSelected ? 'text-primary/80' : 'text-muted-foreground'}">
												{formatDeliveryCostLabel(method, currency)}
											</span>
										</button>
									{/each}
								</div>

								{#if selectedDeliveryMethod && (selectedDeliveryMethod.locationOrZone || selectedDeliveryMethod.instructions)}
									<div class="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground space-y-1">
										{#if selectedDeliveryMethod.locationOrZone}
											<p class="text-foreground font-medium">
												{selectedDeliveryMethod.locationOrZone}
											</p>
										{/if}
										{#if selectedDeliveryMethod.instructions}
											<p>{selectedDeliveryMethod.instructions}</p>
										{/if}
									</div>
								{/if}
							</div>
						{/if}

						{#if data.paymentMethods.length > 0}
							{@const selectedBankSummary =
								selectedPaymentMethod?.type === 'bank_transfer'
									? formatBankDetailsSummary(selectedPaymentMethod.bankDetails)
									: ''}
							<div class="space-y-2">
								<p class="text-xs font-semibold text-foreground">Forma de pago</p>
								<div class="grid gap-2 {data.paymentMethods.length >= 2 ? 'grid-cols-2' : 'grid-cols-1'}">
									{#each data.paymentMethods as method (method.id)}
										{@const isSelected = selectedPaymentMethodId === method.id}
										<button
											type="button"
											onclick={() =>
												(selectedPaymentMethodId = isSelected ? '' : method.id)}
											class="min-h-11 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer {isSelected
												? 'border-primary bg-primary/10 text-primary'
												: 'border-border bg-background text-foreground hover:bg-muted/40'}"
										>
											<span class="block text-xs font-semibold leading-tight">
												{method.name}
											</span>
											<span class="block text-[10px] mt-0.5 {isSelected ? 'text-primary/80' : 'text-muted-foreground'}">
												{PAYMENT_CONFIRMATION_LABELS[method.confirmationMode]}
											</span>
										</button>
									{/each}
								</div>

								{#if selectedPaymentMethod && (selectedBankSummary || selectedPaymentMethod.instructions)}
									<div class="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground space-y-1">
										{#if selectedBankSummary}
											<p class="font-mono text-[11px] text-foreground break-words">
												{selectedBankSummary}
											</p>
										{/if}
										{#if selectedPaymentMethod.instructions}
											<p>{selectedPaymentMethod.instructions}</p>
										{/if}
									</div>
								{/if}
							</div>
						{/if}

						<div class="space-y-2">
							<Input
								type="text"
								placeholder="Tu nombre"
								autocomplete="name"
								bind:value={customerName}
								class="h-10 sm:h-9 text-base sm:text-sm"
							/>

							<Input
								type="text"
								placeholder={selectedDeliveryMethod?.requiresAddress
									? 'Dirección de entrega y aclaraciones (fecha, piso, sabores...)'
									: 'Aclaraciones (fecha, sabores...)'}
								bind:value={orderNote}
								class="h-10 sm:h-9 text-base sm:text-sm"
							/>
						</div>
					</div>
				</div>

				<div
					class="border-t border-border bg-muted/20 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 space-y-3"
				>
					{#if deliveryFee > 0 && selectedDeliveryMethod}
						<div class="space-y-1 text-xs text-muted-foreground">
							<div class="flex items-center justify-between">
								<span>Subtotal productos</span>
								<span class="font-mono">{formatPrice(cartTotalAmount)}</span>
							</div>
							<div class="flex items-center justify-between">
								<span>Entrega ({selectedDeliveryMethod.name})</span>
								<span class="font-mono">{formatPrice(deliveryFee)}</span>
							</div>
						</div>
					{/if}
					<div class="flex items-center justify-between">
						<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Total estimado
						</span>
						<span class="font-mono text-lg font-extrabold text-foreground">
							{formatPrice(cartGrandTotal)}
						</span>
					</div>

					<Button
						href={cartWhatsAppUrl}
						target="_blank"
						rel="noopener noreferrer"
						onclick={handleWhatsAppOrderSent}
						class="h-11 w-full gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
					>
						<MessageCircle class="size-4" />
						<span>Enviar pedido por WhatsApp</span>
					</Button>
				</div>
			</div>
		</div>
	{/if}

	<!-- Barra inferior fija inteligente: mobile siempre visible, desktop flotante cuando hay ítems -->
	{#if whatsappDigits}
		{#if cartItems.length > 0}
			<div
				class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md shadow-[0_-6px_24px_-6px_rgba(0,0,0,0.12)] sm:inset-x-auto sm:left-1/2 sm:bottom-5 sm:w-full sm:max-w-xl sm:-translate-x-1/2 sm:rounded-2xl sm:border sm:p-3"
			>
				<div class="flex items-center gap-2">
					<button
						type="button"
						onclick={() => (showCartSheet = true)}
						class="flex h-11 flex-1 items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 text-left transition-colors hover:bg-muted/50 cursor-pointer"
					>
						<div class="flex items-center gap-2 min-w-0">
							<span
								class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground font-mono"
							>
								{cartTotalUnits}
							</span>
							<div class="min-w-0">
								<span class="block text-[10px] font-medium text-muted-foreground leading-none">
									Ver pedido
								</span>
								<span class="font-mono text-sm font-bold text-foreground">
									{formatPrice(cartGrandTotal)}
								</span>
							</div>
						</div>
						<ChevronUp class="size-4 text-muted-foreground shrink-0" />
					</button>

					<Button
						href={cartWhatsAppUrl}
						target="_blank"
						rel="noopener noreferrer"
						onclick={handleWhatsAppOrderSent}
						class="h-11 px-4 gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm shrink-0"
					>
						<MessageCircle class="size-4" />
						<span>Pedir por WhatsApp</span>
					</Button>
				</div>
			</div>
		{:else if mainWhatsAppUrl}
			<div
				class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:hidden"
			>
				<Button
					href={mainWhatsAppUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="h-11 w-full gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
				>
					<MessageCircle class="size-4" />
					<span>Hacer pedido por WhatsApp</span>
				</Button>
			</div>
		{/if}
	{/if}
</div>
