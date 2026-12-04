import pb from '@/lib/pocketbase/client'
import { obterAssinanteIdAtivo } from './tenancyHelper'

/**
 * Pendências das integrações (Tray): o que não entrou, não faturou, teve a NF-e rejeitada ou
 * não subiu para a Tray. Uma linha aberta por empresa + etapa + venda (ou pedido externo, quando
 * a venda ainda não existe). Quando a etapa dá certo depois, a linha é resolvida.
 * Coleção integracao_pendencias (migration 0173). Falha ao gravar nunca atrapalha o fluxo.
 */

export type EtapaPendencia = 'importacao' | 'faturamento' | 'nfe' | 'envio_nota'

export interface PendenciaIntegracao {
  id: string
  empresa_id: string
  origem: string
  etapa: EtapaPendencia
  venda_id?: string
  venda_numero?: number
  pedido_externo_id?: string
  canal?: string
  mensagem: string
  ocorrencias?: number
  ultima_em?: string
  resolvida?: boolean
  created?: string
}

export const ROTULO_ETAPA: Record<EtapaPendencia, string> = {
  importacao: 'Importação da Tray',
  faturamento: 'Faturamento',
  nfe: 'NF-e (SEFAZ)',
  envio_nota: 'Envio da nota para a Tray',
}

export const DICA_ETAPA: Record<EtapaPendencia, string> = {
  importacao:
    'Corrija o motivo (vínculo do anúncio, produto inativo, CPF/CNPJ) e importe o pedido de novo em Integração Tray.',
  faturamento:
    'Corrija o motivo (estoque, canal sem configuração) e fature de novo em Integração Tray > Faturar pedidos.',
  nfe: 'Corrija o dado apontado pela SEFAZ e emita a NF-e de novo pelo pedido ou pelo faturamento da Tray.',
  envio_nota:
    'Confira a nota em Integração Tray > Nota fiscal nos pedidos da Tray e envie de novo.',
}

const esc = (v: string) => String(v || '').replace(/'/g, "\\'")
const agora = () => new Date().toISOString()

interface ChavePendencia {
  empresa_id: string
  etapa: EtapaPendencia
  venda_id?: string
  pedido_externo_id?: string
}

function filtroChave(k: ChavePendencia): string | null {
  if (!k.empresa_id) return null
  const base = `empresa_id = '${esc(k.empresa_id)}' && etapa = '${k.etapa}' && resolvida != true`
  if (k.venda_id) return `${base} && venda_id = '${esc(k.venda_id)}'`
  if (k.pedido_externo_id) return `${base} && pedido_externo_id = '${esc(k.pedido_externo_id)}'`
  return null
}

/** Abre (ou atualiza a mensagem de) uma pendência. Nunca lança erro. */
export async function registrarPendencia(
  dados: ChavePendencia & {
    mensagem: string
    venda_numero?: number
    canal?: string
    origem?: string
  },
): Promise<void> {
  try {
    const filtro = filtroChave(dados)
    if (!filtro) return
    const mensagem = String(dados.mensagem || '').slice(0, 2000)
    const existentes = await pb
      .collection('integracao_pendencias')
      .getList<PendenciaIntegracao>(1, 1, { filter: filtro, requestKey: null })
    if (existentes.items.length) {
      const p = existentes.items[0]
      await pb.collection('integracao_pendencias').update(
        p.id,
        {
          mensagem,
          ocorrencias: (p.ocorrencias || 1) + 1,
          ultima_em: agora(),
          venda_numero: dados.venda_numero || p.venda_numero || null,
          canal: dados.canal || p.canal || '',
        },
        { requestKey: null },
      )
      return
    }
    await pb.collection('integracao_pendencias').create(
      {
        assinante_id: obterAssinanteIdAtivo() || '',
        empresa_id: dados.empresa_id,
        origem: dados.origem || 'tray',
        etapa: dados.etapa,
        venda_id: dados.venda_id || '',
        venda_numero: dados.venda_numero || null,
        pedido_externo_id: dados.pedido_externo_id || '',
        canal: dados.canal || '',
        mensagem,
        ocorrencias: 1,
        ultima_em: agora(),
        resolvida: false,
      },
      { requestKey: null },
    )
  } catch (err) {
    console.warn('[pendencias] não foi possível registrar:', err)
  }
}

/** Resolve as pendências abertas das etapas indicadas para a venda/pedido. Nunca lança erro. */
export async function resolverPendencias(
  dados: {
    empresa_id: string
    venda_id?: string
    pedido_externo_id?: string
  },
  etapas: EtapaPendencia[],
): Promise<void> {
  try {
    for (const etapa of etapas) {
      const filtro = filtroChave({ ...dados, etapa })
      if (!filtro) continue
      const abertas = await pb
        .collection('integracao_pendencias')
        .getFullList<PendenciaIntegracao>({ filter: filtro, fields: 'id', requestKey: null })
      for (const p of abertas) {
        await pb
          .collection('integracao_pendencias')
          .update(p.id, { resolvida: true, resolvida_em: agora() }, { requestKey: null })
      }
    }
  } catch (err) {
    console.warn('[pendencias] não foi possível resolver:', err)
  }
}

/** Marca uma pendência como resolvida pelo usuário (botão "Resolvida"). */
export async function marcarPendenciaResolvida(id: string): Promise<void> {
  await pb
    .collection('integracao_pendencias')
    .update(id, { resolvida: true, resolvida_em: agora() }, { requestKey: null })
}

/** Pendências abertas das vendas informadas, agrupadas por venda. */
export async function pendenciasAbertasDasVendas(
  vendaIds: string[],
): Promise<Record<string, PendenciaIntegracao[]>> {
  const out: Record<string, PendenciaIntegracao[]> = {}
  const ids = vendaIds.filter(Boolean)
  try {
    for (let i = 0; i < ids.length; i += 40) {
      const lote = ids.slice(i, i + 40)
      const recs = await pb.collection('integracao_pendencias').getFullList<PendenciaIntegracao>({
        filter: `(${lote.map((id) => `venda_id = '${esc(id)}'`).join(' || ')}) && resolvida != true`,
        sort: '-updated',
        requestKey: null,
      })
      for (const r of recs) {
        if (!r.venda_id) continue
        ;(out[r.venda_id] = out[r.venda_id] || []).push(r)
      }
    }
  } catch {
    /* coleção ainda não criada ou sem acesso: sem pendências */
  }
  return out
}

/** Todas as pendências abertas da empresa (card da tela da Tray). */
export async function listarPendenciasAbertas(empresaId: string): Promise<PendenciaIntegracao[]> {
  if (!empresaId) return []
  try {
    return await pb.collection('integracao_pendencias').getFullList<PendenciaIntegracao>({
      filter: `empresa_id = '${esc(empresaId)}' && resolvida != true`,
      sort: '-updated',
      requestKey: null,
    })
  } catch {
    return []
  }
}

/** Motivo da última NF-e rejeitada/denegada da venda (documentos_fiscais.mensagem_sefaz). */
export async function motivoRejeicaoDaVenda(vendaId: string): Promise<string> {
  try {
    const r = await pb.collection('documentos_fiscais').getList<{
      mensagem_sefaz?: string
      status_sefaz?: string
      status?: string
    }>(1, 1, {
      filter: `venda_id = '${esc(vendaId)}' && (status = 'Rejeitada' || status = 'Denegada' || status = 'Erro')`,
      sort: '-created',
      fields: 'mensagem_sefaz,status_sefaz,status',
      requestKey: null,
    })
    const d = r.items[0]
    return d ? d.mensagem_sefaz || d.status_sefaz || d.status || '' : ''
  } catch {
    return ''
  }
}
