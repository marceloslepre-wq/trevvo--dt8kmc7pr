import pb from '@/lib/pocketbase/client'

export interface LimpezaItem {
  grupo: string
  tabela: string
  registros: number
  acao: 'apagar' | 'ajustar'
  detalhe?: string
}

export interface LimpezaPrevia {
  sucesso: boolean
  versao_hook?: string
  assinante: { id: string; nome: string }
  empresas: { id: string; nome: string }[]
  produtos_treino: string[]
  clientes_treino: string[]
  produtos_teste_mantidos: string[]
  clientes_teste_mantidos: string[]
  documentos_producao_mantidos: number
  itens: LimpezaItem[]
  erros: { tabela: string; erro: string }[]
}

export interface LimpezaResultado {
  sucesso: boolean
  message: string
  resultado: { tabela: string; apagados?: number; ajustado?: string }[]
}

const ROTA = '/backend/v1/master/limpeza-movimentos-v3'

export async function obterPreviaLimpeza(): Promise<LimpezaPrevia> {
  return pb.send<LimpezaPrevia>(ROTA, { method: 'POST', body: { acao: 'previa' } })
}

export async function baixarBackupLimpeza(): Promise<unknown> {
  return pb.send<unknown>(ROTA, { method: 'POST', body: { acao: 'backup' } })
}

export async function executarLimpeza(confirmacao: string): Promise<LimpezaResultado> {
  return pb.send<LimpezaResultado>(ROTA, {
    method: 'POST',
    body: { acao: 'executar', confirmacao },
  })
}
