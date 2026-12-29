<script lang="ts">
	import { replaceState } from '$app/navigation';
	import { superForm } from 'sveltekit-superforms';
	import type { PageProps } from './$types';
	import {
		createDefaultWeeklySchedule,
		parseWeeklySchedule,
		type DaySchedule
	} from '#lib/features/businesses/domain/business.entity';
	import Clock from '@lucide/svelte/icons/clock';
	import Store from '@lucide/svelte/icons/store';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import AppShell from '#lib/components/layout/app-shell.svelte';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '#lib/components/ui/card';
	import Check from '@lucide/svelte/icons/check';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import { page } from '$app/state';
	import Blocks from '@lucide/svelte/icons/blocks';
	import Users from '@lucide/svelte/icons/users';
	import Truck from '@lucide/svelte/icons/truck';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import WhatsAppSettingsPanel from '#lib/features/integrations/whatsapp/ui/whatsapp-settings-panel.svelte';
	import McpKeySettingsCard from '#lib/features/mcp/ui/mcp-key-settings-card.svelte';
	import TeamSettingsPanel from '#lib/features/businesses/ui/team-settings-panel.svelte';
	import CommerceMethodsPanel from '#lib/features/businesses/ui/commerce-methods-panel.svelte';
	import PlanBillingPanel from '#lib/features/subscriptions/ui/plan-billing-panel.svelte';
	import type {
		DeliveryMethod,
		PaymentMethod
	} from '#lib/features/businesses/domain/commerce-methods.entity';
	import SlugField, { type SlugCheckStatus } from '#lib/features/businesses/ui/slug-field.svelte';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import SettingsScheduleEditor from './_components/settings-schedule-editor.svelte';
	import SettingsGeneralExtras from './_components/settings-general-extras.svelte';
	import SettingsPwaInstallModal from './_components/settings-pwa-install-modal.svelte';

	let { data }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	let notificationTopics = $state<NotificationTopic[]>(data.notificationTopics ?? []);
	// svelte-ignore state_referenced_locally
	let deliveryMethods = $state<DeliveryMethod[]>(data.deliveryMethods ?? []);
	// svelte-ignore state_referenced_locally
	let paymentMethods = $state<PaymentMethod[]>(data.paymentMethods ?? []);
	$effect(() => {
		notificationTopics = data.notificationTopics ?? [];
	});
	$effect(() => {
		deliveryMethods = data.deliveryMethods ?? [];
	});
	$effect(() => {
		paymentMethods = data.paymentMethods ?? [];
	});

	let slugStatus = $state<SlugCheckStatus>('idle');

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, delayed, message } = superForm(data.form, {
		dataType: 'json',
		resetForm: false,
		onSubmit: ({ cancel }) => {
			if ($form.slug?.trim()) {
				if (slugStatus === 'checking') {
					toast.info('Verificando enlace', 'Espera un instante mientras validamos la disponibilidad.');
					cancel();
					return;
				}
				if (slugStatus === 'unavailable' || slugStatus === 'invalid') {
					toast.error('Enlace no disponible', 'Elige un enlace válido y disponible antes de guardar.');
					cancel();
					return;
				}
				$form.slug = $form.slug.trim().replace(/^-+|-+$/g, '');
			}
			$form.openingHours = serializedOpeningHours;
		},
		onResult: ({ result }) => {
			if (result.type === 'success') {
				toast.success('Configuración guardada', 'Los datos del negocio se actualizaron correctamente.');
			} else if (result.type === 'failure') {
				const errMsg =
					(result.data as { error?: string } | undefined)?.error ??
					'Revisa los datos del formulario antes de guardar.';
				toast.error('No se pudo guardar', errMsg);
			}
		}
	});

	type SettingsTab = 'general' | 'schedule' | 'commerce' | 'integrations' | 'team' | 'plan';
	let currentTab = $state<SettingsTab>('general');

	function switchTab(tab: SettingsTab) {
		currentTab = tab;
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href);
			if (tab === 'general') {
				url.searchParams.delete('tab');
			} else {
				url.searchParams.set('tab', tab);
			}
			if (tab !== 'plan') {
				url.searchParams.delete('payment');
			}
			replaceState(url, {});
		}
	}

	// Sincronizar pestaña si viene en el query param (ej: /settings?tab=integrations)
	$effect(() => {
		const tabParam = page.url.searchParams.get('tab');
		if (tabParam === 'plan') {
			currentTab = data.canBilling ? 'plan' : 'general';
		} else if (
			tabParam &&
			['general', 'schedule', 'commerce', 'integrations', 'team'].includes(tabParam)
		) {
			currentTab = tabParam as SettingsTab;
		} else if (currentTab === 'plan' && !data.canBilling) {
			currentTab = 'general';
		}
	});
	let weeklySchedule = $state<DaySchedule[]>(createDefaultWeeklySchedule());

	// Sincronizar campos y horario cuando cambia el negocio activo
	let lastSyncedBusinessId = $state<string | null>(null);
	$effect(() => {
		const b = data.activeBusiness;
		if (b.id !== lastSyncedBusinessId) {
			lastSyncedBusinessId = b.id;
			$form.businessId = b.id;
			$form.name = b.name;
			$form.slug = b.slug ?? '';
			$form.whatsapp = b.whatsapp ?? '';
			$form.description = b.description ?? '';
		}
		const parsed = parseWeeklySchedule(b.openingHours);
		weeklySchedule = parsed ?? createDefaultWeeklySchedule();
	});

	const serializedOpeningHours = $derived(JSON.stringify(weeklySchedule));
</script>

<svelte:head>
	<title>Configuración — {data.activeBusiness.name}</title>
</svelte:head>

<AppShell
	user={data.user}
	activeBusiness={data.activeBusiness}
	businesses={data.businesses}
	currentSection="settings"
	title="Configuración"
	description="Administra la identidad, bloques horarios, entregas, pagos, integraciones, equipo y plan de tu negocio"
>
	<div class="{currentTab === 'plan' ? 'max-w-5xl' : 'max-w-4xl'} space-y-5 sm:space-y-6">
		<!-- Barra de Pestañas Unificada de Configuración (2x3 en mobile cuando incluye Mi Plan, horizontal en sm+) -->
		<div class="sticky top-1.5 sm:top-2 z-20 grid {data.canBilling ? 'grid-cols-3' : 'grid-cols-5'} gap-1 rounded-2xl border border-border bg-card/95 p-1 sm:p-1.5 shadow-xs backdrop-blur-md sm:inline-flex sm:w-auto sm:gap-1.5">
			<button
				type="button"
				onclick={() => switchTab('general')}
				class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1 py-2 text-[10px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
				'general'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Store class="size-4 shrink-0" />
				<span class="truncate sm:hidden">General</span>
				<span class="hidden sm:inline">Datos Generales</span>
			</button>

			<button
				type="button"
				onclick={() => switchTab('schedule')}
				class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1 py-2 text-[10px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
				'schedule'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Clock class="size-4 shrink-0" />
				<span class="truncate sm:hidden">Horarios</span>
				<span class="hidden sm:inline">Horarios de Atención</span>
			</button>

			<button
				type="button"
				onclick={() => switchTab('commerce')}
				class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1 py-2 text-[10px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
				'commerce'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Truck class="size-4 shrink-0" />
				<span class="truncate sm:hidden">Entregas</span>
				<span class="hidden sm:inline">Entregas y Pagos</span>
			</button>

			<button
				type="button"
				onclick={() => switchTab('integrations')}
				class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1 py-2 text-[10px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
				'integrations'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Blocks class="size-4 shrink-0" />
				<span class="truncate sm:hidden">Canales</span>
				<span class="hidden sm:inline">Integraciones</span>
			</button>

			<button
				type="button"
				onclick={() => switchTab('team')}
				class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1 py-2 text-[10px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
				'team'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Users class="size-4 shrink-0" />
				<span class="truncate">Equipo</span>
			</button>

			{#if data.canBilling}
				<button
					type="button"
					onclick={() => switchTab('plan')}
					class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1 py-2 text-[10px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
					'plan'
						? 'bg-primary text-primary-foreground shadow-xs font-semibold'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<CreditCard class="size-4 shrink-0" />
					<span class="truncate">Mi Plan</span>
				</button>
			{/if}
		</div>

		{#if currentTab === 'plan' && data.canBilling}
			<PlanBillingPanel
				businessId={data.activeBusiness.id}
				entitlements={data.entitlements}
				catalog={data.catalog}
				payments={data.payments}
				paymentReturnStatus={data.paymentReturnStatus}
			/>
		{:else if currentTab === 'team'}
			<TeamSettingsPanel
				businessId={data.activeBusiness.id}
				businessSlug={data.activeBusiness.slug}
				currentUserId={data.user.id}
				actorRole={data.activeRole}
			/>
		{:else if currentTab === 'commerce'}
			<CommerceMethodsPanel
				businessId={data.activeBusiness.id}
				currencySymbol={data.activeBusiness.settings?.currencySymbol || '$'}
				bind:deliveryMethods
				bind:paymentMethods
			/>
		{:else if currentTab === 'integrations'}
			<div class="space-y-6">
				<WhatsAppSettingsPanel
					businessId={data.activeBusiness.id}
					zernioConfigured={data.zernioConfigured}
					allowSandbox={data.allowSandbox}
					initialStatus={data.initialWhatsAppSession?.status}
					initialPhone={data.initialWhatsAppSession?.phone}
					initialPushName={data.initialWhatsAppSession?.pushName}
				/>
				<McpKeySettingsCard
					businessId={data.activeBusiness.id}
					initialStatus={data.mcpKeyStatus}
				/>
			</div>
		{:else}
			<Card>
				<CardHeader class="space-y-1 p-4 sm:p-6 sm:pb-4">
					<CardTitle class="text-base sm:text-xl">
						{#if currentTab === 'general'}
							Datos Generales del Negocio
						{:else}
							Horarios de Atención por Día
						{/if}
					</CardTitle>
					<CardDescription class="text-xs sm:text-sm">
						{#if currentTab === 'general'}
							Actualiza la información pública, WhatsApp y descripción de {data.activeBusiness.name}.
						{:else}
							Configura uno o más bloques horarios de apertura y cierre para cada día de la semana.
						{/if}
					</CardDescription>
				</CardHeader>

				<CardContent class="p-4 pt-2 sm:p-6 sm:pt-4">
					<form method="POST" action="?/updateBusiness" use:enhance class="space-y-5 sm:space-y-6">
						<input type="hidden" name="businessId" value={data.activeBusiness.id} />
						<input type="hidden" name="openingHours" value={serializedOpeningHours} />

						<!-- PESTAÑA 1: DATOS GENERALES -->
						<div class={currentTab === 'general' ? 'grid grid-cols-1 gap-4 sm:gap-5 sm:grid-cols-2' : 'hidden'}>
							<div class="space-y-1.5">
								<Label for="set-name">Nombre del negocio</Label>
								<Input
									id="set-name"
									name="name"
									bind:value={$form.name}
									class="h-11 sm:h-10 text-base sm:text-sm"
									required
								/>
							</div>

							<div class="space-y-1.5">
								<Label for="set-whatsapp">WhatsApp de contacto</Label>
								<Input
									id="set-whatsapp"
									name="whatsapp"
									type="tel"
									inputmode="tel"
									bind:value={$form.whatsapp}
									class="h-11 sm:h-10 text-base sm:text-sm"
									required
								/>
							</div>

							<div class="sm:col-span-2">
								<SlugField
									id="set-slug"
									name="slug"
									bind:value={$form.slug}
									businessName={$form.name}
									autoSyncFromName={!data.activeBusiness.slug}
									excludeBusinessId={data.activeBusiness.id}
									initialSlug={data.activeBusiness.slug}
									bind:status={slugStatus}
									error={$errors.slug}
								/>
							</div>

							<div class="space-y-1.5 sm:col-span-2">
								<Label for="set-description">Descripción</Label>
								<textarea
									id="set-description"
									name="description"
									rows={3}
									required
									bind:value={$form.description}
									class="flex w-full rounded-md border border-input bg-transparent px-3 py-2.5 text-base sm:text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
								></textarea>
							</div>
						</div>

						<SettingsScheduleEditor
							bind:weeklySchedule
							visible={currentTab === 'schedule'}
						/>

						<div class="flex justify-end border-t border-border pt-4 sm:pt-5">
							<Button type="submit" disabled={$delayed} class="h-11 sm:h-10 w-full sm:w-auto font-semibold cursor-pointer">
								{#if $delayed}
									<LoaderCircle class="size-4 animate-spin" />
									<span>Guardando...</span>
								{:else}
									<Check class="size-4" />
									<span>Guardar Configuración</span>
								{/if}
							</Button>
						</div>
					</form>
				</CardContent>
			</Card>
		{/if}

		{#if currentTab === 'general'}
			<SettingsGeneralExtras
				businessId={data.activeBusiness.id}
				businessSlug={data.activeBusiness.slug}
				bind:notificationTopics
			/>
		{/if}
	</div>

	<SettingsPwaInstallModal />
</AppShell>
