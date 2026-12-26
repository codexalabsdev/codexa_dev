'use client'

import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'

type SignaturePosition = { x_percent: number; y_percent: number; width_percent: number; height_percent: number }
type SuggestedPosition = SignaturePosition & { page_number: number }
type TextFormatting = { fontFamily: 'Arial' | 'Georgia' | 'Courier New'; fontSize: number; color: string; letterSpacing: number; lineHeight: number; bold: boolean; italic: boolean; underline: boolean; textAlign: 'left' | 'center' | 'right' }
type PreviewField = SignaturePosition & { id: string; signer_id: string; field_type: 'signature' | 'name' | 'date' | 'text'; field_value: string | null; text_style?: TextFormatting; page_number: number; status: string }
const defaultTextFormatting: TextFormatting = { fontFamily: 'Arial', fontSize: 14, color: '#17202a', letterSpacing: 0, lineHeight: 1.2, bold: false, italic: false, underline: false, textAlign: 'left' }
type Props = {
  url: string
  pageNumber: number
  position: SignaturePosition
  suggestion: SuggestedPosition | null
  signaturePreview: string
  activeSignerId: string
  fields: PreviewField[]
  activeFieldId: string
  activeFieldType: 'signature' | 'name' | 'date' | 'text'
  canMove: boolean
  canEditText: boolean
  showFieldOverlays: boolean
  onPositionChange: (position: SignaturePosition) => void
  onPlace: (position: SignaturePosition) => void
  onSuggestion: (position: SuggestedPosition | null) => void
  onFieldFocus: (fieldId: string) => void
  onFieldValueChange: (fieldId: string, value: string) => void
  onFieldValueSave: (fieldId: string, value: string) => void
  onTextFormattingChange: (fieldId: string, formatting: TextFormatting) => void
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function findSuggestedPosition(textBoxes: Array<{ left: number; top: number; right: number; bottom: number }>, pageWidth: number, pageHeight: number, pageNumber: number): SuggestedPosition {
  const widthPercent = 42
  const heightPercent = 12
  let best = { x_percent: 8, y_percent: 78, score: Number.POSITIVE_INFINITY }

  for (let yPercent = 56; yPercent <= 84; yPercent += 4) {
    for (let xPercent = 6; xPercent <= 54; xPercent += 6) {
      const left = pageWidth * xPercent / 100
      const top = pageHeight * yPercent / 100
      const right = pageWidth * (xPercent + widthPercent) / 100
      const bottom = pageHeight * (yPercent + heightPercent) / 100
      const overlap = textBoxes.reduce((sum, box) => sum + Math.max(0, Math.min(right, box.right) - Math.max(left, box.left)) * Math.max(0, Math.min(bottom, box.bottom) - Math.max(top, box.top)), 0)
      const score = overlap / (pageWidth * pageHeight) * 10000 + (100 - yPercent) * 0.2 + Math.abs(xPercent - 8) * 0.08
      if (score < best.score) best = { x_percent: xPercent, y_percent: yPercent, score }
    }
  }

  return { page_number: pageNumber, x_percent: best.x_percent, y_percent: best.y_percent, width_percent: widthPercent, height_percent: heightPercent }
}

export function SignaturePdfPreview({ url, pageNumber, position, suggestion, signaturePreview, activeSignerId, fields, activeFieldId, activeFieldType, canMove, canEditText, showFieldOverlays, onPositionChange, onPlace, onSuggestion, onFieldFocus, onFieldValueChange, onFieldValueSave, onTextFormattingChange }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragOffset = useRef<{ x: number; y: number } | null>(null)
  const resizeStart = useRef<{ pointerX: number; pointerY: number; width: number; height: number } | null>(null)
  const activeTextFieldRef = useRef<HTMLTextAreaElement>(null)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [containerWidth, setContainerWidth] = useState(720)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)


  useEffect(() => {
    let active = true
    let loadingTask: PDFDocumentLoadingTask | undefined
    setPdf(null)
    setLoading(true)
    setError('')

    void import('pdfjs-dist').then(async (pdfjs) => {
      if (!active) return
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs'
      loadingTask = pdfjs.getDocument({ url })
      const document = await loadingTask.promise
      if (active) setPdf(document)
    }).catch(() => {
      if (active) setError('Não foi possível carregar a prévia deste PDF. Verifique sua conexão e tente novamente.')
    }).finally(() => {
      if (active) setLoading(false)
    })

    return () => {
      active = false
      void loadingTask?.destroy()
    }
  }, [url])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const observer = new ResizeObserver(([entry]) => setContainerWidth(entry.contentRect.width))
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (canEditText && activeFieldType === 'text') activeTextFieldRef.current?.focus()
  }, [activeFieldId, activeFieldType, canEditText])

  useEffect(() => {
    if (!pdf || !canvasRef.current || containerWidth <= 0) return
    let active = true
    let renderTask: ReturnType<PDFPageProxy['render']> | undefined

    void (async () => {
      try {
        const page = await pdf.getPage(pageNumber)
        const baseViewport = page.getViewport({ scale: 1 })
        const scale = Math.min(containerWidth / baseViewport.width, 1.5)
        const viewport = page.getViewport({ scale })
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
        const canvas = canvasRef.current
        const context = canvas?.getContext('2d')
        if (!canvas || !context) return
        canvas.width = Math.floor(viewport.width * pixelRatio)
        canvas.height = Math.floor(viewport.height * pixelRatio)
        canvas.style.width = `${viewport.width}px`
        canvas.style.height = `${viewport.height}px`
        context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
        const currentRenderTask = page.render({ canvas, canvasContext: context, viewport })
        renderTask = currentRenderTask
        await currentRenderTask.promise
        if (!active) return

        const textContent = await page.getTextContent()
        const textBoxes: Array<{ left: number; top: number; right: number; bottom: number }> = []
        for (const item of textContent.items) {
          if (!('transform' in item) || !item.str.trim()) continue
          const [, , a, b, tx, ty] = item.transform
          const height = Math.hypot(a, b)
          const first = viewport.convertToViewportPoint(tx, ty - height)
          const second = viewport.convertToViewportPoint(tx + item.width, ty)
          textBoxes.push({ left: Math.min(first[0], second[0]), top: Math.min(first[1], second[1]), right: Math.max(first[0], second[0]), bottom: Math.max(first[1], second[1]) })
        }
        onSuggestion(findSuggestedPosition(textBoxes, viewport.width, viewport.height, pageNumber))
      } catch {
        if (active) setError('Não foi possível renderizar esta página do PDF.')
      }
    })()

    return () => {
      active = false
      renderTask?.cancel()
    }
  }, [containerWidth, onSuggestion, pageNumber, pdf])

  function placeFieldByClick(event: MouseEvent<HTMLDivElement>) {
    if (!canMove || (event.target as HTMLElement).closest('[data-signature-field-control]')) return
    const container = containerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()
    const nextPosition = {
      ...position,
      x_percent: clamp((event.clientX - rect.left) / rect.width * 100 - position.width_percent / 2, 0, 100 - position.width_percent),
      y_percent: clamp((event.clientY - rect.top) / rect.height * 100 - position.height_percent / 2, 0, 100 - position.height_percent),
    }
    onPositionChange(nextPosition)
    onPlace(nextPosition)
  }

  function startMove(event: PointerEvent<HTMLButtonElement>) {
    const container = containerRef.current
    if (!canMove || !container) return
    const rect = container.getBoundingClientRect()
    dragOffset.current = {
      x: event.clientX - rect.left - rect.width * position.x_percent / 100,
      y: event.clientY - rect.top - rect.height * position.y_percent / 100,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.stopPropagation()
    event.preventDefault()
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const container = containerRef.current
    if (!canMove || !container || !dragOffset.current) return
    const rect = container.getBoundingClientRect()
    onPositionChange({
      ...position,
      x_percent: clamp((event.clientX - rect.left - dragOffset.current.x) / rect.width * 100, 0, 100 - position.width_percent),
      y_percent: clamp((event.clientY - rect.top - dragOffset.current.y) / rect.height * 100, 0, 100 - position.height_percent),
    })
  }

  function startResize(event: PointerEvent<HTMLButtonElement>) {
    if (!canMove) return
    event.stopPropagation()
    event.preventDefault()
    resizeStart.current = { pointerX: event.clientX, pointerY: event.clientY, width: position.width_percent, height: position.height_percent }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function resize(event: PointerEvent<HTMLButtonElement>) {
    const container = containerRef.current
    const start = resizeStart.current
    if (!canMove || !container || !start) return
    const rect = container.getBoundingClientRect()
    onPositionChange({
      ...position,
      width_percent: clamp(start.width + (event.clientX - start.pointerX) / rect.width * 100, 5, 100 - position.x_percent),
      height_percent: clamp(start.height + (event.clientY - start.pointerY) / rect.height * 100, 3, 100 - position.y_percent),
    })
  }

  function stopMove() {
    dragOffset.current = null
    resizeStart.current = null
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLButtonElement>) {
    const step = event.shiftKey ? 5 : 1
    const updates: Record<string, number> = {
      ArrowLeft: -step,
      ArrowRight: step,
      ArrowUp: -step,
      ArrowDown: step,
    }
    const delta = updates[event.key]
    if (delta === undefined) return
    event.preventDefault()
    onPositionChange({
      ...position,
      x_percent: clamp(position.x_percent + (event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? delta : 0), 0, 100 - position.width_percent),
      y_percent: clamp(position.y_percent + (event.key === 'ArrowUp' || event.key === 'ArrowDown' ? delta : 0), 0, 100 - position.height_percent),
    })
  }

  const markerStyle = {
    left: `${position.x_percent}%`,
    top: `${position.y_percent}%`,
    width: `${position.width_percent}%`,
    height: `${position.height_percent}%`,
  }

  return <div className="grid gap-2">
    <div className="flex min-h-16 items-center justify-center rounded-xl border border-white/10 bg-[#111722] p-3 text-center text-xs text-slate-400" aria-live="polite">
      {loading ? 'Carregando prévia do documento…' : error || `Página ${pageNumber} de ${pdf?.numPages ?? '—'}`}
    </div>
    <div ref={containerRef} onClick={placeFieldByClick} className="relative mx-auto w-full max-w-[840px] overflow-hidden rounded-lg border border-slate-300 bg-white shadow-xl">
      <canvas ref={canvasRef} aria-label={`Página ${pageNumber} do documento`} className="block h-auto w-full" />
      {pdf && canMove && <div data-signature-field-control="true" className="absolute" style={markerStyle}>
        <button type="button" aria-label={`Campo de ${activeFieldType === 'name' ? 'nome' : activeFieldType === 'date' ? 'data' : activeFieldType === 'text' ? 'texto' : 'assinatura'}. Arraste para mover ou use as setas do teclado.`} title="Arraste para mover · clique no documento para posicionar" onPointerDown={startMove} onPointerMove={move} onPointerUp={stopMove} onPointerCancel={stopMove} onKeyDown={moveWithKeyboard} className="absolute inset-0 touch-none cursor-move select-none opacity-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-slate-500" />
        <button type="button" aria-label="Redimensionar campo" title="Arraste para ajustar largura e altura" onPointerDown={startResize} onPointerMove={resize} onPointerUp={stopMove} onPointerCancel={stopMove} className="absolute bottom-0 right-0 size-6 touch-none cursor-nwse-resize opacity-0 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-slate-500" />
      </div>}
      {pdf && showFieldOverlays && fields.filter((field) => field.page_number === pageNumber).map((field) => {
        const fieldStyle = { left: `${field.x_percent}%`, top: `${field.y_percent}%`, width: `${field.width_percent}%`, height: `${field.height_percent}%` }
        const canEditField = canEditText && field.signer_id === activeSignerId && field.status === 'pending'
        const fieldLabel = field.field_type === 'name' ? 'nome' : field.field_type === 'date' ? 'data' : field.field_type === 'text' ? 'texto' : 'assinatura'
        const textStyle = field.text_style ?? defaultTextFormatting
        const changeTextStyle = (patch: Partial<TextFormatting>) => onTextFormattingChange(field.id, { ...textStyle, ...patch })
        const formattingControl = 'h-8 rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-800 outline-none focus-visible:ring-2 focus-visible:ring-sky-500'

        if (field.field_type === 'text' && canEditField) return <div key={field.id} data-signature-field-control="true" className="absolute" style={fieldStyle}>
          {field.id === activeFieldId && <div role="toolbar" aria-label="Formatação do texto no PDF" className="absolute bottom-[calc(100%+8px)] left-0 z-20 flex max-w-[min(92vw,38rem)] flex-wrap items-center gap-1 rounded-lg border border-slate-300 bg-white p-2 text-slate-900 shadow-xl">
            <label className="sr-only" htmlFor={`text-font-${field.id}`}>Fonte</label><select id={`text-font-${field.id}`} aria-label="Fonte" value={textStyle.fontFamily} onChange={(event) => changeTextStyle({ fontFamily: event.target.value as TextFormatting['fontFamily'] })} className={`${formattingControl} max-w-32`}><option value="Arial">Arial</option><option value="Georgia">Georgia</option><option value="Courier New">Courier New</option></select>
            <label className="sr-only" htmlFor={`text-size-${field.id}`}>Tamanho da fonte em pixels</label><input id={`text-size-${field.id}`} aria-label="Tamanho da fonte em pixels" type="number" min={6} max={48} step={1} value={textStyle.fontSize} onChange={(event) => changeTextStyle({ fontSize: Math.min(48, Math.max(6, Number(event.target.value) || 6)) })} className={`${formattingControl} w-16`} />
            <label className="flex h-8 items-center gap-1 rounded-md border border-slate-300 px-2 text-xs text-slate-700" title="Cor do texto">Cor<input aria-label="Cor do texto" type="color" value={textStyle.color} onChange={(event) => changeTextStyle({ color: event.target.value })} className="size-5 cursor-pointer border-0 bg-transparent p-0" /></label>
            <label className="sr-only" htmlFor={`text-spacing-${field.id}`}>Espaçamento entre letras</label><select id={`text-spacing-${field.id}`} aria-label="Espaçamento entre letras" value={textStyle.letterSpacing} onChange={(event) => changeTextStyle({ letterSpacing: Number(event.target.value) })} className={formattingControl}><option value={0}>Espaçamento normal</option><option value={0.5}>Espaçado</option><option value={1}>Muito espaçado</option><option value={2}>Extra espaçado</option></select>
            <label className="sr-only" htmlFor={`text-line-height-${field.id}`}>Altura da linha</label><select id={`text-line-height-${field.id}`} aria-label="Altura da linha" value={textStyle.lineHeight} onChange={(event) => changeTextStyle({ lineHeight: Number(event.target.value) })} className={formattingControl}><option value={1}>Altura 1</option><option value={1.2}>Altura 1,2</option><option value={1.5}>Altura 1,5</option><option value={1.8}>Altura 1,8</option><option value={2}>Altura 2</option></select>
            <div className="flex items-center gap-0.5" aria-label="Estilo do texto"><button type="button" aria-label="Negrito" aria-pressed={textStyle.bold} onClick={() => changeTextStyle({ bold: !textStyle.bold })} className={`${formattingControl} w-8 px-0 font-bold`}>B</button><button type="button" aria-label="Itálico" aria-pressed={textStyle.italic} onClick={() => changeTextStyle({ italic: !textStyle.italic })} className={`${formattingControl} w-8 px-0 italic`}>I</button><button type="button" aria-label="Sublinhado" aria-pressed={textStyle.underline} onClick={() => changeTextStyle({ underline: !textStyle.underline })} className={`${formattingControl} w-8 px-0 underline`}>U</button></div>
            <label className="sr-only" htmlFor={`text-align-${field.id}`}>Alinhamento horizontal</label><select id={`text-align-${field.id}`} aria-label="Alinhamento horizontal" value={textStyle.textAlign} onChange={(event) => changeTextStyle({ textAlign: event.target.value as TextFormatting['textAlign'] })} className={formattingControl}><option value="left">Alinhar à esquerda</option><option value="center">Centralizar</option><option value="right">Alinhar à direita</option></select>
          </div>}
          <textarea ref={field.id === activeFieldId ? activeTextFieldRef : undefined} aria-label={`Texto na página ${field.page_number}`} value={field.field_value ?? ''} placeholder="" maxLength={500} rows={1} onFocus={() => onFieldFocus(field.id)} onChange={(event) => onFieldValueChange(field.id, event.target.value.slice(0, 500))} onBlur={(event) => onFieldValueSave(field.id, event.currentTarget.value)} className="block size-full resize-none overflow-hidden whitespace-pre-wrap border-0 bg-transparent p-0 text-slate-900 caret-slate-900 outline-none focus:ring-0 focus-visible:outline-none" style={{ fontFamily: textStyle.fontFamily, fontSize: `${textStyle.fontSize}px`, fontWeight: textStyle.bold ? 700 : 400, fontStyle: textStyle.italic ? 'italic' : 'normal', textDecoration: textStyle.underline ? 'underline' : 'none', textAlign: textStyle.textAlign, lineHeight: textStyle.lineHeight, color: textStyle.color, letterSpacing: `${textStyle.letterSpacing}px` }} />
        </div>
        if (field.field_type === 'text') return <div key={field.id} data-signature-field-control="true" aria-label={`Texto preenchido no campo de ${fieldLabel}`} className="pointer-events-auto absolute overflow-hidden whitespace-pre-wrap p-0" style={{ ...fieldStyle, fontFamily: textStyle.fontFamily, fontSize: `${textStyle.fontSize}px`, fontWeight: textStyle.bold ? 700 : 400, fontStyle: textStyle.italic ? 'italic' : 'normal', textDecoration: textStyle.underline ? 'underline' : 'none', textAlign: textStyle.textAlign, lineHeight: textStyle.lineHeight, color: textStyle.color, letterSpacing: `${textStyle.letterSpacing}px` }}>{field.field_value}</div>
        if (field.field_type === 'signature') return <div key={field.id} data-signature-field-control="true" aria-label={`Campo de assinatura na página ${field.page_number}`} className="pointer-events-auto absolute flex items-center justify-center overflow-hidden rounded-sm border border-dashed border-sky-600 bg-sky-100/60 p-1" style={fieldStyle}>{signaturePreview && field.signer_id === activeSignerId ? <img src={signaturePreview} alt="Prévia da assinatura neste campo" className="size-full object-contain" /> : <span className="truncate text-[clamp(8px,1vw,11px)] font-medium text-sky-900">Assinatura</span>}</div>
        return <div key={field.id} data-signature-field-control="true" aria-label={`Campo de ${fieldLabel} na página ${field.page_number}`} className="pointer-events-auto absolute flex items-center overflow-hidden rounded-sm border border-dashed border-sky-600 bg-sky-100/80 px-1 text-[clamp(8px,1vw,11px)] text-sky-900" style={fieldStyle}>{field.field_value || (field.field_type === 'name' ? 'Nome do signatário' : 'Data da assinatura')}</div>
      })}
    </div>
  </div>
}
