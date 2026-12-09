import pb from '@/lib/pocketbase/client'

/**
 * Integração com a Tray — Etapa 11 / Parte 11.1 (conexão da loja).
 * Rotas do backend em pocketbase/hooks/tray_conexao.js. Os tokens nunca chegam ao navegador.
 */

export interface StatusTray {
  sucesso: boolean
  segredos_configurados: boolean
  pode_gerenciar: boolean
  status: 'Conectada' | 'Reconectar' | 'Desconectada'
  loja_host: string
  loja_nome: string
  store_id: string
  /** true quando a loja conectada é uma loja de testes da Tray (libera o roteiro de homologação). */
  loja_de_teste?: boolean
  token_expira_em: string
  refresh_expira_em: string
  ultima_renovacao_em: string
  conectada_em: string
  ultimo_erro: string
}

export interface RespostaSimplesTray {
  sucesso: boolean
  mensagem?: string
  loja_nome?: string
  loja_host?: string
}

export async function obterStatusTray(empresaId: string): Promise<StatusTray> {
  return await pb.send<StatusTray>(
    `/backend/v1/tray/conexao/status?empresa_id=${encodeURIComponent(empresaId)}`,
    { method: 'GET' },
  )
}

export async function iniciarConexaoTray(
  empresaId: string,
  lojaUrl: string,
  retornoUrl: string,
): Promise<{ sucesso: boolean; url_autorizacao: string; loja_host: string }> {
  return await pb.send('/backend/v1/tray/conexao/iniciar', {
    method: 'POST',
    body: { empresa_id: empresaId, loja_url: lojaUrl, retorno_url: retornoUrl },
  })
}

export async function testarConexaoTray(empresaId: string): Promise<RespostaSimplesTray> {
  return await pb.send<RespostaSimplesTray>('/backend/v1/tray/conexao/testar', {
    method: 'POST',
    body: { empresa_id: empresaId },
  })
}

export async function desconectarTray(empresaId: string): Promise<RespostaSimplesTray> {
  return await pb.send<RespostaSimplesTray>('/backend/v1/tray/conexao/desconectar', {
    method: 'POST',
    body: { empresa_id: empresaId },
  })
}

export function mensagemErroTray(err: unknown, padrao: string): string {
  const e = err as { response?: { mensagem?: string; message?: string }; message?: string }
  return e?.response?.mensagem || e?.response?.message || e?.message || padrao
}

/** Parte 11.2 — conferência somente leitura dos produtos da loja (pocketbase/hooks/tray_produtos.js). */
export interface LinhaProdutoTray {
  produto_id: string
  nome: string
  ativo_na_tray: boolean
  referencia_produto: string
  variacao_id: string
  variacao: string
  codigo_tray: string
  referencia: string
  ean?: string
  /** Como o produto do Trevvo foi achado: 'referencia', 'ean' ou '' (não achou) */
  metodo?: string
  estoque: number
  preco: number
  situacao: string
  produto_codigo: string
  produto_descricao: string
}

export interface PaginaProdutosTray {
  sucesso: boolean
  pagina: number
  limite: number
  total_produtos: number
  produtos_nesta_pagina: number
  proxima_pagina: number | null
  linhas: LinhaProdutoTray[]
  falhas: { produto_id: string; motivo: string }[]
  campos_produto: string[]
  campos_variacao: string[]
}

export async function conferirProdutosTray(
  empresaId: string,
  pagina: number,
  limite = 10,
): Promise<PaginaProdutosTray> {
  return await pb.send<PaginaProdutosTray>(
    `/backend/v1/tray/produtos/conferencia?empresa_id=${encodeURIComponent(empresaId)}&pagina=${pagina}&limite=${limite}`,
    { method: 'GET' },
  )
}

/** Homologação do aplicativo na Tray (pocketbase/hooks/tray_homologacao.js). */
export interface PassoHomologacaoTray {
  ordem: number
  etapa: string
  metodo: string
  rota: string
  status_http: number
  observacao: string
}

export interface ResultadoHomologacaoTray {
  sucesso: boolean
  mensagem?: string
  execucao_id: string
  loja_host?: string
  ip_publico_saida?: string
  url_callback?: string
  multicd_ativo?: boolean
  centros_distribuicao?: number
  passos: PassoHomologacaoTray[]
}

export interface EvidenciaTray {
  ordem: number
  etapa: string
  metodo: string
  rota: string
  url_exemplo: string
  request_json: string
  status_http: number
  response_json: string
  duracao_ms: number
  observacao: string
  criado_em: string
}

export async function executarHomologacaoTray(
  empresaId: string,
  opcoes: {
    produtoId?: string
    produtoVariacaoId?: string
    variacaoId?: string
    gravarEstoque: boolean
  },
): Promise<ResultadoHomologacaoTray> {
  return await pb.send<ResultadoHomologacaoTray>('/backend/v1/tray/homologacao/executar', {
    method: 'POST',
    body: {
      empresa_id: empresaId,
      produto_id: opcoes.produtoId || '',
      produto_variacao_id: opcoes.produtoVariacaoId || '',
      variacao_id: opcoes.variacaoId || '',
      gravar_estoque: opcoes.gravarEstoque,
    },
  })
}

export async function obterEvidenciasTray(empresaId: string): Promise<{
  sucesso: boolean
  execucao_id: string
  evidencias: EvidenciaTray[]
}> {
  return await pb.send(
    `/backend/v1/tray/homologacao/evidencias?empresa_id=${encodeURIComponent(empresaId)}`,
    { method: 'GET' },
  )
}

/** Importação de descrição e imagens da Tray para os produtos do Trevvo (pocketbase/hooks/tray_midia.js). */
export interface LinhaMidiaTray {
  produto_tray: string
  nome: string
  variacao: string
  referencia: string
  produtos_trevvo: string
  descricao: string
  imagens: number
  situacao: string
  observacao: string
}

export interface PaginaMidiaTray {
  sucesso: boolean
  simulacao: boolean
  pagina: number
  limite: number
  total_produtos: number
  produtos_nesta_pagina: number
  proxima_pagina: number | null
  linhas: LinhaMidiaTray[]
}

export async function importarMidiaTray(
  empresaId: string,
  pagina: number,
  opcoes: { limite?: number; sobrescrever?: boolean; simular?: boolean } = {},
): Promise<PaginaMidiaTray> {
  return await pb.send<PaginaMidiaTray>('/backend/v1/tray/produtos/importar-midia', {
    method: 'POST',
    body: {
      empresa_id: empresaId,
      pagina,
      limite: opcoes.limite ?? 5,
      sobrescrever: !!opcoes.sobrescrever,
      simular: !!opcoes.simular,
    },
  })
}

/** Envio de estoque/preço para a Tray (pocketbase/hooks/tray_envio.js). Só administrador. */
export interface ResultadoEnvioTray {
  anuncio_id: string
  variacao_id: string
  estoque: number | null
  preco: number | null
  ok_estoque: boolean | null
  ok_preco: boolean | null
  mensagem: string
}

export async function enviarParaTray(dados: {
  empresa_id: string
  itens: { anuncio_id: string; variacao_id: string }[]
  enviar_estoque: boolean
  enviar_preco: boolean
  descontar_negativo_ids: string[]
}): Promise<{ sucesso: boolean; resultados: ResultadoEnvioTray[] }> {
  return await pb.send('/backend/v1/tray/envio/executar', {
    method: 'POST',
    body: { ...dados, confirmar: true },
  })
}

/** Pedidos da Tray (pocketbase/hooks/tray_pedidos.js): prévia somente leitura. */
export interface ItemPedidoTray {
  anuncio_id: string
  variacao_id: string
  nome: string
  referencia: string
  quantidade: number
  preco: number
  unidades: number
  produto_codigo: string
  produto_descricao: string
  quantidade_trevvo: number
  preco_unitario_trevvo: number
  situacao: string
}

export interface PedidoTray {
  pedido_id: string
  data: string
  hora: string
  status: string
  canal: string
  codigo_externo: string
  cliente_nome: string
  cliente_documento: string
  cliente_cidade: string
  cliente_uf: string
  cliente_trevvo_codigo: string
  cliente_trevvo_nome: string
  cliente_situacao: string
  forma_pagamento: string
  envio: string
  subtotal: number
  frete: number
  desconto: number
  total: number
  itens: ItemPedidoTray[]
  itens_ok: number
  pronto: boolean
}

export interface PaginaPedidosTray {
  sucesso: boolean
  pagina: number
  limite: number
  total_pedidos: number
  proxima_pagina: number | null
  pedidos: PedidoTray[]
  falhas: { pedido_id: string; motivo: string }[]
  campos_pedido: string[]
  campos_item: string[]
  campos_cliente: string[]
}

export async function conferirPedidosTray(
  empresaId: string,
  pagina: number,
  limite = 10,
): Promise<PaginaPedidosTray> {
  return await pb.send<PaginaPedidosTray>(
    `/backend/v1/tray/pedidos/conferencia?empresa_id=${encodeURIComponent(empresaId)}&pagina=${pagina}&limite=${limite}`,
    { method: 'GET', requestKey: null },
  )
}

/** Importação dos pedidos "A ENVIAR" (pocketbase/hooks/tray_pedidos_importar.js). */
export interface PedidoImportadoTray {
  pedido_id: string
  venda_id: string
  venda_numero: number
  canal: string
  pedido_marketplace: string
  envio_marketplace?: string
  rastreio_marketplace?: string
  enviar_ate?: string
  campos_data?: string[]
  cliente: string
  cliente_novo: boolean
  total: number
  avisos: string[]
}

export interface PedidoIgnoradoTray {
  pedido_id: string
  canal: string
  motivo: string
}

export interface LoteImportacaoTray {
  sucesso: boolean
  pagina: number
  total_pedidos_lista: number
  pagina_concluida: boolean
  proxima_pagina: number | null
  importados: PedidoImportadoTray[]
  ignorados: PedidoIgnoradoTray[]
  ja_importados: number
  envios_completados?: number
  outros_status: number
  fora_do_periodo?: number
  /** status da Tray lido nesta chamada e lista de status "A enviar..." percorridos */
  status_lido?: string
  status_a_enviar?: string[]
  status_erro?: string
  /** marca da versão do hook no servidor (diagnóstico de deploy) */
  versao_hook?: string
}

export async function importarPedidosTray(dados: {
  empresa_id: string
  pagina: number
  data_inicio: string
  execucao_id: string
  pedido_ids?: string[]
  ignorar_ids?: string[]
  reimportar_cancelados?: boolean
}): Promise<LoteImportacaoTray> {
  return await pb.send<LoteImportacaoTray>('/backend/v1/tray/pedidos/importar-v2', {
    method: 'POST',
    body: { ...dados, confirmar: true },
    requestKey: null,
  })
}

export interface PedidoConferidoTray {
  venda_id: string
  pedido_id: string
  status_tray: string
  pode_faturar: boolean
  motivo: string
}

/**
 * Antes de faturar: relê na Tray (e, no Mercado Livre, direto no ML) se o pedido ainda pode ser
 * faturado. Devolve venda_id -> motivo para os que NÃO podem (ex.: cancelado). Em erro de
 * consulta não bloqueia: a checagem é uma proteção extra.
 */
export async function pedidosQueNaoPodemFaturar(
  empresaId: string,
  vendas: { id: string; canal_externo?: string }[],
): Promise<Record<string, string>> {
  const bloqueados: Record<string, string> = {}
  for (let i = 0; i < vendas.length; i += 25) {
    const lote = vendas.slice(i, i + 25)
    try {
      const r = await pb.send<{ sucesso: boolean; conferidos: PedidoConferidoTray[] }>(
        '/backend/v1/tray/pedidos/importar-v2',
        {
          method: 'POST',
          body: { empresa_id: empresaId, conferir_venda_ids: lote.map((v) => v.id) },
          requestKey: null,
        },
      )
      for (const c of r.conferidos || []) {
        if (!c.pode_faturar) bloqueados[c.venda_id] = c.motivo
      }
    } catch {
      // sem bloqueio
    }
    const doMl = lote.filter((v) => {
      const canal = (v.canal_externo || '').toUpperCase()
      return !bloqueados[v.id] && (canal.includes('MERCADO') || canal.includes('AMAZON'))
    })
    if (doMl.length > 0) {
      try {
        const r = await situacaoPedidosMarketplace(
          empresaId,
          'consultar',
          doMl.map((v) => v.id),
        )
        for (const x of r.resultados || []) {
          if (x.cancelado || x.pedido_status === 'cancelled') {
            bloqueados[x.venda_id] = (x.canal || '').includes('AMAZON')
              ? 'Pedido cancelado na Amazon'
              : 'Pedido cancelado no Mercado Livre'
          }
        }
      } catch {
        // sem bloqueio
      }
    }
  }
  return bloqueados
}

/** Apaga pedidos importados da Tray ainda em aberto (pocketbase/hooks/tray_pedidos_desfazer.js). */
export async function previaDesfazerPedidosTray(empresaId: string): Promise<{
  sucesso: boolean
  quantidade: number
  valor_total: number
  data_mais_antiga: string
  data_mais_nova: string
}> {
  return await pb.send('/backend/v1/tray/pedidos/desfazer', {
    method: 'POST',
    body: { empresa_id: empresaId, previa: true, confirmar: true },
    requestKey: null,
  })
}

export async function desfazerPedidosTray(empresaId: string): Promise<{
  sucesso: boolean
  apagados: number
  falhas: { numero: number; motivo: string }[]
  restantes: number
}> {
  return await pb.send('/backend/v1/tray/pedidos/desfazer', {
    method: 'POST',
    body: { empresa_id: empresaId, previa: false, confirmar: true },
    requestKey: null,
  })
}

// ---- Pedidos Tray em aberto x situação no marketplace (mercadolivre_pedidos_situacao.js) ----

export interface SituacaoMarketplace {
  venda_id: string
  numero: number
  canal?: string
  /** consultar: 'ja_tratado' | 'pendente' | 'indefinido' */
  conclusao?: string
  /** true quando o marketplace (ML ou Amazon) diz que o pedido foi cancelado */
  cancelado?: boolean
  pedido_status?: string
  envio_status?: string
  envio_substatus?: string
  detalhe?: string
  /** marcar_fora */
  ok?: boolean
  mensagem?: string
}

export async function situacaoPedidosMarketplace(
  empresaId: string,
  acao: 'consultar' | 'marcar_fora',
  vendaIds: string[],
): Promise<{ sucesso: boolean; resultados: SituacaoMarketplace[] }> {
  return await pb.send('/backend/v1/marketplaces/pedidos-situacao', {
    method: 'POST',
    body: { empresa_id: empresaId, acao, venda_ids: vendaIds, confirmar: acao === 'marcar_fora' },
    requestKey: null,
  })
}

// ---- Nota fiscal dos pedidos Tray (pocketbase/hooks/tray_notas_fiscais.js) ----

export interface NotaNaTray {
  numero: string
  serie: string
  chave: string
  data: string
}

export interface ResultadoNotaTray {
  venda_id: string
  numero: number
  pedido_tray: string
  ok: boolean
  enviada: boolean
  mensagem: string
  notas_tray: NotaNaTray[]
  /** Trecho da resposta da Tray (sem token), para conferência. */
  resposta_tray?: string
  /** Data (UTC) em que o Trevvo registrou esta nota na Tray com sucesso, se já registrou. */
  enviada_pelo_trevvo_em?: string
}

/** Lê (consultar) ou registra (enviar) a NF-e no pedido da Tray. Até 25 vendas por chamada. */
export async function notasFiscaisTray(
  empresaId: string,
  acao: 'consultar' | 'enviar',
  vendaIds: string[],
  formato: 'form' | 'form-invoice' | 'json' = 'form',
): Promise<{ sucesso: boolean; resultados: ResultadoNotaTray[] }> {
  return await pb.send('/backend/v1/tray/notas-fiscais', {
    method: 'POST',
    body: {
      empresa_id: empresaId,
      acao,
      venda_ids: vendaIds,
      confirmar: acao === 'enviar',
      formato,
    },
    requestKey: null,
  })
}
