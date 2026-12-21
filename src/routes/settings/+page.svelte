<script lang="ts">
	import { replaceState } from '$app/navigation';
	import { superForm } from 'sveltekit-superforms';
	import type { PageProps } from './$types';
	import {
		createDefaultWeeklySchedule,
		parseWeeklySchedule,
		type DaySchedule,
		type OperationalCostResource
	} from '#lib/features/businesses/domain/business.entity';
	import { v7 as uuidv7 } from 'uuid';
	import Clock from '@lucide/svelte/icons/clock';
	import Store from '@lucide/svelte/icons/store';
	import Coins from '@lucide/svelte/icons/coins';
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
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Copy from '@lucide/svelte/icons/copy';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import Download from '@lucide/svelte/icons/download';
	import Share from '@lucide/svelte/icons/share';
	import X from '@lucide/svelte/icons/x';
	import { pwaStore } from '#lib/pwa.svelte';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import { page } from '$app/state';
	import Blocks from '@lucide/svelte/icons/blocks';
	import Users from '@lucide/svelte/icons/users';
	import Globe from '@lucide/svelte/icons/globe';
	import Palette from '@lucide/svelte/icons/palette';
	import ThemeToggle from '#lib/components/theme-toggle.svelte';
	import WhatsAppSettingsPanel from '#lib/features/integrations/whatsapp/ui/whatsapp-settings-panel.svelte';
	import McpKeySettingsCard from '#lib/features/mcp/ui/mcp-key-settings-card.svelte';
	import TeamSettingsPanel from '#lib/features/businesses/ui/team-settings-panel.svelte';
	import SlugField, { type SlugCheckStatus } from '#lib/features/businesses/ui/slug-field.svelte';
	import PushSettingsCard from '#lib/features/notifications/ui/push-settings-card.svelte';
	import NotificationTopicsCard from '#lib/features/notifications/ui/notification-topics-card.svelte';
	import type { NotificationTopic } from '#lib/features/notifications/domain/notification-topic.entity';
	import { buildStorefrontUrl, PUBLIC_ROOT_DOMAIN } from '#lib/utils/tenant-host';

	let { data, form: actionForm }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	let notificationTopics = $state<NotificationTopic[]>(data.notificationTopics ?? []);
	$effect(() => {
		notificationTopics = data.notificationTopics ?? [];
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
			$form.settings = {
				...data.activeBusiness.settings,
				operationalCosts
			};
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

	type SettingsTab = 'general' | 'costs' | 'schedule' | 'integrations' | 'team';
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
			replaceState(url, {});
		}
	}

	// Sincronizar pestaña si viene en el query param (ej: /settings?tab=integrations)
	$effect(() => {
		const tabParam = page.url.searchParams.get('tab');
		if (tabParam && ['general', 'costs', 'schedule', 'integrations', 'team'].includes(tabParam)) {
			currentTab = tabParam as SettingsTab;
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
	let operationalCosts = $state<OperationalCostResource[]>([]);

	$effect(() => {
		const saved = data.activeBusiness.settings?.operationalCosts;
		if (Array.isArray(saved) && saved.length > 0) {
			operationalCosts = JSON.parse(JSON.stringify(saved));
		} else {
			operationalCosts = [
				{ id: 'labor_default', name: 'Mano de Obra (Pastelería)', type: 'active', ratePerHour: 50 },
				{ id: 'gas_default', name: 'Gas / Horno Principal', type: 'passive', ratePerHour: 15 }
			];
		}
	});

	function addOperationalCost() {
		operationalCosts.push({
			id: uuidv7(),
			name: '',
			type: 'active',
			ratePerHour: 0
		});
	}

	function removeOperationalCost(index: number) {
		operationalCosts = operationalCosts.filter((_, i) => i !== index);
	}

	const serializedSettings = $derived(
		JSON.stringify({
			...data.activeBusiness.settings,
			operationalCosts
		})
	);

	function toggleDay(dayIndex: number) {
		const target = weeklySchedule[dayIndex];
		target.enabled = !target.enabled;
		if (target.enabled && target.blocks.length === 0) {
			target.blocks = [{ open: '09:00', close: '18:00' }];
		}
	}

	function addBlock(dayIndex: number) {
		const target = weeklySchedule[dayIndex];
		const lastBlock = target.blocks[target.blocks.length - 1];
		const defaultOpen = lastBlock ? '16:00' : '09:00';
		const defaultClose = lastBlock ? '20:00' : '13:00';
		target.blocks.push({ open: defaultOpen, close: defaultClose });
	}

	function removeBlock(dayIndex: number, blockIndex: number) {
		const target = weeklySchedule[dayIndex];
		if (target.blocks.length <= 1) {
			target.enabled = false;
			return;
		}
		target.blocks.splice(blockIndex, 1);
	}

	function copyMondayToWeekdays() {
		const monday = weeklySchedule[0];
		for (let i = 1; i <= 4; i++) {
			weeklySchedule[i].enabled = monday.enabled;
			weeklySchedule[i].blocks = monday.blocks.map((b) => ({
				open: b.open,
				close: b.close
			}));
		}
		toast.info(
			'Horarios replicados',
			'Se copiaron los bloques del Lunes a Martes, Miércoles, Jueves y Viernes. Recuerda guardar la configuración.'
		);
	}

	function applySchedulePreset(preset: 'weekdays' | 'mon_sat') {
		for (let i = 0; i < weeklySchedule.length; i++) {
			const isOpen = preset === 'weekdays' ? i < 5 : i < 6;
			weeklySchedule[i].enabled = isOpen;
			weeklySchedule[i].blocks = isOpen
				? [{ open: '09:00', close: preset === 'weekdays' ? '18:00' : '19:00' }]
				: [];
		}
		toast.info(
			'Plantilla aplicada',
			preset === 'weekdays'
				? 'Horario Lun–Vie 09:00 a 18:00 aplicado. Recuerda guardar los cambios.'
				: 'Horario Lun–Sáb 09:00 a 19:00 aplicado. Recuerda guardar los cambios.'
		);
	}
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
	description="Administra la identidad, costos operativos y bloques horarios por día de tu negocio"
>
	<div class="max-w-4xl space-y-5 sm:space-y-6">
		<!-- Barra de Pestañas Unificada de Configuración (1 fila compacta en mobile, horizontal en sm+) -->
		<div class="sticky top-1.5 sm:top-2 z-20 grid grid-cols-5 gap-1 rounded-2xl border border-border bg-card/95 p-1 sm:p-1.5 shadow-xs backdrop-blur-md sm:inline-flex sm:w-auto sm:gap-1.5">
			<button
				type="button"
				onclick={() => switchTab('general')}
				class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1.5 py-2 text-[11px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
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
				onclick={() => switchTab('costs')}
				class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1.5 py-2 text-[11px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
				'costs'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Coins class="size-4 shrink-0" />
				<span class="truncate sm:hidden">Costos</span>
				<span class="hidden sm:inline">Costos Operativos</span>
			</button>

			<button
				type="button"
				onclick={() => switchTab('schedule')}
				class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1.5 py-2 text-[11px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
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
				onclick={() => switchTab('integrations')}
				class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1.5 py-2 text-[11px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
				'integrations'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Blocks class="size-4 shrink-0" />
				<span class="truncate sm:hidden">Integraciones</span>
				<span class="hidden sm:inline">Integraciones</span>
			</button>

			<button
				type="button"
				onclick={() => switchTab('team')}
				class="flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-xl px-1.5 py-2 text-[11px] sm:px-3.5 sm:text-sm font-medium transition-colors cursor-pointer {currentTab ===
				'team'
					? 'bg-primary text-primary-foreground shadow-xs font-semibold'
					: 'text-muted-foreground hover:text-foreground'}"
			>
				<Users class="size-4 shrink-0" />
				<span class="truncate">Equipo</span>
			</button>
		</div>

		{#if currentTab === 'team'}
			<TeamSettingsPanel
				businessId={data.activeBusiness.id}
				businessSlug={data.activeBusiness.slug}
				currentUserId={data.user.id}
				actorRole={data.activeRole}
			/>
		{:else if currentTab === 'integrations'}
			<div class="space-y-6">
				<WhatsAppSettingsPanel
					businessId={data.activeBusiness.id}
					business={data.activeBusiness}
					zernioConfigured={data.zernioConfigured}
					allowSandbox={data.allowSandbox}
					isLocalDev={data.isLocalDev}
					defaultAiProvider={data.defaultAiProvider}
					catalogProducts={data.botCatalogProducts}
					initialStatus={data.initialWhatsAppSession?.status}
					initialPhone={data.initialWhatsAppSession?.phone}
					initialPushName={data.initialWhatsAppSession?.pushName}
					initialBotSettings={data.botSettings}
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
					{:else if currentTab === 'costs'}
						Costos y Tarifas Operativas
					{:else}
						Horarios de Atención por Día
					{/if}
				</CardTitle>
				<CardDescription class="text-xs sm:text-sm">
					{#if currentTab === 'general'}
						Actualiza la información pública, WhatsApp y descripción de {data.activeBusiness.name}.
					{:else if currentTab === 'costs'}
						Define recursos como mano de obra, gas o electricidad para valorizar tiempos de recetas automáticamente.
					{:else}
						Configura uno o más bloques horarios de apertura y cierre para cada día de la semana.
					{/if}
				</CardDescription>
			</CardHeader>

			<CardContent class="p-4 pt-2 sm:p-6 sm:pt-4">
				<form method="POST" action="?/updateBusiness" use:enhance class="space-y-5 sm:space-y-6">
					<input type="hidden" name="businessId" value={data.activeBusiness.id} />
					<input type="hidden" name="openingHours" value={serializedOpeningHours} />
					<input type="hidden" name="settings" value={serializedSettings} />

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

					<!-- PESTAÑA 2: COSTOS Y TARIFAS OPERATIVAS -->
					<div class={currentTab === 'costs' ? 'space-y-4' : 'hidden'}>
						<div class="flex flex-wrap items-center justify-between gap-2.5">
							<p class="text-xs text-muted-foreground">
								Recursos activos (mano de obra) y pasivos (horno/máquina) utilizados en tus elaboraciones.
							</p>
							<Button
								type="button"
								variant="outline"
								size="sm"
								onclick={addOperationalCost}
								class="h-9 sm:h-8 gap-1.5 cursor-pointer"
							>
								<Plus class="size-3.5" />
								<span>Agregar Recurso</span>
							</Button>
						</div>

						{#if operationalCosts.length === 0}
							<div class="rounded-lg border border-dashed border-border py-8 px-4 text-center text-sm text-muted-foreground">
								No hay recursos ni tarifas configuradas. Agrega tarifas de mano de obra o gas para costear tiempos de producción.
							</div>
						{:else}
							<div class="space-y-3">
								{#each operationalCosts as cost, idx (cost.id || idx)}
									<div class="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2.5">
										<div class="flex items-center justify-between gap-2 sm:hidden">
											<span class="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
												Recurso #{idx + 1}
											</span>
											<Button
												type="button"
												variant="ghost"
												size="sm"
												class="h-8 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive gap-1 cursor-pointer"
												onclick={() => removeOperationalCost(idx)}
												aria-label="Eliminar tarifa"
											>
												<Trash2 class="size-3.5" />
												<span>Quitar</span>
											</Button>
										</div>

										<div class="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
											<div class="sm:col-span-5 space-y-1">
												<Label class="text-xs text-muted-foreground">Nombre del recurso</Label>
												<Input
													bind:value={cost.name}
													placeholder="Ej: Mano de Obra, Gas Horno, Luz"
													class="h-10 sm:h-9 text-base sm:text-sm bg-background"
													required
												/>
											</div>
											<div class="sm:col-span-3 space-y-1">
												<Label class="text-xs text-muted-foreground">Tipo de tiempo</Label>
												<select
													bind:value={cost.type}
													class="flex h-10 sm:h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-base sm:text-sm shadow-xs transition-[color,box-shadow] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
												>
													<option value="active">Activo (Mano de obra)</option>
													<option value="passive">Pasivo (Horno / Máquina)</option>
												</select>
											</div>
											<div class="sm:col-span-3 space-y-1">
												<Label class="text-xs text-muted-foreground">Tarifa ($ / hora)</Label>
												<div class="relative">
													<span class="absolute left-3 top-2.5 sm:top-2 text-xs text-muted-foreground">$</span>
													<Input
														type="number"
														step="0.01"
														min="0"
														bind:value={cost.ratePerHour}
														class="h-10 sm:h-9 pl-7 text-base sm:text-sm bg-background font-mono"
														required
													/>
												</div>
											</div>
											<div class="hidden sm:flex sm:col-span-1 justify-end">
												<Button
													type="button"
													variant="ghost"
													size="icon"
													class="size-9 text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
													onclick={() => removeOperationalCost(idx)}
													aria-label="Eliminar tarifa"
												>
													<Trash2 class="size-4" />
												</Button>
											</div>
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</div>

					<!-- PESTAÑA 3: BLOQUES HORARIOS POR DÍA -->
					<div class={currentTab === 'schedule' ? 'space-y-4' : 'hidden'}>
						<div class="flex flex-wrap items-center justify-between gap-2">
							<div class="flex flex-wrap items-center gap-1.5">
								<Button
									type="button"
									variant="outline"
									size="sm"
									class="h-8 text-xs cursor-pointer"
									onclick={() => applySchedulePreset('weekdays')}
								>
									Lun–Vie 9–18
								</Button>
								<Button
									type="button"
									variant="outline"
									size="sm"
									class="h-8 text-xs cursor-pointer"
									onclick={() => applySchedulePreset('mon_sat')}
								>
									Lun–Sáb 9–19
								</Button>
							</div>
							<Button
								type="button"
								variant="outline"
								size="sm"
								class="h-8 text-xs gap-1.5 cursor-pointer"
								onclick={copyMondayToWeekdays}
							>
								<Copy class="size-3.5" />
								<span>Copiar Lunes a Lun–Vie</span>
							</Button>
						</div>

						<div class="divide-y divide-border rounded-xl border border-border bg-background">
							{#each weeklySchedule as dayItem, dayIdx (dayItem.day)}
								<div class="flex flex-col gap-3 p-3.5 sm:p-4 sm:flex-row sm:items-start sm:justify-between">
									<div class="flex items-center justify-between gap-3 sm:w-44 sm:justify-start sm:pt-1.5">
										<div class="flex items-center gap-2.5">
											<button
												type="button"
												role="switch"
												aria-label="Alternar atención el día {dayItem.label}"
												aria-checked={dayItem.enabled}
												onclick={() => toggleDay(dayIdx)}
												class="relative inline-flex h-6 w-11 sm:h-5 sm:w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors {dayItem.enabled
													? 'bg-primary'
													: 'bg-muted-foreground/30'}"
											>
												<span
													class="inline-block size-4 sm:size-3.5 transform rounded-full bg-background transition-transform {dayItem.enabled
														? 'translate-x-5.5 sm:translate-x-4'
														: 'translate-x-1'}"
												></span>
											</button>
											<span class="text-sm font-medium {dayItem.enabled ? 'text-foreground' : 'text-muted-foreground'}">
												{dayItem.label}
											</span>
										</div>

										{#if !dayItem.enabled}
											<span class="text-xs italic text-muted-foreground sm:hidden">Cerrado</span>
										{/if}
									</div>

									{#if dayItem.enabled}
										<div class="flex flex-1 flex-col gap-2.5">
											{#each dayItem.blocks as block, blockIdx (blockIdx)}
												<div class="flex flex-wrap items-center gap-2">
													<input
														type="time"
														aria-label="{dayItem.label} bloque {blockIdx + 1} apertura"
														bind:value={block.open}
														class="flex h-10 sm:h-9 rounded-md border border-input bg-background px-2.5 py-1 font-mono text-base sm:text-xs shadow-xs"
													/>
													<span class="text-xs text-muted-foreground">a</span>
													<input
														type="time"
														aria-label="{dayItem.label} bloque {blockIdx + 1} cierre"
														bind:value={block.close}
														class="flex h-10 sm:h-9 rounded-md border border-input bg-background px-2.5 py-1 font-mono text-base sm:text-xs shadow-xs"
													/>

													<Button
														type="button"
														variant="ghost"
														size="icon"
														class="size-9 sm:size-8 text-muted-foreground hover:text-destructive cursor-pointer"
														onclick={() => removeBlock(dayIdx, blockIdx)}
													>
														<Trash2 class="size-4 sm:size-3.5" />
													</Button>

													{#if blockIdx === dayItem.blocks.length - 1}
														<Button
															type="button"
															variant="outline"
															size="sm"
															class="h-9 sm:h-8 px-2.5 text-xs cursor-pointer"
															onclick={() => addBlock(dayIdx)}
														>
															<Plus class="size-3.5" />
															<span>Bloque</span>
														</Button>
													{/if}
												</div>
											{/each}
										</div>
									{:else}
										<div class="hidden sm:flex flex-1 items-center justify-between pt-1">
											<span class="text-xs italic text-muted-foreground">Cerrado</span>
											<Button
												type="button"
												variant="ghost"
												size="sm"
												class="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
												onclick={() => toggleDay(dayIdx)}
											>
												<Plus class="size-3" />
												<span>Habilitar día</span>
											</Button>
										</div>
									{/if}
								</div>
							{/each}
						</div>
					</div>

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

		<!-- Página Pública, Instalación PWA y Sistema de Diseño UI -->
		{#if currentTab === 'general'}
			{#if data.activeBusiness.slug}
				{@const publicHref = buildStorefrontUrl(data.activeBusiness.slug, page.url.origin)}
				{@const canonicalDisplay = `https://${data.activeBusiness.slug}.${PUBLIC_ROOT_DOMAIN}`}
				<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
					<div class="flex items-start gap-3">
						<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
							<Globe class="size-5" />
						</div>
						<div class="space-y-0.5">
							<h4 class="text-sm font-bold text-foreground">Página Pública de tu Tienda</h4>
							<p class="font-mono text-xs text-muted-foreground break-all">
								{canonicalDisplay}
							</p>
						</div>
					</div>
					<div class="flex w-full sm:w-auto flex-wrap items-center gap-2">
						<Button
							type="button"
							variant="outline"
							size="sm"
							onclick={async () => {
								try {
									await navigator.clipboard.writeText(canonicalDisplay);
									toast.success('Enlace copiado', canonicalDisplay);
								} catch {
									toast.info('Tu enlace público', canonicalDisplay);
								}
							}}
							class="flex-1 sm:flex-initial gap-1.5 shadow-2xs"
						>
							<Copy class="size-3.5" />
							<span>Copiar enlace</span>
						</Button>
						<Button
							href={publicHref}
							target="_blank"
							rel="noopener noreferrer"
							variant="default"
							size="sm"
							class="flex-1 sm:flex-initial gap-1.5 shadow-2xs"
						>
							<span>Ver página</span>
							<ExternalLink class="size-3.5" />
						</Button>
					</div>
				</div>
			{/if}

			<NotificationTopicsCard
				businessId={data.activeBusiness.id}
				bind:topics={notificationTopics}
			/>

			<PushSettingsCard businessId={data.activeBusiness.id} topics={notificationTopics} />

			<!-- Apariencia / Tema Claro y Oscuro -->
			<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
				<div class="flex items-start gap-3">
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
						<Palette class="size-5" />
					</div>
					<div class="space-y-0.5">
						<h4 class="text-sm font-bold text-foreground">Apariencia</h4>
						<p class="text-xs text-muted-foreground">
							Alterna entre modo claro y modo oscuro para toda la aplicación y la barra de la PWA.
						</p>
					</div>
				</div>
				<div class="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-2.5 py-1">
					<span class="text-xs font-medium text-muted-foreground">Tema</span>
					<ThemeToggle />
				</div>
			</div>

			<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
				<div class="flex items-start gap-3">
					<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-secondary">
						<Smartphone class="size-5" />
					</div>
					<div class="space-y-0.5">
						<div class="flex items-center gap-2">
							<h4 class="text-sm font-bold text-foreground">Aplicación Móvil y Escritorio (PWA)</h4>
							{#if pwaStore.isStandalone}
								<span class="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-success/90">
									Instalada
								</span>
							{/if}
						</div>
						<p class="text-xs text-muted-foreground">
							{#if pwaStore.isStandalone}
								Estás ejecutando GiveOS como aplicación nativa a pantalla completa.
							{:else}
								Instala GiveOS en tu celular, tablet o PC para abrirla desde tu inicio a pantalla completa.
							{/if}
						</p>
					</div>
				</div>
				{#if !pwaStore.isStandalone}
					<Button
						type="button"
						variant="default"
						size="sm"
						onclick={() => pwaStore.triggerInstall()}
						class="gap-1.5 shadow-2xs w-full sm:w-auto"
					>
						<Download class="size-3.5" />
						<span>Instalar GiveOS</span>
					</Button>
				{/if}
			</div>

			<div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-border bg-card/60 p-5">
				<div class="space-y-0.5">
					<h4 class="text-sm font-bold text-foreground">Catálogo del Sistema de Diseño UI</h4>
					<p class="text-xs text-muted-foreground">
						Vista centralizada con todos los componentes disponibles, tokens de color, tablas y estados interactivos.
					</p>
				</div>
				<Button variant="outline" size="sm" href="/ui-design" class="gap-1.5 shadow-2xs">
					<span>Explorar /ui-design</span>
					<ExternalLink class="size-3.5" />
				</Button>
			</div>
		{/if}
	</div>

	{#if pwaStore.showManualInstructionsModal}
		<div
			class="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[1px]"
			role="dialog"
			aria-modal="true"
			aria-labelledby="pwa-modal-title"
		>
			<div class="w-full max-w-md overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
				<div class="flex items-start justify-between gap-4 border-b border-border p-5">
					<div class="flex items-center gap-3">
						<div class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-secondary">
							<Smartphone class="size-5" />
						</div>
						<div>
							<h2 id="pwa-modal-title" class="text-base font-bold text-foreground">
								Instalar GiveOS en tu dispositivo
							</h2>
							<p class="text-xs text-muted-foreground">
								Tu navegador requiere confirmar desde su menú nativo
							</p>
						</div>
					</div>
					<Button
						type="button"
						size="icon"
						variant="ghost"
						class="size-8 text-muted-foreground hover:text-foreground"
						onclick={() => (pwaStore.showManualInstructionsModal = false)}
					>
						<X class="size-4" />
					</Button>
				</div>

				<div class="space-y-3 p-5 text-xs text-foreground">
					{#if pwaStore.isIos}
						<div class="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2">
							<p class="font-bold text-sm flex items-center gap-2">
								<Share class="size-4 text-primary" />
								<span>En iPhone / iPad (Safari):</span>
							</p>
							<ol class="list-decimal pl-5 space-y-1.5 text-muted-foreground">
								<li>Toca el botón <strong class="text-foreground">Compartir</strong> en la barra de Safari.</li>
								<li>Selecciona <strong class="text-foreground">"Agregar a Inicio"</strong>.</li>
								<li>Toca <strong class="text-foreground">"Agregar"</strong> arriba a la derecha.</li>
							</ol>
						</div>
					{:else}
						<div class="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2">
							<p class="font-bold text-sm flex items-center gap-2">
								<Download class="size-4 text-primary" />
								<span>En Chrome / Edge / Android:</span>
							</p>
							<ol class="list-decimal pl-5 space-y-1.5 text-muted-foreground">
								<li>Si ya está instalada, búscala en tu escritorio o cajón de apps como <strong class="text-foreground">GiveOS</strong>.</li>
								<li>O haz clic en el ícono de <strong class="text-foreground">Instalar</strong> en el extremo derecho de la barra de direcciones (o en el menú <strong class="text-foreground">⋮ → Instalar GiveOS</strong>).</li>
							</ol>
						</div>
					{/if}
				</div>

				<div class="flex justify-end border-t border-border bg-muted/20 px-5 py-3">
					<Button
						type="button"
						size="sm"
						onclick={() => (pwaStore.showManualInstructionsModal = false)}
					>
						Entendido
					</Button>
				</div>
			</div>
		</div>
	{/if}
</AppShell>
