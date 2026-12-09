import pb from '@/lib/pocketbase/client'
import { resolverOperadorErpId } from './operadorErp'

// ============================================================================
// TIPOS DAS 3 TABELAS CENTRAIS DE VENDAS
// ============================================================================

export type TipoVenda = 'Orçamento' | 'Pedido' | 'PDV' | 'Devolução'
export type StatusVenda =
  | 'Orçamento'
  | 'Pedido em aberto'
  | 'Finalizada'
  | 'Cancelada'
  | 'Orçamento expirado'
  | 'Pendente de nota'

export type DocumentoFiscalStatus =
  | 'Não emitido'
  | 'Processando'
  | 'Autorizada'
  | 'Cancelada'
  | 'Rejeitada'
  | 'Denegada'

export interface Venda {
  id: string
  empresa_id: string
  numero: number
  tipo: TipoVenda
  status: StatusVenda
  cliente_id: string
  cpf_cnpj_consumidor?: string
  vendedor_id?: string
  operador_id?: string
  pdv_terminal_id?: string
  caixa_sessao_id?: string
  data_emissao: string
  data_validade?: string
  data_finalizacao?: string
  valor_produtos: number
  valor_desconto_itens: number
  valor_desconto_total: number
  valor_acrescimo: number
  valor_frete: number
  valor_total: number
  valor_troco?: number
  custo_total?: number
  condicao_pagamento_id?: string
  observacao?: string
  observacao_cliente?: string
  venda_origem_id?: string
  documento_fiscal_status?: DocumentoFiscalStatus
  documento_fiscal_id?: string
  motivo_cancelamento?: string
  data_cancelamento?: string
  usuario_cancelamento_id?: string
  ativo: boolean
  created_by?: string
  updated_by?: string
  created?: string
  updated?: string
  expand?: {
    empresa_id?: {
      id: string
      razao_social?: string
      nome_fantasia?: string
      cnpj?: string
      telefone?: string
      email?: string
      logradouro?: string
      numero?: string
      bairro?: string
      cidade?: string
      uf?: string
    }
    cliente_id?: {
      id: string
      nome_razao_social?: string
      nome?: string
      nome_fantasia?: string
      cpf_cnpj?: string
      telefone?: string
      celular?: string
      email?: string
      logradouro?: string
      numero?: string
      bairro?: string
      cidade?: string
      uf?: string
      cep?: string
      vendedor_padrao_id?: string
    }
    vendedor_id?: { id: string; nome: string; email?: string }
    operador_id?: { id: string; nome: string; email?: string }
    condicao_pagamento_id?: {
      id: string
      nome: string
      quantidade_parcelas?: number
      dias_parcelas?: number[] | string
    }
    pdv_terminal_id?: { id: string; nome: string }
  }
}

export interface VendaItem {
  id: string
  venda_id: string
  item: number
  produto_id: string
  descricao: string
  unidade: string
  quantidade: number
  preco_unitario: number
  preco_tabela?: number
  desconto_percentual?: number
  desconto_valor?: number
  acrescimo_valor?: number
  valor_total: number
  custo_unitario?: number
  lote_id?: string
  ncm?: string
  cest?: string
  cfop?: string
  origem?: string
  cst_icms?: string
  csosn?: string
  aliquota_icms?: number
  cst_pis?: string
  cst_cofins?: string
  perfil_tributario_id?: string
  quantidade_devolvida?: number
  ativo: boolean
  created_by?: string
  updated_by?: string
  created?: string
  updated?: string
  expand?: {
    produto_id?: {
      id: string
      codigo?: number
      descricao: string
      gtin?: string
      preco_venda?: number
      preco_custo?: number
      unidade_medida?: string
      permite_desconto?: boolean
      desconto_maximo_percentual?: number
    }
    lote_id?: { id: string; numero_lote: string; data_validade?: string }
    venda_id?: Venda
  }
}

export interface VendaPagamento {
  id: string
  venda_id: string
  forma_pagamento_id: string
  valor: number
  troco?: number
  parcelas?: number
  bandeira?: string
  nsu?: string
  codigo_autorizacao?: string
  taxa_percentual?: number
  valor_taxa?: number
  conta_financeira_id?: string
  conta_receber_ids?: string // JSON string array com IDs dos títulos em contas_receber
  ativo: boolean
  created_by?: string
  updated_by?: string
  created?: string
  updated?: string
  expand?: {
    forma_pagamento_id?: { id: string; descricao: string; tipo: string; codigo_tpag?: string }
    conta_financeira_id?: { id: string; nome: string }
  }
}

// ============================================================================
// DTOs PARA ENTRADA E FILTROS
// ============================================================================

export interface ItemVendaInput {
  id?: string
  item?: number
  produto_id: string
  descricao: string
  unidade: string
  quantidade: number
  preco_unitario: number
  preco_tabela?: number
  desconto_percentual?: number
  desconto_valor?: number
  acrescimo_valor?: number
  valor_total?: number
  custo_unitario?: number
  lote_id?: string
  ncm?: string
  cest?: string
  cfop?: string
  origem?: string
  cst_icms?: string
  csosn?: string
  aliquota_icms?: number
  cst_pis?: string
  cst_cofins?: string
  perfil_tributario_id?: string
}

export interface SalvarVendaInput {
  id?: string
  empresa_id: string
  tipo: TipoVenda // 'Orçamento' | 'Pedido'
  status?: StatusVenda // 'Orçamento' | 'Pedido em aberto' | 'Orçamento expirado'
  cliente_id: string
  cpf_cnpj_consumidor?: string
  vendedor_id?: string
  operador_id?: string
  caixa_sessao_id?: string
  pdv_terminal_id?: string
  data_emissao?: string
  data_validade?: string
  valor_frete?: number
  valor_acrescimo?: number
  valor_desconto_total?: number
  condicao_pagamento_id?: string
  observacao?: string
  observacao_cliente?: string
  venda_origem_id?: string
  itens: ItemVendaInput[]
}

export interface PagamentoVendaInput {
  forma_pagamento_id: string
  valor: number
  parcelas?: number
  bandeira?: string
  nsu?: string
  codigo_autorizacao?: string
  conta_financeira_id?: string
  condicao_pagamento_id?: string
}

export interface FinalizarVendaInput {
  venda_id: string
  pagamentos: PagamentoVendaInput[]
}

export interface FinalizarVendaResponse {
  sucesso: boolean
  venda_id: string
  numero: number
  status: 'Finalizada'
  valor_total: number
  valor_troco: number
  custo_total: number
  pagamentos: string[]
  titulos_gerados: string[]
  message?: string
}

export interface CancelarVendaInput {
  venda_id: string
  motivo: string
}

export interface CancelarVendaResponse {
  sucesso: boolean
  venda_id: string
  numero: number
  status: 'Cancelada'
  motivo_cancelamento: string
  titulos_cancelados: number
  movimentos_estornados: number
  message?: string
}

export interface FiltrosVendas {
  empresa_id?: string
  status?: string // 'todos' | StatusVenda
  tipo?: string // 'todos' | TipoVenda
  cliente_id?: string
  vendedor_id?: string
  data_inicio?: string
  data_fim?: string
  termo_busca?: string
  /** Canal do pedido importado: 'MERCADO' | 'SHOPEE' | 'AMAZON' | 'TIKTOK' | 'site' | 'loja' */
  canal?: string
  /** Prazo de envio: 'atrasados' | 'hoje' | 'amanha' | 'data' (usa envio_data) */
  envio?: string
  envio_data?: string
  pagina?: number
  por_pagina?: number
}

export interface ListagemVendasPaginada {
  items: Venda[]
  totalItems: number
  page: number
  perPage: number
  totalPages: number
}

// ============================================================================
// FUNÇÕES DO SERVIÇO CENTRAL DE VENDAS
// ============================================================================

/**
 * Cria ou salva (edita) uma venda / orçamento / pedido em aberto e sincroniza seus itens.
 * O número sequencial é atribuído de forma atômica e exclusiva pelo backend.
 */
export async function salvarVenda(input: SalvarVendaInput): Promise<Venda> {
  if (!input.empresa_id) {
    throw new Error('Empresa é obrigatória.')
  }
  if (!input.cliente_id) {
    throw new Error('Cliente é obrigatório.')
  }
  if (!input.itens || input.itens.length === 0) {
    throw new Error('Adicione ao menos um produto à venda.')
  }

  // Validação de itens ANTES de gravar qualquer coisa (evita pedido parcial)
  for (const it of input.itens) {
    const rotulo = it.descricao || `Item ${(it.item as number) || ''}`.trim()
    if (!Number(it.quantidade) || Number(it.quantidade) <= 0) {
      throw new Error(`Item ${rotulo}: informe a quantidade (maior que zero).`)
    }
    if (!Number(it.preco_unitario) || Number(it.preco_unitario) <= 0) {
      throw new Error(`Item ${rotulo}: informe o preço unitário.`)
    }
  }

  // 1. Totais dos itens
  let totalProdutos = 0
  let totalDescontoItens = 0
  const itensCalculados = input.itens.map((it, idx) => {
    const qtd = Number(it.quantidade) || 0
    const preco = Number(it.preco_unitario) || 0
    const desc = Number(it.desconto_valor) || 0
    const acresc = Number(it.acrescimo_valor) || 0
    const subtotal = qtd * preco
    const valorTot = Math.max(0, subtotal - desc + acresc)

    totalProdutos += subtotal
    totalDescontoItens += desc

    return {
      ...it,
      item: it.item || idx + 1,
      quantidade: qtd,
      preco_unitario: preco,
      preco_tabela: Number(it.preco_tabela) || preco,
      desconto_percentual: Number(it.desconto_percentual) || 0,
      desconto_valor: desc,
      acrescimo_valor: acresc,
      valor_total: valorTot,
      ativo: true,
    }
  })

  const valorFrete = Number(input.valor_frete) || 0
  const valorAcrescimo = Number(input.valor_acrescimo) || 0
  const valorDescontoTotal = Number(input.valor_desconto_total) || 0
  const valorTotal = Math.max(
    0,
    totalProdutos - totalDescontoItens - valorDescontoTotal + valorAcrescimo + valorFrete,
  )

  const hojeIso = new Date().toISOString().slice(0, 10)
  const dataEmissao = input.data_emissao || hojeIso

  let statusDefinido: StatusVenda =
    input.status || (input.tipo === 'Orçamento' ? 'Orçamento' : 'Pedido em aberto')

  // Se for orçamento e data_validade estiver vencida, marca como Orçamento expirado
  if (
    input.tipo === 'Orçamento' &&
    input.data_validade &&
    input.data_validade < hojeIso &&
    statusDefinido === 'Orçamento'
  ) {
    statusDefinido = 'Orçamento expirado'
  }

  let vendaId = input.id
  let vendaSalva: Venda

  if (vendaId) {
    if (input.tipo === 'Pedido') {
      // Quando for UPDATE de Pedido, a regra de update da coleção vendas bloqueia PATCH direto do front.
      // O salvamento do cabeçalho é realizado via endpoint backend transacional seguro:
      // POST /backend/v1/vendas/salvar-pedido
      try {
        const res = await pb.send<{
          sucesso: boolean
          id: string
          numero: number
          message: string
        }>('/backend/v1/vendas/salvar-pedido', {
          method: 'POST',
          body: {
            venda_id: vendaId,
            cliente_id: input.cliente_id,
            cpf_cnpj_consumidor: input.cpf_cnpj_consumidor || '',
            vendedor_id: input.vendedor_id || '',
            operador_id: input.operador_id || pb.authStore.record?.id || '',
            data_emissao: dataEmissao,
            data_validade: input.data_validade || '',
            valor_produtos: totalProdutos,
            valor_desconto_itens: totalDescontoItens,
            valor_desconto_total: valorDescontoTotal,
            valor_acrescimo: valorAcrescimo,
            valor_frete: valorFrete,
            valor_total: valorTotal,
            condicao_pagamento_id: input.condicao_pagamento_id || '',
            observacao: input.observacao || '',
            observacao_cliente: input.observacao_cliente || '',
            venda_origem_id: input.venda_origem_id || '',
          },
        })

        if (!res || !res.sucesso) {
          throw new Error(res?.message || 'Falha ao salvar pedido no backend.')
        }
      } catch (err: unknown) {
        const pbErr = err as {
          response?: { message?: string }
          data?: { message?: string }
          message?: string
        }
        const backendMsg =
          pbErr.response?.message ||
          pbErr.data?.message ||
          pbErr.message ||
          'Erro ao salvar pedido de venda.'
        throw new Error(backendMsg)
      }

      vendaSalva = await pb.collection('vendas').getOne<Venda>(vendaId, { requestKey: null })
    } else {
      // Atualizar cabeçalho existente de outros tipos (ex: Orçamento)
      const payloadUpdate: Partial<Venda> = {
        tipo: input.tipo,
        status: statusDefinido,
        cliente_id: input.cliente_id,
        cpf_cnpj_consumidor: input.cpf_cnpj_consumidor || '',
        vendedor_id: input.vendedor_id || '',
        operador_id: input.operador_id || pb.authStore.record?.id || '',
        data_emissao: dataEmissao,
        data_validade: input.data_validade || '',
        valor_produtos: totalProdutos,
        valor_desconto_itens: totalDescontoItens,
        valor_desconto_total: valorDescontoTotal,
        valor_acrescimo: valorAcrescimo,
        valor_frete: valorFrete,
        valor_total: valorTotal,
        condicao_pagamento_id: input.condicao_pagamento_id || '',
        observacao: input.observacao || '',
        observacao_cliente: input.observacao_cliente || '',
        venda_origem_id: input.venda_origem_id || '',
        updated_by: pb.authStore.record?.id || '',
      }

      vendaSalva = await pb
        .collection('vendas')
        .update<Venda>(vendaId, payloadUpdate, { requestKey: null })
    }

    // Remover itens antigos
    const itensExistentes = await pb.collection('vendas_itens').getFullList<VendaItem>({
      filter: `venda_id = '${vendaId}'`,
      requestKey: null,
    })
    for (const it of itensExistentes) {
      await pb.collection('vendas_itens').delete(it.id, { requestKey: null })
    }
  } else {
    // Criar nova venda (número gerado no backend pelo hook onRecordCreate)
    const payloadCreate: Partial<Venda> = {
      empresa_id: input.empresa_id,
      tipo: input.tipo,
      status: statusDefinido,
      cliente_id: input.cliente_id,
      cpf_cnpj_consumidor: input.cpf_cnpj_consumidor || '',
      vendedor_id: input.vendedor_id || '',
      operador_id: input.operador_id || pb.authStore.record?.id || '',
      pdv_terminal_id: input.pdv_terminal_id || '',
      caixa_sessao_id: input.caixa_sessao_id || '',
      data_emissao: dataEmissao,
      data_validade: input.data_validade || '',
      valor_produtos: totalProdutos,
      valor_desconto_itens: totalDescontoItens,
      valor_desconto_total: valorDescontoTotal,
      valor_acrescimo: valorAcrescimo,
      valor_frete: valorFrete,
      valor_total: valorTotal,
      custo_total: 0,
      condicao_pagamento_id: input.condicao_pagamento_id || '',
      observacao: input.observacao || '',
      observacao_cliente: input.observacao_cliente || '',
      venda_origem_id: input.venda_origem_id || '',
      documento_fiscal_status: 'Não emitido',
      documento_fiscal_id: '',
      ativo: true,
      created_by: pb.authStore.record?.id || '',
      updated_by: pb.authStore.record?.id || '',
    }

    vendaSalva = await pb.collection('vendas').create<Venda>(payloadCreate, { requestKey: null })
    vendaId = vendaSalva.id
  }

  // Gravar novos itens.
  // Se falhar no meio em pedido NOVO, desfaz o que já foi gravado nesta tentativa
  // (itens criados + cabeçalho) para não deixar pedido incompleto.
  const itensGravadosNestaTentativa: string[] = []
  try {
    for (const it of itensCalculados) {
      const itemData: Partial<VendaItem> = {
        venda_id: vendaId,
        item: it.item,
        produto_id: it.produto_id,
        descricao: it.descricao,
        unidade: it.unidade || 'UN',
        quantidade: it.quantidade,
        preco_unitario: it.preco_unitario,
        preco_tabela: it.preco_tabela,
        desconto_percentual: it.desconto_percentual,
        desconto_valor: it.desconto_valor,
        acrescimo_valor: it.acrescimo_valor,
        valor_total: it.valor_total,
        custo_unitario: it.custo_unitario || 0,
        lote_id: it.lote_id || '',
        ncm: it.ncm || '',
        cest: it.cest || '',
        cfop: it.cfop || '',
        origem: it.origem || '0',
        cst_icms: it.cst_icms || '',
        csosn: it.csosn || '',
        aliquota_icms: Number(it.aliquota_icms) || 0,
        cst_pis: it.cst_pis || '',
        cst_cofins: it.cst_cofins || '',
        perfil_tributario_id: it.perfil_tributario_id || '',
        ativo: true,
        created_by: pb.authStore.record?.id || '',
        updated_by: pb.authStore.record?.id || '',
      }
      const itemCriado = await pb.collection('vendas_itens').create<VendaItem>(itemData, {
        requestKey: null,
      })
      itensGravadosNestaTentativa.push(itemCriado.id)
    }
  } catch (err: unknown) {
    if (!vendaSalva.id) {
      throw err
    }
    // Compensação: só para criação nova — em update de venda existente mantemos o comportamento anterior
    const eraNovaVenda = !input.id
    if (eraNovaVenda) {
      // Apaga os itens criados nesta tentativa (e quaisquer itens remanescentes da venda)
      try {
        const itensVenda = await pb.collection('vendas_itens').getFullList<VendaItem>({
          filter: `venda_id = '${vendaSalva.id}'`,
          requestKey: null,
        })
        for (const it of itensVenda) {
          await pb.collection('vendas_itens').delete(it.id, { requestKey: null })
        }
      } catch {
        /* ignora falha na limpeza de itens */
      }
      // Apaga o cabeçalho
      try {
        await pb.collection('vendas').delete(vendaSalva.id, { requestKey: null })
      } catch {
        /* ignora falha na limpeza do cabeçalho */
      }
      throw err
    }
    throw err
  }

  return vendaSalva
}

export interface ConverterOrcamentoResponse {
  sucesso: boolean
  message: string
  venda_id?: string
  numero?: number
  tipo?: string
  status?: string
}

/**
 * Converte um Orçamento existente em Pedido em aberto via rota transacional do backend.
 * POST /backend/v1/vendas/converter-orcamento
 */
export async function converterOrcamentoEmPedido(orcamentoId: string): Promise<Venda> {
  if (!orcamentoId) {
    throw new Error('ID do orçamento é obrigatório.')
  }

  try {
    const res = await pb.send<ConverterOrcamentoResponse>(
      '/backend/v1/vendas/converter-orcamento',
      {
        method: 'POST',
        body: {
          venda_id: orcamentoId,
        },
      },
    )

    if (!res || !res.sucesso) {
      throw new Error(res?.message || 'Falha ao converter orçamento em pedido.')
    }
  } catch (err: unknown) {
    const pbErr = err as {
      response?: { message?: string }
      data?: { message?: string }
      message?: string
    }
    const backendMsg =
      pbErr.response?.message ||
      pbErr.data?.message ||
      pbErr.message ||
      'Erro ao converter orçamento em pedido.'
    throw new Error(backendMsg)
  }

  return await pb.collection('vendas').getOne<Venda>(orcamentoId, { requestKey: null })
}

/**
 * Duplica uma venda existente (seja orçamento, pedido ou finalizada) criando um novo Orçamento/Pedido.
 */
export async function duplicarVenda(
  vendaOrigemId: string,
  tipoDestino: TipoVenda = 'Pedido',
): Promise<Venda> {
  const { venda, itens } = await obterVendaCompleta(vendaOrigemId)

  const hojeIso = new Date().toISOString().slice(0, 10)

  return await salvarVenda({
    empresa_id: venda.empresa_id,
    tipo: tipoDestino,
    cliente_id: venda.cliente_id,
    cpf_cnpj_consumidor: venda.cpf_cnpj_consumidor,
    vendedor_id: venda.vendedor_id,
    // operador_id é relação → usuarios (ERP): resolver o registro ERP do login
    // (id do login é da coleção users e causa 400 de relação).
    operador_id: (await resolverOperadorErpId()) || '',
    data_emissao: hojeIso,
    data_validade: venda.data_validade,
    valor_frete: venda.valor_frete,
    valor_acrescimo: venda.valor_acrescimo,
    valor_desconto_total: venda.valor_desconto_total,
    condicao_pagamento_id: venda.condicao_pagamento_id,
    observacao: venda.observacao
      ? `Cópia da Venda #${venda.numero}: ${venda.observacao}`
      : `Cópia da Venda #${venda.numero}`,
    observacao_cliente: venda.observacao_cliente,
    venda_origem_id: vendaOrigemId,
    itens: itens.map((it, idx) => ({
      item: idx + 1,
      produto_id: it.produto_id,
      descricao: it.descricao,
      unidade: it.unidade,
      quantidade: it.quantidade,
      preco_unitario: it.preco_unitario,
      preco_tabela: it.preco_tabela,
      desconto_percentual: it.desconto_percentual,
      desconto_valor: it.desconto_valor,
      acrescimo_valor: it.acrescimo_valor,
      custo_unitario: it.custo_unitario,
      ncm: it.ncm,
      cest: it.cest,
      cfop: it.cfop,
      origem: it.origem,
      cst_icms: it.cst_icms,
      csosn: it.csosn,
      aliquota_icms: it.aliquota_icms,
      cst_pis: it.cst_pis,
      cst_cofins: it.cst_cofins,
      perfil_tributario_id: it.perfil_tributario_id,
    })),
  })
}

/**
 * Verifica orçamentos com data_validade vencida da empresa e os marca como 'Orçamento expirado'.
 * Chamado automaticamente na abertura da listagem de vendas.
 */
export async function atualizarOrcamentosExpirados(empresaId: string): Promise<number> {
  if (!empresaId) return 0
  const hojeIso = new Date().toISOString().slice(0, 10)
  try {
    const expirados = await pb.collection('vendas').getFullList<Venda>({
      filter: `empresa_id = '${empresaId}' && tipo = 'Orçamento' && status = 'Orçamento' && data_validade != '' && data_validade < '${hojeIso}' && ativo = true`,
      requestKey: null,
    })

    let count = 0
    for (const v of expirados) {
      try {
        await pb.collection('vendas').update(
          v.id,
          {
            status: 'Orçamento expirado',
            updated_by: pb.authStore.record?.id || '',
          },
          { requestKey: null },
        )
        count++
      } catch {
        /* continua */
      }
    }
    return count
  } catch {
    return 0
  }
}

/**
 * Finaliza a venda através do endpoint transacional seguro do backend.
 * POST /backend/v1/vendas/finalizar
 */
export async function finalizarVenda(input: FinalizarVendaInput): Promise<FinalizarVendaResponse> {
  const res = await pb.send<FinalizarVendaResponse>('/backend/v1/vendas/finalizar', {
    method: 'POST',
    body: input,
  })

  if (!res || !res.sucesso) {
    throw new Error(res?.message || 'Erro ao finalizar venda.')
  }

  return res
}

/**
 * Cancela a venda através do endpoint transacional seguro do backend.
 * POST /backend/v1/vendas/cancelar
 */
export async function cancelarVenda(input: CancelarVendaInput): Promise<CancelarVendaResponse> {
  const res = await pb.send<CancelarVendaResponse>('/backend/v1/vendas/cancelar', {
    method: 'POST',
    body: input,
  })

  if (!res || !res.sucesso) {
    throw new Error(res?.message || 'Erro ao cancelar venda.')
  }

  return res
}

/**
 * Obtém uma venda com seus itens e pagamentos expandidos.
 */
export async function obterVendaCompleta(vendaId: string): Promise<{
  venda: Venda
  itens: VendaItem[]
  pagamentos: VendaPagamento[]
}> {
  const venda = await pb.collection('vendas').getOne<Venda>(vendaId, {
    expand: 'empresa_id,cliente_id,vendedor_id,operador_id,condicao_pagamento_id,pdv_terminal_id',
    requestKey: null,
  })

  const itens = await pb.collection('vendas_itens').getFullList<VendaItem>({
    filter: `venda_id = '${vendaId}' && ativo = true`,
    sort: 'item,created',
    expand: 'produto_id,lote_id',
    requestKey: null,
  })

  const pagamentos = await pb.collection('vendas_pagamentos').getFullList<VendaPagamento>({
    filter: `venda_id = '${vendaId}' && ativo = true`,
    expand: 'forma_pagamento_id,conta_financeira_id',
    requestKey: null,
  })

  return { venda, itens, pagamentos }
}

/**
 * Lista vendas com filtros combinados e paginação.
 */
export async function listarVendas(filtros: FiltrosVendas = {}): Promise<ListagemVendasPaginada> {
  const page = filtros.pagina || 1
  const perPage = filtros.por_pagina || 20

  const condicoes: string[] = ['ativo = true']

  if (filtros.empresa_id) {
    condicoes.push(`empresa_id = '${filtros.empresa_id}'`)
  }
  if (filtros.status && filtros.status !== 'todos') {
    condicoes.push(`status = '${filtros.status}'`)
  }
  if (filtros.tipo && filtros.tipo !== 'todos') {
    condicoes.push(`tipo = '${filtros.tipo}'`)
  }
  if (filtros.cliente_id) {
    condicoes.push(`cliente_id = '${filtros.cliente_id}'`)
  }
  if (filtros.vendedor_id) {
    condicoes.push(`vendedor_id = '${filtros.vendedor_id}'`)
  }
  if (filtros.data_inicio) {
    condicoes.push(`data_emissao >= '${filtros.data_inicio}'`)
  }
  if (filtros.data_fim) {
    condicoes.push(`data_emissao <= '${filtros.data_fim}'`)
  }
  const pedidoEtiqueta = /^P(\d{1,9})$/i.exec((filtros.termo_busca || '').trim())
  if (pedidoEtiqueta) {
    // Código de barras "P272" do DANFE etiqueta do Trevvo = pedido nº 272
    condicoes.push(`numero = ${Number(pedidoEtiqueta[1])}`)
  } else if (filtros.termo_busca) {
    const termo = filtros.termo_busca.replace(/'/g, "\\'")
    const num = Number(termo)
    // Também acha pelo número do pedido no marketplace / Tray (pedidos importados)
    // e pelo código de barras da etiqueta (Envio do ML, rastreio BR...)
    const ext =
      `pedido_marketplace ~ '${termo}' || pedido_externo_id = '${termo}'` +
      ` || envio_marketplace = '${termo}' || rastreio_marketplace = '${termo.toUpperCase()}'`
    if (!isNaN(num) && num > 0) {
      // Também acha pelo nº da NF-e/NFC-e emitida (a etiqueta do ML mostra o nº da nota)
      let porNota = ''
      try {
        // Chave de acesso (44 dígitos, código de barras do DANFE) ou nº da nota
        const porChave = /^\d{44}$/.test(termo)
        const docs = await pb
          .collection('documentos_fiscais')
          .getList<{ venda_id: string }>(1, 20, {
            filter:
              (porChave ? `chave_acesso = '${termo}'` : `numero = ${num}`) +
              ` && venda_id != ''` +
              (filtros.empresa_id ? ` && empresa_id = '${filtros.empresa_id}'` : ''),
            fields: 'venda_id',
            requestKey: null,
          })
        const ids = Array.from(new Set(docs.items.map((d) => d.venda_id).filter(Boolean)))
        if (ids.length) porNota = ' || ' + ids.map((i) => `id = '${i}'`).join(' || ')
      } catch {
        /* sem acesso aos documentos: busca só pelos outros campos */
      }
      condicoes.push(
        `(${num < 1e9 ? `numero = ${num} || ` : ''}observacao ~ '${termo}' || ${ext}${porNota})`,
      )
    } else {
      condicoes.push(`(observacao ~ '${termo}' || ${ext})`)
    }
  }

  if (filtros.canal && filtros.canal !== 'todos') {
    // Devoluções de pedidos de marketplace não têm origem_externa, mas herdam o canal_externo.
    if (filtros.canal === 'loja') {
      condicoes.push(`origem_externa = '' && canal_externo = ''`)
    } else if (filtros.canal === 'site') {
      condicoes.push(
        `(origem_externa != '' || canal_externo != '') && canal_externo !~ 'MERCADO' && canal_externo !~ 'SHOPEE' && canal_externo !~ 'AMAZON' && canal_externo !~ 'TIKTOK'`,
      )
    } else {
      condicoes.push(`canal_externo ~ '${filtros.canal.replace(/'/g, '')}'`)
    }
  }
  if (filtros.envio && filtros.envio !== 'todos') {
    const dia = (soma: number) => {
      const d = new Date()
      d.setDate(d.getDate() + soma)
      const p = (x: number) => String(x).padStart(2, '0')
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
    }
    const proximo = (iso: string) => {
      const d = new Date(iso + 'T12:00:00')
      d.setDate(d.getDate() + 1)
      return d.toISOString().slice(0, 10)
    }
    // enviar_ate é texto "AAAA-MM-DD HH:MM": compara como texto
    if (filtros.envio === 'atrasados') {
      condicoes.push(`enviar_ate != '' && enviar_ate < '${dia(0)}'`)
    } else if (filtros.envio === 'hoje') {
      condicoes.push(`enviar_ate >= '${dia(0)}' && enviar_ate < '${dia(1)}'`)
    } else if (filtros.envio === 'amanha') {
      condicoes.push(`enviar_ate >= '${dia(1)}' && enviar_ate < '${dia(2)}'`)
    } else if (filtros.envio === 'data' && /^\d{4}-\d{2}-\d{2}$/.test(filtros.envio_data || '')) {
      const d = filtros.envio_data as string
      condicoes.push(`enviar_ate >= '${d}' && enviar_ate < '${proximo(d)}'`)
    }
  }

  const filterStr = condicoes.join(' && ')
  const porEnvio = !!filtros.envio && filtros.envio !== 'todos'

  const res = await pb.collection('vendas').getList<Venda>(page, perPage, {
    filter: filterStr,
    sort: porEnvio ? 'enviar_ate,numero' : '-numero,-data_emissao,-created',
    expand: 'empresa_id,cliente_id,vendedor_id',
    requestKey: null,
  })

  return {
    items: res.items,
    totalItems: res.totalItems,
    page: res.page,
    perPage: res.perPage,
    totalPages: res.totalPages,
  }
}

/**
 * Nº e série da NF-e/NFC-e autorizada de cada venda (para mostrar na lista ao lado do nº do pedido).
 */
export async function numerosNotasDasVendas(
  vendaIds: string[],
): Promise<Record<string, { numero: number; serie: string; status: string }>> {
  const out: Record<string, { numero: number; serie: string; status: string }> = {}
  const ids = vendaIds.filter(Boolean)
  for (let i = 0; i < ids.length; i += 40) {
    const lote = ids.slice(i, i + 40)
    const docs = await pb
      .collection('documentos_fiscais')
      .getFullList<{ venda_id: string; numero: number; serie: string; status: string }>({
        filter: `(${lote.map((id) => `venda_id = '${id}'`).join(' || ')}) && numero > 0`,
        fields: 'venda_id,numero,serie,status,created',
        sort: 'created',
        requestKey: null,
      })
    for (const d of docs) {
      const atual = out[d.venda_id]
      // Prefere a autorizada; senão fica com a mais recente
      if (!atual || d.status === 'Autorizada' || atual.status !== 'Autorizada') {
        out[d.venda_id] = { numero: d.numero, serie: d.serie, status: d.status }
      }
    }
  }
  return out
}

/**
 * Consulta histórico de vendas de um determinado cliente para exibir na aba de cadastro do cliente.
 * Retorna as últimas vendas e o resumo de totais por ano.
 */
export interface ResumoVendasCliente {
  ultimasVendas: Venda[]
  totalPorAno: { ano: number; quantidade: number; valorTotal: number }[]
  totalGeral: number
  quantidadeGeral: number
}

export async function obterHistoricoVendasCliente(
  clienteId: string,
  empresaId?: string,
): Promise<ResumoVendasCliente> {
  if (!clienteId) {
    return { ultimasVendas: [], totalPorAno: [], totalGeral: 0, quantidadeGeral: 0 }
  }

  const conds = [`cliente_id = '${clienteId}'`, 'ativo = true', `status = 'Finalizada'`]
  if (empresaId) conds.push(`empresa_id = '${empresaId}'`)

  const vendas = await pb.collection('vendas').getFullList<Venda>({
    filter: conds.join(' && '),
    sort: '-data_emissao,-created',
    expand: 'vendedor_id,condicao_pagamento_id',
    requestKey: null,
  })

  const anosMap = new Map<number, { ano: number; quantidade: number; valorTotal: number }>()
  let totalGeral = 0

  for (const v of vendas) {
    const ano = v.data_emissao ? new Date(v.data_emissao).getFullYear() : new Date().getFullYear()
    const valor = Number(v.valor_total) || 0
    totalGeral += valor

    const atual = anosMap.get(ano) || { ano, quantidade: 0, valorTotal: 0 }
    atual.quantidade += 1
    atual.valorTotal += valor
    anosMap.set(ano, atual)
  }

  const totalPorAno = Array.from(anosMap.values()).sort((a, b) => b.ano - a.ano)

  return {
    ultimasVendas: vendas.slice(0, 15),
    totalPorAno,
    totalGeral,
    quantidadeGeral: vendas.length,
  }
}

/**
 * Consulta histórico das últimas saídas de um produto por venda.
 * Exibe data, cliente, quantidade, preço unitário e valor total.
 */
export interface SaidaVendaProduto {
  id: string
  venda_id: string
  venda_numero: number
  data: string
  cliente_nome: string
  quantidade: number
  unidade: string
  preco_unitario: number
  valor_total: number
}

export async function obterHistoricoSaidasProduto(
  produtoId: string,
  empresaId?: string,
): Promise<SaidaVendaProduto[]> {
  if (!produtoId) return []

  // Busca itens de vendas ativas vinculadas a vendas finalizadas
  const itens = await pb.collection('vendas_itens').getList<VendaItem>(1, 30, {
    filter: `produto_id = '${produtoId}' && ativo = true && venda_id.status = 'Finalizada'`,
    sort: '-created',
    expand: 'venda_id,venda_id.cliente_id',
    requestKey: null,
  })

  const res: SaidaVendaProduto[] = []
  for (const it of itens.items) {
    const v = it.expand?.venda_id as unknown as Venda | undefined
    if (empresaId && v && v.empresa_id !== empresaId) continue

    const clienteExpand = (v?.expand as any)?.cliente_id
    const clienteNome =
      clienteExpand?.nome_razao_social ||
      clienteExpand?.nome ||
      v?.cpf_cnpj_consumidor ||
      'Consumidor'

    res.push({
      id: it.id,
      venda_id: it.venda_id,
      venda_numero: v?.numero || 0,
      data: v?.data_emissao || (it.created ? it.created.slice(0, 10) : ''),
      cliente_nome: clienteNome,
      quantidade: Number(it.quantidade) || 0,
      unidade: it.unidade || 'UN',
      preco_unitario: Number(it.preco_unitario) || 0,
      valor_total: Number(it.valor_total) || 0,
    })
  }

  return res
}
