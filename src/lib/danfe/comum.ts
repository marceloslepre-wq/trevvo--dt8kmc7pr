/** Funções comuns aos geradores de DANFE (NF-e e NFC-e) a partir do XML autorizado. */

export function esc(v: string | null | undefined): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function el(raiz: Document | Element | null, tag: string): Element | null {
  if (!raiz) return null
  const l = raiz.getElementsByTagName(tag)
  return l.length > 0 ? l[0] : null
}

export function els(raiz: Document | Element | null, tag: string): Element[] {
  if (!raiz) return []
  return Array.from(raiz.getElementsByTagName(tag))
}

/** Texto do primeiro <tag> dentro de raiz */
export function t(raiz: Document | Element | null, tag: string): string {
  const e = el(raiz, tag)
  return e ? (e.textContent || '').trim() : ''
}

/** Texto de um filho DIRETO (evita pegar o mesmo nome em grupos internos) */
export function tf(raiz: Element | null, tag: string): string {
  if (!raiz) return ''
  for (const c of Array.from(raiz.children))
    if (c.localName === tag) return (c.textContent || '').trim()
  return ''
}

export function num(v: string): number {
  const n = parseFloat(v)
  return isNaN(n) ? 0 : n
}

export function moeda(v: string | number, casas = 2): string {
  const n = typeof v === 'number' ? v : num(v)
  return n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })
}

export function quantidade(v: string): string {
  const n = num(v)
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 4 })
}

export function documento(v: string): string {
  const d = (v || '').replace(/\D/g, '')
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  return v || ''
}

export function cep(v: string): string {
  const d = (v || '').replace(/\D/g, '')
  return d.length === 8 ? d.replace(/^(\d{5})(\d{3})$/, '$1-$2') : v
}

export function fone(v: string): string {
  const d = (v || '').replace(/\D/g, '')
  if (d.length === 10) return d.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3')
  if (d.length === 11) return d.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3')
  return v
}

/** "2026-08-03T07:48:21-03:00" -> { data: "03/08/2026", hora: "07:48:21" } (horário do XML) */
export function dataHora(v: string): { data: string; hora: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}:\d{2}))?/.exec(v || '')
  if (!m) return { data: v || '', hora: '' }
  return { data: `${m[3]}/${m[2]}/${m[1]}`, hora: m[4] || '' }
}

export function chaveFormatada(chave: string): string {
  return (chave || '').replace(/(\d{4})(?=\d)/g, '$1 ')
}

export function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) throw new Error('XML da nota ilegível.')
  return doc
}

export interface OpcoesDanfe {
  cancelada?: boolean
  /** Rodapé informativo (ex.: "Reimpressão a partir do XML importado do Uniplus") */
  rodape?: string
}

/** Barra de ferramentas da janela (some na impressão) + página HTML completa */
export function paginaHtml(titulo: string, css: string, corpo: string): string {
  return `<!doctype html>
<html lang="pt-BR" translate="no" class="notranslate"><head><meta charset="utf-8">
<meta name="google" content="notranslate">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<style>
.barra{position:sticky;top:0;z-index:10;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 12px;background:#0f172a;color:#fff;font:13px Arial,sans-serif}
.barra button{background:#16a34a;color:#fff;border:0;border-radius:6px;padding:8px 14px;font-weight:bold;cursor:pointer}
.barra span{opacity:.85}
@media print{.barra{display:none}}
${css}
</style></head><body>
<div class="barra"><button onclick="window.print()">Imprimir / Salvar em PDF</button>
<span>Para gerar o PDF, escolha "Salvar como PDF" no destino da impressão.</span></div>
${corpo}
</body></html>`
}

/** Abre a janela já no clique (evita bloqueio de pop-up) e mostra "Gerando..." */
export function abrirJanela(): Window | null {
  const w = window.open('', '_blank')
  if (w) {
    w.document.write(
      '<html><body style="font:14px Arial;padding:24px" translate="no">Gerando DANFE...</body></html>',
    )
  }
  return w
}

export function escreverNaJanela(w: Window, html: string) {
  w.document.open()
  w.document.write(html)
  w.document.close()
}
