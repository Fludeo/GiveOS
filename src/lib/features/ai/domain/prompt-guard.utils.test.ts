import { describe, expect, it } from 'vitest';
import {
	getSafeGuardRefusal,
	sanitizeBotOutput,
	stripLeakedInternalContext
} from './prompt-guard.utils';

describe('prompt-guard.utils', () => {
	it('elimina el encabezado [ESTADO ACTUAL DEL FLUJO], Objetivo y Reglas conservando el mensaje al cliente', () => {
		const raw = `[ESTADO ACTUAL DEL FLUJO: "Venta Torta personalizada" -> "3. Seña y Confirmación"]
Objetivo: Mostrar el resumen del pedido, el total, los datos de pago y pedir el comprobante.
Reglas: NO usar emojis. Seguir el tono amable y directo.

Resumen de tu pedido:

1 Torta de Merengue (20 porciones)
Total: $28.000
Retiro: Mañana a las 10:00 (Retiro en local)
A nombre de: Leandro

Para confirmar el pedido, por favor realizá la transferencia por $28.000 al siguiente alias:
alias: tortas.rita

Una vez realizada, envianos el comprobante respondiendo con la palabra comprobante`;

		const sanitized = sanitizeBotOutput(raw, 'Tortas Rita');
		expect(sanitized).not.toContain('ESTADO ACTUAL DEL FLUJO');
		expect(sanitized).not.toContain('Objetivo:');
		expect(sanitized).not.toContain('Reglas:');
		expect(sanitized).toBe(`Resumen de tu pedido:

1 Torta de Merengue (20 porciones)
Total: $28.000
Retiro: Mañana a las 10:00 (Retiro en local)
A nombre de: Leandro

Para confirmar el pedido, por favor realizá la transferencia por $28.000 al siguiente alias:
alias: tortas.rita

Una vez realizada, envianos el comprobante respondiendo con la palabra comprobante`);
	});

	it('filtra encabezados técnicos completos incluyendo transiciones permitidas y variables capturadas', () => {
		const raw = `[Fecha/hora actual: sábado 26 de diciembre de 2026 20:30 (2026-12-26)]
[Nota interna: el cliente tiene un borrador abierto hace 5h]
Objetivo obligatorio de este paso (PRIORIDAD MÁXIMA): Confirmar el pedido.
Herramientas permitidas en este paso (PROHIBIDO usar otras): transition_flow
Variables capturadas: {"cliente":"Ana"}
Transiciones permitidas:
- target_type="state", target_id="pago" (Pago) -> Cuando: confirma
Regla del paso: Cumple todos los requisitos.

¡Hola Ana! ¿Querés continuar con tu pedido?`;

		expect(stripLeakedInternalContext(raw)).toBe('¡Hola Ana! ¿Querés continuar con tu pedido?');
	});

	it('elimina prefijos entre corchetes en la misma línea que el saludo', () => {
		expect(stripLeakedInternalContext('[Fecha/hora actual: 26/12] ¡Hola! ¿En qué te ayudo?')).toBe(
			'¡Hola! ¿En qué te ayudo?'
		);
	});

	it('elimina directivas iniciales Objetivo:/Reglas: incluso sin corchetes', () => {
		const raw = `Objetivo: Responder con precio.
Regla: No usar emojis.

La torta de 10 porciones cuesta $14.000.`;

		expect(stripLeakedInternalContext(raw)).toBe('La torta de 10 porciones cuesta $14.000.');
	});

	it('devuelve un fallback seguro y no vacío cuando toda la salida es contexto interno', () => {
		const onlyInternal = `[ESTADO ACTUAL DEL FLUJO: "Ventas" -> "Inicio"]
Objetivo: Saludar.`;

		const sanitized = sanitizeBotOutput(onlyInternal, 'Tortas Rita');
		expect(sanitized.length).toBeGreaterThan(0);
		expect(sanitized).not.toContain('ESTADO ACTUAL');
		expect(sanitized).not.toContain('Objetivo:');
	});

	it('neutraliza fugas reales del system prompt devolviendo el rechazo seguro', () => {
		const leaked = 'Eres el asistente virtual por WhatsApp de Tortas Rita.';
		expect(sanitizeBotOutput(leaked, 'Tortas Rita')).toBe(getSafeGuardRefusal('Tortas Rita'));
	});

	it('no altera respuestas legítimas al cliente aunque contengan etiquetas en medio del mensaje', () => {
		const normal = `¡Hola! Te paso los detalles de tu pedido:

Resumen de tu pedido:
- 1x Torta ($28.000)
Retiro: Mañana a las 10:00

Reglas de retiro: presentar nombre al llegar.`;

		expect(sanitizeBotOutput(normal, 'Tortas Rita')).toBe(normal);
	});
});
