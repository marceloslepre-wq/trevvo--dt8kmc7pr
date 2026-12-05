/// <reference path="../types.d.ts" />
// [recarga 2026-12-05] regravado na rodada de conferência v0.0.779 para o empacotamento pegar o arquivo.

/**
 * Amazon (SP-API) — conexão da conta de vendedor por empresa (Login with Amazon), no mesmo
 * padrão da conexão da Shopee (0143). Coleções fechadas para o navegador (regras = null): só o
 * backend (pb_hooks/amazon_conexao.js) lê e grava. Os tokens nunca chegam ao navegador.
 *
 * - amazon_contas: uma conta de vendedor da Amazon por empresa, com os tokens.
 * - amazon_oauth_estados: valores de uso único (state) do fluxo de autorização.
 *
 * Só cria o que ainda não existe. Idempotente.
 */
migrate(
  (app) => {
    const empresasCol = app.findCollectionByNameOrId('empresas')
    const assinantesCol = app.findCollectionByNameOrId('assinantes')

    let existeContas = false
    try {
      app.findCollectionByNameOrId('amazon_contas')
      existeContas = true
    } catch (_) {}

    if (!existeContas) {
      app.save(
        new Collection({
          name: 'amazon_contas',
          type: 'base',
          listRule: null,
          viewRule: null,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            {
              name: 'assinante_id',
              type: 'relation',
              required: false,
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
            { name: 'selling_partner_id', type: 'text', required: false },
            { name: 'loja_nome', type: 'text', required: false },
            { name: 'marketplace_id', type: 'text', required: false },
            { name: 'access_token', type: 'text', required: false },
            { name: 'refresh_token', type: 'text', required: false },
            { name: 'token_expira_em', type: 'text', required: false },
            { name: 'refresh_expira_em', type: 'text', required: false },
            {
              name: 'status',
              type: 'select',
              required: false,
              maxSelect: 1,
              values: ['Conectada', 'Reconectar', 'Desconectada'],
            },
            { name: 'ultimo_erro', type: 'text', required: false },
            { name: 'ultima_renovacao_em', type: 'text', required: false },
            { name: 'conectada_em', type: 'text', required: false },
            { name: 'conectada_por', type: 'text', required: false },
            { name: 'ativo', type: 'bool', required: false },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: ['CREATE INDEX idx_amazon_contas_empresa ON amazon_contas (empresa_id)'],
        }),
      )
    }

    let existeEstados = false
    try {
      app.findCollectionByNameOrId('amazon_oauth_estados')
      existeEstados = true
    } catch (_) {}

    if (!existeEstados) {
      app.save(
        new Collection({
          name: 'amazon_oauth_estados',
          type: 'base',
          listRule: null,
          viewRule: null,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { name: 'estado', type: 'text', required: true },
            { name: 'assinante_id', type: 'text', required: false },
            { name: 'empresa_id', type: 'text', required: false },
            { name: 'usuario_id', type: 'text', required: false },
            { name: 'retorno_url', type: 'text', required: false },
            { name: 'expira_em', type: 'text', required: false },
            { name: 'usado', type: 'bool', required: false },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: ['CREATE INDEX idx_amazon_estados_estado ON amazon_oauth_estados (estado)'],
        }),
      )
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('amazon_oauth_estados'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('amazon_contas'))
    } catch (_) {}
  },
)
