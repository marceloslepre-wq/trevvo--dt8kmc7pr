/**
 * Impacto financeiro de compras (simulação de contas a pagar antes de comprar)
 *
 * - Duplicatas previstas do pedido: `pedidos_compra.parcelas_previstas` (editadas pelo comprador)
 *   ou, se vazio, geradas pela condição de pagamento a partir da previsão de entrega (ou emissão).
 * - Compras comprometidas = pedidos Aprovados, Enviados ou Parcialmente recebidos. Do parcialmente
 *   recebido entra só a fração ainda não recebida (o recebido já virou contas a pagar pela nota).
 * - Saldo projetado mensal = Fluxo de caixa (saldo + a receber - a pagar já lançados)
 *   menos outras compras comprometidas menos esta compra.
 */

import pb from '@/lib/pocketbase/client'
import {
  CondicaoPagamento,
  ParcelaCalculada,
  gerarParcelas,
  obterCondicaoPorId,
} from '@/services/condicoesPagamento'
import { apurarFluxoCaixa } from '@/services/fluxoCaixa'
import { montarFiltroEmpresas } from '@/services/filtroMultiempresa'
import type { PedidoCompra, PedidoCompraItem } from '@/services/pedidosCompra'

export interface ParcelaPrevista {
  numero: number
  data_vencimento: string // YYYY-MM-DD
  valor: number
}

export interface CompraPrevista {
  pedido_id: string
  numero: number
  empresa_id: string
  fornecedor_nome: string
  status: string
  data_vencimento: string
  valor: number
}

export interface MesImpacto {
  chave: string // YYYY-MM
  rotulo: string
  saldoInicial: number
  aReceber: number
  aPagar: number
  outrasCompras: number
  estaCompra: number
  saldoFinal: number
}

export interface ResultadoImpacto {
  meses: MesImpacto[]
  menorSaldo: number
  mesMenorSaldo: string
  totalEstaCompra: number
  totalOutrasCompras: number
}

export const STATUS_COMPRA_COMPROMETIDA = ['Aprovado', 'Enviado', 'Parcialmente recebido']

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

function hojeIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`
}

function arred(v: number): number {
  return Math.round((Number(v) || 0) * 100) / 100
}

/** Normaliza a lista gravada no pedido (JSON) */
export function normalizarParcelas(valor: unknown): ParcelaPrevista[] {
  if (!Array.isArray(valor)) return []
  const lista: ParcelaPrevista[] = []
  for (const p of valor as Array<Record<string, unknown>>) {
    const data = String(p?.data_vencimento || '').slice(0, 10)
    const v = arred(Number(p?.valor))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || v <= 0) continue
    lista.push({ numero: lista.length + 1, data_vencimento: data, valor: v })
  }
  return lista
}

/** Gera as duplicatas pela condição (sem condição: 1 parcela na data base). */
export function gerarParcelasPrevistas(
  condicao: CondicaoPagamento | null | undefined,
  valorTotal: number,
  dataBase?: string,
): ParcelaPrevista[] {
  const total = arred(valorTotal)
  if (total <= 0) return []
  const base = (dataBase || hojeIso()).slice(0, 10)
  if (!condicao) return [{ numero: 1, data_vencimento: base, valor: total }]
  const geradas: ParcelaCalculada[] = gerarParcelas(condicao, total, base)
  return geradas.map((p, i) => ({
    numero: i + 1,
    data_vencimento: p.data_vencimento,
    valor: arred(p.valor),
  }))
}

/** Data base das duplicatas: previsão de entrega, senão emissão, senão hoje. */
export function dataBaseParcelas(pedido: {
  data_previsao_entrega?: string
  data_emissao?: string
}): string {
  return (pedido.data_previsao_entrega || pedido.data_emissao || hojeIso()).slice(0, 10)
}

/**
 * Compras comprometidas (Aprovado / Enviado / Parcialmente recebido) das empresas informadas,
 * já explodidas em duplicatas previstas.
 */
export async function listarComprasPrevistas(params: {
  empresaIds: string[]
  excluirPedidoId?: string
}): Promise<CompraPrevista[]> {
  const ids = params.empresaIds.filter(Boolean)
  if (ids.length === 0) return []

  const filtroStatus = STATUS_COMPRA_COMPROMETIDA.map((s) => `status = '${s}'`).join(' || ')
  let filtro = `${montarFiltroEmpresas(ids)} && ativo = true && (${filtroStatus})`
  if (params.excluirPedidoId) filtro += ` && id != '${params.excluirPedidoId}'`

  const pedidos = await pb.collection('pedidos_compra').getFullList<PedidoCompra>({
    filter: filtro,
    expand: 'fornecedor_id,condicao_pagamento_id',
    requestKey: null,
  })
  if (pedidos.length === 0) return []

  // Fração ainda não recebida dos parcialmente recebidos (por valor dos itens)
  const fracao = new Map<string, number>()
  const parciais = pedidos.filter((p) => p.status === 'Parcialmente recebido')
  if (parciais.length > 0) {
    const filtroItens = parciais.map((p) => `pedido_id = '${p.id}'`).join(' || ')
    try {
      const itens = await pb.collection('pedidos_compra_itens').getFullList<PedidoCompraItem>({
        filter: `(${filtroItens}) && ativo != false`,
        fields: 'pedido_id,quantidade,quantidade_recebida,qtd_recebida,valor_total',
        requestKey: null,
      })
      const soma = new Map<string, { total: number; pendente: number }>()
      for (const it of itens) {
        const qtd = Number(it.quantidade || 0)
        const rec = Number(it.qtd_recebida ?? it.quantidade_recebida ?? 0)
        const valor = Number(it.valor_total || 0)
        const pend = qtd > 0 ? (valor * Math.max(0, qtd - rec)) / qtd : 0
        const atual = soma.get(it.pedido_id) || { total: 0, pendente: 0 }
        soma.set(it.pedido_id, { total: atual.total + valor, pendente: atual.pendente + pend })
      }
      for (const [pid, s] of soma) {
        fracao.set(pid, s.total > 0 ? Math.min(1, s.pendente / s.total) : 0)
      }
    } catch {
      // sem itens: considera o pedido inteiro
    }
  }

  const lista: CompraPrevista[] = []
  for (const p of pedidos) {
    const f = fracao.has(p.id) ? fracao.get(p.id)! : 1
    if (f <= 0) continue
    const rec = p as PedidoCompra & { parcelas_previstas?: unknown }
    let parcelas = normalizarParcelas(rec.parcelas_previstas)
    if (parcelas.length === 0) {
      parcelas = gerarParcelasPrevistas(
        p.expand?.condicao_pagamento_id || null,
        Number(p.valor_total || 0),
        dataBaseParcelas(p),
      )
    }
    const fornecedor =
      p.expand?.fornecedor_id?.nome_fantasia || p.expand?.fornecedor_id?.razao_social || ''
    for (const parc of parcelas) {
      lista.push({
        pedido_id: p.id,
        numero: p.numero,
        empresa_id: p.empresa_id,
        fornecedor_nome: fornecedor,
        status: p.status,
        data_vencimento: parc.data_vencimento,
        valor: arred(parc.valor * f),
      })
    }
  }
  return lista
}

/** Carrega a condição de pagamento (null se não houver). */
export async function carregarCondicao(id?: string): Promise<CondicaoPagamento | null> {
  if (!id) return null
  try {
    return await obterCondicaoPorId(id)
  } catch {
    return null
  }
}

/**
 * Saldo projetado mês a mês, de hoje até o mês da última duplicata (mínimo 3 meses).
 */
export async function calcularImpactoCompra(params: {
  empresaIds: string[]
  parcelas: ParcelaPrevista[]
  pedidoIdAtual?: string
}): Promise<ResultadoImpacto> {
  const hoje = hojeIso()
  const ultimaParcela = params.parcelas.reduce(
    (max, p) => (p.data_vencimento > max ? p.data_vencimento : max),
    hoje,
  )
  const minimo = new Date(hoje + 'T00:00:00')
  minimo.setMonth(minimo.getMonth() + 2)
  const fimRef = new Date(
    Math.max(minimo.getTime(), new Date(ultimaParcela + 'T00:00:00').getTime()),
  )
  const fimMes = new Date(fimRef.getFullYear(), fimRef.getMonth() + 1, 0)
  const dataFim = `${fimMes.getFullYear()}-${String(fimMes.getMonth() + 1).padStart(
    2,
    '0',
  )}-${String(fimMes.getDate()).padStart(2, '0')}`

  const [fluxo, outras] = await Promise.all([
    apurarFluxoCaixa({
      empresaIds: params.empresaIds,
      dataInicio: hoje,
      dataFim,
      agrupamento: 'mes',
      incluirVencidos: true,
    }),
    listarComprasPrevistas({
      empresaIds: params.empresaIds,
      excluirPedidoId: params.pedidoIdAtual,
    }),
  ])

  const meses: MesImpacto[] = []
  let ajusteAcumulado = 0
  let totalOutras = 0
  let totalEsta = 0
  fluxo.periodos.forEach((per, idx) => {
    const ini = per.dataInicioPeriodo.slice(0, 10)
    const fim = per.dataFimPeriodo.slice(0, 10)
    const primeiro = idx === 0
    const noPeriodo = (d: string) => (primeiro ? d <= fim : d >= ini && d <= fim)
    const outrasMes = arred(
      outras.filter((o) => noPeriodo(o.data_vencimento)).reduce((s, o) => s + o.valor, 0),
    )
    const estaMes = arred(
      params.parcelas.filter((p) => noPeriodo(p.data_vencimento)).reduce((s, p) => s + p.valor, 0),
    )
    const saldoInicial = arred(per.saldoInicial - ajusteAcumulado)
    ajusteAcumulado = arred(ajusteAcumulado + outrasMes + estaMes)
    totalOutras += outrasMes
    totalEsta += estaMes
    const chave = ini.slice(0, 7)
    const [ano, mes] = chave.split('-')
    meses.push({
      chave,
      rotulo: `${MESES[Number(mes) - 1] || mes}/${ano}`,
      saldoInicial,
      aReceber: arred(per.totalEntradas),
      aPagar: arred(per.totalSaidas),
      outrasCompras: outrasMes,
      estaCompra: estaMes,
      saldoFinal: arred(per.saldoFinalProjetado - ajusteAcumulado),
    })
  })

  let menorSaldo = Number.POSITIVE_INFINITY
  let mesMenorSaldo = ''
  for (const m of meses) {
    if (m.saldoFinal < menorSaldo) {
      menorSaldo = m.saldoFinal
      mesMenorSaldo = m.rotulo
    }
  }

  return {
    meses,
    menorSaldo: Number.isFinite(menorSaldo) ? menorSaldo : 0,
    mesMenorSaldo,
    totalEstaCompra: arred(totalEsta),
    totalOutrasCompras: arred(totalOutras),
  }
}
