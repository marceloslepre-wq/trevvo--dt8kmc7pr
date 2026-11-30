/**
 * DANFE NFC-e (modelo 65) em formato de cupom 80 mm, gerado a partir do XML autorizado,
 * com QR Code e consulta pela chave (dados do grupo infNFeSupl).
 */
import { qrCodeDataUrl } from './qrCode'
import {
  OpcoesDanfe,
  cep,
  chaveFormatada,
  dataHora,
  documento,
  el,
  els,
  esc,
  moeda,
  num,
  paginaHtml,
  parseXml,
  quantidade,
  t,
  tf,
} from './comum'

const FORMAS: Record<string, string> = {
  '01': 'Dinheiro',
  '02': 'Cheque',
  '03': 'Cartão de Crédito',
  '04': 'Cartão de Débito',
  '05': 'Crédito Loja',
  '10': 'Vale Alimentação',
  '11': 'Vale Refeição',
  '12': 'Vale Presente',
  '13': 'Vale Combustível',
  '15': 'Boleto Bancário',
  '16': 'Depósito Bancário',
  '17': 'PIX',
  '18': 'Transferência bancária',
  '19': 'Programa de fidelidade',
  '20': 'PIX',
  '90': 'Sem pagamento',
  '99': 'Outros',
}

const CSS = `
@page{size:80mm auto;margin:2mm}
*{box-sizing:border-box}
body{margin:0;background:#e5e7eb;font-family:Arial,Helvetica,sans-serif;color:#000}
.cupom{width:76mm;margin:10px auto;background:#fff;padding:2mm;font-size:8pt;position:relative}
@media print{body{background:#fff}.cupom{margin:0;width:76mm;padding:0}}
.cen{text-align:center}.dir{text-align:right}
.sep{border-top:1px dashed #000;margin:4px 0}
b{font-weight:bold}
table{width:100%;border-collapse:collapse;font-size:7pt}
th{font-weight:bold;text-align:left;border-bottom:1px solid #000}
td{vertical-align:top;padding:1px 2px 1px 0}
.tot td{font-size:8pt;padding:1px 0}
.qr{display:block;margin:4px auto;width:32mm;height:32mm;image-rendering:pixelated}
.chave{font-size:7.5pt;word-break:break-all}
.marca{position:absolute;top:30%;left:0;right:0;text-align:center;font-size:28pt;font-weight:bold;color:rgba(220,38,38,.35);transform:rotate(-30deg);pointer-events:none}
`

export async function htmlDanfeNfce(xml: string, opcoes: OpcoesDanfe = {}): Promise<string> {
  const doc = parseXml(xml)
  const inf = el(doc, 'infNFe')
  if (!inf) throw new Error('XML sem infNFe.')
  const chave = (inf.getAttribute('Id') || '').replace(/\D/g, '')
  const ide = el(inf, 'ide')
  const emit = el(inf, 'emit')
  const ender = el(emit, 'enderEmit')
  const dest = el(inf, 'dest')
  const tot = el(inf, 'ICMSTot')
  const prot = el(doc, 'infProt')
  const supl = el(doc, 'infNFeSupl')
  const infAdic = el(inf, 'infAdic')
  const homolog = t(ide, 'tpAmb') === '2'
  const contingencia = t(ide, 'tpEmis') === '9'

  const dets = els(inf, 'det')
  const itens = dets
    .map((det, i) => {
      const p = el(det, 'prod')
      return `<tr><td>${String(i + 1).padStart(3, '0')}</td><td>${esc(t(p, 'cProd'))}</td><td colspan="4">${esc(
        t(p, 'xProd'),
      )}</td></tr>
      <tr><td></td><td></td><td class="dir">${esc(quantidade(t(p, 'qCom')))}</td><td>${esc(
        t(p, 'uCom'),
      )}</td><td class="dir">x ${esc(moeda(t(p, 'vUnCom')))}</td><td class="dir">${esc(
        moeda(t(p, 'vProd')),
      )}</td></tr>`
    })
    .join('')

  const desconto = num(t(tot, 'vDesc'))
  const acrescimo = num(t(tot, 'vFrete')) + num(t(tot, 'vSeg')) + num(t(tot, 'vOutro'))
  const pagamentos = els(inf, 'detPag')
    .map(
      (p) =>
        `<tr><td>${esc(FORMAS[t(p, 'tPag')] || t(p, 'xPag') || t(p, 'tPag'))}</td><td class="dir">${esc(
          moeda(t(p, 'vPag')),
        )}</td></tr>`,
    )
    .join('')
  const troco = t(el(inf, 'pag'), 'vTroco')

  const destDoc = dest ? tf(dest, 'CPF') || tf(dest, 'CNPJ') || tf(dest, 'idEstrangeiro') : ''
  const enderDest = el(dest, 'enderDest')
  const consumidor = destDoc
    ? `<b>CONSUMIDOR</b> - ${tf(dest, 'CNPJ') ? 'CNPJ' : 'CPF'}: ${esc(documento(destDoc))}${
        t(dest, 'xNome') ? `<br>${esc(t(dest, 'xNome'))}` : ''
      }${
        enderDest
          ? `<br>${esc(`${t(enderDest, 'xLgr')}, ${t(enderDest, 'nro')}, ${t(enderDest, 'xBairro')}, ${t(enderDest, 'xMun')} - ${t(enderDest, 'UF')}`)}`
          : ''
      }`
    : '<b>CONSUMIDOR NÃO IDENTIFICADO</b>'

  const emissao = dataHora(t(ide, 'dhEmi'))
  const autorizacao = dataHora(t(prot, 'dhRecbto'))
  const qrTexto = t(supl, 'qrCode')
  let qrImg = ''
  if (qrTexto) {
    try {
      qrImg = `<img class="qr" alt="QR Code" src="${await qrCodeDataUrl(qrTexto)}">`
    } catch {
      qrImg = '<div class="cen">(QR Code indisponível sem internet)</div>'
    }
  }
  const vTrib = t(tot, 'vTotTrib')
  const textoAdic = [t(infAdic, 'infAdFisco'), t(infAdic, 'infCpl')].filter(Boolean).join(' ')

  const corpo = `<div class="cupom">
  ${opcoes.cancelada ? '<div class="marca">CANCELADA</div>' : ''}
  <div class="cen"><b>${esc(t(emit, 'xNome'))}</b><br>
  CNPJ: ${esc(documento(tf(emit, 'CNPJ')))} IE: ${esc(t(emit, 'IE'))}<br>
  ${esc(`${t(ender, 'xLgr')}, ${t(ender, 'nro')} - ${t(ender, 'xBairro')} - ${t(ender, 'xMun')} - ${t(ender, 'UF')} ${cep(t(ender, 'CEP'))}`)}</div>
  <div class="sep"></div>
  <div class="cen"><b>DANFE NFC-e - Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica</b></div>
  ${homolog ? '<div class="cen"><b>EMITIDA EM AMBIENTE DE HOMOLOGAÇÃO - SEM VALOR FISCAL</b></div>' : ''}
  ${contingencia ? '<div class="cen"><b>EMITIDA EM CONTINGÊNCIA</b></div>' : ''}
  <div class="sep"></div>
  <table><thead><tr><th>#</th><th>Código</th><th class="dir">Qtde</th><th>Un</th><th class="dir">Vl Unit</th><th class="dir">Vl Total</th></tr></thead>
  <tbody>${itens}</tbody></table>
  <div class="sep"></div>
  <table class="tot">
    <tr><td>Qtde. total de itens</td><td class="dir">${dets.length}</td></tr>
    <tr><td>Valor total R$</td><td class="dir">${esc(moeda(t(tot, 'vProd')))}</td></tr>
    ${desconto > 0 ? `<tr><td>Desconto R$</td><td class="dir">${esc(moeda(desconto))}</td></tr>` : ''}
    ${acrescimo > 0 ? `<tr><td>Acréscimos R$</td><td class="dir">${esc(moeda(acrescimo))}</td></tr>` : ''}
    <tr><td><b>Valor a pagar R$</b></td><td class="dir"><b>${esc(moeda(t(tot, 'vNF')))}</b></td></tr>
    <tr><td><b>FORMA DE PAGAMENTO</b></td><td class="dir"><b>VALOR PAGO R$</b></td></tr>
    ${pagamentos}
    ${troco && num(troco) > 0 ? `<tr><td>Troco R$</td><td class="dir">${esc(moeda(troco))}</td></tr>` : ''}
  </table>
  <div class="sep"></div>
  <div class="cen"><b>Consulte pela Chave de Acesso em</b><br>${esc(t(supl, 'urlChave'))}<br>
  <span class="chave">${esc(chaveFormatada(chave))}</span></div>
  <div class="sep"></div>
  <div class="cen">${consumidor}</div>
  <div class="sep"></div>
  <div class="cen"><b>NFC-e nº ${esc(t(ide, 'nNF'))} Série ${esc(t(ide, 'serie'))} ${esc(emissao.data)} ${esc(emissao.hora)}</b><br>
  Protocolo de autorização: ${esc(t(prot, 'nProt'))}<br>
  Data de autorização: ${esc(autorizacao.data)} ${esc(autorizacao.hora)}</div>
  ${qrImg}
  ${vTrib ? `<div class="cen">Tributos totais incidentes (Lei Federal 12.741/2012): R$ ${esc(moeda(vTrib))}</div>` : ''}
  ${textoAdic ? `<div class="sep"></div><div style="font-size:7pt">${esc(textoAdic)}</div>` : ''}
  <div class="sep"></div>
  <div class="cen" style="font-size:6.5pt;color:#444">${esc(opcoes.rodape || '')}${opcoes.rodape ? '<br>' : ''}Impresso em ${esc(new Date().toLocaleString('pt-BR'))}</div>
</div>`
  return paginaHtml(`DANFE NFC-e ${t(ide, 'nNF')}`, CSS, corpo)
}
