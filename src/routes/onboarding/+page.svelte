<script lang="ts">
	import { onMount } from 'svelte';
	import { superForm } from 'sveltekit-superforms';
	import type { PageProps } from './$types';
	import {
		createDefaultWeeklySchedule,
		formatWeeklyScheduleSummary,
		getBusinessOpenStatus,
		validateWeeklySchedule,
		type DaySchedule
	} from '#lib/features/businesses/domain/business.entity';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { Badge } from '#lib/components/ui/badge';
	import { Switch } from '#lib/components/ui/switch';
	import { toast } from '#lib/components/ui/toast/toast.svelte';
	import ScanFace from '@lucide/svelte/icons/scan-face';
	import Check from '@lucide/svelte/icons/check';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Copy from '@lucide/svelte/icons/copy';
	import Clock from '@lucide/svelte/icons/clock';
	import MessageCircle from '@lucide/svelte/icons/message-circle';
	import Globe from '@lucide/svelte/icons/globe';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import SlugField, { type SlugCheckStatus } from '#lib/features/businesses/ui/slug-field.svelte';

	let { data, form: actionForm }: PageProps = $props();

	let slugStatus = $state<SlugCheckStatus>('idle');
	let currentStep = $state<1 | 2>(1);
	let stepError = $state<string | null>(null);
	let detectedTimezone = $state('');
	let activeSchedulePreset = $state<'weekdays' | 'mon-sat' | 'everyday' | 'custom'>('mon-sat');
	let showCustomSchedule = $state(false);

	let weeklySchedule = $state<DaySchedule[]>(createDefaultWeeklySchedule());

	const TOTAL_STEPS = 2;
	const MAX_DESCRIPTION_LENGTH = 220;

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, delayed, message } = superForm(data.form, {
		onSubmit: ({ cancel }) => {
			if (currentStep === 1) {
				cancel();
				nextStep();
				return;
			}
			if (slugStatus === 'checking') {
				stepError = 'Espera un instante mientras verificamos si tu enlace está disponible.';
				cancel();
				return;
			}
			if (slugStatus !== 'available') {
				stepError = 'Elige un enlace disponible para tu página antes de finalizar.';
				currentStep = 1;
				cancel();
				return;
			}
			const validationErr = validateWeeklySchedule(weeklySchedule);
			if (validationErr) {
				stepError = validationErr;
				cancel();
				return;
			}
			$form.slug = ($form.slug ?? '').trim().replace(/^-+|-+$/g, '');
			$form.openingHours = serializedOpeningHours;
			$form.timezone = detectedTimezone;
		}
	});

	onMount(() => {
		try {
			detectedTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
		} catch {
			detectedTimezone = '';
		}
	});

	const serializedOpeningHours = $derived(JSON.stringify(weeklySchedule));
	const schedulePreview = $derived(formatWeeklyScheduleSummary(serializedOpeningHours));
	const liveOpenStatus = $derived(getBusinessOpenStatus(serializedOpeningHours));

	const progressPercent = $derived((currentStep / TOTAL_STEPS) * 100);

	const previewInitials = $derived.by(() => {
		const raw = ($form.name || '').trim();
		if (!raw) return 'TU';
		const parts = raw.split(/\s+/).filter(Boolean);
		if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
		return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
	});

	const canProceedStep1 = $derived(
		Boolean(
			$form.name?.trim().length >= 2 &&
				$form.slug?.trim().length >= 3 &&
				slugStatus === 'available' &&
				$form.whatsapp?.trim()
		)
	);

	function applySchedulePreset(preset: 'weekdays' | 'mon-sat' | 'everyday') {
		activeSchedulePreset = preset;
		const base = createDefaultWeeklySchedule();
		if (preset === 'weekdays') {
			weeklySchedule = base.map((d, idx) => ({
				...d,
				enabled: idx < 5,
				blocks: [{ open: '09:00', close: '18:00' }]
			}));
		} else if (preset === 'mon-sat') {
			weeklySchedule = base.map((d, idx) => ({
				...d,
				enabled: idx < 6,
				blocks: [{ open: '09:00', close: idx === 5 ? '13:00' : '18:00' }]
			}));
		} else {
			weeklySchedule = base.map((d) => ({
				...d,
				enabled: true,
				blocks: [{ open: '09:00', close: '20:00' }]
			}));
		}
		stepError = null;
	}

	function setDayEnabled(dayIndex: number, enabled: boolean) {
		activeSchedulePreset = 'custom';
		const target = weeklySchedule[dayIndex];
		target.enabled = enabled;
		if (target.enabled && target.blocks.length === 0) {
			target.blocks = [{ open: '09:00', close: '18:00' }];
		}
	}

	function addBlock(dayIndex: number) {
		activeSchedulePreset = 'custom';
		const target = weeklySchedule[dayIndex];
		const lastBlock = target.blocks[target.blocks.length - 1];
		const defaultOpen = lastBlock ? '16:00' : '09:00';
		const defaultClose = lastBlock ? '20:00' : '13:00';
		target.blocks.push({ open: defaultOpen, close: defaultClose });
	}

	function removeBlock(dayIndex: number, blockIndex: number) {
		activeSchedulePreset = 'custom';
		const target = weeklySchedule[dayIndex];
		if (target.blocks.length <= 1) {
			target.enabled = false;
			return;
		}
		target.blocks.splice(blockIndex, 1);
	}

	function copyMondayToWeekdays() {
		activeSchedulePreset = 'custom';
		const monday = weeklySchedule[0];
		for (let i = 1; i <= 4; i++) {
			weeklySchedule[i].enabled = monday.enabled;
			weeklySchedule[i].blocks = monday.blocks.map((b) => ({
				open: b.open,
				close: b.close
			}));
		}
		toast.info('Horarios copiados', 'Se aplicaron los turnos del Lunes de Martes a Viernes.');
	}

	function scrollTopSmooth() {
		if (typeof window !== 'undefined') {
			window.scrollTo({ top: 0, behavior: 'smooth' });
		}
	}

	function nextStep() {
		stepError = null;
		if (currentStep === 1) {
			if (!$form.name?.trim() || $form.name.trim().length < 2) {
				stepError = 'Ingresa un nombre comercial de al menos 2 caracteres.';
				return;
			}
			if (!$form.slug?.trim()) {
				stepError = 'Define la dirección web de tu tienda.';
				return;
			}
			if (slugStatus === 'checking') {
				stepError = 'Espera un instante mientras verificamos si el enlace está disponible.';
				return;
			}
			if (slugStatus !== 'available') {
				stepError = 'El enlace elegido no está disponible o no es válido. Prueba con otro.';
				return;
			}
			if (!$form.whatsapp?.trim()) {
				stepError = 'Ingresa el número de WhatsApp principal de atención.';
				return;
			}
			currentStep = 2;
			scrollTopSmooth();
		}
	}

	function prevStep() {
		stepError = null;
		if (currentStep > 1) {
			currentStep = 1;
			scrollTopSmooth();
		}
	}

	function handleStep1KeyDown(e: KeyboardEvent, nextFocusId?: string) {
		if (e.key === 'Enter' && currentStep === 1) {
			e.preventDefault();
			if (nextFocusId && typeof document !== 'undefined') {
				const nextEl = document.getElementById(nextFocusId) as HTMLElement | null;
				if (nextEl) {
					nextEl.focus();
					return;
				}
			}
			nextStep();
		}
	}

	const visibleError = $derived(
		stepError ??
			$message ??
			(actionForm && typeof actionForm === 'object' && 'error' in actionForm
				? String((actionForm as { error?: unknown }).error ?? '')
				: null)
	);
</script>

<svelte:head>
	<title>Configura tu negocio — GiveOS</title>
</svelte:head>

<div class="flex min-h-dvh flex-col bg-background lg:bg-muted/20">
	<!-- Cabecera superior limpia (Mobile + Desktop) -->
	<header
		class="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-md pt-[env(safe-area-inset-top)]"
	>
		<div class="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
			<div class="flex items-center gap-2.5 min-w-0">
				<div
					class="flex size-8 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground shadow-2xs"
				>
					<ScanFace class="size-4.5" />
				</div>
				<div class="min-w-0">
					<p class="text-sm font-bold leading-none text-foreground">GiveOS</p>
					<p class="mt-0.5 text-[11px] text-muted-foreground">
						Paso {currentStep} de {TOTAL_STEPS} · {currentStep === 1 ? 'Tu negocio' : 'Horarios'}
					</p>
				</div>
			</div>

			<div class="flex items-center gap-2 sm:gap-3">
				<span class="hidden text-xs text-muted-foreground sm:inline truncate max-w-[200px]">
					{data.user.email}
				</span>
				<form method="POST" action="/?/signOut">
					<Button
						type="submit"
						variant="ghost"
						size="sm"
						class="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-destructive cursor-pointer"
						title="Cambiar de cuenta o cerrar sesión"
					>
						<LogOut class="size-3.5" />
						<span>Salir</span>
					</Button>
				</form>
			</div>
		</div>

		<!-- Barra de progreso continua -->
		<div class="h-1 w-full bg-muted">
			<div
				class="h-full bg-primary transition-all duration-300 ease-out"
				style="width: {progressPercent}%"
			></div>
		</div>
	</header>

	<!-- Cuerpo principal: 1 columna full-bleed en mobile, Split-Screen 7/5 en desktop -->
	<main class="mx-auto flex w-full max-w-6xl flex-1 flex-col lg:grid lg:grid-cols-12 lg:gap-10 lg:px-8 lg:py-10">
		<!-- Columna Izquierda: Formulario -->
		<div class="flex flex-1 flex-col lg:col-span-7">
			<form
				id="onboarding-form"
				method="POST"
				use:enhance
				class="flex flex-1 flex-col lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:shadow-xs"
			>
				<input type="hidden" name="openingHours" value={serializedOpeningHours} />
				<input type="hidden" name="timezone" value={detectedTimezone} />

				<div class="flex-1 space-y-6 px-4 pt-6 pb-8 sm:px-6 lg:p-8">
					<!-- Título del paso -->
					<div class="space-y-1.5">
						{#if currentStep === 1}
							<h1 class="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
								Crea la identidad de tu negocio
							</h1>
							<p class="text-sm text-muted-foreground">
								Con estos datos armamos tu panel de gestión y tu página pública en minutos.
							</p>
						{:else}
							<h1 class="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
								Define tus horarios de atención
							</h1>
							<p class="text-sm text-muted-foreground">
								Elige una plantilla rápida y finaliza, o personaliza día por día. Podrás editarlo luego en Configuración.
							</p>
						{/if}
					</div>

					<!-- Banner de error accesible -->
					{#if visibleError}
						<div
							role="alert"
							class="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
						>
							{visibleError}
						</div>
					{/if}

					<!-- PASO 1: IDENTIDAD, SLUG, WHATSAPP Y DESCRIPCIÓN -->
					<div class="space-y-5" class:hidden={currentStep !== 1}>
						<div class="space-y-2">
							<Label for="step-name">Nombre del negocio</Label>
							<Input
								id="step-name"
								name="name"
								type="text"
								enterkeyhint="next"
								autocomplete="organization"
								placeholder="Ej. Atelier Dulce"
								bind:value={$form.name}
								onkeydown={(e) => handleStep1KeyDown(e, 'step-wa')}
								class="h-11 sm:h-10 text-base sm:text-sm"
							/>
							{#if $errors.name}
								<p class="text-xs text-destructive">{$errors.name}</p>
							{/if}
						</div>

						<SlugField
							id="step-slug"
							name="slug"
							bind:value={$form.slug}
							businessName={$form.name}
							autoSyncFromName={true}
							bind:status={slugStatus}
							error={$errors.slug}
							required
						/>

						<div class="space-y-2">
							<Label for="step-wa">WhatsApp de atención</Label>
							<Input
								id="step-wa"
								name="whatsapp"
								type="tel"
								inputmode="tel"
								enterkeyhint="go"
								autocomplete="tel"
								placeholder="+54 9 11 1234-5678"
								bind:value={$form.whatsapp}
								onkeydown={(e) => handleStep1KeyDown(e)}
								class="h-11 sm:h-10 text-base sm:text-sm"
							/>
							{#if $errors.whatsapp}
								<p class="text-xs text-destructive">{$errors.whatsapp}</p>
							{:else}
								<p class="text-xs text-muted-foreground">
									Incluye código de país. Se usará para tu botón de pedidos y el bot de WhatsApp.
								</p>
							{/if}
						</div>

						<div class="space-y-2">
							<div class="flex items-center justify-between gap-2">
								<Label for="step-desc">
									Descripción corta <span class="font-normal text-muted-foreground">(opcional)</span>
								</Label>
								<span class="text-[11px] font-mono text-muted-foreground">
									{($form.description || '').length}/{MAX_DESCRIPTION_LENGTH}
								</span>
							</div>
							<textarea
								id="step-desc"
								name="description"
								rows={3}
								maxlength={MAX_DESCRIPTION_LENGTH}
								placeholder="Ej. Tortas de autor, pastelería artesanal y desayunos por encargo."
								bind:value={$form.description}
								class="flex w-full rounded-md border border-input bg-transparent px-3 py-2.5 text-base sm:text-sm shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none"
							></textarea>
							{#if $errors.description}
								<p class="text-xs text-destructive">{$errors.description}</p>
							{/if}
						</div>
					</div>

					<!-- PASO 2: HORARIOS CON PRESETS + PERSONALIZACIÓN PROGRESIVA -->
					<div class="space-y-5" class:hidden={currentStep !== 2}>
						<!-- Presets rápidos de 1 toque -->
						<div class="space-y-2">
							<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
								<Sparkles class="size-3.5 text-primary" />
								<span>Plantillas rápidas</span>
							</span>

							<div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
								<button
									type="button"
									onclick={() => applySchedulePreset('weekdays')}
									class="flex flex-col items-start rounded-xl border px-3.5 py-3 sm:py-2.5 text-left transition-colors cursor-pointer {activeSchedulePreset ===
									'weekdays'
										? 'border-primary bg-primary/8 text-foreground ring-1 ring-primary/20'
										: 'border-border bg-background hover:bg-muted/40 text-muted-foreground'}"
								>
									<span class="text-xs font-bold text-foreground">Lun a Vie</span>
									<span class="font-mono text-[11px] text-muted-foreground">09:00 – 18:00</span>
								</button>

								<button
									type="button"
									onclick={() => applySchedulePreset('mon-sat')}
									class="flex flex-col items-start rounded-xl border px-3.5 py-3 sm:py-2.5 text-left transition-colors cursor-pointer {activeSchedulePreset ===
									'mon-sat'
										? 'border-primary bg-primary/8 text-foreground ring-1 ring-primary/20'
										: 'border-border bg-background hover:bg-muted/40 text-muted-foreground'}"
								>
									<span class="text-xs font-bold text-foreground">Lun a Sáb</span>
									<span class="font-mono text-[11px] text-muted-foreground">9–18 · Sáb 9–13</span>
								</button>

								<button
									type="button"
									onclick={() => applySchedulePreset('everyday')}
									class="flex flex-col items-start rounded-xl border px-3.5 py-3 sm:py-2.5 text-left transition-colors cursor-pointer {activeSchedulePreset ===
									'everyday'
										? 'border-primary bg-primary/8 text-foreground ring-1 ring-primary/20'
										: 'border-border bg-background hover:bg-muted/40 text-muted-foreground'}"
								>
									<span class="text-xs font-bold text-foreground">Todos los días</span>
									<span class="font-mono text-[11px] text-muted-foreground">09:00 – 20:00</span>
								</button>
							</div>
						</div>

						<!-- Disclosure para personalización fina por día -->
						<div class="rounded-xl border border-border bg-card overflow-hidden">
							<button
								type="button"
								onclick={() => (showCustomSchedule = !showCustomSchedule)}
								aria-expanded={showCustomSchedule}
								class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30 cursor-pointer"
							>
								<div class="min-w-0">
									<p class="text-xs font-semibold text-foreground">
										Personalizar horarios día por día
									</p>
									<p class="truncate text-[11px] text-muted-foreground">
										{schedulePreview}
									</p>
								</div>
								<ChevronDown
									class="size-4 shrink-0 text-muted-foreground transition-transform {showCustomSchedule
										? 'rotate-180'
										: ''}"
								/>
							</button>

							{#if showCustomSchedule}
								<div class="border-t border-border">
									<div class="flex items-center justify-end border-b border-border bg-muted/20 px-3 py-1.5">
										<Button
											type="button"
											variant="ghost"
											size="sm"
											onclick={copyMondayToWeekdays}
											class="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
										>
											<Copy class="size-3.5" />
											<span>Copiar Lunes a Lun–Vie</span>
										</Button>
									</div>

									<div class="divide-y divide-border">
										{#each weeklySchedule as dayItem, dayIdx (dayItem.day)}
											<div
												class="space-y-3 p-3.5 sm:p-4 transition-colors {dayItem.enabled
													? 'bg-background'
													: 'bg-muted/20'}"
											>
												<div class="flex items-center justify-between gap-3">
													<div class="flex items-center gap-3">
														<Switch
															id="sw-day-{dayItem.day}"
															checked={dayItem.enabled}
															onCheckedChange={(next) => setDayEnabled(dayIdx, next)}
															aria-label="Habilitar {dayItem.label}"
														/>
														<Label
															for="sw-day-{dayItem.day}"
															class="text-sm font-semibold cursor-pointer {dayItem.enabled
																? 'text-foreground'
																: 'text-muted-foreground'}"
														>
															{dayItem.label}
														</Label>
													</div>

													{#if dayItem.enabled}
														<button
															type="button"
															onclick={() => addBlock(dayIdx)}
															class="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer"
														>
															<Plus class="size-3.5" />
															<span>Turno</span>
														</button>
													{:else}
														<span class="text-xs italic text-muted-foreground">Cerrado</span>
													{/if}
												</div>

												{#if dayItem.enabled}
													<div class="space-y-2 pl-0 sm:pl-14">
														{#each dayItem.blocks as block, blockIdx (blockIdx)}
															<div
																class="grid items-center gap-2 {dayItem.blocks.length > 1
																	? 'grid-cols-[1fr_auto_1fr_auto]'
																	: 'grid-cols-[1fr_auto_1fr]'}"
															>
																<Input
																	type="time"
																	aria-label="{dayItem.label} turno {blockIdx + 1} apertura"
																	bind:value={block.open}
																	oninput={() => (activeSchedulePreset = 'custom')}
																	class="h-10 sm:h-9 font-mono text-base sm:text-xs"
																/>
																<span class="text-xs text-muted-foreground text-center">a</span>
																<Input
																	type="time"
																	aria-label="{dayItem.label} turno {blockIdx + 1} cierre"
																	bind:value={block.close}
																	oninput={() => (activeSchedulePreset = 'custom')}
																	class="h-10 sm:h-9 font-mono text-base sm:text-xs"
																/>
																{#if dayItem.blocks.length > 1}
																	<Button
																		type="button"
																		variant="ghost"
																		size="icon"
																		class="size-9 text-muted-foreground hover:text-destructive cursor-pointer"
																		onclick={() => removeBlock(dayIdx, blockIdx)}
																		aria-label="Eliminar turno"
																	>
																		<Trash2 class="size-4" />
																	</Button>
																{/if}
															</div>
														{/each}
													</div>
												{/if}
											</div>
										{/each}
									</div>
								</div>
							{/if}
						</div>

						<!-- Resumen compacto visible solo en mobile/tablet (< lg) -->
						<div class="space-y-1.5 rounded-xl border border-border bg-muted/25 p-4 text-xs lg:hidden">
							<p class="font-semibold text-foreground">Resumen de tu tienda:</p>
							<p class="text-muted-foreground">
								<strong class="text-foreground">Nombre:</strong> {$form.name}
							</p>
							<p class="text-muted-foreground break-all">
								<strong class="text-foreground">Página:</strong>
								<span class="font-mono text-foreground">https://{$form.slug}.giveo.net</span>
							</p>
							<p class="text-muted-foreground">
								<strong class="text-foreground">WhatsApp:</strong> {$form.whatsapp}
							</p>
							<p class="text-muted-foreground">
								<strong class="text-foreground">Horarios:</strong> {schedulePreview}
							</p>
						</div>
					</div>
				</div>

				<!-- Footer de navegación: Sticky en mobile, inline elegante en desktop -->
				<div
					class="sticky bottom-0 z-20 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:px-6 lg:static lg:rounded-b-2xl lg:bg-muted/15 lg:px-8 lg:py-4"
				>
					{#if currentStep > 1}
						<Button
							type="button"
							variant="outline"
							onclick={prevStep}
							class="h-11 sm:h-10 gap-1.5 px-4 cursor-pointer"
						>
							<ArrowLeft class="size-4" />
							<span>Atrás</span>
						</Button>
					{:else}
						<div class="hidden sm:block text-xs text-muted-foreground">
							Solo tomará menos de 1 minuto
						</div>
					{/if}

					{#if currentStep === 1}
						<Button
							type="button"
							onclick={nextStep}
							disabled={slugStatus === 'checking'}
							class="h-11 sm:h-10 flex-1 sm:flex-initial gap-2 px-6 font-semibold cursor-pointer"
						>
							<span>{slugStatus === 'checking' ? 'Verificando enlace...' : 'Continuar'}</span>
							<ArrowRight class="size-4" />
						</Button>
					{:else}
						<Button
							type="submit"
							disabled={$delayed}
							class="h-11 sm:h-10 flex-1 sm:flex-initial gap-2 px-6 font-semibold cursor-pointer"
						>
							<Check class="size-4" />
							<span>{$delayed ? 'Creando negocio...' : 'Crear mi negocio'}</span>
						</Button>
					{/if}
				</div>
			</form>
		</div>

		<!-- Columna Derecha (Desktop lg+): Vista Previa en Vivo de su Tienda Pública -->
		<aside class="hidden lg:col-span-5 lg:block">
			<div class="sticky top-24 space-y-4">
				<div class="flex items-center justify-between px-1">
					<span class="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
						<Globe class="size-3.5 text-primary" />
						<span>Vista previa en vivo</span>
					</span>
					<Badge variant="outline" class="font-mono text-[11px]">
						{$form.slug?.trim() ? `${$form.slug.trim()}.giveo.net` : 'tu-tienda.giveo.net'}
					</Badge>
				</div>

				<!-- Marco tipo navegador -->
				<div class="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
					<div class="flex items-center gap-2 border-b border-border bg-muted/40 px-4 py-2.5">
						<div class="flex items-center gap-1.5">
							<span class="size-2.5 rounded-full bg-border"></span>
							<span class="size-2.5 rounded-full bg-border"></span>
							<span class="size-2.5 rounded-full bg-border"></span>
						</div>
						<div
							class="flex-1 truncate rounded-md border border-border/70 bg-background px-2.5 py-1 text-center font-mono text-[11px] text-muted-foreground"
						>
							https://{$form.slug?.trim() || 'tu-tienda'}.giveo.net
						</div>
					</div>

					<div class="space-y-5 p-6">
						<div class="flex items-start gap-3.5">
							<div
								class="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-base font-bold text-primary ring-1 ring-primary/20"
							>
								{previewInitials}
							</div>
							<div class="min-w-0 space-y-1.5">
								<h2 class="truncate text-lg font-bold tracking-tight text-foreground">
									{$form.name?.trim() || 'Nombre de tu negocio'}
								</h2>
								<div>
									{#if liveOpenStatus.isOpen}
										<Badge variant="secondary" class="gap-1.5 text-[11px]">
											<span class="size-1.5 rounded-full bg-primary"></span>
											<span>Abierto ahora</span>
										</Badge>
									{:else}
										<Badge variant="outline" class="gap-1.5 text-[11px] text-muted-foreground">
											<Clock class="size-3" />
											<span>Cerrado ahora</span>
										</Badge>
									{/if}
								</div>
							</div>
						</div>

						<p class="text-xs leading-relaxed text-muted-foreground">
							{$form.description?.trim() ||
								'Aquí aparecerá la descripción de tus productos, especialidad o servicios.'}
						</p>

						<div class="flex items-center gap-2">
							<div
								class="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground"
							>
								<MessageCircle class="size-3.5" />
								<span>Escribir por WhatsApp</span>
							</div>
							<div
								class="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground"
							>
								<Clock class="size-3.5 text-muted-foreground" />
								<span>Horarios</span>
							</div>
						</div>

						<div class="space-y-2 rounded-xl border border-border bg-muted/20 p-3.5">
							<p class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								Resumen de horarios
							</p>
							<p class="text-xs leading-relaxed text-foreground">
								{schedulePreview}
							</p>
							{#if $form.whatsapp?.trim()}
								<p class="pt-1 text-[11px] text-muted-foreground font-mono">
									WhatsApp: {$form.whatsapp.trim()}
								</p>
							{/if}
						</div>
					</div>
				</div>

				<p class="px-1 text-xs text-muted-foreground">
					{#if canProceedStep1}
						Todo se ve genial. Al finalizar podrás cargar tus productos y compartir este enlace con tus clientes.
					{:else}
						Completa los datos a la izquierda para ver cómo lucirá la página pública de tu tienda.
					{/if}
				</p>
			</div>
		</aside>
	</main>
</div>
