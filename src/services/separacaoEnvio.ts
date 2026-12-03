import pb from '@/lib/pocketbase/client'
import { obterAssinanteIdAtivo } from '@/services/tenancyHelper'
import { listarVendas, numerosNotasDasVendas } from '@/services/vendas'

/**
 * Separação e envio (Trevvo Móvel).
 *
 * Controle de quem separou e embalou cada pedido. Não altera venda, estoque nem nota:
 * faturar continua livre por qualquer tela. "Embalado" só é permitido com NF-e autorizada,
 * porque sem nota não existe a etiqueta (DANFE simplificado) para colar na caixa.
 */

export type StatusSeparacao = 'Em separação' | 'Embalado'

export interface Separacao {
  id: string
  venda_id: string
  empresa_id: string
  status: StatusSeparacao | ''
  itens_separados: Record<string, number> | null
  separado_por?: string
  embalado_em?: string
  embalado_por?: string
}

export interface NotaResumo {
  numero: number
  serie: string
  status: string
}

export interface PedidoEnvio {
  id: string
  numero: number
  status: string
  cliente: string
  canal: string
  pedido_marketplace: string
  enviar_ate: string
  data_emissao: string
  qtd_itens: number
  nota: NotaResumo | null
  separacao: Separacao | null
}

export interface ItemEnvio {
  id: string
  descricao: string
  unidade: string
  quantidade: number
  codigo: string
  gtin: string
  localizacao: string
  fotoUrl: string
  /** Marca do produto (para facilitar a separação) */
  marca: string
}

type VendaRec = {
  id: string
  numero: number
  status: string
  canal_externo?: string
  pedido_marketplace?: string
  enviar_ate?: string
  data_emissao?: string
  expand?: { cliente_id?: { nome_razao_social?: string } }
}

const CAMPOS_VENDA =
  'id,numero,status,canal_externo,pedido_marketplace,enviar_ate,data_emissao,expand.cliente_id.nome_razao_social'

const emLotes = <T>(lista: T[], tam = 40): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < lista.length; i += tam) out.push(lista.slice(i, i + tam))
  return out
}

/** Separações gravadas para as vendas informadas, por venda_id. */
export async function separacoesDasVendas(vendaIds: string[]): Promise<Record<string, Separacao>> {
  const out: Record<string, Separacao> = {}
  for (const lote of emLotes(vendaIds.filter(Boolean))) {
    const recs = await pb.collection('vendas_separacao').getFullList<Separacao>({
      filter: lote.map((id) => `venda_id = '${id}'`).join(' || '),
      requestKey: null,
    })
    for (const r of recs) out[r.venda_id] = r
  }
  return out
}

async function contarItens(vendaIds: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (const lote of emLotes(vendaIds)) {
    const recs = await pb.collection('vendas_itens').getFullList<{ venda_id: string }>({
      filter: `ativo = true && (${lote.map((id) => `venda_id = '${id}'`).join(' || ')})`,
      fields: 'venda_id',
      requestKey: null,
    })
    for (const r of recs) out[r.venda_id] = (out[r.venda_id] || 0) + 1
  }
  return out
}

async function montarPedidos(recs: VendaRec[]): Promise<PedidoEnvio[]> {
  const ids = recs.map((r) => r.id)
  const [seps, notas, itens] = await Promise.all([
    separacoesDasVendas(ids),
    numerosNotasDasVendas(ids).catch(() => ({}) as Record<string, NotaResumo>),
    contarItens(ids),
  ])
  return recs.map((r) => ({
    id: r.id,
    numero: r.numero,
    status: r.status || '',
    cliente: r.expand?.cliente_id?.nome_razao_social || '-',
    canal: (r.canal_externo || '').trim(),
    pedido_marketplace: r.pedido_marketplace || '',
    enviar_ate: r.enviar_ate || '',
    data_emissao: r.data_emissao || '',
    qtd_itens: itens[r.id] || 0,
    nota: (notas as Record<string, NotaResumo>)[r.id] || null,
    separacao: seps[r.id] || null,
  }))
}

/**
 * Pedidos dos marketplaces/site ainda não embalados (últimos N dias), faturados primeiro e
 * pelo prazo de envio.
 */
export async function listarPedidosParaEmbalar(
  empresaId: string,
  dias = 15,
): Promise<PedidoEnvio[]> {
  const d = new Date()
  d.setDate(d.getDate() - dias)
  const desde = d.toISOString().slice(0, 10)
  const recs = await pb.collection('vendas').getFullList<VendaRec>({
    filter:
      `empresa_id = '${empresaId}' && ativo = true && origem_externa != '' && ` +
      `(status = 'Pedido em aberto' || status = 'Finalizada') && data_emissao >= '${desde}'`,
    fields: CAMPOS_VENDA,
    expand: 'cliente_id',
    sort: 'enviar_ate,numero',
    batch: 500,
    requestKey: null,
  })
  const pedidos = (await montarPedidos(recs)).filter((p) => p.separacao?.status !== 'Embalado')
  const faturado = (p: PedidoEnvio) => (p.nota?.status === 'Autorizada' ? 0 : 1)
  return pedidos.sort((a, b) => {
    if (faturado(a) !== faturado(b)) return faturado(a) - faturado(b)
    const ea = a.enviar_ate || '9999'
    const eb = b.enviar_ate || '9999'
    if (ea !== eb) return ea < eb ? -1 : 1
    return a.numero - b.numero
  })
}

/**
 * Converte o que o leitor entregou em texto de busca.
 * QR do Mercado Livre vem como JSON ({"id":"4868...","t":"lm"}): usa o id.
 */
export function normalizarCodigoLido(bruto: string): string {
  const v = (bruto || '').trim()
  if (v.startsWith('{')) {
    try {
      const j = JSON.parse(v) as { id?: string | number }
      if (j && j.id) return String(j.id)
    } catch {
      /* não é JSON */
    }
  }
  const m = /\d{44}/.exec(v.replace(/\s/g, ''))
  if (m) return m[0]
  return v
}

/** Procura o pedido pelo código da etiqueta (chave, envio, rastreio, pedido, NF...). */
export async function procurarPedidoEnvio(
  empresaId: string,
  codigo: string,
): Promise<PedidoEnvio[]> {
  const termo = normalizarCodigoLido(codigo)
  if (!termo) return []
  const res = await listarVendas({ empresa_id: empresaId, termo_busca: termo, por_pagina: 10 })
  const ids = res.items.filter((v) => v.status !== 'Cancelada').map((v) => v.id)
  if (ids.length === 0) return []
  const recs = await pb.collection('vendas').getFullList<VendaRec>({
    filter: ids.map((id) => `id = '${id}'`).join(' || '),
    fields: CAMPOS_VENDA,
    expand: 'cliente_id',
    sort: '-numero',
    requestKey: null,
  })
  return montarPedidos(recs)
}

/** Um pedido (cabeçalho atualizado) pelo id. */
export async function carregarPedidoEnvio(vendaId: string): Promise<PedidoEnvio | null> {
  const recs = await pb.collection('vendas').getFullList<VendaRec>({
    filter: `id = '${vendaId}'`,
    fields: CAMPOS_VENDA,
    expand: 'cliente_id',
    requestKey: null,
  })
  if (recs.length === 0) return null
  return (await montarPedidos(recs))[0]
}

type ItemRec = {
  id: string
  descricao: string
  unidade: string
  quantidade: number
  quantidade_devolvida?: number
  expand?: {
    produto_id?: {
      id: string
      collectionId: string
      collectionName: string
      codigo?: string | number
      gtin?: string
      foto?: string
      localizacao?: string
      expand?: { marca_id?: { nome?: string } }
    }
  }
}

export async function itensDoPedido(vendaId: string): Promise<ItemEnvio[]> {
  const recs = await pb.collection('vendas_itens').getFullList<ItemRec>({
    filter: `venda_id = '${vendaId}' && ativo = true`,
    expand: 'produto_id,produto_id.marca_id',
    sort: 'item',
    requestKey: null,
  })
  return recs.map((r) => {
    const p = r.expand?.produto_id
    let fotoUrl = ''
    if (p?.foto) {
      try {
        fotoUrl = pb.files.getURL(p, p.foto, { thumb: '100x100' })
      } catch {
        fotoUrl = ''
      }
    }
    return {
      id: r.id,
      descricao: r.descricao || '',
      unidade: r.unidade || 'UN',
      quantidade: Math.max(0, (Number(r.quantidade) || 0) - (Number(r.quantidade_devolvida) || 0)),
      codigo: p?.codigo != null ? String(p.codigo) : '',
      gtin: (p?.gtin || '').trim(),
      localizacao: (p?.localizacao || '').trim(),
      fotoUrl,
      marca: (p?.expand?.marca_id?.nome || '').trim(),
    }
  })
}

/** Cria ou atualiza a separação do pedido. */
export async function salvarSeparacao(
  empresaId: string,
  vendaId: string,
  atual: Separacao | null,
  dados: Partial<
    Pick<Separacao, 'status' | 'itens_separados' | 'separado_por' | 'embalado_em' | 'embalado_por'>
  >,
): Promise<Separacao> {
  if (atual?.id) {
    return pb.collection('vendas_separacao').update<Separacao>(atual.id, dados, {
      requestKey: null,
    })
  }
  return pb.collection('vendas_separacao').create<Separacao>(
    {
      assinante_id: obterAssinanteIdAtivo(),
      empresa_id: empresaId,
      venda_id: vendaId,
      status: 'Em separação',
      ...dados,
    },
    { requestKey: null },
  )
}
