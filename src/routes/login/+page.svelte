<script lang="ts">
	import { superForm } from 'sveltekit-superforms';
	import type { PageProps } from './$types';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import AuthShell from '#lib/features/auth/ui/auth-shell.svelte';
	import PasswordInput from '#lib/features/auth/ui/password-input.svelte';
	import LogIn from '@lucide/svelte/icons/log-in';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Mail from '@lucide/svelte/icons/mail';
	import UserRound from '@lucide/svelte/icons/user-round';

	let { data, form: actionForm }: PageProps = $props();

	// svelte-ignore state_referenced_locally
	let activeMode = $state<'email' | 'staff'>(data.initialMode ?? 'email');
	let dismissedActionError = $state(false);

	$effect(() => {
		if (actionForm) {
			dismissedActionError = false;
		}
		const actionMode =
			actionForm && typeof actionForm === 'object' && 'mode' in actionForm
				? (actionForm as { mode?: unknown }).mode
				: null;
		if (actionMode === 'staff' || actionMode === 'email') {
			activeMode = actionMode;
		}
	});

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, delayed, message } = superForm(data.form);
	// svelte-ignore state_referenced_locally
	const {
		form: staffForm,
		errors: staffErrors,
		enhance: staffEnhance,
		delayed: staffDelayed,
		message: staffMessage
	} = superForm(data.staffForm);

	function switchMode(next: 'email' | 'staff') {
		if (activeMode === next) return;
		activeMode = next;
		dismissedActionError = true;
		$message = undefined;
		$staffMessage = undefined;
	}

	const blockingNotice = $derived.by(() => {
		if (data.errorCode === 'account_disabled') {
			return 'Tu acceso a este negocio fue desactivado o ya no tienes negocios activos. Consulta con el encargado.';
		}
		if (data.errorCode === 'no_permissions') {
			return 'Tu cuenta aún no tiene secciones habilitadas. Pide al encargado que te asigne al menos una sección.';
		}
		return null;
	});

	const bannerError = $derived(
		(activeMode === 'email' ? $message : $staffMessage) ||
			(!dismissedActionError &&
			actionForm &&
			typeof actionForm === 'object' &&
			'error' in actionForm
				? String((actionForm as { error?: unknown }).error ?? '')
				: null)
	);
</script>

<svelte:head>
	<title>Iniciar Sesión — GiveOS</title>
</svelte:head>

<AuthShell
	mode="login"
	hideModeSwitch={activeMode === 'staff'}
	title={activeMode === 'email' ? 'Bienvenido de nuevo' : 'Acceso para empleados'}
	subtitle={activeMode === 'email'
		? 'Ingresa tu correo y contraseña para acceder a tu panel.'
		: 'Ingresa con el código de tu tienda y tu usuario de empleado.'}
>
	<div class="mb-5 grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-muted/40 p-1">
		<button
			type="button"
			onclick={() => switchMode('email')}
			class="flex h-10 sm:h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer {activeMode ===
			'email'
				? 'bg-background text-foreground shadow-xs'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<Mail class="size-3.5" />
			<span>Dueño / Correo</span>
		</button>
		<button
			type="button"
			onclick={() => switchMode('staff')}
			class="flex h-10 sm:h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer {activeMode ===
			'staff'
				? 'bg-background text-foreground shadow-xs'
				: 'text-muted-foreground hover:text-foreground'}"
		>
			<UserRound class="size-3.5" />
			<span>Empleado</span>
		</button>
	</div>

	{#if blockingNotice}
		<div
			role="alert"
			class="mb-4 space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300"
		>
			<p>{blockingNotice}</p>
			{#if data.hasActiveSession}
				<form method="POST" action="/?/signOut">
					<Button type="submit" variant="outline" size="sm" class="h-7 text-xs cursor-pointer">
						Cerrar sesión actual
					</Button>
				</form>
			{/if}
		</div>
	{/if}

	{#if bannerError}
		<div
			role="alert"
			class="mb-5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
		>
			{bannerError}
		</div>
	{/if}

	{#if activeMode === 'email'}
		<form method="POST" action="?/email" use:enhance class="space-y-5">
			<div class="space-y-2">
				<Label for="email">Correo electrónico</Label>
				<Input
					id="email"
					name="email"
					type="email"
					inputmode="email"
					autocapitalize="none"
					spellcheck="false"
					enterkeyhint="next"
					autocomplete="email"
					placeholder="tu@correo.com"
					bind:value={$form.email}
					aria-invalid={$errors.email ? 'true' : undefined}
					class="h-11 sm:h-10 text-base sm:text-sm"
					required
				/>
				{#if $errors.email}
					<p class="text-xs text-destructive">{$errors.email}</p>
				{/if}
			</div>

			<div class="space-y-2">
				<Label for="password">Contraseña</Label>
				<PasswordInput
					id="password"
					name="password"
					autocomplete="current-password"
					enterkeyhint="go"
					placeholder="Ingresa tu contraseña"
					bind:value={$form.password}
					aria-invalid={$errors.password ? 'true' : undefined}
					required
				/>
				{#if $errors.password}
					<p class="text-xs text-destructive">{$errors.password}</p>
				{/if}
			</div>

			<Button
				type="submit"
				class="w-full h-11 sm:h-10 gap-2 font-semibold cursor-pointer"
				disabled={$delayed}
			>
				{#if $delayed}
					<LoaderCircle class="size-4 animate-spin" />
					<span>Iniciando sesión...</span>
				{:else}
					<LogIn class="size-4" />
					<span>Iniciar sesión</span>
				{/if}
			</Button>
		</form>
	{:else}
		<form method="POST" action="?/staff" use:staffEnhance class="space-y-4">
			<div class="space-y-2">
				<Label for="businessSlug">Código de tienda</Label>
				<Input
					id="businessSlug"
					name="businessSlug"
					type="text"
					autocapitalize="none"
					spellcheck="false"
					enterkeyhint="next"
					placeholder="ej: mi-pasteleria"
					bind:value={$staffForm.businessSlug}
					aria-invalid={$staffErrors.businessSlug ? 'true' : undefined}
					class="h-11 sm:h-10 text-base sm:text-sm"
					required
				/>
				{#if $staffErrors.businessSlug}
					<p class="text-xs text-destructive">{$staffErrors.businessSlug}</p>
				{/if}
			</div>

			<div class="space-y-2">
				<Label for="username">Usuario</Label>
				<Input
					id="username"
					name="username"
					type="text"
					autocapitalize="none"
					spellcheck="false"
					autocomplete="username"
					enterkeyhint="next"
					placeholder="ej: caja"
					bind:value={$staffForm.username}
					aria-invalid={$staffErrors.username ? 'true' : undefined}
					class="h-11 sm:h-10 text-base sm:text-sm"
					required
				/>
				{#if $staffErrors.username}
					<p class="text-xs text-destructive">{$staffErrors.username}</p>
				{/if}
			</div>

			<div class="space-y-2">
				<Label for="staffPassword">Contraseña</Label>
				<PasswordInput
					id="staffPassword"
					name="password"
					autocomplete="current-password"
					enterkeyhint="go"
					placeholder="Ingresa tu contraseña"
					bind:value={$staffForm.password}
					aria-invalid={$staffErrors.password ? 'true' : undefined}
					required
				/>
				{#if $staffErrors.password}
					<p class="text-xs text-destructive">{$staffErrors.password}</p>
				{/if}
			</div>

			<Button
				type="submit"
				class="w-full h-11 sm:h-10 gap-2 font-semibold cursor-pointer"
				disabled={$staffDelayed}
			>
				{#if $staffDelayed}
					<LoaderCircle class="size-4 animate-spin" />
					<span>Ingresando...</span>
				{:else}
					<LogIn class="size-4" />
					<span>Ingresar como empleado</span>
				{/if}
			</Button>
		</form>
	{/if}
</AuthShell>
