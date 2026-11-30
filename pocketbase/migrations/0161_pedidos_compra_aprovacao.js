/// <reference path="../types.d.ts" />

// Aprovação de pedidos de compra pelo administrador.
// 1. status ganha 'Aguardando aprovação' e 'Aprovado' (lista reescrita por inteiro).
// 2. Campos de registro da aprovação / reprovação.
// 3. Regras: o cliente não pode gravar status 'Aprovado' nem os campos aprovado_* (só a rota
//    POST /backend/v1/compras/pedidos/aprovacao, que roda como $app); 'Enviado' só a partir
//    de 'Aprovado'; valores e fornecedor só mudam em Rascunho; itens só mudam em Rascunho.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('pedidos_compra')

    const campo = col.fields.getByName('status')
    if (campo) {
      const lista = []
      const atuais = campo.values || []
      for (let i = 0; i < atuais.length; i++) lista.push(String(atuais[i]))
      const novos = ['Aguardando aprovação', 'Aprovado']
      for (let j = 0; j < novos.length; j++) {
        if (lista.indexOf(novos[j]) < 0) lista.push(novos[j])
      }
      campo.values = lista
    }

    const textos = [
      'aprovado_por_id',
      'aprovado_por_nome',
      'reprovado_por_nome',
      'motivo_reprovacao',
      'enviado_aprovacao_por_nome',
    ]
    for (let k = 0; k < textos.length; k++) {
      if (!col.fields.getByName(textos[k])) {
        col.fields.add(new TextField({ name: textos[k], required: false, max: 1000 }))
      }
    }
    const datas = ['aprovado_em', 'reprovado_em', 'enviado_aprovacao_em']
    for (let m = 0; m < datas.length; m++) {
      if (!col.fields.getByName(datas[m])) {
        col.fields.add(new DateField({ name: datas[m], required: false }))
      }
    }

    const regraStatus =
      "(@request.body.status:isset = false || (@request.body.status != 'Aprovado' && " +
      "(@request.body.status != 'Enviado' || status = 'Aprovado' || status = 'Enviado')))" +
      ' && @request.body.aprovado_por_id:isset = false && @request.body.aprovado_por_nome:isset = false' +
      ' && @request.body.aprovado_em:isset = false' +
      " && (status = 'Rascunho' || (@request.body.valor_total:isset = false && " +
      '@request.body.fornecedor_id:isset = false && @request.body.condicao_pagamento_id:isset = false))'
    const regraCriacao =
      "(@request.body.status:isset = false || @request.body.status = 'Rascunho')" +
      ' && @request.body.aprovado_por_id:isset = false && @request.body.aprovado_em:isset = false'

    if (col.updateRule !== null && String(col.updateRule).indexOf('aprovado_por_id') < 0) {
      col.updateRule = '(' + col.updateRule + ') && ' + regraStatus
    }
    if (col.createRule !== null && String(col.createRule).indexOf('aprovado_por_id') < 0) {
      col.createRule = '(' + col.createRule + ') && ' + regraCriacao
    }
    app.save(col)

    const itens = app.findCollectionByNameOrId('pedidos_compra_itens')
    const regraItem = "pedido_id.status = 'Rascunho'"
    if (itens.createRule !== null && String(itens.createRule).indexOf(regraItem) < 0) {
      itens.createRule = '(' + itens.createRule + ') && ' + regraItem
    }
    if (itens.updateRule !== null && String(itens.updateRule).indexOf(regraItem) < 0) {
      itens.updateRule = '(' + itens.updateRule + ') && ' + regraItem
    }
    if (itens.deleteRule !== null && String(itens.deleteRule).indexOf(regraItem) < 0) {
      itens.deleteRule = '(' + itens.deleteRule + ') && ' + regraItem
    }
    app.save(itens)
  },
  (app) => {
    // sem rollback: pedidos já gravados com os novos status ficariam inválidos
  },
)
