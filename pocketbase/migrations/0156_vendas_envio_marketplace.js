/**
 * Migration 0156: vendas.envio_marketplace / rastreio_marketplace / enviar_ate
 *
 * Dados de expedição de pedidos vindos de marketplace (via Tray):
 *  - envio_marketplace: número do envio do Mercado Livre (o código de barras da etiqueta);
 *  - rastreio_marketplace: código de rastreio (ex.: Shopee BR...);
 *  - enviar_ate: data/hora limite de envio ('AAAA-MM-DD HH:MM'), quando a Tray informar.
 * Não altera nenhum dado existente. Idempotente.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    let mudou = false
    const novos = [
      { name: 'envio_marketplace', max: 40 },
      { name: 'rastreio_marketplace', max: 60 },
      { name: 'enviar_ate', max: 20 },
    ]
    for (let i = 0; i < novos.length; i++) {
      if (!col.fields.getByName(novos[i].name)) {
        col.fields.add(new TextField({ name: novos[i].name, required: false, max: novos[i].max }))
        mudou = true
      }
    }
    if (mudou) app.save(col)
    console.log('[Migration 0156] vendas: campos de expedição de marketplace prontos.')
  },
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    const nomes = ['envio_marketplace', 'rastreio_marketplace', 'enviar_ate']
    for (let i = 0; i < nomes.length; i++) {
      const f = col.fields.getByName(nomes[i])
      if (f) col.fields.removeById(f.id)
    }
    app.save(col)
  },
)
