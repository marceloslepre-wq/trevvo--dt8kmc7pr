import pb from '@/lib/pocketbase/client'
import {
  CanalMargem,
  FaixaMargem,
  IMPOSTOS_PADRAO,
  ImpostosVendaPerfil,
  RegraPerfilVenda,
  ResultadoMargemCanal,
  calcularMargemCanal,
  faixaMargem,
  impostosDasRegras,
  listarCanaisMargem,
} from '@/services/canaisMargem'
import { calcularCustoFinal } from '@/services/produtos'

/**
 * Relatório "Margem por canal" (Relatórios) e aviso do Painel.
 * Mesmo cálculo da aba Preços do produto (MargemPorCanal): preço no canal = preço próprio
 * gravado no canal ou (preço da loja do canal, ou preço geral) + acréscimo do canal; valor
 * recebido gravado (importação Amazon/Shopee, Preencher do Mercado Livre ou digitado).
 * A margem usada nas faixas é a margem líquida sobre o valor recebido, como na aba Preços.
 */

export interface ProdutoMargem {
  id: string
  codigo: number
  descricao: string
  ativo: boolean
  custo: number
  precoGeral: number
  perfilId: string
  grupoId: string
  categoriaId: string
  marcaId: string
}

export interface CelulaMargem {
  canalId: string
  /** true = o produto tem preço ou valor recebido gravado neste canal. */
  temDados: boolean
  precoProprio: boolean
  r: ResultadoMargemCanal
  /** null quando o produto não tem custo ou preço (margem sem sentido). */
  faixa: FaixaMargem | null
  unidades: number
  faturamento: number
  vendasEm: string
  /** De onde veio o preço/recebido gravado: api_mercadolivre, api_amazon, relatorio, manual ('' = antigo). */
  origem: string
  /** Quando o preço/recebido foi gravado ('' = sem dados no canal). */
  atualizadoEm: string
  /** Dados gravados há mais de DIAS_DADOS_ANTIGOS dias. */
  antigo: boolean
  /** Canal de marketplace (tem comissão/taxa/despesas) sem nada gravado: produto sem anúncio. */
  semAnuncio: boolean
  /** Data/hora da venda mais recente no período (vendas do Trevvo; '' = sem venda). */
  ultimaVenda?: string
  /** Preço unitário praticado nessa última venda. */
  ultimoPreco?: number
}

/** Canal com comissão, taxa ou despesas = marketplace: sem dado gravado, não há anúncio. */
export function canalExigeAnuncio(canal: CanalMargem): boolean {
  return (
    (Number(canal.comissao_percentual) || 0) > 0 ||
    (Number(canal.taxa_fixa) || 0) > 0 ||
    (Number(canal.despesas_percentual) || 0) > 0
  )
}

/** Preço/valor recebido gravado há mais que isto é marcado como antigo no relatório. */
export const DIAS_DADOS_ANTIGOS = 7

export interface LinhaMargem {
  produto: ProdutoMargem
  celulas: Record<string, CelulaMargem>
  semCusto: boolean
  /** Nenhuma nota de entrada lançada no Trevvo atualizou o custo (custo veio do cadastro/importação). */
  custoSemEntrada: boolean
  unidadesTotal: number
  faturamentoTotal: number
}

export interface BaseMargens {
  canais: CanalMargem[]
  linhas: LinhaMargem[]
}

type RegistroProduto = {
  id: string
  codigo?: number
  descricao?: string
  ativo?: boolean
  preco_venda?: number
  custo_final?: number
  preco_custo?: number
  outras_despesas_percentual?: number
  rebaixa_percentual?: number
  perfil_tributario_id?: string
  grupo_id?: string
  categoria_id?: string
  marca_id?: string
}

const CAMPOS_PRODUTO =
  'id,codigo,descricao,ativo,preco_venda,custo_final,preco_custo,outras_despesas_percentual,rebaixa_percentual,perfil_tributario_id,grupo_id,categoria_id,marca_id'

function paraProduto(p: RegistroProduto): ProdutoMargem {
  const custo =
    Number(p.custo_final) ||
    calcularCustoFinal(
      Number(p.preco_custo) || 0,
      Number(p.outras_despesas_percentual) || 0,
      Number(p.rebaixa_percentual) || 0,
    )
  return {
    id: p.id,
    codigo: Number(p.codigo) || 0,
    descricao: p.descricao || '',
    ativo: p.ativo !== false,
    custo,
    precoGeral: Number(p.preco_venda) || 0,
    perfilId: p.perfil_tributario_id || '',
    grupoId: p.grupo_id || '',
    categoriaId: p.categoria_id || '',
    marcaId: p.marca_id || '',
  }
}

type LinhaPrecoCanal = {
  produto_id: string
  canal_id: string
  preco?: number
  valor_recebido?: number
  unidades_vendidas?: number
  vendas_atualizadas_em?: string
  origem?: string
  precos_atualizados_em?: string
  updated?: string
  expand?: { produto_id?: RegistroProduto }
}

export async function carregarBaseMargens(params: {
  assinanteId: string | null
  /** Inclui produtos ativos sem preço/recebido gravado em nenhum canal (margem só pela regra). */
  incluirAtivosSemDados?: boolean
  /** Verifica se o custo já foi atualizado por nota de entrada (consulta a mais). */
  verificarEntradas?: boolean
}): Promise<BaseMargens> {
  const { assinanteId, incluirAtivosSemDados = false, verificarEntradas = false } = params
  const filtroAssinante = assinanteId ? pb.filter('assinante_id = {:a}', { a: assinanteId }) : ''

  const canais = (await listarCanaisMargem(assinanteId, true)).filter((c) => !!c.id)

  const camposExpand = CAMPOS_PRODUTO.split(',')
    .map((c) => 'expand.produto_id.' + c)
    .join(',')
  const precosCanal = await pb.collection('produtos_precos_canal').getFullList<LinhaPrecoCanal>({
    filter: filtroAssinante,
    expand: 'produto_id',
    fields:
      'produto_id,canal_id,preco,valor_recebido,unidades_vendidas,vendas_atualizadas_em,' +
      'origem,precos_atualizados_em,updated,' +
      camposExpand,
    batch: 500,
    requestKey: null,
  })

  const produtos = new Map<string, ProdutoMargem>()
  for (const l of precosCanal) {
    const p = l.expand?.produto_id
    if (p?.id && !produtos.has(p.id)) produtos.set(p.id, paraProduto(p))
  }
  if (incluirAtivosSemDados) {
    const ativos = await pb.collection('produtos').getFullList<RegistroProduto>({
      filter: [filtroAssinante, 'ativo = true'].filter(Boolean).join(' && '),
      fields: CAMPOS_PRODUTO,
      batch: 1000,
      requestKey: null,
    })
    for (const p of ativos) if (!produtos.has(p.id)) produtos.set(p.id, paraProduto(p))
  }

  const precosLoja = new Map<string, number>()
  try {
    const lista = await pb.collection('produtos_precos_empresa').getFullList<{
      produto_id: string
      empresa_id: string
      preco_venda: number
    }>({
      filter: filtroAssinante,
      fields: 'produto_id,empresa_id,preco_venda',
      batch: 1000,
      requestKey: null,
    })
    for (const x of lista)
      if (Number(x.preco_venda) > 0)
        precosLoja.set(x.produto_id + '|' + x.empresa_id, Number(x.preco_venda))
  } catch {
    /* sem preços por loja */
  }

  const impostosPerfil = new Map<string, ImpostosVendaPerfil>()
  try {
    const regras = await pb.collection('perfis_tributarios_regras').getFullList<RegraPerfilVenda>({
      fields:
        'perfil_id,cenario,cst_icms,aliquota_icms,aliquota_fcp,reducao_bc_icms_percentual,aliquota_pis,aliquota_cofins,ativo',
      batch: 1000,
      requestKey: null,
    })
    const porPerfil = new Map<string, RegraPerfilVenda[]>()
    for (const r of regras) {
      if (!r.perfil_id) continue
      const l = porPerfil.get(r.perfil_id) || []
      l.push(r)
      porPerfil.set(r.perfil_id, l)
    }
    for (const [id, l] of Array.from(porPerfil.entries()))
      impostosPerfil.set(id, impostosDasRegras(l))
  } catch {
    /* usa o padrão */
  }

  const comEntrada = new Set<string>()
  if (verificarEntradas) {
    try {
      const pf = await pb.collection('produtos_fornecedores').getFullList<{ produto_id: string }>({
        filter: "data_ultima_compra != ''",
        fields: 'produto_id',
        batch: 1000,
        requestKey: null,
      })
      for (const x of pf) comEntrada.add(x.produto_id)
    } catch {
      /* sem a informação: não marca nada */
    }
  }

  const gravados = new Map<string, LinhaPrecoCanal>()
  for (const l of precosCanal) gravados.set(l.produto_id + '|' + l.canal_id, l)

  const limiteAntigo = Date.now() - DIAS_DADOS_ANTIGOS * 24 * 60 * 60 * 1000
  const linhas: LinhaMargem[] = []
  for (const produto of Array.from(produtos.values())) {
    const impostos = (produto.perfilId && impostosPerfil.get(produto.perfilId)) || IMPOSTOS_PADRAO
    const celulas: Record<string, CelulaMargem> = {}
    let unidadesTotal = 0
    let faturamentoTotal = 0
    for (const canal of canais) {
      const canalId = canal.id as string
      const g = gravados.get(produto.id + '|' + canalId)
      const precoGravado = Number(g?.preco) > 0 ? Number(g?.preco) : null
      const recebido = Number(g?.valor_recebido) > 0 ? Number(g?.valor_recebido) : null
      const loja = canal.empresa_id
        ? precosLoja.get(produto.id + '|' + canal.empresa_id)
        : undefined
      const base = loja !== undefined ? loja : produto.precoGeral
      const regra = Number(
        (base * (1 + (Number(canal.acrescimo_percentual) || 0) / 100)).toFixed(2),
      )
      const preco = precoGravado !== null ? precoGravado : regra
      const r = calcularMargemCanal(preco, produto.custo, canal, impostos, recebido)
      const unidades = Number(g?.unidades_vendidas) || 0
      const faturamento = unidades * preco
      unidadesTotal += unidades
      faturamentoTotal += faturamento
      const temDados = !!g && (precoGravado !== null || recebido !== null)
      const atualizadoEm = temDados ? g?.precos_atualizados_em || g?.updated || '' : ''
      const tempo = atualizadoEm ? new Date(atualizadoEm.replace(' ', 'T')).getTime() : NaN
      const semAnuncio = !temDados && canalExigeAnuncio(canal)
      celulas[canalId] = {
        canalId,
        temDados,
        precoProprio: precoGravado !== null,
        r,
        faixa:
          !semAnuncio && produto.custo > 0 && preco > 0 ? faixaMargem(r.margemSobreRecebido) : null,
        semAnuncio,
        unidades,
        faturamento,
        vendasEm: g?.vendas_atualizadas_em || '',
        origem: temDados ? g?.origem || '' : '',
        atualizadoEm,
        antigo: temDados && (!Number.isFinite(tempo) || tempo < limiteAntigo),
      }
    }
    linhas.push({
      produto,
      celulas,
      semCusto: !(produto.custo > 0),
      custoSemEntrada: verificarEntradas && !comEntrada.has(produto.id),
      unidadesTotal,
      faturamentoTotal,
    })
  }
  return { canais, linhas }
}

export interface ResumoCanal {
  canal: CanalMargem
  produtos: number
  vermelha: number
  amarela: number
  verde: number
  semCusto: number
  margemMedia: number
}

/**
 * Contagem por canal, só dos produtos com preço/recebido gravado no canal.
 * somenteAtivos: ignora produtos suspensos (usado no aviso do Painel).
 */
export function resumirPorCanal(
  base: BaseMargens,
  opcoes: { somenteAtivos?: boolean } = {},
): ResumoCanal[] {
  return base.canais.map((canal) => {
    const id = canal.id as string
    let produtos = 0
    let vermelha = 0
    let amarela = 0
    let verde = 0
    let semCusto = 0
    let soma = 0
    let comFaixa = 0
    for (const l of base.linhas) {
      const c = l.celulas[id]
      if (!c || !c.temDados) continue
      if (opcoes.somenteAtivos && !l.produto.ativo) continue
      produtos++
      if (!c.faixa) {
        semCusto++
        continue
      }
      comFaixa++
      soma += c.r.margemSobreRecebido
      if (c.faixa === 'vermelha') vermelha++
      else if (c.faixa === 'amarela') amarela++
      else verde++
    }
    return {
      canal,
      produtos,
      vermelha,
      amarela,
      verde,
      semCusto,
      margemMedia: comFaixa ? soma / comFaixa : 0,
    }
  })
}

const semAcento = (s: string) =>
  (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

/** Palavra que identifica o canal no texto do pedido (ex.: "Mercado Livre" -> "mercado"). */
const chaveCanal = (nome: string) =>
  semAcento(nome)
    .split(/[^a-z0-9]+/)
    .find((p) => p.length >= 4 && !['loja', 'virtual', 'fisica', 'shop'].includes(p)) || ''

export interface VendaCelula {
  unidades: number
  faturamento: number
  /** Data/hora da venda mais recente (finalização, senão emissão). */
  ultimaVenda: string
  /** Preço unitário praticado na venda mais recente. */
  ultimoPreco: number
}

export interface VendasPeriodo {
  /** produto_id|canal_id -> unidades e valor vendido no período, e a venda mais recente */
  porCelula: Map<string, VendaCelula>
  /** Unidades de vendas que não casaram com nenhum canal de margem. */
  unidadesSemCanal: number
  /** Vendas finalizadas e itens lidos no período (para conferência na tela). */
  vendasLidas: number
  itensLidos: number
}

export interface ProgressoVendas {
  vendas: number
  lotes: number
  feitos: number
}

/** Vendas por consulta de itens (filtro "venda_id = ... ||"); mantém a URL curta. */
const LOTE_VENDAS = 60

/**
 * Unidades e valor vendidos por produto e canal num período, a partir das vendas finalizadas
 * do próprio Trevvo (não do relatório importado). Pedido da Tray vai para o canal cujo nome
 * aparece no canal do pedido (Mercado Livre, Shopee, Amazon...), ou para o canal "Loja
 * virtual"/"site" quando não casa; venda de balcão/PDV vai para o canal "Loja física" da
 * empresa (ou o único canal sem marketplace daquela empresa).
 */
export async function carregarVendasPeriodo(
  canais: CanalMargem[],
  dataIni: string,
  dataFim: string,
  onProgresso?: (p: ProgressoVendas) => void,
): Promise<VendasPeriodo> {
  const fimExclusivo = new Date(dataFim + 'T12:00:00')
  fimExclusivo.setDate(fimExclusivo.getDate() + 1)
  const fim = fimExclusivo.toISOString().slice(0, 10)
  // 1) Vendas do período (filtro direto na coleção, rápido); 2) itens dessas vendas em lotes.
  // Filtrar vendas_itens pela venda (venda_id.status/data) obrigava o banco a cruzar todos os
  // itens com as vendas e as regras de acesso, e a tela ficava sem resposta.
  type VendaLida = {
    id: string
    empresa_id?: string
    origem_externa?: string
    canal_externo?: string
    data_emissao?: string
    data_finalizacao?: string
    created?: string
  }
  const vendas = await pb.collection('vendas').getFullList<VendaLida>({
    filter: pb.filter(
      "status = 'Finalizada' && tipo != 'Devolução' && data_emissao >= {:ini} && data_emissao < {:fim}",
      { ini: dataIni, fim },
    ),
    fields: 'id,empresa_id,origem_externa,canal_externo,data_emissao,data_finalizacao,created',
    batch: 1000,
    requestKey: null,
  })
  const vendaPorId = new Map<string, VendaLida>()
  for (const v of vendas) vendaPorId.set(v.id, v)

  type ItemLido = {
    venda_id: string
    produto_id: string
    quantidade: number
    quantidade_devolvida?: number
    valor_total: number
  }
  const ids = vendas.map((v) => v.id)
  const lotes: string[][] = []
  for (let i = 0; i < ids.length; i += LOTE_VENDAS) lotes.push(ids.slice(i, i + LOTE_VENDAS))
  const itens: ItemLido[] = []
  let proximo = 0
  let feitos = 0
  onProgresso?.({ vendas: vendas.length, lotes: lotes.length, feitos: 0 })
  const trabalhar = async () => {
    while (proximo < lotes.length) {
      const lote = lotes[proximo++]
      const filtroIds = lote.map((id) => `venda_id = '${id}'`).join(' || ')
      let tentativa = 0
      for (;;) {
        try {
          const parte = await pb.collection('vendas_itens').getFullList<ItemLido>({
            filter: `ativo = true && (${filtroIds})`,
            fields: 'venda_id,produto_id,quantidade,quantidade_devolvida,valor_total',
            batch: 1000,
            requestKey: null,
          })
          for (const it of parte) itens.push(it)
          break
        } catch (e) {
          // Excesso de requisições (429) ou instabilidade: espera e tenta de novo, até 3 vezes.
          if (++tentativa > 3) throw e
          await new Promise((r) => setTimeout(r, 1500 * tentativa))
        }
      }
      feitos++
      onProgresso?.({ vendas: vendas.length, lotes: lotes.length, feitos })
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, lotes.length) }, () => trabalhar()))

  const comChave = canais.map((c) => ({ c, chave: chaveCanal(c.nome) })).filter((x) => x.chave)
  const ehLojaVirtual = (c: CanalMargem) => /virtual|site|propri/.test(semAcento(c.nome))
  const ehLojaFisica = (c: CanalMargem) => /fisica|balcao|pdv/.test(semAcento(c.nome))
  const cache = new Map<string, string>()
  const canalDa = (v: { empresa_id?: string; origem_externa?: string; canal_externo?: string }) => {
    const k = `${v.empresa_id || ''}|${v.origem_externa || ''}|${v.canal_externo || ''}`
    if (cache.has(k)) return cache.get(k) as string
    let id = ''
    const daEmpresa = (c: CanalMargem) => !c.empresa_id || c.empresa_id === v.empresa_id
    if (v.origem_externa) {
      const texto = semAcento(v.canal_externo || '')
      const achado = texto ? comChave.find((x) => texto.includes(x.chave)) : undefined
      // Sem marketplace reconhecido: só vai para a loja virtual se o pedido for do próprio site
      // (canal vazio ou "loja/site/virtual"); marketplace sem canal de margem fica de fora.
      const doSite = !texto || /site|loja|virtual|tray/.test(texto)
      const c =
        achado?.c || (doSite ? canais.find((x) => ehLojaVirtual(x) && daEmpresa(x)) : undefined)
      id = (c?.id as string) || ''
    } else {
      const c =
        canais.find((x) => ehLojaFisica(x) && x.empresa_id === v.empresa_id) ||
        canais.find((x) => ehLojaFisica(x) && daEmpresa(x))
      id = (c?.id as string) || ''
    }
    cache.set(k, id)
    return id
  }

  const porCelula = new Map<string, VendaCelula>()
  let unidadesSemCanal = 0
  for (const it of itens) {
    const qtd = (Number(it.quantidade) || 0) - (Number(it.quantidade_devolvida) || 0)
    if (qtd <= 0 || !it.produto_id) continue
    const venda = vendaPorId.get(it.venda_id)
    if (!venda) continue
    const canalId = canalDa(venda)
    if (!canalId) {
      unidadesSemCanal += qtd
      continue
    }
    const total = Number(it.valor_total) || 0
    const valor = Number(it.quantidade) > 0 ? (total * qtd) / Number(it.quantidade) : 0
    const k = it.produto_id + '|' + canalId
    const atual = porCelula.get(k) || {
      unidades: 0,
      faturamento: 0,
      ultimaVenda: '',
      ultimoPreco: 0,
    }
    atual.unidades += qtd
    atual.faturamento += valor
    const v = venda
    const quando = v.data_finalizacao || v.data_emissao || v.created || ''
    if (quando && quando > atual.ultimaVenda) {
      atual.ultimaVenda = quando
      atual.ultimoPreco = Number(it.quantidade) > 0 ? total / Number(it.quantidade) : 0
    }
    porCelula.set(k, atual)
  }
  return { porCelula, unidadesSemCanal, vendasLidas: vendas.length, itensLidos: itens.length }
}

/** Troca os vendidos do relatório importado pelos vendidos do período. */
export function aplicarVendasPeriodo(base: BaseMargens, vendas: VendasPeriodo): BaseMargens {
  const linhas = base.linhas.map((l) => {
    const celulas: Record<string, CelulaMargem> = {}
    let unidadesTotal = 0
    let faturamentoTotal = 0
    for (const [canalId, cel] of Object.entries(l.celulas)) {
      const v = vendas.porCelula.get(l.produto.id + '|' + canalId)
      const unidades = v ? Math.round(v.unidades * 1000) / 1000 : 0
      const faturamento = v ? v.faturamento : 0
      unidadesTotal += unidades
      faturamentoTotal += faturamento
      celulas[canalId] = {
        ...cel,
        unidades,
        faturamento,
        vendasEm: '',
        ultimaVenda: v ? v.ultimaVenda : '',
        ultimoPreco: v ? v.ultimoPreco : 0,
      }
    }
    return { ...l, celulas, unidadesTotal, faturamentoTotal }
  })
  return { canais: base.canais, linhas }
}
