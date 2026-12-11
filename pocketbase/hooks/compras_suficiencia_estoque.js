// @ts-check
/// <reference path="../types.d.ts" />
// [recarga 2026-12-11 — filtros por assinante (produtos/fornecedores) na Suficiência de Estoque]

/**
 * Compras > Suficiência de Estoque
 *
 * Rota 1: POST /backend/v1/compras/suficiencia-estoque
 *   Para cada produto: vendido no período, média por dia, estoque atual, em pedido,
 *   dias de suficiência (estoque / média) e sugestão de compra.
 *   Também detecta, de forma determinística (sem IA):
 *     - venda atípica: um pedido muito acima dos outros, ou um cliente identificado
 *       que concentra mais da metade das vendas do produto;
 *     - queda ou parada de vendas: média da 2ª metade do período bem abaixo da 1ª;
 *     - ruptura: dias em que o produto ficou sem estoque (não entram na média).
 *   Body: { filtros: ObjetoFiltrosRelatorio (empresas_ids, periodo, grupos_ids,
 *           categorias_ids, marcas_ids, fornecedores_produto_ids),
 *           dias_cobertura?: number (padrão 30), prazo_entrega?: number (padrão 7) }
 *
 * Rota 2: POST /backend/v1/compras/suficiencia-estoque/agente
 *   Manda o resumo dos produtos com alguma situação acima ao agente nativo
 *   "analista-de-compras" (painel Skip Cloud > Agentes) e devolve, por produto,
 *   a quantidade sugerida e o porquê. A IA só opina: o comprador aceita ou não.
 */

routerAdd('POST', '/backend/v1/compras/suficiencia-estoque', (c) => {
  const authRecord = c.auth || c.get('authRecord')
  if (!authRecord) {
    return c.json(401, { sucesso: false, message: 'Autenticação necessária.' })
  }

  const body = c.requestInfo().body || {}
  const f = body.filtros && typeof body.filtros === 'object' ? body.filtros : body

  // Normalização de empresas
  const empresasIds = Array.isArray(f.empresas_ids)
    ? f.empresas_ids.map((x) => String(x).trim()).filter(Boolean)
    : []

  if (empresasIds.length === 0) {
    return c.json(400, {
      sucesso: false,
      message: 'Selecione ao menos uma empresa para a consulta.',
    })
  }

  // Conferência de permissões multiempresa
  const userId = authRecord.id
  let isAdmin = false
  let callerUser = null

  try {
    const uRecs = $app.findRecordsByFilter(
      'usuarios',
      "auth_user_id = '" + userId + "' || id = '" + userId + "'",
      '',
      1,
      0,
    )
    if (uRecs.length > 0) callerUser = uRecs[0]

    if (callerUser && callerUser.getBool('ativo')) {
      const perfilRec = $app.findRecordById('perfis_acesso', callerUser.getString('perfil_id'))
      if (perfilRec && perfilRec.getBool('ativo')) {
        if (perfilRec.getBool('administrador')) {
          isAdmin = true
        } else {
          // Checar permissão compras
          const perms = $app.findRecordsByFilter(
            'permissoes',
            "perfil_id = '" + perfilRec.id + "' && modulo = 'compras'",
            '',
            1,
            0,
          )
          if (perms.length > 0 && perms[0].getBool('pode_ver')) {
            // tem permissão compras
          } else {
            return c.json(403, {
              sucesso: false,
              message: 'Acesso negado: módulo Compras é obrigatório para este relatório.',
            })
          }
        }
      }
    }
  } catch (_) {}

  // Helpers locais de tenancy (definidos DENTRO do callback — no JSVM do PocketBase
  // declarações no escopo do arquivo/require() não são visíveis dentro dos callbacks)
  function eMasterLocal(auth) {
    if (!auth) return false
    try {
      const userRec = $app.findRecordById('_pb_users_auth_', auth.id)
      return !!(userRec && userRec.getString('tipo') === 'master')
    } catch (_) {
      return false
    }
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

  function obterEmpresasUsuarioLocal(authRec) {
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
      if (uRecs && uRecs.length > 0) {
        usuarioRec = uRecs[0]
      }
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
        if (uRecs && uRecs.length > 0) {
          usuarioRec = uRecs[0]
        }
      } catch (_) {}
    }

    if (!usuarioRec) return []

    let assinanteId = usuarioRec.getString('assinante_id')
    if (!assinanteId) return []

    // Master em modo de suporte usa o assinante impersonado
    const ehMasterUser = eMasterLocal(authRec)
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

    // Se for admin do assinante OU for Master, vê todas as empresas ativas do assinante
    if (isAdmin || ehMasterUser) {
      try {
        return $app.findRecordsByFilter(
          'empresas',
          "assinante_id = '" + assinanteId + "' && ativo = true",
          'codigo',
          500,
          0,
        )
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

  function exigirEmpresaDoUsuarioLocal(authRec, empId) {
    if (!empId) throw new BadRequestError('ID da empresa é obrigatório.')
    const permitidas = obterEmpresasUsuarioLocal(authRec)
    const achou = permitidas.find((e) => e.id === empId)
    if (!achou)
      throw new ForbiddenError('Acesso negado à empresa especificada para este usuário/assinante.')
    return achou
  }

  try {
    for (let j = 0; j < empresasIds.length; j++) {
      exigirEmpresaDoUsuarioLocal(authRecord, empresasIds[j])
    }
  } catch (errEmp) {
    console.error('suficiencia-estoque: erro ao validar empresas do usuário:', errEmp)
    return c.json(403, {
      sucesso: false,
      message:
        errEmp && errEmp.message
          ? errEmp.message
          : 'Acesso negado: você não tem permissão para consultar as empresas selecionadas.',
    })
  }

  // Helper para extrair data ISO (YYYY-MM-DD) no fuso de Brasília
  function extrairDataBrasilia(dataStr) {
    if (!dataStr) return null
    const raw = String(dataStr).trim()
    if (!raw) return null
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return raw
    }
    const d = new Date(raw)
    if (!d || isNaN(d.getTime())) return null
    const utcMillis = d.getTime() + d.getTimezoneOffset() * 60000
    const spOffsetMillis = -3 * 60 * 60000
    const spDate = new Date(utcMillis + spOffsetMillis)

    const ano = spDate.getFullYear()
    const m = spDate.getMonth() + 1
    const dia = spDate.getDate()
    const mesStr = m < 10 ? '0' + m : String(m)
    const diaStr = dia < 10 ? '0' + dia : String(dia)
    return ano + '-' + mesStr + '-' + diaStr
  }

  function subtrairDias(dateIsoStr, numDias) {
    const dt = new Date(dateIsoStr + 'T12:00:00Z')
    dt.setUTCDate(dt.getUTCDate() - numDias)
    const y = dt.getUTCFullYear()
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
    const d = String(dt.getUTCDate()).padStart(2, '0')
    return y + '-' + m + '-' + d
  }

  function round2(valor) {
    const num = typeof valor === 'number' ? valor : parseFloat(String(valor || 0))
    if (isNaN(num)) return 0
    return Math.round(num * 100) / 100
  }

  function round4(valor) {
    const num = typeof valor === 'number' ? valor : parseFloat(String(valor || 0))
    if (isNaN(num)) return 0
    return Math.round(num * 10000) / 10000
  }

  // Converte 'YYYY-MM-DD HH:MM:SS(.sss)Z' (UTC do banco) para o dia em Brasília.
  function diaBrasilia(dataStr) {
    if (!dataStr) return ''
    let s = String(dataStr).trim().replace(' ', 'T')
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
    if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) s = s + 'Z'
    const d = new Date(s)
    if (isNaN(d.getTime())) return String(dataStr).slice(0, 10)
    return new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10)
  }

  function somarDias(dateIsoStr, numDias) {
    const dt = new Date(dateIsoStr + 'T12:00:00Z')
    dt.setUTCDate(dt.getUTCDate() + numDias)
    return dt.toISOString().slice(0, 10)
  }

  // Início do dia de Brasília em UTC (formato do banco)
  function inicioDiaUtc(diaIso) {
    return diaIso + ' 03:00:00'
  }

  function mediana(lista) {
    if (!lista || lista.length === 0) return 0
    const ord = lista.slice().sort((a, b) => a - b)
    const meio = Math.floor(ord.length / 2)
    return ord.length % 2 ? ord[meio] : (ord[meio - 1] + ord[meio]) / 2
  }

  function ehClienteGenerico(nome) {
    const n = String(nome || '').toLowerCase()
    return !n || n.indexOf('consumidor') >= 0 || n.indexOf('nao identificado') >= 0
  }

  const hojeIso = diaBrasilia(new Date().toISOString())

  // ---------- Parâmetros ----------
  const periodo = f.periodo && typeof f.periodo === 'object' ? f.periodo : {}
  let dataFim = String(periodo.dataFim || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataFim)) dataFim = hojeIso
  let dataIni = String(periodo.dataInicio || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataIni)) dataIni = somarDias(dataFim, -29)
  if (dataIni > dataFim) {
    return c.json(400, { sucesso: false, message: 'A data inicial é maior que a data final.' })
  }
  const diasPeriodo =
    Math.round(
      (new Date(dataFim + 'T12:00:00Z').getTime() - new Date(dataIni + 'T12:00:00Z').getTime()) /
        86400000,
    ) + 1
  if (diasPeriodo > 366) {
    return c.json(400, {
      sucesso: false,
      message: 'O período solicitado excede o limite máximo permitido de 366 dias.',
    })
  }

  let diasCobertura = parseInt(String(body.dias_cobertura || 30), 10)
  if (isNaN(diasCobertura) || diasCobertura <= 0) diasCobertura = 30
  if (diasCobertura > 365) diasCobertura = 365
  let prazoEntrega = parseInt(String(body.prazo_entrega === 0 ? 0 : body.prazo_entrega || 7), 10)
  if (isNaN(prazoEntrega) || prazoEntrega < 0) prazoEntrega = 7
  if (prazoEntrega > 180) prazoEntrega = 180
  const diasAlvo = diasCobertura + prazoEntrega

  const inicioUtc = inicioDiaUtc(dataIni)
  const fimUtc = inicioDiaUtc(somarDias(dataFim, 1))
  const diaMeio = somarDias(dataIni, Math.floor(diasPeriodo / 2)) // 1º dia da 2ª metade

  const gruposIds = Array.isArray(f.grupos_ids) ? f.grupos_ids.map(String).filter(Boolean) : []
  const categoriasIds = Array.isArray(f.categorias_ids)
    ? f.categorias_ids.map(String).filter(Boolean)
    : []
  const marcasIds = Array.isArray(f.marcas_ids) ? f.marcas_ids.map(String).filter(Boolean) : []
  const fornecedoresIds = Array.isArray(f.fornecedores_produto_ids)
    ? f.fornecedores_produto_ids.map(String).filter(Boolean)
    : []
  const produtosFiltroIds = Array.isArray(f.produtos_ids)
    ? f.produtos_ids.map(String).filter(Boolean)
    : []

  // Assinante das empresas consultadas (todas já validadas acima como do mesmo assinante).
  // Produtos e fornecedores são cadastros por assinante: sem este filtro, itens de outros
  // assinantes com estoque mínimo entrariam na lista.
  let assinanteConsulta = ''
  try {
    const empRef = $app.findRecordById('empresas', empresasIds[0])
    assinanteConsulta = empRef ? empRef.getString('assinante_id') : ''
  } catch (_) {}
  const filtroAssinante = assinanteConsulta ? " && assinante_id = '" + assinanteConsulta + "'" : ''

  // ---------- Cadastros auxiliares ----------
  const nomesPorId = (colecao, campo, limite) => {
    const mapa = new Map()
    try {
      const recs = $app.findRecordsByFilter(colecao, 'ativo = true', '', limite, 0)
      for (let i = 0; i < recs.length; i++) mapa.set(recs[i].id, recs[i].getString(campo))
    } catch (_) {}
    return mapa
  }
  const mapaGrupos = nomesPorId('grupos', 'nome', 1000)
  const mapaCategorias = nomesPorId('categorias', 'nome', 2000)
  const mapaMarcas = nomesPorId('marcas', 'nome', 1000)
  const mapaUnidades = nomesPorId('unidades_medida', 'sigla', 500)
  const mapaFornecedores = new Map()
  try {
    const fnRecs = $app.findRecordsByFilter(
      'fornecedores',
      'ativo = true' + filtroAssinante,
      '',
      5000,
      0,
    )
    for (let i = 0; i < fnRecs.length; i++) {
      const fn = fnRecs[i]
      mapaFornecedores.set(
        fn.id,
        fn.getString('nome_fantasia') || fn.getString('razao_social') || 'Fornecedor',
      )
    }
  } catch (_) {}

  // ---------- Produtos elegíveis ----------
  const produtos = new Map()
  try {
    const recs = $app.findRecordsByFilter(
      'produtos',
      'ativo = true && controla_estoque = true' + filtroAssinante,
      'descricao',
      15000,
      0,
    )
    for (let i = 0; i < recs.length; i++) {
      const pr = recs[i]
      const grupoId = pr.getString('grupo_id')
      const categoriaId = pr.getString('categoria_id')
      const marcaId = pr.getString('marca_id')
      const fornId = pr.getString('fornecedor_principal_id') || pr.getString('fornecedor_padrao_id')
      if (produtosFiltroIds.length && produtosFiltroIds.indexOf(pr.id) < 0) continue
      if (gruposIds.length && gruposIds.indexOf(grupoId) < 0) continue
      if (categoriasIds.length && categoriasIds.indexOf(categoriaId) < 0) continue
      if (marcasIds.length && marcasIds.indexOf(marcaId) < 0) continue
      if (fornecedoresIds.length && fornecedoresIds.indexOf(fornId) < 0) continue
      produtos.set(pr.id, {
        produto_id: pr.id,
        codigo: pr.getInt('codigo') || 0,
        descricao: pr.getString('descricao') || '',
        unidade_sigla: mapaUnidades.get(pr.getString('unidade_id')) || 'UN',
        grupo_nome: mapaGrupos.get(grupoId) || '',
        categoria_nome: mapaCategorias.get(categoriaId) || '',
        marca_nome: mapaMarcas.get(marcaId) || '',
        fornecedor_id: fornId || '',
        fornecedor_nome: fornId ? mapaFornecedores.get(fornId) || 'Fornecedor' : '',
        estoque_minimo: pr.getFloat('estoque_minimo') || 0,
        custo_cadastro: pr.getFloat('preco_custo') || 0,
      })
    }
  } catch (errProd) {
    return c.json(500, {
      sucesso: false,
      message: 'Erro ao carregar os produtos: ' + (errProd && errProd.message),
    })
  }

  // ---------- Estoque atual e custo médio ----------
  const saldoAtual = new Map() // produto -> { qtd, valor }
  for (let e = 0; e < empresasIds.length; e++) {
    try {
      const recs = $app.findRecordsByFilter(
        'estoque_saldos',
        "empresa_id = '" + empresasIds[e] + "' && ativo = true",
        '',
        15000,
        0,
      )
      for (let i = 0; i < recs.length; i++) {
        const s = recs[i]
        const pId = s.getString('produto_id')
        if (!produtos.has(pId)) continue
        const qtd = s.getFloat('quantidade') || 0
        const cm = s.getFloat('custo_medio') || 0
        const atual = saldoAtual.get(pId) || { qtd: 0, valor: 0 }
        atual.qtd += qtd
        atual.valor += qtd > 0 ? qtd * cm : 0
        saldoAtual.set(pId, atual)
      }
    } catch (_) {}
  }

  // ---------- Pedidos de compra em aberto ----------
  const emPedido = new Map()
  for (let e = 0; e < empresasIds.length; e++) {
    try {
      const peds = $app.findRecordsByFilter(
        'pedidos_compra',
        "empresa_id = '" +
          empresasIds[e] +
          "' && ativo = true && status != 'Recebido' && status != 'Cancelado'",
        '',
        5000,
        0,
      )
      for (let p = 0; p < peds.length; p++) {
        try {
          const itens = $app.findRecordsByFilter(
            'pedidos_compra_itens',
            "pedido_id = '" + peds[p].id + "' && ativo = true",
            '',
            500,
            0,
          )
          for (let i = 0; i < itens.length; i++) {
            const pId = itens[i].getString('produto_id')
            if (!produtos.has(pId)) continue
            const pend = Math.max(
              0,
              (itens[i].getFloat('quantidade') || 0) -
                (itens[i].getFloat('quantidade_recebida') || 0),
            )
            emPedido.set(pId, (emPedido.get(pId) || 0) + pend)
          }
        } catch (_) {}
      }
    } catch (_) {}
  }

  // ---------- Saldo no início do período (por empresa) ----------
  // chave produto|empresa -> saldo
  const saldoInicio = new Map()
  for (let e = 0; e < empresasIds.length; e++) {
    try {
      const movs = $app.findRecordsByFilter(
        'estoque_movimentos',
        "empresa_id = '" +
          empresasIds[e] +
          "' && ativo = true && estornado = false && data_movimento < '" +
          inicioUtc +
          "'",
        'data_movimento,created',
        50000,
        0,
      )
      for (let i = 0; i < movs.length; i++) {
        const pId = movs[i].getString('produto_id')
        if (!produtos.has(pId)) continue
        saldoInicio.set(pId + '|' + empresasIds[e], movs[i].getFloat('saldo_posterior') || 0)
      }
    } catch (_) {}
  }

  // ---------- Movimentos do período ----------
  // vendas por produto: [{ venda_id, dia, qtd }], devoluções por produto, saldo diário
  const vendasPorProduto = new Map()
  const devolucoesPorProduto = new Map()
  const saldoFimDia = new Map() // produto|empresa -> Map(dia -> saldo_posterior do último mov do dia)
  const vendaIds = new Set()
  for (let e = 0; e < empresasIds.length; e++) {
    const empId = empresasIds[e]
    try {
      const movs = $app.findRecordsByFilter(
        'estoque_movimentos',
        "empresa_id = '" +
          empId +
          "' && ativo = true && estornado = false && data_movimento >= '" +
          inicioUtc +
          "' && data_movimento < '" +
          fimUtc +
          "'",
        'data_movimento,created',
        50000,
        0,
      )
      for (let i = 0; i < movs.length; i++) {
        const mv = movs[i]
        const pId = mv.getString('produto_id')
        if (!produtos.has(pId)) continue
        const dia = diaBrasilia(mv.getString('data_movimento'))
        const chave = pId + '|' + empId
        let porDia = saldoFimDia.get(chave)
        if (!porDia) {
          porDia = new Map()
          saldoFimDia.set(chave, porDia)
        }
        porDia.set(dia, mv.getFloat('saldo_posterior') || 0)

        const origem = mv.getString('origem')
        const qtd = Math.abs(mv.getFloat('quantidade') || 0)
        if (origem === 'VENDA') {
          const vId = mv.getString('documento_id')
          if (vId) vendaIds.add(vId)
          const lista = vendasPorProduto.get(pId) || []
          lista.push({ venda_id: vId, dia: dia, qtd: qtd })
          vendasPorProduto.set(pId, lista)
        } else if (origem === 'DEVOLUCAO_VENDA') {
          devolucoesPorProduto.set(pId, (devolucoesPorProduto.get(pId) || 0) + qtd)
        }
      }
    } catch (_) {}
  }

  // ---------- Dados das vendas (cliente e canal) ----------
  const infoVenda = new Map()
  const idsLista = Array.from(vendaIds)
  for (let i = 0; i < idsLista.length; i += 50) {
    const lote = idsLista.slice(i, i + 50)
    try {
      const recs = $app.findRecordsByFilter(
        'vendas',
        lote.map((id) => "id = '" + String(id).replace(/'/g, '') + "'").join(' || '),
        '',
        50,
        0,
      )
      for (let r = 0; r < recs.length; r++) {
        const v = recs[r]
        infoVenda.set(v.id, {
          numero: v.getInt('numero') || 0,
          cliente_id: v.getString('cliente_id'),
          cliente_nome: v.getString('cliente_nome'),
          canal: v.getString('canal_externo') || v.getString('origem_externa') || '',
        })
      }
    } catch (_) {}
  }

  // ---------- Métricas por produto ----------
  const dias = []
  for (let d = 0; d < diasPeriodo; d++) dias.push(somarDias(dataIni, d))

  const resultado = []
  produtos.forEach((prod, pId) => {
    const vendasLista = vendasPorProduto.get(pId) || []
    const saldo = saldoAtual.get(pId) || { qtd: 0, valor: 0 }
    const pedido = emPedido.get(pId) || 0
    if (vendasLista.length === 0 && pedido === 0) {
      // Sem venda no período: só aparece se estiver abaixo do mínimo
      if (!(prod.estoque_minimo > 0 && saldo.qtd < prod.estoque_minimo)) return
    }

    // Quantidade por venda (um pedido pode gerar mais de um movimento)
    const porVenda = new Map()
    for (let i = 0; i < vendasLista.length; i++) {
      const v = vendasLista[i]
      const chave = v.venda_id || 'mov' + i
      const atual = porVenda.get(chave) || { venda_id: v.venda_id, dia: v.dia, qtd: 0 }
      atual.qtd += v.qtd
      porVenda.set(chave, atual)
    }
    const vendas = Array.from(porVenda.values())
    const totalBruto = vendas.reduce((a, v) => a + v.qtd, 0)
    const devolvido = devolucoesPorProduto.get(pId) || 0
    const vendido = Math.max(0, totalBruto - devolvido)

    // Saldo no fim de cada dia (soma das empresas) -> dias sem estoque
    const semEstoque = new Set()
    const saldoDia = new Map()
    for (let e = 0; e < empresasIds.length; e++) {
      const chave = pId + '|' + empresasIds[e]
      let corrente = saldoInicio.get(chave) || 0
      const porDia = saldoFimDia.get(chave)
      for (let d = 0; d < dias.length; d++) {
        const abertura = corrente
        if (porDia && porDia.has(dias[d])) corrente = porDia.get(dias[d])
        const atual = saldoDia.get(dias[d]) || { abertura: 0, fechamento: 0 }
        atual.abertura += abertura
        atual.fechamento += corrente
        saldoDia.set(dias[d], atual)
      }
    }
    const vendeuNoDia = new Set(vendas.map((v) => v.dia))
    saldoDia.forEach((s, dia) => {
      if (s.abertura <= 0 && s.fechamento <= 0 && !vendeuNoDia.has(dia)) semEstoque.add(dia)
    })
    const diasSemEstoque = semEstoque.size
    const diasComEstoque = Math.max(1, diasPeriodo - diasSemEstoque)

    // Venda atípica 1: um pedido muito acima dos demais
    const atipicas = []
    const idsAtipicos = new Set()
    if (vendas.length >= 2) {
      for (let i = 0; i < vendas.length; i++) {
        const outros = vendas.filter((_, j) => j !== i).map((v) => v.qtd)
        const med = mediana(outros)
        const v = vendas[i]
        if (v.qtd >= Math.max(5, med * 4) && v.qtd >= totalBruto * 0.3) {
          idsAtipicos.add(v.venda_id || 'x' + i)
          const info = infoVenda.get(v.venda_id) || {}
          atipicas.push({
            tipo: 'pedido',
            venda_numero: info.numero || 0,
            dia: v.dia,
            quantidade: v.qtd,
            cliente: info.cliente_nome || '',
            canal: info.canal || '',
            mediana_outros: Math.round(med * 100) / 100,
          })
        }
      }
    }

    // Venda atípica 2: um cliente identificado concentra mais da metade
    const porCliente = new Map()
    for (let i = 0; i < vendas.length; i++) {
      const info = infoVenda.get(vendas[i].venda_id)
      if (!info || !info.cliente_id || ehClienteGenerico(info.cliente_nome)) continue
      const atual = porCliente.get(info.cliente_id) || {
        nome: info.cliente_nome,
        qtd: 0,
        vendas: [],
      }
      atual.qtd += vendas[i].qtd
      atual.vendas.push(vendas[i].venda_id)
      porCliente.set(info.cliente_id, atual)
    }
    let concentracao = null
    porCliente.forEach((cl) => {
      if (
        vendas.length >= 4 &&
        cl.qtd >= 5 &&
        cl.qtd >= totalBruto * 0.5 &&
        (!concentracao || cl.qtd > concentracao.quantidade)
      ) {
        concentracao = {
          cliente: cl.nome,
          quantidade: cl.qtd,
          percentual: Math.round((cl.qtd / totalBruto) * 100),
          vendas: cl.vendas,
        }
      }
    })
    if (concentracao) {
      for (let i = 0; i < concentracao.vendas.length; i++) idsAtipicos.add(concentracao.vendas[i])
    }

    const qtdAtipica = vendas
      .filter((v, i) => idsAtipicos.has(v.venda_id || 'x' + i))
      .reduce((a, v) => a + v.qtd, 0)
    const vendidoRecorrente = Math.max(0, vendido - qtdAtipica)

    // Queda / parada: compara a média por dia com estoque das duas metades
    let qtd1 = 0
    let qtd2 = 0
    vendas.forEach((v, i) => {
      if (idsAtipicos.has(v.venda_id || 'x' + i)) return
      if (v.dia < diaMeio) qtd1 += v.qtd
      else qtd2 += v.qtd
    })
    let diasEst1 = 0
    let diasEst2 = 0
    for (let d = 0; d < dias.length; d++) {
      if (semEstoque.has(dias[d])) continue
      if (dias[d] < diaMeio) diasEst1++
      else diasEst2++
    }
    const media1 = diasEst1 > 0 ? qtd1 / diasEst1 : 0
    const media2 = diasEst2 > 0 ? qtd2 / diasEst2 : 0
    let tendencia = 'estavel'
    if (diasPeriodo >= 14 && diasEst1 >= 5 && diasEst2 >= 5 && media1 > 0) {
      if (qtd2 === 0 && diasEst2 >= 7) tendencia = 'parada'
      else if (media2 <= media1 * 0.5) tendencia = 'queda'
      else if (media2 >= media1 * 1.8 && qtd2 >= 5) tendencia = 'alta'
    }

    // Última venda
    let ultimaVenda = ''
    for (let i = 0; i < vendas.length; i++)
      if (vendas[i].dia > ultimaVenda) ultimaVenda = vendas[i].dia

    // Médias e suficiência
    const mediaPeriodo = vendido / diasPeriodo
    let mediaAjustada = vendidoRecorrente / diasComEstoque
    if (tendencia === 'queda' || tendencia === 'parada') mediaAjustada = media2
    const suficiencia = mediaPeriodo > 0 ? saldo.qtd / mediaPeriodo : null

    const custo =
      saldo.qtd > 0 && saldo.valor > 0 ? saldo.valor / saldo.qtd : prod.custo_cadastro || 0
    const calc = (media) => Math.max(0, Math.ceil(media * diasAlvo - saldo.qtd - pedido - 1e-9))
    let sugestaoSimples = calc(mediaPeriodo)
    let sugestaoSistema = calc(mediaAjustada)
    // Abaixo do mínimo sem giro: repõe até o mínimo
    if (prod.estoque_minimo > 0 && saldo.qtd + pedido < prod.estoque_minimo) {
      const falta = Math.ceil(prod.estoque_minimo - saldo.qtd - pedido)
      if (sugestaoSimples < falta) sugestaoSimples = falta
      if (sugestaoSistema < falta) sugestaoSistema = falta
    }

    // Motivos (texto em português, mostrado no "por quê?")
    const motivos = []
    for (let i = 0; i < atipicas.length; i++) {
      const a = atipicas[i]
      motivos.push(
        'Venda atípica: ' +
          a.quantidade +
          ' un. em um único pedido' +
          (a.venda_numero ? ' (venda ' + a.venda_numero + ')' : '') +
          (a.cliente ? ' para ' + a.cliente : '') +
          ' em ' +
          a.dia.split('-').reverse().join('/') +
          ', enquanto os outros pedidos ficaram em torno de ' +
          a.mediana_outros +
          ' un. Não entrou na média.',
      )
    }
    if (concentracao) {
      motivos.push(
        'O cliente ' +
          concentracao.cliente +
          ' comprou ' +
          concentracao.quantidade +
          ' un. (' +
          concentracao.percentual +
          '% do período). Essas compras não entraram na média.',
      )
    }
    if (tendencia === 'queda') {
      motivos.push(
        'Queda nas vendas: média de ' +
          round2(media1) +
          '/dia na 1ª metade do período e ' +
          round2(media2) +
          '/dia na 2ª metade, mesmo com estoque. A sugestão usa a média recente.',
      )
    } else if (tendencia === 'parada') {
      motivos.push(
        'Vendas paradas: vendeu ' +
          round2(media1) +
          '/dia na 1ª metade e nada na 2ª metade, mesmo com estoque. Verifique o anúncio antes de comprar.',
      )
    }
    if (diasSemEstoque >= 3) {
      motivos.push(
        'Ficou ' +
          diasSemEstoque +
          ' dias sem estoque no período. Esses dias não entraram na média, porque a falta de venda foi por falta de produto.',
      )
    }

    resultado.push({
      produto_id: pId,
      codigo: prod.codigo,
      descricao: prod.descricao,
      unidade_sigla: prod.unidade_sigla,
      grupo_nome: prod.grupo_nome,
      categoria_nome: prod.categoria_nome,
      marca_nome: prod.marca_nome,
      fornecedor_id: prod.fornecedor_id,
      fornecedor_nome: prod.fornecedor_nome,
      estoque_minimo: prod.estoque_minimo,
      vendido: round2(vendido),
      devolvido: round2(devolvido),
      qtd_vendas: vendas.length,
      media_dia: round4(mediaPeriodo),
      estoque_atual: round2(saldo.qtd),
      em_pedido: round2(pedido),
      suficiencia_dias: suficiencia === null ? null : Math.round(suficiencia),
      dias_sem_estoque: diasSemEstoque,
      dias_com_estoque: diasComEstoque,
      ultima_venda: ultimaVenda,
      vendido_recorrente: round2(vendidoRecorrente),
      media_ajustada: round4(mediaAjustada),
      media_primeira_metade: round4(media1),
      media_segunda_metade: round4(media2),
      tendencia: tendencia,
      vendas_atipicas: atipicas,
      concentracao_cliente: concentracao
        ? {
            cliente: concentracao.cliente,
            quantidade: concentracao.quantidade,
            percentual: concentracao.percentual,
          }
        : null,
      sugestao_simples: sugestaoSimples,
      sugestao_sistema: sugestaoSistema,
      ajustada: motivos.length > 0 && sugestaoSistema !== sugestaoSimples,
      precisa_analise: motivos.length > 0,
      motivos: motivos,
      custo_unitario: round4(custo),
    })
  })

  // Menor suficiência primeiro; sem giro no fim
  resultado.sort((a, b) => {
    const sa = a.suficiencia_dias === null ? 999999 : a.suficiencia_dias
    const sb = b.suficiencia_dias === null ? 999999 : b.suficiencia_dias
    if (sa !== sb) return sa - sb
    return b.vendido - a.vendido
  })

  return c.json(200, {
    sucesso: true,
    parametros: {
      data_inicio: dataIni,
      data_fim: dataFim,
      dias_periodo: diasPeriodo,
      dias_cobertura: diasCobertura,
      prazo_entrega: prazoEntrega,
    },
    produtos: resultado,
  })
})

routerAdd('POST', '/backend/v1/compras/suficiencia-estoque/agente', (c) => {
  const authRecord = c.auth || c.get('authRecord')
  if (!authRecord) return c.json(401, { sucesso: false, message: 'Autenticação necessária.' })

  // Só quem vê Compras (ou administrador) usa o agente
  let autorizado = false
  try {
    const uRecs = $app.findRecordsByFilter(
      'usuarios',
      "auth_user_id = '" + authRecord.id + "' || id = '" + authRecord.id + "'",
      '',
      1,
      0,
    )
    if (uRecs.length > 0 && uRecs[0].getBool('ativo')) {
      const perfil = $app.findRecordById('perfis_acesso', uRecs[0].getString('perfil_id'))
      if (perfil && perfil.getBool('ativo')) {
        if (perfil.getBool('administrador')) autorizado = true
        else {
          const perms = $app.findRecordsByFilter(
            'permissoes',
            "perfil_id = '" + perfil.id + "' && modulo = 'compras'",
            '',
            1,
            0,
          )
          autorizado = perms.length > 0 && perms[0].getBool('pode_ver')
        }
      }
    }
  } catch (_) {}
  if (!autorizado) {
    try {
      const u = $app.findRecordById('_pb_users_auth_', authRecord.id)
      autorizado = !!(u && u.getString('tipo') === 'master')
    } catch (_) {}
  }
  if (!autorizado) {
    return c.json(403, { sucesso: false, message: 'Acesso negado: módulo Compras é obrigatório.' })
  }

  const body = c.requestInfo().body || {}
  const params = body.parametros && typeof body.parametros === 'object' ? body.parametros : {}
  const lista = Array.isArray(body.produtos) ? body.produtos.slice(0, 30) : []
  if (lista.length === 0) {
    return c.json(400, { sucesso: false, message: 'Nenhum produto para analisar.' })
  }

  const num = (v) => {
    const n = Number(v)
    return isFinite(n) ? Math.round(n * 100) / 100 : 0
  }
  const txt = (v, max) =>
    String(v === undefined || v === null ? '' : v)
      .replace(/[\r\n]+/g, ' ')
      .slice(0, max)

  // Resumo compacto, só números e textos curtos
  const produtosResumo = []
  const limites = new Map()
  for (let i = 0; i < lista.length; i++) {
    const p = lista[i] || {}
    const id = txt(p.produto_id, 40)
    if (!id) continue
    const atipicas = Array.isArray(p.vendas_atipicas) ? p.vendas_atipicas.slice(0, 5) : []
    produtosResumo.push({
      produto_id: id,
      produto: txt(p.descricao, 120),
      estoque_atual: num(p.estoque_atual),
      em_pedido: num(p.em_pedido),
      vendido_periodo: num(p.vendido),
      pedidos_de_venda: num(p.qtd_vendas),
      media_dia_periodo: num(p.media_dia),
      vendido_sem_atipicas: num(p.vendido_recorrente),
      media_ajustada: num(p.media_ajustada),
      media_dia_primeira_metade: num(p.media_primeira_metade),
      media_dia_segunda_metade: num(p.media_segunda_metade),
      tendencia: txt(p.tendencia, 10),
      dias_sem_estoque: num(p.dias_sem_estoque),
      ultima_venda: txt(p.ultima_venda, 10),
      vendas_atipicas: atipicas.map((a) => ({
        quantidade: num(a && a.quantidade),
        dia: txt(a && a.dia, 10),
        cliente: txt(a && a.cliente, 60),
        canal: txt(a && a.canal, 30),
        mediana_outros_pedidos: num(a && a.mediana_outros),
      })),
      concentracao_cliente: p.concentracao_cliente
        ? {
            cliente: txt(p.concentracao_cliente.cliente, 60),
            quantidade: num(p.concentracao_cliente.quantidade),
            percentual: num(p.concentracao_cliente.percentual),
          }
        : null,
      sugestao_calculo_simples: num(p.sugestao_simples),
      sugestao_sistema: num(p.sugestao_sistema),
    })
    // Teto de segurança: o dobro da maior sugestão calculada, mais folga
    limites.set(
      id,
      Math.max(10, Math.ceil(Math.max(num(p.sugestao_simples), num(p.sugestao_sistema)) * 2) + 5),
    )
  }

  const mensagem = [
    'Analise a reposição de estoque destes produtos e devolva a quantidade a comprar de cada um.',
    'Período analisado: ' +
      txt(params.data_inicio, 10) +
      ' a ' +
      txt(params.data_fim, 10) +
      ' (' +
      num(params.dias_periodo) +
      ' dias). Estoque desejado: ' +
      num(params.dias_cobertura) +
      ' dias. Prazo de entrega do fornecedor: ' +
      num(params.prazo_entrega) +
      ' dias.',
    'A compra deve cobrir (dias de estoque desejado + prazo de entrega) x média diária que você considerar representativa, menos estoque atual e menos o que já está em pedido. Nunca negativo.',
    'Regras: (1) venda atípica (um pedido muito acima dos outros, ou um cliente que concentra a maior parte) não representa venda constante, desconsidere ou reduza o peso dela; (2) se a venda caiu ou parou na 2ª metade do período mesmo com estoque, use o desempenho recente e não o total do período; (3) dias sem estoque não indicam falta de procura; (4) seja conservador quando os dados forem poucos.',
    'Responda SOMENTE com JSON válido, sem texto fora dele, no formato:',
    '{"sugestoes":[{"produto_id":"...","quantidade":0,"interpretou":true,"explicacao":"até 300 caracteres em português, citando os números usados"}]}',
    '"interpretou" é true quando sua quantidade se afastou do cálculo simples por causa de uma dessas regras.',
    'PRODUTOS:',
    JSON.stringify(produtosResumo),
  ].join('\n')

  let conteudo = ''
  try {
    const resultado = $ai.agent('analista-de-compras').chat({
      user_id: authRecord.id,
      conversation_id: null,
      message: mensagem,
    })
    conteudo = String((resultado && resultado.content) || '')
  } catch (err) {
    let tipo = typeof err
    if (err && err.constructor && err.constructor.name) tipo = String(err.constructor.name)
    console.error('suficiencia-estoque/agente: falha ao consultar o agente (' + tipo + ')')
    return c.json(502, {
      sucesso: false,
      message:
        'Não foi possível falar com o agente analista-de-compras. Confira se ele existe em Skip Cloud > Agentes.',
    })
  }

  // Extrai o JSON da resposta
  let dados = null
  try {
    const ini = conteudo.indexOf('{')
    const fim = conteudo.lastIndexOf('}')
    if (ini >= 0 && fim > ini) dados = JSON.parse(conteudo.slice(ini, fim + 1))
  } catch (_) {}
  const sugestoesBrutas = dados && Array.isArray(dados.sugestoes) ? dados.sugestoes : []
  const sugestoes = []
  for (let i = 0; i < sugestoesBrutas.length; i++) {
    const s = sugestoesBrutas[i] || {}
    const id = txt(s.produto_id, 40)
    if (!limites.has(id)) continue
    let qtd = Math.round(Number(s.quantidade))
    if (!isFinite(qtd) || qtd < 0) qtd = 0
    const teto = limites.get(id)
    const limitado = qtd > teto
    if (limitado) qtd = teto
    sugestoes.push({
      produto_id: id,
      quantidade: qtd,
      interpretou: s.interpretou !== false,
      explicacao:
        txt(s.explicacao, 400) +
        (limitado ? ' (Quantidade limitada pelo Trevvo ao dobro do cálculo.)' : ''),
    })
  }
  if (sugestoes.length === 0) {
    return c.json(502, {
      sucesso: false,
      message: 'O agente respondeu em um formato inesperado. Tente de novo.',
    })
  }
  return c.json(200, { sucesso: true, sugestoes: sugestoes })
})
