import pb from '@/lib/pocketbase/client'
import type { VendaRascunhoPDV } from '@/services/pdv'

/**
 * Venda enviada para o caixa: o vendedor lança os itens no PDV dele e envia o carrinho
 * para o caixa com gaveta puxar e finalizar. Nada de venda/estoque/financeiro é gravado
 * aqui; a venda só nasce quando o caixa finaliza (fluxo normal do PDV).
 */

export type StatusVendaPendente = 'Pendente' | 'Puxada' | 'Finalizada' | 'Descartada'

export interface VendaPendentePDV {
  id: string
  assinante_id: string
  empresa_id: string
  status: StatusVendaPendente
  dados: VendaRascunhoPDV
  valor_total: number
  qtd_itens: number
  cliente_nome?: string
  vendedor_id?: string
  vendedor_nome?: string
  terminal_origem_id?: string
  terminal_origem_nome?: string
  operador_origem_id?: string
  operador_origem_nome?: string
  puxada_por_id?: string
  puxada_por_nome?: string
  venda_id?: string
  created: string
  updated: string
}

export interface EnviarParaCaixaInput {
  assinante_id: string
  empresa_id: string
  dados: VendaRascunhoPDV
  valor_total: number
  cliente_nome?: string
  vendedor_id?: string
  vendedor_nome?: string
  terminal_origem_id?: string
  terminal_origem_nome?: string
  operador_origem_id?: string
  operador_origem_nome?: string
}

export async function enviarVendaParaCaixa(input: EnviarParaCaixaInput): Promise<VendaPendentePDV> {
  if (!input.assinante_id) throw new Error('Assinante não identificado. Saia e entre de novo.')
  if (!input.dados.itens || input.dados.itens.length === 0) {
    throw new Error('Adicione ao menos um produto antes de enviar para o caixa.')
  }
  const qtd = input.dados.itens.reduce((acc, it) => acc + (Number(it.quantidade) || 0), 0)
  return await pb.collection('pdv_vendas_pendentes').create<VendaPendentePDV>(
    {
      assinante_id: input.assinante_id,
      empresa_id: input.empresa_id,
      status: 'Pendente',
      dados: input.dados,
      valor_total: Number(input.valor_total.toFixed(2)),
      qtd_itens: qtd,
      cliente_nome: input.cliente_nome || '',
      vendedor_id: input.vendedor_id || '',
      vendedor_nome: input.vendedor_nome || '',
      terminal_origem_id: input.terminal_origem_id || '',
      terminal_origem_nome: input.terminal_origem_nome || '',
      operador_origem_id: input.operador_origem_id || '',
      operador_origem_nome: input.operador_origem_nome || '',
    },
    { requestKey: null },
  )
}

/** Vendas aguardando o caixa (Pendente) e as já abertas por um caixa mas não finalizadas (Puxada). */
export async function listarVendasPendentes(empresaId: string): Promise<VendaPendentePDV[]> {
  if (!empresaId) return []
  return await pb.collection('pdv_vendas_pendentes').getFullList<VendaPendentePDV>({
    filter: `empresa_id = '${empresaId}' && (status = 'Pendente' || status = 'Puxada')`,
    sort: 'created',
    requestKey: null,
  })
}

export async function contarVendasPendentes(empresaId: string): Promise<number> {
  if (!empresaId) return 0
  const res = await pb.collection('pdv_vendas_pendentes').getList(1, 1, {
    filter: `empresa_id = '${empresaId}' && status = 'Pendente'`,
    requestKey: null,
  })
  return res.totalItems
}

/** Marca como puxada pelo caixa. Recusa se outra pessoa já finalizou ou descartou. */
export async function puxarVendaPendente(
  id: string,
  usuario: { id?: string; nome?: string },
): Promise<VendaPendentePDV> {
  const atual = await pb
    .collection('pdv_vendas_pendentes')
    .getOne<VendaPendentePDV>(id, { requestKey: null })
  if (atual.status === 'Finalizada' || atual.status === 'Descartada') {
    throw new Error(`Esta venda já foi ${atual.status.toLowerCase()}. Atualize a lista.`)
  }
  return await pb.collection('pdv_vendas_pendentes').update<VendaPendentePDV>(
    id,
    {
      status: 'Puxada',
      puxada_por_id: usuario.id || '',
      puxada_por_nome: usuario.nome || '',
    },
    { requestKey: null },
  )
}

export async function concluirVendaPendente(id: string, vendaId: string): Promise<void> {
  await pb
    .collection('pdv_vendas_pendentes')
    .update(id, { status: 'Finalizada', venda_id: vendaId }, { requestKey: null })
}

/** Devolve para a fila (o caixa cancelou o atendimento sem finalizar). */
export async function devolverVendaPendenteParaFila(id: string): Promise<void> {
  await pb
    .collection('pdv_vendas_pendentes')
    .update(
      id,
      { status: 'Pendente', puxada_por_id: '', puxada_por_nome: '' },
      { requestKey: null },
    )
}

export async function descartarVendaPendente(id: string): Promise<void> {
  await pb
    .collection('pdv_vendas_pendentes')
    .update(id, { status: 'Descartada' }, { requestKey: null })
}
