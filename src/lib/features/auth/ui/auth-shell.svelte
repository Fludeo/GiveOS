<script lang="ts">
	import type { Snippet } from 'svelte';
	import ScanFace from '@lucide/svelte/icons/scan-face';
	import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
	import MessageSquare from '@lucide/svelte/icons/message-square';
	import Globe from '@lucide/svelte/icons/globe';

	interface Props {
		mode: 'login' | 'register';
		title: string;
		subtitle: string;
		hideModeSwitch?: boolean;
		children: Snippet;
	}

	let { mode, title, subtitle, hideModeSwitch = false, children }: Props = $props();
</script>

<div class="flex min-h-dvh w-full flex-col bg-background lg:grid lg:grid-cols-12">
	<!-- Panel Izquierdo de Marca (solo Desktop lg+) -->
	<aside
		class="hidden lg:col-span-5 lg:flex lg:flex-col lg:justify-between border-r border-border bg-muted/30 p-10 xl:p-12"
	>
		<div class="flex items-center gap-3">
			<div
				class="flex size-11 items-center justify-center rounded-2xl bg-secondary text-secondary-foreground shadow-xs"
			>
				<ScanFace class="size-6" />
			</div>
			<div>
				<p class="text-base font-bold tracking-tight text-foreground">GiveOS</p>
				<p class="text-xs text-muted-foreground">by Giveo · giveo.net</p>
			</div>
		</div>

		<div class="space-y-8 my-auto py-10">
			<div class="space-y-3">
				<h2 class="text-3xl font-bold tracking-tight text-foreground leading-tight">
					Tu negocio organizado, desde los insumos hasta cada pedido.
				</h2>
				<p class="text-sm leading-relaxed text-muted-foreground">
					Controla recetas, stock, órdenes y atención por WhatsApp en un solo lugar, diseñado para operar rápido desde el celular o el mostrador.
				</p>
			</div>

			<div class="space-y-4">
				<div class="flex items-start gap-3.5">
					<div
						class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
					>
						<ShoppingBag class="size-4.5" />
					</div>
					<div class="space-y-0.5">
						<p class="text-sm font-semibold text-foreground">Órdenes, recetas y costos al día</p>
						<p class="text-xs text-muted-foreground">
							Registra ventas inmediatas o encargos con descuento automático de stock.
						</p>
					</div>
				</div>

				<div class="flex items-start gap-3.5">
					<div
						class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
					>
						<MessageSquare class="size-4.5" />
					</div>
					<div class="space-y-0.5">
						<p class="text-sm font-semibold text-foreground">Asistente por WhatsApp con IA</p>
						<p class="text-xs text-muted-foreground">
							Responde consultas de catálogo y arma borradores de pedidos automáticamente.
						</p>
					</div>
				</div>

				<div class="flex items-start gap-3.5">
					<div
						class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"
					>
						<Globe class="size-4.5" />
					</div>
					<div class="space-y-0.5">
						<p class="text-sm font-semibold text-foreground">Tu propia página pública</p>
						<p class="text-xs text-muted-foreground">
							Comparte tu catálogo y horarios en tu enlace <span class="font-mono text-foreground">tu-tienda.giveo.net</span>.
						</p>
					</div>
				</div>
			</div>
		</div>

		<p class="text-xs text-muted-foreground">
			© {new Date().getFullYear()} GiveOS · giveo.net
		</p>
	</aside>

	<!-- Columna de Formulario (Full-bleed en mobile, centrada en Desktop) -->
	<main
		class="flex flex-1 flex-col justify-between px-5 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-8 lg:col-span-7 lg:justify-center lg:px-12 lg:py-12"
	>
		<div class="mx-auto w-full max-w-md space-y-6">
			<!-- Cabecera compacta móvil (< lg) -->
			<div class="flex items-center gap-3 lg:hidden">
				<div
					class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground shadow-2xs"
				>
					<ScanFace class="size-5.5" />
				</div>
				<div>
					<p class="text-base font-bold leading-none tracking-tight text-foreground">GiveOS</p>
					<p class="mt-0.5 text-xs text-muted-foreground">giveo.net</p>
				</div>
			</div>

			{#if !hideModeSwitch}
				<!-- Selector rápido Iniciar Sesión / Crear Cuenta -->
				<div
					class="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/40 p-1"
					role="tablist"
					aria-label="Modo de acceso"
				>
					<a
						href="/login"
						role="tab"
						aria-selected={mode === 'login'}
						class="flex h-10 sm:h-9 items-center justify-center rounded-lg text-xs sm:text-sm font-semibold transition-all {mode ===
						'login'
							? 'bg-background text-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Iniciar sesión
					</a>
					<a
						href="/register"
						role="tab"
						aria-selected={mode === 'register'}
						class="flex h-10 sm:h-9 items-center justify-center rounded-lg text-xs sm:text-sm font-semibold transition-all {mode ===
						'register'
							? 'bg-background text-foreground shadow-2xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Crear cuenta
					</a>
				</div>
			{/if}

			<!-- Título y subtítulo -->
			<div class="space-y-1.5">
				<h1 class="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
				<p class="text-sm text-muted-foreground">{subtitle}</p>
			</div>

			<!-- Contenido del formulario -->
			<div>
				{@render children()}
			</div>
		</div>

		<!-- Pie discreto en mobile -->
		<p class="mt-8 text-center text-xs text-muted-foreground lg:hidden">
			GiveOS · Gestión simple para tu negocio
		</p>
	</main>
</div>
