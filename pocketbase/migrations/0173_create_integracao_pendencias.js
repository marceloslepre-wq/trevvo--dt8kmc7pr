/**
 * Migration 0173: integracao_pendencias
 *
 * Problemas das integrações (hoje: Tray) que precisam de alguém: pedido que não entrou na
 * importação, pedido que não faturou, NF-e rejeitada, nota que não subiu para a Tray.
 * Uma linha aberta por empresa + etapa + venda (ou pedido externo, quando a venda ainda não
 * existe). Quando a etapa dá certo depois, a linha é marcada como resolvida.
 * Mostrada no status da lista de pedidos e no card "Pendências" da tela da Tray. Idempotente.
 */
migrate(
  (app) => {
    try {
      app.findCollectionByNameOrId('integracao_pendencias')
      return
    } catch (_) {}
    const regraAssinante = "@request.auth.id != '' && assinante_id = @request.auth.assinante_id"
    const col = new Collection({
      name: 'integracao_pendencias',
      type: 'base',
      listRule: regraAssinante,
      viewRule: regraAssinante,
      createRule: regraAssinante,
      updateRule: regraAssinante + ' && @request.body.assinante_id:isset = false',
      deleteRule: regraAssinante,
      fields: [
        { name: 'assinante_id', type: 'text', required: true, max: 40 },
        { name: 'empresa_id', type: 'text', required: true, max: 40 },
        { name: 'origem', type: 'text', required: false, max: 30 },
        { name: 'etapa', type: 'text', required: true, max: 30 },
        { name: 'venda_id', type: 'text', required: false, max: 40 },
        { name: 'venda_numero', type: 'number', required: false },
        { name: 'pedido_externo_id', type: 'text', required: false, max: 60 },
        { name: 'canal', type: 'text', required: false, max: 60 },
        { name: 'mensagem', type: 'text', required: false, max: 2000 },
        { name: 'ocorrencias', type: 'number', required: false },
        { name: 'ultima_em', type: 'text', required: false, max: 30 },
        { name: 'resolvida', type: 'bool', required: false },
        { name: 'resolvida_em', type: 'text', required: false, max: 30 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_integ_pend_empresa ON integracao_pendencias (empresa_id, resolvida)',
        'CREATE INDEX idx_integ_pend_venda ON integracao_pendencias (venda_id)',
        'CREATE INDEX idx_integ_pend_pedido ON integracao_pendencias (pedido_externo_id)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('integracao_pendencias'))
    } catch (_) {}
  },
)
