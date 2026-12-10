import pb from "@/lib/pocketbase/client";
import {
  Produto,
  ProdutoKitItem,
  obterProdutoPorId,
  salvarProduto,
  recalcularMargem,
} from "@/services/produtos";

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
  { campo: "ncm", nome: "NCM" },
  { campo: "cest", nome: "CEST" },
  { campo: "origem", nome: "origem" },
  { campo: "cst_icms", nome: "CST do ICMS" },
  { campo: "csosn", nome: "CSOSN" },
  { campo: "cst_pis_saida", nome: "CST do PIS" },
  { campo: "cst_cofins_saida", nome: "CST da COFINS" },
];

function normalizar(v: unknown): string {
  return String(v ?? "")
    .replace(/[.\s]/g, "")
    .trim();
}

/**
 * Lista as diferenças de tributação entre o kit e um item. Vazio = mesma tributação.
 */
export function diferencasDeTributacao(
  kit: Partial<Produto>,
  item: Partial<Produto>,
): string[] {
  const dif: string[] = [];
  for (const c of CAMPOS_TRIBUTACAO) {
    if (normalizar(kit[c.campo]) !== normalizar(item[c.campo]))
      dif.push(c.nome);
  }
  return dif;
}

/**
 * Confere se um produto pode entrar na composição do kit. Lança erro com a explicação.
 */
export async function validarItemParaKit(
  kitId: string,
  itemId: string,
): Promise<void> {
  if (kitId === itemId) throw new Error("O kit não pode ser item dele mesmo.");
  const [kit, item] = await Promise.all([
    obterProdutoPorId(kitId),
    obterProdutoPorId(itemId),
  ]);
  if (item.tipo === "Kit") {
    throw new Error(
      "Um kit não pode ter outro kit na composição. Use o produto base.",
    );
  }
  if (item.tipo === "Serviço") {
    throw new Error("Serviço não pode fazer parte de um kit.");
  }
  const dif = diferencasDeTributacao(kit, item);
  if (dif.length > 0) {
    throw new Error(
      `O item #${item.codigo} tem tributação diferente do kit (${dif.join(", ")}). ` +
        "Kit com itens de tributação diferente ainda não é permitido (aguardando o contador). " +
        "Ajuste o fiscal do kit ou use só itens com a mesma tributação.",
    );
  }
}

export interface KitDoProduto {
  vinculoId: string;
  quantidade: number;
  kit: Produto;
  /** Quantos itens diferentes a composição tem (1 = kit só deste produto). */
  totalItens: number;
}

/** Kits (ativos ou não) que usam este produto na composição. */
export async function listarKitsDoProduto(
  produtoId: string,
): Promise<KitDoProduto[]> {
  const vinculos = await pb
    .collection("produtos_kit_itens")
    .getFullList<ProdutoKitItem>({
      filter: pb.filter("produto_item_id = {:p} && ativo = true", {
        p: produtoId,
      }),
      expand: "produto_kit_id",
      requestKey: null,
    });
  const lista = vinculos
    .map((v) => ({
      vinculoId: v.id,
      quantidade: v.quantidade,
      kit: (v.expand as { produto_kit_id?: Produto } | undefined)
        ?.produto_kit_id as Produto,
      totalItens: 1,
    }))
    .filter((k) => !!k.kit);
  if (lista.length === 0) return lista;

  // Conta os itens de cada kit (kit misto aparece como "+ outros itens")
  const filtroKits = lista
    .map((k) => `produto_kit_id = '${k.kit.id}'`)
    .join(" || ");
  const todos = await pb
    .collection("produtos_kit_itens")
    .getFullList<ProdutoKitItem>({
      filter: `ativo = true && (${filtroKits})`,
      fields: "id,produto_kit_id",
      requestKey: null,
    });
  const contagem = new Map<string, number>();
  for (const t of todos)
    contagem.set(t.produto_kit_id, (contagem.get(t.produto_kit_id) || 0) + 1);
  for (const k of lista) k.totalItens = contagem.get(k.kit.id) || 1;

  return lista.sort((a, b) => a.quantidade - b.quantidade);
}

export interface DisponivelKitEmpresa {
  empresa_id: string;
  disponivel: number;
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
  const itens = await pb
    .collection("produtos_kit_itens")
    .getFullList<ProdutoKitItem>({
      filter: pb.filter("produto_kit_id = {:k} && ativo = true", { k: kitId }),
      expand: "produto_item_id",
      requestKey: null,
    });
  const controlados = itens.filter(
    (i) =>
      i.quantidade > 0 && i.expand?.produto_item_id?.controla_estoque !== false,
  );
  if (controlados.length === 0 || empresaIds.length === 0) {
    return empresaIds.map((e) => ({ empresa_id: e, disponivel: 0 }));
  }

  const filtroProd = controlados
    .map((i) => `produto_id = '${i.produto_item_id}'`)
    .join(" || ");
  const filtroEmp = empresaIds.map((e) => `empresa_id = '${e}'`).join(" || ");
  const saldos = await pb
    .collection("estoque_saldos")
    .getFullList<{
      empresa_id: string;
      produto_id: string;
      quantidade: number;
    }>({
      filter: `(${filtroProd}) && (${filtroEmp})`,
      fields: "empresa_id,produto_id,quantidade",
      requestKey: null,
    });
  const saldo = new Map<string, number>();
  for (const s of saldos) {
    const chave = `${s.empresa_id}|${s.produto_id}`;
    saldo.set(chave, (saldo.get(chave) || 0) + (Number(s.quantidade) || 0));
  }

  return empresaIds.map((empresaId) => {
    let menor = Infinity;
    for (const i of controlados) {
      const s = saldo.get(`${empresaId}|${i.produto_item_id}`) || 0;
      menor = Math.min(menor, Math.floor(s / i.quantidade));
    }
    return {
      empresa_id: empresaId,
      disponivel: Math.max(0, menor === Infinity ? 0 : menor),
    };
  });
}

async function obterUnidadeKitId(): Promise<string> {
  const lista = await pb
    .collection("unidades_medida")
    .getList<{ id: string }>(1, 1, {
      filter: "sigla = 'KIT' && ativo = true",
      requestKey: null,
    });
  if (lista.items.length === 0) {
    throw new Error(
      "Cadastre a unidade de medida KIT (Cadastros > Unidades de Medida) antes de criar kits.",
    );
  }
  return lista.items[0].id;
}

export interface NovoKitDados {
  quantidade: number;
  descricao: string;
  preco_venda: number;
  gtin?: string;
}

/** Descrição sugerida: "KIT C/ 04 <descrição do produto>" (máx. 120). */
export function sugerirDescricaoKit(
  base: Pick<Produto, "descricao">,
  quantidade: number,
): string {
  const q = String(Math.max(1, Math.floor(quantidade || 0))).padStart(2, "0");
  return `KIT C/ ${q} ${base.descricao || ""}`.trim().slice(0, 120);
}

/**
 * Cria um kit do produto base: novo produto tipo Kit (código novo, unidade KIT, sem estoque
 * próprio, fiscal copiado do base) + 1 item na composição (base x quantidade).
 */
export async function criarKitDoProduto(
  baseId: string,
  dados: NovoKitDados,
): Promise<Produto> {
  const qtd = Number(dados.quantidade);
  if (!Number.isInteger(qtd) || qtd < 2 || qtd > 10000) {
    throw new Error(
      "Informe a quantidade do kit (número inteiro a partir de 2).",
    );
  }
  const descricao = (dados.descricao || "").trim();
  if (!descricao) throw new Error("Informe a descrição do kit.");
  const preco = Number(dados.preco_venda);
  if (!(preco > 0)) throw new Error("Informe o preço de venda do kit.");

  const base = await obterProdutoPorId(baseId);
  if (base.tipo !== "Produto")
    throw new Error(
      "Só é possível criar kit de um produto (não de kit ou serviço).",
    );

  const unidadeKit = await obterUnidadeKitId();
  const custoFinal =
    Math.round((Number(base.custo_final) || 0) * qtd * 100) / 100;
  const multiplica = (v?: number) =>
    v ? Math.round(v * qtd * 10000) / 10000 : v;

  const payload: Partial<Produto> = {
    ...base,
    id: undefined,
    codigo: undefined,
    tipo: "Kit",
    ativo: true,
    descricao,
    descricao_reduzida: "",
    gtin: (dados.gtin || "").trim(),
    gtin_tributavel: "",
    referencia: "",
    descricao_site: "",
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
      custoFinal > 0
        ? recalcularMargem(preco, custoFinal)
        : base.margem_percentual,
    preco_promocional: 0,
    preco_atacado: 0,
    qtd_minima_atacado: 0,
    promocao_inicio: "",
    promocao_fim: "",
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
    data_ultima_compra: "",
    nota_ultima_compra: "",
    created: undefined,
    updated: undefined,
    created_by: undefined,
    updated_by: undefined,
    expand: undefined,
  };

  const kit = await salvarProduto(payload);

  try {
    await pb.collection("produtos_kit_itens").create({
      ativo: true,
      produto_kit_id: kit.id,
      produto_item_id: base.id,
      quantidade: qtd,
      created_by: pb.authStore.record?.id || null,
      updated_by: pb.authStore.record?.id || null,
    });
  } catch (err) {
    // Sem composição o kit não pode ficar ativo: desativa e avisa
    try {
      await pb.collection("produtos").update(kit.id, { ativo: false });
    } catch (_) {
      /* ignora */
    }
    throw new Error(
      `O kit #${kit.codigo} foi criado, mas a composição falhou e ele ficou inativo. ` +
        (err instanceof Error ? err.message : ""),
    );
  }
  return kit;
}
