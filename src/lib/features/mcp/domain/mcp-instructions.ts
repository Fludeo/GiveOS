/**
 * Fuente única de reglas operativas compartidas entre:
 * - El servidor MCP externo (`initialize.result.instructions` en `/api/mcp`)
 * - El asistente interno de la app (`AssistantChatService`)
 *
 * Mantenerlo corto y centrado en convenciones de negocio que no caben en una sola tool.
 * El detalle de cada parámetro y validación vive en las propias herramientas del registro MCP.
 */
export const GIVEOS_MCP_CORE_INSTRUCTIONS = `### REGLAS OPERATIVAS DE GIVEOS:
1. **Verificar antes de referenciar**: antes de crear un pedido/venta, vincular ingredientes o modificar/eliminar algo existente, buscá primero en lote con \`search_entities\`. Si el resultado es \`ambiguous\`, preguntá al usuario; si es \`none\`, avisale antes de crear.
2. **Borrador unificado (insumos, recetas, productos y pedidos)**: cargá cambios con \`upsert_draft_entry\` (admite lote en \`entries\`).
   - **Venta directa (mostrador)**: \`entityType: "order"\` con \`fulfillmentType: "immediate"\`. No requiere nombre de cliente ni fecha de entrega; si ya cobró, \`paymentStatus: "paid"\`.
   - **Pedido / encargo**: \`entityType: "order"\` con \`fulfillmentType: "preorder"\`. Requiere nombre del cliente y fecha/hora de entrega.
   - **Referencias en recetas**: podés referenciar insumos por \`entryId\` (ej. \`"item:harina"\`) aunque todavía estén en el borrador.
3. **Flujos del bot**: consultá \`get_flow_building_blocks\` antes de \`create_flow\`. Armá el flujo completo con todas las transiciones conectadas (ids en snake_case). Los estados soportan acciones deterministas \`onEnter\` y \`onExit\` (\`notify\`, \`pause_bot\`, \`resume_bot\`, \`set_variables\`, \`discard_draft\`) y categorías de notificación custom (\`notificationTopics\`, editables con \`upsert_notification_topic\`). Preferí \`onEnter\` para notificaciones o pausas garantizadas (funciona también en estados \`static\`) y usá \`send_custom_notification\` solo para alertas imprevistas con IA. \`create_flow\` y \`update_flow\` guardan el flujo en el borrador activo para que el usuario revise antes de confirmar (\`commit_draft\`); en \`update_flow\` preferí enviar solo el delta (\`upsertStates\` / \`removeStateIds\`). Al confirmarse quedan inactivos hasta \`publish_flow\`.
4. **Confirmación obligatoria**: nunca ejecutes \`commit_draft\` ni \`publish_flow\` sin que el usuario lo pida o confirme.`;
