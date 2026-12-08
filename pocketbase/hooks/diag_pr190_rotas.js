/// <reference path="../pb_data/types.d.ts" />
// DIAG hook temporário (rodada PR 190, 08/12/2026): testa POST anônimo nas duas
// rotas do PR 190 por loopback (padrão diag_limpeza_auth.js v0.0.632). Será
// esvaziado antes do commit.
cronAdd('diag_pr190_rotas', '*/2 * * * *', () => {
  const rotas = [
    'http://127.0.0.1:8090/backend/v1/notas-entrada/corrigir-credito-icms',
    'http://127.0.0.1:8090/notas-entrada/lancar',
  ]
  for (let i = 0; i < rotas.length; i++) {
    let status = -1
    let corpo = ''
    try {
      const res = $http.send({
        method: 'POST',
        url: rotas[i],
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
        timeout: 15,
      })
      status = res.statusCode
      corpo = (res.raw || '').slice(0, 200)
    } catch (e) {
      corpo = String(e).slice(0, 200)
    }
    console.log('[diag-pr190] POST anonimo ' + rotas[i] + ' -> HTTP ' + status + ' | ' + corpo)
  }
})
