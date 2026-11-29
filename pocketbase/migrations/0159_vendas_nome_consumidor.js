/**
 * Migration 0159: vendas.nome_consumidor
 *
 * Nome do consumidor não cadastrado (ex.: devolução de venda feita para "Consumidor Final"):
 * a NF-e de devolução exige nome e CPF de quem devolve. O CPF já tem campo
 * (cpf_cnpj_consumidor); o nome fica aqui para o "Tentar de novo" reaproveitar. Idempotente.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    if (!col.fields.getByName('nome_consumidor')) {
      col.fields.add(new TextField({ name: 'nome_consumidor', required: false, max: 120 }))
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    if (col.fields.getByName('nome_consumidor')) {
      col.fields.removeByName('nome_consumidor')
      app.save(col)
    }
  },
)
