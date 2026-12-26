'use client'

import { FormEvent, PointerEvent, useRef, useState } from 'react'
import useSWR from 'swr'
import { Check, ChevronLeft, ChevronRight, Download, FileSignature, FileUp, Loader2, PenLine, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'
import { SignaturePdfPreview } from '@/components/signature-pdf-preview'

type Signer = { id: string; full_name: string; email: string; status: string; signed_at: string | null; signing_order: number; is_current_user?: boolean }
type Process = { id: string; title: string; status: string; original_sha256: string; final_sha256: string | null; page_count: number; created_at: string; signed_at: string | null; signed_file_deleted: boolean; signers: Signer[] }
type LibraryDocument = { id: string; title: string; file_name: string; created_at: string }
type TextFormatting = { fontFamily: 'Arial' | 'Georgia' | 'Courier New'; fontSize: number; color: string; letterSpacing: number; lineHeight: number; bold: boolean; italic: boolean; underline: boolean; textAlign: 'left' | 'center' | 'right' }
type SignatureField = { id: string; signer_id: string; page_number: number; x_percent: number; y_percent: number; width_percent: number; height_percent: number; field_type: 'signature' | 'name' | 'date' | 'text'; field_value: string | null; text_style?: TextFormatting; status: string }
type Detail = Process & { original_url: string; final_url: string | null; fields: SignatureField[]; events: Array<{ id: string; event_type: string; event_data: Record<string, unknown>; actor_id: string | null; actor_name: string | null; ip_address: string | null; user_agent: string | null; created_at: string }> }
type CurrentSigner = { full_name: string; email: string }
type SignatureWorkspaceData = { processes: Process[]; libraryDocuments: LibraryDocument[]; currentSigner?: CurrentSigner }
const consentText = 'Declaro que li e concordo com o conteúdo deste documento e confirmo minha assinatura eletrônica.'
const labels: Record<string, string> = { draft: 'Aguardando assinatura', processing: 'Finalizando', signed: 'Assinado', cancelled: 'Cancelado', refused: 'Recusado', expired: 'Expirado', awaiting_signatures: 'Aguardando assinatura', partially_signed: 'Assinatura parcial' }
const eventLabels: Record<string, string> = { uploaded: 'PDF original enviado', prepared: 'Campo de assinatura posicionado', authenticated: 'Sessão de usuário autenticada', signed: 'Signatário confirmou a assinatura', finalized: 'PDF finalizado', cancelled: 'Processo cancelado' }
const signatureFonts = [
  { family: 'Great Vibes', label: 'Clássica' },
  { family: 'Allura', label: 'Delicada' },
  { family: 'Dancing Script', label: 'Fluida' },
  { family: 'Parisienne', label: 'Elegante' },
  { family: 'Sacramento', label: 'Autoral' },
  { family: 'Alex Brush', label: 'Expressiva' },
  { family: 'Caveat', label: 'Espontânea' },
  { family: 'Tangerine', label: 'Caligráfica' },
  { family: 'Yellowtail', label: 'Marcante' },
  { family: 'Marck Script', label: 'Clássica fina' },
] as const
const fetcher = async (url: string) => { const response = await fetch(url, { cache: 'no-store' }); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Não foi possível carregar os processos.'); return data }
const formatDate = (value: string) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

export function DocumentSignaturesWorkspace({ permissions }: { permissions: string[] }) {
  const { data, error, isLoading, mutate } = useSWR<SignatureWorkspaceData>('/api/workspace/signatures', fetcher)
  const [title, setTitle] = useState('')
  const [additionalSignerEmail, setAdditionalSignerEmail] = useState('')
  const [additionalSignerEmails, setAdditionalSignerEmails] = useState<string[]>([])
  const [activeSignerId, setActiveSignerId] = useState('')
  const [activeFieldId, setActiveFieldId] = useState('')
  const [activeFieldType, setActiveFieldType] = useState<SignatureField['field_type']>('signature')
  const [file, setFile] = useState<File | null>(null)
  const [selectedDocumentId, setSelectedDocumentId] = useState('')
  const [detail, setDetail] = useState<Detail | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [position, setPosition] = useState({ x_percent: 10, y_percent: 78, width_percent: 42, height_percent: 12 })
  const [suggestedPosition, setSuggestedPosition] = useState<{ page_number: number; x_percent: number; y_percent: number; width_percent: number; height_percent: number } | null>(null)
  const [signerName, setSignerName] = useState('')
  const [fieldValue, setFieldValue] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [signaturePng, setSignaturePng] = useState('')
  const [signatureType, setSignatureType] = useState<'drawn' | 'typed' | null>(null)
  const [signatureFontFamily, setSignatureFontFamily] = useState<string>('Great Vibes')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [showEvidence, setShowEvidence] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const fieldSavePromises = useRef(new Map<string, Promise<void>>())
  const formattingSavePromises = useRef(new Map<string, Promise<void>>())
  const canUpload = permissions.includes('*') || permissions.includes('documents:signature_upload')
  const canPrepare = permissions.includes('*') || permissions.includes('documents:signature_prepare')
  const canSign = permissions.includes('*') || permissions.includes('documents:signature_sign')
  const canCancel = permissions.includes('*') || permissions.includes('documents:signature_cancel')
  const activeSigner = detail?.signers.find((signer) => signer.id === activeSignerId)
  const currentSigner = detail?.signers.find((signer) => signer.is_current_user)
  const canSignCurrent = Boolean(canSign && currentSigner?.status === 'pending' && !detail?.signers.some((signer) => signer.signing_order < (currentSigner?.signing_order ?? 0) && signer.status !== 'signed'))
  const processes = data?.processes ?? []
  const normalizedSearch = searchTerm.trim().toLowerCase()
  const visibleProcesses = processes.filter((process) => (statusFilter === 'all' || process.status === statusFilter)
    && (!normalizedSearch || process.title.toLowerCase().includes(normalizedSearch)
      || process.signers.some((signer) => signer.full_name.toLowerCase().includes(normalizedSearch) || signer.email.toLowerCase().includes(normalizedSearch))))
  const processCounts = {
    awaiting: processes.filter((process) => ['draft', 'awaiting_signatures'].includes(process.status)).length,
    partial: processes.filter((process) => process.status === 'partially_signed').length,
    signed: processes.filter((process) => process.status === 'signed').length,
    other: processes.filter((process) => ['refused', 'cancelled', 'expired'].includes(process.status)).length,
  }

  async function createProcess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file && !selectedDocumentId) { setMessage('Escolha um PDF da biblioteca ou envie um arquivo.'); return }
    setBusy(true); setMessage('')
    try {
      const body = new FormData(); body.set('title', title); body.set('signers', JSON.stringify(additionalSignerEmails.map((email) => ({ email })))); if (file) body.set('file', file); if (selectedDocumentId) body.set('document_id', selectedDocumentId)
      const response = await fetch('/api/workspace/signatures', { method: 'POST', body })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Não foi possível iniciar a assinatura.')
      setTitle(''); setFile(null); setSelectedDocumentId(''); setAdditionalSignerEmails([]); setAdditionalSignerEmail(''); formRef.current?.reset(); setMessage('Documento enviado com segurança. Revise a posição do campo e assine quando estiver pronto.'); await mutate()
      await openProcess(result.process.id)
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Não foi possível iniciar a assinatura.') } finally { setBusy(false) }
  }

  async function openProcess(id: string) {
    setBusy(true); setMessage('')
    try {
      const result = await fetcher(`/api/workspace/signatures/${id}`)
      setDetail(result.process)
      setSuggestedPosition(null)
      const ownSigner = result.process.signers?.find((signer: Signer) => signer.is_current_user)
      const retainedSigner = detail?.id === id ? result.process.signers?.find((signer: Signer) => signer.id === activeSignerId) : null
      const selectedSigner = retainedSigner ?? ownSigner ?? result.process.signers?.find((signer: Signer) => signer.status === 'pending') ?? result.process.signers?.[0]
      setActiveSignerId(selectedSigner?.id ?? '')
      const retainedField = detail?.id === id ? result.process.fields?.find((candidate: SignatureField) => candidate.id === activeFieldId && candidate.signer_id === selectedSigner?.id) : null
      const field = retainedField ?? result.process.fields?.find((candidate: SignatureField) => candidate.signer_id === selectedSigner?.id && candidate.field_type === 'signature') ?? result.process.fields?.find((candidate: SignatureField) => candidate.signer_id === selectedSigner?.id)
      setActiveFieldId(field?.id ?? ''); setActiveFieldType(field?.field_type ?? 'signature'); setFieldValue(field?.field_value ?? '')
      if (field) { setPageNumber(field.page_number); setPosition({ x_percent: Number(field.x_percent), y_percent: Number(field.y_percent), width_percent: Number(field.width_percent), height_percent: Number(field.height_percent) }) }
      setSignerName(ownSigner?.full_name ?? selectedSigner?.full_name ?? ''); setConfirmed(false); setSignaturePng(''); setSignatureType(null); setShowEvidence(false)
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Não foi possível abrir o processo.') } finally { setBusy(false) }
  }

  function draw(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget
    const rect = canvas.getBoundingClientRect()
    const context = canvas.getContext('2d')
    if (!context) return
    const x = (event.clientX - rect.left) * canvas.width / rect.width
    const y = (event.clientY - rect.top) * canvas.height / rect.height
    if (event.type === 'pointerdown') {
      canvas.setPointerCapture(event.pointerId)
      setSignatureType('drawn')
      context.beginPath(); context.moveTo(x, y)
      context.fillStyle = '#162d42'; context.beginPath(); context.arc(x, y, 1.5, 0, Math.PI * 2); context.fill(); context.beginPath(); context.moveTo(x, y)
      return
    }
    if (event.type === 'pointerup' || event.type === 'pointercancel') { setSignaturePng(canvas.toDataURL('image/png')); return }
    if (event.type !== 'pointermove' || event.buttons !== 1) return
    context.strokeStyle = '#162d42'; context.lineWidth = 2.2; context.lineCap = 'round'; context.lineJoin = 'round'
    context.lineTo(x, y); context.stroke(); context.beginPath(); context.moveTo(x, y)
  }

  function clearSignature() { const canvas = canvasRef.current; if (!canvas) return; canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height); setSignaturePng(''); setSignatureType(null) }
  async function useTypedSignature(fontFamily = signatureFontFamily) {
    const canvas = canvasRef.current
    const name = signerName.trim().slice(0, 48)
    if (!canvas || name.length < 2) return
    const context = canvas.getContext('2d')
    if (!context) return
    await document.fonts.load(`92px "${fontFamily}"`)
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#162d42'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const desiredFontSize = 92
    context.font = `${desiredFontSize}px "${fontFamily}", cursive`
    const measuredWidth = context.measureText(name).width || 1
    context.font = `${Math.min(desiredFontSize, desiredFontSize * 590 / measuredWidth)}px "${fontFamily}", cursive`
    context.fillText(name, canvas.width / 2, canvas.height / 2, 590)
    setSignaturePng(canvas.toDataURL('image/png'))
    setSignatureType('typed')
  }

  async function placeSignature(nextPosition: typeof position) {
    if (!detail || !activeSignerId || !canPrepare || detail.status !== 'draft') return
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`/api/workspace/signatures/${detail.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...nextPosition, page_number: pageNumber, signer_id: activeSignerId, field_type: activeFieldType, action: 'add' }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Não foi possível adicionar o campo.')
      if (result.field) {
        setActiveFieldId(result.field.id)
        setFieldValue(result.field.field_value ?? '')
        setDetail((current) => current ? { ...current, fields: [...current.fields, result.field] } : current)
      }
      setMessage(`${{ signature: 'Assinatura', name: 'Nome', date: 'Data', text: 'Texto' }[activeFieldType]} adicionado. Clique em outro ponto para adicionar mais campos.`)
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Não foi possível adicionar o campo.') } finally { setBusy(false) }
  }

  function selectField(field: SignatureField) {
    setActiveFieldId(field.id); setActiveFieldType(field.field_type); setPageNumber(field.page_number); setFieldValue(field.field_value ?? '')
    setPosition({ x_percent: Number(field.x_percent), y_percent: Number(field.y_percent), width_percent: Number(field.width_percent), height_percent: Number(field.height_percent) })
  }

  function updateFieldValue(fieldId: string, value: string) {
    const nextValue = value.slice(0, 500)
    const activePosition = fieldId === activeFieldId ? { page_number: pageNumber, ...position } : {}
    if (fieldId === activeFieldId) setFieldValue(nextValue)
    setDetail((current) => current ? { ...current, fields: current.fields.map((field) => field.id === fieldId ? { ...field, ...activePosition, field_value: nextValue } : field) } : current)
  }

  function saveTextFieldValue(fieldId: string, value: string) {
    const field = detail?.fields.find((candidate) => candidate.id === fieldId && candidate.field_type === 'text')
    if (!detail || !field) return Promise.resolve()
    const previousSave = fieldSavePromises.current.get(fieldId)
    const activePosition = fieldId === activeFieldId ? { page_number: pageNumber, ...position } : { page_number: field.page_number, x_percent: field.x_percent, y_percent: field.y_percent, width_percent: field.width_percent, height_percent: field.height_percent }
    const save = Promise.resolve(previousSave).catch(() => undefined).then(async () => {
      const response = await fetch(`/api/workspace/signatures/${detail.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...activePosition, signer_id: field.signer_id, field_id: field.id, field_type: 'text', field_value: value.slice(0, 500) }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Não foi possível salvar o texto do campo.')
    })
    let trackedSave: Promise<void>
    trackedSave = save.finally(() => { if (fieldSavePromises.current.get(fieldId) === trackedSave) fieldSavePromises.current.delete(fieldId) })
    fieldSavePromises.current.set(fieldId, trackedSave)
    return trackedSave
  }

  function handleFieldValueSave(fieldId: string, value: string) {
    void saveTextFieldValue(fieldId, value).catch((cause) => setMessage(cause instanceof Error ? cause.message : 'Não foi possível salvar o texto do campo.'))
  }

  function updateTextFormatting(fieldId: string, formatting: TextFormatting) {
    const field = detail?.fields.find((candidate) => candidate.id === fieldId && candidate.field_type === 'text')
    if (!detail || !field) return
    setDetail((current) => current ? { ...current, fields: current.fields.map((candidate) => candidate.id === fieldId ? { ...candidate, text_style: formatting } : candidate) } : current)
    const previousSave = formattingSavePromises.current.get(fieldId)
    const save = Promise.resolve(previousSave).catch(() => undefined).then(async () => {
      const response = await fetch(`/api/workspace/signatures/${detail.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'format_text', signer_id: field.signer_id, field_id: field.id, field_type: 'text', field_style: formatting }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Não foi possível salvar a formatação do texto.')
    })
    let trackedSave: Promise<void>
    trackedSave = save.finally(() => { if (formattingSavePromises.current.get(fieldId) === trackedSave) formattingSavePromises.current.delete(fieldId) })
    formattingSavePromises.current.set(fieldId, trackedSave)
    void trackedSave.catch((cause) => setMessage(cause instanceof Error ? cause.message : 'Não foi possível salvar a formatação do texto.'))
  }

  async function removeField(field: SignatureField) {
    if (!detail || !canPrepare || detail.status !== 'draft') return
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`/api/workspace/signatures/${detail.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'remove', signer_id: field.signer_id, field_id: field.id }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Não foi possível excluir o campo.')
      setDetail((current) => current ? { ...current, fields: current.fields.filter((candidate) => candidate.id !== field.id) } : current)
      if (activeFieldId === field.id) { setActiveFieldId(''); setFieldValue(''); setActiveFieldType(field.field_type) }
      setMessage('Campo removido do documento.')
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Não foi possível excluir o campo.') } finally { setBusy(false) }
  }

  async function savePosition() {
    if (!detail) return
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`/api/workspace/signatures/${detail.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...position, page_number: pageNumber, ...(activeFieldType === 'name' ? { full_name: signerName.trim() } : {}), ...(activeFieldType === 'text' ? { field_value: fieldValue } : {}), signer_id: activeSignerId, field_id: activeFieldId, field_type: activeFieldType }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Não foi possível salvar a posição.')
      setMessage(activeFieldType === 'text' ? 'Texto e posição do campo salvos.' : 'Posição do campo salva.'); await openProcess(detail.id)
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Não foi possível salvar a posição.') } finally { setBusy(false) }
  }

  async function signDocument() {
    if (!detail || !canSignCurrent || activeSignerId !== currentSigner?.id || !signaturePng || !signatureType || !confirmed) { setMessage('Assine somente sua própria etapa, após a conclusão das etapas anteriores.'); return }
    setBusy(true); setMessage('')
    try {
      await Promise.all([...fieldSavePromises.current.values(), ...formattingSavePromises.current.values()])
      if (detail.status === 'draft') {
        const signatureField = detail.fields.find((field) => field.signer_id === currentSigner.id && field.field_type === 'signature')
        const positionResponse = await fetch(`/api/workspace/signatures/${detail.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...position, page_number: pageNumber, signer_id: currentSigner.id, ...(signatureField ? { field_id: signatureField.id } : {}) }) })
        const positionResult = await positionResponse.json()
        if (!positionResponse.ok) throw new Error(positionResult.error || 'Não foi possível salvar a posição.')
      }
      const response = await fetch(`/api/workspace/signatures/${detail.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ signature_png: signaturePng, signature_type: signatureType, confirmed, consent_text: consentText }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Não foi possível assinar.')
      setMessage(result.status === 'signed' ? 'Todas as etapas foram concluídas e o PDF final foi gerado.' : 'Sua etapa foi registrada. O processo continuará com o próximo signatário.'); await mutate(); await openProcess(detail.id)
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Não foi possível assinar o documento.') } finally { setBusy(false) }
  }

  async function cancelProcess(id: string) {
    if (!window.confirm('Cancelar este processo de assinatura?')) return
    setBusy(true); setMessage('')
    try { const response = await fetch(`/api/workspace/signatures/${id}`, { method: 'DELETE' }); const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Não foi possível cancelar.'); setMessage('Processo cancelado.'); setDetail(null); await mutate() }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Não foi possível cancelar.') } finally { setBusy(false) }
  }

  async function deleteSignedFile(process: Process) {
    if (!window.confirm(`Excluir somente o PDF assinado de “${process.title}”? O PDF original e todo o histórico de auditoria serão mantidos.`)) return
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`/api/workspace/signatures/${process.id}`, { method: 'DELETE' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Não foi possível excluir o PDF assinado.')
      setMessage('PDF assinado excluído. O original e o histórico de auditoria foram preservados.')
      if (detail?.id === process.id) setDetail(null)
      await mutate()
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Não foi possível excluir o PDF assinado.') } finally { setBusy(false) }
  }

  return <div className="mt-6 space-y-6">
    <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end"><div><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] text-cyan-300"><FileSignature className="size-3.5" />Fluxo de assinatura eletrônica</div><h1 className="mt-3 text-3xl font-semibold tracking-tight text-white">Assinaturas</h1><p className="mt-1 max-w-2xl text-sm text-slate-400">Envie um PDF, posicione o campo, assine com sua conta e mantenha o original, o arquivo final e a trilha de evidências protegidos.</p></div><button type="button" onClick={() => void mutate()} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-3 text-sm font-medium text-slate-300 hover:bg-white/5" title="Atualizar processos"><RefreshCw className={`size-4 ${isLoading ? 'animate-spin' : ''}`} />Atualizar</button></header>
    {message && <div role="status" className="rounded-xl border border-cyan-300/20 bg-cyan-300/5 px-4 py-3 text-sm text-cyan-100">{message}</div>}
    {canUpload && <form ref={formRef} onSubmit={createProcess} className="grid gap-4 rounded-2xl border border-white/[.08] bg-[#11161e] p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.3fr)_auto] md:items-end"><label className="grid min-w-0 gap-2 text-sm text-slate-300">Nome do processo<input value={title} onChange={(event) => setTitle(event.target.value)} minLength={2} maxLength={160} required placeholder="Ex.: Acordo de prestação de serviços" className="h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#0b0f16] px-3 text-white outline-none focus:border-cyan-300/50" /></label><label className="grid min-w-0 gap-2 text-sm text-slate-300">Usar PDF da biblioteca<select value={selectedDocumentId} onChange={(event) => { const value = event.target.value; setSelectedDocumentId(value); setFile(null); const source = data?.libraryDocuments.find((document) => document.id === value); if (source) setTitle((current) => current || source.title) }} className="h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#0b0f16] px-3 text-sm text-white"><option value="">Escolher documento existente</option>{(data?.libraryDocuments ?? []).map((document) => <option key={document.id} value={document.id}>{document.title} · {document.file_name}</option>)}</select></label><label onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const droppedFile = event.dataTransfer.files[0]; if (droppedFile && (droppedFile.type !== 'application/pdf' || droppedFile.size > 20 * 1024 * 1024)) { setMessage('Selecione um PDF válido de até 20 MB.'); return } if (droppedFile) { setFile(droppedFile); setSelectedDocumentId('') } }} className="grid min-w-0 gap-2 text-sm text-slate-300">Ou enviar PDF (máx. 20 MB)<input type="file" accept="application/pdf,.pdf" required={!selectedDocumentId} onChange={(event) => { const nextFile = event.target.files?.[0] ?? null; if (nextFile && (nextFile.type !== 'application/pdf' || nextFile.size > 20 * 1024 * 1024)) { setFile(null); setMessage('Selecione um PDF válido de até 20 MB.'); event.target.value = ''; return } setFile(nextFile); if (nextFile) setSelectedDocumentId('') }} className="block min-h-11 w-full min-w-0 rounded-xl border border-white/10 bg-[#0b0f16] px-3 py-2 text-xs text-slate-400 file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-300/10 file:px-3 file:py-2 file:text-cyan-100" /></label><section className="grid gap-3 rounded-xl border border-white/10 bg-[#0b0f16] p-3 md:col-span-2 xl:col-span-3" aria-label="Signatários internos"><div><h3 className="text-sm font-medium text-slate-200">Signatários internos</h3><p className="mt-1 text-xs text-slate-400">Você assina primeiro; os demais assinam na ordem adicionada. Cada pessoa precisa ter uma conta ativa na equipe.</p></div><ol className="grid gap-2 text-xs text-slate-300"><li>1. {data?.currentSigner?.full_name || 'Sua conta'} · {data?.currentSigner?.email || 'usuário autenticado'}</li>{additionalSignerEmails.map((email, index) => <li key={email} className="flex items-center justify-between gap-3 rounded-lg border border-white/5 px-3 py-2"><span>{index + 2}. {email}</span><button type="button" onClick={() => setAdditionalSignerEmails((current) => current.filter((entry) => entry !== email))} className="text-slate-400 hover:text-rose-200" aria-label={`Remover ${email}`}>Remover</button></li>)}</ol><div className="flex flex-col gap-2 sm:flex-row"><label className="grid flex-1 gap-1 text-xs text-slate-400">E-mail da pessoa da equipe<input type="email" value={additionalSignerEmail} onChange={(event) => setAdditionalSignerEmail(event.target.value)} maxLength={254} placeholder="nome@empresa.com" className="h-10 rounded-lg border border-white/10 bg-[#11161e] px-3 text-sm text-white outline-none focus:border-cyan-300/50" /></label><button type="button" disabled={!additionalSignerEmail.includes('@') || additionalSignerEmails.length >= 19} onClick={() => { const email = additionalSignerEmail.trim().toLowerCase(); if (!email || additionalSignerEmails.includes(email) || email === data?.currentSigner?.email?.toLowerCase()) return; setAdditionalSignerEmails((current) => [...current, email]); setAdditionalSignerEmail('') }} className="self-end rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-200 hover:bg-white/5 disabled:opacity-40">Adicionar</button></div></section><button disabled={busy} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-cyan-300 px-4 text-sm font-semibold text-[#071016] hover:bg-cyan-200 disabled:opacity-60">{busy ? <Loader2 className="size-4 animate-spin" /> : <FileUp className="size-4" />}Enviar PDF</button></form>}
    {error && <p role="alert" className="rounded-xl border border-rose-300/20 bg-rose-300/5 px-4 py-3 text-sm text-rose-100">{error.message}</p>}
    <section aria-label="Resumo das assinaturas" className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[{ label: 'Aguardando', value: processCounts.awaiting }, { label: 'Parcialmente assinados', value: processCounts.partial }, { label: 'Concluídos', value: processCounts.signed }, { label: 'Cancelados ou expirados', value: processCounts.other }].map((item) => <div key={item.label} className="rounded-xl border border-white/[.08] bg-[#11161e] px-4 py-3"><p className="text-xs text-slate-400">{item.label}</p><p className="mt-1 text-xl font-semibold text-white">{item.value}</p></div>)}</section>
    <section aria-label="Filtros de assinaturas" className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]"><label className="grid gap-1.5 text-xs text-slate-400">Buscar documento ou signatário<input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Nome ou e-mail" className="h-10 rounded-lg border border-white/10 bg-[#11161e] px-3 text-sm text-white outline-none focus:border-cyan-300/50" /></label><label className="grid gap-1.5 text-xs text-slate-400">Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-10 rounded-lg border border-white/10 bg-[#11161e] px-3 text-sm text-white"><option value="all">Todos</option><option value="draft">Rascunho</option><option value="partially_signed">Parcialmente assinado</option><option value="signed">Assinado</option><option value="refused">Recusado</option><option value="cancelled">Cancelado</option><option value="expired">Expirado</option></select></label></section>
    <section aria-label="Processos de assinatura" className="grid gap-3">{visibleProcesses.map((process) => <article key={process.id} className="flex flex-col gap-4 rounded-2xl border border-white/[.08] bg-[#11161e] p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="truncate text-base font-semibold text-white">{process.title}</h2><span className={`rounded-full border px-2.5 py-1 text-xs ${process.status === 'signed' ? 'border-emerald-300/20 bg-emerald-300/10 text-emerald-200' : 'border-amber-300/20 bg-amber-300/10 text-amber-100'}`}>{labels[process.status] ?? process.status}</span></div><p className="mt-2 text-xs text-slate-500">{process.page_count} {process.page_count === 1 ? 'página' : 'páginas'} · Criado em {formatDate(process.created_at)} · SHA-256 {process.original_sha256.slice(0, 12)}…</p><p className="mt-1 text-xs text-slate-400">{process.signers.map((signer) => `${signer.full_name} — ${signer.status === 'signed' ? 'assinado' : 'pendente'}`).join(' · ')}</p></div><div className="flex shrink-0 flex-wrap items-center gap-2"><button type="button" onClick={() => void openProcess(process.id)} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-200 hover:bg-white/5">{process.status === 'draft' ? <PenLine className="size-4" /> : <ShieldCheck className="size-4" />}{process.signers.some((signer) => signer.is_current_user && signer.status === 'pending') ? 'Abrir sua etapa' : process.status === 'signed' ? 'Ver evidências' : 'Ver andamento'}</button>{canCancel && (process.status === 'draft' || process.status === 'partially_signed') && <button type="button" onClick={() => void cancelProcess(process.id)} aria-label={`Cancelar ${process.title}`} className="grid size-10 place-items-center rounded-lg border border-white/10 text-slate-400 hover:border-rose-300/30 hover:text-rose-200"><Trash2 className="size-4" /></button>}{canCancel && process.status === 'signed' && !process.signed_file_deleted && <button type="button" onClick={() => void deleteSignedFile(process)} aria-label={`Excluir somente o PDF assinado de ${process.title}`} title="Excluir somente o PDF assinado; manter original e histórico" className="grid size-10 place-items-center rounded-lg border border-white/10 text-slate-400 hover:border-rose-300/30 hover:text-rose-200"><Trash2 className="size-4" /></button>}</div></article>)}{!isLoading && !error && !data?.processes?.length && <div className="rounded-2xl border border-dashed border-white/10 px-5 py-12 text-center"><FileSignature className="mx-auto size-8 text-slate-500" /><h2 className="mt-3 text-sm font-semibold text-white">Nenhum processo de assinatura</h2><p className="mt-1 text-sm text-slate-400">Envie um PDF para iniciar um processo interno.</p></div>}</section>
    {detail && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/85 p-3 backdrop-blur-sm sm:p-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setDetail(null) }}><section role="dialog" aria-modal="true" aria-labelledby="signature-detail-title" className="my-auto flex max-h-[96vh] w-full max-w-[1440px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0d1220] shadow-2xl"><header className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-6"><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[.18em] text-cyan-300">Processo de assinatura</p><h2 id="signature-detail-title" className="mt-1 truncate text-base font-semibold text-white">{detail.title}</h2></div><button type="button" onClick={() => setDetail(null)} className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300">Fechar</button></header>
      <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_420px]"><div className="min-h-[420px] border-b border-white/10 bg-[#111722] lg:min-h-[620px] lg:border-b-0 lg:border-r"><div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3"><span className="text-xs text-slate-400">{detail.status === 'signed' && detail.final_url ? 'PDF assinado' : 'PDF original'} · Página {pageNumber} de {detail.page_count}</span><div className="flex items-center gap-2"><button type="button" disabled={pageNumber <= 1} onClick={() => setPageNumber((page) => Math.max(1, page - 1))} className="grid size-8 place-items-center rounded-lg border border-white/10 text-slate-300 disabled:opacity-40" aria-label="Página anterior"><ChevronLeft className="size-4" /></button><button type="button" disabled={pageNumber >= detail.page_count} onClick={() => setPageNumber((page) => Math.min(detail.page_count, page + 1))} className="grid size-8 place-items-center rounded-lg border border-white/10 text-slate-300 disabled:opacity-40" aria-label="Próxima página"><ChevronRight className="size-4" /></button><a href={detail.status === 'signed' && detail.final_url ? detail.final_url : detail.original_url} target="_blank" rel="noreferrer" className="grid size-8 place-items-center rounded-lg border border-white/10 text-slate-300" aria-label="Abrir PDF em outra aba"><Download className="size-4" /></a></div></div><div className="px-3 py-4"><SignaturePdfPreview url={detail.status === 'signed' && detail.final_url ? detail.final_url : detail.original_url} pageNumber={pageNumber} position={position} suggestion={suggestedPosition} fields={detail.fields.map((field) => field.field_type === 'name' ? { ...field, field_value: detail.signers.find((signer) => signer.id === field.signer_id)?.full_name ?? field.field_value } : field)} activeFieldId={activeFieldId} activeFieldType={activeFieldType} activeSignerId={activeSignerId} signaturePreview={canSignCurrent && activeSignerId === currentSigner?.id ? signaturePng : ''} canMove={detail.status === 'draft' && canPrepare && activeSigner?.status === 'pending'} canEditText={detail.status === 'draft' ? canPrepare && activeSigner?.status === 'pending' : canSignCurrent && activeSignerId === currentSigner?.id} showFieldOverlays={detail.status !== 'signed'} onPositionChange={setPosition} onPlace={(nextPosition) => void placeSignature(nextPosition)} onSuggestion={setSuggestedPosition} onFieldFocus={(fieldId) => { const field = detail.fields.find((candidate) => candidate.id === fieldId); if (field) selectField(field) }} onFieldValueChange={updateFieldValue} onFieldValueSave={handleFieldValueSave} onTextFormattingChange={updateTextFormatting} /></div></div>
        <div className="flex flex-col gap-5 p-4 sm:p-5">{detail.status === 'draft' && canPrepare && <section className="grid gap-3"><label className="grid gap-2 text-xs text-slate-400">Preparar campo de qual signatário?<select value={activeSignerId} onChange={(event) => { const id = event.target.value; setActiveSignerId(id); const signer = detail.signers.find((candidate) => candidate.id === id); setSignerName(signer?.full_name ?? ''); const field = detail.fields.find((candidate) => candidate.signer_id === id && candidate.field_type === 'signature') ?? detail.fields.find((candidate) => candidate.signer_id === id); if (field) selectField(field) }} className="h-10 rounded-lg border border-white/10 bg-[#080c12] px-3 text-sm text-white">{detail.signers.filter((signer) => signer.status === 'pending').map((signer) => <option key={signer.id} value={signer.id}>{signer.signing_order}. {signer.full_name}{signer.is_current_user ? ' (você)' : ''}</option>)}</select></label><label className="grid gap-2 text-xs text-slate-400">Tipo de campo a adicionar<select value={activeFieldType} onChange={(event) => { setActiveFieldType(event.target.value as SignatureField['field_type']); setActiveFieldId(''); setFieldValue('') }} className="h-10 rounded-lg border border-white/10 bg-[#080c12] px-3 text-sm text-white"><option value="signature">Assinatura</option><option value="text">Texto preenchível</option><option value="name">Nome do signatário</option><option value="date">Data da assinatura</option></select></label><div className="grid gap-3"><div><h3 className="text-sm font-semibold text-white">Campos do documento</h3><p className="mt-1 text-xs leading-5 text-slate-400">Escolha o tipo acima e clique no ponto desejado do PDF para criar um campo vazio. Cada clique adiciona um novo campo; você pode preparar vários antes de assinar. A assinatura desenhada só será aplicada quando confirmar a assinatura.</p></div><ul className="grid max-h-36 gap-1 overflow-y-auto">{detail.fields.filter((field) => field.signer_id === activeSignerId).map((field, index) => <li key={field.id} className="flex items-center gap-1"><button type="button" aria-pressed={activeFieldId === field.id} onClick={() => selectField(field)} className={`flex min-w-0 flex-1 items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${activeFieldId === field.id ? 'border-cyan-300/50 bg-cyan-300/10 text-cyan-100' : 'border-white/10 text-slate-300'}`}><span className="truncate">{field.field_type === 'signature' ? 'Assinatura' : field.field_type === 'name' ? 'Nome' : field.field_type === 'date' ? 'Data' : 'Texto'} {index + 1}</span><span className="shrink-0">Página {field.page_number}</span></button><button type="button" disabled={busy} onClick={() => void removeField(field)} aria-label={`Excluir campo ${field.field_type === 'signature' ? 'Assinatura' : field.field_type === 'name' ? 'Nome' : field.field_type === 'date' ? 'Data' : 'Texto'} ${index + 1}`} className="grid size-9 shrink-0 place-items-center rounded-lg border border-white/10 text-slate-400 hover:border-rose-300/30 hover:text-rose-200 disabled:opacity-50"><Trash2 className="size-4" /></button></li>)}</ul><p className="text-xs leading-5 text-slate-400">O novo campo será criado no clique. Selecione um campo existente na lista para editar sua posição ou valor.</p></div><div className="grid grid-cols-2 gap-3">{(['x_percent', 'y_percent', 'width_percent', 'height_percent'] as const).map((key) => <label key={key} className="grid gap-1.5 text-xs text-slate-400">{{ x_percent: 'Posição X (%)', y_percent: 'Posição Y (%)', width_percent: 'Largura (%)', height_percent: 'Altura (%)' }[key]}<input type="number" min={0} max={100} step={1} value={position[key]} onChange={(event) => setPosition((current) => ({ ...current, [key]: Number(event.target.value) }))} className="h-10 rounded-lg border border-white/10 bg-[#080c12] px-3 text-sm text-white" /></label>)}</div><p className="text-xs text-slate-400">Tamanho atual do campo: {position.width_percent}% da largura × {position.height_percent}% da altura da página. A assinatura e os campos são exibidos sobre o PDF durante a edição.</p>{suggestedPosition?.page_number === pageNumber && <div role="status" className="grid gap-2 rounded-lg border border-violet-300/20 bg-violet-300/5 p-3"><p className="text-xs leading-5 text-violet-100">Sugestão automática com base nos espaços livres desta página. A área violeta aparece sobre o documento.</p><button type="button" onClick={() => setPosition({ x_percent: suggestedPosition.x_percent, y_percent: suggestedPosition.y_percent, width_percent: suggestedPosition.width_percent, height_percent: suggestedPosition.height_percent })} className="rounded-lg border border-violet-300/30 px-3 py-2 text-xs font-medium text-violet-100 hover:bg-violet-300/10">Usar posição sugerida</button></div>}<button type="button" onClick={() => void savePosition()} disabled={busy || !canPrepare} className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-200 disabled:opacity-50">Salvar posição na página {pageNumber}</button></section>}
        {(detail.status === 'draft' || detail.status === 'partially_signed') && canSignCurrent && currentSigner?.id === activeSignerId ? <section className="grid gap-3 border-t border-white/10 pt-4"><div><h3 className="text-sm font-semibold text-white">Sua assinatura</h3><p className="mt-1 text-xs leading-5 text-slate-400">Desenhe no campo ou gere uma representação visual com seu nome.</p></div><label className="grid gap-1.5 text-xs text-slate-400">Nome que aparecerá na assinatura<input value={signerName} onChange={(event) => { setSignerName(event.target.value); if (signatureType === 'typed') { setSignaturePng(''); setSignatureType(null); const canvas = canvasRef.current; if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height) } }} minLength={2} maxLength={160} required className="h-10 rounded-lg border border-white/10 bg-[#080c12] px-3 text-sm text-white outline-none focus:border-cyan-300/50" /></label><canvas ref={canvasRef} width={640} height={160} onPointerDown={draw} onPointerMove={draw} onPointerUp={draw} onPointerCancel={draw} aria-label="Campo para desenhar a assinatura" className="h-28 w-full touch-none rounded-lg border border-dashed border-white/20 bg-white" /><label className="grid gap-2 text-xs text-slate-400">Estilo da assinatura<select value={signatureFontFamily} disabled={signerName.trim().length < 2 || busy} onChange={(event) => { setSignatureFontFamily(event.target.value); void useTypedSignature(event.target.value) }} className="h-10 rounded-lg border border-white/10 bg-[#080c12] px-3 text-sm text-white disabled:opacity-50">{signatureFonts.map((font) => <option key={font.family} value={font.family}>{font.label} — {font.family}</option>)}</select><span className="truncate text-2xl text-white" style={{ fontFamily: `"${signatureFontFamily}", cursive` }}>{signerName.trim() || 'Prévia da assinatura'}</span></label><div className="flex flex-wrap gap-2"><button type="button" onClick={() => void useTypedSignature()} disabled={signerName.trim().length < 2 || busy} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-200 disabled:opacity-40">Usar nome digitado</button><button type="button" onClick={clearSignature} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300">Limpar assinatura</button></div><label className="flex items-start gap-2 text-xs leading-5 text-slate-300"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 accent-cyan-300" /><span>{consentText}</span></label><button type="button" onClick={() => void signDocument()} disabled={busy || !confirmed || !signaturePng || !signatureType} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-sm font-semibold text-[#071016] disabled:opacity-50">{busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}Confirmar e assinar</button></section> : null}
        {(detail.status === 'draft' || detail.status === 'partially_signed') && currentSigner?.status === 'pending' && !canSignCurrent && <p role="status" className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-xs leading-5 text-amber-100">Sua assinatura está aguardando a conclusão dos signatários anteriores.</p>}
        {detail.status === 'signed' && <section className="grid gap-3 rounded-xl border border-emerald-300/20 bg-emerald-300/[.06] p-4"><h3 className="text-sm font-semibold text-emerald-100">Documento assinado</h3><p className="text-xs text-slate-300">Data: {detail.signed_at ? formatDate(detail.signed_at) : '—'}</p>{detail.signed_file_deleted && <p className="rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-xs text-amber-100">O PDF assinado foi excluído. O PDF original e o histórico de auditoria foram preservados.</p>}<p className="break-all text-[11px] leading-5 text-slate-400">SHA-256 original: {detail.original_sha256}<br />SHA-256 final: {detail.final_sha256}</p>{detail.final_url && <><a href={detail.final_url} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-300/20 px-3 py-2 text-sm text-emerald-100"><Download className="size-4" />Baixar PDF assinado</a><a href={`/api/workspace/signatures/${detail.id}/package`} className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-200"><Download className="size-4" />Baixar pacote de evidências</a></>}</section>}
        <section className="grid gap-3 border-t border-white/10 pt-4"><button type="button" onClick={() => setShowEvidence((value) => !value)} className="text-left text-sm font-semibold text-white">Trilha de auditoria <span className="ml-1 text-xs font-normal text-slate-400">{showEvidence ? 'Ocultar' : 'Exibir'}</span></button>{showEvidence && <ol className="grid gap-3">{detail.events.map((event) => <li key={event.id} className="border-l border-cyan-300/30 pl-3"><p className="text-xs font-medium text-slate-200">{event.event_data.action === 'signed_file_deleted' ? 'PDF assinado removido; evidências preservadas' : event.event_data.action === 'text_style_updated' ? 'Formatação do texto atualizada' : eventLabels[event.event_type] ?? event.event_type}</p><time className="mt-1 block text-[11px] text-slate-500">{formatDate(event.created_at)}</time><p className="mt-1 break-words text-[10px] text-slate-500">{event.actor_name || event.actor_id || 'Sistema'}{event.ip_address ? ` · IP ${event.ip_address}` : ''}</p><p className="mt-1 break-all text-[10px] text-slate-500">{JSON.stringify(event.event_data)}{event.user_agent ? ` · ${event.user_agent}` : ''}</p></li>)}</ol>}</section></div></div></section></div>}
  </div>
}
