<script lang="ts">
	import Store from '@lucide/svelte/icons/store';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { Button } from '#lib/components/ui/button';
</script>

<svelte:head>
	<title>Tienda no encontrada — GiveOS</title>
</svelte:head>

<div class="flex min-h-screen flex-col items-center justify-center bg-background px-6 py-16 text-center">
	<div class="max-w-md space-y-5">
		<div
			class="mx-auto flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground"
		>
			<Store class="size-7" />
		</div>
		<div class="space-y-2">
			<h1 class="text-2xl font-bold tracking-tight text-foreground">Esta tienda no existe</h1>
			<p class="text-sm text-muted-foreground">
				Revisá que la dirección esté bien escrita, o creá tu propia tienda en minutos con GiveOS.
			</p>
		</div>
		<div class="pt-2">
			<Button href="https://giveo.net" class="gap-2">
				<span>Ir a GiveOS</span>
				<ArrowRight class="size-4" />
			</Button>
		</div>
	</div>
</div>
