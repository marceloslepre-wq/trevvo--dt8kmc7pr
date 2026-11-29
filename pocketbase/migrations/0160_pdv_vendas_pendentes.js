/**
 * Migration 0160: venda enviada para o caixa
 *
 * 1. pdv_vendas_pendentes: carrinho do PDV que um vendedor "envia para o caixa" para outro
 *    terminal (o caixa com gaveta) puxar e finalizar. Guarda o carrinho em JSON (mesmo formato
 *    do rascunho do PDV); a venda de verdade só é criada quando o caixa finaliza.
 *    status: Pendente -> Puxada (caixa abriu no PDV) -> Finalizada (venda_id) | Descartada.
 * 2. pdv_terminais.bloqueia_dinheiro: terminal sem gaveta não aceita pagamento em dinheiro.
 * Idempotente.
 */
migrate(
  (app) => {
    let existe = false
    try {
      app.findCollectionByNameOrId('pdv_vendas_pendentes')
      existe = true
    } catch (_) {}
    if (!existe) {
      const regraAssinante = "@request.auth.id != '' && assinante_id = @request.auth.assinante_id"
      const col = new Collection({
        name: 'pdv_vendas_pendentes',
        type: 'base',
        listRule: regraAssinante,
        viewRule: regraAssinante,
        createRule: regraAssinante,
        updateRule: regraAssinante + ' && @request.body.assinante_id:isset = false',
        deleteRule: null,
        fields: [
          { name: 'assinante_id', type: 'text', required: true, max: 40 },
          { name: 'empresa_id', type: 'text', required: true, max: 40 },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['Pendente', 'Puxada', 'Finalizada', 'Descartada'],
            maxSelect: 1,
          },
          { name: 'dados', type: 'json', required: true, maxSize: 2000000 },
          { name: 'valor_total', type: 'number', required: false },
          { name: 'qtd_itens', type: 'number', required: false },
          { name: 'cliente_nome', type: 'text', required: false, max: 200 },
          { name: 'vendedor_id', type: 'text', required: false, max: 40 },
          { name: 'vendedor_nome', type: 'text', required: false, max: 120 },
          { name: 'terminal_origem_id', type: 'text', required: false, max: 40 },
          { name: 'terminal_origem_nome', type: 'text', required: false, max: 120 },
          { name: 'operador_origem_id', type: 'text', required: false, max: 40 },
          { name: 'operador_origem_nome', type: 'text', required: false, max: 120 },
          { name: 'puxada_por_id', type: 'text', required: false, max: 40 },
          { name: 'puxada_por_nome', type: 'text', required: false, max: 120 },
          { name: 'venda_id', type: 'text', required: false, max: 40 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_pdv_pendentes_empresa_status ON pdv_vendas_pendentes (empresa_id, status)',
        ],
      })
      app.save(col)
    }

    const term = app.findCollectionByNameOrId('pdv_terminais')
    if (!term.fields.getByName('bloqueia_dinheiro')) {
      term.fields.add(new BoolField({ name: 'bloqueia_dinheiro', required: false }))
      app.save(term)
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('pdv_vendas_pendentes'))
    } catch (_) {}
    try {
      const term = app.findCollectionByNameOrId('pdv_terminais')
      if (term.fields.getByName('bloqueia_dinheiro')) {
        term.fields.removeByName('bloqueia_dinheiro')
        app.save(term)
      }
    } catch (_) {}
  },
)
