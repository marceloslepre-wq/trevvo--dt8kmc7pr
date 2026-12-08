/**
 * Bonificação dentro de uma nota de entrada de compra.
 *
 * Itens com CFOP x910 (bonificação, doação ou brinde) vêm na nota mas não são pagos: o valor
 * a pagar é o total da nota menos o valor bruto desses itens. O custo total da nota tem de
 * ser o que foi pago menos os créditos, então o valor da bonificação baixa o custo de algum
 * item:
 *  - ratear = true: de todos os itens, na proporção do custo de cada um;
 *  - ratear = false: dos itens escolhidos (recebe_bonificacao). Sem nenhum escolhido, dos
 *    próprios itens bonificados, que ficam com custo zero; o que sobrar (o crédito de ICMS
 *    deles) vai para os demais itens.
 *
 * A mesma conta está no hook pocketbase/hooks/nota_entrada_lancar.js (lançamento).
 * Mantenha as duas iguais.
 */

export interface ItemBonificacaoInput {
  id: string
  cfop_fornecedor?: string
  cfop_entrada?: string
  quantidade_estoque?: number
  valor_produto?: number
  valor_desconto?: number
  valor_frete?: number
  valor_seguro?: number
  valor_outras?: number
  valor_ipi?: number
  valor_icms_st?: number
  valor_fcp_st?: number
  custo_total_item?: number
  custo_unitario_estoque?: number
  recebe_bonificacao?: boolean
}

export interface ResultadoBonificacao {
  valorBonificacao: number
  /** custo líquido (depois dos créditos) de todos os itens antes da bonificação */
  custoTotalAntes: number
  porItem: Record<
    string,
    { bonificado: boolean; recebe: boolean; reducao: number; custoUnitNovo: number }
  >
}

export function ehCfopBonificacao(cfop?: string): boolean {
  return /^[1-7]910$/.test(String(cfop || '').replace(/\D/g, ''))
}

export function itemEhBonificado(it: ItemBonificacaoInput): boolean {
  return ehCfopBonificacao(it.cfop_fornecedor) || ehCfopBonificacao(it.cfop_entrada)
}

function valorBrutoItem(it: ItemBonificacaoInput): number {
  return (
    (it.valor_produto || 0) -
    (it.valor_desconto || 0) +
    (it.valor_frete || 0) +
    (it.valor_seguro || 0) +
    (it.valor_outras || 0) +
    (it.valor_ipi || 0) +
    (it.valor_icms_st || 0) +
    (it.valor_fcp_st || 0)
  )
}

function custoLiquidoItem(it: ItemBonificacaoInput): number {
  const q = it.quantidade_estoque || 0
  const total = it.custo_total_item || (it.custo_unitario_estoque || 0) * q
  return Math.max(0, total)
}

/** Valor da bonificação da nota (0 se a nota inteira é do tipo Bonificação). */
export function valorBonificacaoNota(itens: ItemBonificacaoInput[], tipoEntrada?: string): number {
  if (tipoEntrada === 'Bonificação') return 0
  const v = itens.filter(itemEhBonificado).reduce((acc, it) => acc + valorBrutoItem(it), 0)
  return Math.round(v * 100) / 100
}

export function calcularBonificacaoNota(
  itens: ItemBonificacaoInput[],
  ratear: boolean,
  tipoEntrada?: string,
): ResultadoBonificacao {
  const B = valorBonificacaoNota(itens, tipoEntrada)
  const liq: Record<string, number> = {}
  let T = 0
  for (const it of itens) {
    liq[it.id] = custoLiquidoItem(it)
    T += liq[it.id]
  }

  const algumEscolhido = itens.some((it) => it.recebe_bonificacao)
  const recebe = (it: ItemBonificacaoInput) =>
    ratear ? true : algumEscolhido ? !!it.recebe_bonificacao : itemEhBonificado(it)

  const reducao: Record<string, number> = {}
  for (const it of itens) reducao[it.id] = 0

  if (B > 0 && T > 0) {
    if (ratear) {
      const fator = Math.min(1, B / T)
      for (const it of itens) reducao[it.id] = liq[it.id] * fator
    } else {
      const R = itens.filter(recebe)
      const somaR = R.reduce((acc, it) => acc + liq[it.id], 0)
      let usado = 0
      if (somaR > 0) {
        for (const it of R) {
          reducao[it.id] = Math.min(liq[it.id], (B * liq[it.id]) / somaR)
          usado += reducao[it.id]
        }
      }
      const sobra = B - usado
      if (sobra > 0.005) {
        const O = itens.filter((it) => !recebe(it) && liq[it.id] > 0)
        const somaO = O.reduce((acc, it) => acc + liq[it.id], 0)
        if (somaO > 0) {
          for (const it of O) {
            reducao[it.id] = Math.min(liq[it.id], (sobra * liq[it.id]) / somaO)
          }
        }
      }
    }
  }

  const porItem: ResultadoBonificacao['porItem'] = {}
  for (const it of itens) {
    const q = it.quantidade_estoque || 0
    const novoTotal = Math.max(0, liq[it.id] - reducao[it.id])
    porItem[it.id] = {
      bonificado: itemEhBonificado(it),
      recebe: recebe(it),
      reducao: Math.round(reducao[it.id] * 100) / 100,
      custoUnitNovo: q > 0 ? Math.round((novoTotal / q) * 10000) / 10000 : 0,
    }
  }
  return { valorBonificacao: B, custoTotalAntes: Math.round(T * 100) / 100, porItem }
}
