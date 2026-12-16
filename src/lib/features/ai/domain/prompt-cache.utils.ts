/**
 * Recorta el historial conversacional por bloques fijos en lugar de una ventana deslizante 1-a-1.
 *
 * Por qué:
 * En Gemini (caché implícito y explícito), el caché se evalúa por prefijo exacto.
 * Un `.slice(-10)` clásico descarta el mensaje 0 en CADA turno a partir del mensaje 11,
 * rompiendo el prefijo y provocando 0% de cache hit en el historial en todos los turnos siguientes.
 *
 * Con `maxMessages = 20` y `blockSize = 10`:
 * - Mensajes 1..20 -> inicio en índice 0 (20 turnos consecutivos con prefijo estable).
 * - Mensajes 21..30 -> descarta los primeros 10 de golpe; inicio en índice 10 (10 turnos estables).
 * - Mensajes 31..40 -> descarta los primeros 20 de golpe; inicio en índice 20 (10 turnos estables).
 */
export function sliceHistoryByBlocks<T>(
	messages: readonly T[],
	maxMessages = 20,
	blockSize = 10
): T[] {
	const safeMax = Math.max(1, Math.floor(maxMessages));
	const safeBlock = Math.max(1, Math.min(safeMax, Math.floor(blockSize)));
	if (messages.length <= safeMax) {
		return [...messages];
	}
	const overflow = messages.length - safeMax;
	const blocksToDrop = Math.ceil(overflow / safeBlock);
	const startIndex = blocksToDrop * safeBlock;
	return messages.slice(startIndex);
}
