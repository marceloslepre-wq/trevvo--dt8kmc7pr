import pb from '@/lib/pocketbase/client'
import {
  Produto,
  ProdutoKitItem,
  obterProdutoPorId,
  salvarProduto,
  recalcularMargem,
} from '@/services/produtos'
import { movimentarEstoque } from '@/services/estoque'

/**
 * Kits do Trevvo (decisão de 08/12/2026).
 *
 * - O kit é um produto próprio (tipo "Kit"), com código próprio (que vira o SKU dos anúncios),
 *   descrição e preço próprios. Na NF-e ele sai como 1 item (unidade KIT), com o fiscal do
 *   produto base.
 * - O kit NÃO tem saldo próprio: o disponível é o menor "saldo do item ÷ quantidade no kit"
 *   entre os itens da composição. Na venda, o estoque baixa os itens.
 * - Kit que vem pronto do fornecedor (ex.: G-Tech) NÃO é kit aqui: é um produto normal.
 * - Kit misto só é aceito quando todos os itens têm a mesma tributação do kit.
 */

/** Campos fiscais que precisam ser iguais entre o kit e cada item da composição. */
const CAMPOS_TRIBUTACAO: { campo: keyof Produto; nome: string }[] = [
  { campo: 'ncm', nome: 'NCM' },
  { campo: 'cest', nome: 'CEST' },
  { campo: 'origem', nome: 'origem' },
  { campo: 'cst_icms', nome: 'CST do ICMS' },
  { campo: 'csosn', nome: 'CSOSN' },
  { campo: 'cst_pis_saida', nome: 'CST do PIS' },
  { campo: 'cst_cofins_saida', nome: 'CST da COFINS' },
]

function normalizar(v: unknown): string {
  return String(v ?? '')
    .replace(/[.\s]/g, '')
    .trim()
}

/**
 * Lista as diferenças de tributação entre o kit e um item. Vazio = mesma tributação.
 */
export function diferencasDeTributacao(kit: Partial<Produto>, item: Partial<Produto>): string[] {
  const dif: string[] = []
  for (const c of CAMPOS_TRIBUTACAO) {
    if (normalizar(kit[c.campo]) !== normalizar(item[c.campo])) dif.push(c.nome)
  }
  return dif
}

/**
 * Confere se um produto pode entrar na composição do kit. Lança erro com a explicação.
 */
export async function validarItemParaKit(kitId: string, itemId: string): Promise<void> {
  if (kitId === itemId) throw new Error('O kit não pode ser item dele mesmo.')
  const [kit, item] = await Promise.all([obterProdutoPorId(kitId), obterProdutoPorId(itemId)])
  if (item.tipo === 'Kit') {
    throw new Error('Um kit não pode ter outro kit na composição. Use o produto base.')
  }
  if (item.tipo === 'Serviço') {
    throw new Error('Serviço não pode fazer parte de um kit.')
  }
  const dif = diferencasDeTributacao(kit, item)
  if (dif.length > 0) {
    throw new Error(
      `O item #${item.codigo} tem tributação diferente do kit (${dif.join(', ')}). ` +
        'Kit com itens de tributação diferente ainda não é permitido (aguardando o contador). ' +
        'Ajuste o fiscal do kit ou use só itens com a mesma tributação.',
    )
  }
}

export interface KitDoProduto {
  vinculoId: string
  quantidade: number
  kit: Produto
  /** Quantos itens diferentes a composição tem (1 = kit só deste produto). */
  totalItens: number
}

/** Kits (ativos ou não) que usam este produto na composição. */
export async function listarKitsDoProduto(produtoId: string): Promise<KitDoProduto[]> {
  const vinculos = await pb.collection('produtos_kit_itens').getFullList<ProdutoKitItem>({
    filter: pb.filter('produto_item_id = {:p} && ativo = true', {
      p: produtoId,
    }),
    expand: 'produto_kit_id',
    requestKey: null,
  })
  const lista = vinculos
    .map((v) => ({
      vinculoId: v.id,
      quantidade: v.quantidade,
      kit: (v.expand as { produto_kit_id?: Produto } | undefined)?.produto_kit_id as Produto,
      totalItens: 1,
    }))
    .filter((k) => !!k.kit)
  if (lista.length === 0) return lista

  // Conta os itens de cada kit (kit misto aparece como "+ outros itens")
  const filtroKits = lista.map((k) => `produto_kit_id = '${k.kit.id}'`).join(' || ')
  const todos = await pb.collection('produtos_kit_itens').getFullList<ProdutoKitItem>({
    filter: `ativo = true && (${filtroKits})`,
    fields: 'id,produto_kit_id',
    requestKey: null,
  })
  const contagem = new Map<string, number>()
  for (const t of todos) contagem.set(t.produto_kit_id, (contagem.get(t.produto_kit_id) || 0) + 1)
  for (const k of lista) k.totalItens = contagem.get(k.kit.id) || 1

  return lista.sort((a, b) => a.quantidade - b.quantidade)
}

export interface DisponivelKitEmpresa {
  empresa_id: string
  disponivel: number
}

/**
 * Disponível do kit por empresa: menor "saldo do item ÷ quantidade no kit" entre os itens
 * que controlam estoque, arredondado para baixo e nunca negativo.
 * Itens que não controlam estoque não limitam o kit.
 */
export async function calcularDisponivelDoKit(
  kitId: string,
  empresaIds: string[],
): Promise<DisponivelKitEmpresa[]> {
  const itens = await pb.collection('produtos_kit_itens').getFullList<ProdutoKitItem>({
    filter: pb.filter('produto_kit_id = {:k} && ativo = true', { k: kitId }),
    expand: 'produto_item_id',
    requestKey: null,
  })
  const controlados = itens.filter(
    (i) => i.quantidade > 0 && i.expand?.produto_item_id?.controla_estoque !== false,
  )
  if (controlados.length === 0 || empresaIds.length === 0) {
    return empresaIds.map((e) => ({ empresa_id: e, disponivel: 0 }))
  }

  const filtroProd = controlados.map((i) => `produto_id = '${i.produto_item_id}'`).join(' || ')
  const filtroEmp = empresaIds.map((e) => `empresa_id = '${e}'`).join(' || ')
  const saldos = await pb.collection('estoque_saldos').getFullList<{
    empresa_id: string
    produto_id: string
    quantidade: number
  }>({
    filter: `(${filtroProd}) && (${filtroEmp})`,
    fields: 'empresa_id,produto_id,quantidade',
    requestKey: null,
  })
  const saldo = new Map<string, number>()
  for (const s of saldos) {
    const chave = `${s.empresa_id}|${s.produto_id}`
    saldo.set(chave, (saldo.get(chave) || 0) + (Number(s.quantidade) || 0))
  }

  return empresaIds.map((empresaId) => {
    let menor = Infinity
    for (const i of controlados) {
      const s = saldo.get(`${empresaId}|${i.produto_item_id}`) || 0
      menor = Math.min(menor, Math.floor(s / i.quantidade))
    }
    return {
      empresa_id: empresaId,
      disponivel: Math.max(0, menor === Infinity ? 0 : menor),
    }
  })
}

async function obterUnidadeKitId(): Promise<string> {
  const lista = await pb.collection('unidades_medida').getList<{ id: string }>(1, 1, {
    filter: "sigla = 'KIT' && ativo = true",
    requestKey: null,
  })
  if (lista.items.length === 0) {
    throw new Error(
      'Cadastre a unidade de medida KIT (Cadastros > Unidades de Medida) antes de criar kits.',
    )
  }
  return lista.items[0].id
}

export interface NovoKitDados {
  quantidade: number
  descricao: string
  preco_venda: number
  gtin?: string
}

/** Descrição sugerida: "KIT C/ 04 <descrição do produto>" (máx. 120). */
export function sugerirDescricaoKit(base: Pick<Produto, 'descricao'>, quantidade: number): string {
  const q = String(Math.max(1, Math.floor(quantidade || 0))).padStart(2, '0')
  return `KIT C/ ${q} ${base.descricao || ''}`.trim().slice(0, 120)
}

/**
 * Cria um kit do produto base: novo produto tipo Kit (código novo, unidade KIT, sem estoque
 * próprio, fiscal copiado do base) + 1 item na composição (base x quantidade).
 */
export async function criarKitDoProduto(baseId: string, dados: NovoKitDados): Promise<Produto> {
  const qtd = Number(dados.quantidade)
  if (!Number.isInteger(qtd) || qtd < 2 || qtd > 10000) {
    throw new Error('Informe a quantidade do kit (número inteiro a partir de 2).')
  }
  const descricao = (dados.descricao || '').trim()
  if (!descricao) throw new Error('Informe a descrição do kit.')
  const preco = Number(dados.preco_venda)
  if (!(preco > 0)) throw new Error('Informe o preço de venda do kit.')

  const base = await obterProdutoPorId(baseId)
  if (base.tipo !== 'Produto')
    throw new Error('Só é possível criar kit de um produto (não de kit ou serviço).')

  const unidadeKit = await obterUnidadeKitId()
  const custoFinal = Math.round((Number(base.custo_final) || 0) * qtd * 100) / 100
  const multiplica = (v?: number) => (v ? Math.round(v * qtd * 10000) / 10000 : v)

  const payload: Partial<Produto> = {
    ...base,
    id: undefined,
    codigo: undefined,
    tipo: 'Kit',
    ativo: true,
    descricao,
    descricao_reduzida: '',
    gtin: (dados.gtin || '').trim(),
    gtin_tributavel: '',
    referencia: '',
    descricao_site: '',
    foto: undefined,
    fotos_adicionais: undefined,
    unidade_id: unidadeKit,
    unidade_tributavel_id: unidadeKit,
    fator_conversao_tributavel: 1,
    preco_compra: multiplica(base.preco_compra),
    preco_custo: multiplica(base.preco_custo),
    creditos_compra_unitario: multiplica(base.creditos_compra_unitario),
    custo_final: custoFinal,
    preco_venda: preco,
    margem_percentual:
      custoFinal > 0 ? recalcularMargem(preco, custoFinal) : base.margem_percentual,
    preco_promocional: 0,
    preco_atacado: 0,
    qtd_minima_atacado: 0,
    promocao_inicio: '',
    promocao_fim: '',
    controla_estoque: false,
    estoque_minimo: 0,
    estoque_maximo: 0,
    controla_lote_validade: false,
    vende_fracionado: false,
    peso_liquido_kg: multiplica(base.peso_liquido_kg),
    peso_bruto_kg: multiplica(base.peso_bruto_kg),
    altura_cm: undefined,
    largura_cm: undefined,
    comprimento_cm: undefined,
    data_ultima_compra: '',
    nota_ultima_compra: '',
    created: undefined,
    updated: undefined,
    created_by: undefined,
    updated_by: undefined,
    expand: undefined,
  }

  const kit = await salvarProduto(payload)

  try {
    await pb.collection('produtos_kit_itens').create({
      ativo: true,
      produto_kit_id: kit.id,
      produto_item_id: base.id,
      quantidade: qtd,
      created_by: pb.authStore.record?.id || null,
      updated_by: pb.authStore.record?.id || null,
    })
  } catch (err) {
    // Sem composição o kit não pode ficar ativo: desativa e avisa
    try {
      await pb.collection('produtos').update(kit.id, { ativo: false })
    } catch (_) {
      /* ignora */
    }
    throw new Error(
      `O kit #${kit.codigo} foi criado, mas a composição falhou e ele ficou inativo. ` +
        (err instanceof Error ? err.message : ''),
    )
  }
  return kit
}

export interface ItemComposicao {
  produto_item_id: string
  quantidade: number
  controla_estoque: boolean
  codigo?: number
  descricao?: string
}

/**
 * Composição de kits: kit_id -> itens. Sem lista de ids, carrega todos os kits do assinante.
 */
export async function carregarComposicoes(
  kitIds?: string[],
): Promise<Map<string, ItemComposicao[]>> {
  const mapa = new Map<string, ItemComposicao[]>()
  if (kitIds && kitIds.length === 0) return mapa
  const filtroIds =
    kitIds && kitIds.length > 0
      ? ` && (${kitIds.map((k) => `produto_kit_id = '${k}'`).join(' || ')})`
      : ''
  const recs = await pb.collection('produtos_kit_itens').getFullList<
    ProdutoKitItem & {
      expand?: {
        produto_item_id?: {
          codigo?: number
          descricao?: string
          controla_estoque?: boolean
        }
      }
    }
  >({
    filter: `ativo = true${filtroIds}`,
    expand: 'produto_item_id',
    fields:
      'produto_kit_id,produto_item_id,quantidade,expand.produto_item_id.codigo,expand.produto_item_id.descricao,expand.produto_item_id.controla_estoque',
    batch: 1000,
    requestKey: null,
  })
  for (const r of recs) {
    const item = r.expand?.produto_item_id
    const lista = mapa.get(r.produto_kit_id) || []
    lista.push({
      produto_item_id: r.produto_item_id,
      quantidade: Number(r.quantidade) > 0 ? Number(r.quantidade) : 1,
      controla_estoque: item?.controla_estoque !== false,
      codigo: item?.codigo,
      descricao: item?.descricao,
    })
    mapa.set(r.produto_kit_id, lista)
  }
  return mapa
}

/**
 * Disponível de um kit a partir de um mapa produto -> saldo: menor floor(saldo/qtd) entre os
 * itens que controlam estoque. Kit sem composição = 0.
 */
export function disponivelKitPorSaldos(
  comp: ItemComposicao[] | undefined,
  saldoDe: (produtoId: string) => number,
): number {
  if (!comp || comp.length === 0) return 0
  let menor = Infinity
  for (const c of comp) {
    if (!c.controla_estoque) continue
    menor = Math.min(menor, Math.floor(saldoDe(c.produto_item_id) / c.quantidade))
  }
  return menor === Infinity ? 0 : Math.max(0, menor)
}

/** Campos fiscais que o kit herda do produto base na conversão. */
const CAMPOS_FISCAIS_DO_BASE: (keyof Produto)[] = [
  'perfil_tributario_id',
  'ncm',
  'ex_tipi',
  'cest',
  'origem',
  'tipo_item_sped',
  'codigo_genero',
  'indicador_escala_relevante',
  'cnpj_fabricante',
  'c_benef',
  'cfop_venda_interna',
  'cfop_venda_interestadual',
  'cfop_compra_interna',
  'cfop_compra_interestadual',
  'cst_icms',
  'csosn',
  'mod_bc_icms',
  'aliquota_icms',
  'reducao_bc_icms_percentual',
  'aliquota_fcp',
  'mod_bc_icms_st',
  'mva_percentual',
  'reducao_bc_icms_st_percentual',
  'aliquota_icms_st',
  'aliquota_fcp_st',
  'percentual_diferimento',
  'motivo_desoneracao',
  'aliquota_icms_interestadual',
  'cst_ipi_saida',
  'cst_ipi_entrada',
  'codigo_enquadramento_ipi',
  'tipo_calculo_ipi',
  'aliquota_ipi',
  'valor_ipi_unidade',
  'cst_pis_saida',
  'cst_pis_entrada',
  'aliquota_pis',
  'cst_cofins_saida',
  'cst_cofins_entrada',
  'aliquota_cofins',
  'tipo_calculo_pis_cofins',
  'valor_pis_unidade',
  'valor_cofins_unidade',
  'natureza_receita_pis_cofins',
  'cst_ibs_cbs',
  'c_class_trib',
  'aliquota_ibs_uf',
  'aliquota_ibs_municipio',
  'aliquota_cbs',
  'reducao_ibs_cbs_percentual',
  'fiscal_revisado',
]

export interface ResultadoConversaoKit {
  kit: Produto
  /** Campos fiscais que eram diferentes do base e foram copiados dele (ex.: CEST, origem). */
  fiscalAlterado: string[]
  /** Saldos que passaram para o produto base, por empresa (em kits). */
  saldosMovidos: { empresa_id: string; kits: number; unidadesBase: number }[]
}

/**
 * Converte um produto que hoje é um kit montado pela loja (ex.: Uniplus "KIT 03UN FITA")
 * em tipo Kit, mantendo o mesmo código (anúncios e SKUs continuam valendo):
 *  1. o saldo do produto em cada loja passa para o produto base (5 kits = 15 un. do base),
 *     com ajuste de saída no kit e ajuste de entrada no base, na mesma operação;
 *  2. o produto vira tipo Kit (unidade KIT, sem estoque próprio);
 *  3. a composição recebe o base x quantidade.
 */
export async function converterProdutoEmKit(
  produtoId: string,
  baseId: string,
  quantidade: number,
): Promise<ResultadoConversaoKit> {
  const qtd = Number(quantidade)
  if (!Number.isInteger(qtd) || qtd < 2 || qtd > 10000) {
    throw new Error('Informe quantas unidades do produto base o kit tem (inteiro a partir de 2).')
  }
  if (produtoId === baseId) throw new Error('Escolha outro produto como base do kit.')
  const [produto, base] = await Promise.all([
    obterProdutoPorId(produtoId),
    obterProdutoPorId(baseId),
  ])
  if (produto.tipo !== 'Produto')
    throw new Error('Só um produto do tipo Produto pode ser convertido.')
  if (base.tipo !== 'Produto') throw new Error('O produto base precisa ser do tipo Produto.')
  if (!base.ativo) throw new Error(`O produto base #${base.codigo} está inativo. Ative-o antes.`)
  // O fiscal do kit é sempre o do produto base (decisão de 08/12): na conversão ele é copiado
  // do base, mesmo que o kit tenha vindo do Uniplus com NCM/CEST/origem diferentes ou vazios.
  const fiscalDoBase: Partial<Produto> = {}
  for (const campo of CAMPOS_FISCAIS_DO_BASE) {
    ;(fiscalDoBase as Record<string, unknown>)[campo] = (
      base as unknown as Record<string, unknown>
    )[campo]
  }
  const fiscalAlterado = diferencasDeTributacao(produto, base)
  const usadoEmKits = await pb.collection('produtos_kit_itens').getList(1, 1, {
    filter: pb.filter('produto_item_id = {:p} && ativo = true', { p: produtoId }),
    requestKey: null,
  })
  if (usadoEmKits.totalItems > 0) {
    throw new Error('Este produto já é item de outro kit e não pode virar kit.')
  }
  const unidadeKit = await obterUnidadeKitId()

  // 1. Saldo do kit passa para o produto base
  const saldos = await pb
    .collection('estoque_saldos')
    .getFullList<{ empresa_id: string; quantidade: number; custo_medio: number }>({
      filter: pb.filter('produto_id = {:p}', { p: produtoId }),
      fields: 'empresa_id,quantidade,custo_medio',
      requestKey: null,
    })
  const porEmpresa = new Map<string, { q: number; custo: number }>()
  for (const s of saldos) {
    const atual = porEmpresa.get(s.empresa_id) || { q: 0, custo: 0 }
    atual.q += Number(s.quantidade) || 0
    if (Number(s.custo_medio) > 0) atual.custo = Number(s.custo_medio)
    porEmpresa.set(s.empresa_id, atual)
  }
  const comSaldo = [...porEmpresa.entries()].filter(([, v]) => Math.abs(v.q) > 0.0001)
  if (comSaldo.length > 0 && !produto.ativo) {
    throw new Error(
      `O produto #${produto.codigo} está inativo e tem saldo. Ative-o para converter e mover o saldo.`,
    )
  }

  const saldosMovidos: ResultadoConversaoKit['saldosMovidos'] = []
  const motivo = `Conversão do produto #${produto.codigo} em kit (${qtd} x #${base.codigo})`
  for (const [empresaId, v] of comSaldo) {
    const kits = Math.abs(v.q)
    const saiDoKit = v.q > 0
    await movimentarEstoque([
      {
        empresa_id: empresaId,
        produto_id: produtoId,
        tipo: saiDoKit ? 'Saída' : 'Entrada',
        origem: saiDoKit ? 'AJUSTE_SAIDA' : 'AJUSTE_ENTRADA',
        quantidade: kits,
        documento_tipo: 'Conversão em kit',
        documento_id: produtoId,
        motivo,
      },
      {
        empresa_id: empresaId,
        produto_id: baseId,
        tipo: saiDoKit ? 'Entrada' : 'Saída',
        origem: saiDoKit ? 'AJUSTE_ENTRADA' : 'AJUSTE_SAIDA',
        quantidade: Math.round(kits * qtd * 10000) / 10000,
        ...(saiDoKit && v.custo > 0
          ? { custo_unitario: Math.round((v.custo / qtd) * 10000) / 10000 }
          : {}),
        documento_tipo: 'Conversão em kit',
        documento_id: produtoId,
        motivo,
      },
    ])
    saldosMovidos.push({
      empresa_id: empresaId,
      kits: v.q,
      unidadesBase: Math.round(v.q * qtd * 10000) / 10000,
    })
  }

  // 2. Vira tipo Kit (mesmo código)
  const kit = await salvarProduto({
    ...produto,
    ...fiscalDoBase,
    tipo: 'Kit',
    unidade_id: unidadeKit,
    unidade_tributavel_id: unidadeKit,
    fator_conversao_tributavel: 1,
    controla_estoque: false,
    controla_lote_validade: false,
    estoque_minimo: 0,
    estoque_maximo: 0,
    expand: undefined,
  })

  // 3. Composição (desativa uma composição antiga, se houver)
  const antigos = await pb.collection('produtos_kit_itens').getFullList<ProdutoKitItem>({
    filter: pb.filter('produto_kit_id = {:k} && ativo = true', { k: produtoId }),
    requestKey: null,
  })
  for (const a of antigos) await pb.collection('produtos_kit_itens').update(a.id, { ativo: false })
  await pb.collection('produtos_kit_itens').create({
    ativo: true,
    produto_kit_id: produtoId,
    produto_item_id: baseId,
    quantidade: qtd,
    created_by: pb.authStore.record?.id || null,
    updated_by: pb.authStore.record?.id || null,
  })

  return { kit, saldosMovidos, fiscalAlterado }
}
