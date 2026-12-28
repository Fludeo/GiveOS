<script lang="ts">
	import { Badge } from '#lib/components/ui/badge';
	import { Card, CardContent } from '#lib/components/ui/card';
	import CalendarClock from '@lucide/svelte/icons/calendar-clock';
	import {
		formatNum,
		formatShortDate,
		type MrpPreorderDisplayRow
	} from './mrp-format';

	interface Props {
		preorderItems: MrpPreorderDisplayRow[];
		targetDateStr: string;
	}

	let { preorderItems, targetDateStr }: Props = $props();
</script>

<Card>
	<CardContent class="pt-5">
		{#if preorderItems.length === 0}
			<div class="rounded-xl border border-dashed border-border p-10 text-center">
				<CalendarClock class="mx-auto size-9 text-muted-foreground/50" />
				<p class="mt-2.5 text-sm font-semibold text-foreground">
					Sin encargos confirmados en este rango
				</p>
				<p class="mt-1 text-xs text-muted-foreground">
					No hay pedidos con entrega programada hasta el {formatShortDate(targetDateStr)}.
				</p>
			</div>
		{:else}
			<!-- Mobile cards -->
			<div class="space-y-2 md:hidden">
				{#each preorderItems as line (line.orderItemId)}
					<div class="flex items-center justify-between gap-2 rounded-xl border border-border px-3.5 py-2.5">
						<div class="min-w-0">
							<p class="text-sm font-semibold text-foreground truncate">{line.productName}</p>
							<p class="text-[11px] font-mono text-muted-foreground">
								{line.orderNumber} · {formatShortDate(line.deliveryDate)}
							</p>
						</div>
						<Badge variant="outline" class="font-mono text-xs font-bold shrink-0">
							{formatNum(line.quantity)} u
						</Badge>
					</div>
				{/each}
			</div>

			<!-- Desktop table -->
			<div class="hidden md:block overflow-x-auto rounded-xl border border-border">
				<table class="w-full text-left text-xs">
					<thead class="border-b border-border bg-muted/50 uppercase tracking-wider text-muted-foreground">
						<tr>
							<th class="py-2.5 px-3">Orden</th>
							<th class="py-2.5 px-3">Producto</th>
							<th class="py-2.5 px-3 text-right">Cantidad</th>
							<th class="py-2.5 px-3 text-right">Entrega</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border/60">
						{#each preorderItems as line (line.orderItemId)}
							<tr>
								<td class="py-2.5 px-3 font-mono text-muted-foreground">{line.orderNumber}</td>
								<td class="py-2.5 px-3 font-medium">{line.productName}</td>
								<td class="py-2.5 px-3 text-right font-mono font-bold">{formatNum(line.quantity)}</td>
								<td class="py-2.5 px-3 text-right font-mono text-muted-foreground">
									{formatShortDate(line.deliveryDate)}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</CardContent>
</Card>
