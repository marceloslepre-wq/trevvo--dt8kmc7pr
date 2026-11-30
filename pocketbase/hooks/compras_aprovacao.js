/**
 * Aprovação de pedidos de compra
 * Endpoint: POST /backend/v1/compras/pedidos/aprovacao
 * Body: { pedido_id, acao: 'aprovar' | 'reprovar', motivo? }
 *
 * Só usuário com perfil Administrador (ou o usuário master) aprova ou reprova.
 * - aprovar: 'Aguardando aprovação' -> 'Aprovado' (grava aprovado_por_* e aprovado_em)
 * - reprovar: 'Aguardando aprovação' ou 'Aprovado' -> 'Rascunho' com motivo obrigatório
 * As regras da coleção impedem o navegador de gravar 'Aprovado' direto; esta rota grava como $app.
 * Helpers ficam dentro do callback (o JSVM não enxerga funções de topo nos callbacks).
 */
routerAdd('POST', '/backend/v1/compras/pedidos/aprovacao', (c) => {
  const auth = c.auth || c.get('authRecord')
  if (!auth) {
    return c.json(401, { message: 'Usuário não autenticado.' })
  }

  let body = {}
  try {
    const reqInfo = c.requestInfo()
    body = reqInfo && reqInfo.body ? reqInfo.body : {}
  } catch (_) {
    body = {}
  }

  const pedidoId = String(body.pedido_id || '').trim()
  const acao = String(body.acao || '').trim()
  const motivo = String(body.motivo || '').trim()

  if (!pedidoId) return c.json(400, { message: 'pedido_id é obrigatório.' })
  if (acao !== 'aprovar' && acao !== 'reprovar') {
    return c.json(400, { message: "acao deve ser 'aprovar' ou 'reprovar'." })
  }
  if (acao === 'reprovar' && !motivo) {
    return c.json(400, { message: 'Informe o motivo da reprovação.' })
  }

  let ehMaster = false
  try {
    ehMaster = auth.getString('tipo') === 'master'
  } catch (_) {
    ehMaster = false
  }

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
  if (!usuarioRec) {
    try {
      const email = auth.getString('email')
      if (email) {
        const uRecs = $app.findRecordsByFilter(
          'usuarios',
          "email = '" + email.replace(/'/g, '') + "'",
          '-created',
          1,
          0,
        )
        if (uRecs && uRecs.length > 0) usuarioRec = uRecs[0]
      }
    } catch (_) {}
  }

  let ehAdmin = false
  if (usuarioRec) {
    const perfilId = usuarioRec.getString('perfil_id')
    if (perfilId) {
      try {
        const perfilRec = $app.findRecordById('perfis_acesso', perfilId)
        if (perfilRec && perfilRec.getBool('ativo') && perfilRec.getBool('administrador')) {
          ehAdmin = true
        }
      } catch (_) {}
    }
  }

  if (!ehAdmin && !ehMaster) {
    return c.json(403, {
      message: 'Somente o administrador pode aprovar ou reprovar pedidos de compra.',
    })
  }

  let pedido = null
  try {
    pedido = $app.findRecordById('pedidos_compra', pedidoId)
  } catch (_) {
    pedido = null
  }
  if (!pedido) return c.json(404, { message: 'Pedido de compra não encontrado.' })

  // Mesmo assinante (o master pode atuar em qualquer um)
  if (!ehMaster) {
    let assinantePedido = ''
    try {
      const emp = $app.findRecordById('empresas', pedido.getString('empresa_id'))
      assinantePedido = emp ? emp.getString('assinante_id') : ''
    } catch (_) {
      assinantePedido = ''
    }
    const assinanteUsuario = usuarioRec ? usuarioRec.getString('assinante_id') : ''
    if (!assinantePedido || assinantePedido !== assinanteUsuario) {
      return c.json(403, { message: 'Pedido de outra empresa/assinante.' })
    }
  }

  const statusAtual = pedido.getString('status')
  const nomeUsuario =
    (usuarioRec && usuarioRec.getString('nome')) ||
    (function () {
      try {
        return auth.getString('name') || auth.getString('email') || 'Administrador'
      } catch (_) {
        return 'Administrador'
      }
    })()
  const agora = new Date().toISOString().replace('T', ' ')

  if (acao === 'aprovar') {
    if (statusAtual !== 'Aguardando aprovação') {
      return c.json(400, {
        message:
          'Só pedidos "Aguardando aprovação" podem ser aprovados (status atual: ' +
          statusAtual +
          ').',
      })
    }
    pedido.set('status', 'Aprovado')
    pedido.set('aprovado_por_id', usuarioRec ? usuarioRec.id : auth.id)
    pedido.set('aprovado_por_nome', nomeUsuario)
    pedido.set('aprovado_em', agora)
    pedido.set('motivo_reprovacao', '')
  } else {
    if (statusAtual !== 'Aguardando aprovação' && statusAtual !== 'Aprovado') {
      return c.json(400, {
        message:
          'Só pedidos aguardando aprovação ou aprovados (ainda não enviados) podem ser reprovados (status atual: ' +
          statusAtual +
          ').',
      })
    }
    pedido.set('status', 'Rascunho')
    pedido.set('aprovado_por_id', '')
    pedido.set('aprovado_por_nome', '')
    pedido.set('aprovado_em', '')
    pedido.set('motivo_reprovacao', motivo.slice(0, 1000))
    pedido.set('reprovado_por_nome', nomeUsuario)
    pedido.set('reprovado_em', agora)
  }

  try {
    $app.save(pedido)
  } catch (errSave) {
    return c.json(500, {
      message:
        'Falha ao gravar a aprovação: ' +
        (errSave && errSave.message ? errSave.message : String(errSave)) +
        '. Se o erro citar o status, faça um Build para reimplantar o backend (migration 0161).',
    })
  }

  return c.json(200, {
    sucesso: true,
    pedido_id: pedido.id,
    numero: pedido.getInt('numero'),
    status: pedido.getString('status'),
    aprovado_por_nome: pedido.getString('aprovado_por_nome'),
    aprovado_em: pedido.getString('aprovado_em'),
    motivo_reprovacao: pedido.getString('motivo_reprovacao'),
  })
})
