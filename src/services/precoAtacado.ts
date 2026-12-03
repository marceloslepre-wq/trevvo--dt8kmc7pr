/**
 * Preço de atacado do produto (campos preco_atacado e qtd_minima_atacado).
 * Vale para todas as lojas: quando a quantidade do item chega à mínima e o preço de atacado é
 * menor que o preço de varejo da loja, o item passa a sair pelo preço de atacado.
 */
export interface ProdutoComAtacado {
  preco_atacado?: number | null
  qtd_minima_atacado?: number | null
}

/** O produto tem preço de atacado configurado? */
export function temPrecoAtacado(produto: ProdutoComAtacado | null | undefined): boolean {
  return !!produto && Number(produto.preco_atacado) > 0 && Number(produto.qtd_minima_atacado) > 0
}

/**
 * Preço unitário para a quantidade: o de atacado quando a quantidade chega à mínima e ele é
 * menor que o preço de varejo; senão o próprio preço de varejo.
 */
export function precoPorQuantidade(
  produto: ProdutoComAtacado | null | undefined,
  quantidade: number,
  precoVarejo: number,
): number {
  if (!produto || !temPrecoAtacado(produto)) return precoVarejo
  const atacado = Number(produto.preco_atacado)
  const minimo = Number(produto.qtd_minima_atacado)
  if (Number(quantidade) >= minimo && (precoVarejo <= 0 || atacado < precoVarejo)) return atacado
  return precoVarejo
}

/** Texto curto para mostrar no item quando o preço de atacado foi aplicado */
export function rotuloAtacado(produto: ProdutoComAtacado | null | undefined): string {
  if (!produto || !temPrecoAtacado(produto)) return ''
  const preco = Number(produto.preco_atacado).toFixed(2).replace('.', ',')
  return `Atacado: R$ ${preco} a partir de ${Number(produto.qtd_minima_atacado)}`
}
