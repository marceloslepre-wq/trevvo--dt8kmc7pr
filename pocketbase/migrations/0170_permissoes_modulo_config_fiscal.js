/// <reference path="../types.d.ts" />

/**
 * Migration 0170: o select "modulo" de permissoes não aceitava 'config_fiscal' (tela
 * Configuração fiscal, v0.0.374), então salvar qualquer perfil não-administrador dava
 * "Failed to create record" (Invalid value config_fiscal). Acrescenta os módulos da tabela de
 * rotas que faltam, mantendo todos os valores atuais.
 *
 * Lição (vendas 0147-0151 / compras 0163): mudar campo.values não persiste no Skip; o select é
 * recriado com o MESMO id (mantém a coluna e os dados).
 *
 * [recarga 2026-12-03 — empacotamento da migration 0170] (marca de recarga, sem alteração de lógica)
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('permissoes')
    const atual = col.fields.getByName('modulo')
    const todos = [
      'painel',
      'empresas',
      'usuarios',
      'perfis_acesso',
      'clientes',
      'fornecedores',
      'produtos',
      'marcas',
      'grupos_categorias',
      'unidades_medida',
      'tabelas_fiscais',
      'condicoes_pagamento',
      'estoque',
      'compras',
      'notas_entrada',
      'financeiro_bancos',
      'financeiro_pagar',
      'financeiro_receber',
      'vendas',
      'pdv',
      'caixa',
      'notas_saida',
      'sped',
      'relatorios',
      'configuracoes',
      'config_fiscal',
    ]
    const valores = []
    const existentes = (atual && atual.values) || []
    for (let i = 0; i < existentes.length; i++) {
      const v = String(existentes[i])
      if (valores.indexOf(v) < 0) valores.push(v)
    }
    for (let i = 0; i < todos.length; i++) {
      if (valores.indexOf(todos[i]) < 0) valores.push(todos[i])
    }
    col.fields.add(
      new SelectField({
        id: atual.id,
        name: 'modulo',
        required: true,
        maxSelect: 1,
        values: valores,
      }),
    )
    app.save(col)
  },
  () => {
    // Sem volta: remover valores invalidaria permissões já gravadas.
  },
)
