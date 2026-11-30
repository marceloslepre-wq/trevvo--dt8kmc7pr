/**
 * Leitor de arquivos .zip no navegador (sem biblioteca externa), no mesmo padrão do lerXlsx.
 * Lê o diretório central e descompacta cada arquivo com DecompressionStream.
 * Zips dentro do zip (ex.: um zip com os zips de cada mês) também são abertos.
 */

export interface ArquivoZip {
  /** Caminho do arquivo dentro do zip (zips internos: "mes.zip/nota.xml") */
  nome: string
  /** Lê o conteúdo como bytes */
  bytes: () => Promise<Uint8Array>
}

interface EntradaZip {
  nome: string
  metodo: number
  tamanhoComprimido: number
  inicioLocal: number
}

function lerEntradas(buf: ArrayBuffer): EntradaZip[] {
  const dv = new DataView(buf)
  let fim = -1
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      fim = i
      break
    }
  }
  if (fim < 0) throw new Error('O arquivo não é um ZIP válido.')
  const total = dv.getUint16(fim + 10, true)
  const inicioDir = dv.getUint32(fim + 16, true)
  if (total === 0xffff || inicioDir === 0xffffffff) {
    throw new Error(
      'ZIP muito grande (formato ZIP64). Divida em arquivos menores, por exemplo um por mês.',
    )
  }
  let p = inicioDir
  const dec = new TextDecoder()
  const entradas: EntradaZip[] = []
  for (let n = 0; n < total; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break
    const metodo = dv.getUint16(p + 10, true)
    const tamanhoComprimido = dv.getUint32(p + 20, true)
    const lenNome = dv.getUint16(p + 28, true)
    const lenExtra = dv.getUint16(p + 30, true)
    const lenComent = dv.getUint16(p + 32, true)
    const inicioLocal = dv.getUint32(p + 42, true)
    const nome = dec.decode(new Uint8Array(buf, p + 46, lenNome))
    if (!nome.endsWith('/')) entradas.push({ nome, metodo, tamanhoComprimido, inicioLocal })
    p += 46 + lenNome + lenExtra + lenComent
  }
  return entradas
}

async function extrair(buf: ArrayBuffer, e: EntradaZip): Promise<Uint8Array> {
  const dv = new DataView(buf)
  const lenNome = dv.getUint16(e.inicioLocal + 26, true)
  const lenExtra = dv.getUint16(e.inicioLocal + 28, true)
  const ini = e.inicioLocal + 30 + lenNome + lenExtra
  const dados = new Uint8Array(buf, ini, e.tamanhoComprimido)
  if (e.metodo === 0) return dados
  if (e.metodo !== 8) throw new Error(`Compressão não suportada em ${e.nome}.`)
  const ds = new DecompressionStream('deflate-raw')
  const stream = new Blob([dados]).stream().pipeThrough(ds)
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Lista os arquivos de um zip (abrindo zips internos). */
export async function listarArquivosZip(buf: ArrayBuffer, prefixo = ''): Promise<ArquivoZip[]> {
  const saida: ArquivoZip[] = []
  const entradas = lerEntradas(buf)
  for (const e of entradas) {
    if (/\.zip$/i.test(e.nome)) {
      const interno = await extrair(buf, e)
      const copia = interno.slice().buffer
      const filhos = await listarArquivosZip(copia, prefixo + e.nome + '/')
      for (const f of filhos) saida.push(f)
    } else {
      saida.push({ nome: prefixo + e.nome, bytes: () => extrair(buf, e) })
    }
  }
  return saida
}

/** Converte bytes de um XML em texto respeitando o encoding declarado (UTF-8 ou ISO-8859-1). */
export function textoXml(bytes: Uint8Array): string {
  const cabeca = new TextDecoder('latin1').decode(bytes.subarray(0, 200))
  const m = /encoding=["']([^"']+)["']/i.exec(cabeca)
  const enc = m ? m[1].toLowerCase() : 'utf-8'
  try {
    return new TextDecoder(enc === 'iso-8859-1' || enc === 'latin1' ? 'latin1' : 'utf-8').decode(
      bytes,
    )
  } catch {
    return new TextDecoder().decode(bytes)
  }
}
