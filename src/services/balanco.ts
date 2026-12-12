import pb from "@/lib/pocketbase/client";
import { movimentarEstoque, ItemMovimentacaoEstoque } from "@/services/estoque";
import type { Inventario } from "@/services/inventarios";

/**
 * Estoque > Balanço (contagem com a loja aberta).
 *
 * Usa as coleções inventarios / inventarios_itens com inventarios.modo = 'Balanço'.
 * O estoque do sistema de cada produto é guardado no momento da 1ª leitura
 * (saldo_na_contagem) e o ajuste é (contado - saldo_na_contagem), lançado na hora de aplicar.
 * Hook: pocketbase/hooks/estoque_balanco.js
 */

export type TipoBalanco = "Parcial" | "Geral";
export type OrigemLeitura = "Digitação" | "Câmera" | "Arquivo";

export interface LeituraBalanco {
  id: string;
  produto_id: string;
  codigo: number;
  descricao: string;
  quantidade: number;
  origem: string;
  codigo_lido: string;
  usuario_nome: string;
  desfeita: boolean;
  criado_em: string;
}

export interface ItemConferencia {
  item_id: string;
  produto_id: string;
  codigo: number;
  descricao: string;
  gtin: string;
  referencia: string;
  unidade: string;
  produto_ativo: boolean;
  nao_contado: boolean;
  quantidade_contada: number;
  saldo_na_contagem: number;
  saldo_atual: number;
  movimentou_durante: boolean;
  ajuste: number;
  custo_unitario: number;
  custo_atual: number;
  valor_ajuste: number;
  ja_aplicado: boolean;
  lote_requer_manual: boolean;
  qtd_leituras: number;
  primeira_leitura_em: string;
  ultima_leitura_em: string;
}

export interface RespostaConferencia {
  sucesso: boolean;
  balanco: {
    id: string;
    numero: number;
    status: string;
    tipo: string;
    empresa_id: string;
  };
  itens: ItemConferencia[];
  pendentes: number;
}

export interface ResultadoLeitura {
  leitura_id: string;
  item_id: string;
  produto_id: string;
  codigo: number;
  descricao: string;
  quantidade_lida: number;
  quantidade_contada: number;
}

const ROTA = "/backend/v1/estoque/balanco";

async function chamar<T>(
  acao: string,
  corpo: Record<string, unknown>,
): Promise<T> {
  return await pb.send<T>(ROTA, {
    method: "POST",
    body: { acao, ...corpo },
    requestKey: null,
  });
}

/** Mensagem legível de um erro do PocketBase/hook. */
export function mensagemErroBalanco(err: unknown): string {
  const e = err as {
    response?: { message?: string };
    data?: { message?: string };
    message?: string;
  };
  return (
    e?.response?.message ||
    e?.data?.message ||
    e?.message ||
    "Erro desconhecido."
  );
}

/**
 * Interpreta a entrada "quantidade*código" (igual ao PDV). Sem "*", quantidade = 1.
 * Aceita vírgula decimal (ex.: 2,5*123).
 */
export function interpretarEntrada(
  texto: string,
): { quantidade: number; codigo: string } | null {
  const t = (texto || "").trim();
  if (!t) return null;
  if (t.includes("*")) {
    const [q, ...resto] = t.split("*");
    const codigo = resto.join("*").trim();
    const quantidade = Number(q.trim().replace(",", "."));
    if (!codigo || !isFinite(quantidade) || quantidade === 0) return null;
    return { quantidade, codigo };
  }
  return { quantidade: 1, codigo: t };
}

export async function listarBalancos(empresaId: string): Promise<Inventario[]> {
  return await pb.collection("inventarios").getFullList<Inventario>({
    filter: `empresa_id = '${empresaId}' && modo = 'Balanço'`,
    sort: "-created",
    expand: "usuario_abertura_id,usuario_finalizacao_id",
    requestKey: null,
  });
}

export async function obterBalanco(id: string): Promise<Inventario> {
  return await pb.collection("inventarios").getOne<Inventario>(id, {
    expand: "usuario_abertura_id,usuario_finalizacao_id",
    requestKey: null,
  });
}

export async function abrirBalanco(input: {
  empresa_id: string;
  descricao: string;
  tipo: TipoBalanco;
  usuario_id?: string;
  observacao?: string;
}): Promise<Inventario> {
  const hoje = new Date();
  const dataRef = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(
    hoje.getDate(),
  ).padStart(2, "0")}`;
  return await pb.collection("inventarios").create<Inventario>({
    empresa_id: input.empresa_id,
    descricao: input.descricao.trim(),
    data_referencia: dataRef,
    tipo: input.tipo,
    modo: "Balanço",
    status: "Aberto",
    motivo_bloco_h: "01 No final do período",
    usuario_abertura_id: input.usuario_id || null,
    observacao: input.observacao?.trim() || "",
    ativo: true,
  });
}

export async function cancelarBalanco(id: string): Promise<void> {
  const inv = await obterBalanco(id);
  if (inv.status === "Finalizado") {
    throw new Error("Não é possível cancelar um balanço já aplicado.");
  }
  await pb.collection("inventarios").update(id, { status: "Cancelado" });
}

export async function lerProduto(params: {
  inventario_id: string;
  codigo?: string;
  produto_id?: string;
  quantidade: number;
  origem: OrigemLeitura;
}): Promise<ResultadoLeitura> {
  const res = await chamar<{ sucesso: boolean; leitura: ResultadoLeitura }>(
    "ler",
    params,
  );
  return res.leitura;
}

export async function lerLote(params: {
  inventario_id: string;
  linhas: { linha?: number; codigo: string; quantidade: number }[];
  origem?: OrigemLeitura;
}): Promise<{
  gravadas: number;
  problemas: { linha: number; codigo: string; motivo: string }[];
}> {
  return await chamar("ler-lote", params);
}

export async function desfazerLeitura(leituraId: string): Promise<void> {
  await chamar("desfazer", { leitura_id: leituraId });
}

export async function listarLeituras(
  inventarioId: string,
  limite = 30,
): Promise<LeituraBalanco[]> {
  const res = await chamar<{ leituras: LeituraBalanco[] }>("leituras", {
    inventario_id: inventarioId,
    limite,
  });
  return res.leituras || [];
}

export async function incluirNaoContados(
  inventarioId: string,
): Promise<number> {
  const res = await chamar<{ incluidos: number }>("incluir-nao-contados", {
    inventario_id: inventarioId,
  });
  return res.incluidos || 0;
}

export async function obterConferencia(
  inventarioId: string,
): Promise<RespostaConferencia> {
  return await chamar<RespostaConferencia>("conferencia", {
    inventario_id: inventarioId,
  });
}

/**
 * Aplica o balanço: lança no Kardex (INVENTARIO_ENTRADA / INVENTARIO_SAIDA) só os ajustes
 * que ainda não estão lá, em lotes de 50, e finaliza. Pode ser repetido sem duplicar:
 * a conferência marca o que já foi lançado.
 */
export async function aplicarBalanco(
  inventarioId: string,
  aoProgredir?: (feitos: number, total: number) => void,
): Promise<{ lancados: number; ignoradosLote: number }> {
  const conf = await obterConferencia(inventarioId);
  const b = conf.balanco;
  if (b.status === "Finalizado" || b.status === "Cancelado") {
    throw new Error(`Este balanço já está ${b.status.toLowerCase()}.`);
  }
  const agora = new Date().toISOString();
  const pendentes = conf.itens.filter(
    (i) => !i.ja_aplicado && i.ajuste !== 0 && !i.lote_requer_manual,
  );
  const ignoradosLote = conf.itens.filter((i) => i.lote_requer_manual).length;

  const movimentos: ItemMovimentacaoEstoque[] = pendentes.map((i) => {
    const entrada = i.ajuste > 0;
    return {
      empresa_id: b.empresa_id,
      produto_id: i.produto_id,
      tipo: entrada ? "Entrada" : "Saída",
      origem: entrada ? "INVENTARIO_ENTRADA" : "INVENTARIO_SAIDA",
      quantidade: Math.abs(i.ajuste),
      custo_unitario: i.custo_atual || i.custo_unitario || 0,
      data_movimento: agora,
      documento_tipo: "Balanço",
      documento_id: b.id,
      documento_numero: `BAL-${b.numero}`,
      motivo: i.nao_contado
        ? `Balanço nº ${b.numero}: não contado, zerado`
        : `Balanço nº ${b.numero}: contado ${i.quantidade_contada}, sistema na contagem ${i.saldo_na_contagem}`,
    } as ItemMovimentacaoEstoque;
  });

  const LOTE = 50;
  let feitos = 0;
  aoProgredir?.(0, movimentos.length);
  for (let i = 0; i < movimentos.length; i += LOTE) {
    const parte = movimentos.slice(i, i + LOTE);
    let erro = "";
    try {
      const res = await movimentarEstoque(parte);
      if (!res.sucesso) erro = res.message || "erro ao lançar no Kardex";
    } catch (e) {
      erro = mensagemErroBalanco(e);
    }
    if (erro) {
      throw new Error(
        `Parou depois de ${feitos} de ${movimentos.length} ajuste(s): ${erro}. ` +
          "Corrija e clique em Aplicar de novo (o que já foi lançado não se repete).",
      );
    }
    feitos += parte.length;
    aoProgredir?.(feitos, movimentos.length);
  }

  await chamar("concluir", { inventario_id: inventarioId });
  return { lancados: feitos, ignoradosLote };
}
