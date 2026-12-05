/// <reference path="../types.d.ts" />
// [recarga 2026-12-05 v0.0.779] rodada de conferência: regravado byte-a-byte para o deploy recarregar o hook (conexão Amazon SP-API).

/**
 * amazon_conexao.js — Conexão da conta de vendedor da Amazon por empresa (SP-API, Login with
 * Amazon). Mesmo padrão da Shopee. Só leitura na Amazon nesta parte.
 *
 * ATENÇÃO JSVM (Goja): nenhuma função no topo do arquivo; helpers DENTRO de cada callback.
 * Tokens nunca vão para o log nem para o navegador.
 *
 * Segredos (Skip Cloud, lidos com $os.getenv):
 *   AMAZON_LWA_CLIENT_ID, AMAZON_LWA_CLIENT_SECRET  (credenciais LWA do app)
 *   AMAZON_APP_ID        (application_id do app, amzn1.sp.solution...)
 *   AMAZON_APP_BETA      (opcional: '1' enquanto o app está em rascunho, manda version=beta)
 *   AMAZON_REDIRECT_URI  (opcional; se vazio, https://{host}/backend/v1/amazon/oauth/callback)
 *
 * Rotas:
 *   POST /backend/v1/amazon/conexao        (autenticada) acao: status | iniciar | testar | desconectar
 *   GET  /backend/v1/amazon/oauth/callback (pública, chamada pela Amazon)
 *
 * Brasil: Seller Central sellercentral.amazon.com.br, região NA
 * (sellingpartnerapi-na.amazon.com), marketplace A2Q3Y263D00KWC. O access token (1h) é
 * renovado na hora do uso com o refresh_token (não expira).
 */

routerAdd(
  'POST',
  '/backend/v1/amazon/conexao',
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
        appId: ler('AMAZON_APP_ID'),
        beta: ler('AMAZON_APP_BETA') === '1',
        redirect: ler('AMAZON_REDIRECT_URI'),
      }
      s.ok = !!(s.clientId && s.clientSecret && s.appId)
      return s
    }

    function lerJson(res) {
      if (res && res.json) return res.json
      try {
        return JSON.parse(res.raw || '{}')
      } catch (_) {
        return {}
      }
    }

    function contaDaEmpresa(empresaId) {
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

    // Access token válido (renova com o refresh_token quando falta menos de 5 minutos).
    function tokenDaConta(seg, conta) {
      const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
      if (conta.getString('access_token') && expira > Date.now() + 5 * 60 * 1000) {
        return conta.getString('access_token')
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
        conta.set('status', 'Reconectar')
        conta.set(
          'ultimo_erro',
          'Renovação do acesso recusada (HTTP ' +
            res.statusCode +
            (d.error ? ': ' + d.error : '') +
            '). Conecte de novo.',
        )
        $app.save(conta)
        throw new BadRequestError(
          'A Amazon recusou a renovação do acesso. Conecte a conta de novo.',
        )
      }
      conta.set('access_token', d.access_token)
      conta.set(
        'token_expira_em',
        new Date(Date.now() + (parseInt(d.expires_in, 10) || 3600) * 1000).toISOString(),
      )
      conta.set('ultima_renovacao_em', new Date().toISOString())
      conta.set('status', 'Conectada')
      conta.set('ultimo_erro', '')
      $app.save(conta)
      return d.access_token
    }

    function statusDaConta(seg, conta, urlCallback, admin) {
      return {
        sucesso: true,
        segredos_configurados: seg.ok,
        url_callback: urlCallback,
        pode_gerenciar: admin,
        status: conta ? conta.getString('status') || 'Desconectada' : 'Desconectada',
        selling_partner_id: conta ? conta.getString('selling_partner_id') : '',
        loja_nome: conta ? conta.getString('loja_nome') : '',
        marketplace_id: conta ? conta.getString('marketplace_id') : '',
        conectada_em: conta ? conta.getString('conectada_em') : '',
        ultima_renovacao_em: conta ? conta.getString('ultima_renovacao_em') : '',
        ultimo_erro: conta ? conta.getString('ultimo_erro') : '',
      }
    }

    try {
      const body = c.requestInfo().body || {}
      const acao = String(body.acao || 'status')
      const ctx = contextoDoUsuario(auth)
      const empresa = exigirEmpresa(ctx, String(body.empresa_id || '').trim())
      const seg = segredosAmazon()
      const urlCallback =
        seg.redirect || 'https://' + c.request.host + '/backend/v1/amazon/oauth/callback'
      let conta = contaDaEmpresa(empresa.id)

      if (acao === 'status') {
        return c.json(200, statusDaConta(seg, conta, urlCallback, ctx.admin))
      }

      if (!seg.ok) {
        return c.json(400, {
          sucesso: false,
          mensagem:
            'Integração não configurada: cadastre os Segredos AMAZON_LWA_CLIENT_ID, AMAZON_LWA_CLIENT_SECRET e AMAZON_APP_ID no Skip Cloud.',
        })
      }

      if (acao === 'iniciar') {
        if (!ctx.admin) {
          return c.json(403, {
            sucesso: false,
            mensagem: 'Apenas administradores podem conectar a conta da Amazon.',
          })
        }
        let retornoUrl = String(body.retorno_url || '').trim()
        if (
          retornoUrl &&
          !/^https:\/\/[^\s]+$/.test(retornoUrl) &&
          !/^http:\/\/localhost[:\/]/.test(retornoUrl)
        ) {
          retornoUrl = ''
        }
        const estado = $security.randomString(48)
        const rec = new Record($app.findCollectionByNameOrId('amazon_oauth_estados'))
        rec.set('estado', estado)
        rec.set('assinante_id', ctx.assinanteId)
        rec.set('empresa_id', empresa.id)
        rec.set('usuario_id', auth.id)
        rec.set('retorno_url', retornoUrl)
        rec.set('expira_em', new Date(Date.now() + 10 * 60 * 1000).toISOString())
        rec.set('usado', false)
        $app.save(rec)
        const url =
          'https://sellercentral.amazon.com.br/apps/authorize/consent?application_id=' +
          encodeURIComponent(seg.appId) +
          '&state=' +
          estado +
          '&redirect_uri=' +
          encodeURIComponent(urlCallback) +
          (seg.beta ? '&version=beta' : '')
        return c.json(200, { sucesso: true, url_autorizacao: url, url_callback: urlCallback })
      }

      if (acao === 'testar') {
        if (!conta || conta.getString('status') === 'Desconectada') {
          return c.json(400, { sucesso: false, mensagem: 'Conta da Amazon não conectada.' })
        }
        const token = tokenDaConta(seg, conta)
        const res = $http.send({
          method: 'GET',
          url: 'https://sellingpartnerapi-na.amazon.com/sellers/v1/marketplaceParticipations',
          headers: { 'x-amz-access-token': token, Accept: 'application/json' },
          timeout: 20,
        })
        const d = lerJson(res)
        if (res.statusCode !== 200) {
          const erro = (d.errors && d.errors[0] && d.errors[0].message) || ''
          return c.json(400, {
            sucesso: false,
            mensagem: 'Amazon respondeu HTTP ' + res.statusCode + (erro ? ': ' + erro : ''),
          })
        }
        const lista = d.payload || []
        let nome = ''
        let mkt = ''
        for (let i = 0; i < lista.length; i++) {
          const m = lista[i].marketplace || {}
          const p = lista[i].participation || {}
          if (m.id === 'A2Q3Y263D00KWC' || (!mkt && m.countryCode === 'BR')) {
            mkt = String(m.id || '')
            nome = String(lista[i].storeName || '')
            if (p.isParticipating === false) nome += ' (sem participação ativa)'
          }
        }
        conta.set('loja_nome', nome)
        conta.set('marketplace_id', mkt)
        $app.save(conta)
        return c.json(200, {
          sucesso: true,
          loja_nome: nome,
          marketplace_id: mkt,
          mensagem: mkt
            ? 'Conexão OK com a Amazon Brasil' + (nome ? ': ' + nome : '') + '.'
            : 'Conectado, mas a conta não participa da Amazon Brasil.',
        })
      }

      if (acao === 'desconectar') {
        if (!ctx.admin) {
          return c.json(403, {
            sucesso: false,
            mensagem: 'Apenas administradores podem desconectar a conta da Amazon.',
          })
        }
        if (conta) {
          conta.set('access_token', '')
          conta.set('refresh_token', '')
          conta.set('token_expira_em', '')
          conta.set('status', 'Desconectada')
          $app.save(conta)
        }
        return c.json(200, { sucesso: true, mensagem: 'Conta da Amazon desconectada.' })
      }

      return c.json(400, { sucesso: false, mensagem: 'Ação inválida.' })
    } catch (err) {
      const status = err && err.status ? err.status : 400
      return c.json(status, {
        sucesso: false,
        mensagem: err && err.message ? err.message : 'Falha na conexão com a Amazon.',
      })
    }
  },
  $apis.requireAuth(),
)

// Retorno da autorização (público): troca o spapi_oauth_code pelos tokens.
routerAdd('GET', '/backend/v1/amazon/oauth/callback', (c) => {
  function ler(nome) {
    try {
      return ($os.getenv(nome) || '').trim()
    } catch (_) {
      return ''
    }
  }

  function lerJson(res) {
    if (res && res.json) return res.json
    try {
      return JSON.parse(res.raw || '{}')
    } catch (_) {
      return {}
    }
  }

  function responder(ok, motivo, retornoUrl) {
    if (retornoUrl) {
      const sep = retornoUrl.indexOf('?') >= 0 ? '&' : '?'
      return c.redirect(
        302,
        retornoUrl +
          sep +
          'resultado=' +
          (ok ? 'ok' : 'erro') +
          (ok ? '' : '&motivo=' + encodeURIComponent(motivo || '')),
      )
    }
    const titulo = ok ? 'Conta da Amazon conectada' : 'Não foi possível conectar'
    const texto = ok
      ? 'Pode fechar esta aba e voltar ao Trevvo.'
      : String(motivo || 'Erro desconhecido.')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
    return c.html(
      ok ? 200 : 400,
      '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>' +
        titulo +
        '</title></head><body style="font-family:sans-serif;padding:40px"><h2>' +
        titulo +
        '</h2><p>' +
        texto +
        '</p></body></html>',
    )
  }

  let retornoUrl = ''
  try {
    const q = c.requestInfo().query || {}
    const estado = String(q['state'] || '').trim()
    const code = String(q['spapi_oauth_code'] || '').trim()
    const sellerId = String(q['selling_partner_id'] || '').replace(/[^A-Za-z0-9]/g, '')

    if (!/^[A-Za-z0-9]{20,100}$/.test(estado)) {
      return responder(false, 'Parâmetro state inválido.', '')
    }
    let estRec = null
    try {
      const recs = $app.findRecordsByFilter(
        'amazon_oauth_estados',
        "estado = '" + estado + "'",
        '-created',
        1,
        0,
      )
      if (recs && recs.length > 0) estRec = recs[0]
    } catch (_) {}
    if (!estRec) return responder(false, 'Solicitação de conexão não encontrada.', '')
    retornoUrl = estRec.getString('retorno_url')
    if (estRec.getBool('usado')) {
      return responder(false, 'Esta solicitação de conexão já foi utilizada.', retornoUrl)
    }
    estRec.set('usado', true)
    $app.save(estRec)
    if (new Date(estRec.getString('expira_em')).getTime() < Date.now()) {
      return responder(false, 'A solicitação de conexão expirou. Tente novamente.', retornoUrl)
    }
    if (!code || !sellerId) {
      return responder(false, 'A Amazon não devolveu a autorização da conta.', retornoUrl)
    }

    const clientId = ler('AMAZON_LWA_CLIENT_ID')
    const clientSecret = ler('AMAZON_LWA_CLIENT_SECRET')
    if (!clientId || !clientSecret) {
      return responder(false, 'Segredos da Amazon não configurados.', retornoUrl)
    }
    const urlCallback =
      ler('AMAZON_REDIRECT_URI') ||
      'https://' + c.request.host + '/backend/v1/amazon/oauth/callback'

    const res = $http.send({
      method: 'POST',
      url: 'https://api.amazon.com/auth/o2/token',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body:
        'grant_type=authorization_code&code=' +
        encodeURIComponent(code) +
        '&redirect_uri=' +
        encodeURIComponent(urlCallback) +
        '&client_id=' +
        encodeURIComponent(clientId) +
        '&client_secret=' +
        encodeURIComponent(clientSecret),
      timeout: 20,
    })
    const d = lerJson(res)
    if (res.statusCode !== 200 || !d.refresh_token) {
      console.log('[amazon] Falha na troca do code: HTTP ' + res.statusCode)
      return responder(
        false,
        'A Amazon recusou a autorização (HTTP ' +
          res.statusCode +
          (d.error_description ? ': ' + d.error_description : '') +
          ').',
        retornoUrl,
      )
    }

    const empresaId = estRec.getString('empresa_id')
    try {
      const outras = $app.findRecordsByFilter(
        'amazon_contas',
        "selling_partner_id = '" +
          sellerId +
          "' && empresa_id != '" +
          empresaId +
          "' && status != 'Desconectada'",
        '-created',
        1,
        0,
      )
      if (outras && outras.length > 0) {
        return responder(
          false,
          'Esta conta da Amazon já está conectada a outra empresa. Desconecte lá primeiro.',
          retornoUrl,
        )
      }
    } catch (_) {}

    let conta = null
    try {
      const recs = $app.findRecordsByFilter(
        'amazon_contas',
        "empresa_id = '" + empresaId + "'",
        '-created',
        1,
        0,
      )
      if (recs && recs.length > 0) conta = recs[0]
    } catch (_) {}
    if (!conta) {
      conta = new Record($app.findCollectionByNameOrId('amazon_contas'))
      conta.set('empresa_id', empresaId)
      conta.set('ativo', true)
    }
    conta.set('assinante_id', estRec.getString('assinante_id'))
    conta.set('selling_partner_id', sellerId)
    conta.set('access_token', d.access_token || '')
    conta.set('refresh_token', d.refresh_token)
    conta.set(
      'token_expira_em',
      new Date(Date.now() + (parseInt(d.expires_in, 10) || 3600) * 1000).toISOString(),
    )
    conta.set('conectada_em', new Date().toISOString())
    conta.set('conectada_por', estRec.getString('usuario_id'))
    conta.set('ultima_renovacao_em', new Date().toISOString())
    conta.set('status', 'Conectada')
    conta.set('ultimo_erro', '')
    $app.save(conta)
    return responder(true, '', retornoUrl)
  } catch (err) {
    console.log('[amazon] Erro no callback: ' + (err && err.message ? err.message : String(err)))
    return responder(false, 'Erro interno ao concluir a conexão.', retornoUrl)
  }
})
