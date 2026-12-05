/// <reference path="../types.d.ts" />
// [recarga 2026-12-05 — rodada de conferência 13 arquivos + migration 0177]
/**
 * Migration 0177: atualização automática de preço e valor recebido por canal (marketplaces)
 *
 * 1. produtos_precos_canal ganha:
 *    - origem: de onde veio o preço/valor recebido ('api_mercadolivre', 'api_amazon',
 *      'relatorio', 'manual'); vazio nos registros antigos.
 *    - precos_atualizados_em: quando o preço/valor recebido foi gravado pela última vez
 *      (o relatório de margem usa para marcar números antigos).
 * 2. precos_canal_automacao (1 por empresa + marketplace): liga/desliga a rotina diária do
 *    servidor que lê o marketplace e grava preço e valor recebido no canal, com o estado da
 *    rodada em andamento (processada aos poucos pelo cron) e o resumo da última. Só as rotas
 *    /backend/v1/precos-canal/automacao gravam (create/update/delete = null). Idempotente.
 */
migrate(
  (app) => {
    const regraAssinante = "@request.auth.id != '' && assinante_id = @request.auth.assinante_id"

    const ppc = app.findCollectionByNameOrId('produtos_precos_canal')
    let mudou = false
    if (!ppc.fields.getByName('origem')) {
      ppc.fields.add(new TextField({ name: 'origem', required: false, max: 30 }))
      mudou = true
    }
    if (!ppc.fields.getByName('precos_atualizados_em')) {
      ppc.fields.add(new DateField({ name: 'precos_atualizados_em', required: false }))
      mudou = true
    }
    if (mudou) app.save(ppc)

    try {
      app.findCollectionByNameOrId('precos_canal_automacao')
    } catch (_) {
      app.save(
        new Collection({
          name: 'precos_canal_automacao',
          type: 'base',
          listRule: regraAssinante,
          viewRule: regraAssinante,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { name: 'assinante_id', type: 'text', required: true, max: 40 },
            { name: 'empresa_id', type: 'text', required: true, max: 40 },
            { name: 'marketplace', type: 'text', required: true, max: 30 },
            { name: 'ativo', type: 'bool', required: false },
            { name: 'executar_agora', type: 'bool', required: false },
            { name: 'status', type: 'text', required: false, max: 30 },
            { name: 'ultimo_dia', type: 'text', required: false, max: 10 },
            { name: 'iniciado_em', type: 'text', required: false, max: 30 },
            { name: 'terminado_em', type: 'text', required: false, max: 30 },
            { name: 'mensagem', type: 'text', required: false, max: 2000 },
            { name: 'resumo', type: 'text', required: false, max: 20000 },
            { name: 'estado', type: 'json', required: false, maxSize: 5000000 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE UNIQUE INDEX idx_precos_canal_autom ON precos_canal_automacao (empresa_id, marketplace)',
          ],
        }),
      )
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('precos_canal_automacao'))
    } catch (_) {}
    try {
      const ppc = app.findCollectionByNameOrId('produtos_precos_canal')
      const nomes = ['origem', 'precos_atualizados_em']
      for (let i = 0; i < nomes.length; i++) {
        const f = ppc.fields.getByName(nomes[i])
        if (f) ppc.fields.removeById(f.id)
      }
      app.save(ppc)
    } catch (_) {}
  },
)
