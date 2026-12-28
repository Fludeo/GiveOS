<script lang="ts">
	import type { AuthUser } from '#lib/features/auth/domain/auth.entity';
	import type { Business } from '#lib/features/businesses/domain/business.entity';
	import { Button } from '#lib/components/ui/button';
	import ThemeToggle from '#lib/components/theme-toggle.svelte';
	import Bell from '@lucide/svelte/icons/bell';
	import LogOut from '@lucide/svelte/icons/log-out';
	import ScanFace from '@lucide/svelte/icons/scan-face';
	import X from '@lucide/svelte/icons/x';
	import { pushStore } from '#lib/features/notifications/ui/push-notifications.svelte';
	import type { AppShellSection, MobileMoreItem } from './app-shell.types';

	let {
		open = $bindable(false),
		activeBusiness,
		user,
		userIdentityLabel,
		roleBadgeLabel,
		openStatus,
		currentSection,
		isAgentsRoute,
		mobileMoreItems,
		onOpenScheduleModal,
		onOpenNotificationsModal,
		onOpenSignOutModal
	}: {
		open: boolean;
		activeBusiness: Business;
		user: AuthUser;
		userIdentityLabel: string;
		roleBadgeLabel: string;
		openStatus: { isOpen: boolean };
		currentSection: AppShellSection;
		isAgentsRoute: boolean;
		mobileMoreItems: MobileMoreItem[];
		onOpenScheduleModal: () => void;
		onOpenNotificationsModal: () => void;
		onOpenSignOutModal: () => void;
	} = $props();
</script>

<!-- Hoja inferior (Bottom Sheet) de Más Opciones en Mobile -->
{#if open}
	<div
		class="fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 backdrop-blur-[1px] lg:hidden"
		role="dialog"
		aria-modal="true"
		aria-labelledby="mobile-more-menu-title"
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label="Cerrar menú"
			onclick={() => (open = false)}
		></button>

		<div
			class="relative z-10 flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-2xl"
		>
			<!-- Encabezado con negocio, tema y notificaciones -->
			<div class="shrink-0 flex items-center justify-between gap-2 border-b border-border px-4 py-3.5">
				<div class="flex min-w-0 items-center gap-2.5">
					<div
						class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground shadow-2xs"
					>
						<ScanFace class="size-5" />
					</div>
					<div class="min-w-0">
						<h2 id="mobile-more-menu-title" class="truncate text-sm font-bold text-foreground">
							{activeBusiness.name}
						</h2>
						<button
							type="button"
							onclick={() => {
								open = false;
								onOpenScheduleModal();
							}}
							class="mt-0.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
						>
							<span
								class="size-2 rounded-full {openStatus.isOpen ? 'bg-emerald-500' : 'bg-red-500'}"
							></span>
							<span>{openStatus.isOpen ? 'Abierto ahora' : 'Cerrado'} · Horarios</span>
						</button>
					</div>
				</div>

				<div class="flex items-center gap-1 shrink-0">
					<button
						type="button"
						onclick={() => {
							open = false;
							onOpenNotificationsModal();
						}}
						title="Notificaciones"
						aria-label="Configurar notificaciones"
						class="relative flex size-9 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
					>
						<Bell class="size-4.5" />
						{#if pushStore.subscribed}
							<span class="absolute top-1.5 right-1.5 size-2 rounded-full bg-emerald-500 ring-2 ring-card"></span>
						{/if}
					</button>
					<ThemeToggle />
					<Button
						type="button"
						variant="ghost"
						size="icon"
						class="size-9 text-muted-foreground hover:text-foreground"
						onclick={() => (open = false)}
						aria-label="Cerrar menú"
					>
						<X class="size-4" />
					</Button>
				</div>
			</div>

			<!-- Secciones adicionales en grilla compacta scrolleable -->
			<div class="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
				<div class="grid grid-cols-2 gap-2">
					{#each mobileMoreItems as item (item.id)}
						{@const Icon = item.icon}
						{@const active = item.id === 'agents' ? (currentSection === 'ai' || isAgentsRoute) : currentSection === item.id}
						<a
							href={item.href}
							onclick={() => (open = false)}
							class="flex items-center gap-2.5 rounded-xl border px-3 py-3 text-sm font-medium transition-colors active:scale-[0.98] {active
								? 'border-primary/40 bg-primary/10 text-primary font-semibold'
								: 'border-border/70 bg-muted/20 text-foreground hover:bg-muted/60'}"
						>
							<div
								class="flex size-8 shrink-0 items-center justify-center rounded-lg {active
									? 'bg-primary/15 text-primary'
									: 'bg-background text-muted-foreground border border-border/60'}"
							>
								<Icon class="size-4 shrink-0" />
							</div>
							<span class="truncate text-xs sm:text-sm leading-tight">{item.mobileLabel}</span>
						</a>
					{/each}
				</div>
			</div>

			<!-- Cuenta y cerrar sesión -->
			<div class="shrink-0 flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3">
				<div class="flex min-w-0 items-center gap-2.5">
					<div
						class="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary"
					>
						{user.name.charAt(0).toUpperCase()}
					</div>
					<div class="min-w-0">
						<p class="truncate text-xs font-semibold text-foreground">{user.name}</p>
						<p class="truncate text-[11px] text-muted-foreground">
							{userIdentityLabel} · {roleBadgeLabel}
						</p>
					</div>
				</div>

				<Button
					type="button"
					variant="ghost"
					size="sm"
					class="h-9 gap-1.5 text-xs text-muted-foreground hover:text-destructive cursor-pointer"
					onclick={() => {
						open = false;
						onOpenSignOutModal();
					}}
				>
					<LogOut class="size-3.5" />
					<span>Salir</span>
				</Button>
			</div>
		</div>
	</div>
{/if}
