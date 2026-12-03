<script lang="ts">
	import { superForm } from 'sveltekit-superforms';
	import type { PageProps } from './$types';
	import { Button } from '#lib/components/ui/button';
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import AuthShell from '#lib/features/auth/ui/auth-shell.svelte';
	import PasswordInput from '#lib/features/auth/ui/password-input.svelte';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import CheckCircle2 from '@lucide/svelte/icons/check-circle-2';

	let { data, form: actionForm }: PageProps = $props();

	// svelte-ignore state_referenced_locally
	const { form, errors, enhance, delayed, message } = superForm(data.form);

	const passwordLength = $derived(($form.password ?? '').length);
	const hasMinPasswordLength = $derived(passwordLength >= 8);

	const bannerError = $derived(
		$message ||
			(actionForm && typeof actionForm === 'object' && 'error' in actionForm
				? String((actionForm as { error?: unknown }).error ?? '')
				: null)
	);
</script>

<svelte:head>
	<title>Crear Cuenta — GiveOS</title>
</svelte:head>

<AuthShell
	mode="register"
	title="Crea tu cuenta gratis"
	subtitle="Empieza en menos de un minuto. Luego configurarás tu negocio."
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
			<Label for="name">Tu nombre</Label>
			<Input
				id="name"
				name="name"
				type="text"
				autocapitalize="words"
				enterkeyhint="next"
				autocomplete="name"
				placeholder="Ej. Ana García"
				bind:value={$form.name}
				aria-invalid={$errors.name ? 'true' : undefined}
				class="h-11 sm:h-10 text-base sm:text-sm"
				required
			/>
			{#if $errors.name}
				<p class="text-xs text-destructive">{$errors.name}</p>
			{/if}
		</div>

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
				autocomplete="new-password"
				enterkeyhint="go"
				placeholder="Mínimo 8 caracteres"
				bind:value={$form.password}
				aria-invalid={$errors.password ? 'true' : undefined}
				required
			/>

			{#if $errors.password}
				<p class="text-xs text-destructive">{$errors.password}</p>
			{:else}
				<div
					class="flex items-center gap-1.5 text-xs transition-colors {hasMinPasswordLength
						? 'font-medium text-emerald-700 dark:text-emerald-400'
						: 'text-muted-foreground'}"
				>
					<CheckCircle2
						class="size-3.5 shrink-0 {hasMinPasswordLength
							? 'text-emerald-600 dark:text-emerald-400'
							: 'text-muted-foreground/50'}"
					/>
					<span>
						{hasMinPasswordLength
							? 'Contraseña válida (8+ caracteres)'
							: `Mínimo 8 caracteres (${passwordLength}/8)`}
					</span>
				</div>
			{/if}
		</div>

		<Button
			type="submit"
			class="w-full h-11 sm:h-10 gap-2 font-semibold cursor-pointer"
			disabled={$delayed}
		>
			{#if $delayed}
				<LoaderCircle class="size-4 animate-spin" />
				<span>Creando cuenta...</span>
			{:else}
				<UserPlus class="size-4" />
				<span>Crear cuenta y continuar</span>
			{/if}
		</Button>
	</form>
</AuthShell>
