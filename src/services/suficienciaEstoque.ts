import pb from '@/lib/pocketbase/client'
import { ObjetoFiltrosRelatorio } from '@/services/relatorios'

/**
 * Compras > Suficiência de Estoque.
 * O cálculo e as detecções (venda atípica, queda/parada, dias sem estoque) ficam no backend
 * (hook compras_suficiencia_estoque.js). O agente "analista-de-compras" só é chamado
 * quando o comprador clica em "Analisar com o agente".
 */

export interface VendaAtipica {
  tipo: 'pedido'
  venda_numero: number
  dia: string
  quantidade: number
  cliente: string
  canal: string
  mediana_outros: number
}

export interface ItemSuficiencia {
  produto_id: string
  codigo: number
  descricao: string
  unidade_sigla: string
  grupo_nome: string
  categoria_nome: string
  marca_nome: string
  fornecedor_id: string
  fornecedor_nome: string
  estoque_minimo: number
  vendido: number
  devolvido: number
  qtd_vendas: number
  media_dia: number
  estoque_atual: number
  em_pedido: number
  suficiencia_dias: number | null
  dias_sem_estoque: number
  dias_com_estoque: number
  ultima_venda: string
  vendido_recorrente: number
  media_ajustada: number
  media_primeira_metade: number
  media_segunda_metade: number
  tendencia: 'estavel' | 'queda' | 'parada' | 'alta'
  vendas_atipicas: VendaAtipica[]
  concentracao_cliente: { cliente: string; quantidade: number; percentual: number } | null
  sugestao_simples: number
  sugestao_sistema: number
  ajustada: boolean
  precisa_analise: boolean
  motivos: string[]
  custo_unitario: number
}

export interface ParametrosSuficiencia {
  data_inicio: string
  data_fim: string
  dias_periodo: number
  dias_cobertura: number
  prazo_entrega: number
}

export interface ResultadoSuficiencia {
  sucesso: boolean
  parametros: ParametrosSuficiencia
  produtos: ItemSuficiencia[]
}

export interface SugestaoAgente {
  produto_id: string
  quantidade: number
  interpretou: boolean
  explicacao: string
}

export async function obterSuficienciaEstoque(params: {
  filtros: ObjetoFiltrosRelatorio
  dias_cobertura: number
  prazo_entrega: number
}): Promise<ResultadoSuficiencia> {
  return pb.send<ResultadoSuficiencia>('/backend/v1/compras/suficiencia-estoque', {
    method: 'POST',
    body: params,
  })
}

/** Manda os produtos ao agente em lotes de 30 (limite da rota). */
export async function analisarComAgente(
  parametros: ParametrosSuficiencia,
  produtos: ItemSuficiencia[],
  aoProgredir?: (feitos: number, total: number) => void,
): Promise<SugestaoAgente[]> {
  const todas: SugestaoAgente[] = []
  for (let i = 0; i < produtos.length; i += 30) {
    const lote = produtos.slice(i, i + 30)
    const res = await pb.send<{ sucesso: boolean; sugestoes: SugestaoAgente[] }>(
      '/backend/v1/compras/suficiencia-estoque/agente',
      { method: 'POST', body: { parametros, produtos: lote } },
    )
    todas.push(...(res.sugestoes || []))
    aoProgredir?.(Math.min(i + 30, produtos.length), produtos.length)
  }
  return todas
}
