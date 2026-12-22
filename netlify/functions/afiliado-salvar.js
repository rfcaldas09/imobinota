// Netlify Function — cria / edita / consulta um afiliado (cliente) da contabilidade
//
// Quem chama: usuário logado com profiles.is_contabilidade = true (JWT obrigatório).
//
// Modos (body.mode):
//   'get'    { afiliadoId }                      → { ok, email }  (e-mail de login do afiliado)
//   'create' { email, password, profile, cert }  → cria auth user + profile vinculado ao caller
//   'update' { afiliadoId, email?, password?, profile, cert? }
//
// Regras de segurança:
//   - parent_user_id é SEMPRE o id do caller (nunca vem do body)
//   - update/get só funcionam se profiles[afiliadoId].parent_user_id === caller
//   - só colunas da whitelist PROFILE_COLS são gravadas (is_contabilidade, plano, etc. ficam de fora)
//   - A1: o arquivo .pfx é validado (senha correta), gravado em bucket privado e a senha
//     é criptografada com NFSE_CERT_KEY (mesmo esquema de cert-salvar-senha.js)

const crypto = require('crypto')
const forge  = require('node-forge')

const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_KEY
const CERT_KEY     = process.env.NFSE_CERT_KEY // 32-char hex → AES-128

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json',
}

// Colunas de profiles que a contabilidade pode definir para o afiliado
const PROFILE_COLS = new Set([
  'company_name', 'cnpj', 'inscricao_municipal', 'telefone', 'email_contato',
  'regime_tributario', 'aliquota_iss', 'aliquota_simples',
  'ret_irrf', 'ret_csll', 'ret_cofins', 'ret_pis', 'ret_inss',
  'nfse_municipio_ibge', 'nfse_municipio_nome', 'nfse_codigo_servico', 'nfse_desc_servico', 'nfse_ctribmun', 'nfse_cod_servico_pref',
  'nfse_serie', 'nfse_logradouro', 'nfse_numero_end', 'nfse_bairro', 'nfse_cep',
  'nfse_ultimo_numero',
  'nfse_nbs', 'nfse_cst', 'nfse_cindop', 'nfse_cclasstrib',
  'aliquota_cbs', 'aliquota_ibs', 'aliquota_ibs_uf', 'aliquota_ibs_mun',
  'aliquota_pis_proprio', 'aliquota_cofins_proprio',
])

const json = (statusCode, obj) => ({ statusCode, headers: CORS, body: JSON.stringify(obj) })

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' }
  if (event.httpMethod !== 'POST')    return json(405, { error: 'Método não permitido' })
  try {
    return await handle(event)
  } catch (err) {
    if (err?.userFacing) return json(400, { error: err.message })
    console.error('[afiliado-salvar] EXCEÇÃO:', err?.message, err?.stack)
    return json(500, { error: `Erro interno: ${err?.message}` })
  }
}

// Erro de entrada do usuário (vira HTTP 400 em vez de 500)
function userErr(msg) { const e = new Error(msg); e.userFacing = true; return e }

async function handle(event) {
  if (!SUPABASE_URL || !SERVICE_KEY) return json(500, { error: 'Supabase não configurado no servidor' })

  // ── Autentica o caller ──────────────────────────────────────────
  const jwt = (event.headers.authorization || event.headers.Authorization || '').replace(/^Bearer\s+/i, '').trim()
  if (!jwt) return json(401, { error: 'Token não informado' })
  const meRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${jwt}`, apikey: SERVICE_KEY } })
  if (!meRes.ok) return json(401, { error: 'Token inválido' })
  const callerId = (await meRes.json())?.id
  if (!callerId) return json(401, { error: 'Usuário não encontrado' })

  // Caller precisa ser contabilidade
  const callerProf = await restGet(`profiles?id=eq.${callerId}&select=is_contabilidade`)
  if (!callerProf?.[0]?.is_contabilidade) {
    return json(403, { error: 'Apenas contas de contabilidade podem gerenciar afiliados.' })
  }

  let body
  try { body = JSON.parse(event.body || '{}') } catch { return json(400, { error: 'JSON inválido' }) }
  const { mode } = body

  if (mode === 'get')    return await modoGet(callerId, body)
  if (mode === 'create') return await modoCreate(callerId, body)
  if (mode === 'update') return await modoUpdate(callerId, body)
  if (mode === 'remove-cert') return await modoRemoverCert(callerId, body)
  return json(400, { error: 'mode inválido (get | create | update | remove-cert)' })
}

// ── remove-cert: apaga o A1 e a senha do afiliado (deixa em branco) ─
async function modoRemoverCert(callerId, { afiliadoId }) {
  const deny = await assertIsParent(callerId, afiliadoId)
  if (deny) return deny

  const cur  = await restGet(`profiles?id=eq.${afiliadoId}&select=nfse_cert_path`)
  const path = cur?.[0]?.nfse_cert_path

  const r = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${afiliadoId}`, {
    method: 'PATCH', headers: { ...adminHeaders(), Prefer: 'return=minimal' },
    body: JSON.stringify({ nfse_cert_path: null, nfse_cert_password_enc: null }),
  })
  if (!r.ok) return json(500, { error: `Erro ao remover certificado: ${await r.text()}` })

  // Apaga o arquivo do Storage (best-effort: o perfil já está limpo)
  if (path) {
    await fetch(`${SUPABASE_URL}/storage/v1/object/certificados-nfse/${path}`, {
      method: 'DELETE', headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    }).catch(() => {})
  }
  return json(200, { ok: true })
}

// ── get: e-mail de login do afiliado ──────────────────────────────
async function modoGet(callerId, { afiliadoId }) {
  const deny = await assertIsParent(callerId, afiliadoId)
  if (deny) return deny
  const u = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${afiliadoId}`, { headers: adminHeaders() })
  if (!u.ok) return json(404, { error: 'Usuário do afiliado não encontrado' })
  const user = await u.json()
  return json(200, { ok: true, email: user.email || '' })
}

// ── create ────────────────────────────────────────────────────────
async function modoCreate(callerId, { email, password, profile, cert }) {
  email = String(email || '').trim().toLowerCase()
  if (!/^\S+@\S+\.\S+$/.test(email)) return json(400, { error: 'E-mail inválido' })
  if (!password || String(password).length < 8) return json(400, { error: 'A senha deve ter ao menos 8 caracteres' })

  const profErr = validarProfile(profile)
  if (profErr) return json(400, { error: profErr })

  // Valida o A1 ANTES de criar o usuário (evita deixar usuário órfão)
  let certInfo = null, pfxBuf = null
  if (cert?.base64) {
    ;({ pfxBuf, certInfo } = lerCert(cert))
  }

  // 1. Cria o usuário de autenticação (e-mail já confirmado — a contabilidade responde pelo cadastro)
  const cr = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST', headers: adminHeaders(),
    body: JSON.stringify({ email, password, email_confirm: true }),
  })
  const crBody = await cr.json().catch(() => ({}))
  if (!cr.ok) {
    const code = crBody?.error_code || crBody?.code
    if (code === 'email_exists' || /already|registered|exists/i.test(crBody?.msg || crBody?.message || '')) {
      return json(409, { error: 'Já existe uma conta com este e-mail. Use outro e-mail para o afiliado.' })
    }
    return json(400, { error: crBody?.msg || crBody?.message || 'Erro ao criar usuário' })
  }
  const afiliadoId = crBody.id
  if (!afiliadoId) return json(500, { error: 'Usuário criado sem id' })

  // 2. Grava o profile (upsert — pode já existir por trigger de signup)
  const row = { id: afiliadoId, parent_user_id: callerId, is_contabilidade: false, ...(await completarMunicipioNome(pickProfile(profile))) }
  if (row.nfse_ultimo_numero == null) row.nfse_ultimo_numero = 0
  if (!row.nfse_serie) row.nfse_serie = 'NFSE'
  const up = await fetch(`${SUPABASE_URL}/rest/v1/profiles?on_conflict=id`, {
    method: 'POST',
    headers: { ...adminHeaders(), Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(row),
  })
  if (!up.ok) {
    const t = await up.text()
    // Rollback do usuário para não deixar conta sem perfil
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${afiliadoId}`, { method: 'DELETE', headers: adminHeaders() }).catch(() => {})
    return json(500, { error: `Erro ao gravar perfil: ${t}` })
  }

  // 3. Certificado A1 (opcional na criação)
  let certResult = null
  if (pfxBuf) certResult = await salvarCert(afiliadoId, cert, pfxBuf, certInfo, profile?.cnpj)

  return json(200, { ok: true, afiliadoId, email, cert: certResult })
}

// ── update ────────────────────────────────────────────────────────
async function modoUpdate(callerId, { afiliadoId, email, password, profile, cert }) {
  const deny = await assertIsParent(callerId, afiliadoId)
  if (deny) return deny

  const profErr = validarProfile(profile, true)
  if (profErr) return json(400, { error: profErr })

  // Credenciais (opcionais)
  const authPatch = {}
  if (email) {
    const e = String(email).trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(e)) return json(400, { error: 'E-mail inválido' })
    authPatch.email = e
    authPatch.email_confirm = true
  }
  if (password) {
    if (String(password).length < 8) return json(400, { error: 'A senha deve ter ao menos 8 caracteres' })
    authPatch.password = String(password)
  }

  // Valida A1 antes de gravar qualquer coisa
  let certInfo = null, pfxBuf = null
  if (cert?.base64) {
    ;({ pfxBuf, certInfo } = lerCert(cert))
  } else if (cert?.password) {
    // Só trocou a senha: valida contra o .pfx já armazenado
    const cur = await restGet(`profiles?id=eq.${afiliadoId}&select=nfse_cert_path`)
    const path = cur?.[0]?.nfse_cert_path
    if (!path) return json(400, { error: 'Este afiliado ainda não tem certificado. Envie o arquivo .pfx.' })
    const dl = await fetch(`${SUPABASE_URL}/storage/v1/object/certificados-nfse/${path}`, { headers: { Authorization: `Bearer ${SERVICE_KEY}` } })
    if (!dl.ok) return json(500, { error: 'Não foi possível ler o certificado armazenado' })
    const stored = Buffer.from(await dl.arrayBuffer())
    certInfo = parsePfxInfo(stored, cert.password)
    cert = { ...cert, existingPath: path }
  }

  const patch = await completarMunicipioNome(pickProfile(profile))

  // Não deixa recuar a numeração para um número já usado
  if (patch.nfse_ultimo_numero != null) {
    const mx = await restGet(`nfse_emissoes?user_id=eq.${afiliadoId}&numero_dps=not.is.null&select=numero_dps&order=numero_dps.desc&limit=1`)
    const maxUsado = mx?.[0]?.numero_dps ?? 0
    if (Number(patch.nfse_ultimo_numero) < Number(maxUsado)) {
      return json(400, { error: `Número inicial inválido: o DPS ${maxUsado} já foi emitido. Use ${Number(maxUsado) + 1} ou maior.` })
    }
  }

  if (Object.keys(authPatch).length) {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${afiliadoId}`, {
      method: 'PUT', headers: adminHeaders(), body: JSON.stringify(authPatch),
    })
    if (!r.ok) {
      const b = await r.json().catch(() => ({}))
      const code = b?.error_code || b?.code
      if (code === 'email_exists') return json(409, { error: 'Já existe uma conta com este e-mail.' })
      return json(400, { error: b?.msg || b?.message || 'Erro ao atualizar credenciais' })
    }
  }

  if (Object.keys(patch).length) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${afiliadoId}`, {
      method: 'PATCH', headers: { ...adminHeaders(), Prefer: 'return=minimal' }, body: JSON.stringify(patch),
    })
    if (!r.ok) return json(500, { error: `Erro ao atualizar perfil: ${await r.text()}` })
  }

  let certResult = null
  if (pfxBuf || cert?.existingPath) {
    certResult = await salvarCert(afiliadoId, cert, pfxBuf, certInfo, profile?.cnpj)
  }

  return json(200, { ok: true, afiliadoId, cert: certResult })
}

// ── Helpers ───────────────────────────────────────────────────────
function adminHeaders() {
  return { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' }
}

async function restGet(path) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: adminHeaders() })
  if (!r.ok) return null
  return r.json()
}

async function assertIsParent(callerId, afiliadoId) {
  if (!afiliadoId) return json(400, { error: 'afiliadoId obrigatório' })
  const rows = await restGet(`profiles?id=eq.${encodeURIComponent(afiliadoId)}&select=parent_user_id`)
  if (!rows?.[0] || rows[0].parent_user_id !== callerId) {
    return json(403, { error: 'Não autorizado: este afiliado não pertence à sua conta.' })
  }
  return null
}

function pickProfile(profile) {
  const out = {}
  for (const [k, v] of Object.entries(profile || {})) {
    if (PROFILE_COLS.has(k)) out[k] = v === '' ? null : v
  }
  return out
}

// Garante nfse_municipio_nome quando há IBGE (município fora da lista chega só com o código).
// O PDF da NFS-e usa esse nome; vazio gerava cabeçalho errado.
async function completarMunicipioNome(out) {
  const ibge = String(out.nfse_municipio_ibge || '')
  if (!/^\d{7}$/.test(ibge) || out.nfse_municipio_nome) return out
  try {
    const r = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/municipios/${ibge}`)
    if (!r.ok) return out
    const d = await r.json()
    const uf = d?.microrregiao?.mesorregiao?.UF?.sigla || d?.['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla || ''
    if (d?.nome) out.nfse_municipio_nome = uf ? `${d.nome} — ${uf}` : d.nome
  } catch (e) {
    console.warn('[afiliado-salvar] lookup município IBGE falhou:', e?.message)
  }
  return out
}

function validarProfile(profile, isUpdate = false) {
  if (!profile || typeof profile !== 'object') return isUpdate ? null : 'Dados da empresa não informados'
  if (!isUpdate || 'cnpj' in profile) {
    const d = String(profile.cnpj || '').replace(/\D/g, '')
    if (d.length !== 11 && d.length !== 14) return 'CNPJ/CPF inválido'
  }
  if (!isUpdate && !String(profile.company_name || '').trim()) return 'Razão social obrigatória'
  return null
}

// Decodifica base64 do .pfx e valida senha; devolve buffer + info
function lerCert(cert) {
  if (!cert.password) throw userErr('Informe a senha do certificado')
  const pfxBuf = Buffer.from(cert.base64, 'base64')
  if (pfxBuf.length < 200 || pfxBuf.length > 200 * 1024) throw userErr('Arquivo de certificado inválido')
  const certInfo = parsePfxInfo(pfxBuf, cert.password)
  return { pfxBuf, certInfo }
}

// Lê o .pfx (mesma estratégia tolerante de nfse-emitir.js: MAC SHA-256 → bypass) e extrai validade/CNPJ
function parsePfxInfo(pfxBuffer, password) {
  const origFromDer = forge.asn1.fromDer
  forge.asn1.fromDer = function (bytes, opts) {
    if (opts === undefined || opts === true || opts === false) opts = { strict: false, parseAllBytes: false }
    else if (typeof opts === 'object' && opts !== null) opts = { ...opts, parseAllBytes: false }
    return origFromDer.call(this, bytes, opts)
  }
  try {
    const pfxAsn = forge.asn1.fromDer(forge.util.createBuffer(pfxBuffer.toString('binary')))
    let pfx
    try {
      pfx = forge.pkcs12.pkcs12FromAsn1(pfxAsn, true, password)
    } catch (e) {
      if (!e.message?.includes('MAC could not be verified')) throw e
      if (pfxAsn.value.length > 2) pfxAsn.value.splice(2)
      pfx = forge.pkcs12.pkcs12FromAsn1(pfxAsn, true, password)
    }
    const certBags = pfx.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []
    const keyBags  = pfx.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []
    if (!certBags.length) throw new Error('Nenhum certificado encontrado no .pfx')
    if (!keyBags.length || !keyBags[0].key) throw new Error('Senha do certificado incorreta')
    const c = certBags[0].cert
    const cn = c.subject.getField('CN')?.value || ''
    const m  = cn.match(/(\d{14})/) || cn.match(/(\d{11})/)
    return {
      titular:  cn,
      doc:      m ? m[1] : null,                    // CNPJ (14) ou CPF (11) lido do CN
      validade: c.validity.notAfter.toISOString(),
    }
  } catch (e) {
    throw userErr(`Certificado .pfx inválido ou senha incorreta. Detalhe: ${e.message}`)
  } finally {
    forge.asn1.fromDer = origFromDer
  }
}

// Grava .pfx no bucket privado + senha criptografada no profile
async function salvarCert(afiliadoId, cert, pfxBuf, certInfo, cnpjInformado) {
  if (!CERT_KEY) throw new Error('NFSE_CERT_KEY não configurada no servidor')

  // Criptografia da senha — mesmo formato de cert-salvar-senha.js (iv hex + ct hex)
  const iv = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv('aes-128-cbc', Buffer.from(CERT_KEY, 'hex'), iv)
  const enc = iv.toString('hex') + Buffer.concat([cipher.update(cert.password, 'utf8'), cipher.final()]).toString('hex')

  let path = cert.existingPath
  if (pfxBuf) {
    const safeName = String(cert.filename || 'certificado.pfx')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_')
    path = `${afiliadoId}/${Date.now()}_${safeName}`
    const up = await fetch(`${SUPABASE_URL}/storage/v1/object/certificados-nfse/${path}`, {
      method: 'POST',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/x-pkcs12', 'x-upsert': 'true' },
      body: pfxBuf,
    })
    if (!up.ok) throw new Error(`Erro ao salvar certificado no Storage: ${await up.text()}`)
  }

  const r = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${afiliadoId}`, {
    method: 'PATCH', headers: { ...adminHeaders(), Prefer: 'return=minimal' },
    body: JSON.stringify({ nfse_cert_path: path, nfse_cert_password_enc: enc }),
  })
  if (!r.ok) throw new Error(`Erro ao gravar certificado no perfil: ${await r.text()}`)

  // Informa se o titular do A1 é de outra raiz de CNPJ → emissão exige procuração eletrônica
  const docEmp = String(cnpjInformado || '').replace(/\D/g, '')
  let exigeProcuracao = null
  if (certInfo?.doc && docEmp) {
    exigeProcuracao = certInfo.doc.length === 14 && docEmp.length === 14
      ? certInfo.doc.slice(0, 8) !== docEmp.slice(0, 8)
      : certInfo.doc !== docEmp
  }
  return { path, titular: certInfo?.titular, doc: certInfo?.doc, validade: certInfo?.validade, exigeProcuracao }
}
