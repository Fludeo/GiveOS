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
	import ScanFace from '@lucide/svelte/icons/scan-face';
	import Check from '@lucide/svelte/icons/check';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import LogOut from '@lucide/svelte/icons/log-out';
	import SlugField, { type SlugCheckStatus } from '#lib/features/businesses/ui/slug-field.svelte';
	import OnboardingScheduleStep from './_components/onboarding-schedule-step.svelte';
	import OnboardingStorefrontPreview from './_components/onboarding-storefront-preview.svelte';

	let { data, form: actionForm }: PageProps = $props();

	let slugStatus = $state<SlugCheckStatus>('idle');
	let currentStep = $state<1 | 2>(1);
	let stepError = $state<string | null>(null);
	let detectedTimezone = $state('');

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

					<OnboardingScheduleStep
						hidden={currentStep !== 2}
						bind:weeklySchedule
						{schedulePreview}
						businessName={$form.name ?? ''}
						slug={$form.slug ?? ''}
						whatsapp={$form.whatsapp ?? ''}
						onClearError={() => (stepError = null)}
					/>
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

		<OnboardingStorefrontPreview
			name={$form.name ?? ''}
			slug={$form.slug ?? ''}
			description={$form.description ?? ''}
			whatsapp={$form.whatsapp ?? ''}
			{previewInitials}
			isOpen={liveOpenStatus.isOpen}
			{schedulePreview}
			{canProceedStep1}
		/>
	</main>
</div>
