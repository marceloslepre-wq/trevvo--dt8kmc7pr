import pb from '@/lib/pocketbase/client'

/**
 * Conexão da conta de vendedor da Amazon (SP-API) por empresa.
 * Backend: pocketbase/hooks/amazon_conexao.js (POST /backend/v1/amazon/conexao).
 * Os tokens nunca chegam ao navegador: o backend só devolve o estado da conexão.
 */

export type StatusConexaoAmazon = 'Conectada' | 'Reconectar' | 'Desconectada'

export interface StatusAmazon {
  sucesso: boolean
  segredos_configurados: boolean
  url_callback: string
  pode_gerenciar: boolean
  status: StatusConexaoAmazon
  selling_partner_id: string
  loja_nome: string
  marketplace_id: string
  conectada_em: string
  ultima_renovacao_em: string
  ultimo_erro: string
}

export interface RespostaSimplesAmazon {
  sucesso: boolean
  mensagem?: string
  loja_nome?: string
  marketplace_id?: string
}

async function chamar<T>(acao: string, empresaId: string, extra?: Record<string, unknown>) {
  return await pb.send<T>('/backend/v1/amazon/conexao', {
    method: 'POST',
    body: Object.assign({ acao, empresa_id: empresaId }, extra || {}),
    requestKey: null,
  })
}

export const obterStatusAmazon = (empresaId: string) => chamar<StatusAmazon>('status', empresaId)

export const iniciarConexaoAmazon = (empresaId: string, retornoUrl: string) =>
  chamar<{ sucesso: boolean; url_autorizacao: string; url_callback: string }>(
    'iniciar',
    empresaId,
    { retorno_url: retornoUrl },
  )

export const testarConexaoAmazon = (empresaId: string) =>
  chamar<RespostaSimplesAmazon>('testar', empresaId)

export const desconectarAmazon = (empresaId: string) =>
  chamar<RespostaSimplesAmazon>('desconectar', empresaId)

/** Extrai a mensagem em português devolvida pelo backend em caso de erro. */
export function mensagemErroAmazon(err: unknown, padrao: string): string {
  const e = err as {
    response?: { mensagem?: string; message?: string }
    message?: string
  }
  return e?.response?.mensagem || e?.response?.message || e?.message || padrao
}
