// @ts-check
/// <reference path="../types.d.ts" />

/**
 * Migration 0169: escrita em contas_pagar / contas_receber pelo perfil de acesso
 *
 * A 0134 deixou create/update dessas coleções só para master/admin. Com isso um usuário
 * de perfil "Financeiro" (com Contas a Pagar criar/editar marcado) via o botão
 * "Novo título" mas o Salvar era recusado pela API.
 *
 * Agora, além de master/admin, pode criar/editar o usuário que:
 *  - tem vínculo ativo com a empresa do título (usuarios_empresas), e
 *  - tem um perfil (usuarios.perfil_id) com a permissão do módulo marcada
 *    (permissoes.modulo = financeiro_pagar/financeiro_receber, pode_criar / pode_editar).
 * Delete continua só superuser (inalterado).
 */

migrate(
  (app) => {
    const base = "@request.auth.id != '' && empresa_id.assinante_id = @request.auth.assinante_id"
    const admin = "(@request.auth.tipo = 'master' || @request.auth.is_admin = true)"
    const vinculo =
      '@collection.usuarios_empresas.empresa_id ?= empresa_id && @collection.usuarios_empresas.auth_user_id ?= @request.auth.id && @collection.usuarios_empresas.ativo ?= true'
    const porPerfil = (modulo, campo) =>
      '(' +
      vinculo +
      ' && @collection.usuarios:u.auth_user_id ?= @request.auth.id' +
      ' && @collection.permissoes:p.perfil_id ?= @collection.usuarios:u.perfil_id' +
      " && @collection.permissoes:p.modulo ?= '" +
      modulo +
      "'" +
      ' && @collection.permissoes:p.' +
      campo +
      ' ?= true)'
    const regra = (modulo, campo) =>
      base + ' && (' + admin + ' || ' + porPerfil(modulo, campo) + ')'

    const pagar = app.findCollectionByNameOrId('contas_pagar')
    pagar.createRule = regra('financeiro_pagar', 'pode_criar')
    pagar.updateRule = regra('financeiro_pagar', 'pode_editar')
    app.save(pagar)

    const receber = app.findCollectionByNameOrId('contas_receber')
    receber.createRule = regra('financeiro_receber', 'pode_criar')
    receber.updateRule = regra('financeiro_receber', 'pode_editar')
    app.save(receber)
  },
  (app) => {
    const escritaAdmin =
      "@request.auth.id != '' && empresa_id.assinante_id = @request.auth.assinante_id && (@request.auth.tipo = 'master' || @request.auth.is_admin = true)"
    const nomes = ['contas_pagar', 'contas_receber']
    for (let i = 0; i < nomes.length; i++) {
      const c = app.findCollectionByNameOrId(nomes[i])
      c.createRule = escritaAdmin
      c.updateRule = escritaAdmin
      app.save(c)
    }
  },
)
