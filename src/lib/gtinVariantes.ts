/**
 * Variações de um código de barras lido pelo leitor.
 * O mesmo produto pode estar cadastrado com 12 dígitos (UPC-A) e o leitor
 * mandar 13 (EAN-13 com zero à esquerda), ou o contrário. O mesmo vale
 * para 13 x 14 dígitos (GTIN-14 com zero à esquerda).
 * Devolve o código original e, quando couber, a variação com/sem o zero.
 */
export function variantesGtin(codigo: string): string[] {
  const c = (codigo || '').trim().toUpperCase()
  if (!/^\d+$/.test(c)) return c ? [c] : []
  const lista = [c]
  if (c.length === 12 || c.length === 13) lista.push('0' + c)
  if ((c.length === 13 || c.length === 14) && c.startsWith('0')) lista.push(c.slice(1))
  return Array.from(new Set(lista))
}

/** Filtro PocketBase: gtin ou gtin_tributavel igual a alguma variação. */
export function filtroGtinVariantes(codigo: string): string {
  const v = variantesGtin(codigo).map((x) => x.replace(/['"\\]/g, ''))
  if (v.length === 0) return ''
  return '(' + v.map((x) => `gtin = '${x}' || gtin_tributavel = '${x}'`).join(' || ') + ')'
}
