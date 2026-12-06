/// <reference path="../types.d.ts" />

/**
 * tiktok_conexao.js — Conexão da loja do TikTok Shop por empresa (app "Trevvo ERP" da Mill
 * Serviços no TikTok Shop Partner Center, serviço personalizado). Mesmo padrão da Amazon e da
 * Shopee. Só leitura no TikTok nesta parte.
 * [recarga 2026-12-06 — novo hook tiktok_conexao]
 *
 * ATENÇÃO JSVM (Goja): nenhuma função no topo do arquivo; helpers DENTRO de cada callback.
 * Tokens nunca vão para o log nem para o navegador.
 *
 * Segredos (Skip Cloud, lidos com $os.getenv):
 *   TIKTOK_APP_KEY, TIKTOK_APP_SECRET  (chave e segredo do app no Partner Center)
 *   TIKTOK_SERVICE_ID                  (opcional; id do serviço "Trevvo ERP")
 *
 * Rotas:
 *   POST /backend/v1/tiktok/conexao        (autenticada) acao: status | iniciar | testar | desconectar
 *   GET  /backend/v1/tiktok/oauth/callback (pública, chamada pelo TikTok com code e state)
 *
 * O endereço do callback fica cadastrado no app (URL de redirecionamento), no host do backend:
 *   https://erp-de-gestao-comercial-24560.shrd03.internal.goskip.dev/backend/v1/tiktok/oauth/callback
 *
 * Autorização: https://services.tiktokshop.com/open/authorize?service_id=...&state=...
 * Tokens: https://auth.tiktok-shops.com/api/v2/token/get | /refresh (access ~7 dias, refresh
 * com validade própria; *_expire_in vem como data em segundos Unix).
 * API: https://open-api.tiktokglobalshop.com, cabeçalho x-tts-access-token, parâmetros app_key,
 * timestamp e sign = HMAC-SHA256(segredo, segredo + caminho + parâmetros ordenados (chave+valor,
 * sem sign e access_token) + corpo + segredo), em hexadecimal.
 *
 * [recarga 2026-12-06 v0.0.789 — rodada de conferência TikTok]
 */

routerAdd(
  'POST',
  '/backend/v1/tiktok/conexao',
  (c) => {
    const auth = c.auth || c.get('authRecord')
    if (!auth) return c.json(401, { sucesso: false, mensagem: 'Autenticação obrigatória.' })

    const SERVICE_ID_PADRAO = '7715738230165899060'
    const API = 'https://open-api.tiktokglobalshop.com'

    function idValido(v) {
      return typeof v === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(v)
    }

    function contextoDoUsuario() {
      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          'auth_user_id = {:a} || id = {:a}',
          '-created',
          1,
          0,
          { a: auth.id },
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}
      if (!usuarioRec) throw new BadRequestError('Registro de usuário ERP não encontrado.')
      let assinanteId = usuarioRec.getString('assinante_id')
      if (!assinanteId) throw new BadRequestError('Usuário sem vínculo com assinante.')

      let master = false
      try {
        const userRec = $app.findRecordById('_pb_users_auth_', auth.id)
        master = !!(userRec && userRec.getString('tipo') === 'master')
      } catch (_) {}
      if (master) {
        try {
          if ($app.hasTable('master_impersonacoes')) {
            const imp = $app.findRecordsByFilter(
              'master_impersonacoes',
              'user_id = {:u}',
              '-created',
              1,
              0,
              { u: auth.id },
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
      const ids = {}
      if (admin) {
        try {
          const emps = $app.findRecordsByFilter(
            'empresas',
            'assinante_id = {:a} && ativo = true',
            'codigo',
            500,
            0,
            { a: assinanteId },
          )
          for (let i = 0; i < emps.length; i++) ids[emps[i].id] = true
        } catch (_) {}
      } else {
        const padraoId = usuarioRec.getString('empresa_padrao_id')
        if (padraoId) ids[padraoId] = true
        try {
          const vinc = $app.findRecordsByFilter(
            'usuarios_empresas',
            'usuario_id = {:u} && ativo = true',
            '',
            500,
            0,
            { u: usuarioRec.id },
          )
          for (let i = 0; i < vinc.length; i++) {
            const eId = vinc[i].getString('empresa_id')
            if (eId) ids[eId] = true
          }
        } catch (_) {}
      }
      return { assinanteId: assinanteId, admin: admin, empresas: ids }
    }

    function segredos() {
      function ler(nome) {
        try {
          return ($os.getenv(nome) || '').trim()
        } catch (_) {
          return ''
        }
      }
      const s = {
        appKey: ler('TIKTOK_APP_KEY'),
        appSecret: ler('TIKTOK_APP_SECRET'),
        serviceId: ler('TIKTOK_SERVICE_ID') || SERVICE_ID_PADRAO,
      }
      s.ok = !!(s.appKey && s.appSecret)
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
          'tiktok_contas',
          'empresa_id = {:e}',
          '-created',
          1,
          0,
          { e: empresaId },
        )
        if (recs && recs.length > 0) return recs[0]
      } catch (_) {}
      return null
    }

    // *_expire_in do TikTok vem como data em segundos Unix; se vier curto, trata como duração.
    function paraData(v, padraoSeg) {
      const n = parseInt(v, 10) || 0
      if (n > 1000000000) return new Date(n * 1000).toISOString()
      return new Date(Date.now() + (n || padraoSeg) * 1000).toISOString()
    }

    // Access token válido (renova quando falta menos de 1 hora).
    function tokenDaConta(seg, conta) {
      const expira = new Date(conta.getString('token_expira_em') || 0).getTime()
      if (conta.getString('access_token') && expira > Date.now() + 60 * 60 * 1000) {
        return conta.getString('access_token')
      }
      // Nunca registrar esta URL em log (leva o segredo e o refresh_token).
      const res = $http.send({
        method: 'GET',
        url:
          'https://auth.tiktok-shops.com/api/v2/token/refresh?app_key=' +
          encodeURIComponent(seg.appKey) +
          '&app_secret=' +
          encodeURIComponent(seg.appSecret) +
          '&refresh_token=' +
          encodeURIComponent(conta.getString('refresh_token')) +
          '&grant_type=refresh_token',
        timeout: 20,
      })
      const d = lerJson(res)
      const dados = (d && d.data) || {}
      if (res.statusCode !== 200 || d.code !== 0 || !dados.access_token) {
        conta.set('status', 'Reconectar')
        conta.set(
          'ultimo_erro',
          'Renovação do acesso recusada (HTTP ' +
            res.statusCode +
            (d && d.message ? ': ' + d.message : '') +
            '). Conecte de novo.',
        )
        $app.save(conta)
        throw new BadRequestError('O TikTok recusou a renovação do acesso. Conecte a loja de novo.')
      }
      conta.set('access_token', dados.access_token)
      if (dados.refresh_token) conta.set('refresh_token', dados.refresh_token)
      conta.set('token_expira_em', paraData(dados.access_token_expire_in, 7 * 24 * 3600))
      if (dados.refresh_token_expire_in) {
        conta.set('refresh_expira_em', paraData(dados.refresh_token_expire_in, 30 * 24 * 3600))
      }
      conta.set('ultima_renovacao_em', new Date().toISOString())
      conta.set('status', 'Conectada')
      conta.set('ultimo_erro', '')
      $app.save(conta)
      return dados.access_token
    }

    // GET assinado na API do TikTok Shop.
    function chamarAPI(seg, token, caminho, params) {
      const p = {}
      const chaves0 = Object.keys(params || {})
      for (let i = 0; i < chaves0.length; i++) p[chaves0[i]] = String(params[chaves0[i]])
      p.app_key = seg.appKey
      p.timestamp = String(Math.floor(Date.now() / 1000))
      const chaves = Object.keys(p).sort()
      let base = seg.appSecret + caminho
      for (let i = 0; i < chaves.length; i++) base += chaves[i] + p[chaves[i]]
      base += seg.appSecret
      const sign = $security.hs256(base, seg.appSecret)
      const qs = []
      for (let i = 0; i < chaves.length; i++) {
        qs.push(encodeURIComponent(chaves[i]) + '=' + encodeURIComponent(p[chaves[i]]))
      }
      qs.push('sign=' + sign)
      const res = $http.send({
        method: 'GET',
        url: API + caminho + '?' + qs.join('&'),
        headers: {
          'x-tts-access-token': token,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        timeout: 20,
      })
      return { status: res.statusCode, dados: lerJson(res) }
    }

    function statusDaConta(seg, conta, admin) {
      return {
        sucesso: true,
        segredos_configurados: seg.ok,
        url_callback: 'https://' + c.request.host + '/backend/v1/tiktok/oauth/callback',
        pode_gerenciar: admin,
        status: conta ? conta.getString('status') || 'Desconectada' : 'Desconectada',
        vendedor_nome: conta ? conta.getString('vendedor_nome') : '',
        loja_id: conta ? conta.getString('loja_id') : '',
        loja_nome: conta ? conta.getString('loja_nome') : '',
        loja_codigo: conta ? conta.getString('loja_codigo') : '',
        loja_regiao: conta ? conta.getString('loja_regiao') : '',
        conectada_em: conta ? conta.getString('conectada_em') : '',
        ultima_renovacao_em: conta ? conta.getString('ultima_renovacao_em') : '',
        token_expira_em: conta ? conta.getString('token_expira_em') : '',
        ultimo_erro: conta ? conta.getString('ultimo_erro') : '',
      }
    }

    try {
      const body = c.requestInfo().body || {}
      const acao = String(body.acao || 'status')
      const ctx = contextoDoUsuario()
      const empresaId = String(body.empresa_id || '').trim()
      if (!idValido(empresaId)) throw new BadRequestError('ID da empresa é obrigatório.')
      if (!ctx.empresas[empresaId]) {
        throw new ForbiddenError('Acesso negado à empresa especificada para este usuário.')
      }
      const seg = segredos()
      const conta = contaDaEmpresa(empresaId)

      if (acao === 'status') return c.json(200, statusDaConta(seg, conta, ctx.admin))

      if (!seg.ok) {
        return c.json(400, {
          sucesso: false,
          mensagem:
            'Integração não configurada: cadastre os Segredos TIKTOK_APP_KEY e TIKTOK_APP_SECRET no Skip Cloud.',
        })
      }

      if (acao === 'iniciar') {
        if (!ctx.admin) {
          return c.json(403, {
            sucesso: false,
            mensagem: 'Apenas administradores podem conectar a loja do TikTok Shop.',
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
        const rec = new Record($app.findCollectionByNameOrId('tiktok_oauth_estados'))
        rec.set('estado', estado)
        rec.set('assinante_id', ctx.assinanteId)
        rec.set('empresa_id', empresaId)
        rec.set('usuario_id', auth.id)
        rec.set('retorno_url', retornoUrl)
        rec.set('expira_em', new Date(Date.now() + 15 * 60 * 1000).toISOString())
        rec.set('usado', false)
        $app.save(rec)
        const url =
          'https://services.tiktokshop.com/open/authorize?service_id=' +
          encodeURIComponent(seg.serviceId) +
          '&state=' +
          estado
        return c.json(200, { sucesso: true, url_autorizacao: url })
      }

      if (acao === 'testar') {
        if (!conta || conta.getString('status') === 'Desconectada') {
          return c.json(400, { sucesso: false, mensagem: 'Loja do TikTok Shop não conectada.' })
        }
        const token = tokenDaConta(seg, conta)
        const r = chamarAPI(seg, token, '/authorization/202309/shops', {})
        const d = r.dados || {}
        if (r.status !== 200 || d.code !== 0) {
          return c.json(400, {
            sucesso: false,
            mensagem:
              'TikTok respondeu HTTP ' +
              r.status +
              (d.code !== undefined ? ' (código ' + d.code + ')' : '') +
              (d.message ? ': ' + d.message : ''),
          })
        }
        const lojas = (d.data && d.data.shops) || []
        let loja = null
        for (let i = 0; i < lojas.length; i++) {
          if (!loja || String(lojas[i].region || '') === 'BR') loja = lojas[i]
        }
        if (!loja) {
          return c.json(400, {
            sucesso: false,
            mensagem: 'Conectado, mas o TikTok não devolveu nenhuma loja autorizada.',
          })
        }
        conta.set('loja_id', String(loja.id || ''))
        conta.set('loja_nome', String(loja.name || ''))
        conta.set('loja_codigo', String(loja.code || ''))
        conta.set('loja_cipher', String(loja.cipher || ''))
        conta.set('loja_regiao', String(loja.region || ''))
        $app.save(conta)
        return c.json(200, {
          sucesso: true,
          loja_nome: String(loja.name || ''),
          loja_regiao: String(loja.region || ''),
          mensagem:
            'Conexão OK com o TikTok Shop: ' +
            String(loja.name || '') +
            ' (' +
            String(loja.region || '') +
            ').',
        })
      }

      if (acao === 'desconectar') {
        if (!ctx.admin) {
          return c.json(403, {
            sucesso: false,
            mensagem: 'Apenas administradores podem desconectar a loja do TikTok Shop.',
          })
        }
        if (conta) {
          conta.set('access_token', '')
          conta.set('refresh_token', '')
          conta.set('token_expira_em', '')
          conta.set('status', 'Desconectada')
          $app.save(conta)
        }
        return c.json(200, {
          sucesso: true,
          mensagem:
            'Loja desconectada no Trevvo. Para revogar de vez, cancele a autorização do Trevvo ERP em Aplicativos e parceiros no Seller Center.',
        })
      }

      return c.json(400, { sucesso: false, mensagem: 'Ação inválida.' })
    } catch (err) {
      const status = err && err.status ? err.status : 400
      return c.json(status, {
        sucesso: false,
        mensagem: err && err.message ? err.message : 'Falha na conexão com o TikTok Shop.',
      })
    }
  },
  $apis.requireAuth(),
)

// Retorno da autorização (público): troca o code pelos tokens.
routerAdd('GET', '/backend/v1/tiktok/oauth/callback', (c) => {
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

  function paraData(v, padraoSeg) {
    const n = parseInt(v, 10) || 0
    if (n > 1000000000) return new Date(n * 1000).toISOString()
    return new Date(Date.now() + (n || padraoSeg) * 1000).toISOString()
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
    const titulo = ok ? 'Loja do TikTok Shop conectada' : 'Não foi possível conectar'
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
    const code = String(q['code'] || '').trim()

    if (!/^[A-Za-z0-9]{20,100}$/.test(estado)) {
      return responder(
        false,
        'Parâmetro state inválido. Comece a conexão pelo botão Conectar no Trevvo.',
        '',
      )
    }
    let estRec = null
    try {
      const recs = $app.findRecordsByFilter(
        'tiktok_oauth_estados',
        'estado = {:s}',
        '-created',
        1,
        0,
        { s: estado },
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
    if (!code) return responder(false, 'O TikTok não devolveu a autorização da loja.', retornoUrl)

    const appKey = ler('TIKTOK_APP_KEY')
    const appSecret = ler('TIKTOK_APP_SECRET')
    if (!appKey || !appSecret) {
      return responder(false, 'Segredos do TikTok não configurados.', retornoUrl)
    }

    // Nunca registrar esta URL em log (leva o segredo e o code).
    const res = $http.send({
      method: 'GET',
      url:
        'https://auth.tiktok-shops.com/api/v2/token/get?app_key=' +
        encodeURIComponent(appKey) +
        '&app_secret=' +
        encodeURIComponent(appSecret) +
        '&auth_code=' +
        encodeURIComponent(code) +
        '&grant_type=authorized_code',
      timeout: 20,
    })
    const d = lerJson(res)
    const dados = (d && d.data) || {}
    if (res.statusCode !== 200 || d.code !== 0 || !dados.refresh_token) {
      console.log('[tiktok] Falha na troca do code: HTTP ' + res.statusCode + ' código ' + d.code)
      return responder(
        false,
        'O TikTok recusou a autorização (HTTP ' +
          res.statusCode +
          (d && d.message ? ': ' + d.message : '') +
          ').',
        retornoUrl,
      )
    }

    const empresaId = estRec.getString('empresa_id')
    const openId = String(dados.open_id || '').slice(0, 120)
    if (openId) {
      try {
        const outras = $app.findRecordsByFilter(
          'tiktok_contas',
          "open_id = {:o} && empresa_id != {:e} && status != 'Desconectada'",
          '-created',
          1,
          0,
          { o: openId, e: empresaId },
        )
        if (outras && outras.length > 0) {
          return responder(
            false,
            'Esta loja do TikTok Shop já está conectada a outra empresa. Desconecte lá primeiro.',
            retornoUrl,
          )
        }
      } catch (_) {}
    }

    let conta = null
    try {
      const recs = $app.findRecordsByFilter(
        'tiktok_contas',
        'empresa_id = {:e}',
        '-created',
        1,
        0,
        { e: empresaId },
      )
      if (recs && recs.length > 0) conta = recs[0]
    } catch (_) {}
    if (!conta) {
      conta = new Record($app.findCollectionByNameOrId('tiktok_contas'))
      conta.set('empresa_id', empresaId)
      conta.set('ativo', true)
    }
    conta.set('assinante_id', estRec.getString('assinante_id'))
    conta.set('open_id', openId)
    conta.set('vendedor_nome', String(dados.seller_name || '').slice(0, 200))
    conta.set('loja_regiao', String(dados.seller_base_region || ''))
    let escopos = dados.granted_scopes || []
    if (escopos && escopos.join) escopos = escopos.join(',')
    conta.set('escopos', String(escopos || '').slice(0, 2000))
    conta.set('access_token', dados.access_token || '')
    conta.set('refresh_token', dados.refresh_token)
    conta.set('token_expira_em', paraData(dados.access_token_expire_in, 7 * 24 * 3600))
    conta.set('refresh_expira_em', paraData(dados.refresh_token_expire_in, 30 * 24 * 3600))
    conta.set('conectada_em', new Date().toISOString())
    conta.set('conectada_por', estRec.getString('usuario_id'))
    conta.set('ultima_renovacao_em', new Date().toISOString())
    conta.set('status', 'Conectada')
    conta.set('ultimo_erro', '')
    $app.save(conta)
    return responder(true, '', retornoUrl)
  } catch (err) {
    console.log('[tiktok] Erro no callback: ' + (err && err.message ? err.message : String(err)))
    return responder(false, 'Erro interno ao concluir a conexão.', retornoUrl)
  }
})
