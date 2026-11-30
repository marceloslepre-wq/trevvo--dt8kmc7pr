/**
 * Gera o DANFE (NF-e A4 ou NFC-e cupom) a partir do XML autorizado, numa janela própria
 * com o botão "Imprimir / Salvar em PDF". Não depende da Focus: serve para notas emitidas
 * por outro sistema (ex.: Uniplus) e guardadas no Trevvo.
 */
import { htmlDanfeNfe } from './danfeNfe'
import { htmlDanfeNfce } from './danfeNfce'
import { OpcoesDanfe, escreverNaJanela, esc } from './comum'

export { abrirJanela } from './comum'

export async function htmlDanfe(xml: string, opcoes: OpcoesDanfe = {}): Promise<string> {
  const modelo = /<mod>\s*(\d{2})\s*<\/mod>/.exec(xml)?.[1] || '55'
  return modelo === '65' ? await htmlDanfeNfce(xml, opcoes) : htmlDanfeNfe(xml, opcoes)
}

/**
 * Preenche a janela (aberta com abrirJanela() no próprio clique, para o navegador não
 * bloquear o pop-up) com o DANFE.
 */
export async function mostrarDanfe(janela: Window, xml: string, opcoes: OpcoesDanfe = {}) {
  try {
    escreverNaJanela(janela, await htmlDanfe(xml, opcoes))
  } catch (e: any) {
    escreverNaJanela(
      janela,
      `<html><body style="font:14px Arial;padding:24px">Não foi possível gerar o DANFE: ${esc(
        e?.message || String(e),
      )}</body></html>`,
    )
  }
}
