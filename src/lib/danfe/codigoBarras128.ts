/**
 * Código de barras CODE-128C (só dígitos, quantidade par), usado na chave de acesso do DANFE.
 * Devolve um SVG pronto para colocar no HTML.
 */

// Larguras (barra, espaço, barra, espaço, barra, espaço) de cada símbolo 0..105; 106 = parada.
const PADROES = [
  '212222',
  '222122',
  '222221',
  '121223',
  '121322',
  '131222',
  '122213',
  '122312',
  '132212',
  '221213',
  '221312',
  '231212',
  '112232',
  '122132',
  '122231',
  '113222',
  '123122',
  '123221',
  '223211',
  '221132',
  '221231',
  '213212',
  '223112',
  '312131',
  '311222',
  '321122',
  '321221',
  '312212',
  '322112',
  '322211',
  '212123',
  '212321',
  '232121',
  '111323',
  '131123',
  '131321',
  '112313',
  '132113',
  '132311',
  '211313',
  '231113',
  '231311',
  '112133',
  '112331',
  '132131',
  '113123',
  '113321',
  '133121',
  '313121',
  '211331',
  '231131',
  '213113',
  '213311',
  '213131',
  '311123',
  '311321',
  '331121',
  '312113',
  '312311',
  '332111',
  '314111',
  '221411',
  '431111',
  '111224',
  '111422',
  '121124',
  '121421',
  '141122',
  '141221',
  '112214',
  '112412',
  '122114',
  '122411',
  '142112',
  '142211',
  '241211',
  '221114',
  '413111',
  '241112',
  '134111',
  '111242',
  '121142',
  '121241',
  '114212',
  '124112',
  '124211',
  '411212',
  '421112',
  '421211',
  '212141',
  '214121',
  '412121',
  '111143',
  '111341',
  '131141',
  '114113',
  '114311',
  '411113',
  '411311',
  '113141',
  '114131',
  '311141',
  '411131',
  '211412',
  '211214',
  '211232',
  '2331112',
]

export function simbolosCode128C(digitos: string): number[] {
  const d = digitos.replace(/\D/g, '')
  const par = d.length % 2 === 0 ? d : '0' + d
  const simbolos = [105]
  for (let i = 0; i < par.length; i += 2) simbolos.push(parseInt(par.substring(i, i + 2), 10))
  let soma = 105
  for (let i = 1; i < simbolos.length; i++) soma += simbolos[i] * i
  simbolos.push(soma % 103)
  simbolos.push(106)
  return simbolos
}

export function svgCode128C(digitos: string, altura = 40): string {
  const simbolos = simbolosCode128C(digitos)
  const larguras: number[] = []
  for (const s of simbolos) for (const ch of PADROES[s]) larguras.push(parseInt(ch, 10))
  const total = larguras.reduce((a, b) => a + b, 0)
  let x = 0
  let rects = ''
  larguras.forEach((w, i) => {
    if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w}" height="${altura}"/>`
    x += w
  })
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${altura}" ` +
    `preserveAspectRatio="none" style="width:100%;height:${altura}px" fill="#000">${rects}</svg>`
  )
}
