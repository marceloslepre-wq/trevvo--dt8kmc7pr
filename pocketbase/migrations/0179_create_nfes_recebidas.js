/// <reference path="../types.d.ts" />

/**
 * Migration 0179: caixa de entrada das NF-e emitidas CONTRA as empresas (Focus NFe "NFe Recebidas").
 * (Reempacotada em v0.0.798 para aplicação no banco vivo — sem alteração de lógica.)
 *
 * - nfes_recebidas: uma linha por chave e empresa, com o resumo da Focus, a manifestação e o
 *   XML completo. status: Aguardando XML -> Pronta -> Importando -> Importada (ou Ignorada,
 *   Cancelada, Erro). nota_entrada_id aponta a nota "Em conferência" criada pela tela.
 * - nfes_recebidas_controle: por empresa, liga/desliga a busca automática, guarda a última
 *   "versao" lida na Focus e a data de início (data_corte).
 *
 * Leitura pelo assinante; gravação só pelo backend (pb_hooks/fiscal_nfes_recebidas.js).
 * Idempotente.
 */
migrate(
  (app) => {
    const regraAssinante = "@request.auth.id != '' && assinante_id = @request.auth.assinante_id"

    let existe = false
    try {
      app.findCollectionByNameOrId('nfes_recebidas')
      existe = true
    } catch (_) {}
    if (!existe) {
      app.save(
        new Collection({
          name: 'nfes_recebidas',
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
            { name: 'numero', type: 'number', required: false },
            { name: 'serie', type: 'text', required: false, max: 5 },
            { name: 'emitente_documento', type: 'text', required: false, max: 20 },
            { name: 'emitente_nome', type: 'text', required: false, max: 200 },
            { name: 'valor_total', type: 'number', required: false },
            { name: 'data_emissao', type: 'text', required: false, max: 40 },
            { name: 'situacao', type: 'text', required: false, max: 30 },
            { name: 'manifestacao', type: 'text', required: false, max: 30 },
            { name: 'nfe_completa', type: 'bool', required: false },
            { name: 'tipo_nfe', type: 'text', required: false, max: 2 },
            { name: 'versao', type: 'number', required: false },
            {
              name: 'status',
              type: 'select',
              required: true,
              values: [
                'Aguardando XML',
                'Pronta',
                'Importando',
                'Importada',
                'Ignorada',
                'Cancelada',
                'Erro',
              ],
              maxSelect: 1,
            },
            { name: 'motivo', type: 'text', required: false, max: 300 },
            { name: 'ultimo_erro', type: 'text', required: false, max: 500 },
            { name: 'cancelada_emitente', type: 'bool', required: false },
            { name: 'ciencia_em', type: 'text', required: false, max: 40 },
            { name: 'reservada_em', type: 'text', required: false, max: 40 },
            { name: 'importada_em', type: 'text', required: false, max: 40 },
            { name: 'nota_entrada_id', type: 'text', required: false, max: 40 },
            { name: 'xml', type: 'text', required: false, max: 3000000 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE UNIQUE INDEX idx_nfes_receb_empresa_chave ON nfes_recebidas (empresa_id, chave)',
            'CREATE INDEX idx_nfes_receb_empresa_status ON nfes_recebidas (empresa_id, status)',
            'CREATE INDEX idx_nfes_receb_assinante ON nfes_recebidas (assinante_id)',
          ],
        }),
      )
    }

    let existeCtrl = false
    try {
      app.findCollectionByNameOrId('nfes_recebidas_controle')
      existeCtrl = true
    } catch (_) {}
    if (!existeCtrl) {
      app.save(
        new Collection({
          name: 'nfes_recebidas_controle',
          type: 'base',
          listRule: regraAssinante,
          viewRule: regraAssinante,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { name: 'assinante_id', type: 'text', required: true, max: 40 },
            { name: 'empresa_id', type: 'text', required: true, max: 40 },
            { name: 'ativo', type: 'bool', required: false },
            { name: 'data_corte', type: 'text', required: false, max: 10 },
            { name: 'ultima_versao', type: 'number', required: false },
            { name: 'ultima_sincronizacao', type: 'text', required: false, max: 40 },
            { name: 'ultimo_sucesso', type: 'bool', required: false },
            { name: 'ultimo_resultado', type: 'text', required: false, max: 1000 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE UNIQUE INDEX idx_nfes_receb_ctrl_empresa ON nfes_recebidas_controle (empresa_id)',
          ],
        }),
      )
    }
  },
  (app) => {
    for (const nome of ['nfes_recebidas', 'nfes_recebidas_controle']) {
      try {
        app.delete(app.findCollectionByNameOrId(nome))
      } catch (_) {}
    }
  },
)
