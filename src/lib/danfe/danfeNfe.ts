/**
 * DANFE da NF-e (modelo 55), retrato A4, gerado no navegador a partir do XML autorizado.
 * Layout no padrão do Manual de Orientação (canhoto, emitente, chave com código de barras,
 * destinatário, fatura, impostos, transportador, produtos e dados adicionais).
 */
import { svgCode128C } from './codigoBarras128'
import {
  OpcoesDanfe,
  cep,
  chaveFormatada,
  dataHora,
  documento,
  el,
  els,
  esc,
  fone,
  moeda,
  paginaHtml,
  parseXml,
  quantidade,
  t,
  tf,
} from './comum'

const MOD_FRETE: Record<string, string> = {
  '0': '0 - Por conta do Emitente',
  '1': '1 - Por conta do Destinatário',
  '2': '2 - Por conta de Terceiros',
  '3': '3 - Próprio Remetente',
  '4': '4 - Próprio Destinatário',
  '9': '9 - Sem Frete',
}

const CSS = `
@page{size:A4 portrait;margin:6mm}
*{box-sizing:border-box}
body{margin:0;background:#e5e7eb;font-family:Arial,Helvetica,sans-serif;color:#000}
.folha{width:198mm;margin:10px auto;background:#fff;padding:3mm;position:relative}
@media print{body{background:#fff}.folha{margin:0;padding:0;width:auto}}
.lin{display:flex;width:100%}
.cx{border:1px solid #000;margin:-1px 0 0 -1px;padding:1px 3px;min-height:7.5mm;overflow:hidden}
.cx .r{font-size:5.5pt;text-transform:uppercase;display:block;white-space:nowrap}
.cx .v{font-size:8pt;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dir{text-align:right}.cen{text-align:center}
.tit{font-size:7pt;font-weight:bold;margin:3px 0 1px;text-transform:uppercase}
.canhoto{border-bottom:1px dashed #000;padding-bottom:3px;margin-bottom:4px}
.canhoto .r{white-space:normal}
.emit .v{white-space:normal}
.danfe-box{text-align:center}
.danfe-box b{font-size:13pt}
.chave .v{font-size:7.6pt;letter-spacing:0;text-align:center;text-overflow:clip}
table.itens{width:100%;border-collapse:collapse;font-size:6.5pt}
table.itens th{border:1px solid #000;font-size:5.5pt;font-weight:normal;padding:1px 2px}
table.itens td{border-left:1px solid #000;border-right:1px solid #000;padding:1px 2px;vertical-align:top}
table.itens tr:last-child td{border-bottom:1px solid #000}
table.itens thead{display:table-header-group}
table.itens tr{page-break-inside:avoid}
.adic{min-height:28mm;white-space:pre-wrap;font-size:7pt}
.marca{position:absolute;top:110mm;left:0;right:0;text-align:center;font-size:72pt;font-weight:bold;color:rgba(220,38,38,.35);transform:rotate(-30deg);pointer-events:none}
.rodape{font-size:6.5pt;color:#444;margin-top:3px}
`

function caixa(rotulo: string, valor: string, largura: string, classe = ''): string {
  return `<div class="cx ${classe}" style="width:${largura}"><span class="r">${esc(rotulo)}</span><span class="v">${valor === '' ? '&nbsp;' : esc(valor)}</span></div>`
}

export function htmlDanfeNfe(xml: string, opcoes: OpcoesDanfe = {}): string {
  const doc = parseXml(xml)
  const inf = el(doc, 'infNFe')
  if (!inf) throw new Error('XML sem infNFe.')
  const chave = (inf.getAttribute('Id') || '').replace(/\D/g, '')
  const ide = el(inf, 'ide')
  const emit = el(inf, 'emit')
  const enderEmit = el(emit, 'enderEmit')
  const dest = el(inf, 'dest')
  const enderDest = el(dest, 'enderDest')
  const tot = el(inf, 'ICMSTot')
  const ibsTot = el(inf, 'IBSCBSTot')
  const transp = el(inf, 'transp')
  const transporta = el(transp, 'transporta')
  const vol = el(transp, 'vol')
  const prot = el(doc, 'infProt')
  const infAdic = el(inf, 'infAdic')

  const numero = t(ide, 'nNF')
    .padStart(9, '0')
    .replace(/(\d{3})(\d{3})(\d{3})/, '$1.$2.$3')
  const serie = t(ide, 'serie').padStart(3, '0')
  const emissao = dataHora(t(ide, 'dhEmi') || t(ide, 'dEmi'))
  const saida = dataHora(t(ide, 'dhSaiEnt') || t(ide, 'dSaiEnt'))
  const autorizacao = dataHora(t(prot, 'dhRecbto'))
  const emitNome = t(emit, 'xNome')
  const homolog = t(ide, 'tpAmb') === '2'

  const enderecoEmit = [
    `${t(enderEmit, 'xLgr')}, ${t(enderEmit, 'nro')}${t(enderEmit, 'xCpl') ? ' ' + t(enderEmit, 'xCpl') : ''}`,
    `${t(enderEmit, 'xBairro')} - ${cep(t(enderEmit, 'CEP'))}`,
    `${t(enderEmit, 'xMun')} - ${t(enderEmit, 'UF')}${t(enderEmit, 'fone') ? ' Fone: ' + fone(t(enderEmit, 'fone')) : ''}`,
  ]

  // ---------- Canhoto ----------
  const canhoto = `<div class="canhoto"><div class="lin">
    <div style="width:80%"><div class="lin">${caixa(
      `Recebemos de ${emitNome} os produtos/serviços constantes da nota fiscal indicada ao lado`,
      '',
      '100%',
    )}</div><div class="lin">${caixa('Data de recebimento', '', '25%')}${caixa(
      'Identificação e assinatura do recebedor',
      '',
      '75%',
    )}</div></div>
    <div class="cx cen" style="width:20%"><b style="font-size:11pt">NF-e</b><br><span style="font-size:8pt">Nº ${numero}<br>Série ${serie}</span></div>
  </div></div>`

  // ---------- Cabeçalho ----------
  const cabecalho = `<div class="lin">
    <div class="cx emit" style="width:38%;min-height:32mm"><span class="r">Identificação do emitente</span>
      <span class="v" style="font-size:9pt;font-weight:bold;margin:2px 0">${esc(emitNome)}</span>
      ${enderecoEmit.map((l) => `<span class="v" style="font-size:7.5pt">${esc(l)}</span>`).join('')}</div>
    <div class="cx danfe-box" style="width:17%;min-height:32mm"><b>DANFE</b>
      <div style="font-size:7pt">Documento Auxiliar da Nota Fiscal Eletrônica</div>
      <div style="font-size:7pt;margin:3px 0;display:flex;justify-content:center;gap:6px;align-items:center">
        <span>0 - Entrada<br>1 - Saída</span><span style="border:1px solid #000;padding:2px 6px;font-size:11pt">${esc(t(ide, 'tpNF'))}</span></div>
      <div style="font-size:9pt;font-weight:bold">Nº ${numero}</div>
      <div style="font-size:9pt;font-weight:bold">Série ${serie}</div>
      <div style="font-size:7pt">Folha 1/1</div></div>
    <div style="width:45%">
      <div class="cx" style="min-height:14mm;padding:3px 6px">${svgCode128C(chave, 40)}</div>
      <div class="lin chave">${caixa('Chave de acesso', chaveFormatada(chave), '100%')}</div>
      <div class="cx cen" style="min-height:10mm;font-size:8pt;padding-top:3px">Consulta de autenticidade no portal nacional da NF-e<br>www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora</div>
    </div></div>
    <div class="lin">${caixa('Natureza da operação', t(ide, 'natOp'), '55%')}${caixa(
      'Protocolo de autorização de uso',
      `${t(prot, 'nProt')}  ${autorizacao.data} ${autorizacao.hora}`,
      '45%',
      'cen',
    )}</div>
    <div class="lin">${caixa('Inscrição estadual', t(emit, 'IE'), '33.4%')}${caixa(
      'Inscrição estadual do subst. trib.',
      t(emit, 'IEST'),
      '33.3%',
    )}${caixa('CNPJ', documento(tf(emit, 'CNPJ') || tf(emit, 'CPF')), '33.3%')}</div>`

  // ---------- Destinatário ----------
  const destDoc = tf(dest, 'CNPJ') || tf(dest, 'CPF') || tf(dest, 'idEstrangeiro')
  const destinatario = `<div class="tit">Destinatário / Remetente</div>
    <div class="lin">${caixa('Nome / Razão social', t(dest, 'xNome'), '58%')}${caixa(
      'CNPJ / CPF',
      documento(destDoc),
      '25%',
    )}${caixa('Data da emissão', emissao.data, '17%', 'cen')}</div>
    <div class="lin">${caixa(
      'Endereço',
      `${t(enderDest, 'xLgr')}, ${t(enderDest, 'nro')}${t(enderDest, 'xCpl') ? ' ' + t(enderDest, 'xCpl') : ''}`,
      '48%',
    )}${caixa('Bairro / Distrito', t(enderDest, 'xBairro'), '23%')}${caixa(
      'CEP',
      cep(t(enderDest, 'CEP')),
      '12%',
    )}${caixa('Data da saída/entrada', saida.data, '17%', 'cen')}</div>
    <div class="lin">${caixa('Município', t(enderDest, 'xMun'), '36%')}${caixa(
      'Fone / Fax',
      fone(t(enderDest, 'fone')),
      '19%',
    )}${caixa('UF', t(enderDest, 'UF'), '6%', 'cen')}${caixa(
      'Inscrição estadual',
      t(dest, 'IE'),
      '22%',
    )}${caixa('Hora da saída/entrada', saida.hora, '17%', 'cen')}</div>`

  // ---------- Fatura ----------
  const dups = els(inf, 'dup')
  const fat = el(inf, 'fat')
  let fatura = ''
  if (dups.length > 0 || fat) {
    const itens = dups
      .map(
        (d) =>
          `<div class="cx" style="width:16.6%;min-height:9mm"><span class="v" style="font-size:7pt">Nº ${esc(
            t(d, 'nDup'),
          )}<br>Venc. ${esc(dataHora(t(d, 'dVenc')).data)}<br>R$ ${esc(moeda(t(d, 'vDup')))}</span></div>`,
      )
      .join('')
    fatura = `<div class="tit">Fatura / Duplicatas</div><div class="lin" style="flex-wrap:wrap">${
      itens ||
      caixa(
        'Fatura',
        `Nº ${t(fat, 'nFat')}  Valor original R$ ${moeda(t(fat, 'vOrig'))}  Líquido R$ ${moeda(t(fat, 'vLiq'))}`,
        '100%',
      )
    }</div>`
  }

  // ---------- Impostos ----------
  const vTrib = t(tot, 'vTotTrib')
  const impostos = `<div class="tit">Cálculo do imposto</div>
    <div class="lin">${caixa('Base de cálc. do ICMS', moeda(t(tot, 'vBC')), '14.28%', 'dir')}${caixa(
      'Valor do ICMS',
      moeda(t(tot, 'vICMS')),
      '14.28%',
      'dir',
    )}${caixa('Base de cálc. ICMS S.T.', moeda(t(tot, 'vBCST')), '14.28%', 'dir')}${caixa(
      'Valor do ICMS subst.',
      moeda(t(tot, 'vST')),
      '14.28%',
      'dir',
    )}${caixa('V. ICMS UF remet.', moeda(t(tot, 'vICMSUFRemet')), '14.28%', 'dir')}${caixa(
      'V. ICMS UF dest. + FCP',
      moeda(Number(t(tot, 'vICMSUFDest') || 0) + Number(t(tot, 'vFCPUFDest') || 0)),
      '14.28%',
      'dir',
    )}${caixa('Valor total dos produtos', moeda(t(tot, 'vProd')), '14.32%', 'dir')}</div>
    <div class="lin">${caixa('Valor do frete', moeda(t(tot, 'vFrete')), '14.28%', 'dir')}${caixa(
      'Valor do seguro',
      moeda(t(tot, 'vSeg')),
      '14.28%',
      'dir',
    )}${caixa('Desconto', moeda(t(tot, 'vDesc')), '14.28%', 'dir')}${caixa(
      'Outras despesas',
      moeda(t(tot, 'vOutro')),
      '14.28%',
      'dir',
    )}${caixa('Valor total do IPI', moeda(t(tot, 'vIPI')), '14.28%', 'dir')}${caixa(
      'V. aprox. tributos',
      vTrib ? moeda(vTrib) : '',
      '14.28%',
      'dir',
    )}${caixa('Valor total da nota', moeda(t(tot, 'vNF')), '14.32%', 'dir')}</div>${
      ibsTot
        ? `<div class="lin">${caixa('Base de cálc. IBS/CBS', moeda(t(ibsTot, 'vBCIBSCBS')), '25%', 'dir')}${caixa(
            'Valor do IBS',
            moeda(t(ibsTot, 'vIBS')),
            '25%',
            'dir',
          )}${caixa('Valor da CBS', moeda(t(el(ibsTot, 'gCBS'), 'vCBS')), '25%', 'dir')}${caixa(
            'Valor total NF (c/ IBS/CBS)',
            t(ibsTot, 'vNFTot') ? moeda(t(ibsTot, 'vNFTot')) : '',
            '25%',
            'dir',
          )}</div>`
        : ''
    }`

  // ---------- Transportador ----------
  const transportador = `<div class="tit">Transportador / Volumes transportados</div>
    <div class="lin">${caixa('Nome / Razão social', t(transporta, 'xNome'), '36%')}${caixa(
      'Frete por conta',
      MOD_FRETE[t(transp, 'modFrete')] || t(transp, 'modFrete'),
      '20%',
    )}${caixa('Código ANTT', t(transp, 'RNTC'), '9%')}${caixa(
      'Placa do veículo',
      t(el(transp, 'veicTransp'), 'placa'),
      '9%',
    )}${caixa('UF', t(el(transp, 'veicTransp'), 'UF'), '5%', 'cen')}${caixa(
      'CNPJ / CPF',
      documento(t(transporta, 'CNPJ') || t(transporta, 'CPF')),
      '21%',
    )}</div>
    <div class="lin">${caixa('Endereço', t(transporta, 'xEnder'), '45%')}${caixa(
      'Município',
      t(transporta, 'xMun'),
      '29%',
    )}${caixa('UF', t(transporta, 'UF'), '5%', 'cen')}${caixa(
      'Inscrição estadual',
      t(transporta, 'IE'),
      '21%',
    )}</div>
    <div class="lin">${caixa('Quantidade', t(vol, 'qVol'), '12%', 'dir')}${caixa(
      'Espécie',
      t(vol, 'esp'),
      '18%',
    )}${caixa('Marca', t(vol, 'marca'), '18%')}${caixa('Numeração', t(vol, 'nVol'), '18%')}${caixa(
      'Peso bruto',
      t(vol, 'pesoB') ? quantidade(t(vol, 'pesoB')) : '',
      '17%',
      'dir',
    )}${caixa('Peso líquido', t(vol, 'pesoL') ? quantidade(t(vol, 'pesoL')) : '', '17%', 'dir')}</div>`

  // ---------- Produtos ----------
  const linhas = els(inf, 'det')
    .map((det) => {
      const prod = el(det, 'prod')
      const icmsGrupo = el(det, 'ICMS')?.firstElementChild || null
      const ipiTrib = el(det, 'IPITrib')
      const orig = t(icmsGrupo, 'orig')
      const cst = t(icmsGrupo, 'CST') || t(icmsGrupo, 'CSOSN')
      const infAdProd = t(det, 'infAdProd')
      return `<tr>
        <td>${esc(t(prod, 'cProd'))}</td>
        <td>${esc(t(prod, 'xProd'))}${infAdProd ? `<br><i>${esc(infAdProd)}</i>` : ''}</td>
        <td class="cen">${esc(t(prod, 'NCM'))}</td>
        <td class="cen">${esc(orig + cst)}</td>
        <td class="cen">${esc(t(prod, 'CFOP'))}</td>
        <td class="cen">${esc(t(prod, 'uCom'))}</td>
        <td class="dir">${esc(quantidade(t(prod, 'qCom')))}</td>
        <td class="dir">${esc(moeda(t(prod, 'vUnCom'), 2))}</td>
        <td class="dir">${esc(moeda(t(prod, 'vProd')))}</td>
        <td class="dir">${esc(t(prod, 'vDesc') ? moeda(t(prod, 'vDesc')) : '')}</td>
        <td class="dir">${esc(moeda(t(icmsGrupo, 'vBC')))}</td>
        <td class="dir">${esc(moeda(t(icmsGrupo, 'vICMS')))}</td>
        <td class="dir">${esc(moeda(t(ipiTrib, 'vIPI')))}</td>
        <td class="dir">${esc(moeda(t(icmsGrupo, 'pICMS')))}</td>
        <td class="dir">${esc(moeda(t(ipiTrib, 'pIPI')))}</td>
      </tr>`
    })
    .join('')
  const produtos = `<div class="tit">Dados dos produtos / serviços</div>
    <table class="itens"><thead><tr>
      <th>Código</th><th>Descrição do produto / serviço</th><th>NCM/SH</th><th>O/CST</th><th>CFOP</th>
      <th>UN</th><th>Quant.</th><th>Valor unit.</th><th>Valor total</th><th>Desc.</th><th>B.Cálc. ICMS</th>
      <th>Valor ICMS</th><th>Valor IPI</th><th>Alíq. ICMS</th><th>Alíq. IPI</th>
    </tr></thead><tbody>${linhas}</tbody></table>`

  // ---------- Dados adicionais ----------
  const textoAdic = [t(infAdic, 'infAdFisco'), t(infAdic, 'infCpl')].filter(Boolean).join('\n')
  const adicionais = `<div class="tit">Dados adicionais</div>
    <div class="lin"><div class="cx adic" style="width:70%"><span class="r">Informações complementares</span>${esc(
      textoAdic,
    )}</div><div class="cx adic" style="width:30%"><span class="r">Reservado ao fisco</span></div></div>`

  const marca = opcoes.cancelada
    ? '<div class="marca">CANCELADA</div>'
    : homolog
      ? '<div class="marca" style="font-size:40pt">SEM VALOR FISCAL</div>'
      : ''
  const rodape = `<div class="rodape">${esc(
    opcoes.rodape || '',
  )}${opcoes.rodape ? ' · ' : ''}Data/hora da impressão: ${esc(new Date().toLocaleString('pt-BR'))}</div>`

  const corpo = `<div class="folha">${marca}${canhoto}${cabecalho}${destinatario}${fatura}${impostos}${transportador}${produtos}${adicionais}${rodape}</div>`
  return paginaHtml(`DANFE NF-e ${t(ide, 'nNF')}`, CSS, corpo)
}
