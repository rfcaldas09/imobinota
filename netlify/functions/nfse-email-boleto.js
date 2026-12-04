// Netlify Function — envia (ou reenvia) o email da NFS-e com PDF + boleto opcional
//
// POST { userId, emissaoId, boletoPdfBase64?, boletoFilename? }
// → 200 { ok: true }

const { buildNfsePdf, extrairCamposPdf } = require('./nfse-pdf-lib')
const { checkParentAuth } = require('./_parent-auth')

exports.handler = async (event) => {
  try {
    return await handle(event)
  } catch (err) {
    console.error('[nfse-email-boleto]', err?.message)
    return { statusCode: 500, body: JSON.stringify({ error: err?.message }) }
  }
}

async function handle(event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Método não permitido' }) }
  }

  const SUPABASE_URL = process.env.SUPABASE_URL
  const SERVICE_KEY  = process.env.SUPABASE_SERVICE_KEY
  if (!SUPABASE_URL || !SERVICE_KEY) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Supabase não configurado' }) }
  }

  let body
  try { body = JSON.parse(event.body || '{}') } catch {
    return { statusCode: 400, body: JSON.stringify({ error: 'Body inválido' }) }
  }

  const { userId, emissaoId, boletoPdfBase64, boletoFilename, pixBrCode, homologacao = false } = body
  if (!userId || !emissaoId) {
    return { statusCode: 400, body: JSON.stringify({ error: 'userId e emissaoId são obrigatórios' }) }
  }

  const authError = await checkParentAuth(event, userId)
  if (authError) return authError

  // ── 1. Busca emissão ─────────────────────────────────────────
  const emRes = await sbFetch(SUPABASE_URL, SERVICE_KEY,
    `nfse_emissoes?id=eq.${emissaoId}&user_id=eq.${userId}&select=*`)
  const emArr = await emRes.json()
  const em = Array.isArray(emArr) ? emArr[0] : null
  if (!em) return { statusCode: 404, body: JSON.stringify({ error: 'Emissão não encontrada' }) }

  // ── 2. Busca perfil ───────────────────────────────────────────
  const profRes = await sbFetch(SUPABASE_URL, SERVICE_KEY, `profiles?id=eq.${userId}&select=*`)
  const profArr = await profRes.json()
  const p = Array.isArray(profArr) ? (profArr[0] || {}) : {}

  // ── 3. Monta cobData (igual nfse-pdf.js) ─────────────────────
  let cobData = {
    tenant:          em.tomador_nome || '',
    totalValue:      em.valor_servico || '0',
    mesRef:          em.competencia  || '',
    cpf:             '',
    email:           '',
    property:        '',
  }
  if (em.cobranca_id) {
    const cobRes = await sbFetch(SUPABASE_URL, SERVICE_KEY,
      `cobrancas?id=eq.${em.cobranca_id}&select=contratos(imovel),inquilinos(nome,cpf,email)`)
    if (cobRes.ok) {
      const cobArr = await cobRes.json()
      const inq = Array.isArray(cobArr) ? cobArr[0]?.inquilinos : null
      const ctr = Array.isArray(cobArr) ? cobArr[0]?.contratos  : null
      if (inq) { cobData.tenant = inq.nome || cobData.tenant; cobData.cpf = inq.cpf || ''; cobData.email = inq.email || '' }
      if (ctr) { cobData.property = ctr.imovel || '' }
    }
  }
  // Overlay com dados do cob_data_json — mantém paridade com nfse-pdf.js
  if (em.cob_data_json) {
    try {
      const cd = typeof em.cob_data_json === 'string' ? JSON.parse(em.cob_data_json) : em.cob_data_json
      if (!cobData.cpf   && cd.cpf)   cobData.cpf       = cd.cpf
      if (!cobData.email && cd.email) cobData.email      = cd.email
      if (cd.tomadorEnd)              cobData.tomadorEnd = cd.tomadorEnd
      if (cd.ibsCbs)                  cobData.ibsCbs     = cd.ibsCbs
      if (cd.retencoes)               cobData.retencoes  = cd.retencoes
    } catch (_) {}
  }
  if (em.discriminacao_servico) cobData.discriminacao = em.discriminacao_servico
  if (em.vencimento_boleto)    cobData.vencimento    = em.vencimento_boleto

  // ── 4. Gera PDF da NFS-e ─────────────────────────────────────
  const fields = extrairCamposPdf(em.xml_nfse || '', cobData, p)
  if (em.numero_nfse)     fields.numero = em.numero_nfse
  else if (em.numero_dps) fields.numero = String(em.numero_dps)
  // Para NFS-e Nacional: sobrescreve chave com o valor do banco (50 dígitos)
  // Para AtendeNet/Focus: em.chave_acesso = 'FOCUS:{ref}' — NÃO sobrescreve;
  //   a chave real já foi extraída do XML via cod_verificador_autenticidade
  const isFocusRef = em.chave_acesso && String(em.chave_acesso).startsWith('FOCUS:')
  if (em.chave_acesso && !isFocusRef) {
    fields.chave = em.chave_acesso
    fields.certificacao = em.chave_acesso.slice(0, 9).toUpperCase()
  }
  if (em.created_at) fields.dhEmi = em.created_at

  const nfsePdfBuffer  = await buildNfsePdf(fields)
  const nfsePdfBase64  = nfsePdfBuffer.toString('base64')
  const nfsePdfFilename = `NFS-e_${em.numero_nfse || em.id}_${(em.competencia || '').replace('-', '_')}.pdf`

  // ── 5. Envia email ────────────────────────────────────────────
  await enviarEmail({
    p, cobData, homologacao,
    nfsePdfBase64, nfsePdfFilename,
    xmlNfse:         em.xml_nfse     || null,
    boletoPdfBase64: boletoPdfBase64 || null,
    boletoFilename:  boletoFilename  || null,
    pixBrCode:       pixBrCode       || null,
    numeroNfse: em.numero_nfse || em.numero_dps || '',
    // Dados do portal municipal (AtendeNet) — presentes apenas para municípios com sistema próprio
    linkNfse:        fields.linkNfse  || null,
    codVerificador:  (fields.linkNfse && fields.chave) ? fields.chave : null,
  })

  return { statusCode: 200, body: JSON.stringify({ ok: true }) }
}

async function enviarEmail({ p, cobData, homologacao, nfsePdfBase64, nfsePdfFilename, xmlNfse, boletoPdfBase64, boletoFilename, pixBrCode, numeroNfse, linkNfse, codVerificador }) {
  const fromName = p.from_name || 'NotaFacil'
  const replyTo  = p.reply_to  || ''
  const subject  = p.email_subject || 'NFS-e {{mes}}/{{ano}}'
  const bodyTpl  = p.email_body    || 'Olá, {{cliente}}!\n\nSegue em anexo a nota fiscal de serviço referente à competência {{mes}}/{{ano}}.\n\nAtenciosamente,\n{{empresa}}'

  const [ano, mesNum] = String(cobData.mesRef || '').split('-')
  const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
  const mesNome = meses[parseInt(mesNum || '1', 10) - 1] || mesNum || ''

  // Formata vencimento YYYY-MM-DD → DD/MM/YYYY
  const fmtDate = d => {
    if (!d) return ''
    const [y, m, day] = String(d).slice(0, 10).split('-')
    return `${day}/${m}/${y}`
  }
  const vencimentoFmt = fmtDate(cobData.vencimento)

  const vars = {
    '{{cliente}}':    cobData.tenant   || '',
    '{{inquilino}}':  cobData.tenant   || '',
    '{{mes}}':        mesNome,
    '{{ano}}':        ano              || '',
    '{{imovel}}':     cobData.property || '',
    '{{valor}}':      'R$ ' + (parseFloat(cobData.totalValue || 0).toFixed(2)).replace('.', ',') + (vencimentoFmt ? `\n📅 Vencimento: ${vencimentoFmt}` : ''),
    '{{empresa}}':    p.company_name   || fromName,
    '{{vencimento}}': vencimentoFmt,
    '{{link_boleto}}': '',
    '{{nfse_numero}}': String(numeroNfse || ''),
    '{{pix_codigo}}':  pixBrCode || '',
  }
  const applyVars = tpl => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(k, v), tpl)
  const subjectFinal = applyVars(subject)
  const bodyFinal    = applyVars(bodyTpl)

  // Bloco HTML extra com chave PIX (inserido após o corpo se houver pixBrCode)
  const valorFmt = 'R$ ' + (parseFloat(cobData.totalValue || 0).toFixed(2)).replace('.', ',')
  const pixHtmlBlock = pixBrCode
    ? `<div style="margin-top:20px;padding:16px;background:#f0f4ff;border:1px solid #c7d2fe;border-radius:8px;font-family:sans-serif">
        <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#3730a3">💸 Pagamento via PIX</p>
        <table style="margin:0 0 10px;font-size:12px;color:#4b5563;border-collapse:collapse">
          <tr><td style="padding:2px 12px 2px 0;font-weight:600">Valor:</td><td>${valorFmt}</td></tr>
          ${vencimentoFmt ? `<tr><td style="padding:2px 12px 2px 0;font-weight:600">Vencimento:</td><td>${vencimentoFmt}</td></tr>` : ''}
        </table>
        <p style="margin:0 0 6px;font-size:12px;color:#4b5563">Use a chave PIX abaixo para realizar o pagamento pelo seu aplicativo de banco:</p>
        <div style="background:#fff;border:1px solid #e0e7ff;border-radius:6px;padding:10px;word-break:break-all;font-family:monospace;font-size:12px;color:#1e1b4b;user-select:all">
          ${pixBrCode}
        </div>
      </div>`
    : ''

  // Bloco HTML para notas do portal municipal (AtendeNet e similares)
  // Orienta o tomador a consultar no portal da prefeitura, não no portal nacional
  const municipalHtmlBlock = linkNfse
    ? `<div style="margin-top:20px;padding:16px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;font-family:sans-serif">
        <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#166534">🔍 Consulta da NFS-e</p>
        <p style="margin:0 0 10px;font-size:12px;color:#374151">Esta nota fiscal é emitida pelo sistema da prefeitura. Para consultá-la, acesse o portal do município (não o Portal Nacional de NFS-e):</p>
        ${codVerificador ? `<p style="margin:0 0 6px;font-size:12px;color:#374151;font-weight:600">Código verificador / Chave de acesso:</p>
        <div style="background:#fff;border:1px solid #d1fae5;border-radius:6px;padding:10px;word-break:break-all;font-family:monospace;font-size:11px;color:#166534;margin-bottom:10px">
          ${codVerificador}
        </div>` : ''}
        <a href="${linkNfse}" style="display:inline-block;padding:8px 14px;background:#16a34a;color:#fff;border-radius:6px;text-decoration:none;font-size:12px;font-weight:600">Consultar NFS-e no portal da prefeitura →</a>
      </div>`
    : ''

  const bodyHtml     = bodyFinal.replace(/\n/g, '<br>') + pixHtmlBlock + municipalHtmlBlock
  const bodyFinalTxt = [
    bodyFinal,
    pixBrCode ? `\n\nPagamento via PIX\nValor: ${valorFmt}${vencimentoFmt ? `\nVencimento: ${vencimentoFmt}` : ''}\nChave PIX:\n${pixBrCode}` : '',
    linkNfse  ? `\n\nConsulta da NFS-e (portal da prefeitura):\n${codVerificador ? `Código verificador: ${codVerificador}\n` : ''}Link: ${linkNfse}` : '',
  ].join('')

  const rawEmail = homologacao ? (replyTo || cobData.email || '') : (cobData.email || '')
  const toAddrs  = rawEmail.split(';').map(e => e.trim()).filter(Boolean)
  if (!toAddrs.length) {
    console.warn('[nfse-email-boleto] sem destinatário, pulando envio')
    return
  }

  const attachments = [{ filename: nfsePdfFilename, content: nfsePdfBase64 }]
  if (xmlNfse) {
    attachments.push({ filename: nfsePdfFilename.replace('.pdf', '.xml'), content: Buffer.from(xmlNfse, 'utf8').toString('base64') })
  }
  if (boletoPdfBase64 && boletoFilename) {
    attachments.push({ filename: boletoFilename, content: boletoPdfBase64 })
  }

  const provider = p.email_provider || 'resend'

  if (provider === 'resend') {
    const apiKey   = process.env.RESEND_API_KEY
    const fromAddr = process.env.RESEND_FROM_EMAIL
    if (!apiKey || !fromAddr) throw new Error('RESEND_API_KEY ou RESEND_FROM_EMAIL não configurados')

    const payload = {
      from:        `${fromName} <${fromAddr}>`,
      to:          toAddrs,
      subject:     subjectFinal,
      html:        `<div style="font-family:sans-serif;max-width:600px">${bodyHtml}</div>`,
      text:        bodyFinalTxt,
      attachments,
      ...(replyTo && !homologacao ? { reply_to: replyTo, cc: [replyTo] } : {}),
    }
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(`Resend error: ${data.message || res.status}`)

  } else {
    // SMTP via nodemailer
    const nodemailer = require('nodemailer')
    const transporter = nodemailer.createTransport({
      host:   p.smtp_host,
      port:   Number(p.smtp_port) || 587,
      secure: p.smtp_encryption === 'ssl',
      auth:   { user: p.smtp_user, pass: p.smtp_pass },
      ...(p.smtp_encryption === 'none' ? { tls: { rejectUnauthorized: false } } : {}),
    })
    // Convert base64 attachments to Buffer for nodemailer
    const nmAttachments = attachments.map(a => ({
      filename: a.filename,
      content:  Buffer.from(a.content, 'base64'),
    }))
    await transporter.sendMail({
      from:        `${fromName} <${p.from_email || p.smtp_user}>`,
      to:          toAddrs.join(', '),
      ...(replyTo && !homologacao ? { replyTo, cc: replyTo } : {}),
      subject:     subjectFinal,
      html:        `<div style="font-family:sans-serif;max-width:600px">${bodyHtml}</div>`,
      text:        bodyFinalTxt,
      attachments: nmAttachments,
    })
  }
}

// ── Supabase helper ───────────────────────────────────────────────
function sbFetch(url, key, path, method = 'GET', body) {
  return fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: {
      'apikey':        key,
      'Authorization': `Bearer ${key}`,
      'Content-Type':  'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}
