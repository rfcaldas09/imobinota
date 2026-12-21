'use strict'

// ─────────────────────────────────────────────────────────────────────────────
// SIMULADOR NFS-e 2027 (IBS/CBS) — função ISOLADA, restrita a usuários liberados.
//
// Gera um PDF de SIMULAÇÃO (sem valor fiscal) com as regras de 2027, SEM chamar
// o SEFIN, SEM gravar nada no banco e SEM consumir numeração DPS.
//
// Não altera nem depende de estado das rotinas de emissão/PDF existentes: só
// REUTILIZA (somente leitura) o desenhista de PDF `buildNfsePdf` de nfse-pdf-lib.js.
//
// Regras simuladas (fontes: LC 214/2025, Res. Senado 61/2026, NT SE/CGNFS-e 009 v1.01):
//   • PIS/Cofins extintos em 2027 (não entram em base nem em retenção)
//   • Base IBS/CBS (vBC) = vServ − descontos − vISSQN        (NT 009: "de 2027 até 2032")
//   • CBS e IBS calculados "por fora" do preço: total cobrado = vServ + CBS + IBS
//   • ISS continua integral em 2027/2028 (alíquota informada pelo usuário)
//   • IBS 0,1% repartido 50/50 entre UF e município (premissa — conferir no leiaute)
// ─────────────────────────────────────────────────────────────────────────────

const PDFDocument = require('pdfkit/js/pdfkit.standalone.js')
const { buildNfsePdf } = require('./nfse-pdf-lib')
const { TABELA, reducaoPadrao, efetiva, calcular } = require('./_ibs-cbs-2027')

const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_KEY

// E-mails liberados (minúsculas). Pode ser sobrescrito por env SIMULADOR_NFSE_EMAILS (lista separada por vírgula).
const ALLOWED = (process.env.SIMULADOR_NFSE_EMAILS || 'financeiro@outplan.com.br,contato@soloimobiliaria.com.br,flores@cidadesimobiliaria.com.br')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean)

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json',
}
const json = (statusCode, obj) => ({ statusCode, headers: CORS, body: JSON.stringify(obj) })

const IBGE_UF = {
  '11':'RO','12':'AC','13':'AM','14':'RR','15':'PA','16':'AP','17':'TO',
  '21':'MA','22':'PI','23':'CE','24':'RN','25':'PB','26':'PE','27':'AL','28':'SE','29':'BA',
  '31':'MG','32':'ES','33':'RJ','35':'SP','41':'PR','42':'SC','43':'RS',
  '50':'MS','51':'MT','52':'GO','53':'DF',
}

const brl = c => 'R$ ' + (c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const num = c => c / 100

// ── PDF: reaproveita buildNfsePdf + carimbo diagonal "SIMULAÇÃO" (só nesta chamada) ──
async function pdfComCarimbo(fields, resumoCobranca) {
  const origEnd = PDFDocument.prototype.end
  PDFDocument.prototype.end = function (...args) {
    try {
      const w = this.page.width, h = this.page.height
      this.save()
      this.opacity(0.14)
      this.translate(w / 2, h / 2)
      this.rotate(-45)
      this.font('Helvetica-Bold').fontSize(96).fillColor('#b45309')
        .text('SIMULAÇÃO', -270, -48, { width: 540, align: 'center', lineBreak: false })
      this.restore()
    } catch (e) { console.warn('[nfse-simular-2027] carimbo falhou:', e.message) }
    // Quadro "resumo da cobrança" (só na simulação): o leiaute da NFS-e mostra o vServ como
    // "VALOR BRUTO DA NOTA"; aqui destacamos o que o cliente de fato paga (mensalidade/boleto).
    try {
      if (resumoCobranca) {
        const x = 28, bw = this.page.width - 56, y = 600, bh = 74
        this.save()
        this.opacity(1)
        this.rect(x, y, bw, bh).fillAndStroke('#fff7ed', '#b45309')
        this.fillColor('#7c2d12').font('Helvetica-Bold').fontSize(8)
          .text('RESUMO DA COBRANÇA — SIMULAÇÃO (não faz parte do leiaute da NFS-e)', x + 10, y + 8, { width: bw - 20, lineBreak: false })
        this.font('Helvetica').fontSize(8.5).fillColor('#333333')
          .text(resumoCobranca.linha, x + 10, y + 24, { width: bw - 20, lineBreak: false })
        this.font('Helvetica-Bold').fontSize(12).fillColor('#7c2d12')
          .text(resumoCobranca.total, x + 10, y + 44, { width: bw - 20, lineBreak: false })
        this.restore()
      }
    } catch (e) { console.warn('[nfse-simular-2027] resumo falhou:', e.message) }
    return origEnd.apply(this, args)
  }
  try {
    return await buildNfsePdf(fields)
  } finally {
    PDFDocument.prototype.end = origEnd
  }
}

async function handle(event) {
  if (!SUPABASE_URL || !SERVICE_KEY) return json(500, { error: 'Supabase não configurado no servidor' })

  // ── Autenticação + lista de liberados ─────────────────────────────
  const jwt = (event.headers.authorization || event.headers.Authorization || '').replace(/^Bearer\s+/i, '').trim()
  if (!jwt) return json(401, { error: 'Token não informado' })
  const meRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: `Bearer ${jwt}`, apikey: SERVICE_KEY } })
  if (!meRes.ok) return json(401, { error: 'Sessão expirada. Saia e entre novamente.' })
  const me = await meRes.json()
  if (!me?.id) return json(401, { error: 'Usuário não encontrado' })
  if (!ALLOWED.includes(String(me.email || '').toLowerCase())) {
    return json(403, { error: 'Recurso não disponível para esta conta.' })
  }

  let b
  try { b = JSON.parse(event.body || '{}') } catch { return json(400, { error: 'JSON inválido' }) }

  const competencia = String(b.competencia || '2027-01')
  if (!/^\d{4}-\d{2}$/.test(competencia) || competencia < '2027-01') {
    return json(400, { error: 'O simulador cobre competências a partir de 01/2027.' })
  }
  const valor = Number(b.valor)
  if (!(valor > 0)) return json(400, { error: 'Informe um valor maior que zero.' })
  // Padrão: valor informado = mensalidade TOTAL (já com IBS/CBS). 'servico' só se pedido explicitamente.
  const modo = b.modo === 'servico' ? 'servico' : 'total'
  const pct = (v, def) => {
    if (v === undefined || v === null || String(v).trim() === '') return def
    const n = Number(String(v).replace(',', '.'))
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : def
  }
  const aliqIss = pct(b.aliqIss, 0)
  const pIRRF = pct(b.pIRRF, 0), pCSLL = pct(b.pCSLL, 0), pINSS = pct(b.pINSS, 0)

  // ── Perfil do prestador (somente leitura) ─────────────────────────
  const pr = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${me.id}&select=*`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  })
  if (!pr.ok) return json(500, { error: `Erro ao carregar perfil (${pr.status})` })
  const p = (await pr.json())[0]
  if (!p) return json(404, { error: 'Perfil não encontrado' })

  // Redução IBS/CBS: ajuste informado > padrão da tabela oficial do cClassTrib (informado ou do perfil).
  // Aplicada sobre as alíquotas de referência → alíquotas EFETIVAS usadas no cálculo.
  const cClassTribUsado = String(b.cclasstrib || p.nfse_cclasstrib || '').trim()
  const padrao = reducaoPadrao(cClassTribUsado)
  const redIbs = pct(b.reducaoIbs, padrao.ri), redCbs = pct(b.reducaoCbs, padrao.rc)
  const aliqCbsRef = pct(b.aliqCbs, 10.4), aliqIbsRef = pct(b.aliqIbs, 0.1)
  const aliqCbs = efetiva(aliqCbsRef, redCbs), aliqIbs = efetiva(aliqIbsRef, redIbs)

  const r = calcular({ modo, valor, aliqIss, aliqCbs, aliqIbs, pIRRF, pCSLL, pINSS })

  // ── Campos do PDF ─────────────────────────────────────────────────
  const ibge = String(p.nfse_municipio_ibge || '')
  const uf = IBGE_UF[ibge.slice(0, 2)] || ''
  const munNome = String(p.nfse_municipio_nome || '').toUpperCase()
  const te = b.tomadorEnd || null
  const tomadorEnd = te && (te.logradouro || te.cep)
    ? [te.logradouro ? (te.numero ? `${te.logradouro}, ${te.numero}` : te.logradouro) : '', te.bairro || '',
       te.cep ? String(te.cep).replace(/^(\d{5})(\d{3})$/, '$1-$2') : ''].filter(Boolean).join(' — ')
    : ''
  const agora = new Date()
  const descServ = String(b.discriminacao || '').trim() || String(p.nfse_desc_servico || '').trim() || 'Serviço (simulação)'

  const fp = n => String(Math.round(n * 10000) / 10000).replace('.', ',')
  const memoria =
    `SIMULAÇÃO SEM VALOR FISCAL — regras de 2027 (competência ${competencia.slice(5)}/${competencia.slice(0, 4)}). ` +
    `Valor do serviço ${brl(r.vServC)}; ISS ${aliqIss.toFixed(2).replace('.', ',')}% = ${brl(r.issC)}; ` +
    `base IBS/CBS = serviço - ISS = ${brl(r.bcC)} (PIS/Cofins extintos). ` +
    (redIbs > 0 || redCbs > 0 ? `Redução CBS ${fp(redCbs)}% / IBS ${fp(redIbs)}% (cClassTrib ${cClassTribUsado || '—'}) sobre as alíquotas de referência (CBS ${fp(aliqCbsRef)}%, IBS ${fp(aliqIbsRef)}%). ` : '') +
    `CBS ${fp(aliqCbs)}% = ${brl(r.cbsC)}; IBS ${fp(aliqIbs)}% = ${brl(r.ibsC)}. ` +
    `VALOR TOTAL A COBRAR (serviço + IBS/CBS): ${brl(r.totalCobrarC)}.`

  const cod = String(b.codServicoLc116 || p.nfse_codigo_servico || '')
  const fields = {
    numero: 'SIMUL.', serie: 'SIM', chave: '', linkNfse: '',
    dhEmi: agora.toISOString(), dataGeracao: agora.toLocaleString('pt-BR'),
    certificacao: 'SIMULAÇÃO',
    municipioNome: 'SIMULAÇÃO — SEM VALOR FISCAL',

    prestadorNome: p.company_name || '', prestadorFantasia: p.nome_fantasia || p.company_name || '',
    prestadorCnpj: p.cnpj || '', prestadorInscMun: p.inscricao_municipal || '',
    prestadorEnd: p.nfse_logradouro || '', prestadorNumero: p.nfse_numero_end || '',
    prestadorCompl: p.nfse_complemento || '', prestadorBairro: p.nfse_bairro || '',
    prestadorMun: munNome, prestadorUF: uf, prestadorCEP: p.nfse_cep || '',
    prestadorEmail: p.from_email || p.email_contato || '', prestadorTel: p.telefone || '', prestadorPais: 'BRASIL',

    tomadorNome: b.tenant || '', tomadorCnpj: b.cpf || '', tomadorEnd,
    tomadorMun: te?.munNome ? String(te.munNome).toUpperCase() : '',
    tomadorUF: te?.codMun ? (IBGE_UF[String(te.codMun).slice(0, 2)] || '') : '',
    tomadorEmail: b.email || '', tomadorPais: 'BRASIL', tomadorNif: '',

    descServico: descServ,
    valorBruto: num(r.vServC), valorDeducoes: 0, descontoIncond: 0, descontoCond: 0,
    baseCalculo: num(r.vServC), aliquota: aliqIss, valorIss: num(r.issC),
    pis: 0, cofins: 0, inss: num(r.inssC), ir: num(r.irC), csll: num(r.csllC), outrasRetencoes: 0,
    valorTributos: num(r.issC + r.novosC),
    valorLiquido: num(r.vLiqC), valorAReceber: null, tpRetPisCofins: '',

    codigoNbs: String(b.nbs || p.nfse_nbs || '').replace(/\./g, ''),
    indicadorOp: String(b.cindop || p.nfse_cindop || ''),
    codigoCST: String(b.cst || p.nfse_cst || ''),
    codigoClassTrib: String(b.cclasstrib || p.nfse_cclasstrib || ''),
    ibsBase: num(r.bcC), cbs: num(r.cbsC), ibsEstadual: num(r.ibsUfC), ibsMunicipal: num(r.ibsMunC),
    totalIbsCbs: num(r.novosC),
    aliqCbs, aliqIbsUf: aliqIbs / 2, aliqIbsMun: aliqIbs / 2,

    atividade: String(b.atividade || (cod ? `Atividade: ${cod}` : '')),
    competencia, localRecolhimento: munNome && uf ? `${munNome}/${uf}` : munNome,
    localPrestacao: munNome, recolhimento: 'Sem Retenção',
    cnae: cod, simples: false, meEpp: false,
    observacoes: memoria,
    impresso: `SIMULAÇÃO — ${agora.toLocaleString('pt-BR')}`,
  }

  const pdf = await pdfComCarimbo(fields, {
    linha: `Valor do serviço (vServ da nota) ${brl(r.vServC)}  +  CBS ${brl(r.cbsC)}  +  IBS ${brl(r.ibsC)}  =  ${brl(r.totalCobrarC)}`,
    total: `MENSALIDADE TOTAL (valor do boleto): ${brl(r.totalCobrarC)}`,
  })

  return json(200, {
    ok: true,
    competencia,
    avisoTotal: r.avisoTotal,
    aliquotas: {
      cClassTrib: cClassTribUsado, redIbs, redCbs, cbsRef: aliqCbsRef, ibsRef: aliqIbsRef, cbsEfetiva: aliqCbs, ibsEfetiva: aliqIbs,
      padraoIbs: padrao.ri, padraoCbs: padrao.rc, naTabela: padrao.encontrado, tabela: TABELA.versao,
    },
    resumo: {
      valorServico: num(r.vServC), iss: num(r.issC), baseIbsCbs: num(r.bcC),
      cbs: num(r.cbsC), ibsUf: num(r.ibsUfC), ibsMun: num(r.ibsMunC), ibsTotal: num(r.ibsC),
      totalIbsCbs: num(r.novosC), totalCobrar: num(r.totalCobrarC),
      retencoes: num(r.retC), valorLiquido: num(r.vLiqC), totalNfse: num(r.totalNfseC),
    },
    pdfBase64: pdf.toString('base64'),
  })
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' }
  if (event.httpMethod !== 'POST')    return json(405, { error: 'Método não permitido' })
  try {
    return await handle(event)
  } catch (err) {
    console.error('[nfse-simular-2027] EXCEÇÃO:', err?.message, err?.stack)
    return json(500, { error: `Erro interno: ${err?.message}` })
  }
}
