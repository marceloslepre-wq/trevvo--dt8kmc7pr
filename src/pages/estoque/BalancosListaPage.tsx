import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClipboardCheck, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import type { Inventario } from "@/services/inventarios";
import {
  abrirBalanco,
  listarBalancos,
  mensagemErroBalanco,
  TipoBalanco,
} from "@/services/balanco";

const corStatus: Record<string, string> = {
  Aberto: "bg-blue-100 text-blue-800",
  "Em contagem": "bg-amber-100 text-amber-800",
  Finalizado: "bg-emerald-100 text-emerald-800",
  Cancelado: "bg-slate-200 text-slate-600",
};

function dataHora(v?: string) {
  if (!v) return "";
  const d = new Date(v.replace(" ", "T"));
  if (isNaN(d.getTime())) return v;
  return d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export const BalancosListaPage: React.FC = () => {
  const navigate = useNavigate();
  const { empresaAtiva } = useEmpresaAtiva();
  const { pode, administrador, usuarioERP } = usePermissoes();
  const podeCriar = administrador || pode("estoque", "criar");

  const [lista, setLista] = useState<Inventario[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [novoAberto, setNovoAberto] = useState(false);
  const [descricao, setDescricao] = useState("");
  const [tipo, setTipo] = useState<TipoBalanco>("Parcial");
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    if (!empresaAtiva?.id) return;
    setCarregando(true);
    try {
      setLista(await listarBalancos(empresaAtiva.id));
    } catch (err) {
      toast({
        title: "Erro ao listar balanços",
        description: mensagemErroBalanco(err),
        variant: "destructive",
      });
    } finally {
      setCarregando(false);
    }
  }, [empresaAtiva?.id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const criar = async () => {
    if (!empresaAtiva?.id) return;
    if (!descricao.trim()) {
      toast({
        title: "Dê um nome ao balanço (ex.: Prateleiras corredor A)",
        variant: "destructive",
      });
      return;
    }
    setSalvando(true);
    try {
      const novo = await abrirBalanco({
        empresa_id: empresaAtiva.id,
        descricao,
        tipo,
        usuario_id: usuarioERP?.id,
      });
      setNovoAberto(false);
      setDescricao("");
      navigate(`/estoque/balanco/${novo.id}`);
    } catch (err) {
      toast({
        title: "Não foi possível abrir o balanço",
        description: mensagemErroBalanco(err),
        variant: "destructive",
      });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="notranslate space-y-4 p-4" translate="no">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-6 w-6 text-blue-600" />
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Balanço de estoque
            </h1>
            <p className="text-xs text-slate-500">
              Conte os produtos de{" "}
              {empresaAtiva?.nome_fantasia ||
                empresaAtiva?.razao_social ||
                "empresa"}{" "}
              com a loja funcionando. O Trevvo acerta o estoque pela diferença.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void carregar()}
            disabled={carregando}
          >
            <RefreshCw className="mr-1 h-4 w-4" /> Atualizar
          </Button>
          {podeCriar && (
            <Button size="sm" onClick={() => setNovoAberto(true)}>
              <Plus className="mr-1 h-4 w-4" /> Novo balanço
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">Nº</th>
                  <th className="px-3 py-2">Descrição</th>
                  <th className="px-3 py-2">Tipo</th>
                  <th className="px-3 py-2">Situação</th>
                  <th className="px-3 py-2">Aberto em</th>
                  <th className="px-3 py-2">Aplicado em</th>
                </tr>
              </thead>
              <tbody>
                {lista.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3 py-8 text-center text-slate-500"
                    >
                      {carregando
                        ? "Carregando..."
                        : "Nenhum balanço nesta empresa ainda."}
                    </td>
                  </tr>
                )}
                {lista.map((b) => (
                  <tr
                    key={b.id}
                    className="cursor-pointer border-t hover:bg-slate-50"
                    onClick={() => navigate(`/estoque/balanco/${b.id}`)}
                  >
                    <td className="px-3 py-2 font-medium">{b.numero}</td>
                    <td className="px-3 py-2">{b.descricao}</td>
                    <td className="px-3 py-2">{b.tipo}</td>
                    <td className="px-3 py-2">
                      <Badge
                        className={corStatus[b.status] || ""}
                        variant="secondary"
                      >
                        {b.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-xs">{dataHora(b.created)}</td>
                    <td className="px-3 py-2 text-xs">
                      {dataHora(b.aplicado_em)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={novoAberto} onOpenChange={setNovoAberto}>
        <DialogContent className="notranslate" translate="no">
          <DialogHeader>
            <DialogTitle>Novo balanço</DialogTitle>
            <DialogDescription>
              Empresa:{" "}
              {empresaAtiva?.nome_fantasia || empresaAtiva?.razao_social}. A
              loja pode continuar vendendo durante a contagem.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label>Nome do balanço</Label>
              <Input
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Ex.: Depósito - prateleiras A a D"
                autoFocus
              />
            </div>
            <RadioGroup
              value={tipo}
              onValueChange={(v) => setTipo(v as TipoBalanco)}
            >
              <label className="flex cursor-pointer gap-2 rounded-md border p-3">
                <RadioGroupItem value="Parcial" className="mt-1" />
                <div>
                  <p className="text-sm font-medium">Parcial (recomendado)</p>
                  <p className="text-xs text-slate-500">
                    Só os produtos contados são acertados. Os outros ficam como
                    estão. Bom para contar por setor, prateleira ou marca.
                  </p>
                </div>
              </label>
              <label className="flex cursor-pointer gap-2 rounded-md border p-3">
                <RadioGroupItem value="Geral" className="mt-1" />
                <div>
                  <p className="text-sm font-medium">Geral</p>
                  <p className="text-xs text-slate-500">
                    A loja inteira. Antes de aplicar você pode incluir os
                    produtos que não foram contados para zerá-los (com uma lista
                    para conferir).
                  </p>
                </div>
              </label>
            </RadioGroup>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNovoAberto(false)}>
              Voltar
            </Button>
            <Button onClick={() => void criar()} disabled={salvando}>
              {salvando ? "Abrindo..." : "Abrir e começar a contar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default BalancosListaPage;
