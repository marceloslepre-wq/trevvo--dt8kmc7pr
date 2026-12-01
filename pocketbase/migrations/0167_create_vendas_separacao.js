// @ts-check
/// <reference path="../types.d.ts" />

/**
 * Migration 0167: separação e embalagem de pedidos (Trevvo Móvel > Separação e envio)
 *
 * Um registro por venda/pedido. Não altera a venda nem a nota: é só o controle de quem
 * separou/embalou. Faturar continua livre, por qualquer tela.
 * - status: 'Em separação' | 'Embalado'
 * - itens_separados: { [vendas_itens.id]: quantidade separada }
 * - embalado_em / embalado_por: quando e quem marcou "Embalado, liberar para entrega"
 * Idempotente.
 * (recarga: reaplicação da migration 0167 — nenhum conteúdo de lógica alterado)
 */
migrate(
  (app) => {
    try {
      app.findCollectionByNameOrId('vendas_separacao')
      return
    } catch (_) {}

    const regraAssinante = "@request.auth.id != '' && assinante_id = @request.auth.assinante_id"
    const assinantesCol = app.findCollectionByNameOrId('assinantes')
    const empresasCol = app.findCollectionByNameOrId('empresas')

    const col = new Collection({
      name: 'vendas_separacao',
      type: 'base',
      listRule: regraAssinante,
      viewRule: regraAssinante,
      createRule: regraAssinante,
      updateRule: regraAssinante + ' && @request.body.assinante_id:isset = false',
      deleteRule: regraAssinante,
      fields: [
        {
          name: 'assinante_id',
          type: 'relation',
          required: true,
          collectionId: assinantesCol.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        {
          name: 'empresa_id',
          type: 'relation',
          required: true,
          collectionId: empresasCol.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        { name: 'venda_id', type: 'text', required: true, max: 30 },
        { name: 'status', type: 'text', required: false, max: 30 },
        { name: 'itens_separados', type: 'json', required: false, maxSize: 200000 },
        { name: 'separado_por', type: 'text', required: false, max: 120 },
        { name: 'embalado_em', type: 'text', required: false, max: 40 },
        { name: 'embalado_por', type: 'text', required: false, max: 120 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_vsep_venda ON vendas_separacao (venda_id)',
        'CREATE INDEX idx_vsep_empresa_status ON vendas_separacao (empresa_id, status)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('vendas_separacao'))
    } catch (_) {}
  },
)
