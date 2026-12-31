<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button';
	import AlertTriangle from '@lucide/svelte/icons/alert-triangle';
	import FileQuestion from '@lucide/svelte/icons/file-question';
	import ShieldAlert from '@lucide/svelte/icons/shield-alert';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Home from '@lucide/svelte/icons/home';

	const status = $derived(page.status);
	const rawMessage = $derived(page.error?.message?.trim() ?? '');

	const errorMeta = $derived.by(() => {
		if (status === 404) {
			return {
				title: 'Página no encontrada',
				defaultDesc: 'La dirección que intentaste abrir no existe o fue movida.'
			};
		}
		if (status === 403) {
			return {
				title: 'Sin permisos para acceder',
				defaultDesc: 'Tu cuenta no tiene acceso a esta sección. Consultá con el dueño del negocio.'
			};
		}
		return {
			title: 'Ocurrió un error inesperado',
			defaultDesc: 'Tuvimos un problema al cargar esta página. Podés volver atrás o intentar desde el inicio.'
		};
	});

	const showDetail = $derived(
		Boolean(rawMessage) &&
			rawMessage !== errorMeta.title &&
			rawMessage !== 'Not Found' &&
			rawMessage !== 'Internal Error' &&
			rawMessage !== 'Forbidden'
	);
</script>

<svelte:head>
	<title>{errorMeta.title} — GiveOS</title>
</svelte:head>

<div class="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-16 text-center">
	<div class="max-w-md space-y-5">
		<div
			class="mx-auto flex size-14 items-center justify-center rounded-2xl {status === 404
				? 'bg-muted text-muted-foreground'
				: status === 403
					? 'bg-warning/15 text-amber-700 dark:text-amber-400'
					: 'bg-destructive/10 text-destructive'}"
		>
			{#if status === 404}
				<FileQuestion class="size-7" />
			{:else if status === 403}
				<ShieldAlert class="size-7" />
			{:else}
				<AlertTriangle class="size-7" />
			{/if}
		</div>

		<div class="space-y-2">
			<p class="text-xs font-semibold uppercase tracking-wider text-muted-foreground tabular-nums">
				Error {status}
			</p>
			<h1 class="text-2xl font-bold tracking-tight text-foreground">{errorMeta.title}</h1>
			<p class="text-sm text-muted-foreground">{errorMeta.defaultDesc}</p>
			{#if showDetail}
				<p class="rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
					{rawMessage}
				</p>
			{/if}
		</div>

		<div class="flex flex-wrap items-center justify-center gap-2.5 pt-2">
			<Button
				type="button"
				variant="outline"
				class="h-10 sm:h-9 gap-2"
				onclick={() => window.history.back()}
			>
				<ArrowLeft class="size-4" />
				<span>Volver atrás</span>
			</Button>
			<Button href="/dashboard" class="h-10 sm:h-9 gap-2">
				<Home class="size-4" />
				<span>Ir al inicio</span>
			</Button>
		</div>
	</div>
</div>
