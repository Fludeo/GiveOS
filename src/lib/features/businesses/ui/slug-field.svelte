<script lang="ts">
	import Globe from '@lucide/svelte/icons/globe';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';
	import AlertCircle from '@lucide/svelte/icons/alert-circle';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { Label } from '#lib/components/ui/label';
	import {
		sanitizeSlugInput,
		slugifyBusinessName,
		validateBusinessSlug,
		type SlugAvailabilityResult
	} from '../domain/slug';

	export type SlugCheckStatus = 'idle' | 'checking' | 'available' | 'unavailable' | 'invalid';

	interface Props {
		id?: string;
		name?: string;
		value?: string;
		businessName?: string;
		autoSyncFromName?: boolean;
		excludeBusinessId?: string | null;
		initialSlug?: string | null;
		rootDomain?: string;
		required?: boolean;
		error?: string | string[] | undefined;
		status?: SlugCheckStatus;
	}

	let {
		id = 'business-slug',
		name = 'slug',
		value = $bindable(''),
		businessName = '',
		autoSyncFromName = false,
		excludeBusinessId = null,
		initialSlug = null,
		rootDomain = 'giveo.net',
		required = false,
		error = undefined,
		status = $bindable<SlugCheckStatus>('idle')
	}: Props = $props();

	let manuallyEdited = $state(false);
	let feedbackMessage = $state<string | null>(null);
	let suggestion = $state<string | null>(null);

	const suggestedFromName = $derived(slugifyBusinessName(businessName));

	// Sincronizar automáticamente con el nombre del negocio mientras el usuario no haya editado el slug manualmente
	$effect(() => {
		if (!autoSyncFromName || manuallyEdited) return;
		const generated = suggestedFromName;
		if (generated !== value) {
			value = generated;
		}
	});

	// Verificar formato y disponibilidad en tiempo real cada vez que cambia `value`
	$effect(() => {
		const raw = value;
		const trimmed = raw.trim().toLowerCase();

		if (!trimmed) {
			status = 'idle';
			feedbackMessage = null;
			suggestion = null;
			return;
		}

		// Si estamos en Settings y coincide exactamente con el slug guardado del mismo negocio
		if (initialSlug && trimmed === initialSlug.trim().toLowerCase()) {
			const localCheck = validateBusinessSlug(trimmed);
			if (localCheck.valid) {
				status = 'available';
				feedbackMessage = 'Es tu enlace actual.';
				suggestion = null;
				return;
			}
		}

		const localCheck = validateBusinessSlug(trimmed);
		if (!localCheck.valid && localCheck.reason === 'invalid') {
			status = 'invalid';
			suggestion = null;
			const timer = setTimeout(() => {
				feedbackMessage = localCheck.error;
			}, 250);
			return () => clearTimeout(timer);
		}

		status = 'checking';
		feedbackMessage = 'Verificando disponibilidad...';
		suggestion = null;

		const controller = new AbortController();
		const timer = setTimeout(async () => {
			try {
				const params = new URLSearchParams({ slug: trimmed });
				if (excludeBusinessId) {
					params.set('excludeBusinessId', excludeBusinessId);
				}

				const res = await fetch(`/api/businesses/slug-availability?${params.toString()}`, {
					signal: controller.signal
				});

				if (!res.ok) {
					status = 'invalid';
					feedbackMessage = 'No se pudo verificar la disponibilidad. Intentá de nuevo.';
					return;
				}

				const data = (await res.json()) as SlugAvailabilityResult;
				if (data.available) {
					status = 'available';
					feedbackMessage = `${data.normalized}.${rootDomain} está disponible`;
					suggestion = null;
				} else {
					status = data.reason === 'invalid' ? 'invalid' : 'unavailable';
					feedbackMessage = data.message;
					suggestion = data.suggestion ?? null;
				}
			} catch (err) {
				if ((err as { name?: string })?.name === 'AbortError') return;
				status = 'invalid';
				feedbackMessage = 'Error de red al verificar disponibilidad.';
			}
		}, 350);

		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});

	function handleInput(e: Event) {
		const target = e.currentTarget as HTMLInputElement;
		manuallyEdited = true;
		const sanitized = sanitizeSlugInput(target.value);
		value = sanitized;
		if (target.value !== sanitized) {
			target.value = sanitized;
		}
	}

	function handleBlur() {
		if (!value) return;
		const cleaned = value.replace(/^-+|-+$/g, '');
		if (cleaned !== value) {
			value = cleaned;
		}
	}

	function applySuggestion(nextSlug: string) {
		manuallyEdited = true;
		value = nextSlug;
	}

	function syncWithName() {
		if (!suggestedFromName) return;
		manuallyEdited = false;
		value = suggestedFromName;
	}

	const serverError = $derived(Array.isArray(error) ? error[0] : error);
	const isChangedFromInitial = $derived(
		Boolean(initialSlug && value.trim().toLowerCase() !== initialSlug.trim().toLowerCase())
	);
</script>

<div class="space-y-2">
	<div class="flex items-center justify-between gap-2">
		<Label for={id} class="flex items-center gap-1.5">
			<Globe class="size-3.5 text-muted-foreground" />
			<span>Dirección de tu página web</span>
		</Label>

		{#if suggestedFromName && (manuallyEdited || !value) && suggestedFromName !== value}
			<button
				type="button"
				onclick={syncWithName}
				class="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
			>
				<Sparkles class="size-3" />
				<span>Usar nombre</span>
			</button>
		{/if}
	</div>

	<div
		class="flex h-11 sm:h-10 w-full items-center overflow-hidden rounded-md border bg-background shadow-xs transition-[color,box-shadow] focus-within:ring-1 {status ===
		'available'
			? 'border-emerald-500/60 focus-within:ring-emerald-500/50'
			: status === 'unavailable' || status === 'invalid' || serverError
				? 'border-destructive focus-within:ring-destructive'
				: 'border-input focus-within:ring-ring'}"
	>
		<span
			class="hidden sm:inline-flex h-full items-center border-r border-border bg-muted/40 px-2.5 text-xs font-mono text-muted-foreground select-none"
		>
			https://
		</span>

		<input
			{id}
			{name}
			type="text"
			inputmode="url"
			enterkeyhint="next"
			autocomplete="off"
			autocapitalize="off"
			spellcheck="false"
			placeholder="mi-tienda"
			{required}
			value={value}
			oninput={handleInput}
			onblur={handleBlur}
			class="h-full min-w-0 flex-1 bg-transparent px-3 font-mono text-base sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
		/>

		<div class="flex h-full shrink-0 items-center gap-1.5 border-l border-border bg-muted/40 px-2.5 sm:px-3">
			<span class="font-mono text-xs font-medium text-muted-foreground select-none">
				.{rootDomain}
			</span>

			{#if status === 'checking'}
				<LoaderCircle class="size-4 animate-spin text-muted-foreground" aria-label="Verificando" />
			{:else if status === 'available'}
				<CheckCircle2 class="size-4 text-emerald-600 dark:text-emerald-400" aria-label="Disponible" />
			{:else if status === 'unavailable' || status === 'invalid'}
				<AlertCircle class="size-4 text-destructive" aria-label="No disponible" />
			{/if}
		</div>
	</div>

	<div class="flex flex-wrap items-center justify-between gap-2 text-xs">
		{#if serverError}
			<p class="text-destructive">{serverError}</p>
		{:else if status === 'checking'}
			<p class="text-muted-foreground">{feedbackMessage}</p>
		{:else if status === 'available' && feedbackMessage}
			<p class="font-medium text-emerald-700 dark:text-emerald-400">{feedbackMessage}</p>
		{:else if (status === 'unavailable' || status === 'invalid') && feedbackMessage}
			<p class="text-destructive">{feedbackMessage}</p>
		{:else}
			<p class="text-muted-foreground">
				Se genera automáticamente desde el nombre, pero puedes personalizarlo como quieras.
			</p>
		{/if}

		{#if suggestion && status === 'unavailable'}
			<button
				type="button"
				onclick={() => applySuggestion(suggestion!)}
				class="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/15 transition-colors cursor-pointer"
			>
				<span>Probar "{suggestion}"</span>
			</button>
		{/if}
	</div>

	{#if isChangedFromInitial && status === 'available'}
		<p class="text-[11px] text-amber-700 dark:text-amber-400">
			Aviso: si ya compartiste <span class="font-mono">{initialSlug}.{rootDomain}</span>, el enlace anterior dejará de apuntar a tu tienda al guardar.
		</p>
	{/if}
</div>
