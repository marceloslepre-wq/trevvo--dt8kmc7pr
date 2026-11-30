/**
 * QR Code como imagem (data URL) para o DANFE NFC-e.
 * Usa o mesmo qrcode-generator do CDN que o PixQrCode já carrega (sem dependência nova).
 */
const CDN_QRCODE = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'

type GeradorQr = (
  typeNumber: number,
  errorCorrection: string,
) => {
  addData: (d: string) => void
  make: () => void
  createDataURL: (c?: number, m?: number) => string
}

let carregando: Promise<GeradorQr> | null = null

function carregar(): Promise<GeradorQr> {
  const w = window as unknown as { qrcode?: GeradorQr }
  if (w.qrcode) return Promise.resolve(w.qrcode)
  if (carregando) return carregando
  carregando = new Promise((resolver, rejeitar) => {
    const s = document.createElement('script')
    s.src = CDN_QRCODE
    s.onload = () => (w.qrcode ? resolver(w.qrcode) : rejeitar(new Error('QR Code indisponível')))
    s.onerror = () => {
      carregando = null
      rejeitar(new Error('Falha ao baixar o gerador de QR Code (sem internet?)'))
    }
    document.head.appendChild(s)
  })
  return carregando
}

export async function qrCodeDataUrl(texto: string): Promise<string> {
  const gerar = await carregar()
  const qr = gerar(0, 'M')
  qr.addData(texto)
  qr.make()
  return qr.createDataURL(4, 2)
}
