<script lang="ts">
	import { enhance } from '$app/forms';
	import type { Business, parseWeeklySchedule, getBusinessOpenStatus } from '#lib/features/businesses/domain/business.entity';
	import { Badge } from '#lib/components/ui/badge';
	import { Button } from '#lib/components/ui/button';
	import LogOut from '@lucide/svelte/icons/log-out';
	import X from '@lucide/svelte/icons/x';
	import PushSettingsCard from '#lib/features/notifications/ui/push-settings-card.svelte';

	let {
		showScheduleModal = $bindable(false),
		showSignOutModal = $bindable(false),
		showNotificationsModal = $bindable(false),
		activeBusiness,
		userIdentityLabel,
		openStatus,
		parsedSchedule,
		canSettings
	}: {
		showScheduleModal: boolean;
		showSignOutModal: boolean;
		showNotificationsModal: boolean;
		activeBusiness: Business;
		userIdentityLabel: string;
		openStatus: ReturnType<typeof getBusinessOpenStatus>;
		parsedSchedule: ReturnType<typeof parseWeeklySchedule>;
		canSettings: boolean;
	} = $props();

	let isSigningOut = $state(false);
</script>

<!-- Modal de Horarios de Atención -->
{#if showScheduleModal}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="schedule-modal-title"
	>
		<div class="w-full max-w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl">
			<div class="flex items-start justify-between gap-4 border-b border-border p-5">
				<div class="space-y-1">
					<div class="flex items-center gap-2">
						<span
							class="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-foreground"
						>
							<span
								class="size-2 rounded-full {openStatus.isOpen ? 'bg-emerald-500' : 'bg-red-500'}"
							></span>
							<span>{openStatus.isOpen ? 'Abierto ahora' : 'Cerrado ahora'}</span>
						</span>
					</div>
					<h2 id="schedule-modal-title" class="text-lg font-bold text-foreground">
						Horarios de {activeBusiness.name}
					</h2>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-8 text-muted-foreground hover:text-foreground"
					onclick={() => (showScheduleModal = false)}
					title="Cerrar"
				>
					<X class="size-4" />
				</Button>
			</div>

			<div class="space-y-3 p-5">
				{#if parsedSchedule}
					<div class="divide-y divide-border/60 rounded-xl border border-border bg-background">
						{#each parsedSchedule as dayItem (dayItem.day)}
							{@const isToday = dayItem.day === openStatus.todayKey}
							<div
								class="flex items-center justify-between gap-3 px-4 py-2.5 text-xs {isToday
									? 'bg-primary/5 font-semibold'
									: ''}"
							>
								<div class="flex items-center gap-2">
									<span class="text-foreground">{dayItem.label}</span>
									{#if isToday}
										<Badge variant="secondary" class="px-1.5 py-0 text-[10px]">Hoy</Badge>
									{/if}
								</div>

								{#if dayItem.enabled && dayItem.blocks.length > 0}
									<span class="font-mono text-foreground">
										{dayItem.blocks.map((b) => `${b.open}–${b.close}`).join(' / ')}
									</span>
								{:else}
									<span class="italic text-muted-foreground">Cerrado</span>
								{/if}
							</div>
						{/each}
					</div>
				{:else}
					<p class="text-sm text-muted-foreground">
						{activeBusiness.openingHours || 'Sin horarios configurados.'}
					</p>
				{/if}
			</div>

			<div class="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-5 py-3.5">
				{#if canSettings}
					<Button
						href="/settings"
						variant="outline"
						size="sm"
						onclick={() => (showScheduleModal = false)}
					>
						Editar horarios
					</Button>
				{:else}
					<span></span>
				{/if}
				<Button type="button" size="sm" onclick={() => (showScheduleModal = false)}>
					Cerrar
				</Button>
			</div>
		</div>
	</div>
{/if}

<!-- Modal de Confirmación para Cerrar Sesión -->
{#if showSignOutModal}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-foreground/40 p-0 sm:p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="signout-modal-title"
	>
		<div class="w-full max-w-full sm:max-w-sm overflow-hidden rounded-t-2xl sm:rounded-2xl border-t sm:border border-border bg-card shadow-xl">
			<div class="flex items-start justify-between gap-4 border-b border-border p-5">
				<div class="flex items-center gap-3">
					<div
						class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive"
					>
						<LogOut class="size-5" />
					</div>
					<div>
						<h2 id="signout-modal-title" class="text-base font-bold text-foreground">
							¿Cerrar sesión?
						</h2>
						<p class="text-xs text-muted-foreground truncate max-w-[180px]">
							{userIdentityLabel}
						</p>
					</div>
				</div>
				<Button
					type="button"
					size="icon"
					variant="ghost"
					class="size-8 text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={() => (showSignOutModal = false)}
					title="Cerrar"
					disabled={isSigningOut}
				>
					<X class="size-4" />
				</Button>
			</div>

			<div class="p-5 text-xs text-muted-foreground">
				¿Estás seguro de que deseas salir? Tendrás que volver a iniciar sesión para ingresar al sistema.
			</div>

			<div class="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-5 py-3.5">
				<Button
					type="button"
					variant="outline"
					size="sm"
					onclick={() => (showSignOutModal = false)}
					disabled={isSigningOut}
				>
					Cancelar
				</Button>
				<form
					method="POST"
					action="/?/signOut"
					use:enhance={() => {
						isSigningOut = true;
						return async ({ update }) => {
							await update();
							isSigningOut = false;
							showSignOutModal = false;
						};
					}}
				>
					<Button
						type="submit"
						variant="destructive"
						size="sm"
						class="gap-1.5 font-semibold cursor-pointer"
						disabled={isSigningOut}
					>
						<LogOut class="size-3.5" />
						<span>{isSigningOut ? 'Saliendo...' : 'Cerrar sesión'}</span>
					</Button>
				</form>
			</div>
		</div>
	</div>
{/if}

{#if showNotificationsModal}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[1px]"
		role="dialog"
		aria-modal="true"
		aria-labelledby="notifications-modal-title"
	>
		<button
			type="button"
			class="fixed inset-0 cursor-default"
			aria-label="Cerrar notificaciones"
			onclick={() => (showNotificationsModal = false)}
		></button>
		<div class="relative z-10 w-full max-w-lg rounded-2xl border border-border bg-background p-4 sm:p-5 shadow-2xl space-y-3">
			<div class="flex items-center justify-between gap-2">
				<h2 id="notifications-modal-title" class="text-base font-bold text-foreground">
					Notificaciones
				</h2>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					class="size-8 text-muted-foreground hover:text-foreground cursor-pointer"
					onclick={() => (showNotificationsModal = false)}
					aria-label="Cerrar"
				>
					<X class="size-4" />
				</Button>
			</div>

			<PushSettingsCard businessId={activeBusiness?.id} />
		</div>
	</div>
{/if}
