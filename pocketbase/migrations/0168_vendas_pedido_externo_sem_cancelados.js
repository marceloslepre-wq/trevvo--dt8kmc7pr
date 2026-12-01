/**
 * Migration 0168: índice único de pedido externo passa a ignorar vendas canceladas.
 *
 * Antes (0155) um pedido da Tray cancelado no Trevvo impedia importar o mesmo pedido de novo.
 * Agora o índice só vale para vendas não canceladas: um pedido cancelado por engano pode ser
 * reimportado (Importar pedidos > Reimportar pedidos cancelados), e continua impossível ter o
 * mesmo pedido duas vezes ativo. Não altera nenhum dado. Idempotente.
 * [recarga v0.0.703] — apenas marca de empacotamento; nenhum caractere de lógica alterado.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    try {
      col.removeIndex('idx_vendas_pedido_externo')
    } catch (_) {}
    col.addIndex(
      'idx_vendas_pedido_externo',
      true,
      'empresa_id, origem_externa, pedido_externo_id',
      "pedido_externo_id != '' AND status != 'Cancelada'",
    )
    app.save(col)
    console.log('[Migration 0168] vendas: índice de pedido externo ignora canceladas.')
  },
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    try {
      col.removeIndex('idx_vendas_pedido_externo')
    } catch (_) {}
    col.addIndex(
      'idx_vendas_pedido_externo',
      true,
      'empresa_id, origem_externa, pedido_externo_id',
      "pedido_externo_id != ''",
    )
    app.save(col)
  },
)
