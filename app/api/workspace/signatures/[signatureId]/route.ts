import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { NextResponse } from 'next/server'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { AdminApiError } from '@/lib/supabase/server-client'
import { getWorkspacePermissions, requireWorkspacePermission } from '@/lib/supabase/workspace-auth'

const bucket = 'private-documents'
const consentText = 'Declaro que li e concordo com o conteúdo deste documento e confirmo minha assinatura eletrônica.'
function getClientAddress(request: Request) {
  const candidate = request.headers.get('x-forwarded-for')?.split(',').map((value) => value.trim()).at(-1)
  return candidate && isIP(candidate) ? candidate : null
}
type RouteContext = { params: Promise<{ signatureId: string }> }

function fail(error: unknown) {
  if (error instanceof AdminApiError) return NextResponse.json({ error: error.message }, { status: error.status })
  console.error('Document signing process failed:', error)
  return NextResponse.json({ error: 'Não foi possível acessar este processo de assinatura.' }, { status: 500 })
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const actor = await requireWorkspacePermission('documents', 'signature_evidence')
    const { signatureId } = await context.params
    const { data: process, error } = await actor.supabase.from('document_signing_processes').select('id,title,status,original_storage_path,final_storage_path,original_sha256,final_sha256,page_count,signed_at,created_at,created_by').eq('id', signatureId).maybeSingle()
    if (error) throw error
    if (!process) return NextResponse.json({ error: 'Processo não encontrado.' }, { status: 404 })
    const [{ data: signers, error: signerError }, { data: fields, error: fieldError }, { data: events, error: eventError }] = await Promise.all([
      actor.supabase.from('document_signers').select('id,user_id,full_name,email,status,signed_at,authentication_method,consent_text,signing_order').eq('process_id', signatureId).order('signing_order'),
      actor.supabase.from('document_signing_fields').select('id,signer_id,page_number,x_percent,y_percent,width_percent,height_percent,field_type,field_value,status').eq('process_id', signatureId),
      actor.supabase.from('document_signing_events').select('id,signer_id,actor_id,event_type,event_data,ip_address,user_agent,created_at').eq('process_id', signatureId).order('created_at', { ascending: true }),
    ])
    if (signerError || fieldError || eventError) throw new AdminApiError('Não foi possível carregar as evidências do processo.', 503)
    const actorIds = [...new Set((events ?? []).map((event) => event.actor_id).filter((id): id is string => Boolean(id)))]
    const { data: teamActors, error: teamActorsError } = actorIds.length
      ? await actor.supabase.from('team_members').select('user_id,full_name').in('user_id', actorIds)
      : { data: [], error: null }
    if (teamActorsError) throw new AdminApiError('Não foi possível identificar os responsáveis pelas evidências.', 503)
    const signedFileDeleted = (events ?? []).some((event) => event.event_data?.action === 'signed_file_deleted')
    const original = await actor.supabase.storage.from(bucket).createSignedUrl(process.original_storage_path, 300)
    const final = process.final_storage_path && !signedFileDeleted ? await actor.supabase.storage.from(bucket).createSignedUrl(process.final_storage_path, 300) : null
    if (original.error) throw new AdminApiError('Não foi possível gerar o acesso temporário ao PDF original.', 503)
    return NextResponse.json({ process: { ...process, signed_file_deleted: signedFileDeleted, original_url: original.data.signedUrl, final_url: final?.data?.signedUrl ?? null, signers: (signers ?? []).map((signer) => ({ ...signer, is_current_user: signer.user_id === actor.actorId })), fields: fields ?? [], events: (events ?? []).map((event) => ({ ...event, actor_name: teamActors?.find((teamActor) => teamActor.user_id === event.actor_id)?.full_name ?? null })) } }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return fail(error) }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const actor = await requireWorkspacePermission('documents', 'signature_prepare')
    const { signatureId } = await context.params
    const body = await request.json()
    const pageNumber = Number(body.page_number)
    const x = Number(body.x_percent)
    const y = Number(body.y_percent)
    const width = Number(body.width_percent)
    const height = Number(body.height_percent)
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : null
    if (body.full_name !== undefined && (!fullName || fullName.length < 2 || fullName.length > 160)) {
      return NextResponse.json({ error: 'O nome do signatário deve conter entre 2 e 160 caracteres.' }, { status: 400 })
    }
    if (body.action !== 'remove' && (![pageNumber, x, y, width, height].every(Number.isFinite) || !Number.isInteger(pageNumber) || pageNumber < 1 || x < 0 || y < 0 || width < 1 || height < 1 || x + width > 100 || y + height > 100)) {
      return NextResponse.json({ error: 'Posição ou dimensões inválidas.' }, { status: 400 })
    }
    const { data: process, error: processError } = await actor.supabase.from('document_signing_processes').select('id,status,page_count,created_by').eq('id', signatureId).maybeSingle()
    if (processError) throw processError
    if (!process || process.status !== 'draft') return NextResponse.json({ error: 'Este processo não pode mais ser preparado.' }, { status: 409 })
    if (pageNumber > process.page_count) return NextResponse.json({ error: 'A página selecionada não existe no documento.' }, { status: 400 })
    const requestedSignerId = typeof body.signer_id === 'string' ? body.signer_id : null
    let signerQuery = actor.supabase.from('document_signers').select('id,user_id,status').eq('process_id', signatureId).eq('status', 'pending')
    if (requestedSignerId) signerQuery = signerQuery.eq('id', requestedSignerId)
    else signerQuery = signerQuery.eq('user_id', actor.actorId)
    const { data: signer, error: signerError } = await signerQuery.maybeSingle()
    if (signerError) throw signerError
    if (!signer || (signer.user_id !== actor.actorId && process.created_by !== actor.actorId)) return NextResponse.json({ error: 'Você não pode preparar o campo deste signatário.' }, { status: 403 })
    if (body.action === 'remove') {
      const fieldId = typeof body.field_id === 'string' ? body.field_id : null
      if (!fieldId) return NextResponse.json({ error: 'Campo não informado.' }, { status: 400 })
      const { data: removed, error: removeError } = await actor.supabase.from('document_signing_fields').delete().eq('id', fieldId).eq('process_id', signatureId).eq('signer_id', signer.id).eq('status', 'pending').select('id,field_type,page_number').maybeSingle()
      if (removeError) throw removeError
      if (!removed) return NextResponse.json({ error: 'Campo pendente não encontrado.' }, { status: 404 })
      const { error: auditError } = await actor.supabase.from('document_signing_events').insert({ process_id: signatureId, signer_id: signer.id, actor_id: actor.actorId, event_type: 'prepared', event_data: { action: 'field_removed', field_id: removed.id, field_type: removed.field_type, page_number: removed.page_number }, ip_address: getClientAddress(request), user_agent: request.headers.get('user-agent')?.slice(0, 500) || null })
      if (auditError) throw auditError
      return NextResponse.json({ ok: true, removed_field_id: removed.id })
    }
    if (fullName && (signer.user_id === actor.actorId || process.created_by === actor.actorId)) {
      const { error: nameError } = await actor.supabase.from('document_signers').update({ full_name: fullName }).eq('id', signer.id).eq('status', 'pending')
      if (nameError) throw nameError
      const { error: auditError } = await actor.supabase.from('document_signing_events').insert({ process_id: signatureId, signer_id: signer.id, actor_id: actor.actorId, event_type: 'prepared', event_data: { signer_name_updated: fullName }, ip_address: getClientAddress(request), user_agent: request.headers.get('user-agent')?.slice(0, 500) || null })
      if (auditError) throw auditError
    }
    const fieldType = body.field_type === undefined ? 'signature' : String(body.field_type)
    const fieldValue = typeof body.field_value === 'string' ? body.field_value : null
    if (!['signature', 'name', 'date', 'text'].includes(fieldType)) return NextResponse.json({ error: 'Tipo de campo inválido.' }, { status: 400 })
    if (body.field_value !== undefined && (typeof body.field_value !== 'string' || body.field_value.length > 500)) return NextResponse.json({ error: 'O texto do campo deve ter até 500 caracteres.' }, { status: 400 })
    const addField = body.action === 'add'
    if (addField) {
      const { count, error: countError } = await actor.supabase.from('document_signing_fields').select('id', { count: 'exact', head: true }).eq('process_id', signatureId).eq('signer_id', signer.id)
      if (countError) throw countError
      if ((count ?? 0) >= 30) return NextResponse.json({ error: 'Cada signatário pode ter até 30 campos.' }, { status: 400 })
      const { data: inserted, error: insertError } = await actor.supabase.from('document_signing_fields').insert({ process_id: signatureId, signer_id: signer.id, page_number: pageNumber, x_percent: x, y_percent: y, width_percent: width, height_percent: height, field_type: fieldType, field_value: fieldType === 'text' ? fieldValue : null }).select('id,signer_id,page_number,x_percent,y_percent,width_percent,height_percent,field_type,field_value,status').single()
      if (insertError) throw insertError
      const { error: auditError } = await actor.supabase.from('document_signing_events').insert({ process_id: signatureId, signer_id: signer.id, actor_id: actor.actorId, event_type: 'prepared', event_data: { action: 'field_added', field_type: fieldType, page_number: pageNumber, x_percent: x, y_percent: y }, ip_address: getClientAddress(request), user_agent: request.headers.get('user-agent')?.slice(0, 500) || null })
      if (auditError) throw auditError
      return NextResponse.json({ ok: true, field: inserted })
    }
    const fieldId = typeof body.field_id === 'string' ? body.field_id : null
    let fieldQuery = actor.supabase.from('document_signing_fields').update({ page_number: pageNumber, x_percent: x, y_percent: y, width_percent: width, height_percent: height, field_type: fieldType, field_value: fieldType === 'text' ? fieldValue : null }).eq('process_id', signatureId).eq('signer_id', signer.id).eq('status', 'pending')
    if (fieldId) fieldQuery = fieldQuery.eq('id', fieldId)
    else fieldQuery = fieldQuery.eq('field_type', 'signature')
    const { data: updated, error: updateError } = await fieldQuery.select('id').maybeSingle()
    if (updateError) throw updateError
    if (!updated) return NextResponse.json({ error: 'Campo pendente não encontrado.' }, { status: 404 })
    const { error: auditError } = await actor.supabase.from('document_signing_events').insert({ process_id: signatureId, signer_id: signer.id, actor_id: actor.actorId, event_type: 'prepared', event_data: { field_id: updated.id, field_type: fieldType, page_number: pageNumber, x_percent: x, y_percent: y, width_percent: width, height_percent: height }, ip_address: getClientAddress(request), user_agent: request.headers.get('user-agent')?.slice(0, 500) || null })
    if (auditError) throw auditError
    return NextResponse.json({ ok: true })
  } catch (error) { return fail(error) }
}

export async function POST(request: Request, context: RouteContext) {
  let signatureStoragePath: string | undefined
  let finalStoragePath: string | undefined
  let processId: string | undefined
  try {
    const actor = await requireWorkspacePermission('documents', 'signature_sign')
    const { data: { user } } = await actor.sessionSupabase.auth.getUser()
    if (!user) throw new AdminApiError('Autenticação necessária.', 401)
    const { signatureId } = await context.params
    processId = signatureId
    const body = await request.json()
    if (body.confirmed !== true || body.consent_text !== consentText) return NextResponse.json({ error: 'Confirme expressamente a declaração antes de assinar.' }, { status: 400 })
    if (typeof body.signature_png !== 'string' || body.signature_png.length > 1_000_000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(body.signature_png) || !['drawn', 'typed'].includes(body.signature_type)) return NextResponse.json({ error: 'A assinatura desenhada é inválida.' }, { status: 400 })
    const { data: process, error: processError } = await actor.supabase.from('document_signing_processes').select('id,title,status,original_storage_path,original_sha256,page_count,created_by').eq('id', signatureId).maybeSingle()
    if (processError) throw processError
    if (!process || !['draft', 'partially_signed'].includes(process.status)) return NextResponse.json({ error: 'Este processo não está aguardando assinaturas.' }, { status: 409 })
    const [{ data: signer, error: signerError }, { data: signers, error: signersError }] = await Promise.all([
      actor.supabase.from('document_signers').select('id,full_name,email,status,signing_order,signature_storage_path').eq('process_id', signatureId).eq('user_id', actor.actorId).maybeSingle(),
      actor.supabase.from('document_signers').select('id,user_id,full_name,signed_at,status,signing_order,signature_storage_path').eq('process_id', signatureId).order('signing_order'),
    ])
    if (signerError || signersError) throw new AdminApiError('Não foi possível validar os signatários do processo.', 503)
    if (!signer || signer.status !== 'pending') return NextResponse.json({ error: 'Não há uma etapa pendente para este usuário.' }, { status: 403 })
    if ((signers ?? []).some((candidate) => candidate.signing_order < signer.signing_order && candidate.status !== 'signed')) return NextResponse.json({ error: 'A assinatura deve seguir a ordem definida para os signatários.' }, { status: 409 })
    const isLastSigner = !(signers ?? []).some((candidate) => candidate.signing_order > signer.signing_order && candidate.status === 'pending')
    const { data: ownFields, error: fieldError } = await actor.supabase.from('document_signing_fields').select('id,signer_id,page_number,x_percent,y_percent,width_percent,height_percent,field_type,field_value,status').eq('process_id', signatureId).eq('signer_id', signer.id).eq('status', 'pending')
    if (fieldError || !ownFields?.some((field) => field.field_type === 'signature')) throw new AdminApiError('Campo de assinatura não encontrado.', 409)

    const pngData = Buffer.from(body.signature_png.slice('data:image/png;base64,'.length), 'base64')
    signatureStoragePath = `document-signatures/${signatureId}/signers/${signer.id}/signature.png`
    const signatureUpload = await actor.supabase.storage.from(bucket).upload(signatureStoragePath, pngData, { contentType: 'image/png', upsert: false })
    if (signatureUpload.error) throw new AdminApiError('Não foi possível armazenar a evidência da assinatura.', 503)

    if (!isLastSigner) {
      const { error: stepError } = await actor.supabase.rpc('record_document_signature_step', {
        p_process_id: signatureId,
        p_signer_id: signer.id,
        p_actor_id: actor.actorId,
        p_signature_storage_path: signatureStoragePath,
        p_consent_text: consentText,
        p_signature_type: body.signature_type,
        p_ip_address: getClientAddress(request),
        p_user_agent: request.headers.get('user-agent')?.slice(0, 500) || null,
        p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
      if (stepError) throw stepError
      const { error: filledFieldsError } = await actor.supabase.from('document_signing_fields').update({ status: 'filled' }).eq('process_id', signatureId).eq('signer_id', signer.id).in('field_type', ['name', 'date', 'text'])
      if (filledFieldsError) console.error('Could not update non-signature field status:', filledFieldsError)
      return NextResponse.json({ ok: true, status: 'partially_signed' })
    }

    const { data: originalFile, error: downloadError } = await actor.supabase.storage.from(bucket).download(process.original_storage_path)
    if (downloadError || !originalFile) throw new AdminApiError('Não foi possível recuperar o PDF original.', 503)
    const originalBytes = Buffer.from(await originalFile.arrayBuffer())
    if (createHash('sha256').update(originalBytes).digest('hex') !== process.original_sha256) throw new AdminApiError('A integridade do PDF original não confere.', 409)
    const pdf = await PDFDocument.load(originalBytes)
    const orderedSigners = [...(signers ?? [])].sort((a, b) => a.signing_order - b.signing_order)
    const font = await pdf.embedFont(StandardFonts.Helvetica)
    const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold)
    for (const processSigner of orderedSigners) {
      const signerFields = processSigner.id === signer.id ? ownFields : (await actor.supabase.from('document_signing_fields').select('id,signer_id,page_number,x_percent,y_percent,width_percent,height_percent,field_type,field_value,status').eq('process_id', signatureId).eq('signer_id', processSigner.id)).data
      if (!signerFields?.length) throw new AdminApiError('Campos de um signatário não encontrados.', 409)
      let signatureImage: Awaited<ReturnType<typeof pdf.embedPng>> | null = null
      if (signerFields.some((field) => field.field_type === 'signature')) {
        let signatureBytes: Buffer
        if (processSigner.id === signer.id) signatureBytes = pngData
        else {
          if (processSigner.status !== 'signed' || !processSigner.signature_storage_path) throw new AdminApiError('Falta uma assinatura anterior nesta ordem.', 409)
          const { data: storedSignature, error: signatureDownloadError } = await actor.supabase.storage.from(bucket).download(processSigner.signature_storage_path)
          if (signatureDownloadError || !storedSignature) throw new AdminApiError('Não foi possível recuperar uma evidência anterior.', 503)
          signatureBytes = Buffer.from(await storedSignature.arrayBuffer())
        }
        signatureImage = await pdf.embedPng(signatureBytes)
      }
      for (const signerField of signerFields) {
        if (signerField.page_number < 1 || signerField.page_number > pdf.getPageCount()) throw new AdminApiError('A página de um campo não existe no PDF.', 409)
        const page = pdf.getPage(signerField.page_number - 1)
        const pageSize = page.getSize()
        const x = pageSize.width * Number(signerField.x_percent) / 100
        const y = pageSize.height * (1 - (Number(signerField.y_percent) + Number(signerField.height_percent)) / 100)
        const fieldWidth = pageSize.width * Number(signerField.width_percent) / 100
        const fieldHeight = pageSize.height * Number(signerField.height_percent) / 100
        if (signerField.field_type === 'signature' && signatureImage) {
          const scale = Math.min(fieldWidth / signatureImage.width, fieldHeight / signatureImage.height)
          const width = signatureImage.width * scale
          const height = signatureImage.height * scale
          page.drawImage(signatureImage, { x: x + (fieldWidth - width) / 2, y: y + (fieldHeight - height) / 2, width, height })
        } else {
          const rawLabel = signerField.field_type === 'name' ? processSigner.full_name : signerField.field_type === 'text' ? (signerField.field_value ?? '') : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'UTC' }).format(new Date(processSigner.signed_at ?? Date.now()))
          const label = String(rawLabel).replace(/[^\x20-\xFF]/g, ' ').slice(0, 160)
          const fitFont = signerField.field_type === 'date' ? boldFont : font
          const size = Math.max(8, Math.min(12, fieldHeight * 0.62, fieldWidth * 10 / Math.max(fitFont.widthOfTextAtSize(label, 1), 1)))
          page.drawText(label, { x: x + 4, y: y + (fieldHeight - size) / 2, size, font: fitFont, color: rgb(0.08, 0.16, 0.24), maxWidth: Math.max(1, fieldWidth - 8) })
        }
      }
    }
    const finalBytes = Buffer.from(await pdf.save())
    const finalSha256 = createHash('sha256').update(finalBytes).digest('hex')
    finalStoragePath = `document-signatures/${signatureId}/signed.pdf`
    const finalUpload = await actor.supabase.storage.from(bucket).upload(finalStoragePath, finalBytes, { contentType: 'application/pdf', upsert: false })
    if (finalUpload.error) throw new AdminApiError('Não foi possível armazenar o PDF final.', 503)

    const { error: finalizeError } = await actor.supabase.rpc('finalize_multi_document_signature', {
      p_process_id: signatureId,
      p_signer_id: signer.id,
      p_actor_id: actor.actorId,
      p_signature_storage_path: signatureStoragePath,
      p_final_storage_path: finalStoragePath,
      p_final_sha256: finalSha256,
      p_consent_text: consentText,
      p_signature_type: body.signature_type,
      p_ip_address: getClientAddress(request),
      p_user_agent: request.headers.get('user-agent')?.slice(0, 500) || null,
      p_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
    if (finalizeError) throw finalizeError
    const { error: filledFieldsError } = await actor.supabase.from('document_signing_fields').update({ status: 'filled' }).eq('process_id', signatureId).eq('signer_id', signer.id).in('field_type', ['name', 'date', 'text'])
    if (filledFieldsError) console.error('Could not update non-signature field status:', filledFieldsError)
    return NextResponse.json({ ok: true, status: 'signed', final_sha256: finalSha256, signed_at: new Date().toISOString() })
  } catch (error) {
    if (processId) {
      try {
        const actor = await requireWorkspacePermission('documents', 'signature_sign')
        const { data: current } = await actor.supabase.from('document_signing_processes').select('status,final_storage_path').eq('id', processId).maybeSingle()
        const finalized = current?.status === 'signed' && current.final_storage_path === finalStoragePath
        const signedAssetPersisted = await actor.supabase.from('document_signers').select('id').eq('process_id', processId).eq('signature_storage_path', signatureStoragePath ?? '').maybeSingle()
        if (finalStoragePath && !finalized) await actor.supabase.storage.from(bucket).remove([finalStoragePath])
        if (signatureStoragePath && !signedAssetPersisted.data) await actor.supabase.storage.from(bucket).remove([signatureStoragePath])
      } catch { /* Keep the original error visible; an uncertain storage result is retained for review. */ }
    }
    return fail(error)
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  try {
    const actor = await requireWorkspacePermission('documents', 'signature_cancel')
    const { signatureId } = await context.params
    const { data: process, error: processError } = await actor.supabase.from('document_signing_processes').select('id,status,final_storage_path,final_sha256').eq('id', signatureId).maybeSingle()
    if (processError) throw processError
    if (!process) return NextResponse.json({ error: 'Processo não encontrado.' }, { status: 404 })

    if (process.status === 'signed') {
      if (!process.final_storage_path) return NextResponse.json({ error: 'O PDF assinado já foi removido.' }, { status: 409 })
      const { data: events, error: eventLookupError } = await actor.supabase.from('document_signing_events').select('event_data').eq('process_id', signatureId)
      if (eventLookupError) throw eventLookupError
      if ((events ?? []).some((event) => event.event_data?.action === 'signed_file_deleted')) return NextResponse.json({ error: 'O PDF assinado já foi removido.' }, { status: 409 })

      const { error: removeError } = await actor.supabase.storage.from(bucket).remove([process.final_storage_path])
      if (removeError) throw new AdminApiError('Não foi possível remover o PDF assinado.', 503)
      const { error: auditError } = await actor.supabase.from('document_signing_events').insert({
        process_id: signatureId,
        actor_id: actor.actorId,
        event_type: 'finalized',
        event_data: { action: 'signed_file_deleted', final_sha256: process.final_sha256, history_preserved: true },
        ip_address: getClientAddress(request),
        user_agent: request.headers.get('user-agent')?.slice(0, 500) || null,
      })
      if (auditError) throw auditError
      return NextResponse.json({ ok: true, signed_file_deleted: true })
    }

    const { data: cancelled, error } = await actor.supabase.rpc('cancel_document_signing_process', { p_process_id: signatureId, p_actor_id: actor.actorId, p_ip_address: getClientAddress(request), p_user_agent: request.headers.get('user-agent')?.slice(0, 500) || null })
    if (error) throw error
    if (!cancelled) return NextResponse.json({ error: 'Este processo não pode ser cancelado.' }, { status: 409 })
    return NextResponse.json({ ok: true })
  } catch (error) { return fail(error) }
}
