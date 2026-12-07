// @ts-check
/// <reference path="../types.d.ts" />

/**
 * NOTAS RECEBIDAS (NF-e emitidas CONTRA os CNPJs das empresas) via Focus NFe
 *
 * Usa o serviço "NFe Recebidas" da Focus (distribuição DF-e + manifestação do destinatário):
 *  1. Lista as novidades por CNPJ desde a última "versao" conhecida (GET /v2/nfes_recebidas).
 *  2. Dá a CIÊNCIA DA OPERAÇÃO nas notas sem manifestação (libera o XML completo; não confirma nada).
 *  3. Baixa o XML completo e deixa a nota "Pronta" na caixa de entrada (coleção nfes_recebidas).
 * A tela de Notas de Entrada importa as "Prontas" com a mesma importação de XML de sempre
 * (fornecedor e vínculo de produtos automáticos), criando a nota "Em conferência".
 * Estoque, custo e financeiro só entram quando alguém lança/confirma a nota, como hoje.
 *
 * Notas de outra empresa do grupo (transferências) são ignoradas: a entrada delas já é feita
 * pelo fluxo de transferência do Trevvo.
 *
 * Requisitos: "Recebimento de NFes" ligado no cadastro da empresa na Focus e token de PRODUÇÃO.
 * O token nunca vai para o navegador.
 *
 * Endpoints:
 * - POST /backend/v1/fiscal/nfes-recebidas/sincronizar  { empresa_id }
 * - POST /backend/v1/fiscal/nfes-recebidas/configurar   { empresa_id, ativo, data_corte? } (administrador)
 * - POST /backend/v1/fiscal/nfes-recebidas/marcar       { id, acao, nota_entrada_id?, motivo? }
 * Cron: a cada 15 minutos para as empresas com a busca automática ligada.
 *
 * JSVM: helpers ficam DENTRO de cada callback (sem require e sem spread).
 *
 * [recarga 2026-12-07 — rodada de publicação do PR 187 (Notas recebidas da SEFAZ via Focus NFe)]
 */

/**
 * 1) POST /backend/v1/fiscal/nfes-recebidas/sincronizar
 */
routerAdd(
  'POST',
  '/backend/v1/fiscal/nfes-recebidas/sincronizar',
  (c) => {
    const authRecord = c.auth || c.get('authRecord')
    if (!authRecord) return c.json(401, { sucesso: false, message: 'Autenticação obrigatória.' })

    function assinanteDoUsuario(authRec) {
      if (!authRec) {
        throw new BadRequestError('Autenticação necessária para identificar o assinante.')
      }
      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + authRec.id + "' || id = '" + authRec.id + "'",
          '-created',
          1,
          0,
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}

      if (!usuarioRec && authRec.getString && authRec.getString('email')) {
        try {
          const uRecs = $app.findRecordsByFilter(
            'usuarios',
            "email = '" + authRec.getString('email') + "'",
            '-created',
            1,
            0,
          )
          if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
        } catch (_) {}
      }

      if (!usuarioRec) {
        throw new BadRequestError('Registro de usuário ERP não encontrado.')
      }

      let assinanteId = usuarioRec.getString('assinante_id')
      if (!assinanteId) {
        throw new BadRequestError('Usuário não possui vínculo com nenhum assinante cadastrado.')
      }

      function obterAssinanteImpersonadoLocal(userId, appInstance) {
        const app = appInstance || $app
        if (!userId) return null
        try {
          if (!app.hasTable('master_impersonacoes')) return null
          const recs = app.findRecordsByFilter(
            'master_impersonacoes',
            "user_id = '" + userId + "'",
            '-created',
            1,
            0,
          )
          if (recs && recs.length > 0) {
            return recs[0].getString('assinante_id') || null
          }
        } catch (_) {}
        return null
      }

      function checarSeMasterLocal(aRec, appInstance) {
        const app = appInstance || $app
        if (!aRec || !aRec.id) return false
        try {
          const userRec = app.findRecordById('_pb_users_auth_', aRec.id)
          return !!(userRec && userRec.getString('tipo') === 'master')
        } catch (_) {
          return false
        }
      }

      function validarLicencaAtivaOuBloquearLocal(assinanteRec, aRecord) {
        if (!assinanteRec) return
        if (
          assinanteRec.getBool('origem') ||
          assinanteRec.getString('numero_licenca') === 'HH-RFR8HF'
        ) {
          return
        }
        if (aRecord && checarSeMasterLocal(aRecord)) {
          return
        }
        const status = assinanteRec.getString('status')
        if (status === 'Pausada' || status === 'Expirada' || status === 'Cancelada') {
          throw new ForbiddenError('Licença pausada ou vencida. Fale com o suporte.')
        }
      }

      if (eMaster(authRec)) {
        try {
          const impersonadoId = obterAssinanteImpersonadoLocal(authRec.id, $app)
          if (impersonadoId) {
            assinanteId = impersonadoId
          }
        } catch (_) {}
      }

      const assinante = $app.findRecordById('assinantes', assinanteId)
      if (!assinante) {
        throw new BadRequestError('Assinante não encontrado.')
      }

      try {
        validarLicencaAtivaOuBloquearLocal(assinante, authRec)
      } catch (errBloq) {
        throw errBloq
      }

      return assinante
    }

    function eMaster(authRec) {
      if (!authRec) return false
      try {
        const userRec = $app.findRecordById('_pb_users_auth_', authRec.id)
        return !!(userRec && userRec.getString('tipo') === 'master')
      } catch (_) {
        return false
      }
    }

    function empresasDoUsuario(authRec) {
      if (!authRec) return []

      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + authRec.id + "' || id = '" + authRec.id + "'",
          '-created',
          1,
          0,
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}

      if (!usuarioRec && authRec.getString && authRec.getString('email')) {
        try {
          const uRecs = $app.findRecordsByFilter(
            'usuarios',
            "email = '" + authRec.getString('email') + "'",
            '-created',
            1,
            0,
          )
          if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
        } catch (_) {}
      }

      if (!usuarioRec) return []

      let assinanteId = usuarioRec.getString('assinante_id')
      if (!assinanteId) return []

      function obterAssinanteImpersonadoLocal(userId, appInstance) {
        const app = appInstance || $app
        if (!userId) return null
        try {
          if (!app.hasTable('master_impersonacoes')) return null
          const recs = app.findRecordsByFilter(
            'master_impersonacoes',
            "user_id = '" + userId + "'",
            '-created',
            1,
            0,
          )
          if (recs && recs.length > 0) {
            return recs[0].getString('assinante_id') || null
          }
        } catch (_) {}
        return null
      }

      const ehMasterUser = eMaster(authRec)
      if (ehMasterUser) {
        try {
          const impersonadoId = obterAssinanteImpersonadoLocal(authRec.id, $app)
          if (impersonadoId) {
            assinanteId = impersonadoId
          }
        } catch (_) {}
      }

      let isAdmin = false
      const perfilId = usuarioRec.getString('perfil_id')
      if (perfilId) {
        try {
          const perfilRec = $app.findRecordById('perfis_acesso', perfilId)
          if (perfilRec && perfilRec.getBool('ativo') && perfilRec.getBool('administrador')) {
            isAdmin = true
          }
        } catch (_) {}
      }

      if (isAdmin || ehMasterUser) {
        try {
          const empresas = $app.findRecordsByFilter(
            'empresas',
            "assinante_id = '" + assinanteId + "' && ativo = true",
            'codigo',
            500,
            0,
          )
          return empresas
        } catch (_) {
          return []
        }
      }

      const permitidosIds = new Set()
      const padraoId = usuarioRec.getString('empresa_padrao_id')
      if (padraoId) permitidosIds.add(padraoId)

      try {
        const vinculos = $app.findRecordsByFilter(
          'usuarios_empresas',
          "usuario_id = '" + usuarioRec.id + "' && ativo = true",
          '',
          500,
          0,
        )
        for (let i = 0; i < vinculos.length; i++) {
          const eId = vinculos[i].getString('empresa_id')
          if (eId) permitidosIds.add(eId)
        }
      } catch (_) {}

      const empresas = []
      permitidosIds.forEach((eId) => {
        try {
          const emp = $app.findRecordById('empresas', eId)
          if (emp && emp.getBool('ativo') && emp.getString('assinante_id') === assinanteId) {
            empresas.push(emp)
          }
        } catch (_) {}
      })

      empresas.sort((a, b) => (a.getInt('codigo') || 0) - (b.getInt('codigo') || 0))
      return empresas
    }

    function exigirEmpresaDoUsuario(authRec, empresaId) {
      if (!empresaId) {
        throw new BadRequestError('ID da empresa é obrigatório.')
      }
      const permitidas = empresasDoUsuario(authRec)
      const encontrada = permitidas.find((e) => e.id === empresaId)
      if (!encontrada) {
        throw new ForbiddenError(
          'Acesso negado à empresa especificada para este usuário/assinante.',
        )
      }
      return encontrada
    }

    // ---- Núcleo de sincronização (cópia idêntica na rota e no cron: o JSVM não enxerga
    // funções do topo do arquivo dentro dos callbacks) ----
    function soDigitos(v) {
      return String(v || '').replace(/\D/g, '')
    }

    function encodeBase64(str) {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
      let out = ''
      let i = 0
      const len = str.length
      while (i < len) {
        const c1 = str.charCodeAt(i++) & 0xff
        if (i === len) {
          out += chars.charAt(c1 >> 2)
          out += chars.charAt((c1 & 0x3) << 4)
          out += '=='
          break
        }
        const c2 = str.charCodeAt(i++) & 0xff
        if (i === len) {
          out += chars.charAt(c1 >> 2)
          out += chars.charAt(((c1 & 0x3) << 4) | ((c2 & 0xf0) >> 4))
          out += chars.charAt((c2 & 0x0f) << 2)
          out += '='
          break
        }
        const c3 = str.charCodeAt(i++) & 0xff
        out += chars.charAt(c1 >> 2)
        out += chars.charAt(((c1 & 0x3) << 4) | ((c2 & 0xf0) >> 4))
        out += chars.charAt(((c2 & 0x0f) << 2) | ((c3 & 0xc0) >> 6))
        out += chars.charAt(c3 & 0x3f)
      }
      return out
    }

    // Notas recebidas só existem em PRODUÇÃO (a distribuição DF-e da SEFAZ não tem
    // homologação), então o token é sempre o de produção da empresa.
    function tokenProducaoFocus(app, empresaRec) {
      const empresaId = empresaRec.id
      let codigoToken = ''
      try {
        const cfgs = app.findRecordsByFilter(
          'config_emissao_fiscal',
          "empresa_id = '" + empresaId + "' && ativo = true",
          '-created',
          1,
          0,
        )
        if (cfgs && cfgs.length > 0) {
          codigoToken = (cfgs[0].getString('codigo_token') || '').trim().toUpperCase()
        }
      } catch (_) {}
      try {
        const creds = app.findRecordsByFilter(
          'credenciais_fiscais',
          "empresa_id = '" + empresaId + "'",
          '-created',
          1,
          0,
        )
        if (creds && creds.length > 0) {
          const t = (creds[0].getString('token_producao') || '').trim()
          if (t) return t
        }
      } catch (_) {}
      const nomes = []
      if (codigoToken) nomes.push('FOCUS_NFE_TOKEN_PRODUCAO_' + codigoToken)
      const cod = empresaRec.getInt('codigo')
      if (cod === 2) nomes.push('FOCUS_NFE_TOKEN_PRODUCAO_ECOMMERCE')
      if (cod === 3) nomes.push('FOCUS_NFE_TOKEN_PRODUCAO_FILIAL05')
      nomes.push('FOCUS_NFE_TOKEN_PRODUCAO')
      for (let i = 0; i < nomes.length; i++) {
        let v = ''
        try {
          v = ($os.getenv(nomes[i]) || '').trim()
        } catch (_) {
          v = ''
        }
        if (v) return v
      }
      return ''
    }

    function lerJsonResposta(res) {
      try {
        return JSON.parse(res.raw || '')
      } catch (_) {
        return null
      }
    }

    function mensagemErroFocus(res) {
      const j = lerJsonResposta(res)
      if (j && (j.mensagem || j.message)) return String(j.mensagem || j.message)
      if (j && j.codigo) return String(j.codigo)
      return 'Focus NFe respondeu HTTP ' + (res ? res.statusCode : '?')
    }

    function obterControle(app, empresaRec) {
      try {
        return app.findFirstRecordByFilter('nfes_recebidas_controle', 'empresa_id = {:e}', {
          e: empresaRec.id,
        })
      } catch (_) {}
      const col = app.findCollectionByNameOrId('nfes_recebidas_controle')
      const rec = new Record(col)
      rec.set('assinante_id', empresaRec.getString('assinante_id'))
      rec.set('empresa_id', empresaRec.id)
      rec.set('ativo', false)
      rec.set('ultima_versao', 0)
      app.save(rec)
      return rec
    }

    function cnpjsDoGrupo(app, assinanteId) {
      const set = {}
      try {
        const emps = app.findRecordsByFilter(
          'empresas',
          "assinante_id = '" + assinanteId + "'",
          '',
          500,
          0,
        )
        for (let i = 0; i < emps.length; i++) {
          const d = soDigitos(emps[i].getString('cnpj'))
          if (d) set[d] = true
        }
      } catch (_) {}
      return set
    }

    function sincronizarEmpresa(app, empresaRec) {
      const resumo = {
        empresa_id: empresaRec.id,
        sucesso: false,
        mensagem: '',
        novas: 0,
        atualizadas: 0,
        xmls_baixados: 0,
        ciencias: 0,
      }
      const controle = obterControle(app, empresaRec)
      const cnpj = soDigitos(empresaRec.getString('cnpj'))
      const token = tokenProducaoFocus(app, empresaRec)

      function finalizar(sucesso, mensagem) {
        resumo.sucesso = sucesso
        resumo.mensagem = mensagem
        try {
          controle.set('ultima_sincronizacao', new Date().toISOString())
          controle.set('ultimo_sucesso', sucesso)
          controle.set('ultimo_resultado', String(mensagem || '').slice(0, 900))
          app.save(controle)
        } catch (_) {}
        return resumo
      }

      if (cnpj.length !== 14) return finalizar(false, 'CNPJ da empresa inválido.')
      if (!token) {
        return finalizar(false, 'Token de PRODUÇÃO da Focus NFe não encontrado para esta empresa.')
      }

      const base = 'https://api.focusnfe.com.br/v2'
      const auth = 'Basic ' + encodeBase64(token + ':')
      const assinanteId = empresaRec.getString('assinante_id')
      const grupo = cnpjsDoGrupo(app, assinanteId)
      const dataCorte = (controle.getString('data_corte') || '').slice(0, 10)
      const col = app.findCollectionByNameOrId('nfes_recebidas')

      function baixarXml(rec) {
        try {
          const res = $http.send({
            method: 'GET',
            url: base + '/nfes_recebidas/' + rec.getString('chave') + '.xml',
            headers: { Authorization: auth, Accept: 'application/xml' },
            timeout: 60,
          })
          const corpo = res.raw || ''
          if (res.statusCode === 200 && corpo.indexOf('<infNFe') >= 0) {
            rec.set('xml', corpo)
            rec.set('status', 'Pronta')
            rec.set('ultimo_erro', '')
            resumo.xmls_baixados++
            return true
          }
          rec.set('ultimo_erro', ('XML: ' + mensagemErroFocus(res)).slice(0, 500))
        } catch (e) {
          rec.set('ultimo_erro', ('XML: ' + String(e)).slice(0, 500))
        }
        return false
      }

      // 1) Novidades desde a última versão conhecida (lotes de 100)
      let versao = controle.getInt('ultima_versao') || 0
      let erroLista = ''
      for (let pagina = 0; pagina < 30; pagina++) {
        let res = null
        try {
          res = $http.send({
            method: 'GET',
            url: base + '/nfes_recebidas?cnpj=' + cnpj + '&versao=' + versao,
            headers: { Authorization: auth, Accept: 'application/json' },
            timeout: 60,
          })
        } catch (e) {
          erroLista = 'Sem comunicação com a Focus NFe: ' + String(e)
          break
        }
        if (res.statusCode !== 200) {
          erroLista = mensagemErroFocus(res)
          break
        }
        const lista = lerJsonResposta(res)
        if (!lista || !lista.length) break

        for (let i = 0; i < lista.length; i++) {
          const it = lista[i] || {}
          const chave = soDigitos(it.chave_nfe)
          if (chave.length !== 44) continue
          const v = parseInt(it.versao, 10) || 0
          if (v > versao) versao = v

          let rec = null
          try {
            rec = app.findFirstRecordByFilter(
              'nfes_recebidas',
              'empresa_id = {:e} && chave = {:c}',
              { e: empresaRec.id, c: chave },
            )
          } catch (_) {}
          const nova = !rec
          if (nova) {
            rec = new Record(col)
            rec.set('assinante_id', assinanteId)
            rec.set('empresa_id', empresaRec.id)
            rec.set('chave', chave)
            rec.set('status', 'Aguardando XML')
          }
          const docEmit = soDigitos(it.documento_emitente)
          const situacao = String(it.situacao || '').toLowerCase()
          rec.set('emitente_documento', docEmit)
          rec.set('emitente_nome', String(it.nome_emitente || '').slice(0, 200))
          rec.set('valor_total', parseFloat(it.valor_total) || 0)
          rec.set('data_emissao', String(it.data_emissao || '').slice(0, 40))
          rec.set('numero', parseInt(chave.slice(25, 34), 10) || 0)
          rec.set('serie', String(parseInt(chave.slice(22, 25), 10) || 0))
          rec.set('situacao', situacao.slice(0, 30))
          rec.set('manifestacao', String(it.manifestacao_destinatario || '').slice(0, 30))
          rec.set('nfe_completa', it.nfe_completa === true || it.nfe_completa === 'true')
          rec.set('tipo_nfe', String(it.tipo_nfe || '').slice(0, 2))
          rec.set('versao', v)

          const st = rec.getString('status')
          const finalizada = st === 'Importada' || st === 'Importando'
          if (situacao === 'cancelada') {
            if (finalizada) rec.set('cancelada_emitente', true)
            else {
              rec.set('status', 'Cancelada')
              rec.set('motivo', 'Cancelada pelo emitente.')
            }
          } else if (nova && grupo[docEmit]) {
            rec.set('status', 'Ignorada')
            rec.set(
              'motivo',
              'Emitida por outra empresa do grupo (a entrada já é feita pela transferência no Trevvo).',
            )
          } else if (nova && dataCorte && rec.getString('data_emissao').slice(0, 10) < dataCorte) {
            rec.set('status', 'Ignorada')
            rec.set(
              'motivo',
              'Emitida antes da data de início da busca automática (' + dataCorte + ').',
            )
          } else if (
            st === 'Aguardando XML' &&
            rec.getBool('nfe_completa') &&
            !rec.getString('xml')
          ) {
            baixarXml(rec)
          }
          app.save(rec)
          if (nova) resumo.novas++
          else resumo.atualizadas++
        }
        if (lista.length < 100) break
      }
      controle.set('ultima_versao', versao)

      // 2) XMLs completos que ainda não foram baixados (falha anterior)
      try {
        const faltando = app.findRecordsByFilter(
          'nfes_recebidas',
          "empresa_id = '" +
            empresaRec.id +
            "' && status = 'Aguardando XML' && nfe_completa = true",
          'created',
          20,
          0,
        )
        for (let i = 0; i < faltando.length; i++) {
          if (!faltando[i].getString('xml')) {
            baixarXml(faltando[i])
            app.save(faltando[i])
          }
        }
      } catch (_) {}

      // 3) Ciência da operação nas notas ainda sem manifestação (libera o XML completo).
      //    Ciência não confirma nada: só registra que a empresa viu a nota.
      try {
        const semCiencia = app.findRecordsByFilter(
          'nfes_recebidas',
          "empresa_id = '" +
            empresaRec.id +
            "' && status = 'Aguardando XML' && manifestacao = '' && situacao = 'autorizada'",
          'created',
          20,
          0,
        )
        for (let i = 0; i < semCiencia.length; i++) {
          const rec = semCiencia[i]
          try {
            const res = $http.send({
              method: 'POST',
              url: base + '/nfes_recebidas/' + rec.getString('chave') + '/manifesto',
              body: JSON.stringify({ tipo: 'ciencia' }),
              headers: {
                Authorization: auth,
                'Content-Type': 'application/json',
                Accept: 'application/json',
              },
              timeout: 60,
            })
            if (res.statusCode === 200 || res.statusCode === 201) {
              rec.set('manifestacao', 'ciencia')
              rec.set('ciencia_em', new Date().toISOString())
              rec.set('ultimo_erro', '')
              resumo.ciencias++
            } else {
              rec.set('ultimo_erro', ('Ciência: ' + mensagemErroFocus(res)).slice(0, 500))
            }
          } catch (e) {
            rec.set('ultimo_erro', ('Ciência: ' + String(e)).slice(0, 500))
          }
          app.save(rec)
        }
      } catch (_) {}

      if (erroLista) return finalizar(false, erroLista)
      return finalizar(
        true,
        'OK: ' +
          resumo.novas +
          ' nova(s), ' +
          resumo.xmls_baixados +
          ' XML(s) baixado(s), ' +
          resumo.ciencias +
          ' ciência(s).',
      )
    }

    try {
      assinanteDoUsuario(authRecord)
    } catch (e) {
      return c.json(401, { sucesso: false, message: e.message || 'Falha na autenticação.' })
    }
    let empresaId = ''
    try {
      empresaId = String((c.requestInfo().body || {}).empresa_id || '').trim()
    } catch (_) {}
    let empresa = null
    try {
      empresa = exigirEmpresaDoUsuario(authRecord, empresaId)
    } catch (e) {
      return c.json(403, { sucesso: false, message: e.message || 'Acesso negado à empresa.' })
    }
    try {
      const resumo = sincronizarEmpresa($app, empresa)
      return c.json(200, resumo)
    } catch (e) {
      return c.json(200, { sucesso: false, message: 'Falha ao sincronizar: ' + String(e) })
    }
  },
  $apis.requireAuth(),
)

/**
 * 2) POST /backend/v1/fiscal/nfes-recebidas/configurar  (somente administrador)
 * Liga/desliga a busca automática da empresa e define a data de início (notas emitidas antes
 * dela entram como "Ignorada", para não reimportar o que já foi lançado no sistema antigo).
 */
routerAdd(
  'POST',
  '/backend/v1/fiscal/nfes-recebidas/configurar',
  (c) => {
    const authRecord = c.auth || c.get('authRecord')
    if (!authRecord) return c.json(401, { sucesso: false, message: 'Autenticação obrigatória.' })

    function assinanteDoUsuario(authRec) {
      if (!authRec) {
        throw new BadRequestError('Autenticação necessária para identificar o assinante.')
      }
      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + authRec.id + "' || id = '" + authRec.id + "'",
          '-created',
          1,
          0,
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}

      if (!usuarioRec && authRec.getString && authRec.getString('email')) {
        try {
          const uRecs = $app.findRecordsByFilter(
            'usuarios',
            "email = '" + authRec.getString('email') + "'",
            '-created',
            1,
            0,
          )
          if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
        } catch (_) {}
      }

      if (!usuarioRec) {
        throw new BadRequestError('Registro de usuário ERP não encontrado.')
      }

      let assinanteId = usuarioRec.getString('assinante_id')
      if (!assinanteId) {
        throw new BadRequestError('Usuário não possui vínculo com nenhum assinante cadastrado.')
      }

      function obterAssinanteImpersonadoLocal(userId, appInstance) {
        const app = appInstance || $app
        if (!userId) return null
        try {
          if (!app.hasTable('master_impersonacoes')) return null
          const recs = app.findRecordsByFilter(
            'master_impersonacoes',
            "user_id = '" + userId + "'",
            '-created',
            1,
            0,
          )
          if (recs && recs.length > 0) {
            return recs[0].getString('assinante_id') || null
          }
        } catch (_) {}
        return null
      }

      function checarSeMasterLocal(aRec, appInstance) {
        const app = appInstance || $app
        if (!aRec || !aRec.id) return false
        try {
          const userRec = app.findRecordById('_pb_users_auth_', aRec.id)
          return !!(userRec && userRec.getString('tipo') === 'master')
        } catch (_) {
          return false
        }
      }

      function validarLicencaAtivaOuBloquearLocal(assinanteRec, aRecord) {
        if (!assinanteRec) return
        if (
          assinanteRec.getBool('origem') ||
          assinanteRec.getString('numero_licenca') === 'HH-RFR8HF'
        ) {
          return
        }
        if (aRecord && checarSeMasterLocal(aRecord)) {
          return
        }
        const status = assinanteRec.getString('status')
        if (status === 'Pausada' || status === 'Expirada' || status === 'Cancelada') {
          throw new ForbiddenError('Licença pausada ou vencida. Fale com o suporte.')
        }
      }

      if (eMaster(authRec)) {
        try {
          const impersonadoId = obterAssinanteImpersonadoLocal(authRec.id, $app)
          if (impersonadoId) {
            assinanteId = impersonadoId
          }
        } catch (_) {}
      }

      const assinante = $app.findRecordById('assinantes', assinanteId)
      if (!assinante) {
        throw new BadRequestError('Assinante não encontrado.')
      }

      try {
        validarLicencaAtivaOuBloquearLocal(assinante, authRec)
      } catch (errBloq) {
        throw errBloq
      }

      return assinante
    }

    function eMaster(authRec) {
      if (!authRec) return false
      try {
        const userRec = $app.findRecordById('_pb_users_auth_', authRec.id)
        return !!(userRec && userRec.getString('tipo') === 'master')
      } catch (_) {
        return false
      }
    }

    function empresasDoUsuario(authRec) {
      if (!authRec) return []

      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + authRec.id + "' || id = '" + authRec.id + "'",
          '-created',
          1,
          0,
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}

      if (!usuarioRec && authRec.getString && authRec.getString('email')) {
        try {
          const uRecs = $app.findRecordsByFilter(
            'usuarios',
            "email = '" + authRec.getString('email') + "'",
            '-created',
            1,
            0,
          )
          if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
        } catch (_) {}
      }

      if (!usuarioRec) return []

      let assinanteId = usuarioRec.getString('assinante_id')
      if (!assinanteId) return []

      function obterAssinanteImpersonadoLocal(userId, appInstance) {
        const app = appInstance || $app
        if (!userId) return null
        try {
          if (!app.hasTable('master_impersonacoes')) return null
          const recs = app.findRecordsByFilter(
            'master_impersonacoes',
            "user_id = '" + userId + "'",
            '-created',
            1,
            0,
          )
          if (recs && recs.length > 0) {
            return recs[0].getString('assinante_id') || null
          }
        } catch (_) {}
        return null
      }

      const ehMasterUser = eMaster(authRec)
      if (ehMasterUser) {
        try {
          const impersonadoId = obterAssinanteImpersonadoLocal(authRec.id, $app)
          if (impersonadoId) {
            assinanteId = impersonadoId
          }
        } catch (_) {}
      }

      let isAdmin = false
      const perfilId = usuarioRec.getString('perfil_id')
      if (perfilId) {
        try {
          const perfilRec = $app.findRecordById('perfis_acesso', perfilId)
          if (perfilRec && perfilRec.getBool('ativo') && perfilRec.getBool('administrador')) {
            isAdmin = true
          }
        } catch (_) {}
      }

      if (isAdmin || ehMasterUser) {
        try {
          const empresas = $app.findRecordsByFilter(
            'empresas',
            "assinante_id = '" + assinanteId + "' && ativo = true",
            'codigo',
            500,
            0,
          )
          return empresas
        } catch (_) {
          return []
        }
      }

      const permitidosIds = new Set()
      const padraoId = usuarioRec.getString('empresa_padrao_id')
      if (padraoId) permitidosIds.add(padraoId)

      try {
        const vinculos = $app.findRecordsByFilter(
          'usuarios_empresas',
          "usuario_id = '" + usuarioRec.id + "' && ativo = true",
          '',
          500,
          0,
        )
        for (let i = 0; i < vinculos.length; i++) {
          const eId = vinculos[i].getString('empresa_id')
          if (eId) permitidosIds.add(eId)
        }
      } catch (_) {}

      const empresas = []
      permitidosIds.forEach((eId) => {
        try {
          const emp = $app.findRecordById('empresas', eId)
          if (emp && emp.getBool('ativo') && emp.getString('assinante_id') === assinanteId) {
            empresas.push(emp)
          }
        } catch (_) {}
      })

      empresas.sort((a, b) => (a.getInt('codigo') || 0) - (b.getInt('codigo') || 0))
      return empresas
    }

    function exigirEmpresaDoUsuario(authRec, empresaId) {
      if (!empresaId) {
        throw new BadRequestError('ID da empresa é obrigatório.')
      }
      const permitidas = empresasDoUsuario(authRec)
      const encontrada = permitidas.find((e) => e.id === empresaId)
      if (!encontrada) {
        throw new ForbiddenError(
          'Acesso negado à empresa especificada para este usuário/assinante.',
        )
      }
      return encontrada
    }

    // ---- Núcleo de sincronização (cópia idêntica na rota e no cron: o JSVM não enxerga
    // funções do topo do arquivo dentro dos callbacks) ----
    function soDigitos(v) {
      return String(v || '').replace(/\D/g, '')
    }

    function encodeBase64(str) {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
      let out = ''
      let i = 0
      const len = str.length
      while (i < len) {
        const c1 = str.charCodeAt(i++) & 0xff
        if (i === len) {
          out += chars.charAt(c1 >> 2)
          out += chars.charAt((c1 & 0x3) << 4)
          out += '=='
          break
        }
        const c2 = str.charCodeAt(i++) & 0xff
        if (i === len) {
          out += chars.charAt(c1 >> 2)
          out += chars.charAt(((c1 & 0x3) << 4) | ((c2 & 0xf0) >> 4))
          out += chars.charAt((c2 & 0x0f) << 2)
          out += '='
          break
        }
        const c3 = str.charCodeAt(i++) & 0xff
        out += chars.charAt(c1 >> 2)
        out += chars.charAt(((c1 & 0x3) << 4) | ((c2 & 0xf0) >> 4))
        out += chars.charAt(((c2 & 0x0f) << 2) | ((c3 & 0xc0) >> 6))
        out += chars.charAt(c3 & 0x3f)
      }
      return out
    }

    // Notas recebidas só existem em PRODUÇÃO (a distribuição DF-e da SEFAZ não tem
    // homologação), então o token é sempre o de produção da empresa.
    function tokenProducaoFocus(app, empresaRec) {
      const empresaId = empresaRec.id
      let codigoToken = ''
      try {
        const cfgs = app.findRecordsByFilter(
          'config_emissao_fiscal',
          "empresa_id = '" + empresaId + "' && ativo = true",
          '-created',
          1,
          0,
        )
        if (cfgs && cfgs.length > 0) {
          codigoToken = (cfgs[0].getString('codigo_token') || '').trim().toUpperCase()
        }
      } catch (_) {}
      try {
        const creds = app.findRecordsByFilter(
          'credenciais_fiscais',
          "empresa_id = '" + empresaId + "'",
          '-created',
          1,
          0,
        )
        if (creds && creds.length > 0) {
          const t = (creds[0].getString('token_producao') || '').trim()
          if (t) return t
        }
      } catch (_) {}
      const nomes = []
      if (codigoToken) nomes.push('FOCUS_NFE_TOKEN_PRODUCAO_' + codigoToken)
      const cod = empresaRec.getInt('codigo')
      if (cod === 2) nomes.push('FOCUS_NFE_TOKEN_PRODUCAO_ECOMMERCE')
      if (cod === 3) nomes.push('FOCUS_NFE_TOKEN_PRODUCAO_FILIAL05')
      nomes.push('FOCUS_NFE_TOKEN_PRODUCAO')
      for (let i = 0; i < nomes.length; i++) {
        let v = ''
        try {
          v = ($os.getenv(nomes[i]) || '').trim()
        } catch (_) {
          v = ''
        }
        if (v) return v
      }
      return ''
    }

    function lerJsonResposta(res) {
      try {
        return JSON.parse(res.raw || '')
      } catch (_) {
        return null
      }
    }

    function mensagemErroFocus(res) {
      const j = lerJsonResposta(res)
      if (j && (j.mensagem || j.message)) return String(j.mensagem || j.message)
      if (j && j.codigo) return String(j.codigo)
      return 'Focus NFe respondeu HTTP ' + (res ? res.statusCode : '?')
    }

    function obterControle(app, empresaRec) {
      try {
        return app.findFirstRecordByFilter('nfes_recebidas_controle', 'empresa_id = {:e}', {
          e: empresaRec.id,
        })
      } catch (_) {}
      const col = app.findCollectionByNameOrId('nfes_recebidas_controle')
      const rec = new Record(col)
      rec.set('assinante_id', empresaRec.getString('assinante_id'))
      rec.set('empresa_id', empresaRec.id)
      rec.set('ativo', false)
      rec.set('ultima_versao', 0)
      app.save(rec)
      return rec
    }

    function cnpjsDoGrupo(app, assinanteId) {
      const set = {}
      try {
        const emps = app.findRecordsByFilter(
          'empresas',
          "assinante_id = '" + assinanteId + "'",
          '',
          500,
          0,
        )
        for (let i = 0; i < emps.length; i++) {
          const d = soDigitos(emps[i].getString('cnpj'))
          if (d) set[d] = true
        }
      } catch (_) {}
      return set
    }

    function sincronizarEmpresa(app, empresaRec) {
      const resumo = {
        empresa_id: empresaRec.id,
        sucesso: false,
        mensagem: '',
        novas: 0,
        atualizadas: 0,
        xmls_baixados: 0,
        ciencias: 0,
      }
      const controle = obterControle(app, empresaRec)
      const cnpj = soDigitos(empresaRec.getString('cnpj'))
      const token = tokenProducaoFocus(app, empresaRec)

      function finalizar(sucesso, mensagem) {
        resumo.sucesso = sucesso
        resumo.mensagem = mensagem
        try {
          controle.set('ultima_sincronizacao', new Date().toISOString())
          controle.set('ultimo_sucesso', sucesso)
          controle.set('ultimo_resultado', String(mensagem || '').slice(0, 900))
          app.save(controle)
        } catch (_) {}
        return resumo
      }

      if (cnpj.length !== 14) return finalizar(false, 'CNPJ da empresa inválido.')
      if (!token) {
        return finalizar(false, 'Token de PRODUÇÃO da Focus NFe não encontrado para esta empresa.')
      }

      const base = 'https://api.focusnfe.com.br/v2'
      const auth = 'Basic ' + encodeBase64(token + ':')
      const assinanteId = empresaRec.getString('assinante_id')
      const grupo = cnpjsDoGrupo(app, assinanteId)
      const dataCorte = (controle.getString('data_corte') || '').slice(0, 10)
      const col = app.findCollectionByNameOrId('nfes_recebidas')

      function baixarXml(rec) {
        try {
          const res = $http.send({
            method: 'GET',
            url: base + '/nfes_recebidas/' + rec.getString('chave') + '.xml',
            headers: { Authorization: auth, Accept: 'application/xml' },
            timeout: 60,
          })
          const corpo = res.raw || ''
          if (res.statusCode === 200 && corpo.indexOf('<infNFe') >= 0) {
            rec.set('xml', corpo)
            rec.set('status', 'Pronta')
            rec.set('ultimo_erro', '')
            resumo.xmls_baixados++
            return true
          }
          rec.set('ultimo_erro', ('XML: ' + mensagemErroFocus(res)).slice(0, 500))
        } catch (e) {
          rec.set('ultimo_erro', ('XML: ' + String(e)).slice(0, 500))
        }
        return false
      }

      // 1) Novidades desde a última versão conhecida (lotes de 100)
      let versao = controle.getInt('ultima_versao') || 0
      let erroLista = ''
      for (let pagina = 0; pagina < 30; pagina++) {
        let res = null
        try {
          res = $http.send({
            method: 'GET',
            url: base + '/nfes_recebidas?cnpj=' + cnpj + '&versao=' + versao,
            headers: { Authorization: auth, Accept: 'application/json' },
            timeout: 60,
          })
        } catch (e) {
          erroLista = 'Sem comunicação com a Focus NFe: ' + String(e)
          break
        }
        if (res.statusCode !== 200) {
          erroLista = mensagemErroFocus(res)
          break
        }
        const lista = lerJsonResposta(res)
        if (!lista || !lista.length) break

        for (let i = 0; i < lista.length; i++) {
          const it = lista[i] || {}
          const chave = soDigitos(it.chave_nfe)
          if (chave.length !== 44) continue
          const v = parseInt(it.versao, 10) || 0
          if (v > versao) versao = v

          let rec = null
          try {
            rec = app.findFirstRecordByFilter(
              'nfes_recebidas',
              'empresa_id = {:e} && chave = {:c}',
              { e: empresaRec.id, c: chave },
            )
          } catch (_) {}
          const nova = !rec
          if (nova) {
            rec = new Record(col)
            rec.set('assinante_id', assinanteId)
            rec.set('empresa_id', empresaRec.id)
            rec.set('chave', chave)
            rec.set('status', 'Aguardando XML')
          }
          const docEmit = soDigitos(it.documento_emitente)
          const situacao = String(it.situacao || '').toLowerCase()
          rec.set('emitente_documento', docEmit)
          rec.set('emitente_nome', String(it.nome_emitente || '').slice(0, 200))
          rec.set('valor_total', parseFloat(it.valor_total) || 0)
          rec.set('data_emissao', String(it.data_emissao || '').slice(0, 40))
          rec.set('numero', parseInt(chave.slice(25, 34), 10) || 0)
          rec.set('serie', String(parseInt(chave.slice(22, 25), 10) || 0))
          rec.set('situacao', situacao.slice(0, 30))
          rec.set('manifestacao', String(it.manifestacao_destinatario || '').slice(0, 30))
          rec.set('nfe_completa', it.nfe_completa === true || it.nfe_completa === 'true')
          rec.set('tipo_nfe', String(it.tipo_nfe || '').slice(0, 2))
          rec.set('versao', v)

          const st = rec.getString('status')
          const finalizada = st === 'Importada' || st === 'Importando'
          if (situacao === 'cancelada') {
            if (finalizada) rec.set('cancelada_emitente', true)
            else {
              rec.set('status', 'Cancelada')
              rec.set('motivo', 'Cancelada pelo emitente.')
            }
          } else if (nova && grupo[docEmit]) {
            rec.set('status', 'Ignorada')
            rec.set(
              'motivo',
              'Emitida por outra empresa do grupo (a entrada já é feita pela transferência no Trevvo).',
            )
          } else if (nova && dataCorte && rec.getString('data_emissao').slice(0, 10) < dataCorte) {
            rec.set('status', 'Ignorada')
            rec.set(
              'motivo',
              'Emitida antes da data de início da busca automática (' + dataCorte + ').',
            )
          } else if (
            st === 'Aguardando XML' &&
            rec.getBool('nfe_completa') &&
            !rec.getString('xml')
          ) {
            baixarXml(rec)
          }
          app.save(rec)
          if (nova) resumo.novas++
          else resumo.atualizadas++
        }
        if (lista.length < 100) break
      }
      controle.set('ultima_versao', versao)

      // 2) XMLs completos que ainda não foram baixados (falha anterior)
      try {
        const faltando = app.findRecordsByFilter(
          'nfes_recebidas',
          "empresa_id = '" +
            empresaRec.id +
            "' && status = 'Aguardando XML' && nfe_completa = true",
          'created',
          20,
          0,
        )
        for (let i = 0; i < faltando.length; i++) {
          if (!faltando[i].getString('xml')) {
            baixarXml(faltando[i])
            app.save(faltando[i])
          }
        }
      } catch (_) {}

      // 3) Ciência da operação nas notas ainda sem manifestação (libera o XML completo).
      //    Ciência não confirma nada: só registra que a empresa viu a nota.
      try {
        const semCiencia = app.findRecordsByFilter(
          'nfes_recebidas',
          "empresa_id = '" +
            empresaRec.id +
            "' && status = 'Aguardando XML' && manifestacao = '' && situacao = 'autorizada'",
          'created',
          20,
          0,
        )
        for (let i = 0; i < semCiencia.length; i++) {
          const rec = semCiencia[i]
          try {
            const res = $http.send({
              method: 'POST',
              url: base + '/nfes_recebidas/' + rec.getString('chave') + '/manifesto',
              body: JSON.stringify({ tipo: 'ciencia' }),
              headers: {
                Authorization: auth,
                'Content-Type': 'application/json',
                Accept: 'application/json',
              },
              timeout: 60,
            })
            if (res.statusCode === 200 || res.statusCode === 201) {
              rec.set('manifestacao', 'ciencia')
              rec.set('ciencia_em', new Date().toISOString())
              rec.set('ultimo_erro', '')
              resumo.ciencias++
            } else {
              rec.set('ultimo_erro', ('Ciência: ' + mensagemErroFocus(res)).slice(0, 500))
            }
          } catch (e) {
            rec.set('ultimo_erro', ('Ciência: ' + String(e)).slice(0, 500))
          }
          app.save(rec)
        }
      } catch (_) {}

      if (erroLista) return finalizar(false, erroLista)
      return finalizar(
        true,
        'OK: ' +
          resumo.novas +
          ' nova(s), ' +
          resumo.xmls_baixados +
          ' XML(s) baixado(s), ' +
          resumo.ciencias +
          ' ciência(s).',
      )
    }

    function ehAdministrador(authRec) {
      if (eMaster(authRec)) return true
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + authRec.id + "' || id = '" + authRec.id + "'",
          '-created',
          1,
          0,
        )
        if (!uRecs || uRecs.length === 0) return false
        const perfilId = uRecs[0].getString('perfil_id')
        if (!perfilId) return false
        const perfil = $app.findRecordById('perfis_acesso', perfilId)
        return !!(perfil && perfil.getBool('ativo') && perfil.getBool('administrador'))
      } catch (_) {
        return false
      }
    }

    try {
      assinanteDoUsuario(authRecord)
    } catch (e) {
      return c.json(401, { sucesso: false, message: e.message || 'Falha na autenticação.' })
    }
    if (!ehAdministrador(authRecord)) {
      return c.json(403, {
        sucesso: false,
        message: 'Somente administradores podem alterar esta configuração.',
      })
    }
    let body = {}
    try {
      body = c.requestInfo().body || {}
    } catch (_) {}
    let empresa = null
    try {
      empresa = exigirEmpresaDoUsuario(authRecord, String(body.empresa_id || '').trim())
    } catch (e) {
      return c.json(403, { sucesso: false, message: e.message || 'Acesso negado à empresa.' })
    }
    const controle = obterControle($app, empresa)
    const ativo = body.ativo === true || body.ativo === 'true'
    controle.set('ativo', ativo)
    const corte = String(body.data_corte || '').slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}$/.test(corte)) controle.set('data_corte', corte)
    else if (ativo && !controle.getString('data_corte')) {
      controle.set('data_corte', new Date().toISOString().slice(0, 10))
    }
    $app.save(controle)
    let resumo = null
    if (ativo) {
      try {
        resumo = sincronizarEmpresa($app, empresa)
      } catch (e) {
        resumo = { sucesso: false, mensagem: String(e) }
      }
    }
    return c.json(200, {
      sucesso: true,
      ativo: ativo,
      data_corte: controle.getString('data_corte'),
      sincronizacao: resumo,
    })
  },
  $apis.requireAuth(),
)

/**
 * 3) POST /backend/v1/fiscal/nfes-recebidas/marcar
 * acao: 'reservar' (Pronta -> Importando, evita importação dupla), 'importada', 'ignorar',
 *       'erro', 'reabrir' (volta para Pronta, ou Aguardando XML se não houver XML).
 */
routerAdd(
  'POST',
  '/backend/v1/fiscal/nfes-recebidas/marcar',
  (c) => {
    const authRecord = c.auth || c.get('authRecord')
    if (!authRecord) return c.json(401, { sucesso: false, message: 'Autenticação obrigatória.' })

    function assinanteDoUsuario(authRec) {
      if (!authRec) {
        throw new BadRequestError('Autenticação necessária para identificar o assinante.')
      }
      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + authRec.id + "' || id = '" + authRec.id + "'",
          '-created',
          1,
          0,
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}

      if (!usuarioRec && authRec.getString && authRec.getString('email')) {
        try {
          const uRecs = $app.findRecordsByFilter(
            'usuarios',
            "email = '" + authRec.getString('email') + "'",
            '-created',
            1,
            0,
          )
          if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
        } catch (_) {}
      }

      if (!usuarioRec) {
        throw new BadRequestError('Registro de usuário ERP não encontrado.')
      }

      let assinanteId = usuarioRec.getString('assinante_id')
      if (!assinanteId) {
        throw new BadRequestError('Usuário não possui vínculo com nenhum assinante cadastrado.')
      }

      function obterAssinanteImpersonadoLocal(userId, appInstance) {
        const app = appInstance || $app
        if (!userId) return null
        try {
          if (!app.hasTable('master_impersonacoes')) return null
          const recs = app.findRecordsByFilter(
            'master_impersonacoes',
            "user_id = '" + userId + "'",
            '-created',
            1,
            0,
          )
          if (recs && recs.length > 0) {
            return recs[0].getString('assinante_id') || null
          }
        } catch (_) {}
        return null
      }

      function checarSeMasterLocal(aRec, appInstance) {
        const app = appInstance || $app
        if (!aRec || !aRec.id) return false
        try {
          const userRec = app.findRecordById('_pb_users_auth_', aRec.id)
          return !!(userRec && userRec.getString('tipo') === 'master')
        } catch (_) {
          return false
        }
      }

      function validarLicencaAtivaOuBloquearLocal(assinanteRec, aRecord) {
        if (!assinanteRec) return
        if (
          assinanteRec.getBool('origem') ||
          assinanteRec.getString('numero_licenca') === 'HH-RFR8HF'
        ) {
          return
        }
        if (aRecord && checarSeMasterLocal(aRecord)) {
          return
        }
        const status = assinanteRec.getString('status')
        if (status === 'Pausada' || status === 'Expirada' || status === 'Cancelada') {
          throw new ForbiddenError('Licença pausada ou vencida. Fale com o suporte.')
        }
      }

      if (eMaster(authRec)) {
        try {
          const impersonadoId = obterAssinanteImpersonadoLocal(authRec.id, $app)
          if (impersonadoId) {
            assinanteId = impersonadoId
          }
        } catch (_) {}
      }

      const assinante = $app.findRecordById('assinantes', assinanteId)
      if (!assinante) {
        throw new BadRequestError('Assinante não encontrado.')
      }

      try {
        validarLicencaAtivaOuBloquearLocal(assinante, authRec)
      } catch (errBloq) {
        throw errBloq
      }

      return assinante
    }

    function eMaster(authRec) {
      if (!authRec) return false
      try {
        const userRec = $app.findRecordById('_pb_users_auth_', authRec.id)
        return !!(userRec && userRec.getString('tipo') === 'master')
      } catch (_) {
        return false
      }
    }

    function empresasDoUsuario(authRec) {
      if (!authRec) return []

      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + authRec.id + "' || id = '" + authRec.id + "'",
          '-created',
          1,
          0,
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}

      if (!usuarioRec && authRec.getString && authRec.getString('email')) {
        try {
          const uRecs = $app.findRecordsByFilter(
            'usuarios',
            "email = '" + authRec.getString('email') + "'",
            '-created',
            1,
            0,
          )
          if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
        } catch (_) {}
      }

      if (!usuarioRec) return []

      let assinanteId = usuarioRec.getString('assinante_id')
      if (!assinanteId) return []

      function obterAssinanteImpersonadoLocal(userId, appInstance) {
        const app = appInstance || $app
        if (!userId) return null
        try {
          if (!app.hasTable('master_impersonacoes')) return null
          const recs = app.findRecordsByFilter(
            'master_impersonacoes',
            "user_id = '" + userId + "'",
            '-created',
            1,
            0,
          )
          if (recs && recs.length > 0) {
            return recs[0].getString('assinante_id') || null
          }
        } catch (_) {}
        return null
      }

      const ehMasterUser = eMaster(authRec)
      if (ehMasterUser) {
        try {
          const impersonadoId = obterAssinanteImpersonadoLocal(authRec.id, $app)
          if (impersonadoId) {
            assinanteId = impersonadoId
          }
        } catch (_) {}
      }

      let isAdmin = false
      const perfilId = usuarioRec.getString('perfil_id')
      if (perfilId) {
        try {
          const perfilRec = $app.findRecordById('perfis_acesso', perfilId)
          if (perfilRec && perfilRec.getBool('ativo') && perfilRec.getBool('administrador')) {
            isAdmin = true
          }
        } catch (_) {}
      }

      if (isAdmin || ehMasterUser) {
        try {
          const empresas = $app.findRecordsByFilter(
            'empresas',
            "assinante_id = '" + assinanteId + "' && ativo = true",
            'codigo',
            500,
            0,
          )
          return empresas
        } catch (_) {
          return []
        }
      }

      const permitidosIds = new Set()
      const padraoId = usuarioRec.getString('empresa_padrao_id')
      if (padraoId) permitidosIds.add(padraoId)

      try {
        const vinculos = $app.findRecordsByFilter(
          'usuarios_empresas',
          "usuario_id = '" + usuarioRec.id + "' && ativo = true",
          '',
          500,
          0,
        )
        for (let i = 0; i < vinculos.length; i++) {
          const eId = vinculos[i].getString('empresa_id')
          if (eId) permitidosIds.add(eId)
        }
      } catch (_) {}

      const empresas = []
      permitidosIds.forEach((eId) => {
        try {
          const emp = $app.findRecordById('empresas', eId)
          if (emp && emp.getBool('ativo') && emp.getString('assinante_id') === assinanteId) {
            empresas.push(emp)
          }
        } catch (_) {}
      })

      empresas.sort((a, b) => (a.getInt('codigo') || 0) - (b.getInt('codigo') || 0))
      return empresas
    }

    function exigirEmpresaDoUsuario(authRec, empresaId) {
      if (!empresaId) {
        throw new BadRequestError('ID da empresa é obrigatório.')
      }
      const permitidas = empresasDoUsuario(authRec)
      const encontrada = permitidas.find((e) => e.id === empresaId)
      if (!encontrada) {
        throw new ForbiddenError(
          'Acesso negado à empresa especificada para este usuário/assinante.',
        )
      }
      return encontrada
    }

    try {
      assinanteDoUsuario(authRecord)
    } catch (e) {
      return c.json(401, { sucesso: false, message: e.message || 'Falha na autenticação.' })
    }
    let body = {}
    try {
      body = c.requestInfo().body || {}
    } catch (_) {}
    let rec = null
    try {
      rec = $app.findRecordById('nfes_recebidas', String(body.id || ''))
    } catch (_) {}
    if (!rec) return c.json(404, { sucesso: false, message: 'Nota recebida não encontrada.' })
    try {
      exigirEmpresaDoUsuario(authRecord, rec.getString('empresa_id'))
    } catch (e) {
      return c.json(403, { sucesso: false, message: e.message || 'Acesso negado à empresa.' })
    }

    const acao = String(body.acao || '')
    const st = rec.getString('status')
    const agora = new Date().toISOString()
    if (acao === 'reservar') {
      // Reserva atômica dentro de transação: só um navegador importa cada nota.
      let ok = false
      $app.runInTransaction((tx) => {
        const r = tx.findRecordById('nfes_recebidas', rec.id)
        const s = r.getString('status')
        const desde = r.getString('reservada_em')
        const travada =
          s === 'Importando' && desde && Date.now() - new Date(desde).getTime() < 10 * 60 * 1000
        if (s === 'Pronta' || (s === 'Importando' && !travada)) {
          r.set('status', 'Importando')
          r.set('reservada_em', agora)
          tx.save(r)
          ok = true
        }
      })
      return c.json(200, { sucesso: ok, message: ok ? '' : 'Nota já está sendo importada.' })
    }
    if (acao === 'importada') {
      rec.set('status', 'Importada')
      rec.set('nota_entrada_id', String(body.nota_entrada_id || ''))
      rec.set('importada_em', agora)
      rec.set('ultimo_erro', '')
    } else if (acao === 'ignorar') {
      rec.set('status', 'Ignorada')
      rec.set('motivo', String(body.motivo || 'Ignorada pelo usuário.').slice(0, 300))
    } else if (acao === 'erro') {
      rec.set('status', 'Erro')
      rec.set('ultimo_erro', String(body.motivo || 'Falha na importação.').slice(0, 500))
    } else if (acao === 'reabrir') {
      if (st === 'Importada') {
        return c.json(400, {
          sucesso: false,
          message: 'Nota já importada. Abra a nota de entrada.',
        })
      }
      rec.set('status', rec.getString('xml') ? 'Pronta' : 'Aguardando XML')
      rec.set('motivo', '')
      rec.set('ultimo_erro', '')
    } else {
      return c.json(400, { sucesso: false, message: 'Ação inválida.' })
    }
    $app.save(rec)
    return c.json(200, { sucesso: true, status: rec.getString('status') })
  },
  $apis.requireAuth(),
)

/**
 * Cron: busca automática a cada 15 minutos (só empresas com a busca ligada).
 */
cronAdd('nfes_recebidas_sincronizar', '*/15 * * * *', () => {
  // ---- Núcleo de sincronização (cópia idêntica na rota e no cron: o JSVM não enxerga
  // funções do topo do arquivo dentro dos callbacks) ----
  function soDigitos(v) {
    return String(v || '').replace(/\D/g, '')
  }

  function encodeBase64(str) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    let out = ''
    let i = 0
    const len = str.length
    while (i < len) {
      const c1 = str.charCodeAt(i++) & 0xff
      if (i === len) {
        out += chars.charAt(c1 >> 2)
        out += chars.charAt((c1 & 0x3) << 4)
        out += '=='
        break
      }
      const c2 = str.charCodeAt(i++) & 0xff
      if (i === len) {
        out += chars.charAt(c1 >> 2)
        out += chars.charAt(((c1 & 0x3) << 4) | ((c2 & 0xf0) >> 4))
        out += chars.charAt((c2 & 0x0f) << 2)
        out += '='
        break
      }
      const c3 = str.charCodeAt(i++) & 0xff
      out += chars.charAt(c1 >> 2)
      out += chars.charAt(((c1 & 0x3) << 4) | ((c2 & 0xf0) >> 4))
      out += chars.charAt(((c2 & 0x0f) << 2) | ((c3 & 0xc0) >> 6))
      out += chars.charAt(c3 & 0x3f)
    }
    return out
  }

  // Notas recebidas só existem em PRODUÇÃO (a distribuição DF-e da SEFAZ não tem
  // homologação), então o token é sempre o de produção da empresa.
  function tokenProducaoFocus(app, empresaRec) {
    const empresaId = empresaRec.id
    let codigoToken = ''
    try {
      const cfgs = app.findRecordsByFilter(
        'config_emissao_fiscal',
        "empresa_id = '" + empresaId + "' && ativo = true",
        '-created',
        1,
        0,
      )
      if (cfgs && cfgs.length > 0) {
        codigoToken = (cfgs[0].getString('codigo_token') || '').trim().toUpperCase()
      }
    } catch (_) {}
    try {
      const creds = app.findRecordsByFilter(
        'credenciais_fiscais',
        "empresa_id = '" + empresaId + "'",
        '-created',
        1,
        0,
      )
      if (creds && creds.length > 0) {
        const t = (creds[0].getString('token_producao') || '').trim()
        if (t) return t
      }
    } catch (_) {}
    const nomes = []
    if (codigoToken) nomes.push('FOCUS_NFE_TOKEN_PRODUCAO_' + codigoToken)
    const cod = empresaRec.getInt('codigo')
    if (cod === 2) nomes.push('FOCUS_NFE_TOKEN_PRODUCAO_ECOMMERCE')
    if (cod === 3) nomes.push('FOCUS_NFE_TOKEN_PRODUCAO_FILIAL05')
    nomes.push('FOCUS_NFE_TOKEN_PRODUCAO')
    for (let i = 0; i < nomes.length; i++) {
      let v = ''
      try {
        v = ($os.getenv(nomes[i]) || '').trim()
      } catch (_) {
        v = ''
      }
      if (v) return v
    }
    return ''
  }

  function lerJsonResposta(res) {
    try {
      return JSON.parse(res.raw || '')
    } catch (_) {
      return null
    }
  }

  function mensagemErroFocus(res) {
    const j = lerJsonResposta(res)
    if (j && (j.mensagem || j.message)) return String(j.mensagem || j.message)
    if (j && j.codigo) return String(j.codigo)
    return 'Focus NFe respondeu HTTP ' + (res ? res.statusCode : '?')
  }

  function obterControle(app, empresaRec) {
    try {
      return app.findFirstRecordByFilter('nfes_recebidas_controle', 'empresa_id = {:e}', {
        e: empresaRec.id,
      })
    } catch (_) {}
    const col = app.findCollectionByNameOrId('nfes_recebidas_controle')
    const rec = new Record(col)
    rec.set('assinante_id', empresaRec.getString('assinante_id'))
    rec.set('empresa_id', empresaRec.id)
    rec.set('ativo', false)
    rec.set('ultima_versao', 0)
    app.save(rec)
    return rec
  }

  function cnpjsDoGrupo(app, assinanteId) {
    const set = {}
    try {
      const emps = app.findRecordsByFilter(
        'empresas',
        "assinante_id = '" + assinanteId + "'",
        '',
        500,
        0,
      )
      for (let i = 0; i < emps.length; i++) {
        const d = soDigitos(emps[i].getString('cnpj'))
        if (d) set[d] = true
      }
    } catch (_) {}
    return set
  }

  function sincronizarEmpresa(app, empresaRec) {
    const resumo = {
      empresa_id: empresaRec.id,
      sucesso: false,
      mensagem: '',
      novas: 0,
      atualizadas: 0,
      xmls_baixados: 0,
      ciencias: 0,
    }
    const controle = obterControle(app, empresaRec)
    const cnpj = soDigitos(empresaRec.getString('cnpj'))
    const token = tokenProducaoFocus(app, empresaRec)

    function finalizar(sucesso, mensagem) {
      resumo.sucesso = sucesso
      resumo.mensagem = mensagem
      try {
        controle.set('ultima_sincronizacao', new Date().toISOString())
        controle.set('ultimo_sucesso', sucesso)
        controle.set('ultimo_resultado', String(mensagem || '').slice(0, 900))
        app.save(controle)
      } catch (_) {}
      return resumo
    }

    if (cnpj.length !== 14) return finalizar(false, 'CNPJ da empresa inválido.')
    if (!token) {
      return finalizar(false, 'Token de PRODUÇÃO da Focus NFe não encontrado para esta empresa.')
    }

    const base = 'https://api.focusnfe.com.br/v2'
    const auth = 'Basic ' + encodeBase64(token + ':')
    const assinanteId = empresaRec.getString('assinante_id')
    const grupo = cnpjsDoGrupo(app, assinanteId)
    const dataCorte = (controle.getString('data_corte') || '').slice(0, 10)
    const col = app.findCollectionByNameOrId('nfes_recebidas')

    function baixarXml(rec) {
      try {
        const res = $http.send({
          method: 'GET',
          url: base + '/nfes_recebidas/' + rec.getString('chave') + '.xml',
          headers: { Authorization: auth, Accept: 'application/xml' },
          timeout: 60,
        })
        const corpo = res.raw || ''
        if (res.statusCode === 200 && corpo.indexOf('<infNFe') >= 0) {
          rec.set('xml', corpo)
          rec.set('status', 'Pronta')
          rec.set('ultimo_erro', '')
          resumo.xmls_baixados++
          return true
        }
        rec.set('ultimo_erro', ('XML: ' + mensagemErroFocus(res)).slice(0, 500))
      } catch (e) {
        rec.set('ultimo_erro', ('XML: ' + String(e)).slice(0, 500))
      }
      return false
    }

    // 1) Novidades desde a última versão conhecida (lotes de 100)
    let versao = controle.getInt('ultima_versao') || 0
    let erroLista = ''
    for (let pagina = 0; pagina < 30; pagina++) {
      let res = null
      try {
        res = $http.send({
          method: 'GET',
          url: base + '/nfes_recebidas?cnpj=' + cnpj + '&versao=' + versao,
          headers: { Authorization: auth, Accept: 'application/json' },
          timeout: 60,
        })
      } catch (e) {
        erroLista = 'Sem comunicação com a Focus NFe: ' + String(e)
        break
      }
      if (res.statusCode !== 200) {
        erroLista = mensagemErroFocus(res)
        break
      }
      const lista = lerJsonResposta(res)
      if (!lista || !lista.length) break

      for (let i = 0; i < lista.length; i++) {
        const it = lista[i] || {}
        const chave = soDigitos(it.chave_nfe)
        if (chave.length !== 44) continue
        const v = parseInt(it.versao, 10) || 0
        if (v > versao) versao = v

        let rec = null
        try {
          rec = app.findFirstRecordByFilter('nfes_recebidas', 'empresa_id = {:e} && chave = {:c}', {
            e: empresaRec.id,
            c: chave,
          })
        } catch (_) {}
        const nova = !rec
        if (nova) {
          rec = new Record(col)
          rec.set('assinante_id', assinanteId)
          rec.set('empresa_id', empresaRec.id)
          rec.set('chave', chave)
          rec.set('status', 'Aguardando XML')
        }
        const docEmit = soDigitos(it.documento_emitente)
        const situacao = String(it.situacao || '').toLowerCase()
        rec.set('emitente_documento', docEmit)
        rec.set('emitente_nome', String(it.nome_emitente || '').slice(0, 200))
        rec.set('valor_total', parseFloat(it.valor_total) || 0)
        rec.set('data_emissao', String(it.data_emissao || '').slice(0, 40))
        rec.set('numero', parseInt(chave.slice(25, 34), 10) || 0)
        rec.set('serie', String(parseInt(chave.slice(22, 25), 10) || 0))
        rec.set('situacao', situacao.slice(0, 30))
        rec.set('manifestacao', String(it.manifestacao_destinatario || '').slice(0, 30))
        rec.set('nfe_completa', it.nfe_completa === true || it.nfe_completa === 'true')
        rec.set('tipo_nfe', String(it.tipo_nfe || '').slice(0, 2))
        rec.set('versao', v)

        const st = rec.getString('status')
        const finalizada = st === 'Importada' || st === 'Importando'
        if (situacao === 'cancelada') {
          if (finalizada) rec.set('cancelada_emitente', true)
          else {
            rec.set('status', 'Cancelada')
            rec.set('motivo', 'Cancelada pelo emitente.')
          }
        } else if (nova && grupo[docEmit]) {
          rec.set('status', 'Ignorada')
          rec.set(
            'motivo',
            'Emitida por outra empresa do grupo (a entrada já é feita pela transferência no Trevvo).',
          )
        } else if (nova && dataCorte && rec.getString('data_emissao').slice(0, 10) < dataCorte) {
          rec.set('status', 'Ignorada')
          rec.set(
            'motivo',
            'Emitida antes da data de início da busca automática (' + dataCorte + ').',
          )
        } else if (
          st === 'Aguardando XML' &&
          rec.getBool('nfe_completa') &&
          !rec.getString('xml')
        ) {
          baixarXml(rec)
        }
        app.save(rec)
        if (nova) resumo.novas++
        else resumo.atualizadas++
      }
      if (lista.length < 100) break
    }
    controle.set('ultima_versao', versao)

    // 2) XMLs completos que ainda não foram baixados (falha anterior)
    try {
      const faltando = app.findRecordsByFilter(
        'nfes_recebidas',
        "empresa_id = '" + empresaRec.id + "' && status = 'Aguardando XML' && nfe_completa = true",
        'created',
        20,
        0,
      )
      for (let i = 0; i < faltando.length; i++) {
        if (!faltando[i].getString('xml')) {
          baixarXml(faltando[i])
          app.save(faltando[i])
        }
      }
    } catch (_) {}

    // 3) Ciência da operação nas notas ainda sem manifestação (libera o XML completo).
    //    Ciência não confirma nada: só registra que a empresa viu a nota.
    try {
      const semCiencia = app.findRecordsByFilter(
        'nfes_recebidas',
        "empresa_id = '" +
          empresaRec.id +
          "' && status = 'Aguardando XML' && manifestacao = '' && situacao = 'autorizada'",
        'created',
        20,
        0,
      )
      for (let i = 0; i < semCiencia.length; i++) {
        const rec = semCiencia[i]
        try {
          const res = $http.send({
            method: 'POST',
            url: base + '/nfes_recebidas/' + rec.getString('chave') + '/manifesto',
            body: JSON.stringify({ tipo: 'ciencia' }),
            headers: {
              Authorization: auth,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            timeout: 60,
          })
          if (res.statusCode === 200 || res.statusCode === 201) {
            rec.set('manifestacao', 'ciencia')
            rec.set('ciencia_em', new Date().toISOString())
            rec.set('ultimo_erro', '')
            resumo.ciencias++
          } else {
            rec.set('ultimo_erro', ('Ciência: ' + mensagemErroFocus(res)).slice(0, 500))
          }
        } catch (e) {
          rec.set('ultimo_erro', ('Ciência: ' + String(e)).slice(0, 500))
        }
        app.save(rec)
      }
    } catch (_) {}

    if (erroLista) return finalizar(false, erroLista)
    return finalizar(
      true,
      'OK: ' +
        resumo.novas +
        ' nova(s), ' +
        resumo.xmls_baixados +
        ' XML(s) baixado(s), ' +
        resumo.ciencias +
        ' ciência(s).',
    )
  }

  let controles = []
  try {
    controles = $app.findRecordsByFilter('nfes_recebidas_controle', 'ativo = true', '', 200, 0)
  } catch (_) {
    return
  }
  for (let i = 0; i < controles.length; i++) {
    try {
      const emp = $app.findRecordById('empresas', controles[i].getString('empresa_id'))
      if (!emp || !emp.getBool('ativo')) continue
      sincronizarEmpresa($app, emp)
    } catch (e) {
      try {
        console.log(
          '[nfes_recebidas] falha na empresa ' + controles[i].getString('empresa_id') + ': ' + e,
        )
      } catch (_) {}
    }
  }
})
