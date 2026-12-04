// [recarga 2026-12-04 — rodada de conferência tray_automacao + migration 0174]
/**
 * Migration 0174: rotina automática da Tray
 *
 * tray_automacao (1 por empresa): liga/desliga, horários (ex.: "06:00,11:20,14:00", horário de
 * Brasília), usuário administrador em nome de quem a rotina roda, endereço do Trevvo e o pedido
 * de "executar agora". Só as rotas /backend/v1/tray/automacao/* gravam (create/update = null).
 * tray_automacao_execucoes: uma linha por rodada (empresa + horário do dia), com o resumo; o
 * índice único impede rodar duas vezes o mesmo horário. Idempotente.
 */
migrate(
  (app) => {
    const regraAssinante = "@request.auth.id != '' && assinante_id = @request.auth.assinante_id"
    try {
      app.findCollectionByNameOrId('tray_automacao')
    } catch (_) {
      app.save(
        new Collection({
          name: 'tray_automacao',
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
            { name: 'horarios', type: 'text', required: false, max: 200 },
            { name: 'url_base', type: 'text', required: false, max: 200 },
            { name: 'executor_auth_id', type: 'text', required: false, max: 40 },
            { name: 'executor_nome', type: 'text', required: false, max: 120 },
            { name: 'dias_importacao', type: 'number', required: false },
            { name: 'executar_agora', type: 'bool', required: false },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE UNIQUE INDEX idx_tray_automacao_empresa ON tray_automacao (empresa_id)',
          ],
        }),
      )
    }
    try {
      app.findCollectionByNameOrId('tray_automacao_execucoes')
    } catch (_) {
      app.save(
        new Collection({
          name: 'tray_automacao_execucoes',
          type: 'base',
          listRule: regraAssinante,
          viewRule: regraAssinante,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { name: 'assinante_id', type: 'text', required: true, max: 40 },
            { name: 'empresa_id', type: 'text', required: true, max: 40 },
            { name: 'slot', type: 'text', required: true, max: 40 },
            { name: 'iniciado_em', type: 'text', required: false, max: 30 },
            { name: 'terminado_em', type: 'text', required: false, max: 30 },
            { name: 'status', type: 'text', required: false, max: 30 },
            { name: 'resumo', type: 'text', required: false, max: 20000 },
            { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
            { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
          ],
          indexes: [
            'CREATE UNIQUE INDEX idx_tray_autom_exec_slot ON tray_automacao_execucoes (empresa_id, slot)',
          ],
        }),
      )
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('tray_automacao_execucoes'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('tray_automacao'))
    } catch (_) {}
  },
)
