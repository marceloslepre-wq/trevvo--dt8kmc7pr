/// <reference path="../types.d.ts" />
// [recarga 2026-12-04 — rodada de conferência tray_automacao + migration 0174]
// [recarga 2026-12-10 — kits: trava de estoque confere os itens da composição do kit]
/**
 * tray_automacao.js — Rotina automática da Tray (importar, faturar e enviar notas).
 *
 * Nos horários configurados (horário de Brasília, ex.: 06:00, 11:20, 14:00), para cada empresa
 * com a automação ligada (tabela tray_automacao, migration 0174):
 *  1. importa os pedidos "A ENVIAR" da Tray (mesma rota da tela: /backend/v1/tray/pedidos/importar-v2);
 *  2. fatura os pedidos Tray em aberto / sem NF-e autorizada com a configuração de cada canal
 *     (tray_canais_faturamento): trava de estoque, finalizar (/backend/v1/vendas/finalizar) e
 *     NF-e presença 2 com intermediador (/backend/v1/fiscal/emitir-nfe-venda), como a tela
 *     "Faturar pedidos";
 *  3. envia para a Tray as NF-e autorizadas ainda não registradas lá (/backend/v1/tray/notas-fiscais).
 * Tudo o que não deu certo vira pendência em integracao_pendencias (migration 0173), que aparece
 * no status da lista de pedidos e no card da tela da Tray. Cada rodada grava um resumo em
 * tray_automacao_execucoes; o índice único (empresa, horário do dia) impede rodar duas vezes.
 *
 * As etapas chamam as rotas do próprio Trevvo pelo endereço público (url_base, gravado ao salvar
 * a configuração pela tela), com um token do administrador que ligou a automação. Assim a regra
 * é exatamente a mesma do uso manual. (Loopback em 127.0.0.1 não funciona no Skip.)
 *
 * Cron a cada 5 minutos; roda o horário se estiver dentro dos 30 minutos seguintes a ele.
 * PocketBase usa UTC: o horário de Brasília é calculado como UTC-3.
 *
 * ATENÇÃO JSVM (Goja): nenhuma função declarada no topo do arquivo; sem spread; sem require;
 * rota sem parâmetro de caminho. Tokens nunca são gravados nem registrados em log.
 *
 * Rota (administrador):
 *   POST /backend/v1/tray/automacao
 *   body { empresa_id, acao: 'estado' | 'salvar' | 'executar_agora',
 *          ativo?, horarios?: "06:00,11:20,14:00", dias_importacao? }
 */
routerAdd(
  'POST',
  '/backend/v1/tray/automacao',
  (c) => {
    const auth = c.auth || c.get('authRecord')
    if (!auth) return c.json(401, { sucesso: false, mensagem: 'Autenticação obrigatória.' })

    function idValido(v) {
      return typeof v === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(v)
    }
    function eMasterLocal(a) {
      try {
        const userRec = $app.findRecordById('_pb_users_auth_', a.id)
        return !!(userRec && userRec.getString('tipo') === 'master')
      } catch (_) {
        return false
      }
    }
    function contexto(a) {
      let usuarioRec = null
      try {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "auth_user_id = '" + a.id + "' || id = '" + a.id + "'",
          '-created',
          1,
          0,
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      } catch (_) {}
      if (!usuarioRec) throw new BadRequestError('Registro de usuário ERP não encontrado.')
      let assinanteId = usuarioRec.getString('assinante_id')
      if (!assinanteId) throw new BadRequestError('Usuário sem vínculo com assinante.')
      const master = eMasterLocal(a)
      if (master) {
        try {
          if ($app.hasTable('master_impersonacoes')) {
            const imp = $app.findRecordsByFilter(
              'master_impersonacoes',
              "user_id = '" + a.id + "'",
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
      return { usuarioRec: usuarioRec, assinanteId: assinanteId, admin: admin }
    }

    try {
      const body = c.requestInfo().body || {}
      const ctx = contexto(auth)
      if (!ctx.admin) throw new ForbiddenError('Só administrador configura a rotina da Tray.')
      const empresaId = String(body.empresa_id || '')
      if (!idValido(empresaId)) throw new BadRequestError('ID da empresa é obrigatório.')
      let emp = null
      try {
        emp = $app.findRecordById('empresas', empresaId)
      } catch (_) {}
      if (!emp || emp.getString('assinante_id') !== ctx.assinanteId) {
        throw new ForbiddenError('Empresa não pertence a este assinante.')
      }

      let cfg = null
      try {
        const recs = $app.findRecordsByFilter(
          'tray_automacao',
          "empresa_id = '" + empresaId + "'",
          '',
          1,
          0,
        )
        if (recs && recs.length) cfg = recs[0]
      } catch (_) {}

      const acao = String(body.acao || 'estado')

      if (acao === 'salvar' || acao === 'executar_agora') {
        if (!cfg) {
          cfg = new Record($app.findCollectionByNameOrId('tray_automacao'))
          cfg.set('assinante_id', ctx.assinanteId)
          cfg.set('empresa_id', empresaId)
          cfg.set('horarios', '06:00,11:20,14:00')
          cfg.set('dias_importacao', 3)
          cfg.set('ativo', false)
        }
        if (acao === 'salvar') {
          const horariosTxt = String(body.horarios || '')
            .split(/[,;\s]+/)
            .filter((h) => h)
          const validos = []
          for (let i = 0; i < horariosTxt.length; i++) {
            const m = /^(\d{1,2}):(\d{2})$/.exec(horariosTxt[i])
            if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) {
              throw new BadRequestError('Horário inválido: "' + horariosTxt[i] + '". Use HH:MM.')
            }
            validos.push((m[1].length === 1 ? '0' : '') + m[1] + ':' + m[2])
          }
          if (body.ativo && validos.length === 0) {
            throw new BadRequestError('Informe pelo menos um horário.')
          }
          if (validos.length > 12) throw new BadRequestError('No máximo 12 horários por dia.')
          let dias = Number(body.dias_importacao || 3)
          if (!(dias >= 1 && dias <= 30)) dias = 3
          cfg.set('ativo', !!body.ativo)
          cfg.set('horarios', validos.join(','))
          cfg.set('dias_importacao', dias)
        } else {
          cfg.set('executar_agora', true)
        }
        // A rotina roda em nome de quem salvou, pelo endereço em que ele está usando o Trevvo.
        cfg.set('executor_auth_id', auth.id)
        cfg.set(
          'executor_nome',
          ctx.usuarioRec.getString('nome') || ctx.usuarioRec.getString('email') || '',
        )
        cfg.set('url_base', 'https://' + String(c.request.host || '').split('/')[0])
        $app.save(cfg)
      }

      let execucoes = []
      try {
        execucoes = $app.findRecordsByFilter(
          'tray_automacao_execucoes',
          "empresa_id = '" + empresaId + "'",
          '-created',
          15,
          0,
        )
      } catch (_) {}

      return c.json(200, {
        sucesso: true,
        config: cfg
          ? {
              ativo: cfg.getBool('ativo'),
              horarios: cfg.getString('horarios'),
              dias_importacao: cfg.getInt('dias_importacao') || 3,
              executor_nome: cfg.getString('executor_nome'),
              url_base: cfg.getString('url_base'),
              executar_agora: cfg.getBool('executar_agora'),
            }
          : null,
        execucoes: execucoes.map((e) => ({
          id: e.id,
          slot: e.getString('slot'),
          iniciado_em: e.getString('iniciado_em'),
          terminado_em: e.getString('terminado_em'),
          status: e.getString('status'),
          resumo: e.getString('resumo'),
        })),
      })
    } catch (err) {
      const status = err && err.status ? err.status : 400
      return c.json(status, {
        sucesso: false,
        mensagem: err && err.message ? err.message : 'Falha na rotina da Tray.',
      })
    }
  },
  $apis.requireAuth(),
)

cronAdd('tray_automacao', '*/5 * * * *', () => {
  // ---- Helpers locais (JSVM: precisam ficar DENTRO do callback) ----
  function agoraIso() {
    return new Date().toISOString()
  }
  function lerJson(res) {
    if (res && res.json) return res.json
    try {
      return JSON.parse(res.raw || '{}')
    } catch (_) {
      return {}
    }
  }
  function texto(v, max) {
    return String(v === undefined || v === null ? '' : v).slice(0, max || 500)
  }
  function nomeCanal(c) {
    return String(c || '').trim() || 'Sem canal'
  }
  function esc(v) {
    return String(v || '').replace(/'/g, "\\'")
  }

  // Pendências (mesma coleção e mesmas regras de src/services/integracaoPendencias.ts)
  function filtroPend(empresaId, etapa, vendaId, pedidoExt) {
    const base = "empresa_id = '" + empresaId + "' && etapa = '" + etapa + "' && resolvida != true"
    if (vendaId) return base + " && venda_id = '" + esc(vendaId) + "'"
    if (pedidoExt) return base + " && pedido_externo_id = '" + esc(pedidoExt) + "'"
    return ''
  }
  function registrarPend(
    assinanteId,
    empresaId,
    etapa,
    vendaId,
    vendaNumero,
    pedidoExt,
    canal,
    msg,
  ) {
    try {
      const filtro = filtroPend(empresaId, etapa, vendaId, pedidoExt)
      if (!filtro) return
      const ex = $app.findRecordsByFilter('integracao_pendencias', filtro, '', 1, 0)
      let rec = ex && ex.length ? ex[0] : null
      if (rec) {
        rec.set('ocorrencias', (rec.getInt('ocorrencias') || 1) + 1)
      } else {
        rec = new Record($app.findCollectionByNameOrId('integracao_pendencias'))
        rec.set('assinante_id', assinanteId)
        rec.set('empresa_id', empresaId)
        rec.set('origem', 'tray')
        rec.set('etapa', etapa)
        rec.set('venda_id', vendaId || '')
        rec.set('pedido_externo_id', pedidoExt || '')
        rec.set('ocorrencias', 1)
        rec.set('resolvida', false)
      }
      if (vendaNumero) rec.set('venda_numero', vendaNumero)
      if (canal) rec.set('canal', texto(canal, 60))
      rec.set('mensagem', '[Rotina automática] ' + texto(msg, 1900))
      rec.set('ultima_em', agoraIso())
      $app.save(rec)
    } catch (e) {
      console.warn('[tray_automacao] pendência não gravada:', e && e.message)
    }
  }
  function resolverPend(empresaId, etapas, vendaId, pedidoExt) {
    for (let i = 0; i < etapas.length; i++) {
      try {
        const filtro = filtroPend(empresaId, etapas[i], vendaId, pedidoExt)
        if (!filtro) continue
        const abertas = $app.findRecordsByFilter('integracao_pendencias', filtro, '', 50, 0)
        for (let k = 0; k < abertas.length; k++) {
          abertas[k].set('resolvida', true)
          abertas[k].set('resolvida_em', agoraIso())
          $app.save(abertas[k])
        }
      } catch (_) {}
    }
  }

  let configs = []
  try {
    configs = $app.findRecordsByFilter(
      'tray_automacao',
      'ativo = true || executar_agora = true',
      '',
      50,
      0,
    )
  } catch (_) {
    return // coleção ainda não existe
  }
  if (!configs || configs.length === 0) return

  // Horário de Brasília (UTC-3, sem horário de verão)
  const brt = new Date(Date.now() - 3 * 3600 * 1000)
  const hojeBrt = brt.toISOString().slice(0, 10)
  const minutosBrt = brt.getUTCHours() * 60 + brt.getUTCMinutes()

  for (let ci = 0; ci < configs.length; ci++) {
    const cfg = configs[ci]
    const empresaId = cfg.getString('empresa_id')
    const assinanteId = cfg.getString('assinante_id')

    let slot = ''
    if (cfg.getBool('executar_agora')) {
      slot = 'manual ' + brt.toISOString().slice(0, 16).replace('T', ' ')
    } else if (cfg.getBool('ativo')) {
      const hs = String(cfg.getString('horarios') || '').split(',')
      for (let h = 0; h < hs.length; h++) {
        const m = /^(\d{2}):(\d{2})$/.exec(hs[h].trim())
        if (!m) continue
        const alvo = Number(m[1]) * 60 + Number(m[2])
        if (minutosBrt >= alvo && minutosBrt < alvo + 30) {
          slot = hojeBrt + ' ' + m[1] + ':' + m[2]
          break
        }
      }
    }
    if (!slot) continue

    // Trava: uma execução por empresa + horário (índice único).
    let exec = null
    try {
      exec = new Record($app.findCollectionByNameOrId('tray_automacao_execucoes'))
      exec.set('assinante_id', assinanteId)
      exec.set('empresa_id', empresaId)
      exec.set('slot', slot)
      exec.set('iniciado_em', agoraIso())
      exec.set('status', 'rodando')
      $app.save(exec)
    } catch (_) {
      continue // já rodou (ou está rodando) neste horário
    }
    if (cfg.getBool('executar_agora')) {
      try {
        cfg.set('executar_agora', false)
        $app.save(cfg)
      } catch (_) {}
    }

    const resumo = {
      importados: 0,
      nao_importados: 0,
      faturados: 0,
      nfe_autorizadas: 0,
      notas_enviadas_tray: 0,
      problemas: [],
      erro: '',
    }
    function problema(t) {
      if (resumo.problemas.length < 80) resumo.problemas.push(texto(t, 400))
    }

    try {
      // ---- Acesso às rotas do próprio Trevvo ----
      const base = String(cfg.getString('url_base') || '').replace(/\/+$/, '')
      if (!/^https:\/\/[A-Za-z0-9.-]+$/.test(base)) {
        throw new Error('Endereço do Trevvo não configurado: salve a rotina pela tela da Tray.')
      }
      let token = ''
      try {
        const execAuth = $app.findRecordById('_pb_users_auth_', cfg.getString('executor_auth_id'))
        token = execAuth.newAuthToken()
      } catch (eTok) {
        throw new Error(
          'Não foi possível entrar com o usuário da rotina (' +
            texto(eTok && eTok.message, 120) +
            '). Salve a rotina de novo pela tela da Tray.',
        )
      }
      function chamar(caminho, corpo, timeoutSeg) {
        let res = null
        try {
          res = $http.send({
            url: base + caminho,
            method: 'POST',
            body: JSON.stringify(corpo),
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: token,
            },
            timeout: timeoutSeg || 60,
          })
        } catch (eHttp) {
          return {
            ok: false,
            status: 0,
            json: {},
            msg: 'Sem resposta: ' + texto(eHttp && eHttp.message, 200),
          }
        }
        const j = lerJson(res)
        const ok = res.statusCode >= 200 && res.statusCode < 300 && j && j.sucesso !== false
        return {
          ok: ok,
          status: res.statusCode,
          json: j || {},
          msg: texto((j && (j.mensagem || j.message)) || 'HTTP ' + res.statusCode, 600),
        }
      }

      // ================= 1. IMPORTAR =================
      let dias = cfg.getInt('dias_importacao') || 3
      if (dias < 1 || dias > 30) dias = 3
      const dataInicio = new Date(brt.getTime() - dias * 86400000).toISOString().slice(0, 10)
      const ignorarIds = []
      let pagina = 1
      let voltas = 0
      while (pagina !== null && pagina !== undefined && voltas < 80) {
        voltas++
        const r = chamar(
          '/backend/v1/tray/pedidos/importar-v2',
          {
            empresa_id: empresaId,
            pagina: pagina,
            data_inicio: dataInicio,
            execucao_id: 'auto_' + exec.id,
            ignorar_ids: ignorarIds,
            confirmar: true,
          },
          180,
        )
        if (!r.ok) {
          problema('Importação parou: ' + r.msg)
          break
        }
        const imp = r.json.importados || []
        const ign = r.json.ignorados || []
        for (let i = 0; i < imp.length; i++) {
          resumo.importados++
          ignorarIds.push(String(imp[i].pedido_id))
          resolverPend(empresaId, ['importacao'], '', String(imp[i].pedido_id))
        }
        for (let i = 0; i < ign.length; i++) {
          ignorarIds.push(String(ign[i].pedido_id))
          const motivo = String(ign[i].motivo || '')
          if (/^Status na Tray é/.test(motivo)) continue
          resumo.nao_importados++
          registrarPend(
            assinanteId,
            empresaId,
            'importacao',
            '',
            0,
            String(ign[i].pedido_id),
            ign[i].canal,
            motivo,
          )
          problema('Tray ' + ign[i].pedido_id + ' não entrou: ' + motivo)
        }
        pagina = r.json.proxima_pagina
      }

      // ================= 2. FATURAR =================
      const canaisCfg = {}
      try {
        const cfs = $app.findRecordsByFilter(
          'tray_canais_faturamento',
          "empresa_id = '" + empresaId + "'",
          '',
          200,
          0,
        )
        for (let i = 0; i < cfs.length; i++) canaisCfg[cfs[i].getString('canal')] = cfs[i]
      } catch (_) {}

      let aFaturar = []
      try {
        aFaturar = $app.findRecordsByFilter(
          'vendas',
          "empresa_id = '" +
            empresaId +
            "' && origem_externa = 'tray' && ativo = true && (status = 'Pedido em aberto' || " +
            "(status = 'Finalizada' && documento_fiscal_status != 'Autorizada' && " +
            "documento_fiscal_status != 'Cancelada'))",
          'enviar_ate,numero',
          60,
          0,
        )
      } catch (eL) {
        problema('Não foi possível ler os pedidos a faturar: ' + texto(eL && eL.message, 200))
      }

      // Antes de faturar: relê na Tray se o pedido ainda está "A enviar" e, no Mercado Livre,
      // se não foi cancelado lá (a Tray às vezes demora ou nem muda o status).
      const bloqueados = {}
      const abertos = []
      for (let i = 0; i < aFaturar.length; i++) {
        if (aFaturar[i].getString('status') === 'Pedido em aberto') abertos.push(aFaturar[i])
      }
      for (let i = 0; i < abertos.length; i += 25) {
        const lote = abertos.slice(i, i + 25)
        const rcf = chamar(
          '/backend/v1/tray/pedidos/importar-v2',
          { empresa_id: empresaId, conferir_venda_ids: lote.map((x) => x.id) },
          120,
        )
        const conf = (rcf.json && rcf.json.conferidos) || []
        for (let k = 0; k < conf.length; k++) {
          if (conf[k] && conf[k].pode_faturar === false) {
            bloqueados[conf[k].venda_id] = texto(conf[k].motivo, 200)
          }
        }
        const doMl = []
        for (let k = 0; k < lote.length; k++) {
          if (
            !bloqueados[lote[k].id] &&
            (String(lote[k].getString('canal_externo') || '')
              .toUpperCase()
              .indexOf('MERCADO') >= 0 ||
              String(lote[k].getString('canal_externo') || '')
                .toUpperCase()
                .indexOf('AMAZON') >= 0)
          ) {
            doMl.push(lote[k].id)
          }
        }
        if (doMl.length > 0) {
          const rml = chamar(
            '/backend/v1/marketplaces/pedidos-situacao',
            { empresa_id: empresaId, acao: 'consultar', venda_ids: doMl },
            120,
          )
          const res = (rml.json && rml.json.resultados) || []
          for (let k = 0; k < res.length; k++) {
            if (res[k] && (res[k].cancelado || res[k].pedido_status === 'cancelled')) {
              bloqueados[res[k].venda_id] =
                String(res[k].canal || '').indexOf('AMAZON') >= 0
                  ? 'Pedido cancelado na Amazon'
                  : 'Pedido cancelado no Mercado Livre'
            }
          }
        }
      }

      const aguardando = []
      for (let i = 0; i < aFaturar.length; i++) {
        const v = aFaturar[i]
        const vendaId = v.id
        if (bloqueados[vendaId]) {
          const tb = 'Não faturado: ' + bloqueados[vendaId] + '. Confira e cancele no Trevvo.'
          registrarPend(
            assinanteId,
            empresaId,
            'faturamento',
            vendaId,
            v.getInt('numero'),
            v.getString('pedido_externo_id'),
            nomeCanal(v.getString('canal_externo')),
            tb,
          )
          problema('Pedido nº ' + v.getInt('numero') + ': ' + tb)
          continue
        }
        const numero = v.getInt('numero')
        const canal = nomeCanal(v.getString('canal_externo'))
        const st = v.getString('status')
        const stFiscal = v.getString('documento_fiscal_status')

        // NF-e já em processamento: só consulta
        if (st === 'Finalizada' && stFiscal === 'Processando') {
          aguardando.push({ vendaId: vendaId, numero: numero, canal: canal, docId: '' })
          continue
        }

        const cc = canaisCfg[canal]
        let probCanal = ''
        if (!cc) probCanal = 'configure e salve o canal'
        else if (!cc.getString('forma_pagamento_id')) probCanal = 'falta a forma de pagamento'
        else if (!cc.getString('intermediador_id')) probCanal = 'falta o intermediador'
        if (probCanal) {
          const t = 'Canal ' + canal + ': ' + probCanal + '.'
          registrarPend(
            assinanteId,
            empresaId,
            'faturamento',
            vendaId,
            numero,
            v.getString('pedido_externo_id'),
            canal,
            t,
          )
          problema('Pedido nº ' + numero + ': ' + t)
          continue
        }

        if (st === 'Pedido em aberto') {
          // Trava de estoque (mesma regra da tela): saldo > 0 e >= quantidade por produto.
          let falta = ''
          try {
            const itens = $app.findRecordsByFilter(
              'vendas_itens',
              "venda_id = '" + vendaId + "'",
              '',
              500,
              0,
            )
            const porProd = {}
            for (let k = 0; k < itens.length; k++) {
              const pid = itens[k].getString('produto_id')
              if (!pid) continue
              let prod = null
              try {
                prod = $app.findRecordById('produtos', pid)
              } catch (_) {}
              // Kit: confere o saldo dos itens da composição (qtd do kit x qtd do item)
              if (prod && String(prod.getString('tipo') || '').toLowerCase() === 'kit') {
                const compsKit = $app.findRecordsByFilter(
                  'produtos_kit_itens',
                  "produto_kit_id = '" + pid + "' && ativo = true",
                  '',
                  0,
                  0,
                )
                if (compsKit.length === 0) {
                  porProd['kit_' + pid] = {
                    qtd: Infinity,
                    nome: 'kit ' + prod.getString('codigo') + ' sem composição',
                  }
                  continue
                }
                for (let ck = 0; ck < compsKit.length; ck++) {
                  const cid = compsKit[ck].getString('produto_item_id')
                  let cprod = null
                  try {
                    cprod = $app.findRecordById('produtos', cid)
                  } catch (_) {}
                  if (cprod && cprod.get('controla_estoque') === false) continue
                  if (!porProd[cid]) {
                    porProd[cid] = {
                      qtd: 0,
                      nome: cprod
                        ? (cprod.getString('codigo') + ' ' + cprod.getString('descricao')).trim()
                        : cid,
                    }
                  }
                  porProd[cid].qtd +=
                    (itens[k].getFloat('quantidade') || 0) *
                    (compsKit[ck].getFloat('quantidade') || 1)
                }
                continue
              }
              if (prod && prod.get('controla_estoque') === false) continue
              if (!porProd[pid]) {
                porProd[pid] = {
                  qtd: 0,
                  nome: (
                    (prod ? prod.getString('codigo') + ' ' + prod.getString('descricao') : '') ||
                    itens[k].getString('descricao')
                  ).trim(),
                }
              }
              porProd[pid].qtd += itens[k].getFloat('quantidade') || 0
            }
            const faltas = []
            const pids = Object.keys(porProd)
            for (let k = 0; k < pids.length; k++) {
              let saldo = 0
              try {
                const sds = $app.findRecordsByFilter(
                  'estoque_saldos',
                  "empresa_id = '" + empresaId + "' && produto_id = '" + pids[k] + "'",
                  '',
                  20,
                  0,
                )
                for (let s = 0; s < sds.length; s++) saldo += sds[s].getFloat('quantidade') || 0
              } catch (_) {}
              if (saldo <= 0 || saldo < porProd[pids[k]].qtd) {
                faltas.push(
                  porProd[pids[k]].nome +
                    ' (saldo ' +
                    saldo +
                    ', pedido ' +
                    porProd[pids[k]].qtd +
                    ')',
                )
              }
            }
            falta = faltas.join('; ')
          } catch (eE) {
            falta = 'não foi possível conferir o estoque (' + texto(eE && eE.message, 120) + ')'
          }
          if (falta) {
            registrarPend(
              assinanteId,
              empresaId,
              'faturamento',
              vendaId,
              numero,
              v.getString('pedido_externo_id'),
              canal,
              'Estoque insuficiente: ' + falta,
            )
            problema('Pedido nº ' + numero + ': estoque insuficiente')
            continue
          }

          const rf = chamar(
            '/backend/v1/vendas/finalizar',
            {
              venda_id: vendaId,
              pagamentos: [
                {
                  forma_pagamento_id: cc.getString('forma_pagamento_id'),
                  valor: Math.round((v.getFloat('valor_total') || 0) * 100) / 100,
                },
              ],
            },
            90,
          )
          if (!rf.ok) {
            registrarPend(
              assinanteId,
              empresaId,
              'faturamento',
              vendaId,
              numero,
              v.getString('pedido_externo_id'),
              canal,
              'Não finalizou: ' + rf.msg,
            )
            problema('Pedido nº ' + numero + ' não finalizou: ' + rf.msg)
            continue
          }
          resumo.faturados++
        }

        const partes = []
        if (v.getString('pedido_marketplace'))
          partes.push('Pedido ' + canal + ': ' + v.getString('pedido_marketplace'))
        if (v.getString('envio_marketplace'))
          partes.push('Envio: ' + v.getString('envio_marketplace'))
        if (v.getString('pedido_externo_id'))
          partes.push('Pedido Tray: ' + v.getString('pedido_externo_id'))

        const corpoNfe = {
          venda_id: vendaId,
          presenca_comprador: '2',
          modalidade_frete: Number(cc.getString('modalidade_frete') || '0'),
          tipo_intermediador:
            cc.getString('intermediador_id') === 'proprio' ? 'proprio' : 'terceiro',
          intermediador_id:
            cc.getString('intermediador_id') === 'proprio' ? '' : cc.getString('intermediador_id'),
          informacoes_complementares_extra: partes.join(' - '),
        }
        if (
          cc.getString('identificador_intermediador') &&
          cc.getString('intermediador_id') !== 'proprio'
        ) {
          corpoNfe.identificador_intermediador = cc.getString('identificador_intermediador')
        }
        const rn = chamar('/backend/v1/fiscal/emitir-nfe-venda', corpoNfe, 120)
        const jn = rn.json || {}
        if (jn.status === 'Autorizada' || jn.ja_autorizada) {
          resumo.nfe_autorizadas++
          resolverPend(empresaId, ['faturamento', 'nfe'], vendaId, '')
        } else if (!rn.ok || jn.status === 'Rejeitada' || jn.status === 'Denegada') {
          const pend = jn.pendencias && jn.pendencias.length ? ' ' + jn.pendencias.join(' ') : ''
          const t = 'NF-e não saiu: ' + (jn.message || jn.mensagem || jn.status || rn.msg) + pend
          resolverPend(empresaId, ['faturamento'], vendaId, '')
          registrarPend(
            assinanteId,
            empresaId,
            'nfe',
            vendaId,
            numero,
            v.getString('pedido_externo_id'),
            canal,
            t,
          )
          problema('Pedido nº ' + numero + ': ' + t)
        } else {
          aguardando.push({
            vendaId: vendaId,
            numero: numero,
            canal: canal,
            docId: jn.documento_id || '',
          })
        }
      }

      // Acompanha as NF-e em processamento (até ~60 s)
      for (let t = 0; t < 12 && aguardando.length > 0; t++) {
        sleep(5000)
        for (let k = aguardando.length - 1; k >= 0; k--) {
          const a = aguardando[k]
          const corpo = { venda_id: a.vendaId }
          if (a.docId) corpo.documento_id = a.docId
          const rc = chamar('/backend/v1/fiscal/consultar-situacao-nfe', corpo, 60)
          const js = rc.json || {}
          if (!rc.ok || js.status === 'Processando') continue
          aguardando.splice(k, 1)
          if (js.status === 'Autorizada') {
            resumo.nfe_autorizadas++
            resolverPend(empresaId, ['faturamento', 'nfe'], a.vendaId, '')
          } else {
            const tx = 'NF-e ' + (js.status || '') + ': ' + (js.mensagem_sefaz || js.message || '')
            registrarPend(assinanteId, empresaId, 'nfe', a.vendaId, a.numero, '', a.canal, tx)
            problema('Pedido nº ' + a.numero + ': ' + tx)
          }
        }
      }
      for (let k = 0; k < aguardando.length; k++) {
        problema(
          'Pedido nº ' +
            aguardando[k].numero +
            ': NF-e ainda em processamento (confira no Monitor fiscal).',
        )
      }

      // ================= 3. ENVIAR NOTAS PARA A TRAY =================
      const desde = new Date(brt.getTime() - 15 * 86400000).toISOString().slice(0, 10)
      let autorizadas = []
      try {
        autorizadas = $app.findRecordsByFilter(
          'vendas',
          "empresa_id = '" +
            empresaId +
            "' && origem_externa = 'tray' && ativo = true && status = 'Finalizada' && " +
            "documento_fiscal_status = 'Autorizada' && data_emissao >= '" +
            desde +
            "'",
          '-numero',
          300,
          0,
        )
      } catch (_) {}
      const pendentesNota = []
      for (let i = 0; i < autorizadas.length; i++) {
        let jaFoi = false
        try {
          const logs = $app.findRecordsByFilter(
            'tray_envios_log',
            "empresa_id = '" +
              empresaId +
              "' && tipo = 'nota_fiscal' && sucesso = true && produto_id = '" +
              autorizadas[i].id +
              "'",
            '',
            1,
            0,
          )
          jaFoi = logs && logs.length > 0
        } catch (_) {}
        if (!jaFoi) pendentesNota.push(autorizadas[i])
      }
      for (let i = 0; i < pendentesNota.length; i += 25) {
        const lote = pendentesNota.slice(i, i + 25)
        const ids = lote.map((x) => x.id)
        const rt = chamar(
          '/backend/v1/tray/notas-fiscais',
          {
            empresa_id: empresaId,
            acao: 'enviar',
            venda_ids: ids,
            confirmar: true,
            formato: 'form',
          },
          240,
        )
        if (!rt.ok && !(rt.json && rt.json.resultados)) {
          problema('Envio de notas para a Tray falhou: ' + rt.msg)
          for (let k = 0; k < lote.length; k++) {
            registrarPend(
              assinanteId,
              empresaId,
              'envio_nota',
              lote[k].id,
              lote[k].getInt('numero'),
              lote[k].getString('pedido_externo_id'),
              nomeCanal(lote[k].getString('canal_externo')),
              rt.msg,
            )
          }
          continue
        }
        const resultados = (rt.json && rt.json.resultados) || []
        for (let k = 0; k < resultados.length; k++) {
          const x = resultados[k]
          const naTray =
            x.ok &&
            (x.enviada || !!x.enviada_pelo_trevvo_em || (x.notas_tray && x.notas_tray.length > 0))
          if (naTray) {
            resumo.notas_enviadas_tray++
            resolverPend(empresaId, ['envio_nota'], x.venda_id, '')
          } else if (!x.ok) {
            registrarPend(
              assinanteId,
              empresaId,
              'envio_nota',
              x.venda_id,
              x.numero,
              x.pedido_tray,
              '',
              x.mensagem || 'A Tray não aceitou a nota.',
            )
            problema(
              'Pedido nº ' + x.numero + ': nota não subiu para a Tray: ' + (x.mensagem || ''),
            )
          }
        }
      }
    } catch (eRun) {
      resumo.erro = texto(eRun && eRun.message, 600)
    }

    try {
      exec.set('terminado_em', agoraIso())
      exec.set('status', resumo.erro ? 'erro' : resumo.problemas.length ? 'com_pendencias' : 'ok')
      exec.set('resumo', JSON.stringify(resumo).slice(0, 19000))
      $app.save(exec)
    } catch (eS) {
      console.warn('[tray_automacao] resumo não gravado:', eS && eS.message)
    }
  }
})
