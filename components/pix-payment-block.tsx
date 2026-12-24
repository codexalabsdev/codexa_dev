'use client'

import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Copy, LoaderCircle } from 'lucide-react'
import { buildPixPayload } from '@/lib/commercial-documents/pix'

export function PixPaymentBlock({ pixKey, merchant, city, amountCents, transactionId, color }: {
  pixKey: string
  merchant: string
  city: string
  amountCents: number
  transactionId: string
  color: string
}) {
  const [qrCode, setQrCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const payload = (() => {
    try { return buildPixPayload({ key: pixKey, merchant, city, amountCents, transactionId }) }
    catch (cause) { return cause instanceof Error ? cause.message : 'Não foi possível montar o Pix.' }
  })()

  useEffect(() => {
    let active = true
    if (typeof payload !== 'string' || payload.startsWith('Informe ') || payload.startsWith('Chave ') || payload.startsWith('O valor ')) {
      setQrCode('')
      setError(typeof payload === 'string' ? payload : '')
      return () => { active = false }
    }
    QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, width: 240 }).then((dataUrl) => {
      if (active) { setQrCode(dataUrl); setError('') }
    }).catch(() => { if (active) setError('Não foi possível gerar o QR Code.') })
    return () => { active = false }
  }, [payload])

  async function copyPayload() {
    try {
      await navigator.clipboard.writeText(payload)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('Não foi possível copiar automaticamente. Selecione e copie o código abaixo.')
    }
  }

  if (error && !qrCode && !payload) return null
  if (typeof payload !== 'string' || payload.startsWith('Informe ') || payload.startsWith('Chave ') || payload.startsWith('O valor ')) {
    return <section className="mt-6 rounded-lg border border-amber-300/70 bg-amber-50 p-4 text-amber-950"><h4 className="text-xs font-bold uppercase tracking-wider">Pix indisponível</h4><p className="mt-2 text-xs leading-5">{String(payload)} Configure uma chave Pix e a cidade nas configurações do emissor.</p></section>
  }

  return <section className="mt-6 grid gap-4 rounded-lg border p-4 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-center" style={{ borderColor: `${color}66` }} aria-label="Pagamento via Pix">
    <div className="grid min-h-44 place-items-center rounded-md bg-white p-2">
      {qrCode ? <img src={qrCode} alt="QR Code Pix para pagar esta cobrança" className="size-40" /> : <LoaderCircle className="size-5 animate-spin text-slate-500" aria-label="Gerando QR Code" />}
    </div>
    <div className="min-w-0">
      <h4 className="text-sm font-bold" style={{ color }}>Pague via Pix</h4>
      <p className="mt-1 text-xs leading-5 text-slate-600">Leia o QR Code ou copie o código Pix. Confira o valor e o recebedor no aplicativo do seu banco antes de confirmar.</p>
      <button type="button" onClick={() => void copyPayload()} className="mt-3 inline-flex items-center gap-2 rounded-md px-3 py-2 text-xs font-semibold text-white" style={{ backgroundColor: color }}>
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}{copied ? 'Código copiado' : 'Copiar código Pix'}
      </button>
      {error && <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p>}
      <label className="mt-3 block text-[10px] font-semibold uppercase tracking-wide text-slate-500" htmlFor="pix-copy-code">Pix copia e cola</label>
      <textarea id="pix-copy-code" readOnly value={payload} rows={3} className="mt-1 w-full resize-y rounded border bg-white p-2 font-mono text-[10px] leading-4 text-slate-700" onFocus={(event) => event.currentTarget.select()} />
      <p className="mt-2 text-[10px] leading-4 text-amber-800">A emissão do QR Code não confirma o pagamento nem atualiza o financeiro.</p>
    </div>
  </section>
}
