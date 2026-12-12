import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useEmpresaAtiva } from "@/contexts/EmpresaContext";
import { usePermissoes } from "@/contexts/PermissoesContext";
import { toast } from "@/hooks/use-toast";
import { useCameraLeitor } from "@/pages/movel/useCameraLeitor";
import type { Inventario } from "@/services/inventarios";
import {
  aplicarBalanco,
  cancelarBalanco,
  desfazerLeitura,
  incluirNaoContados,
  interpretarEntrada,
  ItemConferencia,
  LeituraBalanco,
  lerProduto,
  listarLeituras,
  mensagemErroBalanco,
  obterBalanco,
  obterConferencia,
  OrigemLeitura,
} from "@/services/balanco";

type Aviso = { tipo: "ok" | "erro"; texto: string; detalhe?: string } | null;
type FiltroConf =
  | "diferenca"
  | "todos"
  | "movimentou"
  | "nao_contados"
  | "lote";

const fmtQ = (v: number) =>
  Number(v || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const fmtR = (v: number) =>
  Number(v || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });

function hora(v?: string) {
  if (!v) return "";
  const d = new Date(String(v).replace(" ", "T"));
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function bipe(ok: boolean) {
  try {
    const Ctx =
      (window as unknown as { AudioContext?: typeof AudioContext })
        .AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 1200 : 300;
    g.gain.value = 0.08;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.08 : 0.3));
    o.onended = () => void ctx.close();
  } catch {
    /* sem som */
  }
}

export const BalancoDetalhePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { empresaAtiva } = useEmpresaAtiva();
  const { pode, administrador } = usePermissoes();
  const podeContar = administrador || pode("estoque", "criar");
  const podeAplicar = administrador || pode("estoque", "editar");
  const podeCancelar = administrador || pode("estoque", "excluir");

  const [balanco, setBalanco] = useState<Inventario | null>(null);
  const [aba, setAba] = useState("contagem");
  const [entrada, setEntrada] = useState("");
  const [qtdCamera, setQtdCamera] = useState("1");
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  const [leituras, setLeituras] = useState<LeituraBalanco[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const [conf, setConf] = useState<ItemConferencia[]>([]);
  const [carregandoConf, setCarregandoConf] = useState(false);
  const [filtro, setFiltro] = useState<FiltroConf>("diferenca");
  const [busca, setBusca] = useState("");
  const [confirmarAplicar, setConfirmarAplicar] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [progresso, setProgresso] = useState<{
    feitos: number;
    total: number;
  } | null>(null);
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);
  const [confirmarZerar, setConfirmarZerar] = useState(false);

  const aberto = balanco
    ? balanco.status !== "Finalizado" && balanco.status !== "Cancelado"
    : false;

  const recarregarLeituras = useCallback(async () => {
    if (!id) return;
    try {
      setLeituras(await listarLeituras(id, 30));
    } catch {
      /* lista é só informativa */
    }
  }, [id]);

  const carregar = useCallback(async () => {
    if (!id) return;
    try {
      setBalanco(await obterBalanco(id));
    } catch (err) {
      toast({
        title: "Balanço não encontrado",
        description: mensagemErroBalanco(err),
        variant: "destructive",
      });
    }
    void recarregarLeituras();
  }, [id, recarregarLeituras]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Trocar de empresa no cabeçalho: o balanço é de uma empresa só
  useEffect(() => {
    if (balanco && empresaAtiva && balanco.empresa_id !== empresaAtiva.id) {
      navigate("/estoque/balanco");
    }
  }, [empresaAtiva, balanco, navigate]);

  const carregarConf = useCallback(async () => {
    if (!id) return;
    setCarregandoConf(true);
    try {
      const r = await obterConferencia(id);
      setConf(r.itens);
    } catch (err) {
      toast({
        title: "Erro na conferência",
        description: mensagemErroBalanco(err),
        variant: "destructive",
      });
    } finally {
      setCarregandoConf(false);
    }
  }, [id]);

  useEffect(() => {
    if (aba === "conferencia") void carregarConf();
  }, [aba, carregarConf]);

  const registrar = useCallback(
    async (texto: string, origem: OrigemLeitura, qtdPadrao = 1) => {
      if (!id || !aberto) return;
      const lido = interpretarEntrada(texto);
      if (!lido) {
        setAviso({
          tipo: "erro",
          texto: "Entrada inválida. Use código ou quantidade*código.",
        });
        bipe(false);
        return;
      }
      const quantidade = texto.includes("*") ? lido.quantidade : qtdPadrao;
      setEnviando(true);
      try {
        const r = await lerProduto({
          inventario_id: id,
          codigo: lido.codigo,
          quantidade,
          origem,
        });
        setAviso({
          tipo: "ok",
          texto: `${r.codigo} - ${r.descricao}`,
          detalhe: `${quantidade > 0 ? "+" : ""}${fmtQ(quantidade)}  →  contado até agora: ${fmtQ(
            r.quantidade_contada,
          )}`,
        });
        bipe(true);
        setEntrada("");
        void recarregarLeituras();
      } catch (err) {
        setAviso({
          tipo: "erro",
          texto: mensagemErroBalanco(err),
          detalhe: lido.codigo,
        });
        bipe(false);
      } finally {
        setEnviando(false);
        inputRef.current?.focus();
      }
    },
    [id, aberto, recarregarLeituras],
  );

  const camera = useCameraLeitor({
    aoLer: (codigo) => {
      const q = Number(String(qtdCamera).replace(",", ".")) || 1;
      void registrar(codigo, "Câmera", q);
      window.setTimeout(() => void camera.iniciar(), 900);
    },
  });

  useEffect(() => {
    if (aba !== "contagem") camera.parar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba]);

  const desfazer = async (l: LeituraBalanco) => {
    try {
      await desfazerLeitura(l.id);
      toast({
        title: `Leitura desfeita: ${l.descricao} (${fmtQ(l.quantidade)})`,
      });
      void recarregarLeituras();
    } catch (err) {
      toast({
        title: "Não foi possível desfazer",
        description: mensagemErroBalanco(err),
        variant: "destructive",
      });
    }
  };

  const resumo = useMemo(() => {
    let sobraQ = 0;
    let sobraV = 0;
    let faltaQ = 0;
    let faltaV = 0;
    let comDif = 0;
    let movimentou = 0;
    let naoContados = 0;
    let lote = 0;
    let contados = 0;
    for (const i of conf) {
      if (i.nao_contado) naoContados++;
      else contados++;
      if (i.movimentou_durante) movimentou++;
      if (i.lote_requer_manual) lote++;
      if (i.ajuste > 0) {
        sobraQ += i.ajuste;
        sobraV += i.valor_ajuste;
        comDif++;
      } else if (i.ajuste < 0) {
        faltaQ += -i.ajuste;
        faltaV += -i.valor_ajuste;
        comDif++;
      }
    }
    return {
      sobraQ,
      sobraV,
      faltaQ,
      faltaV,
      comDif,
      movimentou,
      naoContados,
      lote,
      contados,
    };
  }, [conf]);

  const confFiltrada = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return conf.filter((i) => {
      if (filtro === "diferenca" && i.ajuste === 0) return false;
      if (filtro === "movimentou" && !i.movimentou_durante) return false;
      if (filtro === "nao_contados" && !i.nao_contado) return false;
      if (filtro === "lote" && !i.lote_requer_manual) return false;
      if (!b) return true;
      return (
        String(i.codigo).includes(b) ||
        (i.gtin || "").includes(b) ||
        (i.referencia || "").toLowerCase().includes(b) ||
        (i.descricao || "").toLowerCase().includes(b)
      );
    });
  }, [conf, filtro, busca]);

  const zerarNaoContados = async () => {
    if (!id) return;
    setConfirmarZerar(false);
    try {
      const n = await incluirNaoContados(id);
      toast({ title: `${n} produto(s) não contado(s) incluídos para zerar` });
      setFiltro("nao_contados");
      void carregarConf();
    } catch (err) {
      toast({
        title: "Não foi possível incluir",
        description: mensagemErroBalanco(err),
        variant: "destructive",
      });
    }
  };

  const aplicar = async () => {
    if (!id) return;
    setConfirmarAplicar(false);
    setAplicando(true);
    try {
      const r = await aplicarBalanco(id, (feitos, total) =>
        setProgresso({ feitos, total }),
      );
      toast({
        title: `Balanço aplicado: ${r.lancados} ajuste(s) lançados no Kardex`,
        description:
          r.ignoradosLote > 0
            ? `${r.ignoradosLote} produto(s) com lote ficaram para ajuste manual em Lançamentos.`
            : undefined,
      });
      await carregar();
      void carregarConf();
    } catch (err) {
      toast({
        title: "O balanço não foi aplicado por completo",
        description: mensagemErroBalanco(err),
        variant: "destructive",
      });
      void carregarConf();
    } finally {
      setAplicando(false);
      setProgresso(null);
    }
  };

  const cancelar = async () => {
    if (!id) return;
    setConfirmarCancelar(false);
    try {
      await cancelarBalanco(id);
      toast({ title: "Balanço cancelado. Nada foi alterado no estoque." });
      void carregar();
    } catch (err) {
      toast({
        title: "Não foi possível cancelar",
        description: mensagemErroBalanco(err),
        variant: "destructive",
      });
    }
  };

  if (!balanco) {
    return (
      <div className="p-6 text-sm text-slate-500">Carregando balanço...</div>
    );
  }

  const blocoCamera = camera.ativa && (
    <div className="rounded-xl bg-slate-900 p-2">
      <div className="relative mx-auto max-w-md overflow-hidden rounded-lg bg-black">
        <video
          ref={camera.videoRef}
          className="aspect-[4/3] w-full bg-black object-cover"
          playsInline
          muted
          autoPlay
        />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-16 w-4/5 rounded-md border-2 border-green-400" />
        </div>
      </div>
      <Button
        variant="ghost"
        className="mt-1 h-10 w-full text-white"
        onClick={camera.parar}
      >
        Fechar câmera
      </Button>
    </div>
  );

  return (
    <div className="notranslate space-y-4 p-4" translate="no">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate("/estoque/balanco")}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <ClipboardCheck className="h-5 w-5 text-blue-600" />
              Balanço nº {balanco.numero} · {balanco.descricao}
            </h1>
            <p className="text-xs text-slate-500">
              {balanco.tipo === "Geral"
                ? "Geral: os não contados podem ser zerados antes de aplicar."
                : "Parcial: só os produtos contados serão acertados."}{" "}
              Situação: <b>{balanco.status}</b>
            </p>
          </div>
        </div>
        {aberto && podeCancelar && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfirmarCancelar(true)}
          >
            <Ban className="mr-1 h-4 w-4" /> Cancelar balanço
          </Button>
        )}
      </div>

      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          <TabsTrigger value="contagem">Contagem</TabsTrigger>
          {podeAplicar && (
            <TabsTrigger value="conferencia">Conferência e ajuste</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="contagem" className="space-y-4">
          {aberto && podeContar ? (
            <Card>
              <CardContent className="space-y-3 p-4">
                <form
                  className="flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void registrar(entrada, "Digitação");
                  }}
                >
                  <Input
                    ref={inputRef}
                    autoFocus
                    value={entrada}
                    onChange={(e) => setEntrada(e.target.value)}
                    placeholder="Bipe ou digite o código. Para várias unidades: 12*código"
                    className="h-11 min-w-[240px] flex-1 text-base"
                    inputMode="text"
                    disabled={enviando}
                  />
                  <Button
                    type="submit"
                    className="h-11"
                    disabled={enviando || !entrada.trim()}
                  >
                    Lançar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={() => void camera.iniciar()}
                  >
                    <Camera className="mr-1 h-4 w-4" /> Câmera
                  </Button>
                </form>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>Quantidade por leitura da câmera:</span>
                  <Input
                    value={qtdCamera}
                    onChange={(e) => setQtdCamera(e.target.value)}
                    className="h-8 w-20"
                    inputMode="decimal"
                  />
                  <span>
                    Aceita EAN (com ou sem zero na frente), código ou
                    referência.
                  </span>
                </div>
                {camera.aviso && (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    {camera.aviso}
                  </p>
                )}
                {blocoCamera}
                {aviso && (
                  <div
                    className={`rounded-lg border px-4 py-3 ${
                      aviso.tipo === "ok"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : "border-red-200 bg-red-50 text-red-900"
                    }`}
                  >
                    <p className="font-semibold">{aviso.texto}</p>
                    {aviso.detalhe && (
                      <p className="text-sm">{aviso.detalhe}</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="p-4 text-sm text-slate-600">
                {aberto
                  ? "Seu perfil não tem permissão para lançar contagem."
                  : `Este balanço está ${balanco.status.toLowerCase()}. Não aceita mais leituras.`}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between p-4">
              <CardTitle className="text-sm">Últimas leituras</CardTitle>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void recarregarLeituras()}
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Hora</th>
                      <th className="px-3 py-2">Produto</th>
                      <th className="px-3 py-2 text-right">Qtd</th>
                      <th className="px-3 py-2">Origem</th>
                      <th className="px-3 py-2">Quem</th>
                      <th className="px-3 py-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {leituras.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-3 py-6 text-center text-slate-500"
                        >
                          Nenhuma leitura ainda.
                        </td>
                      </tr>
                    )}
                    {leituras.map((l) => (
                      <tr
                        key={l.id}
                        className={`border-t ${l.desfeita ? "opacity-40" : ""}`}
                      >
                        <td className="px-3 py-2 text-xs">
                          {hora(l.criado_em)}
                        </td>
                        <td className="px-3 py-2">
                          {l.codigo} - {l.descricao}
                          {l.desfeita && (
                            <span className="ml-1 text-xs">(desfeita)</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-medium">
                          {fmtQ(l.quantidade)}
                        </td>
                        <td className="px-3 py-2 text-xs">{l.origem}</td>
                        <td className="px-3 py-2 text-xs">{l.usuario_nome}</td>
                        <td className="px-3 py-2 text-right">
                          {aberto && podeContar && !l.desfeita && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void desfazer(l)}
                            >
                              <Undo2 className="mr-1 h-4 w-4" /> Desfazer
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {podeAplicar && (
          <TabsContent value="conferencia" className="space-y-4">
            <Card className="border-blue-200 bg-blue-50">
              <CardContent className="p-3 text-xs text-blue-900">
                O estoque do sistema de cada produto foi guardado na hora da
                primeira leitura dele. O ajuste é{" "}
                <b>contado − sistema na contagem</b>. Vendas, notas e
                transferências feitas durante a contagem continuam valendo e não
                são descontadas de novo.
              </CardContent>
            </Card>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <Card>
                <CardContent className="p-3">
                  <p className="text-xs text-slate-500">Produtos contados</p>
                  <p className="text-xl font-bold">{resumo.contados}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <p className="text-xs text-slate-500">Com diferença</p>
                  <p className="text-xl font-bold">{resumo.comDif}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <p className="text-xs text-slate-500">Sobras (entram)</p>
                  <p className="text-lg font-bold text-emerald-700">
                    +{fmtQ(resumo.sobraQ)} · {fmtR(resumo.sobraV)}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <p className="text-xs text-slate-500">Faltas (saem)</p>
                  <p className="text-lg font-bold text-red-700">
                    −{fmtQ(resumo.faltaQ)} · {fmtR(resumo.faltaV)}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3">
                  <p className="text-xs text-slate-500">Resultado</p>
                  <p
                    className={`text-lg font-bold ${
                      resumo.sobraV - resumo.faltaV >= 0
                        ? "text-emerald-700"
                        : "text-red-700"
                    }`}
                  >
                    {fmtR(resumo.sobraV - resumo.faltaV)}
                  </p>
                </CardContent>
              </Card>
            </div>

            {resumo.lote > 0 && (
              <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {resumo.lote} produto(s) com controle de lote têm sobra. O
                balanço não sabe qual lote criar: faça a entrada deles em
                Estoque &gt; Lançamentos. As faltas saem pelo lote que vence
                primeiro.
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ["diferenca", `Com diferença (${resumo.comDif})`],
                  ["todos", `Todos (${conf.length})`],
                  [
                    "movimentou",
                    `Movimentaram durante a contagem (${resumo.movimentou})`,
                  ],
                  [
                    "nao_contados",
                    `Não contados a zerar (${resumo.naoContados})`,
                  ],
                  ["lote", `Lote manual (${resumo.lote})`],
                ] as [FiltroConf, string][]
              ).map(([v, rot]) => (
                <Button
                  key={v}
                  size="sm"
                  variant={filtro === v ? "default" : "outline"}
                  onClick={() => setFiltro(v)}
                >
                  {rot}
                </Button>
              ))}
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar produto"
                className="h-9 w-56"
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void carregarConf()}
                disabled={carregandoConf}
              >
                <RefreshCw className="mr-1 h-4 w-4" /> Atualizar
              </Button>
            </div>

            <Card>
              <CardContent className="p-0">
                <div className="max-h-[60vh] overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Produto</th>
                        <th className="px-3 py-2 text-right">Contado</th>
                        <th className="px-3 py-2 text-right">
                          Sistema na contagem
                        </th>
                        <th className="px-3 py-2 text-right">Sistema agora</th>
                        <th className="px-3 py-2 text-right">Ajuste</th>
                        <th className="px-3 py-2 text-right">Valor</th>
                        <th className="px-3 py-2">Obs.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {confFiltrada.length === 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-3 py-6 text-center text-slate-500"
                          >
                            {carregandoConf
                              ? "Carregando..."
                              : "Nada neste filtro."}
                          </td>
                        </tr>
                      )}
                      {confFiltrada.map((i) => (
                        <tr key={i.item_id} className="border-t">
                          <td className="px-3 py-2">
                            <span className="font-medium">{i.codigo}</span> -{" "}
                            {i.descricao}
                            {i.unidade && (
                              <span className="text-xs text-slate-400">
                                {" "}
                                ({i.unidade})
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {i.nao_contado ? "—" : fmtQ(i.quantidade_contada)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {fmtQ(i.saldo_na_contagem)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {fmtQ(i.saldo_atual)}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-semibold ${
                              i.ajuste > 0
                                ? "text-emerald-700"
                                : i.ajuste < 0
                                  ? "text-red-700"
                                  : ""
                            }`}
                          >
                            {i.ajuste > 0 ? "+" : ""}
                            {fmtQ(i.ajuste)}
                          </td>
                          <td className="px-3 py-2 text-right text-xs">
                            {fmtR(i.valor_ajuste)}
                          </td>
                          <td className="space-x-1 px-3 py-2">
                            {i.ja_aplicado && (
                              <Badge variant="secondary">Lançado</Badge>
                            )}
                            {i.nao_contado && (
                              <Badge variant="outline">Não contado</Badge>
                            )}
                            {i.movimentou_durante && (
                              <Badge
                                variant="outline"
                                title="Teve venda/entrada depois da 1ª leitura"
                              >
                                Movimentou
                              </Badge>
                            )}
                            {i.lote_requer_manual && (
                              <Badge variant="destructive">Lote</Badge>
                            )}
                            {!i.produto_ativo && (
                              <Badge variant="outline">Inativo</Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            {aberto && (
              <div className="flex flex-wrap justify-end gap-2">
                {balanco.tipo === "Geral" && (
                  <Button
                    variant="outline"
                    onClick={() => setConfirmarZerar(true)}
                  >
                    Incluir não contados para zerar
                  </Button>
                )}
                <Button
                  onClick={() => setConfirmarAplicar(true)}
                  disabled={aplicando || conf.length === 0}
                >
                  <CheckCircle2 className="mr-1 h-4 w-4" />
                  {aplicando && progresso
                    ? `Aplicando ${progresso.feitos} de ${progresso.total}...`
                    : "Aplicar ajuste no estoque"}
                </Button>
              </div>
            )}
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={confirmarAplicar} onOpenChange={setConfirmarAplicar}>
        <DialogContent className="notranslate" translate="no">
          <DialogHeader>
            <DialogTitle>Aplicar o balanço nº {balanco.numero}?</DialogTitle>
            <DialogDescription>
              {resumo.comDif} produto(s) serão acertados: sobras +
              {fmtQ(resumo.sobraQ)} ({fmtR(resumo.sobraV)}) e faltas −
              {fmtQ(resumo.faltaQ)} ({fmtR(resumo.faltaV)}).
              {resumo.naoContados > 0 &&
                ` Inclui ${resumo.naoContados} produto(s) não contados que vão ser zerados.`}{" "}
              Os lançamentos aparecem no Kardex como BAL-{balanco.numero}.
              Depois disso o balanço não aceita mais leituras.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmarAplicar(false)}
            >
              Voltar
            </Button>
            <Button onClick={() => void aplicar()}>Aplicar agora</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmarZerar} onOpenChange={setConfirmarZerar}>
        <DialogContent className="notranslate" translate="no">
          <DialogHeader>
            <DialogTitle>Incluir os produtos não contados?</DialogTitle>
            <DialogDescription>
              Todos os produtos com estoque nesta empresa que não foram lidos
              entram na lista para ficar com zero. Nada muda no estoque até você
              clicar em Aplicar. Se depois algum deles for lido, ele passa a
              valer pela contagem.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmarZerar(false)}>
              Voltar
            </Button>
            <Button onClick={() => void zerarNaoContados()}>
              Incluir para conferir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmarCancelar} onOpenChange={setConfirmarCancelar}>
        <DialogContent className="notranslate" translate="no">
          <DialogHeader>
            <DialogTitle>Cancelar o balanço nº {balanco.numero}?</DialogTitle>
            <DialogDescription>
              As leituras ficam guardadas, mas nenhum ajuste será feito no
              estoque.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmarCancelar(false)}
            >
              Voltar
            </Button>
            <Button variant="destructive" onClick={() => void cancelar()}>
              Cancelar balanço
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default BalancoDetalhePage;
