/**
 * Migration 0158: tray_canais_faturamento
 *
 * Como faturar os pedidos importados da Tray, por empresa e canal de venda
 * (texto de vendas.canal_externo, ex.: "Mercado Livre", "Shopee", "Amazon"):
 * forma de pagamento usada ao finalizar (com a operadora = o marketplace, para a conta
 * a receber ficar contra ele), intermediador e identificador do vendedor na NF-e,
 * modalidade de frete. Idempotente.
 */
migrate(
  (app) => {
    try {
      app.findCollectionByNameOrId('tray_canais_faturamento')
      return
    } catch (_) {}
    const regraAssinante = "@request.auth.id != '' && assinante_id = @request.auth.assinante_id"
    const col = new Collection({
      name: 'tray_canais_faturamento',
      type: 'base',
      listRule: regraAssinante,
      viewRule: regraAssinante,
      createRule: regraAssinante,
      updateRule: regraAssinante + ' && @request.body.assinante_id:isset = false',
      deleteRule: regraAssinante,
      fields: [
        { name: 'assinante_id', type: 'text', required: true, max: 40 },
        { name: 'empresa_id', type: 'text', required: true, max: 40 },
        { name: 'canal', type: 'text', required: true, max: 60 },
        { name: 'forma_pagamento_id', type: 'text', required: false, max: 40 },
        { name: 'intermediador_id', type: 'text', required: false, max: 40 },
        { name: 'identificador_intermediador', type: 'text', required: false, max: 60 },
        { name: 'modalidade_frete', type: 'text', required: false, max: 2 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_tray_canais_fat_empresa_canal ON tray_canais_faturamento (empresa_id, canal)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('tray_canais_faturamento'))
    } catch (_) {}
  },
)
