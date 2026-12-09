/// <reference path="../types.d.ts" />

/**
 * mercadolivre_pedidos_situacao.js — Pedidos Tray em aberto no Trevvo x situação no marketplace.
 * [recarga 2026-12-08]
 *
 * Contexto (01/12/2026): até 30/11 os pedidos eram faturados pelo Uniplus, que NÃO registrava a
 * nota na Tray; a nota ia direto ao marketplace e a etiqueta saía lá. Por isso a Tray continua
 * "A ENVIAR" e esses pedidos entram no Trevvo como "Pedido em aberto" mesmo já faturados.
 *
 * acao 'consultar' (SOMENTE LEITURA no Mercado Livre e na Amazon SP-API GET /orders/v0/orders/{id}): para cada venda Tray em aberto do canal
 *   Mercado Livre, lê o pedido (GET /orders/{id}, ou /packs/{id} se o número for de carrinho) e o
 *   envio (GET /shipments/{id}) e classifica:
 *     'ja_tratado'  = envio já impresso/enviado/entregue ou pedido cancelado no ML;
 *     'pendente'    = ainda aguardando nota/etiqueta (pode faturar no Trevvo);
 *     'indefinido'  = não deu para concluir (ver detalhe).
 * acao 'marcar_fora' (administrador, confirmar = true): marca as vendas indicadas como
 *   "Cancelada" no Trevvo (só se ainda "Pedido em aberto" e sem NF-e autorizada), com observação
 *   "Faturado fora do Trevvo (Uniplus)". Não apaga: assim a importação da Tray não traz o pedido
 *   de novo (ela pula pedido_externo_id já existente). Não grava nada na Tray nem no marketplace.
 *
 * No máximo 25 vendas por chamada.
 * ATENÇÃO JSVM (Goja): nenhuma função no topo do arquivo; sem spread; sem require.
 *
 * Rota:
 *   POST /backend/v1/marketplaces/pedidos-situacao
 *   body { empresa_id, acao: 'consultar' | 'marcar_fora', venda_ids: [], confirmar }
 */
routerAdd(
  'POST',
  '/backend/v1/marketplaces/pedidos-situacao',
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

      return {
        usuarioRec: usuarioRec,
        assinanteId: assinanteId,
        admin: admin,
        empresas: empresas,
      }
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
          'mercadolivre_contas',
          "empresa_id = '" + empresaId + "'",
          '-created',
          1,
          0,
        )
        if (recs && recs.length > 0) return recs[0]
      } catch (_) {}
      return null
    }

    // ---- Helpers de chamada ao Mercado Livre (locais ao callback) ----
    function segredosML() {
      let appId = ''
      let secret = ''
      try {
        appId = ($os.getenv('ML_APP_ID') || '').trim()
      } catch (_) {}
      try {
        secret = ($os.getenv('ML_CLIENT_SECRET') || '').trim()
      } catch (_) {}
      return { appId: appId, secret: secret, ok: !!(appId && secret) }
    }

    function lerJson(res) {
      if (res && res.json) return res.json
      try {
        return JSON.parse(res.raw || '{}')
      } catch (_) {
        return {}
      }
    }

    // Nunca registrar em log os parâmetros desta chamada (contêm segredo, code e tokens).
    function pedirToken(campos) {
      const partes = []
      Object.keys(campos).forEach((k) => {
        partes.push(encodeURIComponent(k) + '=' + encodeURIComponent(campos[k]))
      })
      const res = $http.send({
        method: 'POST',
        url: 'https://api.mercadolibre.com/oauth/token',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: partes.join('&'),
        timeout: 20,
      })
      return { status: res.statusCode, dados: lerJson(res) }
    }

    function consultarUsuarioML(accessToken) {
      const res = $http.send({
        method: 'GET',
        url: 'https://api.mercadolibre.com/users/me',
        headers: {
          Authorization: 'Bearer ' + accessToken,
          Accept: 'application/json',
        },
        timeout: 20,
      })
      return { status: res.statusCode, dados: lerJson(res) }
    }

    function gravarTokens(conta, dados) {
      const expiraSeg = parseInt(dados.expires_in, 10) || 21600
      conta.set('access_token', dados.access_token || '')
      // O refresh_token do Mercado Livre é de uso único: sempre gravar o novo.
      if (dados.refresh_token) conta.set('refresh_token', dados.refresh_token)
      conta.set('token_expira_em', new Date(Date.now() + expiraSeg * 1000).toISOString())
      conta.set('ultima_renovacao_em', new Date().toISOString())
      conta.set('status', 'Conectada')
      conta.set('ultimo_erro', '')
    }

    function mensagemErroML(r) {
      const d = (r && r.dados) || {}
      const txt = d.message || d.error_description || d.error || ''
      return 'Mercado Livre respondeu HTTP ' + (r ? r.status : '?') + (txt ? ': ' + txt : '')
    }

    function chamarML(caminho, token) {
      const res = $http.send({
        method: 'GET',
        url: 'https://api.mercadolibre.com' + caminho,
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/json',
        },
        timeout: 15,
      })
      return { status: res.statusCode, dados: lerJson(res) }
    }

    // ---- Helpers da Amazon SP-API (mesma regra de amazon_conexao.js) ----
    function segredosAmazon() {
      function ler(nome) {
        try {
          return ($os.getenv(nome) || '').trim()
        } catch (_) {
          return ''
        }
      }
      const s = {
        clientId: ler('AMAZON_LWA_CLIENT_ID'),
        clientSecret: ler('AMAZON_LWA_CLIENT_SECRET'),
      }
      s.ok = !!(s.clientId && s.clientSecret)
      return s
    }

    function contaAmazonDaEmpresa(empresaId) {
      try {
        const recs = $app.findRecordsByFilter(
          'amazon_contas',
          "empresa_id = '" + empresaId + "'",
          '-created',
          1,
          0,
        )
        if (recs && recs.length > 0) return recs[0]
      } catch (_) {}
      return null
    }

    // Devolve { token, erro }. Nunca registrar em log o corpo desta chamada.
    function tokenAmazon(empresaId) {
      const seg = segredosAmazon()
      if (!seg.ok) return { token: '', erro: 'Segredos da Amazon não configurados.' }
      const conta = contaAmazonDaEmpresa(empresaId)
      if (!conta || !conta.getString('refresh_token')) {
        return { token: '', erro: 'Nenhuma conta da Amazon conectada nesta empresa.' }
      }
      const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
      if (conta.getString('access_token') && expira > Date.now() + 5 * 60 * 1000) {
        return { token: conta.getString('access_token'), erro: '' }
      }
      const res = $http.send({
        method: 'POST',
        url: 'https://api.amazon.com/auth/o2/token',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body:
          'grant_type=refresh_token&refresh_token=' +
          encodeURIComponent(conta.getString('refresh_token')) +
          '&client_id=' +
          encodeURIComponent(seg.clientId) +
          '&client_secret=' +
          encodeURIComponent(seg.clientSecret),
        timeout: 20,
      })
      const d = lerJson(res)
      if (res.statusCode !== 200 || !d.access_token) {
        return {
          token: '',
          erro: 'A Amazon recusou a renovação do acesso (HTTP ' + res.statusCode + ').',
        }
      }
      conta.set('access_token', d.access_token)
      conta.set(
        'token_expira_em',
        new Date(Date.now() + (parseInt(d.expires_in, 10) || 3600) * 1000).toISOString(),
      )
      conta.set('ultima_renovacao_em', new Date().toISOString())
      $app.save(conta)
      return { token: d.access_token, erro: '' }
    }

    function chamarAmazon(caminho, token) {
      const res = $http.send({
        method: 'GET',
        url: 'https://sellingpartnerapi-na.amazon.com' + caminho,
        headers: { 'x-amz-access-token': token, Accept: 'application/json' },
        timeout: 15,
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

    function texto(v, max) {
      return String(v === null || v === undefined ? '' : v).slice(0, max || 200)
    }

    try {
      const corpo = lerCorpo()
      const ctx = contextoDoUsuario(auth)
      const empresa = exigirEmpresa(ctx, String(corpo.empresa_id || '').trim())
      const acao = String(corpo.acao || '')
      const vendaIds = Array.isArray(corpo.venda_ids) ? corpo.venda_ids : []
      if (vendaIds.length === 0 || vendaIds.length > 25) {
        return c.json(400, { sucesso: false, mensagem: 'Envie de 1 a 25 pedidos por vez.' })
      }

      // Carrega as vendas (sempre da empresa, origem Tray).
      const vendas = []
      for (let i = 0; i < vendaIds.length; i++) {
        const id = String(vendaIds[i] || '')
        if (!idValido(id)) continue
        try {
          const v = $app.findRecordById('vendas', id)
          if (
            v &&
            v.getString('empresa_id') === empresa.id &&
            v.getString('origem_externa') === 'tray'
          ) {
            vendas.push(v)
          }
        } catch (_) {}
      }

      // ---------------------------------------------------------------- marcar_fora
      if (acao === 'marcar_fora') {
        if (!ctx.admin) {
          return c.json(403, { sucesso: false, mensagem: 'Só administrador.' })
        }
        if (corpo.confirmar !== true) {
          return c.json(400, { sucesso: false, mensagem: 'Confirmação obrigatória.' })
        }
        const resultados = []
        for (let i = 0; i < vendas.length; i++) {
          const v = vendas[i]
          const r = { venda_id: v.id, numero: v.getInt('numero'), ok: false, mensagem: '' }
          resultados.push(r)
          if (v.getString('status') !== 'Pedido em aberto') {
            r.mensagem = 'Não está mais em aberto (' + v.getString('status') + ').'
            continue
          }
          if (v.getString('documento_fiscal_status') === 'Autorizada') {
            r.mensagem = 'Tem NF-e autorizada no Trevvo: não marcado.'
            continue
          }
          try {
            const obs = String(v.getString('observacao') || '')
            const nota =
              'Faturado fora do Trevvo (Uniplus), marcado em ' +
              new Date(Date.now() - 10800000).toISOString().slice(0, 16).replace('T', ' ')
            v.set('status', 'Cancelada')
            v.set('observacao', texto((obs ? obs + ' | ' : '') + nota, 500))
            $app.save(v)
            r.ok = true
            r.mensagem = 'Marcado como faturado fora do Trevvo.'
          } catch (errS) {
            r.mensagem = texto(errS && errS.message ? errS.message : errS, 200)
          }
        }
        console.log(
          '[marketplaces/pedidos-situacao] marcar_fora empresa ' +
            empresa.id +
            ': ' +
            resultados.filter((x) => x.ok).length +
            ' vendas por ' +
            auth.id,
        )
        return c.json(200, { sucesso: true, resultados: resultados })
      }

      if (acao !== 'consultar') {
        return c.json(400, { sucesso: false, mensagem: 'Ação inválida.' })
      }

      // ---------------------------------------------------------------- consultar (ML)
      const seg = segredosML()
      const conta = contaDaEmpresa(empresa.id)
      let token = ''
      let erroConta = ''
      if (!seg.ok) erroConta = 'Segredos do Mercado Livre não configurados.'
      else if (
        !conta ||
        conta.getString('status') !== 'Conectada' ||
        !conta.getString('refresh_token')
      ) {
        erroConta = 'Nenhuma conta do Mercado Livre conectada nesta empresa.'
      } else {
        const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
        if (!expira || expira - Date.now() < 5 * 60 * 1000) {
          const rt = pedirToken({
            grant_type: 'refresh_token',
            client_id: seg.appId,
            client_secret: seg.secret,
            refresh_token: conta.getString('refresh_token'),
          })
          if (rt.status === 200 && rt.dados && rt.dados.access_token) {
            gravarTokens(conta, rt.dados)
            $app.save(conta)
          } else {
            erroConta = 'Falha ao renovar o token do Mercado Livre. ' + mensagemErroML(rt)
          }
        }
        if (!erroConta) token = conta.getString('access_token')
      }

      let amazon = null // { token, erro }, lido só se houver pedido da Amazon
      const resultados = []
      for (let i = 0; i < vendas.length; i++) {
        const v = vendas[i]
        const canal = String(v.getString('canal_externo') || '').toUpperCase()
        const codigo = String(v.getString('pedido_marketplace') || '').replace(/\D/g, '')
        const r = {
          venda_id: v.id,
          numero: v.getInt('numero'),
          canal: canal,
          conclusao: 'indefinido',
          cancelado: false,
          pedido_status: '',
          envio_status: '',
          envio_substatus: '',
          detalhe: '',
        }
        resultados.push(r)

        // ------------------------------------------------ Amazon (SP-API, só leitura)
        if (canal.indexOf('AMAZON') >= 0) {
          // Número da Amazon: 3-7-7 dígitos (ex.: 701-1234567-1234567).
          const dig = String(v.getString('pedido_marketplace') || '').replace(/\D/g, '')
          if (dig.length !== 17) {
            r.detalhe = 'Pedido sem número da Amazon.'
            continue
          }
          const idAmz = dig.slice(0, 3) + '-' + dig.slice(3, 10) + '-' + dig.slice(10)
          if (!amazon) {
            try {
              amazon = tokenAmazon(empresa.id)
            } catch (errA) {
              amazon = { token: '', erro: texto(errA && errA.message ? errA.message : errA) }
            }
          }
          if (amazon.erro) {
            r.detalhe = amazon.erro
            continue
          }
          const pa = chamarAmazon('/orders/v0/orders/' + idAmz, amazon.token)
          const oa = (pa.dados && pa.dados.payload) || {}
          if (pa.status !== 200 || !oa.OrderStatus) {
            const e0 = (pa.dados && pa.dados.errors && pa.dados.errors[0]) || {}
            r.detalhe =
              'Pedido não lido na Amazon (HTTP ' +
              pa.status +
              (e0.message ? ': ' + texto(e0.message, 120) : '') +
              ').'
            continue
          }
          const sa = texto(oa.OrderStatus, 30)
          r.pedido_status = sa
          if (sa === 'Canceled') {
            r.cancelado = true
            r.conclusao = 'ja_tratado'
            r.detalhe = 'Pedido cancelado na Amazon.'
          } else if (sa === 'Shipped') {
            r.conclusao = 'ja_tratado'
            r.detalhe = 'Pedido já enviado na Amazon.'
          } else if (sa === 'Unshipped' || sa === 'PartiallyShipped') {
            r.conclusao = 'pendente'
            r.detalhe = 'Aguardando envio na Amazon.'
          } else {
            r.detalhe = 'Situação ' + sa + ' na Amazon.'
          }
          continue
        }

        if (canal.indexOf('MERCADO') < 0) {
          r.detalhe = 'Só Mercado Livre e Amazon são consultados automaticamente.'
          continue
        }
        if (erroConta) {
          r.detalhe = erroConta
          continue
        }
        if (!codigo) {
          r.detalhe = 'Pedido sem número do Mercado Livre.'
          continue
        }
        let ped = chamarML('/orders/' + codigo, token)
        if (ped.status !== 200) {
          // O número pode ser de carrinho (pack): pega o primeiro pedido do pack.
          const pk = chamarML('/packs/' + codigo, token)
          const ords = (pk.dados && pk.dados.orders) || []
          if (pk.status === 200 && ords.length > 0 && ords[0].id) {
            ped = chamarML('/orders/' + ords[0].id, token)
          }
        }
        if (ped.status !== 200) {
          r.detalhe = 'Pedido não encontrado no ML. ' + mensagemErroML(ped)
          continue
        }
        const o = ped.dados || {}
        r.pedido_status = texto(o.status, 30)
        if (r.pedido_status === 'cancelled') {
          r.cancelado = true
          r.conclusao = 'ja_tratado'
          r.detalhe = 'Pedido cancelado no Mercado Livre.'
          continue
        }
        // Nota fiscal já anexada no ML? (upload do XML pelo vendedor: /packs/{pack ou pedido}/fiscal_documents)
        const packOuPedido = o.pack_id ? String(o.pack_id) : String(o.id || codigo)
        const fd = chamarML('/packs/' + packOuPedido + '/fiscal_documents', token)
        let temNotaMl = false
        if (fd.status === 200) {
          const d = fd.dados || {}
          const docs = d.fiscal_documents || d.results || (Array.isArray(d) ? d : [])
          temNotaMl = Array.isArray(docs) && docs.length > 0
        }
        if (temNotaMl) {
          r.conclusao = 'ja_tratado'
          r.detalhe = 'Já tem nota fiscal anexada no Mercado Livre.'
          continue
        }
        const envioId = o.shipping && o.shipping.id ? String(o.shipping.id) : ''
        if (!envioId) {
          r.detalhe = 'Pedido sem envio no ML.'
          continue
        }
        const sh = chamarML('/shipments/' + envioId, token)
        if (sh.status !== 200) {
          r.detalhe = 'Envio não lido. ' + mensagemErroML(sh)
          continue
        }
        const s = sh.dados || {}
        r.envio_status = texto(s.status, 30)
        r.envio_substatus = texto(s.substatus, 40)
        const st = r.envio_status
        const sub = r.envio_substatus
        if (
          st === 'shipped' ||
          st === 'delivered' ||
          st === 'not_delivered' ||
          st === 'cancelled'
        ) {
          r.conclusao = 'ja_tratado'
          r.detalhe = 'Envio ' + st + ' no ML.'
        } else if (
          st === 'ready_to_ship' &&
          sub &&
          sub !== 'invoice_pending' &&
          sub !== 'ready_to_print' &&
          sub !== 'buffered'
        ) {
          // printed, picked_up, in_hub, dropped_off, ready_for_pickup...: etiqueta já emitida.
          r.conclusao = 'ja_tratado'
          r.detalhe = 'Etiqueta já emitida no ML (' + sub + ').'
        } else if (st === 'ready_to_ship' || st === 'pending' || st === 'handling') {
          r.conclusao = 'pendente'
          r.detalhe =
            'Aguardando ' + (sub === 'invoice_pending' ? 'nota fiscal' : sub || st) + ' no ML.'
        } else {
          r.detalhe = 'Situação ' + st + (sub ? '/' + sub : '') + ' no ML.'
        }
      }

      return c.json(200, { sucesso: true, resultados: resultados })
    } catch (err) {
      const status = err && err.status ? err.status : 400
      return c.json(status, {
        sucesso: false,
        mensagem: err && err.message ? err.message : 'Falha ao consultar os pedidos.',
      })
    }
  },
  $apis.requireAuth(),
)
