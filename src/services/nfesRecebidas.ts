import pb from '@/lib/pocketbase/client'
import { TipoEntradaNota } from '@/services/cfopConversao'
import {
  buscarNotaPorChave,
  importarXmlNotaEntrada,
  NfeXmlParsed,
  parseNfeXml,
} from '@/services/notasEntrada'

/**
 * NF-e emitidas CONTRA as empresas, recebidas pela Focus NFe (caixa de entrada SEFAZ).
 * O backend (pb_hooks/fiscal_nfes_recebidas.js) busca na Focus, dá a ciência e baixa o XML.
 * Aqui a tela transforma as notas "Prontas" em notas de entrada "Em conferência",
 * com a mesma importação de XML usada no botão "Importar XML NF-e".
 */

export type StatusNfeRecebida =
  | 'Aguardando XML'
  | 'Pronta'
  | 'Importando'
  | 'Importada'
  | 'Ignorada'
  | 'Cancelada'
  | 'Erro'

export interface NfeRecebida {
  id: string
  empresa_id: string
  chave: string
  numero?: number
  serie?: string
  emitente_documento?: string
  emitente_nome?: string
  valor_total?: number
  data_emissao?: string
  situacao?: string
  manifestacao?: string
  nfe_completa?: boolean
  status: StatusNfeRecebida
  motivo?: string
  ultimo_erro?: string
  cancelada_emitente?: boolean
  nota_entrada_id?: string
  created?: string
  updated?: string
}

export interface ControleNfesRecebidas {
  id: string
  empresa_id: string
  ativo: boolean
  data_corte?: string
  ultima_versao?: number
  ultima_sincronizacao?: string
  ultimo_sucesso?: boolean
  ultimo_resultado?: string
}

export interface ResumoSincronizacao {
  sucesso: boolean
  mensagem?: string
  message?: string
  novas?: number
  atualizadas?: number
  xmls_baixados?: number
  ciencias?: number
}

const CAMPOS_LISTA =
  'id,empresa_id,chave,numero,serie,emitente_documento,emitente_nome,valor_total,data_emissao,situacao,manifestacao,nfe_completa,status,motivo,ultimo_erro,cancelada_emitente,nota_entrada_id,created,updated'

export async function obterControleNfesRecebidas(
  empresaId: string,
): Promise<ControleNfesRecebidas | null> {
  try {
    return await pb
      .collection('nfes_recebidas_controle')
      .getFirstListItem<ControleNfesRecebidas>(`empresa_id = '${empresaId}'`)
  } catch {
    return null
  }
}

export async function listarNfesRecebidas(
  empresaId: string,
  opcoes: { status?: StatusNfeRecebida[]; limite?: number } = {},
): Promise<NfeRecebida[]> {
  let filtro = `empresa_id = '${empresaId}'`
  if (opcoes.status && opcoes.status.length > 0) {
    filtro += ` && (${opcoes.status.map((s) => `status = '${s}'`).join(' || ')})`
  }
  const res = await pb.collection('nfes_recebidas').getList<NfeRecebida>(1, opcoes.limite || 50, {
    filter: filtro,
    sort: '-data_emissao',
    fields: CAMPOS_LISTA,
  })
  return res.items
}

export async function sincronizarNfesRecebidas(empresaId: string): Promise<ResumoSincronizacao> {
  return await pb.send('/backend/v1/fiscal/nfes-recebidas/sincronizar', {
    method: 'POST',
    body: { empresa_id: empresaId },
  })
}

export async function configurarNfesRecebidas(params: {
  empresa_id: string
  ativo: boolean
  data_corte?: string
}): Promise<{
  sucesso: boolean
  ativo?: boolean
  data_corte?: string
  message?: string
  sincronizacao?: ResumoSincronizacao | null
}> {
  return await pb.send('/backend/v1/fiscal/nfes-recebidas/configurar', {
    method: 'POST',
    body: params,
  })
}

export async function marcarNfeRecebida(params: {
  id: string
  acao: 'reservar' | 'importada' | 'ignorar' | 'erro' | 'reabrir'
  nota_entrada_id?: string
  motivo?: string
}): Promise<{ sucesso: boolean; status?: string; message?: string }> {
  return await pb.send('/backend/v1/fiscal/nfes-recebidas/marcar', {
    method: 'POST',
    body: params,
  })
}

const CFOPS_BONIFICACAO = ['5910', '6910']
const CFOPS_OUTRAS = [
  '5915',
  '6915',
  '5916',
  '6916',
  '5949',
  '6949',
  '5908',
  '6908',
  '5909',
  '6909',
]

/**
 * Sugere o tipo de entrada pelo CFOP dos itens. Na dúvida fica "Compra para revenda";
 * a pessoa ajusta na conferência (uso e consumo não dá para saber pelo CFOP do fornecedor).
 */
export function sugerirTipoEntrada(parsed: NfeXmlParsed): TipoEntradaNota {
  const cfops = parsed.itens.map((i) => (i.cfop || '').replace(/\D/g, ''))
  if (cfops.length > 0 && cfops.every((c) => CFOPS_BONIFICACAO.includes(c))) return 'Bonificação'
  if (cfops.length > 0 && cfops.every((c) => CFOPS_OUTRAS.includes(c))) return 'Outras entradas'
  return 'Compra para revenda'
}

export interface ResultadoProcessamento {
  importadas: number
  ignoradas: number
  erros: number
}

/**
 * Importa as notas "Prontas" da empresa como notas de entrada "Em conferência".
 * Cada nota é reservada no backend antes (evita importação dupla com dois usuários abertos).
 */
export async function processarNfesRecebidasProntas(
  empresaId: string,
  cnpjEmpresa: string,
): Promise<ResultadoProcessamento> {
  const resultado: ResultadoProcessamento = { importadas: 0, ignoradas: 0, erros: 0 }
  const prontas = await listarNfesRecebidas(empresaId, { status: ['Pronta'], limite: 30 })
  const cnpjDigitos = (cnpjEmpresa || '').replace(/\D/g, '')

  for (const nr of prontas) {
    const reserva = await marcarNfeRecebida({ id: nr.id, acao: 'reservar' })
    if (!reserva.sucesso) continue

    try {
      const completa = await pb.collection('nfes_recebidas').getOne<{ xml?: string }>(nr.id, {
        fields: 'id,xml',
      })
      const xml = completa.xml || ''
      if (!xml) throw new Error('XML ainda não disponível.')
      const parsed = parseNfeXml(xml)

      // Já existe nota com a mesma chave (ex.: importada à mão): só liga as duas.
      const existente = await buscarNotaPorChave(empresaId, parsed.chaveAcesso || nr.chave)
      if (existente) {
        await marcarNfeRecebida({ id: nr.id, acao: 'importada', nota_entrada_id: existente.id })
        resultado.importadas++
        continue
      }

      const destino = (parsed.destCnpjCpf || '').replace(/\D/g, '')
      if (destino && cnpjDigitos && destino !== cnpjDigitos) {
        await marcarNfeRecebida({
          id: nr.id,
          acao: 'ignorar',
          motivo: `Destinatário da nota (${destino}) não é esta empresa.`,
        })
        resultado.ignoradas++
        continue
      }
      if (parsed.finalidade === 4) {
        await marcarNfeRecebida({
          id: nr.id,
          acao: 'ignorar',
          motivo: 'Nota de devolução: confira e importe pelo botão Importar XML se for o caso.',
        })
        resultado.ignoradas++
        continue
      }
      if (parsed.tipoOperacao === 0) {
        await marcarNfeRecebida({
          id: nr.id,
          acao: 'ignorar',
          motivo: 'Nota de entrada emitida pelo próprio emitente (não é venda para esta empresa).',
        })
        resultado.ignoradas++
        continue
      }

      const arquivo = new File([xml], `nfe_${parsed.chaveAcesso || nr.chave}.xml`, {
        type: 'application/xml',
      })
      const res = await importarXmlNotaEntrada({
        parsed,
        empresaId,
        tipoEntrada: sugerirTipoEntrada(parsed),
        arquivoXml: arquivo,
      })
      await marcarNfeRecebida({ id: nr.id, acao: 'importada', nota_entrada_id: res.nota.id })
      resultado.importadas++
    } catch (err: unknown) {
      resultado.erros++
      try {
        await marcarNfeRecebida({
          id: nr.id,
          acao: 'erro',
          motivo: err instanceof Error ? err.message : 'Falha na importação.',
        })
      } catch {
        // sem ação: a reserva expira em 10 minutos e a nota volta a ser tentada
      }
    }
  }
  return resultado
}
