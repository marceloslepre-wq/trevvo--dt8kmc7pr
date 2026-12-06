/// <reference path="../types.d.ts" />

/**
 * Migration 0178: TikTok Shop — conexão da loja por empresa (app "Trevvo ERP" da Mill no
 * TikTok Shop Partner Center), no mesmo padrão da Amazon (0175). Coleções fechadas para o
 * navegador (regras = null): só o backend (pb_hooks/tiktok_conexao.js) lê e grava. Os tokens
 * nunca chegam ao navegador.
 *
 * - tiktok_contas: uma loja do TikTok Shop por empresa, com os tokens e o cipher da loja.
 * - tiktok_oauth_estados: valores de uso único (state) do fluxo de autorização.
 *
 * Só cria o que ainda não existe. Idempotente.
 * [recarga 2026-12-06 v0.0.789 — rodada de conferência TikTok]
 */
migrate(
  (app) => {
    const empresasCol = app.findCollectionByNameOrId('empresas')
    const assinantesCol = app.findCollectionByNameOrId('assinantes')

    let existeContas = false
    try {
      app.findCollectionByNameOrId('tiktok_contas')
      existeContas = true
    } catch (_) {}

    if (!existeContas) {
      app.save(
        new Collection({
          name: 'tiktok_contas',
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
            { name: 'open_id', type: 'text', required: false },
            { name: 'vendedor_nome', type: 'text', required: false },
            { name: 'loja_id', type: 'text', required: false },
            { name: 'loja_nome', type: 'text', required: false },
            { name: 'loja_codigo', type: 'text', required: false },
            { name: 'loja_cipher', type: 'text', required: false },
            { name: 'loja_regiao', type: 'text', required: false },
            { name: 'escopos', type: 'text', required: false },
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
          indexes: ['CREATE INDEX idx_tiktok_contas_empresa ON tiktok_contas (empresa_id)'],
        }),
      )
    }

    let existeEstados = false
    try {
      app.findCollectionByNameOrId('tiktok_oauth_estados')
      existeEstados = true
    } catch (_) {}

    if (!existeEstados) {
      app.save(
        new Collection({
          name: 'tiktok_oauth_estados',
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
          indexes: ['CREATE INDEX idx_tiktok_estados_estado ON tiktok_oauth_estados (estado)'],
        }),
      )
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('tiktok_oauth_estados'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('tiktok_contas'))
    } catch (_) {}
  },
)
