/**
 * Notas históricas: NF-e/NFC-e emitidas antes do Trevvo (ex.: Uniplus), guardadas a partir
 * dos XMLs autorizados só para consulta e reimpressão do DANFE.
 * Não entram em estoque, financeiro, livros fiscais nem SPED.
 */
import pb from '@/lib/pocketbase/client'
import { listarArquivosZip, textoXml } from '@/lib/lerZip'

export interface NotaHistorica {
  id: string
  empresa_id: string
  chave: string
  modelo: string
  serie: string
  numero: number
  tipo: string
  data_emissao: string
  data: string
  natureza: string
  dest_doc: string
  dest_nome: string
  dest_uf: string
  valor_total: number
  protocolo: string
  situacao: 'Autorizada' | 'Cancelada'
  cancelamento_data?: string
  cancelamento_motivo?: string
  origem?: string
}

const CAMPOS_LISTA =
  'id,empresa_id,chave,modelo,serie,numero,tipo,data_emissao,data,natureza,dest_doc,dest_nome,dest_uf,valor_total,protocolo,situacao,cancelamento_data,cancelamento_motivo,origem'

export interface FiltroNotasHistoricas {
  empresasIds: string[]
  /** CPF/CNPJ, nome do cliente, número da nota ou chave */
  busca?: string
  dataInicio?: string
  dataFim?: string
  modelo?: '' | '55' | '65'
  pagina?: number
}

function esc(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

export async function listarNotasHistoricas(f: FiltroNotasHistoricas) {
  const partes: string[] = []
  if (f.empresasIds.length > 0) {
    partes.push('(' + f.empresasIds.map((id) => `empresa_id = '${esc(id)}'`).join(' || ') + ')')
  }
  const busca = (f.busca || '').trim()
  if (busca) {
    const dig = busca.replace(/\D/g, '')
    const soNumeroOuDoc = /^[\d.\-/\s]+$/.test(busca)
    if (soNumeroOuDoc && dig.length === 44) {
      partes.push(`chave = '${dig}'`)
    } else if (soNumeroOuDoc && (dig.length === 11 || dig.length === 14)) {
      partes.push(`dest_doc = '${dig}'`)
    } else if (soNumeroOuDoc && dig.length > 0 && dig.length <= 9) {
      partes.push(`numero = ${parseInt(dig, 10)}`)
    } else if (soNumeroOuDoc && dig.length > 0) {
      partes.push(`dest_doc ~ '${dig}'`)
    } else {
      partes.push(`dest_nome ~ '${esc(busca)}'`)
    }
  }
  if (f.dataInicio) partes.push(`data >= '${esc(f.dataInicio)}'`)
  if (f.dataFim) partes.push(`data <= '${esc(f.dataFim)}'`)
  if (f.modelo) partes.push(`modelo = '${f.modelo}'`)
  return await pb.collection('notas_historicas').getList<NotaHistorica>(f.pagina || 1, 50, {
    filter: partes.join(' && '),
    sort: '-data_emissao',
    fields: CAMPOS_LISTA,
    requestKey: null,
  })
}

export async function obterXmlNotaHistorica(
  id: string,
): Promise<{ xml: string; xml_cancelamento?: string }> {
  const r = await pb.collection('notas_historicas').getOne(id, {
    fields: 'xml,xml_cancelamento',
    requestKey: null,
  })
  return { xml: r.xml as string, xml_cancelamento: (r.xml_cancelamento as string) || '' }
}

// ---------------------------------------------------------------------------------------------
// Importação
// ---------------------------------------------------------------------------------------------

export interface NotaParaImportar {
  chave: string
  modelo: string
  serie: string
  numero: string
  tipo: string
  data_emissao: string
  natureza: string
  dest_doc: string
  dest_nome: string
  dest_uf: string
  valor_total: string
  protocolo: string
  xml: string
  arquivo: string
  origem: string
}

export interface CancelamentoParaImportar {
  chave: string
  data: string
  motivo: string
  xml: string
}

function primeiro(doc: Document | Element, tag: string): Element | null {
  const l = doc.getElementsByTagName(tag)
  return l.length > 0 ? l[0] : null
}

function txt(el: Element | Document | null, tag: string): string {
  if (!el) return ''
  const e = primeiro(el, tag)
  return e ? (e.textContent || '').trim() : ''
}

export type ResultadoLeitura =
  | { tipo: 'nota'; nota: NotaParaImportar }
  | { tipo: 'cancelamento'; canc: CancelamentoParaImportar }
  | { tipo: 'ignorado'; motivo: string }

/** Lê um XML e diz se é nota autorizada, cancelamento ou algo a ignorar. */
export function lerXmlFiscal(xml: string, arquivo: string, origem: string): ResultadoLeitura {
  if (!xml.trim()) return { tipo: 'ignorado', motivo: 'Arquivo vazio (0 bytes): exportar de novo' }
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) {
    return { tipo: 'ignorado', motivo: 'XML ilegível' }
  }
  const raiz = doc.documentElement?.localName || ''

  if (raiz === 'procEventoNFe') {
    const tpEvento = txt(doc, 'tpEvento')
    const cStat = txt(primeiro(doc, 'retEvento'), 'cStat')
    if (tpEvento !== '110111')
      return { tipo: 'ignorado', motivo: `Evento ${tpEvento} (não é cancelamento)` }
    if (cStat && cStat !== '135' && cStat !== '155') {
      return { tipo: 'ignorado', motivo: `Cancelamento não homologado (${cStat})` }
    }
    const inf = primeiro(doc, 'infEvento')
    return {
      tipo: 'cancelamento',
      canc: {
        chave: txt(inf, 'chNFe'),
        data: txt(inf, 'dhEvento'),
        motivo: txt(inf, 'xJust'),
        xml,
      },
    }
  }

  const infNFe = primeiro(doc, 'infNFe')
  if (!infNFe) return { tipo: 'ignorado', motivo: 'Não é NF-e/NFC-e' }
  const chave = (infNFe.getAttribute('Id') || '').replace(/\D/g, '')
  const ide = primeiro(infNFe, 'ide')
  if (txt(ide, 'tpAmb') === '2') return { tipo: 'ignorado', motivo: 'Nota de homologação (teste)' }
  const infProt = primeiro(doc, 'infProt')
  const cStat = txt(infProt, 'cStat')
  if (!infProt) return { tipo: 'ignorado', motivo: 'XML sem protocolo de autorização' }
  if (cStat !== '100' && cStat !== '150') {
    return { tipo: 'ignorado', motivo: `Nota não autorizada (situação ${cStat})` }
  }
  const dest = primeiro(infNFe, 'dest')
  const destDoc = txt(dest, 'CNPJ') || txt(dest, 'CPF') || txt(dest, 'idEstrangeiro')
  const ender = dest ? primeiro(dest, 'enderDest') : null
  const total = primeiro(infNFe, 'ICMSTot')
  return {
    tipo: 'nota',
    nota: {
      chave,
      modelo: txt(ide, 'mod'),
      serie: txt(ide, 'serie'),
      numero: txt(ide, 'nNF'),
      tipo: txt(ide, 'tpNF') === '0' ? 'Entrada' : 'Saída',
      data_emissao: txt(ide, 'dhEmi') || txt(ide, 'dEmi'),
      natureza: txt(ide, 'natOp'),
      dest_doc: destDoc,
      dest_nome: txt(dest, 'xNome'),
      dest_uf: txt(ender, 'UF'),
      valor_total: txt(total, 'vNF'),
      protocolo: txt(infProt, 'nProt'),
      xml,
      arquivo: arquivo.split('/').pop() || arquivo,
      origem,
    },
  }
}

export interface ProgressoImportacao {
  fase: 'lendo' | 'enviando' | 'concluido'
  arquivosLidos: number
  arquivosTotal: number
  notasEncontradas: number
  enviadas: number
  gravadas: number
  repetidas: number
  canceladas: number
  cancelamentosSemNota: number
  ignorados: Record<string, number>
  recusadas: { chave: string; motivo: string }[]
}

interface RespostaImportar {
  sucesso: boolean
  gravadas: number
  repetidas: number
  recusadas: { chave: string; motivo: string }[]
  canceladas: number
  cancelamentos_sem_nota: number
  mensagem?: string
}

async function enviarLote(
  notas: NotaParaImportar[],
  cancelamentos: CancelamentoParaImportar[],
): Promise<RespostaImportar> {
  let espera = 2000
  for (let tentativa = 0; ; tentativa++) {
    try {
      return await pb.send<RespostaImportar>('/backend/v1/notas-historicas/importar', {
        method: 'POST',
        body: { notas, cancelamentos },
        requestKey: null,
      })
    } catch (e: any) {
      const status = e?.status || 0
      const temporario = status === 0 || status === 429 || status >= 500
      if (!temporario || tentativa >= 6) {
        throw new Error(e?.response?.mensagem || e?.message || 'Falha ao enviar o lote.')
      }
      await new Promise((r) => setTimeout(r, espera))
      espera = Math.min(espera * 2, 30000)
    }
  }
}

const LOTE_MAX_NOTAS = 100
const LOTE_MAX_BYTES = 2_000_000

/**
 * Lê um ou mais .zip (ou .xml soltos) e envia as notas em lotes. Cancelamentos vão no fim,
 * depois de todas as notas, para encontrarem a nota já gravada.
 */
export async function importarArquivosXml(
  arquivos: File[],
  origem: string,
  aoProgredir: (p: ProgressoImportacao) => void,
  cancelado: () => boolean,
): Promise<ProgressoImportacao> {
  const p: ProgressoImportacao = {
    fase: 'lendo',
    arquivosLidos: 0,
    arquivosTotal: 0,
    notasEncontradas: 0,
    enviadas: 0,
    gravadas: 0,
    repetidas: 0,
    canceladas: 0,
    cancelamentosSemNota: 0,
    ignorados: {},
    recusadas: [],
  }
  const avisar = () => aoProgredir({ ...p, ignorados: { ...p.ignorados } })

  // Monta a lista de XMLs (dentro de zips ou soltos)
  const fontes: { nome: string; bytes: () => Promise<Uint8Array> }[] = []
  for (const f of arquivos) {
    if (/\.zip$/i.test(f.name)) {
      const lista = await listarArquivosZip(await f.arrayBuffer())
      for (const a of lista) fontes.push(a)
    } else {
      fontes.push({ nome: f.name, bytes: async () => new Uint8Array(await f.arrayBuffer()) })
    }
  }
  const xmls = fontes.filter((a) => /\.xml$/i.test(a.nome))
  const outros = fontes.length - xmls.length
  if (outros > 0) p.ignorados['Arquivo que não é XML'] = outros
  p.arquivosTotal = xmls.length
  avisar()

  const cancelamentos: CancelamentoParaImportar[] = []
  let lote: NotaParaImportar[] = []
  let bytesLote = 0

  const somar = (r: RespostaImportar) => {
    p.gravadas += r.gravadas || 0
    p.repetidas += r.repetidas || 0
    p.canceladas += r.canceladas || 0
    p.cancelamentosSemNota += r.cancelamentos_sem_nota || 0
    for (const x of r.recusadas || []) p.recusadas.push(x)
  }

  const descarregar = async () => {
    if (lote.length === 0) return
    p.fase = 'enviando'
    avisar()
    const r = await enviarLote(lote, [])
    p.enviadas += lote.length
    somar(r)
    lote = []
    bytesLote = 0
    avisar()
  }

  for (const a of xmls) {
    if (cancelado()) break
    const conteudo = textoXml(await a.bytes())
    const lido = lerXmlFiscal(conteudo, a.nome, origem)
    p.arquivosLidos++
    if (lido.tipo === 'nota') {
      p.notasEncontradas++
      lote.push(lido.nota)
      bytesLote += conteudo.length
      if (lote.length >= LOTE_MAX_NOTAS || bytesLote >= LOTE_MAX_BYTES) await descarregar()
    } else if (lido.tipo === 'cancelamento') {
      cancelamentos.push(lido.canc)
    } else {
      p.ignorados[lido.motivo] = (p.ignorados[lido.motivo] || 0) + 1
    }
    if (p.arquivosLidos % 200 === 0) avisar()
  }
  if (!cancelado()) await descarregar()

  for (let i = 0; i < cancelamentos.length && !cancelado(); i += LOTE_MAX_NOTAS) {
    const r = await enviarLote([], cancelamentos.slice(i, i + LOTE_MAX_NOTAS))
    somar(r)
    avisar()
  }

  p.fase = 'concluido'
  avisar()
  return p
}
