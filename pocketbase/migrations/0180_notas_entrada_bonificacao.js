/// <reference path="../types.d.ts" />

// Bonificação dentro da nota de entrada (itens com CFOP 5910/6910):
// - notas_entrada.ratear_bonificacao: marcada, o valor da bonificação baixa o custo de todos
//   os itens; desmarcada, só dos itens escolhidos (padrão: os próprios itens bonificados).
// - notas_entrada_itens.recebe_bonificacao: item escolhido para receber o desconto.
// - notas_entrada_itens.ajuste_bonificacao: quanto da bonificação baixou o custo do item no
//   lançamento (informativo).
migrate(
  (app) => {
    const notas = app.findCollectionByNameOrId('notas_entrada')
    if (!notas.fields.getByName('ratear_bonificacao')) {
      notas.fields.add(new BoolField({ name: 'ratear_bonificacao', required: false }))
      app.save(notas)
    }
    const itens = app.findCollectionByNameOrId('notas_entrada_itens')
    let mudou = false
    if (!itens.fields.getByName('recebe_bonificacao')) {
      itens.fields.add(new BoolField({ name: 'recebe_bonificacao', required: false }))
      mudou = true
    }
    if (!itens.fields.getByName('ajuste_bonificacao')) {
      itens.fields.add(new NumberField({ name: 'ajuste_bonificacao', required: false }))
      mudou = true
    }
    if (mudou) app.save(itens)
  },
  (app) => {
    // sem rollback
  },
)
