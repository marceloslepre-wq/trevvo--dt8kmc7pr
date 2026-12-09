import pb from "@/lib/pocketbase/client";
import { lerXlsx } from "@/lib/lerXlsx";

/**
 * Importação dos relatórios exportados da Amazon e da Shopee (enquanto não há integração):
 * lê o preço dos anúncios e o valor recebido por unidade nas vendas, acha o produto do
 * Trevvo (SKU = código da Tray, ou vínculo gravado) e grava em produtos_precos_canal.
 */

export type Marketplace = "amazon" | "shopee";

export interface AnuncioRelatorio {
  /** SKU do vendedor (Amazon: seller-sku; Shopee: SKU da variação ou de referência). */
  sku: string;
  titulo: string;
  preco: number;
  /**
   * Amazon: preço cadastrado no relatório de ofertas. Quando há vendas no período, `preco`
   * passa a ser o preço realmente cobrado (mediana) e este guarda o preço do anúncio.
   */
  precoAnuncio?: number;
  /** Mediana do valor recebido por unidade; null sem vendas no período. */
  recebido: number | null;
  unidades: number;
  pedidos: number;
}

export interface ProdutoTrevvo {
  id: string;
  codigo: number;
  descricao: string;
  referencia: string;
}

export interface LinhaImportacao {
  sku: string;
  titulo: string;
  preco: number;
  recebido: number | null;
  unidades: number;
  produto: ProdutoTrevvo | null;
  /** Como o produto foi achado: 'referencia' | 'codigo' | 'vinculo' | '' */
  origem: string;
  situacao: string;
  observacao: string;
  /** Código do Trevvo sugerido (Amazon), para conferir antes de vincular. */
  sugestao?: string;
}

// ---------------- utilidades ----------------

export function numeroBR(v: string | undefined | null): number {
  const s = String(v ?? "").trim();
  if (!s || s === "-") return 0;
  // "1.234,56" ou "1234,56" (Amazon BR) ou "1234.56" (planilhas)
  if (s.includes(","))
    return Number(s.replace(/\./g, "").replace(",", ".")) || 0;
  return Number(s) || 0;
}

function mediana(vs: number[]): number | null {
  if (vs.length === 0) return null;
  const a = vs.slice().sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  const r = a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  return Math.round(r * 100) / 100;
}

/** Parser de CSV com aspas (separador configurável). */
export function lerCsv(texto: string, sep = ","): string[][] {
  const linhas: string[][] = [];
  let campo = "";
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (aspas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else aspas = false;
      } else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === sep) {
      linha.push(campo);
      campo = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = "";
    } else campo += ch;
  }
  if (campo !== "" || linha.length > 0) {
    linha.push(campo);
    linhas.push(linha);
  }
  return linhas;
}

async function textoArquivo(arquivo: File): Promise<string> {
  const buf = await arquivo.arrayBuffer();
  let t = new TextDecoder("utf-8").decode(buf);
  if (t.includes("�")) t = new TextDecoder("windows-1252").decode(buf);
  return t.replace(/^﻿/, "");
}

function indiceCabecalho(
  linhas: string[][],
  teste: (l: string[]) => boolean,
): number {
  for (let i = 0; i < Math.min(linhas.length, 60); i++)
    if (teste(linhas[i])) return i;
  return -1;
}

function col(cab: string[], ...nomes: string[]): number {
  const n = cab.map((c) => c.trim().toLowerCase());
  for (const nome of nomes) {
    const i = n.indexOf(nome.toLowerCase());
    if (i >= 0) return i;
  }
  return -1;
}

// ---------------- Amazon ----------------

const MESES_PT: Record<string, number> = {
  jan: 0,
  fev: 1,
  mar: 2,
  abr: 3,
  mai: 4,
  jun: 5,
  jul: 6,
  ago: 7,
  set: 8,
  out: 9,
  nov: 10,
  dez: 11,
};

/** "17 de nov. de 2026 10:05:01 GMT-7" -> milissegundos (0 se não reconhecer). */
export function dataTransacaoAmazon(txt: string | undefined | null): number {
  const m = String(txt || "").match(
    /(\d{1,2}) de ([a-zç]{3})\.? de (\d{4})(?: (\d{1,2}):(\d{2}):(\d{2}))?/i,
  );
  if (!m) return 0;
  const mes = MESES_PT[m[2].toLowerCase()];
  if (mes === undefined) return 0;
  return Date.UTC(
    Number(m[3]),
    mes,
    Number(m[1]),
    Number(m[4] || 0),
    Number(m[5] || 0),
    Number(m[6] || 0),
  );
}

export interface VendaUnitaria {
  /** Data da venda (ms) ou a ordem no arquivo, para saber qual é a mais recente. */
  d: number;
  /** Preço pago por unidade. */
  pu: number;
  /** Valor recebido por unidade. */
  ru: number;
}

/**
 * Preço e recebido das MESMAS vendas (mesma regra da atualização automática): preço atual =
 * mediana das 3 vendas mais recentes; recebido = mediana das vendas (até 15, mais recentes)
 * nesse mesmo preço (±1%). Uma mudança de preço não mistura recebido antigo com preço novo.
 */
export function escolherPrecoRecebido(
  vendas: VendaUnitaria[],
): { preco: number; recebido: number; pedidos: number } | null {
  if (!vendas.length) return null;
  const ord = vendas.slice().sort((a, b) => b.d - a.d);
  const atual = mediana(ord.slice(0, 3).map((v) => v.pu));
  if (!atual || atual <= 0) return null;
  const tol = Math.max(0.5, atual * 0.01);
  const mesmos = ord.filter((v) => Math.abs(v.pu - atual) <= tol).slice(0, 15);
  const recebido = mediana(mesmos.map((v) => v.ru));
  if (!recebido) return null;
  return { preco: atual, recebido, pedidos: mesmos.length };
}

/**
 * Amazon: "Relatório de ofertas ativas" (.txt, tabulado) + "Relatório de transações por
 * intervalo de datas" (.csv). Valor recebido por pedido = soma do "total" de todas as linhas
 * do pedido (venda, tarifas, frete DBA). Só pedidos com um único SKU, com tarifa de envio/
 * tarifa já lançada e sem reembolso. Preço e recebido vêm das mesmas vendas, no preço mais
 * recente (escolherPrecoRecebido).
 */
export async function lerRelatoriosAmazon(
  ofertas: File,
  transacoes: File | null,
): Promise<AnuncioRelatorio[]> {
  const lo = lerCsv(await textoArquivo(ofertas), "\t");
  const io = indiceCabecalho(lo, (l) => l.includes("seller-sku"));
  if (io < 0)
    throw new Error('O arquivo de ofertas não tem a coluna "seller-sku".');
  const cabO = lo[io];
  const cSku = col(cabO, "seller-sku");
  const cPreco = col(cabO, "price");
  const cNome = col(cabO, "item-name");
  const anuncios = new Map<string, AnuncioRelatorio>();
  for (const l of lo.slice(io + 1)) {
    const sku = (l[cSku] || "").trim();
    if (!sku) continue;
    anuncios.set(sku, {
      sku,
      titulo: (l[cNome] || "").trim(),
      preco: Number(String(l[cPreco] || "").replace(",", ".")) || 0,
      recebido: null,
      unidades: 0,
      pedidos: 0,
    });
  }
  if (!transacoes) return Array.from(anuncios.values());

  const lt = lerCsv(await textoArquivo(transacoes), ",");
  const it = indiceCabecalho(
    lt,
    (l) => (l[0] || "").trim().toLowerCase() === "data/hora",
  );
  if (it < 0)
    throw new Error('O arquivo de transações não tem o cabeçalho "data/hora".');
  const cab = lt[it];
  const cTipo = col(cab, "tipo");
  const cPedido = col(cab, "id do pedido");
  const cSkuT = col(cab, "sku");
  const cQtd = col(cab, "quantidade");
  const cTotal = col(cab, "total");
  const cDesc = col(cab, "descrição", "descricao");
  const cVendas = col(cab, "vendas do produto");
  const cDescontos = col(cab, "descontos promocionais");
  const cData = col(cab, "data/hora");
  const pedidos = new Map<
    string,
    {
      skus: Set<string>;
      qtd: number;
      total: number;
      /** Valor pago pelo cliente (vendas do produto + descontos promocionais). */
      venda: number;
      temTarifa: boolean;
      reembolso: boolean;
      titulo: string;
      /** Data da venda (ou a posição no arquivo, se a data não for reconhecida). */
      data: number;
    }
  >();
  /** Unidades vendidas por SKU em todos os pedidos (também os com vários SKUs). */
  const vendidasSku = new Map<string, number>();
  lt.slice(it + 1).forEach((l, pos) => {
    const id = (l[cPedido] || "").trim();
    if (!id) return;
    const tipo = (l[cTipo] || "").trim().toLowerCase();
    let p = pedidos.get(id);
    if (!p) {
      p = {
        skus: new Set(),
        qtd: 0,
        total: 0,
        venda: 0,
        temTarifa: false,
        reembolso: false,
        titulo: "",
        data: 0,
      };
      pedidos.set(id, p);
    }
    p.total += numeroBR(l[cTotal]);
    if (tipo === "pedido") {
      const sku = (l[cSkuT] || "").trim();
      if (sku) p.skus.add(sku);
      p.qtd += Number(l[cQtd]) || 0;
      if (cVendas >= 0)
        p.venda +=
          numeroBR(l[cVendas]) +
          (cDescontos >= 0 ? numeroBR(l[cDescontos]) : 0);
      if (sku)
        vendidasSku.set(
          sku,
          (vendidasSku.get(sku) || 0) + (Number(l[cQtd]) || 0),
        );
      p.titulo = (l[cDesc] || "").trim();
      p.data = Math.max(
        p.data,
        dataTransacaoAmazon(cData >= 0 ? l[cData] : "") || pos,
      );
    } else if (tipo.startsWith("reembolso")) p.reembolso = true;
    else if (tipo.includes("envio") || tipo.includes("tarifa"))
      p.temTarifa = true;
  });
  const vendasSku = new Map<string, VendaUnitaria[]>();
  const tituloSku = new Map<string, string>();
  for (const p of Array.from(pedidos.values())) {
    if (
      p.skus.size !== 1 ||
      p.qtd <= 0 ||
      p.reembolso ||
      !p.temTarifa ||
      p.venda <= 0
    )
      continue;
    const sku = Array.from(p.skus)[0];
    const lista = vendasSku.get(sku) || [];
    lista.push({ d: p.data, pu: p.venda / p.qtd, ru: p.total / p.qtd });
    vendasSku.set(sku, lista);
    tituloSku.set(sku, p.titulo);
  }
  for (const [sku, vs] of Array.from(vendasSku.entries())) {
    const a = anuncios.get(sku);
    const esc = escolherPrecoRecebido(vs);
    if (a && esc) {
      a.recebido = esc.recebido;
      a.pedidos = esc.pedidos;
      // Preço e recebido dos MESMOS pedidos: o preço do relatório de ofertas é o preço de
      // tabela do anúncio, e a Amazon pode vender mais barato (promoção, preço Business,
      // cupom). Ex.: Curatec Gel 150 ml anunciado a 138,60 e vendido a 90,78; com o preço de
      // tabela, a diferença para o recebido virava "comissão/taxa" de 53%.
      a.precoAnuncio = a.preco;
      a.preco = esc.preco;
    }
  }
  for (const [sku, qtd] of Array.from(vendidasSku.entries())) {
    const a = anuncios.get(sku);
    if (a) a.unidades = qtd;
  }
  return Array.from(anuncios.values());
}

// ---------------- Shopee ----------------

/**
 * Shopee: "Editar em Massa > Informações de vendas" (.xlsx) + "Minha Renda" (.xlsx, aba Renda)
 * + "Meus Pedidos > Exportar" (.xlsx, opcional).
 * Na Minha Renda a coluna SKU traz o ID do anúncio; o SKU do vendedor vem do Editar em Massa.
 * Valor recebido por pedido = "Quantia total lançada"; unidades = preço do produto ÷ preço do
 * anúncio. A Minha Renda só traz pedidos já liberados (atrasa 7 a 15 dias), então as vendas
 * recentes vêm do relatório de pedidos, com o recebido calculado pelas taxas do pedido
 * (estimarRecebidoPedido). Preço e recebido das mesmas vendas, no preço mais recente
 * (escolherPrecoRecebido). Só pedidos com um único item e sem cancelamento/reembolso.
 */
export async function lerRelatoriosShopee(
  massa: File,
  renda: File | null,
  pedidosArq: File | null = null,
): Promise<AnuncioRelatorio[]> {
  const lm = await lerXlsx(massa);
  const im = indiceCabecalho(
    lm,
    (l) => (l[0] || "").trim() === "ID do Produto",
  );
  if (im < 0)
    throw new Error(
      'O arquivo do Editar em Massa não tem a coluna "ID do Produto".',
    );
  const anuncios = new Map<string, AnuncioRelatorio>();
  const skusDoProduto = new Map<string, string[]>();
  for (const l of lm.slice(im + 1)) {
    const pid = (l[0] || "").trim();
    if (!/^\d+$/.test(pid)) continue;
    const sku = ((l[5] || "").trim() || (l[4] || "").trim()).trim();
    if (!sku) continue;
    const preco = Number(String(l[6] || "").replace(",", ".")) || 0;
    const titulo = [(l[1] || "").trim(), (l[3] || "").trim()]
      .filter(Boolean)
      .join(" - ");
    if (!anuncios.has(sku)) {
      anuncios.set(sku, {
        sku,
        titulo,
        preco,
        recebido: null,
        unidades: 0,
        pedidos: 0,
      });
    }
    const lista = skusDoProduto.get(pid) || [];
    if (!lista.includes(sku)) lista.push(sku);
    skusDoProduto.set(pid, lista);
  }
  if (!renda && !pedidosArq) return Array.from(anuncios.values());

  // Uma venda por pedido (ID do pedido): a da Minha Renda (valor real) vale mais que a estimada.
  const vendasPedido = new Map<
    string,
    { sku: string; qtd: number; v: VendaUnitaria }
  >();
  let taxaDevolucaoFacil = 0;

  if (renda) {
    const lr = await lerXlsx(renda, "Renda");
    const ir = indiceCabecalho(
      lr,
      (l) => l.includes("ID do pedido") && l.includes("SKU"),
    );
    if (ir < 0)
      throw new Error(
        'A aba "Renda" não tem as colunas "ID do pedido" e "SKU".',
      );
    const cab = lr[ir];
    const cVer = col(cab, "Ver");
    const cPed = col(cab, "ID do pedido");
    const cReemb = col(cab, "ID do reembolso");
    const cSku = col(cab, "SKU");
    const cQuantia = col(cab, "Quantia total lançada (R$)");
    const cPrecoProd = col(cab, "Preço do produto");
    const cValReemb = col(cab, "Valor do Reembolso");
    const cData = col(cab, "Data de criação do pedido");
    const cDevFacil = col(cab, "Taxa de Devolução Fácil Shopee");
    const taxasDev: number[] = [];
    const pedidos = new Map<
      string,
      {
        ids: string[];
        quantia: number;
        preco: number;
        reemb: boolean;
        data: number;
      }
    >();
    lr.slice(ir + 1).forEach((l, pos) => {
      const id = (l[cPed] || "").trim();
      if (!id) return;
      const tipo = (l[cVer] || "").trim().toLowerCase();
      let p = pedidos.get(id);
      if (!p) {
        const dt =
          cData >= 0
            ? Date.parse(
                String(l[cData] || "")
                  .trim()
                  .slice(0, 10),
              )
            : NaN;
        p = {
          ids: [],
          quantia: 0,
          preco: 0,
          reemb: false,
          data: Number.isNaN(dt) ? -pos : dt,
        };
        pedidos.set(id, p);
      }
      const reembId = (l[cReemb] || "").trim();
      if ((reembId && reembId !== "-") || Math.abs(numeroBR(l[cValReemb])) > 0)
        p.reemb = true;
      if (tipo === "order") {
        p.quantia = numeroBR(l[cQuantia]);
        if (cDevFacil >= 0) {
          const t = Math.abs(numeroBR(l[cDevFacil]));
          if (t > 0) taxasDev.push(t);
        }
      } else if (tipo === "sku") {
        p.ids.push((l[cSku] || "").trim());
        p.preco += numeroBR(l[cPrecoProd]);
      }
    });
    // Taxa fixa por pedido que só aparece quando o pedido é liberado (hoje R$ 0,49).
    taxaDevolucaoFacil = mediana(taxasDev) || 0;
    for (const [id, p] of Array.from(pedidos.entries())) {
      if (p.reemb || p.ids.length !== 1 || p.quantia <= 0 || p.preco <= 0)
        continue;
      const skus = skusDoProduto.get(p.ids[0]) || [];
      if (skus.length !== 1) continue; // anúncio com variações: não dá para saber qual saiu
      const a = anuncios.get(skus[0]);
      if (!a || a.preco <= 0) continue;
      const qtd = Math.max(1, Math.round(p.preco / a.preco));
      vendasPedido.set(id, {
        sku: a.sku,
        qtd,
        v: { d: p.data, pu: p.preco / qtd, ru: p.quantia / qtd },
      });
    }
  }

  if (pedidosArq) {
    const lp = await lerXlsx(pedidosArq);
    const ip = indiceCabecalho(
      lp,
      (l) =>
        l.includes("ID do pedido") && l.includes("Número de referência SKU"),
    );
    if (ip < 0)
      throw new Error(
        'O relatório de pedidos não tem as colunas "ID do pedido" e "Número de referência SKU".',
      );
    const cab = lp[ip];
    const c = (nome: string) => col(cab, nome);
    const cPed = c("ID do pedido");
    const cStatus = c("Status do pedido");
    const cDevol = c("Status da Devolução / Reembolso");
    const cSkuVar = c("Número de referência SKU");
    const cSkuPrinc = c("Nº de referência do SKU principal");
    const cData = c("Data de criação do pedido");
    const cPrecoAc = c("Preço acordado");
    const cQtd = c("Quantidade");
    const cQtdDev = c("Returned quantity");
    const linhasPedido = new Map<string, string[][]>();
    for (const l of lp.slice(ip + 1)) {
      const id = (l[cPed] || "").trim();
      if (!id) continue;
      const ls = linhasPedido.get(id) || [];
      ls.push(l);
      linhasPedido.set(id, ls);
    }
    for (const [id, ls] of Array.from(linhasPedido.entries())) {
      if (vendasPedido.has(id) || ls.length !== 1) continue;
      const l = ls[0];
      const status = (l[cStatus] || "").trim().toLowerCase();
      if (
        status.startsWith("cancel") ||
        status.includes("não pago") ||
        status.includes("nao pago")
      )
        continue;
      if ((l[cDevol] || "").trim() || numeroBR(l[cQtdDev]) > 0) continue;
      const sku = (
        (l[cSkuVar] || "").trim() || (l[cSkuPrinc] || "").trim()
      ).trim();
      const a = anuncios.get(sku);
      if (!a) continue;
      const qtd = Math.max(1, Math.round(numeroBR(l[cQtd]) || 1));
      const pu = numeroBR(l[cPrecoAc]);
      const recebido = estimarRecebidoPedido(cab, l) - taxaDevolucaoFacil;
      if (pu <= 0 || recebido <= 0) continue;
      const dt = Date.parse(
        String(l[cData] || "")
          .trim()
          .replace(" ", "T"),
      );
      vendasPedido.set(id, {
        sku,
        qtd,
        v: { d: Number.isNaN(dt) ? 0 : dt, pu, ru: recebido / qtd },
      });
    }
  }

  const vendasSku = new Map<string, VendaUnitaria[]>();
  const qtdSku = new Map<string, number>();
  for (const { sku, qtd, v } of Array.from(vendasPedido.values())) {
    const lista = vendasSku.get(sku) || [];
    lista.push(v);
    vendasSku.set(sku, lista);
    qtdSku.set(sku, (qtdSku.get(sku) || 0) + qtd);
  }
  // Preço e recebido das mesmas vendas, no preço mais recente (como na Amazon): o recebido de
  // vendas a outro preço não se mistura com o preço atual.
  for (const [sku, vs] of Array.from(vendasSku.entries())) {
    const a = anuncios.get(sku);
    const esc = escolherPrecoRecebido(vs);
    if (a && esc) {
      a.recebido = esc.recebido;
      a.unidades = qtdSku.get(sku) || 0;
      a.pedidos = esc.pedidos;
      if (Math.abs(esc.preco - a.preco) >= 0.01) {
        a.precoAnuncio = a.preco;
        a.preco = esc.preco;
      }
    }
  }
  return Array.from(anuncios.values());
}

/**
 * Valor que a Shopee vai repassar num pedido do relatório "Meus Pedidos > Exportar" (pedidos de
 * um item): subtotal menos o que o vendedor banca (ação comercial, cupom, Leve Mais por Menos)
 * e as taxas líquidas (comissão, serviço, transação). Conferido com a Minha Renda (nov/2026):
 * bate no centavo, faltando só a taxa de Devolução Fácil, descontada à parte.
 */
export function estimarRecebidoPedido(cab: string[], l: string[]): number {
  const v = (nome: string) => {
    const i = col(cab, nome);
    return i >= 0 ? Math.abs(numeroBR(l[i])) : 0;
  };
  return (
    v("Subtotal do produto") -
    v("Ajuste por participação em ação comercial") -
    v("Cupom do vendedor") -
    v("Desconto da Leve Mais por Menos do vendedor") -
    v("Taxa de transação") -
    v("Taxa de comissão líquida") -
    v("Taxa de serviço líquida")
  );
}

// ---------------- Trevvo ----------------

export async function carregarProdutosTrevvo(
  assinanteId: string | null,
): Promise<ProdutoTrevvo[]> {
  return pb.collection("produtos").getFullList<ProdutoTrevvo>({
    filter: assinanteId
      ? pb.filter("assinante_id = {:a}", { a: assinanteId })
      : "",
    fields: "id,codigo,descricao,referencia",
    batch: 1000,
    requestKey: null,
  });
}

export async function carregarVinculos(
  empresaId: string,
  marketplace: Marketplace,
): Promise<Map<string, string>> {
  const recs = await pb.collection("produtos_vinculos_anuncios").getFullList<{
    produto_id: string;
    anuncio_id: string;
  }>({
    filter: pb.filter("empresa_id = {:e} && marketplace = {:m}", {
      e: empresaId,
      m: marketplace,
    }),
    fields: "produto_id,anuncio_id",
    requestKey: null,
  });
  return new Map(recs.map((r) => [r.anuncio_id, r.produto_id]));
}

/**
 * Acha o produto de cada anúncio.
 *  - Shopee: o SKU é a matrícula do Uniplus = Código do produto no Trevvo (vínculo tem prioridade).
 *  - Amazon: os SKUs são códigos da Amazon (ou misturam código da Tray, matrícula e EAN), então
 *    só vale o vínculo gravado; o código encontrado pelo SKU entra como sugestão para conferir.
 */
export function casarAnuncios(
  anuncios: AnuncioRelatorio[],
  produtos: ProdutoTrevvo[],
  vinculos: Map<string, string>,
  marketplace: Marketplace,
): LinhaImportacao[] {
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const porRef = new Map<string, ProdutoTrevvo[]>();
  const porCodigo = new Map<string, ProdutoTrevvo>();
  for (const p of produtos) {
    const r = (p.referencia || "").trim();
    if (r) porRef.set(r, (porRef.get(r) || []).concat([p]));
    porCodigo.set(String(p.codigo), p);
  }
  return anuncios.map((a) => {
    const base = {
      sku: a.sku,
      titulo: a.titulo,
      preco: a.preco,
      recebido: a.recebido,
      unidades: a.unidades,
      sugestao: "",
    };
    const notaPreco =
      a.precoAnuncio && Math.abs(a.precoAnuncio - a.preco) >= 0.01
        ? `anúncio a ${a.precoAnuncio.toFixed(2).replace(".", ",")}, vendido a ${a.preco.toFixed(2).replace(".", ",")}`
        : "";
    const vinc = vinculos.get(a.sku);
    if (vinc && porId.get(vinc)) {
      return {
        ...base,
        produto: porId.get(vinc) || null,
        origem: "vinculo",
        situacao: "",
        observacao: notaPreco,
      };
    }
    const pCodigo = /^\d+$/.test(a.sku) ? porCodigo.get(a.sku) : undefined;
    if (marketplace === "shopee") {
      if (pCodigo)
        return {
          ...base,
          produto: pCodigo,
          origem: "codigo",
          situacao: "",
          observacao: "",
        };
      return {
        ...base,
        produto: null,
        origem: "",
        situacao: "Sem produto no Trevvo",
        observacao: "",
      };
    }
    const refs = porRef.get(a.sku) || [];
    const sugestao =
      refs.length === 1
        ? String(refs[0].codigo)
        : pCodigo
          ? String(pCodigo.codigo)
          : "";
    const desc =
      refs.length === 1 ? refs[0].descricao : pCodigo ? pCodigo.descricao : "";
    return {
      ...base,
      sugestao,
      produto: null,
      origem: "",
      situacao: "Sem vínculo",
      observacao: sugestao ? `sugestão: ${sugestao} ${desc}` : "",
    };
  });
}

/** Grava (ou atualiza) o vínculo anúncio -> produto. */
export async function gravarVinculo(
  assinanteId: string | null,
  empresaId: string,
  marketplace: Marketplace,
  sku: string,
  produtoId: string,
  titulo: string,
): Promise<void> {
  const antigos = await pb
    .collection("produtos_vinculos_anuncios")
    .getFullList<{ id: string }>({
      filter: pb.filter(
        "empresa_id = {:e} && marketplace = {:m} && anuncio_id = {:a}",
        {
          e: empresaId,
          m: marketplace,
          a: sku,
        },
      ),
      fields: "id",
      requestKey: null,
    });
  for (const r of antigos)
    await pb.collection("produtos_vinculos_anuncios").delete(r.id);
  await pb.collection("produtos_vinculos_anuncios").create({
    assinante_id: assinanteId || undefined,
    produto_id: produtoId,
    empresa_id: empresaId,
    marketplace,
    anuncio_id: sku.slice(0, 40),
    variacao_id: "",
    titulo: titulo.slice(0, 300),
  });
}

/**
 * Um valor por produto: entre os anúncios do mesmo produto, o de menor valor recebido
 * (margem conservadora); sem vendas, o de menor preço.
 */
export function valoresPorProduto(linhas: LinhaImportacao[]): Map<
  string,
  {
    produto: ProdutoTrevvo;
    preco: number;
    recebido: number | null;
    sku: string;
    outros: number;
    /** Soma das unidades vendidas de todos os anúncios do produto. */
    unidades: number;
  }
> {
  const mapa = new Map<
    string,
    {
      produto: ProdutoTrevvo;
      preco: number;
      recebido: number | null;
      sku: string;
      outros: number;
      unidades: number;
    }
  >();
  for (const l of linhas) {
    if (!l.produto || l.preco <= 0) continue;
    const atual = mapa.get(l.produto.id);
    if (!atual) {
      mapa.set(l.produto.id, {
        produto: l.produto,
        preco: l.preco,
        recebido: l.recebido,
        sku: l.sku,
        outros: 0,
        unidades: Number(l.unidades) || 0,
      });
      continue;
    }
    atual.outros++;
    atual.unidades += Number(l.unidades) || 0;
    const melhor =
      l.recebido !== null &&
      (atual.recebido === null || l.recebido < atual.recebido)
        ? true
        : l.recebido === null &&
          atual.recebido === null &&
          l.preco < atual.preco;
    if (melhor) {
      atual.preco = l.preco;
      atual.recebido = l.recebido;
      atual.sku = l.sku;
    }
  }
  return mapa;
}
