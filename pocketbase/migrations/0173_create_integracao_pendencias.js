/// <reference path="../pb_data/types.d.ts" />
// [recarga v0.0.771 — rodada de conferência de arquivos Tray + pendências de integração]
// Migration 0173: cria a coleção integracao_pendencias (pendências de integração Tray/ML).
// Idempotente: se a coleção já existe, o up não faz nada; down remove com try/catch.

migrate(
  (app) => {
    try {
      if (app.findCollectionByNameOrId('integracao_pendencias') !== null) {
        return null // já aplicada — nada a fazer
      }
    } catch (e) {
      // coleção ainda não existe — seguir com a criação
    }

    const collection = new Collection({
      sys: {
        id: 'pbc_integracao_pendencias',
      },
      name: 'integracao_pendencias',
      type: 'base',
      listRule: 'assinante_id = @request.auth.assinante_id',
      viewRule: 'assinante_id = @request.auth.assinante_id',
      createRule: 'assinante_id = @request.auth.assinante_id',
      updateRule: 'assinante_id = @request.auth.assinante_id && assinante_id:isset = false',
      deleteRule: 'assinante_id = @request.auth.assinante_id',
      fields: [
        { name: 'assinante_id', type: 'text', required: true, presentable: true, max: 20 },
        { name: 'empresa_id', type: 'text', required: true, max: 20 },
        { name: 'origem', type: 'text', max: 50 },
        { name: 'etapa', type: 'text', max: 50 },
        { name: 'venda_id', type: 'text', max: 20 },
        { name: 'venda_numero', type: 'text', max: 50 },
        { name: 'pedido_externo_id', type: 'text', max: 50 },
        { name: 'canal', type: 'text', max: 50 },
        { name: 'mensagem', type: 'text', max: 2000 },
        { name: 'ocorrencias', type: 'number', min: 0 },
        { name: 'ultima_em', type: 'date' },
        { name: 'resolvida', type: 'bool' },
        { name: 'resolvida_em', type: 'date' },
        { name: 'created', type: 'autodate', onCreate: true },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_pendencias_empresa_resolvida ON integracao_pendencias (empresa_id, resolvida)',
        'CREATE INDEX idx_pendencias_venda_id ON integracao_pendencias (venda_id)',
        'CREATE INDEX idx_pendencias_pedido_externo ON integracao_pendencias (pedido_externo_id)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    // down: remove a coleção, se existir
    try {
      const col = app.findCollectionByNameOrId('integracao_pendencias')
      if (col !== null) {
        app.delete(col)
      }
    } catch (e) {}
  },
)
