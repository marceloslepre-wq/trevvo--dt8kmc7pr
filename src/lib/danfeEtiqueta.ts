import pb from '@/lib/pocketbase/client'

/**
 * DANFE simplificado em formato de etiqueta 10x15 (NF-e modelo 55 autorizada).
 * Gera uma página por nota numa janela nova e abre a impressão.
 * O código de barras da chave (CODE-128C) é desenhado aqui mesmo, em SVG, sem biblioteca externa.
 */

/** Padrões CODE-128 (1 = barra, 0 = espaço), índices 0..106. */
const BARRAS_128 = [
  '11011001100',
  '11001101100',
  '11001100110',
  '10010011000',
  '10010001100',
  '10001001100',
  '10011001000',
  '10011000100',
  '10001100100',
  '11001001000',
  '11001000100',
  '11000100100',
  '10110011100',
  '10011011100',
  '10011001110',
  '10111001100',
  '10011101100',
  '10011100110',
  '11001110010',
  '11001011100',
  '11001001110',
  '11011100100',
  '11001110100',
  '11101101110',
  '11101001100',
  '11100101100',
  '11100100110',
  '11101100100',
  '11100110100',
  '11100110010',
  '11011011000',
  '11011000110',
  '11000110110',
  '10100011000',
  '10001011000',
  '10001000110',
  '10110001000',
  '10001101000',
  '10001100010',
  '11010001000',
  '11000101000',
  '11000100010',
  '10110111000',
  '10110001110',
  '10001101110',
  '10111011000',
  '10111000110',
  '10001110110',
  '11101110110',
  '11010001110',
  '11000101110',
  '11011101000',
  '11011100010',
  '11011101110',
  '11101011000',
  '11101000110',
  '11100010110',
  '11101101000',
  '11101100010',
  '11100011010',
  '11101111010',
  '11001000010',
  '11110001010',
  '10100110000',
  '10100001100',
  '10010110000',
  '10010000110',
  '10000101100',
  '10000100110',
  '10110010000',
  '10110000100',
  '10011010000',
  '10011000010',
  '10000110100',
  '10000110010',
  '11000010010',
  '11001010000',
  '11110111010',
  '11000010100',
  '10001111010',
  '10100111100',
  '10010111100',
  '10010011110',
  '10111100100',
  '10011110100',
  '10011110010',
  '11110100100',
  '11110010100',
  '11110010010',
  '11011011110',
  '11011110110',
  '11110110110',
  '10101111000',
  '10100011110',
  '10001011110',
  '10111101000',
  '10111100010',
  '11110101000',
  '11110100010',
  '10111011110',
  '10111101110',
  '11101011110',
  '11110101110',
  '11010000100',
  '11010010000',
  '11010011100',
  '1100011101011',
]

/** Desenha em SVG a sequência de valores CODE-128 (start, dados, checksum, stop). */
function svgDeValores(valores: number[], alturaMm: number): string {
  let soma = valores[0]
  for (let i = 1; i < valores.length; i++) soma += valores[i] * i
  const todos = [...valores, soma % 103, 106]
  const bits = todos.map((v) => BARRAS_128[v]).join('')
  const quieta = 10
  const total = bits.length + quieta * 2
  let rects = ''
  let x = 0
  while (x < bits.length) {
    if (bits[x] === '1') {
      let w = 1
      while (bits[x + w] === '1') w++
      rects += `<rect x="${x + quieta}" y="0" width="${w}" height="100"/>`
      x += w
    } else x++
  }
  return `<svg class="bc" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} 100" preserveAspectRatio="none" style="height:${alturaMm}mm" shape-rendering="crispEdges">${rects}</svg>`
}

/** SVG CODE-128C de uma sequência com quantidade par de dígitos (chave de 44 dígitos). */
export function svgCode128C(digitos: string, alturaMm = 15): string {
  const d = (digitos || '').replace(/\D/g, '')
  if (d.length === 0 || d.length % 2 !== 0) return ''
  const valores = [105]
  for (let i = 0; i < d.length; i += 2) valores.push(Number(d.slice(i, i + 2)))
  return svgDeValores(valores, alturaMm)
}

/** SVG CODE-128B (texto ASCII 32..126), ex.: "P272" do pedido. */
export function svgCode128B(texto: string, alturaMm = 12): string {
  const t = (texto || '').replace(/[^\x20-\x7E]/g, '')
  if (!t) return ''
  const valores = [104]
  for (const ch of t) valores.push(ch.charCodeAt(0) - 32)
  return svgDeValores(valores, alturaMm)
}

interface Empresa {
  razao_social?: string
  nome_fantasia?: string
  cnpj?: string
  inscricao_estadual?: string
  logradouro?: string
  numero?: string
  bairro?: string
  municipio?: string
  uf?: string
  cep?: string
}

interface Cliente {
  nome_razao_social?: string
  cpf_cnpj?: string
  inscricao_estadual?: string
  logradouro?: string
  numero?: string
  complemento?: string
  bairro?: string
  municipio?: string
  uf?: string
  cep?: string
}

interface Venda {
  numero?: number
  pedido_marketplace?: string
  canal_externo?: string
  entrega_cep?: string
  entrega_logradouro?: string
  entrega_numero?: string
  entrega_complemento?: string
  entrega_bairro?: string
  entrega_municipio?: string
  entrega_uf?: string
  expand?: { cliente_id?: Cliente }
}

interface Documento {
  id: string
  venda_id: string
  modelo: string
  numero: number
  serie: string
  chave_acesso: string
  protocolo: string
  data_emissao: string
  data_autorizacao: string
  destinatario_nome: string
  destinatario_cpf_cnpj: string
  destinatario_uf: string
  valor_total: number
  expand?: { empresa_id?: Empresa; venda_id?: Venda }
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const soDigitos = (v: string) => (v || '').replace(/\D/g, '')

const fmtDoc = (v: string) => {
  const d = soDigitos(v)
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  return v || ''
}

const fmtCep = (v: string) => {
  const d = soDigitos(v)
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : v || ''
}

/** "2026-12-01 10:08:45.000Z" -> "01/12/2026 07:08" (hora local) */
const fmtDataHora = (v: string) => {
  if (!v) return ''
  const d = new Date(v.replace(' ', 'T'))
  if (isNaN(d.getTime())) return v
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const fmtValor = (v: number) =>
  (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const paginaDaNota = (d: Documento) => {
  const emp = d.expand?.empresa_id || {}
  const venda = d.expand?.venda_id || {}
  const cli = venda.expand?.cliente_id || {}
  const chave = soDigitos(d.chave_acesso)
  const chaveFmt = chave.replace(/(\d{4})(?=\d)/g, '$1 ')
  const entrega = venda.entrega_logradouro
    ? {
        logradouro: venda.entrega_logradouro,
        numero: venda.entrega_numero,
        complemento: venda.entrega_complemento,
        bairro: venda.entrega_bairro,
        municipio: venda.entrega_municipio,
        uf: venda.entrega_uf,
        cep: venda.entrega_cep,
      }
    : cli
  const enderecoEmit = [emp.logradouro, emp.numero].filter(Boolean).join(', ')
  const enderecoDest = [entrega.logradouro, entrega.numero].filter(Boolean).join(', ')
  const pedido = [
    venda.numero ? `Pedido nº ${venda.numero}` : '',
    venda.canal_externo || '',
    venda.pedido_marketplace || '',
  ]
    .filter(Boolean)
    .join(' · ')
  return `
<section class="etq">
  <div class="tit">DANFE SIMPLIFICADO - ETIQUETA</div>
  <div class="box">
    <div class="lbl">Chave de acesso</div>
    ${svgCode128C(chave)}
    <div class="chave">${esc(chaveFmt)}</div>
  </div>
  <div class="box">
    <div class="lbl">Protocolo de autorização de uso</div>
    <div class="v">${esc(d.protocolo)} &nbsp; ${esc(fmtDataHora(d.data_autorizacao || d.data_emissao))}</div>
  </div>
  <div class="box">
    <div class="lbl">Emitente</div>
    <div class="v b">${esc(emp.razao_social || emp.nome_fantasia)}</div>
    <div class="v">CNPJ: ${esc(fmtDoc(emp.cnpj || ''))} &nbsp; IE: ${esc(emp.inscricao_estadual)}</div>
    <div class="v">${esc(enderecoEmit)}${emp.bairro ? ' - ' + esc(emp.bairro) : ''}</div>
    <div class="v">${esc(fmtCep(emp.cep || ''))} ${esc(emp.municipio)} - ${esc(emp.uf)}</div>
  </div>
  <div class="box grid">
    <div><div class="lbl">Série</div><div class="v b">${esc(d.serie)}</div></div>
    <div><div class="lbl">Número</div><div class="v b">${esc(d.numero)}</div></div>
    <div><div class="lbl">Emissão</div><div class="v">${esc(fmtDataHora(d.data_emissao))}</div></div>
    <div><div class="lbl">Tipo</div><div class="v">1 - Saída</div></div>
  </div>
  <div class="box">
    <div class="lbl">Destinatário</div>
    <div class="v b">${esc(d.destinatario_nome || cli.nome_razao_social)}</div>
    <div class="v">CPF/CNPJ: ${esc(fmtDoc(d.destinatario_cpf_cnpj || cli.cpf_cnpj || ''))}${
      cli.inscricao_estadual ? ' &nbsp; IE: ' + esc(cli.inscricao_estadual) : ''
    }</div>
    <div class="v">${esc(enderecoDest)}${entrega.complemento ? ' - ' + esc(entrega.complemento) : ''}</div>
    <div class="v">${esc(entrega.bairro)}</div>
    <div class="v">${esc(fmtCep(entrega.cep || ''))} ${esc(entrega.municipio)} - ${esc(
      entrega.uf || d.destinatario_uf,
    )}</div>
  </div>
  <div class="box grid2">
    <div><div class="lbl">Valor total da nota</div><div class="v b">${esc(fmtValor(d.valor_total))}</div></div>
    <div><div class="lbl">Referência</div><div class="v">${esc(pedido)}</div></div>
  </div>${
    venda.numero
      ? `
  <div class="box ped">
    <div class="lbl">Pedido Trevvo (bipe para abrir o pedido)</div>
    ${svgCode128B('P' + venda.numero, 11)}
    <div class="pednum">PEDIDO ${esc(venda.numero)}</div>
  </div>`
      : ''
  }
</section>`
}

const CSS = `
@page { size: 100mm 150mm; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
.etq { width: 100mm; height: 150mm; padding: 4mm; page-break-after: always; overflow: hidden;
  display: flex; flex-direction: column; gap: 1.5mm; }
.etq:last-child { page-break-after: auto; }
.tit { text-align: center; font-weight: bold; font-size: 11pt; border: 1px solid #000; padding: 1mm; }
.box { border: 1px solid #000; padding: 1.2mm 1.8mm; }
.lbl { font-size: 6.5pt; text-transform: uppercase; color: #333; }
.v { font-size: 8.5pt; line-height: 1.25; }
.b { font-weight: bold; font-size: 9.5pt; }
.bc { width: 100%; display: block; margin-top: 0.8mm; fill: #000; }
.chave { font-family: 'Courier New', monospace; font-size: 7pt; white-space: nowrap; text-align: center; margin-top: 0.8mm; }
.grid { display: grid; grid-template-columns: 1fr 1.4fr 2fr 1.3fr; gap: 1.5mm; }
.ped .bc { width: 55%; margin: 0.8mm auto 0; }
.pednum { text-align: center; font-weight: bold; font-size: 10pt; margin-top: 0.5mm; }
.grid2 { display: grid; grid-template-columns: 1fr 1.6fr; gap: 1.5mm; }
@media screen { body { background: #eee; } .etq { background: #fff; margin: 4mm auto; } }
`

/**
 * Imprime o DANFE simplificado (etiqueta 10x15) das NF-e autorizadas das vendas informadas.
 * Retorna quantas notas foram para a impressão.
 */
export async function imprimirDanfeEtiquetas(vendaIds: string[]): Promise<number> {
  const ids = Array.from(new Set(vendaIds.filter(Boolean)))
  if (ids.length === 0) return 0
  // Abre a janela antes de buscar os dados para o navegador não bloquear o pop-up.
  const janela = window.open('', '_blank')
  if (janela) {
    janela.document.write('<p style="font-family:Arial;padding:16px">Gerando etiquetas...</p>')
  }
  try {
    const docs: Documento[] = []
    for (let i = 0; i < ids.length; i += 40) {
      const lote = ids.slice(i, i + 40)
      const filtroIds = lote.map((id) => `venda_id = '${id}'`).join(' || ')
      const recs = await pb.collection('documentos_fiscais').getFullList<Documento>({
        filter: `(${filtroIds}) && modelo = '55' && status = 'Autorizada'`,
        expand: 'empresa_id',
        sort: 'numero',
        requestKey: null,
      })
      docs.push(...recs)
    }
    // Uma nota por venda (a mais recente), na ordem pedida
    const porVenda = new Map<string, Documento>()
    for (const d of docs) {
      const atual = porVenda.get(d.venda_id)
      if (!atual || (d.data_autorizacao || '') > (atual.data_autorizacao || '')) {
        porVenda.set(d.venda_id, d)
      }
    }
    const lista = ids.map((id) => porVenda.get(id)).filter(Boolean) as Documento[]
    // venda_id em documentos_fiscais é texto (não relação): busca as vendas à parte
    const vendas = new Map<string, Venda>()
    for (let i = 0; i < lista.length; i += 40) {
      const lote = lista.slice(i, i + 40)
      const recs = await pb.collection('vendas').getFullList<Venda & { id: string }>({
        filter: lote.map((d) => `id = '${d.venda_id}'`).join(' || '),
        expand: 'cliente_id',
        requestKey: null,
      })
      for (const v of recs) vendas.set(v.id, v)
    }
    for (const d of lista) {
      const v = vendas.get(d.venda_id)
      if (v) d.expand = { ...(d.expand || {}), venda_id: v }
    }
    if (!janela) return lista.length
    if (lista.length === 0) {
      janela.document.body.innerHTML =
        '<p style="font-family:Arial;padding:16px">Nenhuma NF-e autorizada nesses pedidos.</p>'
      return 0
    }
    const html = `<!doctype html><html lang="pt-BR" translate="no"><head><meta charset="utf-8">
<meta name="google" content="notranslate">
<title>DANFE etiqueta</title><style>${CSS}</style>
</head><body class="notranslate">
${lista.map(paginaDaNota).join('\n')}
<script>
window.addEventListener('load', function () {
  setTimeout(function () { window.focus(); window.print(); }, 300);
});
</script>
</body></html>`
    janela.document.open()
    janela.document.write(html)
    janela.document.close()
    return lista.length
  } catch (err) {
    if (janela) janela.close()
    throw err
  }
}
