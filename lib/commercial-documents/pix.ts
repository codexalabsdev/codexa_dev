const tlv = (tag: string, value: string) => `${tag}${String(value.length).padStart(2, '0')}${value}`

function ascii(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase()
}

export function isValidPixKey(value: string) {
  const key = value.trim()
  if (!key || key.length > 77) return false
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key)) return key.length <= 77
  if (/^\+?[\d().\s-]{10,25}$/.test(key) && key.replace(/\D/g, '').length >= 10 && key.replace(/\D/g, '').length <= 15) return true
  if (/^[\d.\/-]{11,18}$/.test(key) && [11, 14].includes(key.replace(/\D/g, '').length)) return true
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)
}

export function buildPixPayload({ key, merchant, city, amountCents, transactionId }: {
  key: string
  merchant: string
  city: string
  amountCents: number
  transactionId: string
}) {
  if (!isValidPixKey(key)) throw new Error('Chave Pix inválida.')
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error('O valor para gerar o Pix deve ser maior que zero.')
  const merchantName = ascii(merchant).slice(0, 25)
  const merchantCity = ascii(city).slice(0, 15)
  if (!merchantName || !merchantCity) throw new Error('Informe o nome do recebedor e a cidade nas configurações do emissor.')
  const account = tlv('00', 'BR.GOV.BCB.PIX') + tlv('01', key.trim())
  const additionalData = tlv('05', ascii(transactionId).replace(/[^A-Z0-9]/g, '').slice(0, 25) || '***')
  const payload = [
    tlv('00', '01'),
    tlv('01', '12'),
    tlv('26', account),
    tlv('52', '0000'),
    tlv('53', '986'),
    tlv('54', (amountCents / 100).toFixed(2)),
    tlv('58', 'BR'),
    tlv('59', merchantName),
    tlv('60', merchantCity),
    tlv('62', additionalData),
  ].join('') + '6304'
  let crc = 0xffff
  for (const char of payload) {
    crc ^= char.charCodeAt(0) << 8
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1
    crc &= 0xffff
  }
  return `${payload}${crc.toString(16).toUpperCase().padStart(4, '0')}`
}
