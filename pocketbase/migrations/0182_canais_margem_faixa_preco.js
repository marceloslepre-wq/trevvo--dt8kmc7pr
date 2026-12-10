/// <reference path="../types.d.ts" />

// Faixa de preço nos canais de margem (ex.: TikTok Shop: 6% + R$ 6 a partir de R$ 50,
// 10% + R$ 4 abaixo). preco_limite_faixa = 0 mantém o canal sem faixa (comportamento antigo).
// Campos não obrigatórios: PocketBase rejeita 0 em number required.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('canais_margem')
    let mudou = false
    for (const nome of ['preco_limite_faixa', 'comissao_abaixo_limite', 'taxa_fixa_abaixo_limite']) {
      if (!col.fields.getByName(nome)) {
        col.fields.add(new NumberField({ name: nome, required: false }))
        mudou = true
      }
    }
    if (mudou) app.save(col)
  },
  (app) => {
    // sem rollback
  },
)
