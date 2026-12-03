<script lang="ts">
	import type { PageProps } from './$types';
	import type { PriceTier } from '#lib/features/orders/domain/order.entity';
	import Store from '@lucide/svelte/icons/store';
	import Clock from '@lucide/svelte/icons/clock';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import Share2 from '@lucide/svelte/icons/share-2';
	import Search from '@lucide/svelte/icons/search';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Check from '@lucide/svelte/icons/check';
	import Package from '@lucide/svelte/icons/package';
	import X from '@lucide/svelte/icons/x';
	import ThemeToggle from '#lib/components/theme-toggle.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent } from '#lib/components/ui/card';
	import { toast } from '#lib/components/ui/toast/toast.svelte';

	let { data }: PageProps = $props();

	let searchQuery = $state('');
	let copied = $state(false);
	let showScheduleModal = $state(false);

	const currency = $derived(data.store.currencySymbol || '$');

	const whatsappDigits = $derived(data.store.whatsapp.replace(/\D/g, ''));

	function buildWhatsAppLink(message: string): string {
		if (!whatsappDigits) return '';
		return `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(message)}`;
	}

	const mainWhatsAppUrl = $derived(
		buildWhatsAppLink(`¡Hola ${data.store.name}! Te escribo desde tu página web para hacer una consulta.`)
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

	const filteredProducts = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return data.products;
		return data.products.filter(
			(p) =>
				p.name.toLowerCase().includes(q) ||
				(p.description && p.description.toLowerCase().includes(q))
		);
	});

	const storeInitials = $derived.by(() => {
		const parts = data.store.name.trim().split(/\s+/).filter(Boolean);
		if (parts.length === 0) return 'G';
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
	});

	async function handleShare() {
		const shareUrl = typeof window !== 'undefined' ? window.location.href : data.store.canonicalUrl;
		if (typeof navigator !== 'undefined' && navigator.share) {
			try {
				await navigator.share({
					title: data.store.name,
					text: data.store.description || `Conocé ${data.store.name}`,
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
			toast.success('Enlace copiado', 'Ya podés compartir esta página donde quieras.');
			setTimeout(() => (copied = false), 2000);
		} catch {
			toast.info('Compartir enlace', shareUrl);
		}
	}
</script>

<svelte:head>
	<title>{data.store.name}</title>
	<meta name="description" content={data.store.description || `Página oficial de ${data.store.name}`} />
	<meta property="og:title" content={data.store.name} />
	<meta
		property="og:description"
		content={data.store.description || `Consultá horarios, productos y hacé tu pedido en ${data.store.name}.`}
	/>
	<meta property="og:type" content="website" />
	<link rel="canonical" href={data.store.canonicalUrl} />
</svelte:head>

<div class="min-h-screen bg-background text-foreground pb-24 sm:pb-12">
	<!-- Barra superior minimalista -->
	<header class="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur-md">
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
					class="size-8 text-muted-foreground hover:text-foreground"
					onclick={handleShare}
					aria-label="Compartir página"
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

	<main class="mx-auto max-w-3xl space-y-8 px-4 pt-6 sm:px-6 sm:pt-10">
		<!-- Hero de Identidad del Negocio -->
		<section class="rounded-2xl border border-border bg-card p-6 shadow-xs sm:p-8">
			<div class="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
				<div class="flex items-start gap-4">
					<div
						class="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-lg font-bold text-primary ring-1 ring-primary/20 sm:size-16 sm:text-xl"
					>
						{storeInitials}
					</div>

					<div class="space-y-2">
						<div class="flex flex-wrap items-center gap-2">
							<h1 class="text-2xl font-bold tracking-tight sm:text-3xl">{data.store.name}</h1>
						</div>

						<div class="flex flex-wrap items-center gap-2">
							{#if data.openStatus.isOpen}
								<Badge variant="secondary" class="gap-1.5 font-medium">
									<span class="size-2 rounded-full bg-primary animate-pulse"></span>
									<span>
										Abierto ahora
										{#if data.openStatus.activeBlock?.close}
											· hasta {data.openStatus.activeBlock.close}
										{/if}
									</span>
								</Badge>
							{:else}
								<Badge variant="outline" class="gap-1.5 text-muted-foreground">
									<Clock class="size-3" />
									<span>Cerrado en este momento</span>
								</Badge>
							{/if}
						</div>
					</div>
				</div>
			</div>

			{#if data.store.description}
				<p class="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
					{data.store.description}
				</p>
			{/if}

			<div class="mt-6 flex flex-wrap items-center gap-3">
				{#if mainWhatsAppUrl}
					<Button
						href={mainWhatsAppUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="w-full sm:w-auto gap-2"
					>
						<MessageCircle class="size-4" />
						<span>Escribir por WhatsApp</span>
					</Button>
				{/if}

				<Button type="button" variant="outline" onclick={handleShare} class="flex-1 sm:flex-initial gap-2">
					{#if copied}
						<Check class="size-4" />
						<span>Enlace copiado</span>
					{:else}
						<Share2 class="size-4" />
						<span>Compartir tienda</span>
					{/if}
				</Button>

				{#if data.schedule.length > 0}
					<Button
						type="button"
						variant="outline"
						onclick={() => (showScheduleModal = true)}
						class="flex-1 sm:flex-initial gap-2"
					>
						<Clock class="size-4" />
						<span>Horarios</span>
					</Button>
				{/if}
			</div>
		</section>

		<!-- Catálogo de Productos -->
		<section class="space-y-4">
			<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div class="flex items-center gap-2">
					<Store class="size-5 text-primary" />
					<h2 class="text-lg font-bold tracking-tight sm:text-xl">Productos</h2>
					{#if data.products.length > 0}
						<Badge variant="outline" class="font-mono text-xs">{data.products.length}</Badge>
					{/if}
				</div>

				{#if data.products.length >= 6}
					<div class="relative w-full sm:w-64">
						<Search class="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground" />
						<Input
							type="search"
							placeholder="Buscar productos..."
							bind:value={searchQuery}
							class="h-9 pl-9 text-sm"
						/>
					</div>
				{/if}
			</div>

			{#if data.products.length === 0}
				<Card class="border-dashed">
					<CardContent class="flex flex-col items-center justify-center gap-3 py-10 text-center">
						<div class="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
							<Package class="size-5" />
						</div>
						<div class="space-y-1">
							<p class="text-sm font-semibold text-foreground">Catálogo disponible por consulta</p>
							<p class="max-w-sm text-xs text-muted-foreground">
								Escribinos por WhatsApp para conocer las opciones del día, precios y encargos personalizados.
							</p>
						</div>
					</CardContent>
				</Card>
			{:else if filteredProducts.length === 0}
				<Card class="border-dashed">
					<CardContent class="py-8 text-center text-sm text-muted-foreground">
						No encontramos productos que coincidan con "{searchQuery}".
					</CardContent>
				</Card>
			{:else}
				<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
					{#each filteredProducts as product (product.id)}
						{@const productWaUrl = buildWhatsAppLink(
							`¡Hola ${data.store.name}! Quisiera consultar por "${product.name}" (${formatPrice(product.salePrice)}) que vi en tu página.`
						)}
						<Card class="flex flex-col justify-between transition-colors hover:border-primary/40">
							<CardContent class="flex h-full flex-col justify-between gap-4 p-5">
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

								{#if productWaUrl}
									<div class="pt-1">
										<Button
											href={productWaUrl}
											target="_blank"
											rel="noopener noreferrer"
											variant="outline"
											size="sm"
											class="w-full gap-1.5"
										>
											<MessageCircle class="size-3.5" />
											<span>Consultar / Pedir</span>
										</Button>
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
				class="relative z-10 w-full max-w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl pb-[env(safe-area-inset-bottom)] sm:pb-0"
			>
				<div class="flex items-start justify-between gap-4 border-b border-border p-5">
					<div class="space-y-1.5">
						<div class="flex items-center gap-2">
							{#if data.openStatus.isOpen}
								<Badge variant="secondary" class="gap-1.5 text-[11px] font-medium">
									<span class="size-2 rounded-full bg-primary animate-pulse"></span>
									<span>
										Abierto ahora
										{#if data.openStatus.activeBlock?.close}
											· hasta {data.openStatus.activeBlock.close}
										{/if}
									</span>
								</Badge>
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
						class="size-8 text-muted-foreground hover:text-foreground"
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
					<Button type="button" size="sm" onclick={() => (showScheduleModal = false)}>
						Cerrar
					</Button>
				</div>
			</div>
		</div>
	{/if}

	<!-- Barra flotante inferior solo en mobile para conversión rápida -->
	{#if mainWhatsAppUrl}
		<div
			class="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 p-3 backdrop-blur-md sm:hidden"
		>
			<Button
				href={mainWhatsAppUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="w-full gap-2 shadow-sm"
			>
				<MessageCircle class="size-4" />
				<span>Hacer pedido por WhatsApp</span>
			</Button>
		</div>
	{/if}
</div>
