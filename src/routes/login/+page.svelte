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

	let { data, form: actionForm }: PageProps = $props();

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, delayed, message } = superForm(data.form);

	const bannerError = $derived(
		$message ||
			(actionForm && typeof actionForm === 'object' && 'error' in actionForm
				? String((actionForm as { error?: unknown }).error ?? '')
				: null)
	);
</script>

<svelte:head>
	<title>Iniciar Sesión — GiveOS</title>
</svelte:head>

<AuthShell
	mode="login"
	title="Bienvenido de nuevo"
	subtitle="Ingresa tu correo y contraseña para acceder a tu panel."
>
	{#if bannerError}
		<div
			role="alert"
			class="mb-5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
		>
			{bannerError}
		</div>
	{/if}

	<form method="POST" use:enhance class="space-y-5">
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
</AuthShell>
