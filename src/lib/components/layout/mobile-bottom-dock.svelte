<script lang="ts">
	import Boxes from '@lucide/svelte/icons/boxes';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Factory from '@lucide/svelte/icons/factory';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Package from '@lucide/svelte/icons/package';
	import Repeat from '@lucide/svelte/icons/repeat';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import ScanFace from '@lucide/svelte/icons/scan-face';
	import type { AppShellSection } from './app-shell.types';

	let {
		currentSection,
		isNewOrderRoute,
		isLoopRoute,
		isAgentsRoute,
		canOrders,
		canMessages,
		canAssistant,
		canProduction,
		canPlanning,
		canInventory,
		isProductionDockLayout,
		isMoreMenuSectionActive,
		showMobileMoreMenu,
		assistantOpen,
		draftOrderCount,
		liveUnconfirmedCount,
		liveBusinessUnconfirmedCount,
		messagesAlertBadgeColor,
		onToggleMoreMenu,
		onToggleAssistant
	}: {
		currentSection: AppShellSection;
		isNewOrderRoute: boolean;
		isLoopRoute: boolean;
		isAgentsRoute: boolean;
		canOrders: boolean;
		canMessages: boolean;
		canAssistant: boolean;
		canProduction: boolean;
		canPlanning: boolean;
		canInventory: boolean;
		isProductionDockLayout: boolean;
		isMoreMenuSectionActive: boolean;
		showMobileMoreMenu: boolean;
		assistantOpen: boolean;
		draftOrderCount: number;
		liveUnconfirmedCount: number;
		liveBusinessUnconfirmedCount: number;
		messagesAlertBadgeColor: string;
		onToggleMoreMenu: () => void;
		onToggleAssistant: () => void;
	} = $props();

	const ordersActive = $derived(currentSection === 'orders' && !isNewOrderRoute && !isLoopRoute);
	const messagesActive = $derived(currentSection === 'messages' && !isAgentsRoute);
	const productionActive = $derived(currentSection === 'production');
	const planningActive = $derived(currentSection === 'planning');
	const inventoryActive = $derived(currentSection === 'inventory' || currentSection === 'recipes');
</script>

<nav
	aria-label="Navegación principal móvil"
	class="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_-4px_rgba(0,0,0,0.08)] lg:hidden"
>
	<div class="mx-auto flex h-16 max-w-lg items-center justify-around px-1.5">
		{#if canOrders}
			<!-- 1. Órdenes -->
			<a
				href="/orders"
				class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {ordersActive
					? 'text-primary'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<div
					class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {ordersActive
						? 'bg-primary/12 text-primary'
						: 'group-hover:bg-muted/60'}"
				>
					<ShoppingBag class="size-4.5 shrink-0" />
					{#if liveBusinessUnconfirmedCount > 0}
						<span
							class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-600 px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
						>
							{liveBusinessUnconfirmedCount > 9 ? '9+' : liveBusinessUnconfirmedCount}
						</span>
					{/if}
				</div>
				<span class="text-[10px] leading-none {ordersActive ? 'font-bold' : 'font-medium'}">
					Órdenes
				</span>
			</a>

			<!-- 2. Flujo Operativo -->
			<a
				href="/orders/loop"
				class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {isLoopRoute
					? 'text-primary'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<div
					class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {isLoopRoute
						? 'bg-primary/12 text-primary'
						: 'group-hover:bg-muted/60'}"
				>
					<Repeat class="size-4.5 shrink-0" />
				</div>
				<span class="text-[10px] leading-none {isLoopRoute ? 'font-bold' : 'font-medium'}">
					Flujo
				</span>
			</a>

			<!-- 3. Botón Central Destacado: Nueva Orden (POS) -->
			<div class="flex min-w-0 flex-1 flex-col items-center justify-center">
				<a
					href="/orders/new"
					aria-label="Nueva Orden"
					title={draftOrderCount > 0 ? `Continuar Orden (${draftOrderCount} prod.)` : 'Nueva Orden'}
					class="group relative -mt-6 flex flex-col items-center justify-center focus-visible:outline-none"
				>
					<div
						class="relative flex size-13 items-center justify-center rounded-2xl shadow-lg ring-4 ring-background transition-all duration-150 group-active:scale-95 {isNewOrderRoute
							? 'bg-primary text-primary-foreground shadow-primary/30'
							: 'bg-primary text-primary-foreground hover:brightness-95'}"
					>
						<ShoppingCart class="size-5.5 stroke-[2.25]" />
						{#if draftOrderCount > 0}
							<span
								class="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-tertiary text-tertiary-foreground text-[10px] font-bold shadow-sm ring-2 ring-background"
							>
								{draftOrderCount > 9 ? '9+' : draftOrderCount}
							</span>
						{/if}
					</div>
					<span
						class="mt-1 text-[10px] leading-none font-bold tracking-tight {isNewOrderRoute
							? 'text-primary'
							: 'text-foreground'}"
					>
						{draftOrderCount > 0 ? 'Carrito' : 'Vender'}
					</span>
				</a>
			</div>

			<!-- 4. Mensajes (o Producción / Inventario si el rol no tiene Mensajes) -->
			{#if canMessages}
				<a
					href="/messages"
					class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {messagesActive
						? 'text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<div
						class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {messagesActive
							? 'bg-primary/12 text-primary'
							: 'group-hover:bg-muted/60'}"
					>
						<MessageSquare class="size-4.5 shrink-0" />
						{#if liveUnconfirmedCount > 0}
							<span
								class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full {messagesAlertBadgeColor} px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
							>
								{liveUnconfirmedCount > 9 ? '9+' : liveUnconfirmedCount}
							</span>
						{/if}
					</div>
					<span class="text-[10px] leading-none {messagesActive ? 'font-bold' : 'font-medium'}">
						Mensajes
					</span>
				</a>
			{:else if canProduction}
				<a
					href="/production"
					class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {productionActive
						? 'text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<div
						class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {productionActive
							? 'bg-primary/12 text-primary'
							: 'group-hover:bg-muted/60'}"
					>
						<Factory class="size-4.5 shrink-0" />
					</div>
					<span class="text-[10px] leading-none {productionActive ? 'font-bold' : 'font-medium'}">
						Producción
					</span>
				</a>
			{:else if canInventory}
				<a
					href="/inventory"
					class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {inventoryActive
						? 'text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<div
						class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {inventoryActive
							? 'bg-primary/12 text-primary'
							: 'group-hover:bg-muted/60'}"
					>
						<Package class="size-4.5 shrink-0" />
					</div>
					<span class="text-[10px] leading-none {inventoryActive ? 'font-bold' : 'font-medium'}">
						Inventario
					</span>
				</a>
			{/if}
		{:else if isProductionDockLayout}
			<!-- Dock operativo para roles de Cocina / Producción / Stock -->
			{#if canProduction}
				<a
					href="/production"
					class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {productionActive
						? 'text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<div
						class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {productionActive
							? 'bg-primary/12 text-primary'
							: 'group-hover:bg-muted/60'}"
					>
						<Factory class="size-4.5 shrink-0" />
					</div>
					<span class="text-[10px] leading-none {productionActive ? 'font-bold' : 'font-medium'}">
						Producción
					</span>
				</a>
			{/if}
			{#if canPlanning}
				<a
					href="/planning"
					class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {planningActive
						? 'text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<div
						class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {planningActive
							? 'bg-primary/12 text-primary'
							: 'group-hover:bg-muted/60'}"
					>
						<Boxes class="size-4.5 shrink-0" />
					</div>
					<span class="text-[10px] leading-none {planningActive ? 'font-bold' : 'font-medium'}">
						Plan
					</span>
				</a>
			{/if}
			{#if canInventory}
				<a
					href="/inventory"
					class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {inventoryActive
						? 'text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<div
						class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {inventoryActive
							? 'bg-primary/12 text-primary'
							: 'group-hover:bg-muted/60'}"
					>
						<Package class="size-4.5 shrink-0" />
					</div>
					<span class="text-[10px] leading-none {inventoryActive ? 'font-bold' : 'font-medium'}">
						Stock
					</span>
				</a>
			{/if}
			{#if canMessages}
				<a
					href="/messages"
					class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {messagesActive
						? 'text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<div
						class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {messagesActive
							? 'bg-primary/12 text-primary'
							: 'group-hover:bg-muted/60'}"
					>
						<MessageSquare class="size-4.5 shrink-0" />
						{#if liveUnconfirmedCount > 0}
							<span
								class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full {messagesAlertBadgeColor} px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
							>
								{liveUnconfirmedCount > 9 ? '9+' : liveUnconfirmedCount}
							</span>
						{/if}
					</div>
					<span class="text-[10px] leading-none {messagesActive ? 'font-bold' : 'font-medium'}">
						Mensajes
					</span>
				</a>
			{/if}
		{:else}
			{#if canMessages}
				<a
					href="/messages"
					class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors {messagesActive
						? 'text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<div
						class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {messagesActive
							? 'bg-primary/12 text-primary'
							: 'group-hover:bg-muted/60'}"
					>
						<MessageSquare class="size-4.5 shrink-0" />
						{#if liveUnconfirmedCount > 0}
							<span
								class="absolute -top-0.5 right-1 flex h-4 min-w-4 items-center justify-center rounded-full {messagesAlertBadgeColor} px-1 text-[9px] font-bold leading-none text-white ring-2 ring-background shadow-xs"
							>
								{liveUnconfirmedCount > 9 ? '9+' : liveUnconfirmedCount}
							</span>
						{/if}
					</div>
					<span class="text-[10px] leading-none {messagesActive ? 'font-bold' : 'font-medium'}">
						Mensajes
					</span>
				</a>
			{/if}
			{#if canAssistant}
				<button
					type="button"
					onclick={onToggleAssistant}
					class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors cursor-pointer {assistantOpen
						? 'text-primary'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<div
						class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {assistantOpen
							? 'bg-primary/12 text-primary'
							: 'group-hover:bg-muted/60'}"
					>
						<ScanFace class="size-4.5 shrink-0" />
					</div>
					<span class="text-[10px] leading-none {assistantOpen ? 'font-bold' : 'font-medium'}">
						Asistente
					</span>
				</button>
			{/if}
		{/if}

		<!-- 5. Más opciones (3 puntos) -->
		<button
			type="button"
			onclick={onToggleMoreMenu}
			aria-label="Más secciones y opciones"
			aria-expanded={showMobileMoreMenu}
			class="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-1.5 text-center transition-colors cursor-pointer {showMobileMoreMenu ||
			isMoreMenuSectionActive
				? 'text-primary'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<div
				class="relative flex h-7 w-11 items-center justify-center rounded-full transition-colors {showMobileMoreMenu ||
				isMoreMenuSectionActive
					? 'bg-primary/12 text-primary'
					: 'group-hover:bg-muted/60'}"
			>
				<Ellipsis class="size-5 shrink-0" />
			</div>
			<span
				class="text-[10px] leading-none {showMobileMoreMenu || isMoreMenuSectionActive
					? 'font-bold'
					: 'font-medium'}"
			>
				Más
			</span>
		</button>
	</div>
</nav>
