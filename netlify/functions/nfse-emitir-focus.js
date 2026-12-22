// Netlify Function — emissão de NFS-e via Focus NFe
// Para municípios que NÃO usam o Emissor Nacional SEFIN (ex: São José/SC)
//
// Fluxo:
//   1. Carrega perfil (focus_token, focus_homologacao, cnpj, inscricao_municipal, etc.)
//   2. Gera ref único para rastreamento no Focus NFe
//   3. Monta payload JSON conforme API Focus NFe v2
//   4. POST para Focus NFe — cria a NFS-e
//   5. Polling GET até status 'autorizado' (até ~12s)
//   6. Salva em nfse_emissoes com chave_acesso = FOCUS:{ref}
//   7. Retorna { ok, numeroNfse, emissaoId }
//
// Docs: https://focusnfe.com.br/doc/#nfse-emissao-de-nfs-e
// Auth: HTTP Basic com token como username e senha vazia

// ── URLs base da API Focus NFe ────────────────────────────────────
const FOCUS_URL_PROD = 'https://api.focusnfe.com.br/v2'
const FOCUS_URL_HOMO = 'https://homologacao.focusnfe.com.br/v2'

const { buildNfsePdf, extrairCamposPdf } = require('./nfse-pdf-lib')

exports.handler = async (event) => {
  try {
    return await handle(event)
  } catch (err) {
    console.error('[nfse-emitir-focus] EXCEÇÃO NÃO CAPTURADA:', err?.message, err?.stack)
    return { statusCode: 500, body: JSON.stringify({ error: `Erro interno: ${err?.message}` }) }
  }
}

async function handle(event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Método não permitido' }) }
  }

  let body
  try { body = JSON.parse(event.body) } catch {
    return { statusCode: 400, body: JSON.stringify({ error: 'Body inválido' }) }
  }

  const { userId, cobId, cobData, homologacao: homoOverride, skipEmail = false } = body
  if (!userId || !cobData) {
    return { statusCode: 400, body: JSON.stringify({ error: 'userId e cobData são obrigatórios' }) }
  }

  const SUPABASE_URL = process.env.SUPABASE_URL
  const SERVICE_KEY  = process.env.SUPABASE_SERVICE_KEY
  if (!SUPABASE_URL || !SERVICE_KEY) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Supabase não configurado' }) }
  }

  // ── 1. Carrega perfil ─────────────────────────────────────────
  console.log('[nfse-emitir-focus] carregando perfil userId:', userId)
  const profSelectFocus = (extra) =>
    `profiles?id=eq.${userId}&select=company_name,cnpj,inscricao_municipal,${extra}` +
    `nfse_municipio_ibge,nfse_municipio_nome,nfse_codigo_servico,nfse_desc_servico,` +
    `nfse_ultimo_numero,focus_token,focus_token_prod,focus_homologacao,focus_nfse_legado,` +
    `nfse_logradouro,nfse_numero_end,nfse_bairro,nfse_cep,` +
    `regime_tributario,aliquota_iss,nfse_nbs,nfse_cst,nfse_cindop,nfse_cclasstrib,aliquota_cbs,aliquota_ibs,aliquota_ibs_uf,aliquota_ibs_mun,aliquota_pis_proprio,aliquota_cofins_proprio,` +
    `email_provider,from_name,reply_to,email_subject,email_body,smtp_host,smtp_port,smtp_user,smtp_pass,smtp_encryption,from_email`
  // nfse_cod_servico_pref: código de serviço da prefeitura (ex.: São Paulo, 5 dígitos). Coluna nova:
  // se a migration 20261222_nfse_cod_servico_pref.sql ainda não rodou, tenta sem ela.
  let profRes = await supabaseFetch(SUPABASE_URL, SERVICE_KEY, profSelectFocus('nfse_cod_servico_pref,'))
  if (profRes.status === 400) profRes = await supabaseFetch(SUPABASE_URL, SERVICE_KEY, profSelectFocus(''))
  if (!profRes.ok) throw new Error(`Erro ao buscar perfil: ${profRes.status}`)
  const profiles = await profRes.json()
  const p = profiles[0]
  if (!p) return { statusCode: 404, body: JSON.stringify({ error: 'Perfil não encontrado' }) }

  if (!p.focus_token && !p.focus_token_prod) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Token Focus NFe não configurado em Configurações → Fiscal → Provedor de Emissão' }) }
  }
  if (!p.cnpj) {
    return { statusCode: 400, body: JSON.stringify({ error: 'CNPJ/CPF do prestador não configurado em Configurações → Empresa' }) }
  }

  // homologação: cobData pode sobrepor perfil (útil para testes pontuais)
  const homologacao = homoOverride !== undefined ? homoOverride : !!p.focus_homologacao
  const FOCUS_BASE  = homologacao ? FOCUS_URL_HOMO : FOCUS_URL_PROD

  // Seleciona o token correto conforme o ambiente
  // focus_token       = token de homologação
  // focus_token_prod  = token de produção
  const focusToken = homologacao ? p.focus_token : (p.focus_token_prod || p.focus_token)
  if (!focusToken) {
    const missing = homologacao ? 'homologação' : 'produção'
    return { statusCode: 400, body: JSON.stringify({ error: `Token de ${missing} não encontrado. Clique em "Atualizar cadastro na Focus NFe" em Configurações → Fiscal.` }) }
  }

  // ── 1b. São Paulo (sistema municipal próprio): exige o código de serviço da prefeitura (5 dígitos) ──
  // Validado ANTES de consumir número de RPS. Ex.: Medicina e biomedicina PJ = 04030.
  const ibgeEmissor = String(cobData.prestMunicipioIbge || p.nfse_municipio_ibge || '').replace(/\D/g, '').slice(0, 7)
  const ehSaoPaulo  = ibgeEmissor === '3550308'
  const codServicoSP = (() => {
    const raw = String(cobData.codServicoPref || p.nfse_cod_servico_pref || '').replace(/\D/g, '')
    return /^\d{4,5}$/.test(raw) ? raw.padStart(5, '0') : null
  })()
  if (ehSaoPaulo && !codServicoSP) {
    return { statusCode: 400, body: JSON.stringify({
      error: 'Para emitir em São Paulo pelo sistema da prefeitura é preciso informar o "Código de serviço da prefeitura" (5 dígitos, ex.: 04030) em Configurações → Fiscal (ou no cadastro do afiliado).',
    }) }
  }

  // ── 2. Incrementa número RPS ──────────────────────────────────
  const novNumero = (p.nfse_ultimo_numero || 0) + 1
  const updRes = await supabaseFetch(SUPABASE_URL, SERVICE_KEY,
    `profiles?id=eq.${userId}`, 'PATCH', { nfse_ultimo_numero: novNumero }
  )
  if (!updRes.ok) throw new Error('Erro ao incrementar número RPS')
  console.log('[nfse-emitir-focus] numeroRPS:', novNumero)

  // ── 3. Monta payload Focus NFe ────────────────────────────────
  const digits    = v => (v || '').replace(/\D/g, '')
  const cnpjDigits = digits(p.cnpj)
  const isCnpj    = cnpjDigits.length === 14
  const isCpf     = cnpjDigits.length === 11

  // Tomador
  const tomadorCpfCnpj = digits(cobData.cpf || '')
  const isTomadorCnpj  = tomadorCpfCnpj.length === 14
  const isTomadorCpf   = tomadorCpfCnpj.length === 11

  // Código LC 116 → Código de Tributação Nacional (6 dígitos: 2 item + 2 subitem + 2 desdobro)
  // Focus NFe / NFS-e Nacional exige exatamente 6 dígitos. O desdobro nunca é "00" —
  // começa em "01" (ex: LC 116 "1.07" → cTribNac "010701", "6.04" → "060401")
  // Referência: https://buscadorncm.com.br/nfse/ctribnac
  function lc116ToFocus(cod) {
    if (!cod) return '060401'
    const [major, minor] = (cod || '').split('.')
    return (major || '6').padStart(2, '0') + (minor || '04').padStart(2, '0') + '01'
  }
  const lc116Raw = cobData.codServicoLc116 || p.nfse_codigo_servico || '6.04'
  const itemLista = lc116ToFocus(lc116Raw)

  // Município (IBGE 7 dígitos)
  const ibge7 = digits(cobData.prestMunicipioIbge || p.nfse_municipio_ibge || '').slice(0, 7)

  // UF a partir do IBGE (primeiros 2 dígitos do código estado)
  const ufMap = { '11':'RO','12':'AC','13':'AM','14':'RR','15':'PA','16':'AP','17':'TO',
                  '21':'MA','22':'PI','23':'CE','24':'RN','25':'PB','26':'PE','27':'AL','28':'SE','29':'BA',
                  '31':'MG','32':'ES','33':'RJ','35':'SP',
                  '41':'PR','42':'SC','43':'RS',
                  '50':'MS','51':'MT','52':'GO','53':'DF' }
  const ufCode = ibge7.slice(0, 2)
  const uf = ufMap[ufCode] || 'SC'

  // Data/hora emissão — usa horário de Brasília (UTC-3) para evitar
  // o erro "data do fato gerador posterior à data atual" ao emitir
  // entre 21h e meia-noite (quando UTC já está no dia seguinte).
  const now = new Date()
  const brTime = new Date(now.getTime() - 3 * 60 * 60 * 1000)
  const dataEmissao = brTime.toISOString().slice(0, 10)

  // Valor
  const valorServicos = parseFloat(cobData.totalValue || cobData.value || 0)
  const aliquota      = parseFloat((p.aliquota_iss || '2').toString().replace(',', '.'))
  const valorIss      = parseFloat((valorServicos * aliquota / 100).toFixed(2))

  // Base IBS/CBS líquida: Valor Bruto − ISS − PIS Próprio − COFINS Próprio (LC 214/2025)
  // PIS/COFINS Próprio = alíquotas do REGIME TRIBUTÁRIO do PRESTADOR (ex: LP = 0,65% + 3,00%)
  // NÃO são as retenções do tomador — independe de haver ou não retenção na fonte.
  const _r              = cobData.retencoes || {}
  const pisProprio      = parseFloat(p.aliquota_pis_proprio    || 0)
  const cofinsProprio   = parseFloat(p.aliquota_cofins_proprio || 0)
  const baseIbsCbs    = parseFloat((
    valorServicos
    - valorIss
    - valorServicos * pisProprio    / 100
    - valorServicos * cofinsProprio / 100
  ).toFixed(2))

  // ISS retido
  const issRetido = (cobData.retencoes?.tpRetISSQN || 1) === 2

  // Discriminação do serviço
  const descServico = cobData.discriminacao
    || p.nfse_desc_servico
    || 'Prestação de serviços conforme contrato'

  // Endereço do tomador
  const te = cobData.tomadorEnd || {}
  const tomadorEndereco = (te.cep && te.codMun) ? {
    logradouro:        te.logradouro || 'Endereço não informado',
    numero:            te.numero     || 'S/N',
    bairro:            te.bairro     || '',
    codigo_municipio:  digits(te.codMun).slice(0, 7),
    uf:                ufMap[digits(te.codMun).slice(0, 2)] || uf,
    cep:               digits(te.cep).slice(0, 8),
  } : null

  // Ref único para rastreamento no Focus NFe
  const ref = `imb-${userId.replace(/-/g, '').slice(0, 8)}-${Date.now()}`
  console.log('[nfse-emitir-focus] ref:', ref, '| ibge:', ibge7, '| valor:', valorServicos)

  const isSimples = p.regime_tributario === 'simples'

  // ── Reforma Tributária (IBS/CBS) ──────────────────────────────
  // Obrigatório: Lucro Real/Presumido a partir de 01/10/2026 (LC 116 geral)
  //              Lucro Real/Presumido 1.05 a partir de 01/12/2026
  //              Simples Nacional a partir de 01/01/2027
  const nfseCst       = p.nfse_cst       || null
  const nfseCindop    = p.nfse_cindop    || null
  const nfseCclasstrib = p.nfse_cclasstrib || null
  const aliquotaCbs   = parseFloat(p.aliquota_cbs || 0)
  const aliquotaIbs   = parseFloat(p.aliquota_ibs || 0)
  // Split IBS entre UF (1/6) e Município (5/6) — lê do perfil, cai no cálculo se não cadastrado
  const aliquotaIbsUf  = parseFloat(p.aliquota_ibs_uf  != null ? p.aliquota_ibs_uf  : (aliquotaIbs / 6).toFixed(4))
  const aliquotaIbsMun = parseFloat(p.aliquota_ibs_mun != null ? p.aliquota_ibs_mun : (aliquotaIbs * 5 / 6).toFixed(4))
  // Envia IBS/CBS apenas se CST estiver configurado no perfil
  const hasRtFields   = !!(nfseCst && aliquotaCbs > 0)
  // NBS sem pontos (formato numérico puro esperado pela Focus NFe)
  const nbsCode = (p.nfse_nbs || cobData.codigoNbs || '').replace(/\./g, '')

  // Campos IBS/CBS — formato LEGADO (AtendeNet / São José-SC):
  // DESABILITADO — aguardando resposta do suporte Focus.
  // ibs_uf_aliquota=0.0167 e ibs_uf_valor=3.13 chegam corretos no payload,
  // mas o Focus gera <uf><vIBSUF>3.13</vIBSUF></uf> sem <pAliqEfetUF>.
  // O AtendeNet XSD exige <pAliqEfetUF> como primeiro filho de <uf>.
  // Hipótese: o campo que popula <pAliqEfetUF> no AtendeNet tem outro nome
  // (talvez ibs_uf_perc_efetivo ou similar) não documentado publicamente.
  // TODO: reabilitar após confirmação do campo correto com suporte Focus.
  // Payload pronto — reabilitar quando Focus confirmar campo para <pAliqEfetUF>:
  // ibs_uf_aliquota: aliquotaIbsUf, ibs_uf_valor: parseFloat(...),
  // ibs_mun_aliquota: aliquotaIbsMun, ibs_mun_valor: parseFloat(...), etc.
  // Campos IBS/CBS — formato LEGADO (AtendeNet / São José-SC).
  //
  // Mapeamento confirmado pela documentação pública Focus NFe (guia Balneário Barra do Sul/SC):
  //   ibs_uf_aliquota          → <pIBSUF>       (nominal UF)
  //   ibs_uf_aliquota_efetiva  → <pAliqEfetUF>  (efetiva UF)  ← obrigatório pelo XSD
  //   ibs_mun_aliquota         → <pIBSMun>      (nominal Mun)
  //   ibs_mun_aliquota_efetiva → <pAliqEfetMun> (efetiva Mun)
  //   cbs_aliquota             → <pCBS>         (nominal CBS)
  //   cbs_aliquota_efetiva     → <pAliqEfetCBS> (efetiva CBS)  ← faltava, por isso retornava 0
  //
  // Em 2026 (período de teste, sem reduções): efetiva = nominal para todos.
  // A partir de 2027 pode haver reduções — recalcular pAliq = pNominal * (1 - pRedAliq).
  const ibsCbsLegado = hasRtFields ? {
    ibs_cbs_situacao_tributaria:         nfseCst,
    ...(nfseCclasstrib ? { ibs_cbs_classificacao_tributaria: nfseCclasstrib } : {}),
    ...(nfseCindop     ? { codigo_indicador_operacao:        nfseCindop     } : {}),
    ...(nbsCode        ? { codigo_nbs: nbsCode }                               : {}),
    ibs_cbs_base_calculo:                baseIbsCbs,
    ibs_cbs_codigo_municipio_incidencia: ibge7,
    ibs_uf_aliquota:          aliquotaIbsUf,
    ibs_uf_aliquota_efetiva:  aliquotaIbsUf,   // em 2026: efetiva = nominal (sem redução)
    ibs_mun_aliquota:         aliquotaIbsMun,
    ibs_mun_aliquota_efetiva: aliquotaIbsMun,  // em 2026: efetiva = nominal
    // Sem campos de valor: Focus não gera <totCIBS> e AtendeNet calcula internamente.
    // Histórico de tentativas com campos de valor:
    //   ibs_cbs_valor_total → <totCIBS><vTotNF> gerado, mas exige <gTribRegular> depois
    //   cbs_valor → <totCIBS><gCBS> direto → erro "gCBS not expected, expected gTribRegular"
    //   ibs_uf_valor + ibs_mun_valor + cbs_valor → <gIBS><gIBSUFTot> + <gCBS><vCBS> diretos
    //     → erro "gIBSUFTot not expected (expected vIBSTot)" + "vCBS not expected (expected gCBSCredPres)"
    // Focus não gera <gTribRegular> para AtendeNet legado — limitação confirmada.
    // Sem esses campos, o bloco <totCIBS> não é gerado pelo Focus e o AtendeNet o calcula.
    cbs_aliquota:             aliquotaCbs,
    cbs_aliquota_efetiva:     aliquotaCbs,      // em 2026: efetiva = nominal
  } : {}

  // Campos IBS/CBS — formato NACIONAL (/nfsen):
  // Quando CST é enviado, o Focus gera <Mun> no XML mas não gera <UF> antes,
  // causando XSD Error 1871 ("mun: This element is not expected. Expected is uf").
  // Isso ocorre porque o schema DPS exige <UF><pAliqEfetUF/></UF> mesmo com
  // alíquota 0, e o Focus só cria esse elemento se a empresa tiver IBS-UF
  // cadastrado no sistema Focus (alíquota UF = 0 para serviços).
  // Enquanto o cadastro da empresa no Focus não estiver completo com IBS-UF,
  // os campos IBS/CBS no nacional ficam desabilitados para evitar rejeição.
  // TODO: reabilitar quando empresa estiver configurada no Focus com IBS-UF=0.
  const ibsCbsNacional = {} // desabilitado — ver comentário acima

  console.log('[nfse-emitir-focus] IBS/CBS:', hasRtFields ? `CST=${nfseCst} CBS=${aliquotaCbs}% IBS=${aliquotaIbs}%` : 'não configurado')

  // ── Decide modo: legado (/nfse) ou nacional (/nfsen) ─────────
  const nfseIsLegado = !!p.focus_nfse_legado
  console.log('[nfse-emitir-focus] modo NFS-e:', nfseIsLegado ? 'LEGADO (/nfse)' : 'NACIONAL (/nfsen)')

  const ret = cobData.retencoes || {}
  let focusPayload, focusEndpoint

  if (nfseIsLegado) {
    // ── Payload formato LEGADO /nfse ─────────────────────────────
    // Formato aninhado: { prestador, tomador, servico }
    // Usado por municípios com sistema próprio (São José/SC, etc.)
    // Formato IPM/AtendeNet (São José/SC): remove o ponto e adiciona desdobramento '01'
    // Ref: https://focusnfe.com.br/guides/nfse/municipios-integrados/sao-jose-sc/
    // Erro 00383 "não possui desdobramento nacional" ocorre sem o sufixo '01'
    // Exemplo: "1.07" → "10701", "4.12" → "41201", "6.04" → "60401"
    const lc116Item4d = (lc116Raw || '6.04').replace('.', '') + '01'

    // NBS (Nomenclatura Brasileira de Serviços) — Reforma Tributária (RT)
    // Alguns municípios IPM exigem este campo a partir de 01/10/2026
    // Ref: https://doc.focusnfe.com.br/reference/emitir_nfse (campo codigo_nbs)
    const codigoNbs = cobData.codigoNbs || p.nfse_nbs || null

    focusEndpoint = `${FOCUS_BASE}/nfse?ref=${encodeURIComponent(ref)}`
    focusPayload = {
      data_emissao:             `${dataEmissao}T00:00:00-0300`,
      natureza_operacao:        1,              // 1 = Tributação no município
      optante_simples_nacional: isSimples,
      incentivador_cultural:    false,
      regime_especial_tributacao: isSimples ? 6 : undefined, // 6 = ME/EPP Simples Nacional
      // Reforma Tributária — campos raiz exigidos pelo bloco IBSCBS de metadados
      // finalidade_emissao gera <finNFSe> que o AtendeNet espera ANTES de <cIndOp>
      ...(hasRtFields ? { finalidade_emissao: 0, consumidor_final: 0 } : {}),

      // ─ Prestador ─
      prestador: {
        ...(isCnpj ? { cnpj: cnpjDigits }              : {}),
        ...(isCpf  ? { cpf:  cnpjDigits.slice(-11) }   : {}),
        inscricao_municipal: (p.inscricao_municipal || '').replace(/\D/g, '') || undefined,
        codigo_municipio:    ibge7,
      },

      // ─ Tomador ─
      tomador: {
        ...(isTomadorCnpj ? { cnpj: tomadorCpfCnpj } : {}),
        ...(isTomadorCpf  ? { cpf:  tomadorCpfCnpj } : {}),
        razao_social: cobData.tenant || 'Tomador',
        ...(cobData.email ? { email: cobData.email } : {}),
        ...(tomadorEndereco ? {
          endereco: {
            logradouro:      tomadorEndereco.logradouro,
            numero:          tomadorEndereco.numero,
            bairro:          tomadorEndereco.bairro || '',
            codigo_municipio: tomadorEndereco.codigo_municipio,
            uf:              tomadorEndereco.uf,
            cep:             tomadorEndereco.cep,
          },
        } : {}),
      },

      // ─ Serviço ─
      servico: {
        valor_servicos:             valorServicos,
        iss_retido:                 issRetido,
        ...(issRetido ? { valor_iss_retido: parseFloat((valorServicos * aliquota / 100).toFixed(2)) } : {}),
        valor_iss:                  parseFloat((valorServicos * aliquota / 100).toFixed(2)),
        aliquota:                   aliquota,        // Percentual direto: 2 (não 0.02) — padrão IPM/AtendeNet
        item_lista_servico:         lc116Item4d,     // Sem ponto sem padding: "107" para "1.07"
        situacao_tributaria:        '0',             // Obrigatório para São José/SC (AtendeNet)
        ...(codigoNbs ? { codigo_nbs: codigoNbs } : {}), // RT: NBS opcional, exigido por alguns municípios IPM
        discriminacao:              descServico.slice(0, 2000),
        codigo_municipio:           ibge7,
        // Retenções federais
        ...(ret.pIRRF   ? { valor_ir:    parseFloat((valorServicos * ret.pIRRF   / 100).toFixed(2)) } : {}),
        ...(ret.pINSS   ? { valor_inss:  parseFloat((valorServicos * ret.pINSS   / 100).toFixed(2)) } : {}),
        ...(ret.pCSLL   ? { valor_csll:  parseFloat((valorServicos * ret.pCSLL   / 100).toFixed(2)) } : {}),
        ...(ret.pPIS    ? { valor_pis:   parseFloat((valorServicos * ret.pPIS    / 100).toFixed(2)) } : {}),
        ...(ret.pCOFINS ? { valor_cofins: parseFloat((valorServicos * ret.pCOFINS / 100).toFixed(2)) } : {}),
        // Reforma Tributária (IBS/CBS) — legado AtendeNet: alíquotas + valores explícitos
        ...ibsCbsLegado,
      },
    }

    // ── São Paulo (provedor próprio da prefeitura — Nota Fiscal Paulistana) ──
    // Formato conforme guia Focus NFe: item_lista_servico = código de 5 dígitos da prefeitura
    // (não usa CNAE nem código tributário do município); tributacao_rps; campos da Reforma (layout v2).
    // ATENÇÃO: formato NÃO validado em produção — testar antes em homologação (focus_homologacao = true).
    // Ref: https://focusnfe.com.br/guides/nfse/municipios-integrados/sao-paulo-sp/
    if (ehSaoPaulo) {
      focusPayload.tributacao_rps = 'T'                  // T = tributado em São Paulo
      focusPayload.exigibilidade_suspensa = 0
      focusPayload.finalidade_emissao     = 0
      focusPayload.consumidor_final       = 0
      focusPayload.indicador_destinatario = 0
      focusPayload.servico.item_lista_servico = codServicoSP
      delete focusPayload.servico.situacao_tributaria    // específico do IPM/AtendeNet
      focusPayload.servico.base_calculo        = valorServicos
      focusPayload.servico.valor_final_cobrado = valorServicos
      focusPayload.servico.valor_ipi           = 0
      // Reforma Tributária: nomes do guia de São Paulo (sem os campos de alíquota do AtendeNet)
      for (const k of ['ibs_cbs_situacao_tributaria', 'ibs_cbs_base_calculo', 'ibs_cbs_codigo_municipio_incidencia',
        'ibs_uf_aliquota', 'ibs_uf_aliquota_efetiva', 'ibs_mun_aliquota', 'ibs_mun_aliquota_efetiva',
        'cbs_aliquota', 'cbs_aliquota_efetiva']) delete focusPayload.servico[k]
      if (nbsCode)        focusPayload.servico.codigo_nbs = nbsCode
      if (nfseCindop)     focusPayload.servico.codigo_indicador_operacao = nfseCindop
      if (nfseCclasstrib) focusPayload.servico.ibs_cbs_classificacao_tributaria = nfseCclasstrib
    }

    // Remove campos undefined recursivamente
    focusPayload = JSON.parse(JSON.stringify(focusPayload))

  } else {
    // ── Payload formato NACIONAL /nfsen ───────────────────────────
    // Formato plano (flat), padrão DPS da SEFIN.
    // IMPORTANTE: usar percentual_total_tributos_* para não-SN (evita E0713)

    const totTribFields = isSimples
      ? { percentual_total_tributos_simples_nacional: aliquota }
      : {
          percentual_total_tributos_federais:   0,
          percentual_total_tributos_estaduais:  0,
          percentual_total_tributos_municipais: aliquota,
        }

    focusEndpoint = `${FOCUS_BASE}/nfsen?ref=${encodeURIComponent(ref)}`
    focusPayload = {
      data_emissao:                   `${dataEmissao}T00:00:00-0300`,
      serie_dps:                      1,
      numero_dps:                     novNumero,
      data_competencia:               dataEmissao,
      emitente_dps:                   1,   // 1 = Prestador
      codigo_municipio_emissora:      parseInt(ibge7),

      ...(isCnpj ? { cnpj_prestador: cnpjDigits }            : {}),
      ...(isCpf  ? { cpf_prestador:  cnpjDigits.slice(-11) } : {}),
      codigo_opcao_simples_nacional:  isSimples ? 3 : 1,
      regime_especial_tributacao:     0,

      ...(isTomadorCnpj ? { cnpj_tomador: tomadorCpfCnpj }             : {}),
      ...(isTomadorCpf  ? { cpf_tomador:  tomadorCpfCnpj }             : {}),
      ...(!isTomadorCnpj && !isTomadorCpf ? { motivo_ausencia_nif_tomador: 1 } : {}),
      razao_social_tomador:           cobData.tenant || 'Tomador',
      ...(cobData.email ? { email_tomador: cobData.email }              : {}),
      ...(tomadorEndereco ? {
        logradouro_tomador:           tomadorEndereco.logradouro,
        numero_tomador:               tomadorEndereco.numero,
        bairro_tomador:               tomadorEndereco.bairro || '',
        codigo_municipio_tomador:     parseInt(tomadorEndereco.codigo_municipio),
        cep_tomador:                  parseInt(tomadorEndereco.cep),
      } : {}),

      codigo_municipio_prestacao:     ibge7,
      codigo_tributacao_nacional_iss: itemLista,
      descricao_servico:              descServico.slice(0, 1000),
      valor_servico:                  valorServicos,
      tributacao_iss:                 1,
      tipo_retencao_iss:              issRetido ? 2 : 1,
      ...totTribFields,

      ...(ret.pIRRF ? { valor_irrf: parseFloat((valorServicos * ret.pIRRF / 100).toFixed(2)) } : {}),
      ...(() => {
        const vCSLL   = ret.pCSLL   ? valorServicos * ret.pCSLL   / 100 : 0
        const vPIS    = ret.pPIS    ? valorServicos * ret.pPIS    / 100 : 0
        const vCOFINS = ret.pCOFINS ? valorServicos * ret.pCOFINS / 100 : 0
        const total   = parseFloat((vCSLL + vPIS + vCOFINS).toFixed(2))
        return total > 0 ? { valor_csll: total } : {}
      })(),
      ...(ret.pINSS ? { valor_cp: parseFloat((valorServicos * ret.pINSS / 100).toFixed(2)) } : {}),
      // Reforma Tributária (IBS/CBS) — nacional: só códigos de classificação (sem alíquotas)
      // Campos obrigatórios reforma tributária (DPS v2)
      finalidade_emissao:   0,  // 0 = NFS-e regular
      consumidor_final:     0,  // 0 = Não
      indicador_destinatario: 0, // 0 = tomador = destinatário
      ...ibsCbsNacional,
    }
  }

  console.log('[nfse-emitir-focus] endpoint:', focusEndpoint.replace(FOCUS_BASE, ''))
  console.log('[nfse-emitir-focus] payload:', JSON.stringify(focusPayload))

  // ── 4. POST Focus NFe ─────────────────────────────────────────
  const createRes = await focusFetch(focusEndpoint, 'POST', focusPayload, focusToken)
  const createBody = await createRes.json()
  console.log('[nfse-emitir-focus] Focus create status:', createRes.status, '| body:', JSON.stringify(createBody))

  if (createRes.status !== 200 && createRes.status !== 202) {
    const errMsg = createBody?.erros?.[0]?.mensagem
      || createBody?.message
      || `Focus NFe HTTP ${createRes.status}`
    return { statusCode: 400, body: JSON.stringify({ error: `Erro ao criar NFS-e no Focus: ${errMsg}`, focusRaw: createBody }) }
  }

  // ── 5. Polling até status 'autorizado' ou 'erro' ─────────────
  const MAX_POLLS   = 6
  const POLL_DELAY  = 2000  // 2s por tentativa → máx 12s
  let focusStatus   = createBody.status || 'processando_autorizacao'
  let focusData     = createBody
  let numeroNfse    = null

  // Endpoint de consulta (GET) também varia conforme o modo
  const focusConsultaBase = nfseIsLegado
    ? `${FOCUS_BASE}/nfse/${encodeURIComponent(ref)}`
    : `${FOCUS_BASE}/nfsen/${encodeURIComponent(ref)}`

  for (let i = 0; i < MAX_POLLS && focusStatus === 'processando_autorizacao'; i++) {
    await delay(POLL_DELAY)
    // ?completo=1 faz o Focus retornar o XML completo enviado à prefeitura — vital para diagnóstico
    const statusRes  = await focusFetch(`${focusConsultaBase}?completo=1`, 'GET', null, focusToken)
    const statusBody = await statusRes.json()
    console.log(`[nfse-emitir-focus] poll ${i + 1}/${MAX_POLLS} | status:`, statusBody.status)
    // Log diagnóstico: mostra TODAS as chaves e XML gerado pelo Focus com completo=1
    if (statusBody.status === 'erro_autorizacao' || statusBody.status === 'erro') {
      console.error('[nfse-emitir-focus] body completo:', JSON.stringify(statusBody))
      // Log do XML gerado pelo Focus (essencial para diagnosticar XSD errors)
      const xmlKeys = ['xml', 'xml_envio', 'xml_dps', 'xml_nfse', 'xml_completo', 'xml_enviado', 'xml_sefin']
      for (const k of xmlKeys) {
        if (statusBody[k]) console.error(`[nfse-emitir-focus] ${k}:`, statusBody[k])
      }
      console.error('[nfse-emitir-focus] todas as chaves do body:', Object.keys(statusBody).join(', '))
    }
    focusStatus = statusBody.status || focusStatus
    focusData   = statusBody
    if (focusStatus === 'autorizado') {
      numeroNfse = statusBody.numero || statusBody.numero_nfse || String(novNumero)
      // Log completo para diagnóstico — mostra todos os campos retornados pelo Focus
      console.log('[nfse-emitir-focus] focusData autorizado (keys):', Object.keys(statusBody).join(', '))
      console.log('[nfse-emitir-focus] focusData autorizado:', JSON.stringify(statusBody))
    }
  }

  // Erros retornados pelo Focus (inclui erro_autorizacao = rejeitado pela prefeitura)
  if (focusStatus === 'erro' || focusStatus === 'erro_autorizacao') {
    const errMsg = focusData?.erros?.[0]?.mensagem
      || focusData?.mensagem_sefaz
      || focusData?.erros?.[0]?.codigo
      || `NFS-e rejeitada pelo município (${focusStatus})`
    console.error('[nfse-emitir-focus] NFS-e com ERRO:', JSON.stringify(focusData))
    // Salva como erro no banco para visibilidade
    await saveEmissao(SUPABASE_URL, SERVICE_KEY, {
      userId, cobId, status: 'erro',
      numero_nfse: null, chave_acesso: `FOCUS:${ref}`,
      cobData, tomadorNome: cobData.tenant || '',
      mesRef: cobData.mesRef || '', valor: valorServicos,
      focusRef: ref, focusStatus, errMsg,
    })
    return { statusCode: 400, body: JSON.stringify({ error: errMsg, focusStatus, focusRaw: focusData }) }
  }

  // Ainda processando após polling — salva como "processando" e retorna aviso
  if (focusStatus !== 'autorizado') {
    const emissaoId = await saveEmissao(SUPABASE_URL, SERVICE_KEY, {
      userId, cobId, status: 'processando',
      numero_nfse: null, chave_acesso: `FOCUS:${ref}`,
      cobData, tomadorNome: cobData.tenant || '',
      mesRef: cobData.mesRef || '', valor: valorServicos,
    })
    return {
      statusCode: 200,
      body: JSON.stringify({
        ok: true,
        processando: true,
        emissaoId,
        focusRef: ref,
        msg: `NFS-e em processamento pela prefeitura (ref: ${ref}). Aguarde alguns segundos e atualize o histórico.`,
      }),
    }
  }

  // ── 6. Autorizado — busca XML e salva emissão ────────────────
  // mesRef: usa o da cobData ou, se ausente (nota avulsa), o mês atual (YYYY-MM)
  const mesRefFinal = cobData.mesRef
    || new Date().toISOString().slice(0, 7)

  // Tenta buscar conteúdo XML da NFS-e retornado pelo Focus NFe
  // Focus retorna caminho_xml_nota_fiscal como caminho relativo (ex: /arquivos_development/...)
  // Precisa prefixar o domínio base do Focus e autenticar com Basic Auth
  let xmlNfse = null
  const xmlCaminho = focusData.caminho_xml_nota_fiscal
    || focusData.url_xml
    || focusData.arquivo_xml
    || focusData.xml_url
    || null

  if (xmlCaminho) {
    // Se for caminho relativo, monta URL completa com domínio base do Focus
    const focusBaseDomain = FOCUS_BASE.replace('/v2', '') // ex: https://homologacao.focusnfe.com.br
    const xmlFullUrl = xmlCaminho.startsWith('http') ? xmlCaminho : `${focusBaseDomain}${xmlCaminho}`
    console.log('[nfse-emitir-focus] buscando XML em:', xmlFullUrl)
    try {
      const xmlRes = await focusFetch(xmlFullUrl, 'GET', null, focusToken)
      if (xmlRes.ok) {
        xmlNfse = await xmlRes.text()
        console.log('[nfse-emitir-focus] XML obtido, tamanho:', xmlNfse.length)
      } else {
        console.warn('[nfse-emitir-focus] Falha ao buscar XML, HTTP:', xmlRes.status, 'url:', xmlFullUrl)
      }
    } catch (e) {
      console.warn('[nfse-emitir-focus] Erro ao buscar XML:', e.message)
    }
  } else {
    console.log('[nfse-emitir-focus] Nenhuma URL de XML retornada pelo Focus (campos:', Object.keys(focusData).join(', '), ')')
  }

  // Persiste valores IBS/CBS calculados no cobData → lido pelo PDF (legado não inclui no XML)
  if (hasRtFields) {
    cobData.ibsCbs = {
      base:      baseIbsCbs,
      cbs:       parseFloat((baseIbsCbs * aliquotaCbs   / 100).toFixed(2)),
      ibsUf:     parseFloat((baseIbsCbs * aliquotaIbsUf / 100).toFixed(2)),
      ibsMun:    parseFloat((baseIbsCbs * aliquotaIbsMun / 100).toFixed(2)),
      // total = IBS (UF + Mun) + CBS aplicados sobre a base líquida
      total:     parseFloat((baseIbsCbs * (aliquotaIbsUf + aliquotaIbsMun + aliquotaCbs) / 100).toFixed(2)),
      // Alíquotas salvas para exibição no PDF (evita R$0,00 sem contexto em notas pequenas)
      aliqCbs:    aliquotaCbs,
      aliqIbsUf:  aliquotaIbsUf,
      aliqIbsMun: aliquotaIbsMun,
      cst:          nfseCst        || null,
      classTrib:    nfseCclasstrib || null,
      indOp:        nfseCindop     || null,
      nbs:          nbsCode        || null,
      pisProprio,
      cofinsProprio,
    }
  }

  const emissaoId = await saveEmissao(SUPABASE_URL, SERVICE_KEY, {
    userId, cobId, status: 'emitida',
    numero_nfse: numeroNfse, chave_acesso: `FOCUS:${ref}`,
    cobData, tomadorNome: cobData.tenant || '',
    mesRef: mesRefFinal, valor: valorServicos,
    xmlNfse,
  })

  console.log('[nfse-emitir-focus] AUTORIZADO | numeroNfse:', numeroNfse, '| emissaoId:', emissaoId)

  // ── 8. Envia e-mail com PDF da NFS-e ─────────────────────────
  if (!skipEmail) {
    try {
      await enviarEmailNfse({
        profile: p,
        cobData,
        numeroNfse,
        nfseXml: xmlNfse,
        homologacao,
      })
      console.log('[nfse-emitir-focus] e-mail NFS-e enviado com sucesso')
    } catch (emailErr) {
      // Não quebra a emissão por falha de e-mail — apenas loga
      console.error('[nfse-emitir-focus] falha ao enviar e-mail NFS-e:', emailErr.message)
    }
  }

  return {
    statusCode: 200,
    body: JSON.stringify({ ok: true, numeroNfse, numeroDps: novNumero, emissaoId, focusRef: ref }),
  }
}

// ── E-mail NFS-e ───────────────────────────────────────────────────

async function enviarEmailNfse({ profile: p, cobData, numeroNfse, nfseXml, homologacao }) {
  if (!p) return

  // Gera PDF
  const pdfFields  = extrairCamposPdf(nfseXml || '', cobData, p)
  if (numeroNfse) pdfFields.numero = String(numeroNfse)
  const pdfBuffer  = await buildNfsePdf(pdfFields)
  const pdfBase64  = pdfBuffer.toString('base64')
  const pdfFilename = `NFS-e_${numeroNfse || 'rascunho'}_${cobData.mesRef || ''}.pdf`

  // Template do e-mail
  const subject  = p.email_subject || 'NFS-e {{mes}}/{{ano}}'
  const bodyTpl  = p.email_body    || 'Olá, {{cliente}}!\n\nSegue em anexo a nota fiscal de serviço referente à competência {{mes}}/{{ano}}:\n\n💰 Valor total: {{valor}}\n\nEm caso de dúvidas, entre em contato conosco.\n\nAtenciosamente,\n{{empresa}}'
  const fromName = p.from_name || 'NotaFacil'
  const replyTo  = p.reply_to  || ''

  const [ano, mesNum] = String(cobData.mesRef || '').split('-')
  const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
  const mesNome = meses[parseInt(mesNum || '1', 10) - 1] || mesNum || ''

  const vars = {
    '{{cliente}}':    cobData.tenant   || '',
    '{{inquilino}}':  cobData.tenant   || '',
    '{{mes}}':        mesNome,
    '{{ano}}':        ano              || '',
    '{{imovel}}':     cobData.property || '',
    '{{valor}}':      'R$ ' + (parseFloat(cobData.totalValue || 0).toFixed(2)).replace('.', ','),
    '{{empresa}}':    p.company_name   || fromName,
    '{{vencimento}}': '',
    '{{link_boleto}}': '',
    '{{nfse_numero}}': String(numeroNfse || ''),
  }
  const applyVars = tpl => Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(k, v), tpl)
  const subjectFinal = applyVars(subject)
  const bodyFinal    = applyVars(bodyTpl)
  const bodyHtml     = bodyFinal.replace(/\n/g, '<br>')

  // Destinatários: homologacao → só reply_to; produção → cliente (pode ser vários, sep por ";")
  const rawEmail = homologacao ? (replyTo || cobData.email || '') : (cobData.email || '')
  const toAddrs  = rawEmail.split(';').map(e => e.trim()).filter(Boolean)
  if (!toAddrs.length) {
    console.warn('[nfse-email-focus] sem destinatário, pulando envio de e-mail')
    return
  }

  const provider = p.email_provider || 'resend'

  if (provider === 'resend') {
    const apiKey   = process.env.RESEND_API_KEY
    const fromAddr = process.env.RESEND_FROM_EMAIL
    if (!apiKey || !fromAddr) throw new Error('RESEND_API_KEY ou RESEND_FROM_EMAIL não configurados')

    const payload = {
      from:    `${fromName} <${fromAddr}>`,
      to:      toAddrs,
      subject: subjectFinal,
      html:    `<div style="font-family:sans-serif;max-width:600px">${bodyHtml}</div>`,
      text:    bodyFinal,
      attachments: [
        { filename: pdfFilename, content: pdfBase64 },
        ...(nfseXml ? [{ filename: pdfFilename.replace('.pdf', '.xml'), content: Buffer.from(nfseXml, 'utf8').toString('base64') }] : []),
      ],
      ...(replyTo && !homologacao ? { reply_to: replyTo } : {}),
      ...(replyTo && !homologacao ? { cc: [replyTo] } : {}),
    }
    const res  = await fetch('https://api.resend.com/emails', {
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
    await transporter.sendMail({
      from:        `${fromName} <${p.from_email || p.smtp_user}>`,
      to:          toAddrs.join(', '),
      ...(replyTo && !homologacao ? { replyTo, cc: replyTo } : {}),
      subject:     subjectFinal,
      html:        `<div style="font-family:sans-serif;max-width:600px">${bodyHtml}</div>`,
      text:        bodyFinal,
      attachments: [
        { filename: pdfFilename, content: Buffer.from(pdfBase64, 'base64') },
        ...(nfseXml ? [{ filename: pdfFilename.replace('.pdf', '.xml'), content: Buffer.from(nfseXml, 'utf8') }] : []),
      ],
    })
  }
}

// ── Helpers ────────────────────────────────────────────────────────

function delay(ms) {
  return new Promise(r => setTimeout(r, ms))
}

async function focusFetch(url, method, body, token) {
  const basicAuth = Buffer.from(`${token}:`).toString('base64')
  const opts = {
    method,
    headers: {
      'Authorization': `Basic ${basicAuth}`,
      'Content-Type':  'application/json',
    },
  }
  if (body) opts.body = JSON.stringify(body)
  const res = await fetch(url, opts)
  return res
}

function supabaseFetch(url, key, path, method = 'GET', body) {
  const prefer = method === 'PATCH'  ? 'return=minimal'
               : method === 'POST'   ? 'return=representation'
               : undefined
  const opts = {
    method,
    headers: {
      'apikey':        key,
      'Authorization': `Bearer ${key}`,
      'Content-Type':  'application/json',
      ...(prefer ? { 'Prefer': prefer } : {}),
    },
  }
  if (body) opts.body = JSON.stringify(body)
  return fetch(`${url}/rest/v1/${path}`, opts)
}

async function saveEmissao(supabaseUrl, serviceKey, {
  userId, cobId, status,
  numero_nfse, chave_acesso,
  cobData, tomadorNome, mesRef, valor,
  xmlNfse = null, errMsg = null,
}) {
  const record = {
    user_id:              userId,
    cobranca_id:          cobId || null,
    status,
    numero_nfse:          numero_nfse || null,
    chave_acesso:         chave_acesso,
    cob_data_json:        cobData,
    discriminacao_servico: cobData?.discriminacao || null,
    vencimento_boleto:     cobData?.vencimento_boleto || null,
    tomador_nome:         tomadorNome || '',
    competencia:          mesRef || '',
    valor_servico:        valor || 0,
    ...(xmlNfse ? { xml_nfse: xmlNfse } : {}),
    ...(errMsg   ? { erro_msg: errMsg } : {}),
  }

  const res = await supabaseFetch(supabaseUrl, serviceKey,
    'nfse_emissoes', 'POST', record
  )

  // Supabase retorna 201 com body quando Prefer: return=representation
  let inserted
  try {
    const text = await res.text()
    if (!res.ok) {
      console.error('[saveEmissao] INSERT falhou HTTP', res.status, text)
      return null
    }
    inserted = text ? JSON.parse(text) : null
    console.log('[saveEmissao] INSERT ok | status:', res.status, '| id:', Array.isArray(inserted) ? inserted[0]?.id : inserted?.id)
  } catch (e) {
    console.error('[saveEmissao] erro ao parsear resposta:', e.message)
    inserted = null
  }

  return Array.isArray(inserted) ? inserted[0]?.id : inserted?.id || null
}
