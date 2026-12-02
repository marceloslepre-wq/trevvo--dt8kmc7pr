/// <reference path="../types.d.ts" />

/**
 * tray_notas_fiscais.js — Nota fiscal dos pedidos Tray (consultar e enviar para a Tray).
 *
 * O Trevvo emite a NF-e do pedido importado da Tray, mas a Tray (e, por ela, os marketplaces)
 * só libera o envio quando o pedido tem a nota registrada. Esta rota:
 *  - acao 'consultar': lê na Tray as notas já registradas em cada pedido
 *    (GET /orders/{id}/invoices; se a rota não existir, lê OrderInvoice de /orders/{id}/complete).
 *    Serve também para saber se o Uniplus já tinha registrado nota em pedidos antigos.
 *  - acao 'enviar': para cada venda com NF-e AUTORIZADA, registra a nota no pedido da Tray
 *    (POST /orders/{id}/invoices). Antes confere na Tray: se a mesma chave já estiver lá, não
 *    envia de novo. Exige administrador e confirmar = true.
 *
 * Só leitura no Trevvo (nenhum campo novo, nenhuma migration): o que vale é o que está na Tray. [recarga v0.0.714 — 2026-12-01, conferência tray_notas_fiscais + NotasFiscaisTray]
 * No máximo 25 vendas por chamada.
 * ATENÇÃO JSVM (Goja): nenhuma função no topo do arquivo; sem spread; sem require; rota sem
 * parâmetro de caminho.
 *
 * Rota:
 *   POST /backend/v1/tray/notas-fiscais
 *   body { empresa_id, acao: 'consultar' | 'enviar', venda_ids: [], confirmar: true }
 */
routerAdd(
  'POST',
  '/backend/v1/tray/notas-fiscais',
  (c) => {
    const auth = c.auth || c.get('authRecord')
    if (!auth) return c.json(401, { sucesso: false, mensagem: 'Autenticação obrigatória.' })

    // ---- Helpers locais (JSVM: precisam ficar DENTRO do callback) ----
    function idValido(v) {
      return typeof v === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(v)
    }

    function eMasterLocal(auth) {
      if (!auth) return false
      try {
        const userRec = $app.findRecordById('_pb_users_auth_', auth.id)
        return !!(userRec && userRec.getString('tipo') === 'master')
      } catch (_) {
        return false
      }
    }

    // Devolve { usuarioRec, assinanteId, admin, empresas[] } seguindo a mesma regra de tenancy.js
    function contextoDoUsuario(auth) {
      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + auth.id + "' || id = '" + auth.id + "'",
          '-created',
          1,
          0,
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}
      if (!usuarioRec) throw new BadRequestError('Registro de usuário ERP não encontrado.')

      let assinanteId = usuarioRec.getString('assinante_id')
      if (!assinanteId) throw new BadRequestError('Usuário sem vínculo com assinante.')

      const master = eMasterLocal(auth)
      if (master) {
        try {
          if ($app.hasTable('master_impersonacoes')) {
            const imp = $app.findRecordsByFilter(
              'master_impersonacoes',
              "user_id = '" + auth.id + "'",
              '-created',
              1,
              0,
            )
            if (imp && imp.length > 0 && imp[0].getString('assinante_id')) {
              assinanteId = imp[0].getString('assinante_id')
            }
          }
        } catch (_) {}
      }

      let admin = master
      const perfilId = usuarioRec.getString('perfil_id')
      if (!admin && perfilId) {
        try {
          const perfilRec = $app.findRecordById('perfis_acesso', perfilId)
          if (perfilRec && perfilRec.getBool('ativo') && perfilRec.getBool('administrador')) {
            admin = true
          }
        } catch (_) {}
      }

      let empresas = []
      if (admin) {
        try {
          empresas = $app.findRecordsByFilter(
            'empresas',
            "assinante_id = '" + assinanteId + "' && ativo = true",
            'codigo',
            500,
            0,
          )
        } catch (_) {
          empresas = []
        }
      } else {
        const ids = {}
        const padraoId = usuarioRec.getString('empresa_padrao_id')
        if (padraoId) ids[padraoId] = true
        try {
          const vinc = $app.findRecordsByFilter(
            'usuarios_empresas',
            "usuario_id = '" + usuarioRec.id + "' && ativo = true",
            '',
            500,
            0,
          )
          for (let i = 0; i < vinc.length; i++) {
            const eId = vinc[i].getString('empresa_id')
            if (eId) ids[eId] = true
          }
        } catch (_) {}
        Object.keys(ids).forEach((eId) => {
          try {
            const emp = $app.findRecordById('empresas', eId)
            if (emp && emp.getBool('ativo') && emp.getString('assinante_id') === assinanteId) {
              empresas.push(emp)
            }
          } catch (_) {}
        })
      }

      return { usuarioRec: usuarioRec, assinanteId: assinanteId, admin: admin, empresas: empresas }
    }

    function exigirEmpresa(ctx, empresaId) {
      if (!idValido(empresaId)) throw new BadRequestError('ID da empresa é obrigatório.')
      for (let i = 0; i < ctx.empresas.length; i++) {
        if (ctx.empresas[i].id === empresaId) return ctx.empresas[i]
      }
      throw new ForbiddenError('Acesso negado à empresa especificada para este usuário/assinante.')
    }

    function contaDaEmpresa(empresaId) {
      try {
        const recs = $app.findRecordsByFilter(
          'tray_contas',
          "empresa_id = '" + empresaId + "'",
          '-created',
          1,
          0,
        )
        if (recs && recs.length > 0) return recs[0]
      } catch (_) {}
      return null
    }

    // ---- Helpers de chamada à Tray (locais ao callback) ----
    function segredosTray() {
      let key = ''
      let secret = ''
      try {
        key = ($os.getenv('TRAY_CONSUMER_KEY') || '').trim()
      } catch (_) {}
      try {
        secret = ($os.getenv('TRAY_CONSUMER_SECRET') || '').trim()
      } catch (_) {}
      return { key: key, secret: secret, ok: !!(key && secret) }
    }

    function lerJson(res) {
      if (res && res.json) return res.json
      try {
        return JSON.parse(res.raw || '{}')
      } catch (_) {
        return {}
      }
    }

    // Aceita "https://loja.com.br/qualquer/coisa" ou "loja.com.br" e devolve só o host em minúsculas.
    function hostDaLoja(valor) {
      let v = String(valor || '')
        .trim()
        .toLowerCase()
      v = v.replace(/^https?:\/\//, '')
      v = v.split('/')[0].split('?')[0].split('#')[0]
      if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(v)) return ''
      if (v.length > 200) return ''
      return v
    }

    // A API da loja fica sempre em https://{host da loja}/web_api
    function apiDaLoja(host) {
      return 'https://' + host + '/web_api'
    }

    function formUrlEncoded(campos) {
      const partes = []
      Object.keys(campos).forEach((k) => {
        partes.push(encodeURIComponent(k) + '=' + encodeURIComponent(campos[k]))
      })
      return partes.join('&')
    }

    function mensagemErroTray(r) {
      const d = (r && r.dados) || {}
      let txt = d.message || d.error || ''
      if (!txt && d.causes) {
        try {
          txt = JSON.stringify(d.causes).slice(0, 200)
        } catch (_) {}
      }
      return 'Tray respondeu HTTP ' + (r ? r.status : '?') + (txt ? ': ' + txt : '')
    }

    // Grava os tokens. A validade é calculada aqui (3 h e 30 dias, com margem), sem depender de fuso da Tray.
    function gravarTokensTray(conta, dados) {
      conta.set('access_token', String(dados.access_token || ''))
      if (dados.refresh_token) {
        conta.set('refresh_token', String(dados.refresh_token))
        conta.set('refresh_expira_em', new Date(Date.now() + 29 * 24 * 3600 * 1000).toISOString())
      }
      conta.set('token_expira_em', new Date(Date.now() + 170 * 60 * 1000).toISOString())
      conta.set('ultima_renovacao_em', new Date().toISOString())
      conta.set('status', 'Conectada')
      conta.set('ultimo_erro', '')
    }

    // Nunca registrar em log os parâmetros destas chamadas.
    function renovarTokenTray(conta) {
      const res = $http.send({
        method: 'GET',
        url:
          conta.getString('api_address') +
          '/auth?refresh_token=' +
          encodeURIComponent(conta.getString('refresh_token')),
        headers: { Accept: 'application/json', 'User-Agent': 'Trevvo-ERP/1.0' },
        timeout: 20,
      })
      return { status: res.statusCode, dados: lerJson(res) }
    }

    function lerCorpo() {
      try {
        const info = c.requestInfo()
        return (info && info.body) || {}
      } catch (_) {
        return {}
      }
    }

    function arred2(v) {
      return Math.round(v * 100) / 100
    }

    function texto(v, max) {
      return String(v === null || v === undefined ? '' : v).slice(0, max || 200)
    }

    try {
      const corpo = lerCorpo()
      const ctx = contextoDoUsuario(auth)
      const empresa = exigirEmpresa(ctx, String(corpo.empresa_id || '').trim())
      const acao = String(corpo.acao || '')
      if (acao !== 'consultar' && acao !== 'enviar') {
        return c.json(400, { sucesso: false, mensagem: 'Ação inválida.' })
      }
      if (acao === 'enviar') {
        if (!ctx.admin) {
          return c.json(403, {
            sucesso: false,
            mensagem: 'Só administrador pode enviar notas para a Tray.',
          })
        }
        if (corpo.confirmar !== true) {
          return c.json(400, { sucesso: false, mensagem: 'Envio não confirmado.' })
        }
      }
      const vendaIds = Array.isArray(corpo.venda_ids) ? corpo.venda_ids : []
      if (vendaIds.length === 0 || vendaIds.length > 25) {
        return c.json(400, { sucesso: false, mensagem: 'Envie de 1 a 25 pedidos por vez.' })
      }

      const conta = contaDaEmpresa(empresa.id)
      if (
        !conta ||
        conta.getString('status') === 'Desconectada' ||
        !conta.getString('refresh_token')
      ) {
        return c.json(400, {
          sucesso: false,
          mensagem: 'Nenhuma loja Tray conectada nesta empresa.',
        })
      }

      const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
      if (!expira || expira - Date.now() < 5 * 60 * 1000) {
        const rr = renovarTokenTray(conta)
        if ((rr.status === 200 || rr.status === 201) && rr.dados && rr.dados.access_token) {
          gravarTokensTray(conta, rr.dados)
          $app.save(conta)
        } else {
          if (rr.status === 400 || rr.status === 401) conta.set('status', 'Reconectar')
          conta.set('ultimo_erro', mensagemErroTray(rr))
          $app.save(conta)
          return c.json(400, {
            sucesso: false,
            mensagem: 'Falha ao renovar o token. ' + mensagemErroTray(rr),
          })
        }
      }

      const api = conta.getString('api_address')
      const token = encodeURIComponent(conta.getString('access_token'))

      // =====================================================================================
      // LIMITE DA TRAY: 180 requisições por minuto por loja.
      // Janela deslizante de 60 s guardada na memória compartilhada do servidor ($app.store()),
      // por loja (api_address). Trabalhamos com 170 para ter margem. Quando a janela está cheia,
      // a chamada espera até a requisição mais antiga sair da janela. Se a memória compartilhada
      // não estiver disponível, cai num intervalo fixo de 350 ms entre chamadas (≈171 por minuto).
      // =====================================================================================
      function aguardarLimiteTray(chaveLoja) {
        const LIMITE_POR_MINUTO = 170
        const JANELA_MS = 60 * 1000
        const chave = 'tray_limite_' + chaveLoja
        for (let tentativa = 0; tentativa < 400; tentativa++) {
          let marcas = []
          let memoriaOk = true
          try {
            const bruto = $app.store().get(chave)
            if (bruto) marcas = JSON.parse(String(bruto))
          } catch (_) {
            memoriaOk = false
            marcas = []
          }
          const agora = Date.now()
          const recentes = []
          for (let i = 0; i < marcas.length; i++) {
            if (agora - marcas[i] < JANELA_MS) recentes.push(marcas[i])
          }
          if (recentes.length < LIMITE_POR_MINUTO) {
            recentes.push(agora)
            try {
              $app.store().set(chave, JSON.stringify(recentes))
            } catch (_) {
              memoriaOk = false
            }
            if (!memoriaOk) sleep(350)
            return
          }
          // Janela cheia: espera a requisição mais antiga completar 60 s.
          const espera = JANELA_MS - (agora - recentes[0]) + 50
          sleep(Math.min(Math.max(espera, 100), 5000))
        }
      }

      // Chamada à Tray com limite de 180/min e nova tentativa em 429. Nunca logar a URL (token).
      function chamarTray(metodo, caminho, corpoReq) {
        const esperas = [1000, 2000, 4000, 8000]
        const url =
          api + caminho + (caminho.indexOf('?') >= 0 ? '&' : '?') + 'access_token=' + token
        for (let t = 0; t <= esperas.length; t++) {
          aguardarLimiteTray(api)
          const opcoes = {
            method: metodo,
            url: url,
            headers: { Accept: 'application/json', 'User-Agent': 'Trevvo-ERP/1.0' },
            timeout: 30,
          }
          if (corpoReq && typeof corpoReq === 'string') {
            // Corpo já em application/x-www-form-urlencoded.
            opcoes.headers['Content-Type'] = 'application/x-www-form-urlencoded'
            opcoes.body = corpoReq
          } else if (corpoReq) {
            opcoes.headers['Content-Type'] = 'application/json'
            opcoes.body = JSON.stringify(corpoReq)
          }
          const res = $http.send(opcoes)
          if (res.statusCode === 429 && t < esperas.length) {
            sleep(esperas[t])
            continue
          }
          return { status: res.statusCode, dados: lerJson(res) }
        }
        return { status: 429, dados: {} }
      }

      // Lê as notas registradas num pedido da Tray. Devolve { ok, notas: [{numero, serie, chave, data}], erro }
      // Lê as notas registradas num pedido da Tray.
      // Devolve { ok, notas: [{numero, serie, chave, data}], erro, bruto }.
      // Procura em QUALQUER nível da resposta objetos com cara de nota (key de 44 dígitos, ou
      // number + série/data), porque o formato exato da resposta da Tray não está documentado.
      // "bruto" = trecho da resposta (sem token) para conferência na tela.
      function notasDoPedido(pedidoTray) {
        const notas = []
        const vistos = {}
        function visitar(v, prof) {
          if (!v || typeof v !== 'object' || prof > 8) return
          if (Array.isArray(v)) {
            for (let i = 0; i < v.length; i++) visitar(v[i], prof + 1)
            return
          }
          const chave = String(v.key || v.access_key || v.chave || '').replace(/\D/g, '')
          const numero = v.number !== undefined && v.number !== null ? String(v.number) : ''
          const pareceNota =
            chave.length === 44 ||
            (numero !== '' &&
              (v.serie !== undefined || v.series !== undefined || v.issue_date !== undefined))
          if (pareceNota) {
            const id = chave || 'n' + numero
            if (!vistos[id]) {
              vistos[id] = true
              notas.push({
                numero: texto(numero, 20),
                serie: texto(v.series || v.serie || '', 5),
                chave: chave,
                data: texto(v.issue_date || '', 20),
              })
            }
          }
          const ks = Object.keys(v)
          for (let i = 0; i < ks.length; i++) {
            const x = v[ks[i]]
            if (x && typeof x === 'object') visitar(x, prof + 1)
          }
        }
        function trecho(r) {
          let t = ''
          try {
            t = JSON.stringify((r && r.dados) || {})
          } catch (_) {}
          return 'HTTP ' + (r ? r.status : '?') + ' ' + t.slice(0, 700)
        }
        const r1 = chamarTray('GET', '/orders/' + pedidoTray + '/invoices', null)
        let bruto = '/invoices: ' + trecho(r1)
        if (r1.status === 200) visitar(r1.dados, 0)
        if (notas.length === 0) {
          // Também olha o pedido completo (algumas lojas guardam a nota em OrderInvoice).
          const r2 = chamarTray('GET', '/orders/' + pedidoTray + '/complete', null)
          if (r2.status === 200) {
            const o = (r2.dados && r2.dados.Order) || {}
            visitar(o.OrderInvoice || o.Invoice || o.OrderInvoices || o.invoices || null, 0)
            let t2 = ''
            try {
              t2 = JSON.stringify(
                o.OrderInvoice || o.Invoice || o.OrderInvoices || o.invoices || null,
              )
            } catch (_) {}
            bruto += ' | /complete (nota): ' + String(t2).slice(0, 400)
          }
          if (r1.status !== 200 && r2.status !== 200) {
            return { ok: false, notas: notas, erro: mensagemErroTray(r1), bruto: bruto }
          }
        }
        return { ok: true, notas: notas, erro: '', bruto: bruto }
      }

      // Registro dos envios de nota em tray_envios_log (tipo 'nota_fiscal'):
      // anuncio_id = pedido Tray, produto_id = venda, mensagem = chave + resposta.
      function registrarEnvioNota(vendaId, pedidoTray, numeroNf, status, sucesso, mensagem) {
        try {
          const col = $app.findCollectionByNameOrId('tray_envios_log')
          const rec = new Record(col)
          rec.set('assinante_id', ctx.assinanteId)
          rec.set('empresa_id', empresa.id)
          rec.set('usuario_id', ctx.usuarioRec.id)
          rec.set('origem', 'manual')
          rec.set('anuncio_id', pedidoTray)
          rec.set('variacao_id', '')
          rec.set('produto_id', vendaId)
          rec.set('tipo', 'nota_fiscal')
          rec.set('valor_enviado', Number(numeroNf) || 0)
          rec.set('status_http', status)
          rec.set('sucesso', sucesso)
          rec.set('mensagem', String(mensagem || '').slice(0, 500))
          $app.save(rec)
        } catch (_) {}
      }
      function envioAnterior(vendaId) {
        try {
          const recs = $app.findRecordsByFilter(
            'tray_envios_log',
            "empresa_id = '" +
              empresa.id +
              "' && tipo = 'nota_fiscal' && sucesso = true && produto_id = '" +
              vendaId +
              "'",
            '-created',
            1,
            0,
          )
          if (recs && recs.length > 0) return String(recs[0].getString('created') || 'sim')
        } catch (_) {}
        return ''
      }

      const resultados = []
      for (let i = 0; i < vendaIds.length; i++) {
        const vendaId = String(vendaIds[i] || '')
        const res = {
          venda_id: vendaId,
          numero: 0,
          pedido_tray: '',
          ok: false,
          mensagem: '',
          notas_tray: [],
          enviada: false,
          resposta_tray: '',
          enviada_pelo_trevvo_em: '',
        }
        resultados.push(res)
        if (!idValido(vendaId)) {
          res.mensagem = 'Venda inválida.'
          continue
        }
        let venda = null
        try {
          venda = $app.findRecordById('vendas', vendaId)
        } catch (_) {
          venda = null
        }
        if (!venda || venda.getString('empresa_id') !== empresa.id) {
          res.mensagem = 'Venda não encontrada nesta empresa.'
          continue
        }
        res.numero = venda.getInt('numero')
        const pedidoTray = String(venda.getString('pedido_externo_id') || '').replace(/\D/g, '')
        res.pedido_tray = pedidoTray
        if (venda.getString('origem_externa') !== 'tray' || !pedidoTray) {
          res.mensagem = 'A venda não veio de um pedido da Tray.'
          continue
        }

        const lidas = notasDoPedido(pedidoTray)
        res.notas_tray = lidas.notas
        res.resposta_tray = lidas.bruto
        res.enviada_pelo_trevvo_em = envioAnterior(vendaId)
        if (!lidas.ok) {
          res.mensagem = 'Não foi possível ler as notas do pedido na Tray. ' + lidas.erro
          continue
        }
        if (acao === 'consultar') {
          res.ok = true
          // A nota do Trevvo já está no pedido da Tray (enviada por fora ou antes do registro):
          // grava no log para a venda sair da lista "Pendentes de envio".
          if (lidas.notas.length > 0 && !res.enviada_pelo_trevvo_em) {
            try {
              const docsC = $app.findRecordsByFilter(
                'documentos_fiscais',
                "venda_id = '" + vendaId + "' && modelo = '55' && status = 'Autorizada'",
                '-created',
                1,
                0,
              )
              const chaveC =
                docsC && docsC.length > 0
                  ? String(docsC[0].getString('chave_acesso') || '').replace(/\D/g, '')
                  : ''
              let confere = chaveC.length === 44 && lidas.bruto.indexOf(chaveC) >= 0
              const numC =
                docsC && docsC.length > 0 ? String(docsC[0].getString('numero') || '') : ''
              const serieC =
                docsC && docsC.length > 0 ? String(docsC[0].getString('serie') || '') : ''
              for (let k = 0; k < lidas.notas.length; k++) {
                if (chaveC.length === 44 && lidas.notas[k].chave === chaveC) confere = true
                // A Tray nem sempre devolve a chave: mesma série e mesmo número também valem.
                if (
                  numC !== '' &&
                  Number(lidas.notas[k].numero) === Number(numC) &&
                  (!lidas.notas[k].serie || Number(lidas.notas[k].serie) === Number(serieC))
                ) {
                  confere = true
                }
              }
              if (confere) {
                registrarEnvioNota(
                  vendaId,
                  pedidoTray,
                  docsC[0].getString('numero'),
                  200,
                  true,
                  'Conferida: a nota ' + chaveC + ' já estava no pedido da Tray.',
                )
                res.enviada_pelo_trevvo_em = new Date().toISOString()
              }
            } catch (_) {}
          }
          continue
        }

        // ---- Enviar ----
        let doc = null
        try {
          const docs = $app.findRecordsByFilter(
            'documentos_fiscais',
            "venda_id = '" + vendaId + "' && modelo = '55' && status = 'Autorizada'",
            '-created',
            1,
            0,
          )
          if (docs && docs.length > 0) doc = docs[0]
        } catch (_) {
          doc = null
        }
        if (!doc) {
          res.mensagem = 'A venda não tem NF-e autorizada.'
          continue
        }
        const chave = String(doc.getString('chave_acesso') || '').replace(/\D/g, '')
        if (chave.length !== 44) {
          res.mensagem = 'NF-e sem chave de acesso de 44 dígitos.'
          continue
        }
        let jaEsta = lidas.bruto.indexOf(chave) >= 0
        for (let k = 0; k < lidas.notas.length; k++) {
          if (lidas.notas[k].chave === chave) jaEsta = true
        }
        if (!jaEsta && res.enviada_pelo_trevvo_em) {
          res.ok = true
          res.mensagem =
            'O Trevvo já enviou esta nota para a Tray (' +
            res.enviada_pelo_trevvo_em.slice(0, 16) +
            ' UTC). Não foi enviada de novo.'
          continue
        }
        if (jaEsta) {
          res.ok = true
          res.mensagem = 'A nota já estava registrada na Tray.'
          if (!res.enviada_pelo_trevvo_em) {
            registrarEnvioNota(
              vendaId,
              pedidoTray,
              doc.getString('numero'),
              200,
              true,
              'Conferida: a nota ' + chave + ' já estava no pedido da Tray.',
            )
            res.enviada_pelo_trevvo_em = new Date().toISOString()
          }
          continue
        }
        if (lidas.notas.length > 0) {
          res.mensagem =
            'O pedido já tem outra nota na Tray (nº ' +
            lidas.notas[0].numero +
            '). Nada foi enviado: confira se não houve faturamento em duplicidade.'
          continue
        }

        // Dados da nota
        // Data da nota: data_autorizacao (data e hora em UTC -> dia em Brasília, UTC-3);
        // sem ela, o dia gravado em data_emissao; por último, hoje.
        let dataIso = ''
        const autoriz = String(doc.getString('data_autorizacao') || '')
        if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(autoriz)) {
          const dt = new Date(autoriz.replace(' ', 'T').replace(/Z?$/, 'Z'))
          if (!isNaN(dt.getTime())) {
            dataIso = new Date(dt.getTime() - 10800000).toISOString().slice(0, 10)
          }
        }
        if (!dataIso) {
          const mEm = /^(\d{4}-\d{2}-\d{2})/.exec(String(doc.getString('data_emissao') || ''))
          if (mEm) dataIso = mEm[1]
        }
        if (!dataIso) dataIso = new Date(Date.now() - 10800000).toISOString().slice(0, 10)
        let cfop = ''
        try {
          const itensDoc = $app.findRecordsByFilter(
            'documentos_fiscais_itens',
            "documento_id = '" + doc.id + "'",
            'item',
            1,
            0,
          )
          if (itensDoc && itensDoc.length > 0)
            cfop = String(itensDoc[0].getString('cfop') || '').replace(/\D/g, '')
        } catch (_) {}
        const numeroNf =
          String(doc.get('numero') || '').replace(/\D/g, '') ||
          String(parseInt(chave.slice(25, 34), 10))
        const serieNf =
          String(doc.get('serie') || '').replace(/\D/g, '') ||
          String(parseInt(chave.slice(22, 25), 10))
        const valorNf =
          Number(doc.getFloat('valor_total')) || Number(venda.getFloat('valor_total')) || 0
        const nota = {
          issue_date: dataIso,
          number: numeroNf,
          serie: serieNf,
          series: serieNf,
          value: valorNf.toFixed(2),
          total_amount: valorNf.toFixed(2),
          key: chave,
        }
        if (cfop.length === 4) nota.cfop = cfop
        const link = String(doc.getString('danfe_url') || '')
        if (/^https:\/\//.test(link)) nota.link = link
        // XML autorizado da NF-e (campo "XML Danfe" do formulário da Tray; a Amazon exige).
        let xmlNota = ''
        const xmlArquivo = doc.getString('xml_arquivo')
        if (xmlArquivo) {
          let fsys = null
          let reader = null
          try {
            fsys = $app.newFilesystem()
            reader = fsys.getReader(doc.baseFilesPath() + '/' + xmlArquivo)
            xmlNota = String(toString(reader) || '')
          } catch (_) {
            xmlNota = ''
          } finally {
            try {
              if (reader) reader.close()
            } catch (_) {}
            try {
              if (fsys) fsys.close()
            } catch (_) {}
          }
        }
        if (xmlNota.indexOf(chave) < 0) {
          res.mensagem =
            'O XML autorizado desta NF-e não está salvo no Trevvo (a Amazon exige o XML). Nada foi enviado.'
          continue
        }
        nota.xml_danfe = xmlNota

        // Formato do corpo (a documentação oficial não foi confirmada):
        //  'form'         = campos planos em form-urlencoded (issue_date=...&number=...)
        //  'form-invoice' = Invoice[issue_date]=...&Invoice[number]=...
        //  'json'         = { Invoice: {...} }
        // Um formato por clique. Depois do POST, relê o pedido: só conta como enviada se a chave
        // aparecer na Tray.
        const formato =
          ['form', 'form-invoice', 'json'].indexOf(String(corpo.formato || '')) >= 0
            ? String(corpo.formato)
            : 'form'
        let corpoEnvio = null
        if (formato === 'json') {
          corpoEnvio = { Invoice: nota }
        } else {
          const campos = {}
          Object.keys(nota).forEach((k) => {
            campos[formato === 'form-invoice' ? 'Invoice[' + k + ']' : k] = nota[k]
          })
          corpoEnvio = formUrlEncoded(campos)
        }
        let rEnv = chamarTray('POST', '/orders/' + pedidoTray + '/invoices', corpoEnvio)
        let confirmada = false
        if (rEnv.status === 200 || rEnv.status === 201) {
          const relidas = notasDoPedido(pedidoTray)
          confirmada = relidas.bruto.indexOf(chave) >= 0
          for (let k = 0; k < relidas.notas.length; k++) {
            if (relidas.notas[k].chave === chave) confirmada = true
          }
          res.resposta_tray = relidas.bruto
        }
        let respostaEnvio = ''
        try {
          respostaEnvio = JSON.stringify(rEnv.dados || {}).slice(0, 300)
        } catch (_) {}
        registrarEnvioNota(
          vendaId,
          pedidoTray,
          numeroNf,
          rEnv.status,
          confirmada,
          formato + ' ' + chave + ' ' + respostaEnvio,
        )
        res.resposta_tray =
          'POST HTTP ' + rEnv.status + ' ' + respostaEnvio + ' | ' + res.resposta_tray
        if (confirmada) {
          res.ok = true
          res.enviada = true
          res.mensagem =
            'NF-e nº ' + numeroNf + ' registrada e confirmada no pedido ' + pedidoTray + ' da Tray.'
          res.notas_tray = [{ numero: numeroNf, serie: serieNf, chave: chave, data: dataIso }]
        } else if (rEnv.status === 200 || rEnv.status === 201) {
          res.mensagem =
            'A Tray respondeu HTTP ' +
            rEnv.status +
            ' (formato ' +
            formato +
            '), mas a nota NÃO aparece no pedido. Confira "Dados fiscais" no pedido na Tray antes de tentar outro formato.'
        } else {
          res.mensagem =
            'A Tray recusou a nota (formato ' + formato + '). ' + mensagemErroTray(rEnv)
        }
      }

      return c.json(200, { sucesso: true, resultados: resultados })
    } catch (err) {
      const status = err && err.status ? err.status : 400
      return c.json(status, {
        sucesso: false,
        mensagem: err && err.message ? err.message : 'Falha ao tratar notas na Tray.',
      })
    }
  },
  $apis.requireAuth(),
)
