/**
 * Migration 0166: notas_historicas
 *
 * Arquivo de consulta das NF-e/NFC-e emitidas ANTES do Trevvo (ex.: Uniplus), importadas
 * a partir dos XMLs autorizados. Serve só para localizar a nota (CPF/CNPJ, nome, número,
 * data) e reimprimir o DANFE. NÃO entra em estoque, financeiro, livros fiscais nem SPED:
 * nenhuma rotina do Trevvo lê esta tabela.
 *
 * Gravação só pelo hook POST /backend/v1/notas-historicas/importar (admin), que confere
 * se o emitente da nota é empresa do assinante e pula chaves já importadas.
 * Leitura pelo assinante (listRule/viewRule). Idempotente.
 */
migrate(
  (app) => {
    try {
      app.findCollectionByNameOrId('notas_historicas')
      return
    } catch (_) {}
    const regraAssinante = "@request.auth.id != '' && assinante_id = @request.auth.assinante_id"
    const col = new Collection({
      name: 'notas_historicas',
      type: 'base',
      listRule: regraAssinante,
      viewRule: regraAssinante,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'assinante_id', type: 'text', required: true, max: 40 },
        { name: 'empresa_id', type: 'text', required: true, max: 40 },
        { name: 'chave', type: 'text', required: true, min: 44, max: 44 },
        { name: 'modelo', type: 'text', required: false, max: 2 },
        { name: 'serie', type: 'text', required: false, max: 3 },
        { name: 'numero', type: 'number', required: false },
        { name: 'tipo', type: 'text', required: false, max: 10 },
        { name: 'data_emissao', type: 'text', required: false, max: 40 },
        { name: 'data', type: 'text', required: false, max: 10 },
        { name: 'natureza', type: 'text', required: false, max: 120 },
        { name: 'dest_doc', type: 'text', required: false, max: 20 },
        { name: 'dest_nome', type: 'text', required: false, max: 120 },
        { name: 'dest_uf', type: 'text', required: false, max: 2 },
        { name: 'valor_total', type: 'number', required: false },
        { name: 'protocolo', type: 'text', required: false, max: 20 },
        {
          name: 'situacao',
          type: 'select',
          required: true,
          values: ['Autorizada', 'Cancelada'],
          maxSelect: 1,
        },
        { name: 'cancelamento_data', type: 'text', required: false, max: 40 },
        { name: 'cancelamento_motivo', type: 'text', required: false, max: 300 },
        { name: 'xml', type: 'text', required: true, max: 3000000 },
        { name: 'xml_cancelamento', type: 'text', required: false, max: 200000 },
        { name: 'origem', type: 'text', required: false, max: 40 },
        { name: 'arquivo', type: 'text', required: false, max: 200 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_notas_hist_assinante_chave ON notas_historicas (assinante_id, chave)',
        'CREATE INDEX idx_notas_hist_empresa_data ON notas_historicas (empresa_id, data)',
        'CREATE INDEX idx_notas_hist_dest_doc ON notas_historicas (dest_doc)',
        'CREATE INDEX idx_notas_hist_numero ON notas_historicas (numero)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('notas_historicas'))
    } catch (_) {}
  },
)
