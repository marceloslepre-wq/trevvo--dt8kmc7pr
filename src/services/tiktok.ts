import pb from '@/lib/pocketbase/client'

/**
 * Conexão da loja do TikTok Shop por empresa (app Trevvo ERP da Mill).
 * Backend: pocketbase/hooks/tiktok_conexao.js (POST /backend/v1/tiktok/conexao).
 * Os tokens nunca chegam ao navegador: o backend só devolve o estado da conexão.
 */

export type StatusConexaoTikTok = 'Conectada' | 'Reconectar' | 'Desconectada'

export interface StatusTikTok {
  sucesso: boolean
  segredos_configurados: boolean
  url_callback: string
  pode_gerenciar: boolean
  status: StatusConexaoTikTok
  vendedor_nome: string
  loja_id: string
  loja_nome: string
  loja_codigo: string
  loja_regiao: string
  conectada_em: string
  token_expira_em: string
  ultima_renovacao_em: string
  ultimo_erro: string
}

export interface RespostaSimplesTikTok {
  sucesso: boolean
  mensagem?: string
  loja_nome?: string
  loja_regiao?: string
}

async function chamar<T>(acao: string, empresaId: string, extra?: Record<string, unknown>) {
  return await pb.send<T>('/backend/v1/tiktok/conexao', {
    method: 'POST',
    body: Object.assign({ acao, empresa_id: empresaId }, extra || {}),
    requestKey: null,
  })
}

export const obterStatusTikTok = (empresaId: string) => chamar<StatusTikTok>('status', empresaId)

export const iniciarConexaoTikTok = (empresaId: string, retornoUrl: string) =>
  chamar<{ sucesso: boolean; url_autorizacao: string }>('iniciar', empresaId, {
    retorno_url: retornoUrl,
  })

export const testarConexaoTikTok = (empresaId: string) =>
  chamar<RespostaSimplesTikTok>('testar', empresaId)

export const desconectarTikTok = (empresaId: string) =>
  chamar<RespostaSimplesTikTok>('desconectar', empresaId)

/** Extrai a mensagem em português devolvida pelo backend em caso de erro. */
export function mensagemErroTikTok(err: unknown, padrao: string): string {
  const e = err as {
    response?: { mensagem?: string; message?: string }
    message?: string
  }
  return e?.response?.mensagem || e?.response?.message || e?.message || padrao
}
