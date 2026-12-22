import { useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useNfseReadiness } from '../contexts/NfseReadinessContext'
import { LC116 } from '../lib/lc116'
import { MUNICIPIOS_SUL, MUNICIPIOS_SUL_ORDENADOS } from '../lib/municipios'
import { CST_OPTIONS, CINDOP_OPTIONS, CST_MIGRATION } from '../lib/reforma-tributaria'
import { CCLASSTRIB_OPTIONS } from '../lib/lc116-reforma'
import { getReformaByLc116 } from '../lib/lc116-reforma'
import NbsPicker from '../components/NbsPicker'
import { TIPOS_EMPRESA, tipoEmpresaFromContabilidade, tipoEmpresaInfo } from '../lib/tipoEmpresa'

// ── Salva senha do certificado via função server-side (criptografa com NFSE_CERT_KEY) ─
async function salvarSenhaCert(password, certPath, jwt) {
  const res = await fetch('/.netlify/functions/cert-salvar-senha', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${jwt}` },
    body: JSON.stringify({ password, certPath }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.error || `Erro ao salvar senha (${res.status})`)
  }
  return true
}

// ── Máscaras de input ─────────────────────────────────────────
const digits = v => v.replace(/\D/g, '')

export const maskCpfCnpj = raw => {
  const d = digits(raw).slice(0, 14)
  if (d.length <= 11) {
    if (d.length <= 3) return d
    if (d.length <= 6) return `${d.slice(0,3)}.${d.slice(3)}`
    if (d.length <= 9) return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6)}`
    return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9)}`
  }
  if (d.length <= 2) return d
  if (d.length <= 5) return `${d.slice(0,2)}.${d.slice(2)}`
  if (d.length <= 8) return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5)}`
  if (d.length <= 12) return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5,8)}/${d.slice(8)}`
  return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5,8)}/${d.slice(8,12)}-${d.slice(12)}`
}

export const maskPhone = raw => {
  const d = digits(raw).slice(0, 11)
  if (d.length === 0) return ''
  if (d.length <= 2) return `(${d}`
  if (d.length <= 6) return `(${d.slice(0,2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`
  return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`
}

// NBS: x.xx.xx.xx.xx (10 dígitos)
const maskNbs = raw => {
  const d = digits(raw).slice(0, 10)
  if (d.length <= 1) return d
  if (d.length <= 3) return `${d[0]}.${d.slice(1)}`
  if (d.length <= 5) return `${d[0]}.${d.slice(1,3)}.${d.slice(3)}`
  if (d.length <= 7) return `${d[0]}.${d.slice(1,3)}.${d.slice(3,5)}.${d.slice(5)}`
  return `${d[0]}.${d.slice(1,3)}.${d.slice(3,5)}.${d.slice(5,7)}.${d.slice(7)}`
}

// Alíquota: até 3 dígitos inteiros + 2 decimais com vírgula (ex: "5,00" ou "12,50")
export const maskAliquota = raw => {
  const cleaned = raw.replace(/[^\d,]/g, '').replace(/,+/g, ',')
  const [int, dec] = cleaned.split(',')
  if (dec !== undefined) return `${(int || '').slice(0, 3)},${dec.slice(0, 2)}`
  return (int || '').slice(0, 3)
}

const ic = (d, cls='') => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" className={`w-4 h-4 ${cls}`}
    dangerouslySetInnerHTML={{ __html: d }} />
)
const IcRefresh = ({ c='' }) => ic('<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>', c)
const IcSend    = ({ c='' }) => ic('<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>', c)

const TABS = [
  { id:'empresa',  emoji:'🏢', label:'Empresa' },
  { id:'fiscal',   emoji:'📄', label:'Fiscal / NFS-e' },
  { id:'email',    emoji:'📧', label:'E-mail' },
  { id:'template', emoji:'✉️', label:'Template' },
  { id:'api',      emoji:'⚡', label:'Integrações' },
]

// Lista de municípios comuns do Sul para facilitar a busca
// nac: true  = município usa o Emissor Público Nacional (SEFIN) — aceita DPS via API nacional

const VARS = [
  { v:'{{cliente}}',   label:'Cliente' },
  { v:'{{inquilino}}', label:'Cliente (alias)' },
  { v:'{{imovel}}',    label:'Referência' },
  { v:'{{valor}}',     label:'Valor total' },
  { v:'{{vencimento}}',label:'Vencimento' },
  { v:'{{mes}}',       label:'Mês' },
  { v:'{{ano}}',       label:'Ano' },
  { v:'{{link_boleto}}',label:'Link boleto' },
  { v:'{{empresa}}',   label:'Empresa' },
]

const DEFAULT_BODY = `Olá, {{cliente}}!

Segue em anexo a nota fiscal de serviço referente à competência {{mes}}/{{ano}}:

💰 Valor total: {{valor}}

Em caso de dúvidas, entre em contato conosco.

Atenciosamente,
{{empresa}}`

// ── Componentes de formulário — FORA do Config() para evitar o bug de foco ──
function Section({ title, children }) {
  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 mb-4">
      <h3 className="font-semibold text-slate-800 mb-4 text-sm">{title}</h3>
      {children}
    </div>
  )
}

export function Row({ label, hint, children }) {
  return (
    <div>
      <label className="text-xs font-medium text-slate-500 block mb-1">{label}</label>
      {children}
      {hint && <p className="text-xs text-slate-400 mt-1 leading-snug">{hint}</p>}
    </div>
  )
}

export function Inp({ value, onChange, onBlur, type='text', placeholder='', mono=false, disabled=false, autoComplete, name }) {
  return (
    <input
      autoComplete={autoComplete}
      name={name}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      type={type}
      placeholder={placeholder}
      disabled={disabled}
      className={`w-full px-3 py-2 text-sm border border-slate-200 rounded-lg ${mono ? 'font-mono' : ''} ${disabled ? 'bg-slate-50 text-slate-400' : 'focus:outline-none focus:ring-2 focus:ring-indigo-500'}`}
    />
  )
}

// ── Dropdown pesquisável LC 116 ───────────────────────────────────
export function Lc116Picker({ value, onChange }) {
  const [search, setSearch] = useState('')
  const [open, setOpen]     = useState(false)
  const ref                 = useRef(null)

  const selected = LC116.find(s => s.cod === value)
  const filtered = search.trim()
    ? LC116.filter(s =>
        s.cod.includes(search.trim()) ||
        s.desc.toLowerCase().includes(search.trim().toLowerCase())
      )
    : LC116

  // Fecha ao clicar fora
  useEffect(() => {
    const handler = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  return (
    <div ref={ref}>
      <label className="text-xs font-medium text-slate-500 block mb-1">Código serviço LC 116</label>
      <div className="relative">
        <button type="button" onClick={() => setOpen(o => !o)}
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-left flex items-center justify-between focus:outline-none focus:ring-2 focus:ring-indigo-500">
          <span className={selected ? 'text-slate-800' : 'text-slate-400'}>
            {selected ? `${selected.cod} — ${selected.desc}` : '— Selecione o código —'}
          </span>
          <span className="text-slate-400 ml-2">▾</span>
        </button>
        {open && (
          <div className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="p-2 border-b border-slate-100">
              <input autoFocus type="text" value={search} onChange={e => setSearch(e.target.value)}
                placeholder="Digite o código (ex: 6.04) ou descrição (ex: academia)…"
                className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"/>
            </div>
            <div className="max-h-56 overflow-y-auto">
              {filtered.length === 0 && (
                <p className="text-xs text-slate-400 text-center py-4">Nenhum resultado</p>
              )}
              {filtered.map(s => (
                <button key={s.cod} type="button"
                  onClick={() => { onChange(s.cod); setSearch(''); setOpen(false) }}
                  className={'w-full text-left px-3 py-2 text-sm hover:bg-indigo-50 transition-colors ' +
                    (s.cod === value ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-700')}>
                  <span className="font-mono text-xs text-slate-500 mr-2">{s.cod}</span>
                  {s.desc}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <p className="text-xs text-slate-400 mt-1">Conforme Lei Complementar 116/2003 — {LC116.length} códigos disponíveis</p>
    </div>
  )
}

// ── FocusSyncPanel — cadastro self-service de empresa no Focus NFe ─────────────
// Reutiliza o certificado A1 e senha já cadastrados na aba Empresa (nfse_cert_path +
// nfse_cert_password_enc). Não duplica campos — apenas pede login/senha da prefeitura
// (específico de municípios como São José/SC) e o botão de sincronização.
function FocusSyncPanel({ f, set, userId }) {
  const [loginPref, setLoginPref] = useState('')
  const [senhaPref, setSenhaPref] = useState('')
  const [syncing,   setSyncing]   = useState(false)
  const [syncMsg,   setSyncMsg]   = useState(null)  // { ok, text }

  const hasCert    = !!f.focusToken  // empresa já cadastrada no Focus
  const certOk     = !!f.certOk      // certificado A1 já configurado na aba Empresa

  async function handleSync() {
    if (!certOk) {
      setSyncMsg({ ok: false, text: 'Configure o certificado digital A1 na aba Empresa antes de sincronizar com a Focus NFe.' })
      return
    }
    setSyncing(true)
    setSyncMsg(null)
    try {
      const res = await fetch('/.netlify/functions/focus-empresa-cadastrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          loginPrefeitura: loginPref || undefined,
          senhaPrefeitura: senhaPref || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) {
        setSyncMsg({ ok: false, text: data.error || 'Erro ao cadastrar empresa no Focus NFe.' })
      } else {
        setSyncMsg({ ok: true, text: 'Empresa cadastrada com sucesso no Focus NFe! Token salvo automaticamente.' })
        set('focusToken', '__synced__')
      }
    } catch (err) {
      setSyncMsg({ ok: false, text: `Erro de rede: ${err.message}` })
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="mt-3 space-y-4 border border-blue-200 bg-blue-50 rounded-xl px-4 py-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-blue-800">⚡ Integração Focus NFe</span>
        {hasCert && (
          <span className="text-xs font-medium text-emerald-700 bg-emerald-100 border border-emerald-200 rounded-full px-2.5 py-0.5">
            ✅ Cadastrado
          </span>
        )}
      </div>

      {/* Status do certificado (vem da aba Empresa) */}
      {certOk ? (
        <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
          🔒 Certificado digital configurado na aba <strong>Empresa</strong>. Será usado automaticamente.
        </p>
      ) : (
        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          ⚠️ Certificado digital A1 não encontrado. Acesse a aba <strong>Empresa</strong> e faça o upload do arquivo .pfx antes de sincronizar.
        </p>
      )}

      {/* Login/senha da prefeitura (opcional — alguns municípios exigem) */}
      <details className="text-xs" open={!hasCert}>
        <summary className="cursor-pointer font-medium text-slate-600 select-none">
          🏛️ Login da prefeitura (opcional — São José e outros)
        </summary>
        <div className="mt-2 space-y-2 pl-1">
          <p className="text-slate-500 leading-relaxed">
            Alguns municípios (ex: São José/SC) exigem usuário e senha cadastrados no sistema da prefeitura para emitir NFS-e. Informe abaixo se for o caso.
          </p>
          <Row label="Usuário / Login">
            <Inp value={loginPref} onChange={e => setLoginPref(e.target.value)} placeholder="usuario@prefeitura.sc.gov.br" />
          </Row>
          <Row label="Senha da prefeitura">
            <Inp value={senhaPref} onChange={e => setSenhaPref(e.target.value)} type="password" placeholder="Senha do portal da prefeitura" />
          </Row>
        </div>
      </details>

      {/* Ambiente */}
      <label className="flex items-start gap-2.5 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={f.focusHomologacao}
          onChange={e => set('focusHomologacao', e.target.checked)}
          className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
        />
        <div>
          <span className="text-sm text-slate-700 font-medium">Usar ambiente de homologação (testes)</span>
          <p className="text-xs text-slate-400 mt-0.5">Desative em produção para emitir notas com validade fiscal.</p>
        </div>
      </label>

      {/* Botão sincronizar */}
      <button
        onClick={handleSync}
        disabled={syncing || !certOk}
        className="w-full py-2 text-sm font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
        {syncing ? '⏳ Cadastrando na Focus NFe…' : hasCert ? '🔄 Atualizar cadastro na Focus NFe' : '🔌 Cadastrar empresa na Focus NFe'}
      </button>

      {/* Feedback */}
      {syncMsg && (
        <p className={`text-xs rounded-md px-3 py-2 border ${syncMsg.ok
          ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
          : 'text-red-700 bg-red-50 border-red-200'}`}>
          {syncMsg.ok ? '✅' : '❌'} {syncMsg.text}
        </p>
      )}

      {/* Status atual */}
      {hasCert && !syncMsg && (
        <p className={`text-xs rounded-md px-3 py-2 border ${f.focusHomologacao
          ? 'text-blue-700 bg-blue-100 border-blue-200'
          : 'text-emerald-700 bg-emerald-50 border-emerald-200'}`}>
          {f.focusHomologacao
            ? '🧪 Modo homologação — notas emitidas são de teste e não têm validade fiscal.'
            : '✅ Pronto para emitir em produção via Focus NFe.'}
        </p>
      )}
    </div>
  )
}

export default function Config() {
  const { user, isContabilidade, controlaGarantidora, reloadProfile } = useAuth()
  const { refresh: refreshNfse } = useNfseReadiness()
  const [searchParams, setSearchParams] = useSearchParams()
  const [tab, setTab]           = useState(() => {
    const t = searchParams.get('tab')
    const valid = ['empresa', 'fiscal', 'email', 'template', 'api', 'classificacoes']
    return valid.includes(t) ? t : 'empresa'
  })
  // Classificações de desembolso
  const [clsList,      setClsList]      = useState([])
  const [clsNovo,      setClsNovo]      = useState('')
  const [clsSaving,    setClsSaving]    = useState(false)
  const [clsDeleting,  setClsDeleting]  = useState(null)
  const [saved, setSaved]       = useState(false)
  const [saving, setSaving]     = useState(false)
  const [loadingProfile, setLoadingProfile] = useState(true)
  // CNAB multi-conta
  const [cnabForm, setCnabForm] = useState(null)  // null = fechado, obj = editando
  const cnabFormSet = (k, v) => setCnabForm(p => ({ ...p, [k]: v }))
  const [previewOpen, setPreviewOpen] = useState(false)
  const [testSending, setTestSending] = useState(false)
  const [testResult, setTestResult]   = useState(null)   // { ok, msg }
  const [certUploading, setCertUploading] = useState(false)
  const [certMsg, setCertMsg]   = useState(null)         // { ok, msg }
  const [certSenhaOk, setCertSenhaOk] = useState(false)       // true se já existe senha salva no servidor
  const [certEditingSenha, setCertEditingSenha] = useState(false) // true quando o usuário quer trocar a senha
  const certInputRef            = useRef(null)
  const certPasswordRef         = useRef(null)  // lê DOM diretamente (evita problema com paste + React state)

  // Admin: teste de geração Caixa
  const [caixaTestando, setCaixaTestando] = useState(null) // null=idle, cc.id=gerando

  const gerarTesteCaixa = async (cc) => {
    setCaixaTestando(cc.id || 'default')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const authToken = session?.access_token || ''
      const res = await fetch('/.netlify/functions/cnab-teste', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id, contaId: cc.id, authToken }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: res.statusText }))
        alert(`Erro: ${err.error || res.statusText}`)
        return
      }
      const blob = await res.blob()
      const today = new Date()
      const dd = String(today.getDate()).padStart(2, '0')
      const mm = String(today.getMonth() + 1).padStart(2, '0')
      const filename = `teste_caixa_${dd}${mm}${today.getFullYear()}.zip`
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = filename; a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      alert(`Erro ao gerar teste: ${e.message}`)
    } finally {
      setCaixaTestando(null)
    }
  }

  const [f, setF] = useState({
    // Empresa
    company:             '',
    cnpj:                '',
    inscMun:             '',
    telefone:            '',
    emailContato:        '',
    controlaGarantidora: false,
    certOk:              false,
    certNome:     '',
    certValidade: '',
    certPassword: '',
    // Fiscal
    regime:    'simples',
    aliquota:  '5,00',
    aliquotaSimples: '',
    // NFS-e
    municipioIbge: '',
    municipioNome: '',
    codigoServico: '6.04',
    ctribmun:      '',
    codServicoPref: '',
    descServico:   '',
    logradouro:    '',
    numeroEnd:     '',
    bairro:        '',
    cep:           '',
    numeroInicial: '1',
    // E-mail
    emailProvider: 'resend',
    resendKey:     '',
    smtpHost:      '',
    smtpPort:      '587',
    smtpUser:      '',
    smtpPass:      '',
    smtpEncryption:'tls',
    fromEmail:  'cobrancas@suaempresa.com.br',
    fromName:   'Gestora Pro Imóveis',
    replyTo:    '',
    testEmailAddr: '',
    // Template
    emailSubject: 'NFS-e {{mes}}/{{ano}}',
    emailBody:    DEFAULT_BODY,
    // API / Recebimentos
    pixKeyRecebimento: '',
    pixKeyType:        'cpf',
    subaccountCreated: false,
    // Focus NFe (para municípios com sistema próprio)
    nfseProvedor:      'sefin',
    focusToken:        '',
    focusHomologacao:  false,
    // CNAB / Boleto bancário — array de contas
    cnabContas: [],
  })

  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  // Município fora da lista (IBGE digitado): descobre o nome pela API do IBGE para
  // não salvar nfse_municipio_nome vazio (o PDF da NFS-e usa esse nome no cabeçalho).
  useEffect(() => {
    const ibge = f.municipioIbge
    if (!/^\d{7}$/.test(ibge)) return
    if (MUNICIPIOS_SUL.find(m => m.ibge === ibge)) return
    let cancel = false
    fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/municipios/${ibge}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (cancel || !d?.nome) return
        const uf = d.microrregiao?.mesorregiao?.UF?.sigla || d['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla || ''
        set('municipioNome', uf ? `${d.nome} — ${uf}` : d.nome)
      })
      .catch(() => {})
    return () => { cancel = true }
  }, [f.municipioIbge])

  // ── Carrega perfil do banco ───────────────────────────────────
  useEffect(() => {
    if (!user) return
    setLoadingProfile(true)
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle()
      .then(({ data }) => {
        setF(p => ({
          ...p,
          company:             data?.company_name         || '',
          cnpj:                data?.cnpj                 || '',
          inscMun:             data?.inscricao_municipal   || '',
          telefone:            data?.telefone              || user.phone || '',
          emailContato:        data?.email_contato         || user.email || '',
          controlaGarantidora: !!data?.controla_garantidora,
          tipoEmpresa:         tipoEmpresaFromContabilidade(!!data?.is_contabilidade),
          certOk:             !!data?.nfse_cert_path,
          certNome:     data?.nfse_cert_path ? data.nfse_cert_path.split('/').pop() : '',
          certPassword: '',
          // certSenhaOk é estado separado (fora de f) — atualizado abaixo

          // Fiscal
          regime:   data?.regime_tributario  || 'simples',
          aliquota: data?.aliquota_iss       || '',
          aliquotaSimples: data?.aliquota_simples || '',
          // Retenções federais padrão (null = não configurado → usa padrão nacional)
          retIRRF:   data?.ret_irrf   != null ? String(data.ret_irrf).replace('.', ',')   : '',
          retCSLL:   data?.ret_csll   != null ? String(data.ret_csll).replace('.', ',')   : '',
          retCOFINS: data?.ret_cofins != null ? String(data.ret_cofins).replace('.', ',') : '',
          retPIS:    data?.ret_pis    != null ? String(data.ret_pis).replace('.', ',')    : '',
          retINSS:   data?.ret_inss   != null ? String(data.ret_inss).replace('.', ',')   : '',
          // NFS-e
          municipioIbge:     data?.nfse_municipio_ibge       || '',
          municipioNome:     data?.nfse_municipio_nome       || '',
          codigoServico:     data?.nfse_codigo_servico       || '6.04',
          ctribmun:          data?.nfse_ctribmun             || '',
          codServicoPref:    data?.nfse_cod_servico_pref     || '',
          descServico:   data?.nfse_desc_servico    || '',
          // Reforma Tributária (IBS/CBS) — informativos
          // Migração automática: CST antigo (2 dígitos ex: '01') → novo (3 dígitos ex: '000')
          nbs:        data?.nfse_nbs        || '',
          cst:        (() => { const s = data?.nfse_cst || ''; return s.length === 2 ? (CST_MIGRATION[s] || s) : s; })(),
          cindop:     data?.nfse_cindop     || '',
          cclasstrib: data?.nfse_cclasstrib || '',
          // Reforma 2027: valor do contrato (mensalidade) já inclui IBS/CBS. _temColValorInclui evita
          // enviar a coluna no update antes da migration 20261216 ser executada.
          valorIncluiIbsCbs:   !!data?.valor_inclui_ibs_cbs,
          _temColValorInclui:  !!data && 'valor_inclui_ibs_cbs' in data,
          aliquotaCbs:       data?.aliquota_cbs       != null ? String(data.aliquota_cbs)       : '0.9',
          aliquotaIbs:       data?.aliquota_ibs       != null ? String(data.aliquota_ibs)       : '0.1',
          aliquotaIbsUf:     data?.aliquota_ibs_uf    != null ? String(data.aliquota_ibs_uf)    : '0.0167',
          aliquotaIbsMun:    data?.aliquota_ibs_mun   != null ? String(data.aliquota_ibs_mun)   : '0.0833',
          aliquotaPisProprio:    data?.aliquota_pis_proprio    != null ? String(data.aliquota_pis_proprio)    : '0.65',
          aliquotaCofinsProprio: data?.aliquota_cofins_proprio != null ? String(data.aliquota_cofins_proprio) : '3',
          logradouro:    data?.nfse_logradouro      || '',
          numeroEnd:     data?.nfse_numero_end      || '',
          bairro:        data?.nfse_bairro          || '',
          cep:           data?.nfse_cep             || '',
          numeroInicial: String((data?.nfse_ultimo_numero || 0) + 1),
          // E-mail
          emailProvider:  data?.email_provider   || 'resend',
          resendKey:      data?.resend_api_key    || '',
          smtpHost:       data?.smtp_host         || '',
          smtpPort:       data?.smtp_port         || '587',
          smtpUser:       data?.smtp_user         || '',
          smtpPass:       data?.smtp_pass         || '',
          smtpEncryption: data?.smtp_encryption   || 'tls',
          fromEmail:      data?.from_email        || '',
          fromName:       data?.from_name         || '',
          replyTo:        data?.reply_to          || '',
          // Template
          emailSubject: data?.email_subject || 'NFS-e {{mes}}/{{ano}}',
          emailBody:    data?.email_body    || DEFAULT_BODY,
          // API / Recebimentos
          pixKeyRecebimento: data?.pix_key_recebimento   || '',
          pixKeyType:        data?.pix_key_type          || 'cpf',
          subaccountCreated: data?.openpix_subaccount_created || false,
          // Focus NFe
          nfseProvedor:     data?.nfse_provedor     || 'sefin',
          focusToken:       data?.focus_token       || '',
          focusHomologacao: !!data?.focus_homologacao,
          // CNAB / Boleto bancário — array de contas
          cnabContas: (() => {
            const raw = data?.cnab_config
            if (Array.isArray(raw)) return raw
            if (raw && typeof raw === 'object' && raw.banco) {
              // Migra formato legado (objeto único)
              return [{ id: 'legacy', label: raw.banco === 'bradesco' ? 'Bradesco' : raw.banco, ...raw }]
            }
            return []
          })(),
        }))
        // Marca se já existe senha salva (sem expor o valor)
        setCertSenhaOk(!!data?.nfse_cert_password_enc)
        setLoadingProfile(false)
      })
  }, [user])

  // ── Carrega classificações de desembolso ─────────────────────
  const loadCls = async () => {
    if (!user) return
    const { data } = await supabase
      .from('classificacoes_desembolso')
      .select('id, nome')
      .eq('user_id', user.id)
      .order('nome')
    setClsList(data || [])
  }
  useEffect(() => { if (tab === 'classificacoes') loadCls() }, [user, tab])

  const addCls = async () => {
    if (!clsNovo.trim() || !user) return
    setClsSaving(true)
    await supabase.from('classificacoes_desembolso').insert({ user_id: user.id, nome: clsNovo.trim() })
    setClsNovo('')
    setClsSaving(false)
    loadCls()
  }

  const deleteCls = async (id) => {
    setClsDeleting(id)
    await supabase.from('classificacoes_desembolso').delete().eq('id', id)
    setClsDeleting(null)
    loadCls()
  }

  // ── Remove o A1 e a senha do cadastro (deixa em branco) ───────
  const removerCert = async () => {
    if (!user) return
    if (!window.confirm('Remover o certificado A1 e a senha deste cadastro?\n\nSerá preciso enviar um novo certificado para emitir notas.')) return
    setCertUploading(true)
    setCertMsg(null)
    try {
      const { data: prof } = await supabase.from('profiles').select('nfse_cert_path').eq('id', user.id).maybeSingle()
      const { error } = await supabase.from('profiles')
        .update({ nfse_cert_path: null, nfse_cert_password_enc: null })
        .eq('id', user.id)
      if (error) throw error
      // Apaga o arquivo do Storage (best-effort — o perfil já foi limpo)
      if (prof?.nfse_cert_path) {
        await supabase.storage.from('certificados-nfse').remove([prof.nfse_cert_path]).catch(() => {})
      }
      set('certOk', false)
      set('certNome', '')
      set('certPassword', '')
      if (certPasswordRef.current) certPasswordRef.current.value = ''
      setCertSenhaOk(false)
      setCertEditingSenha(false)
      setCertMsg({ ok: true, msg: 'Certificado e senha removidos.' })
      refreshNfse()
    } catch (err) {
      setCertMsg({ ok: false, msg: err.message || 'Erro ao remover certificado.' })
    } finally {
      setCertUploading(false)
    }
  }

  // ── Salva no banco ────────────────────────────────────────────
  const save = async () => {
    if (!user) return
    setSaving(true)
    const payload = { id: user.id }

    if (tab === 'empresa') {
      Object.assign(payload, {
        company_name:         f.company,
        cnpj:                 f.cnpj,
        inscricao_municipal:  f.inscMun,
        telefone:             f.telefone,
        email_contato:        f.emailContato,
        controla_garantidora: f.controlaGarantidora,
        is_contabilidade:     tipoEmpresaInfo(f.tipoEmpresa).isContabilidade,
      })
      // Salva senha do certificado se preenchida (campo fica na aba Empresa)
      const certPwdValue = certPasswordRef.current?.value || f.certPassword
      if (certPwdValue) {
        try {
          const { data: { session } } = await supabase.auth.getSession()
          await salvarSenhaCert(certPwdValue, null, session?.access_token || '')
          set('certPassword', '')
          if (certPasswordRef.current) certPasswordRef.current.value = ''
          setCertSenhaOk(true)
          setCertEditingSenha(false)
        } catch (err) {
          setSaving(false)
          setSaved(false)
          alert(`Erro ao salvar senha do certificado: ${err.message}`)
          return
        }
      }
    } else if (tab === 'fiscal') {
      // ── Valida numeração RPS: impede resetar para número já utilizado ──
      const novoUltimo = Math.max(0, parseInt(f.numeroInicial || '1', 10) - 1)
      const { data: emissaoMax } = await supabase
        .from('nfse_emissoes')
        .select('numero_dps')
        .eq('user_id', user.id)
        .not('numero_dps', 'is', null)
        .order('numero_dps', { ascending: false })
        .limit(1)
      const maxUsado = emissaoMax?.[0]?.numero_dps ?? 0
      if (novoUltimo < maxUsado) {
        setSaving(false)
        alert(
          `Número inicial inválido!\n\n` +
          `O RPS ${maxUsado} já foi emitido com sucesso.\n` +
          `O "Número inicial" deve ser ${maxUsado + 1} ou maior para evitar conflito com notas já emitidas.`
        )
        return
      }

      const parseRet = v => {
        const n = parseFloat((v || '').replace(',', '.'))
        return isNaN(n) ? null : n
      }
      Object.assign(payload, {
        regime_tributario:  f.regime,
        aliquota_iss:       f.aliquota,
        aliquota_simples:   f.aliquotaSimples || null,
        ret_irrf:   parseRet(f.retIRRF),
        ret_csll:   parseRet(f.retCSLL),
        ret_cofins: parseRet(f.retCOFINS),
        ret_pis:    parseRet(f.retPIS),
        ret_inss:   parseRet(f.retINSS),
        // NFS-e
        nfse_municipio_ibge:      f.municipioIbge,
        nfse_municipio_nome:      f.municipioNome,
        nfse_codigo_servico:      f.codigoServico,
        nfse_ctribmun:            f.ctribmun || null,
        nfse_cod_servico_pref:    f.codServicoPref || null,
        nfse_desc_servico:   f.descServico || null,
        nfse_serie:          'NFSE',
        nfse_logradouro:     f.logradouro,
        nfse_numero_end:     f.numeroEnd,
        nfse_bairro:         f.bairro,
        nfse_cep:            f.cep,
        nfse_ultimo_numero:  Math.max(0, parseInt(f.numeroInicial || '1', 10) - 1),
        // Reforma Tributária (IBS/CBS)
        nfse_nbs:        f.nbs        || null,
        nfse_cst:        f.cst        || null,
        nfse_cindop:     f.cindop     || null,
        nfse_cclasstrib: f.cclasstrib || null,
        ...(f._temColValorInclui ? { valor_inclui_ibs_cbs: !!f.valorIncluiIbsCbs } : {}),
        aliquota_cbs:          parseFloat((f.aliquotaCbs           || '0.9').replace(',', '.'))    || null,
        aliquota_ibs:            parseFloat((f.aliquotaIbs           || '0.1').replace(',', '.'))    || null,
        aliquota_ibs_uf:         parseFloat((f.aliquotaIbsUf         || '0.0167').replace(',', '.')) || null,
        aliquota_ibs_mun:        parseFloat((f.aliquotaIbsMun        || '0.0833').replace(',', '.')) || null,
        aliquota_pis_proprio:    parseFloat((f.aliquotaPisProprio    || '0.65').replace(',', '.'))   || null,
        aliquota_cofins_proprio: parseFloat((f.aliquotaCofinsProprio || '3').replace(',', '.'))      || null,
        // Focus NFe
        nfse_provedor:     f.nfseProvedor,
        focus_token:       f.nfseProvedor === 'focus' ? (f.focusToken.trim() || null) : null,
        focus_homologacao: f.nfseProvedor === 'focus' ? f.focusHomologacao : false,
      })
    } else if (tab === 'email') {
      Object.assign(payload, {
        email_provider:  f.emailProvider,
        // resend_api_key não é salvo — fica em variável de ambiente do servidor
        smtp_host:       f.smtpHost,
        smtp_port:       f.smtpPort,
        smtp_user:       f.smtpUser,
        smtp_pass:       f.smtpPass,
        smtp_encryption: f.smtpEncryption,
        from_email:      f.fromEmail,
        from_name:       f.fromName,
        reply_to:        f.replyTo,
      })
    } else if (tab === 'template') {
      Object.assign(payload, {
        email_subject: f.emailSubject,
        email_body:    f.emailBody,
      })
    } else if (tab === 'api') {
      // Normaliza a chave: remove formatação de CPF/CNPJ (pontos, traços, barras)
      const pixKeyNorm = f.pixKeyRecebimento
        ? (['cpf', 'cnpj'].includes(f.pixKeyType)
            ? f.pixKeyRecebimento.replace(/\D/g, '')
            : f.pixKeyRecebimento.trim())
        : ''

      if (pixKeyNorm) {
        // Chave preenchida — cria ou atualiza subconta no OpenPIX
        try {
          const subRes = await fetch('/.netlify/functions/openpix-create-subaccount', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: f.company || 'Cliente NotaFacil', pixKey: pixKeyNorm }),
          })
          const subData = await subRes.json()
          if (!subRes.ok && subRes.status !== 404) {
            // 404 = function não deployada (dev local) — ignora
            setSaving(false)
            setSaved(false)
            alert(`Erro ao validar chave PIX: ${subData.error || 'Verifique a chave e tente novamente.'}`)
            return
          }
          Object.assign(payload, { openpix_subaccount_created: true })
        } catch {
          // offline ou dev local — salva mesmo assim
          Object.assign(payload, { openpix_subaccount_created: true })
        }
      } else {
        // Chave apagada — desmarca a subconta
        Object.assign(payload, { openpix_subaccount_created: false })
      }

      Object.assign(payload, {
        pix_key_recebimento: pixKeyNorm || null,
        pix_key_type:        f.pixKeyType,
      })

      // CNAB config — salva array de contas como JSONB
      Object.assign(payload, { cnab_config: f.cnabContas })
    }

    await supabase.from('profiles').upsert(payload)
    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
    refreshNfse()   // atualiza o banner de pendências
    if (tab === 'empresa') reloadProfile?.()   // tipo de empresa libera/oculta menus e telas

    // Atualiza state local da aba API após salvar com sucesso
    if (tab === 'api') {
      set('subaccountCreated', !!payload.openpix_subaccount_created)
      if (payload.pix_key_recebimento !== undefined) {
        set('pixKeyRecebimento', payload.pix_key_recebimento || '')
      }
    }
  }

  const sendTest = async () => {
    if (!f.testEmailAddr) return
    setTestSending(true)
    setTestResult(null)
    try {
      const res = await fetch('/.netlify/functions/send-test-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider:       f.emailProvider,
          to:             f.testEmailAddr,
          fromName:       f.fromName,
          fromEmail:      f.fromEmail,
          replyTo:        f.replyTo,
          smtpHost:       f.smtpHost,
          smtpPort:       f.smtpPort,
          smtpUser:       f.smtpUser,
          smtpPass:       f.smtpPass,
          smtpEncryption: f.smtpEncryption,
        }),
      })

      if (res.status === 404) {
        setTestResult({ ok: false, msg: 'Função de envio não encontrada (404). Faça o deploy no Netlify e teste a partir da URL de produção.' })
        return
      }

      let data = {}
      try { data = await res.json() } catch { /* resposta sem body */ }

      if (res.ok && data.ok) {
        setTestResult({ ok: true, msg: 'E-mail enviado! Verifique sua caixa de entrada (e o spam).' })
      } else {
        setTestResult({ ok: false, msg: data.error || `Erro HTTP ${res.status}` })
      }
    } catch (err) {
      setTestResult({ ok: false, msg: err.message })
    } finally {
      setTestSending(false)
    }
  }

  useEffect(() => {
    if (!previewOpen) return
    const handle = e => { if (e.key === 'Escape') setPreviewOpen(false) }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [previewOpen])

  const renderPreview = (text) =>
    text
      .replace(/{{cliente}}/g,   'João Carlos Santos')
      .replace(/{{inquilino}}/g, 'João Carlos Santos')
      .replace(/{{imovel}}/g, 'Sala 12 — R. 7 de Setembro, 230')
      .replace(/{{valor}}/g, 'R$ 2.150,00')
      .replace(/{{vencimento}}/g, '10/07/2026')
      .replace(/{{mes}}/g, 'Julho')
      .replace(/{{ano}}/g, '2026')
      .replace(/{{link_boleto}}/g, 'https://pay.openpix.com.br/demo-link')
      .replace(/{{empresa}}/g, f.company)

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-slate-900">Configurações</h1>
        <p className="text-sm text-slate-500">Empresa, fiscal, e-mail, templates e integrações</p>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 bg-slate-100 rounded-xl p-1 mb-5 flex-wrap">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`flex-1 min-w-fit px-3 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
              tab === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            {t.emoji} {t.label}
          </button>
        ))}
        {isContabilidade && controlaGarantidora && (
          <button onClick={() => setTab('classificacoes')}
            className={`flex-1 min-w-fit px-3 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
              tab === 'classificacoes' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            🏷️ Classificações
          </button>
        )}
      </div>

      {/* ── Empresa ────────────────────────────────────────────── */}
      {tab === 'empresa' && (
        <>
          <Section title="📋 Dados da Empresa">
            {loadingProfile ? (
              <div className="flex items-center gap-2 text-slate-400 text-sm py-4">
                <div className="w-4 h-4 border-2 border-slate-200 border-t-indigo-500 rounded-full animate-spin"/>
                Carregando dados…
              </div>
            ) : (
              <div className="space-y-3">
                <Row label="Razão Social / Nome">
                  <Inp value={f.company} onChange={e => set('company', e.target.value)} placeholder="Nome da empresa ou pessoa física"/>
                </Row>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">CNPJ / CPF</label>
                    <Inp value={f.cnpj} onChange={e => set('cnpj', maskCpfCnpj(e.target.value))} placeholder="00.000.000/0001-00"/>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Inscrição Municipal</label>
                    <Inp value={f.inscMun} onChange={e => set('inscMun', e.target.value)} placeholder="000000-0"/>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Telefone</label>
                    <Inp value={f.telefone} onChange={e => set('telefone', maskPhone(e.target.value))} placeholder="(00) 00000-0000"/>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">E-mail de contato</label>
                    <Inp value={f.emailContato} onChange={e => set('emailContato', e.target.value)} type="email" placeholder="contato@empresa.com.br"/>
                  </div>
                </div>
                <Row label="Tipo de empresa">
                  <select
                    value={f.tipoEmpresa || 'outros'}
                    onChange={e => set('tipoEmpresa', e.target.value)}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-300">
                    {TIPOS_EMPRESA.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Define os recursos disponíveis no sistema (ex.: afiliados e telas de gestão para Contabilidade / Imobiliária).
                  </p>
                </Row>
                {/* Funcionalidade Garantidora */}
                <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={!!f.controlaGarantidora}
                    onChange={e => set('controlaGarantidora', e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div>
                    <span className="text-sm text-slate-700 font-medium">Controla valores de aluguel e gera boleto para garantidora</span>
                    <p className="text-xs text-slate-400 mt-0.5">Habilita campos de composição do pacote de aluguel (condomínio, água, energia e outros encargos) nos contratos.</p>
                  </div>
                </label>
              </div>
            )}
          </Section>
          <Section title="🔐 Certificado Digital A1 (e-CNPJ / e-CPF)">
            {/* Arquivo .pfx oculto */}
            <input ref={certInputRef} type="file" accept=".pfx,.p12"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file || !user) return
                setCertUploading(true)
                setCertMsg(null)
                try {
                  // 1. Sobe o arquivo para Supabase Storage: certificados-nfse/{userId}/{filename}
                  // Sanitiza o nome: remove acentos, substitui espaços e caracteres especiais
                  const safeName = file.name
                    .normalize('NFD').replace(/[̀-ͯ]/g, '') // remove acentos
                    .replace(/[^a-zA-Z0-9._-]/g, '_')                // troca o resto por _
                    .replace(/_+/g, '_')                              // colapsa múltiplos _
                  const path = `${user.id}/${Date.now()}_${safeName}`
                  const { error } = await supabase.storage
                    .from('certificados-nfse')
                    .upload(path, file, { upsert: true, contentType: 'application/x-pkcs12' })
                  if (error) throw error

                  // 2. Salva path no profile (a senha é salva via função server-side abaixo)
                  await supabase.from('profiles').upsert({ id: user.id, nfse_cert_path: path })

                  // 3. Envia a senha para ser criptografada e salva no servidor
                  //    (NFSE_CERT_KEY nunca sai do servidor — seguro)
                  if (f.certPassword) {
                    const { data: { session } } = await supabase.auth.getSession()
                    await salvarSenhaCert(f.certPassword, path, session?.access_token || '')
                    setCertSenhaOk(true)
                  }

                  set('certOk', true)
                  set('certNome', file.name)
                  set('certPassword', '') // limpa senha da UI
                  setCertMsg({ ok: true, msg: `${file.name} enviado com sucesso.` })
                  refreshNfse()   // atualiza banner de pendências
                } catch (err) {
                  setCertMsg({ ok: false, msg: err.message || 'Erro ao enviar certificado.' })
                } finally {
                  setCertUploading(false)
                  e.target.value = '' // reset input
                }
              }}
            />

            {f.certOk ? (
              <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 mb-3">
                <span className="text-xl">✅</span>
                <div className="flex-1">
                  <p className="text-sm font-medium text-emerald-800">Certificado configurado</p>
                  <p className="text-xs text-emerald-600 truncate">{f.certNome || 'certificado.pfx'}</p>
                </div>
                <button
                  onClick={() => certInputRef.current?.click()}
                  disabled={certUploading}
                  className="text-xs text-indigo-600 hover:underline font-medium disabled:opacity-50">
                  Substituir
                </button>
                <button
                  onClick={removerCert}
                  disabled={certUploading}
                  className="text-xs text-red-600 hover:underline font-medium disabled:opacity-50">
                  Remover
                </button>
              </div>
            ) : (
              <div
                className="border-2 border-dashed border-slate-200 rounded-xl p-6 text-center mb-3 hover:border-indigo-300 transition-colors cursor-pointer"
                onClick={() => certInputRef.current?.click()}>
                <p className="text-2xl mb-1">📁</p>
                <p className="text-slate-500 text-sm font-medium">Clique para selecionar o arquivo .pfx</p>
                <p className="text-slate-400 text-xs mt-0.5">Certificado A1 do e-CNPJ ou e-CPF</p>
              </div>
            )}

            {/* Senha do certificado */}
            <div className="mb-3">
              <label className="text-xs font-medium text-slate-500 block mb-1">Senha do certificado</label>

              {certSenhaOk && !certEditingSenha ? (
                /* Modo leitura — senha já configurada */
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value="••••••••"
                    className="flex-1 px-3 py-2 text-sm border border-emerald-200 bg-emerald-50 text-emerald-700 rounded-lg cursor-default select-none"
                  />
                  <button
                    type="button"
                    onClick={() => { setCertEditingSenha(true); setTimeout(() => certPasswordRef.current?.focus(), 50) }}
                    className="px-3 py-2 text-xs font-semibold text-indigo-600 border border-indigo-200 rounded-lg hover:bg-indigo-50 whitespace-nowrap"
                  >
                    Alterar
                  </button>
                </div>
              ) : (
                /* Modo edição */
                <div className="flex items-center gap-2">
                  <input
                    ref={certPasswordRef}
                    value={f.certPassword}
                    onChange={e => set('certPassword', e.target.value)}
                    type="password"
                    placeholder="Digite a nova senha do certificado"
                    autoFocus={certEditingSenha}
                    className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {certSenhaOk && (
                    <button
                      type="button"
                      onClick={() => { setCertEditingSenha(false); set('certPassword', '') }}
                      className="px-3 py-2 text-xs font-semibold text-slate-500 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              )}

              <p className="text-xs text-slate-400 mt-1">
                A senha é criptografada (AES-128) antes de ser salva. Nunca é exposta em texto simples.
              </p>
            </div>

            {certUploading && (
              <div className="flex items-center gap-2 text-xs text-slate-500 mb-2">
                <div className="w-3 h-3 border-2 border-slate-300 border-t-indigo-500 rounded-full animate-spin"/>
                Enviando certificado…
              </div>
            )}
            {certMsg && (
              <div className={`text-xs rounded-lg px-3 py-2 mb-2 ${certMsg.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>
                {certMsg.msg}
              </div>
            )}

            <button
              onClick={() => certInputRef.current?.click()}
              disabled={certUploading}
              className="w-full py-2 rounded-lg border border-indigo-200 text-indigo-600 text-sm font-medium hover:bg-indigo-50 disabled:opacity-40">
              {certUploading ? 'Enviando…' : f.certOk ? '↑ Substituir certificado' : '↑ Enviar certificado .pfx'}
            </button>

            <p className="text-xs text-slate-400 mt-2">
              Armazenado em bucket privado no Supabase (AES-128). Nunca exposto via API pública.
            </p>
          </Section>
        </>
      )}

      {/* ── Fiscal ─────────────────────────────────────────────── */}
      {tab === 'fiscal' && (
        <>
          <Section title="📄 Tributação">
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-500 block mb-1">Regime Tributário</label>
                <select value={f.regime} onChange={e => set('regime', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  <option value="simples">Simples Nacional</option>
                  <option value="presumido">Lucro Presumido</option>
                  <option value="real">Lucro Real</option>
                  <option value="mei">MEI</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500 block mb-1">Alíquota ISS (%)</label>
                <Inp value={f.aliquota} onChange={e => set('aliquota', maskAliquota(e.target.value))} placeholder="2,00"/>
                <p className="text-xs text-slate-400 mt-1">Confirme com a prefeitura do seu município. Geralmente entre 2% e 5%.</p>
              </div>
              {(f.regime === 'simples' || f.regime === 'mei') && (
                <div>
                  <label className="text-xs font-medium text-slate-500 block mb-1">Alíquota efetiva do Simples Nacional (%)</label>
                  <Inp value={f.aliquotaSimples} onChange={e => set('aliquotaSimples', maskAliquota(e.target.value))} placeholder="Ex.: 6,00 (alíquota efetiva do DAS)"/>
                  <p className="text-xs text-slate-400 mt-1">Aparece na NFS-e em "Totais aproximados dos tributos" (Lei 12.741). Se vazio, usa a alíquota de ISS.</p>
                </div>
              )}
            </div>
          </Section>

          <Section title="🏛️ Retenções Federais Padrão">
            <p className="text-xs text-slate-400 mb-3">
              Valores aplicados automaticamente ao criar contratos e notas avulsas.
              Deixe em branco para usar o padrão nacional. Para não reter, coloque <strong>0</strong>.
            </p>
            <div className="grid grid-cols-2 gap-3">
              {[
                { key: 'retIRRF',   label: 'IRRF (%)',   placeholder: '1,50 (padrão nacional)' },
                { key: 'retCSLL',   label: 'CSLL (%)',   placeholder: '1,00 (padrão nacional)' },
                { key: 'retCOFINS', label: 'COFINS (%)', placeholder: '3,00 (padrão nacional)' },
                { key: 'retPIS',    label: 'PIS (%)',    placeholder: '0,65 (padrão nacional)' },
                { key: 'retINSS',   label: 'INSS (%)',   placeholder: 'vazio = sem retenção' },
              ].map(({ key, label, placeholder }) => (
                <div key={key}>
                  <label className="text-xs font-medium text-slate-500 block mb-1">{label}</label>
                  <Inp value={f[key]} onChange={e => set(key, maskAliquota(e.target.value))} placeholder={placeholder}/>
                </div>
              ))}
            </div>
          </Section>

          <Section title="🏛️ NFS-e — Dados de Emissão">
            <div className="space-y-3">

              {/* Município */}
              <div>
                <label className="text-xs font-medium text-slate-500 block mb-1">Município de prestação do serviço</label>
                <div className="flex gap-2">
                  <select
                    className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    value={f.municipioIbge}
                    onChange={e => {
                      const opt = MUNICIPIOS_SUL.find(m => m.ibge === e.target.value)
                      set('municipioIbge', e.target.value)
                      set('municipioNome', opt?.nome || '')
                    }}>
                    <option value="">— Selecione o município —</option>
                    {MUNICIPIOS_SUL_ORDENADOS.map(m => (
                      <option key={m.ibge} value={m.ibge}>{m.nac ? '✅' : '⚠️'} {m.nome}</option>
                    ))}
                    <option value="outro">Outro (digitar IBGE abaixo)</option>
                  </select>
                </div>
                {/* Aviso de migração futura quando data conhecida */}
                {(() => {
                  const sel = MUNICIPIOS_SUL.find(m => m.ibge === f.municipioIbge)
                  if (!sel || sel.nac !== false || !sel.nacEm) return null
                  const dt = new Date(sel.nacEm)
                  const hoje = new Date()
                  if (dt <= hoje) return null
                  const dias = Math.ceil((dt - hoje) / 86400000)
                  return (
                    <p className="mt-2 text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-md px-3 py-2">
                      🔄 <strong>{sel.nome.split(' —')[0]}</strong> ainda usa sistema municipal próprio, mas migrará para o Emissor Público Nacional em <strong>{dt.toLocaleDateString('pt-BR')}</strong> (em {dias} dias).
                    </p>
                  )
                })()}
                {(f.municipioIbge === 'outro' || (f.municipioIbge && !MUNICIPIOS_SUL.find(m => m.ibge === f.municipioIbge))) && (
                  <div className="mt-2">
                    <Inp value={f.municipioIbge === 'outro' ? '' : f.municipioIbge}
                      onChange={e => set('municipioIbge', e.target.value.replace(/\D/g,'').slice(0,7))}
                      mono placeholder="Código IBGE (7 dígitos)"/>
                    <p className="text-xs text-slate-400 mt-1">
                      {f.municipioNome ? `Município: ${f.municipioNome}` : 'Consulte: ibge.gov.br/cidades-e-estados'}
                    </p>
                  </div>
                )}
              </div>

              {/* Código serviço LC 116 — dropdown pesquisável */}
              <Lc116Picker value={f.codigoServico} onChange={v => {
                const r = getReformaByLc116(v)
                setF(p => ({
                  ...p,
                  codigoServico: v,
                  ...(r ? { nbs: r.nbs, cindop: r.indop, cclasstrib: r.cclasstrib } : {}),
                }))
              }} />

              <Row
                label="Código municipal (cTribMun) — opcional"
                hint="3 dígitos. Só preencha se o seu município desdobra o código nacional (ex.: São Paulo — Medicina PJ = 097). Em branco, não é enviado."
              >
                <Inp
                  value={f.ctribmun}
                  onChange={e => set('ctribmun', e.target.value.replace(/\D/g, '').slice(0, 3))}
                  placeholder="Ex: 097"
                />
              </Row>

              <Row
                label="Código de serviço da prefeitura — opcional"
                hint="Só para emissão pelo sistema municipal (via Focus NFe). Em São Paulo são 5 dígitos, ex.: 04030 (Medicina e biomedicina PJ)."
              >
                <Inp
                  value={f.codServicoPref}
                  onChange={e => set('codServicoPref', e.target.value.replace(/\D/g, '').slice(0, 5))}
                  placeholder="Ex: 04030"
                />
              </Row>

              {/* Descrição do serviço (xDescServ na NFS-e) */}
              <Row
                label="Descrição do serviço na NFS-e"
                hint='Texto que aparece no campo "xDescServ" do XML. Ex: "Serviços médicos", "Administração de imóveis", "Consultoria em TI". Máx. 150 caracteres. Se em branco, usa "Prestação de serviços".'
              >
                <Inp
                  value={f.descServico}
                  onChange={e => set('descServico', e.target.value.slice(0, 150))}
                  placeholder='Ex: Serviços médicos de saúde'
                />
              </Row>

              {/* Endereço completo do prestador (para DPS) */}
              <div>
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">Endereço do prestador (para a DPS)</p>
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="text-xs font-medium text-slate-500 block mb-1">Logradouro</label>
                      <Inp value={f.logradouro} onChange={e => set('logradouro', e.target.value)} placeholder="Rua das Flores"/>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500 block mb-1">Número</label>
                      <Inp value={f.numeroEnd} onChange={e => set('numeroEnd', e.target.value)} placeholder="100"/>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs font-medium text-slate-500 block mb-1">Bairro</label>
                      <Inp value={f.bairro} onChange={e => set('bairro', e.target.value)} placeholder="Centro"/>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500 block mb-1">CEP</label>
                      <Inp value={f.cep} onChange={e => set('cep', e.target.value.replace(/\D/g,'').slice(0,8))}
                        mono placeholder="89010000"/>
                    </div>
                  </div>
                </div>
              </div>

              {/* Numeração sequencial */}
              <div>
                <label className="text-xs font-medium text-slate-500 block mb-1">Número inicial da NFS-e</label>
                <Inp
                  type="number"
                  min="1"
                  value={f.numeroInicial}
                  onChange={e => set('numeroInicial', e.target.value.replace(/\D/g, '') || '1')}
                  placeholder="1"
                  mono
                />
                <p className="text-xs text-slate-400 mt-1">
                  A próxima NFS-e emitida receberá este número. Altere apenas se precisar continuar a sequência de outro sistema.
                </p>
              </div>

              {/* ─── Reforma Tributária (IBS/CBS) ─────────────────────────── */}
              <div className="border-t border-slate-200 pt-4 mt-2">
                <div className="flex items-start gap-2 mb-3">
                  <span className="inline-flex items-center gap-1.5 bg-violet-100 text-violet-800 text-xs font-semibold px-2.5 py-1 rounded-full">
                    🏛️ Reforma Tributária — IBS/CBS
                  </span>
                </div>
                <p className="text-xs text-violet-700 bg-violet-50 border border-violet-200 rounded-md px-3 py-2 mb-3">
                  Obrigatório para <strong>Lucro Real/Presumido</strong> a partir de 03/08/2026 e para <strong>Simples Nacional</strong> a partir de 01/01/2027. Configure agora para facilitar a ativação. Estes valores serão usados como padrão nas notas emitidas.
                </p>

                <div className="space-y-3">
                  {/* NBS */}
                  <NbsPicker value={f.nbs} onChange={v => set('nbs', v)} />

                  {/* CST */}
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">
                      CST — Código de Situação Tributária (IBS/CBS)
                    </label>
                    {f.cst && f.cst.length === 2 && (
                      <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded px-2 py-1 mb-1">
                        ⚠️ O código CST salvo (<strong>{f.cst}</strong>) está no formato antigo (2 dígitos). Selecione o novo código correto abaixo.
                      </p>
                    )}
                    <select
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400"
                      value={f.cst}
                      onChange={e => set('cst', e.target.value)}
                    >
                      <option value="">— Selecione o CST —</option>
                      {CST_OPTIONS.map(o => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </div>

                  {/* cIndOp */}
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">
                      cIndOp — Indicador de Operação
                    </label>
                    {f.cindop && !CINDOP_OPTIONS.find(o => o.value === f.cindop) && (
                      <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded px-2 py-1 mb-1">
                        ⚠️ Código cIndOp salvo (<strong>{f.cindop}</strong>) não consta na tabela oficial. Selecione o correto abaixo.
                      </p>
                    )}
                    <select
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400"
                      value={f.cindop}
                      onChange={e => set('cindop', e.target.value)}
                    >
                      <option value="">— Selecione o Indicador de Operação —</option>
                      {CINDOP_OPTIONS.map(o => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </div>

                  {/* cClassTrib */}
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">
                      cClassTrib — Classificação Tributária
                    </label>
                    <select
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-violet-400"
                      value={f.cclasstrib}
                      onChange={e => set('cclasstrib', e.target.value)}
                    >
                      <option value="">— Selecione a Classificação Tributária —</option>
                      {CCLASSTRIB_OPTIONS.map(o => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </div>

                  {/* Reforma 2027: valor do contrato já inclui IBS/CBS */}
                  {f._temColValorInclui && f.regime !== 'simples' && f.regime !== 'mei' && (
                    <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2.5 cursor-pointer">
                      <input type="checkbox" className="mt-0.5 accent-amber-500"
                        checked={!!f.valorIncluiIbsCbs}
                        onChange={e => set('valorIncluiIbsCbs', e.target.checked)}/>
                      <span className="text-xs text-slate-600 leading-snug">
                        <strong className="text-slate-800">O valor do contrato (mensalidade) já inclui IBS/CBS</strong><br/>
                        Só vale para notas com competência a partir de 01/2027. A mensalidade continua sendo o valor do boleto/PIX;
                        o valor do serviço na NFS-e é calculado pelo sistema (usando a redução do cClassTrib) para que serviço + IBS/CBS fechem com a mensalidade.
                        Desligado = nada muda nas notas.
                      </span>
                    </label>
                  )}

                  {/* Alíquotas CBS / IBS */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-slate-500 block mb-1">
                        Alíquota CBS (%) <span className="text-violet-500">federal</span>
                      </label>
                      <Inp
                        type="number"
                        step="0.01"
                        min="0"
                        value={f.aliquotaCbs}
                        onChange={e => set('aliquotaCbs', e.target.value)}
                        placeholder="0.9"
                        mono
                      />
                      <p className="text-xs text-slate-400 mt-0.5">Padrão 0,9% em 2026</p>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500 block mb-1">
                        Alíquota IBS total (%)
                      </label>
                      <Inp
                        type="number"
                        step="0.01"
                        min="0"
                        value={f.aliquotaIbs}
                        onChange={e => {
                          const v = e.target.value
                          const n = parseFloat(v.replace(',', '.')) || 0
                          set('aliquotaIbs', v)
                          set('aliquotaIbsUf',  String(parseFloat((n / 6).toFixed(4))))
                          set('aliquotaIbsMun', String(parseFloat((n * 5 / 6).toFixed(4))))
                        }}
                        placeholder="0.1"
                        mono
                      />
                      <p className="text-xs text-slate-400 mt-0.5">Padrão 0,1% em 2026</p>
                    </div>
                  </div>
                  {/* PIS / COFINS Próprio (regime tributário do prestador) */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-slate-500 block mb-1">
                        PIS Próprio (%) <span className="text-blue-500">prestador</span>
                      </label>
                      <Inp
                        type="number"
                        step="0.01"
                        min="0"
                        value={f.aliquotaPisProprio}
                        onChange={e => set('aliquotaPisProprio', e.target.value)}
                        placeholder="0.65"
                        mono
                      />
                      <p className="text-xs text-slate-400 mt-0.5">Lucro Presumido: 0,65%</p>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500 block mb-1">
                        COFINS Próprio (%) <span className="text-blue-500">prestador</span>
                      </label>
                      <Inp
                        type="number"
                        step="0.01"
                        min="0"
                        value={f.aliquotaCofinsProprio}
                        onChange={e => set('aliquotaCofinsProprio', e.target.value)}
                        placeholder="3"
                        mono
                      />
                      <p className="text-xs text-slate-400 mt-0.5">Lucro Presumido: 3,00%</p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400 -mt-1">
                    Usados para deduzir a base IBS/CBS — são os tributos do próprio prestador (regime tributário), <strong>não</strong> retenções do tomador.
                  </p>
                  {/* Split IBS UF / Município */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-slate-500 block mb-1">
                        IBS UF (%) <span className="text-slate-400">1/6 do total</span>
                      </label>
                      <Inp
                        type="number"
                        step="0.0001"
                        min="0"
                        value={f.aliquotaIbsUf}
                        onChange={e => set('aliquotaIbsUf', e.target.value)}
                        placeholder="0.0167"
                        mono
                      />
                      <p className="text-xs text-slate-400 mt-0.5">Parte estadual do IBS</p>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-500 block mb-1">
                        IBS Município (%) <span className="text-slate-400">5/6 do total</span>
                      </label>
                      <Inp
                        type="number"
                        step="0.0001"
                        min="0"
                        value={f.aliquotaIbsMun}
                        onChange={e => set('aliquotaIbsMun', e.target.value)}
                        placeholder="0.0833"
                        mono
                      />
                      <p className="text-xs text-slate-400 mt-0.5">Parte municipal do IBS</p>
                    </div>
                  </div>
                </div>
              </div>

            </div>
          </Section>

          {/* ── Provedor Focus NFe (apenas municípios nac:false) ──── */}
          {(() => {
            const sel = MUNICIPIOS_SUL.find(m => m.ibge === f.municipioIbge)
            if (!sel || sel.nac !== false) return null
            return (
              <Section title="🔌 Provedor de Emissão NFS-e">
                <p className="text-xs text-slate-500 mb-3 leading-relaxed">
                  <strong>{sel.nome.split(' —')[0]}</strong> usa sistema municipal próprio. Selecione o provedor de integração para emitir NFS-e neste município.
                </p>

                {/* Seletor de provedor */}
                <Row label="Provedor de emissão">
                  <select
                    value={f.nfseProvedor}
                    onChange={e => set('nfseProvedor', e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    <option value="sefin">SEFIN Nacional (padrão)</option>
                    <option value="focus">Focus NFe</option>
                  </select>
                </Row>

                {/* Campos Focus NFe — self-service */}
                {f.nfseProvedor === 'focus' && (
                  <FocusSyncPanel f={f} set={set} userId={user?.id} />
                )}
              </Section>
            )
          })()}

          {/* Status de prontidão para emitir NFS-e */}
          {(() => {
            const isFocus   = f.nfseProvedor === 'focus'
            const certReady = isFocus ? !!f.focusToken : f.certOk
            const ok = f.cnpj && f.inscMun && f.municipioIbge && certReady && f.aliquota
            return (
              <div className={`rounded-xl px-4 py-3 text-xs ${ok ? 'bg-emerald-50 border border-emerald-200 text-emerald-700' : 'bg-amber-50 border border-amber-200 text-amber-700'}`}>
                {ok ? (
                  <span>✅ Configuração completa — pronto para emitir NFS-e{isFocus ? ' via Focus NFe' : ''}.</span>
                ) : (
                  <span>
                    ⚠️ Para emitir NFS-e, você precisa de: {[
                      !f.cnpj && 'CNPJ/CPF',
                      !f.inscMun && 'Inscrição Municipal',
                      !f.municipioIbge && 'Código IBGE',
                      !certReady && (isFocus ? 'Token Focus NFe' : 'Certificado A1'),
                      !f.aliquota && 'Alíquota ISS',
                    ].filter(Boolean).join(', ')}.
                    Configure em <strong>Empresa</strong> ou nas abas acima.
                  </span>
                )}
              </div>
            )
          })()}
        </>
      )}

      {/* ── E-mail ─────────────────────────────────────────────── */}
      {tab === 'email' && (
        <>
          <Section title="✉️ Identidade do Remetente">
            <div className="space-y-3">
              <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2.5 text-xs text-emerald-700">
                <span>✅</span>
                <span>O envio é feito pela infraestrutura do NotaFacil — configure apenas o nome e o e-mail de resposta abaixo.</span>
              </div>
              <Row label="Nome de exibição" hint='Aparece no campo "De:" para o cliente'>
                <Inp value={f.fromName} onChange={e => set('fromName', e.target.value)} placeholder="Ex: Vasselai Imóveis"/>
              </Row>
              <Row label="Responder para (Reply-To)" hint="Quando o cliente responder, a mensagem chega neste endereço">
                <Inp value={f.replyTo} onChange={e => set('replyTo', e.target.value)} type="email" placeholder="contato@suaempresa.com.br"/>
              </Row>
            </div>
          </Section>

          <Section title="🧪 Testar Envio">
            <p className="text-sm text-slate-500 mb-3">
              Salve as configurações acima e depois envie um e-mail de teste para verificar a entregabilidade.
            </p>
            <div className="flex gap-2">
              <input value={f.testEmailAddr} onChange={e => set('testEmailAddr', e.target.value)}
                type="email" placeholder="seu@email.com"
                className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"/>
              <button onClick={sendTest} disabled={testSending || !f.testEmailAddr}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                  testSending ? 'bg-slate-100 text-slate-400' : 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40'}`}>
                {testSending ? <><IcRefresh c="w-4 h-4 animate-spin"/> Enviando…</> : <><IcSend c="w-4 h-4"/> Enviar teste</>}
              </button>
            </div>
            {testResult && (
              <div className={`mt-3 flex items-start gap-2 px-3 py-2.5 rounded-lg text-sm ${
                testResult.ok
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border border-red-200 text-red-800'}`}>
                <span className="text-base leading-none mt-0.5">{testResult.ok ? '✅' : '❌'}</span>
                <span>{testResult.msg}</span>
              </div>
            )}
          </Section>
        </>
      )}

      {/* ── Template ───────────────────────────────────────────── */}
      {tab === 'template' && (
        <div className="bg-white border border-slate-100 rounded-2xl p-5">
          <h3 className="font-semibold text-slate-800 mb-1 text-sm">✉️ Template do E-mail de Cobrança</h3>
          <p className="text-xs text-slate-500 mb-3">Use as variáveis abaixo — substituídas automaticamente para cada cliente.</p>

          {/* Chips de variáveis */}
          <div className="flex flex-wrap gap-1.5 mb-4">
            {VARS.map(v => (
              <button key={v.v}
                onClick={() => {
                  const el = document.getElementById('emailBodyTA')
                  if (el) {
                    const s = el.selectionStart, e2 = el.selectionEnd
                    const val = f.emailBody
                    set('emailBody', val.slice(0,s) + v.v + val.slice(e2))
                    setTimeout(() => { el.focus(); el.setSelectionRange(s+v.v.length, s+v.v.length) }, 10)
                  }
                }}
                className="text-xs bg-indigo-50 text-indigo-600 border border-indigo-200 px-2 py-1 rounded-lg font-mono hover:bg-indigo-100 transition-colors">
                {v.v}
              </button>
            ))}
          </div>

          <div className="flex gap-2 mb-4 flex-wrap">
            <button onClick={() => setPreviewOpen(true)}
              className="flex items-center gap-2 border border-slate-200 text-slate-600 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-50">
              👁 Pré-visualizar
            </button>
            <button
              onClick={() => {
                set('emailSubject', 'NFS-e {{mes}}/{{ano}}')
                set('emailBody', DEFAULT_BODY)
              }}
              className="flex items-center gap-2 border border-indigo-200 bg-indigo-50 text-indigo-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-indigo-100 transition-colors">
              ✨ Carregar template padrão de e-mail
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label className="text-xs font-medium text-slate-500 block mb-1">Assunto do e-mail</label>
              <input value={f.emailSubject} onChange={e => set('emailSubject', e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="Assunto…"/>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-500 block mb-1">Corpo do e-mail</label>
              <textarea id="emailBodyTA" value={f.emailBody} onChange={e => set('emailBody', e.target.value)}
                rows={14}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-indigo-500"/>
            </div>
          </div>

          {/* Preview modal */}
          {previewOpen && (
            <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4" onClick={() => setPreviewOpen(false)}>
              <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden" onClick={e => e.stopPropagation()}>
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">Pré-visualização do E-mail</p>
                    <p className="text-xs text-slate-400">Exemplo com dados de João Carlos Santos</p>
                  </div>
                  <button onClick={() => setPreviewOpen(false)} className="text-slate-400 hover:text-slate-600 text-xl">×</button>
                </div>
                <div className="bg-slate-50 p-4">
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="bg-slate-100 px-4 py-3 border-b border-slate-200 text-xs text-slate-500 space-y-1">
                      <div><span className="font-semibold w-16 inline-block">De:</span>{f.fromName} &lt;{f.fromEmail}&gt;</div>
                      <div><span className="font-semibold w-16 inline-block">Para:</span>joao@email.com</div>
                      <div><span className="font-semibold w-16 inline-block">Assunto:</span><span className="text-slate-800">{renderPreview(f.emailSubject)}</span></div>
                    </div>
                    <div className="px-5 py-4 text-sm text-slate-700 leading-relaxed whitespace-pre-wrap font-mono bg-white max-h-80 overflow-y-auto">
                      {renderPreview(f.emailBody)}
                    </div>
                    <div className="px-5 py-3 bg-slate-50 border-t border-slate-100">
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <span>📎</span><span>boleto-julho-2026.pdf</span>
                        <span className="ml-2">📎</span><span>nfse-julho-2026.pdf</span>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="px-5 py-4 border-t border-slate-100">
                  <button onClick={() => setPreviewOpen(false)}
                    className="w-full bg-indigo-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-indigo-700">Fechar</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── API ──────────────────────────────────────────────────── */}
      {tab === 'api' && (
        <div className="space-y-4">
          {/* Banner de status */}
          {f.subaccountCreated ? (
            <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-emerald-700">
              <span className="text-lg">✅</span>
              <div>
                <p className="font-semibold">Conta de recebimento configurada</p>
                <p className="text-xs text-emerald-600 mt-0.5">Os pagamentos dos seus clientes serão transferidos automaticamente para sua chave PIX.</p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-700">
              <span className="text-lg">⚠️</span>
              <div>
                <p className="font-semibold">Chave PIX não configurada</p>
                <p className="text-xs text-amber-600 mt-0.5">Configure sua chave PIX abaixo para receber os pagamentos dos seus clientes.</p>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-100 rounded-2xl p-5">
            <h3 className="font-semibold text-slate-800 mb-1 text-sm">🏦 Conta para recebimento</h3>
            <p className="text-xs text-slate-400 mb-4 leading-relaxed">
              Informe a chave PIX da sua conta (Itaú ou qualquer banco). Os pagamentos dos clientes
              serão transferidos automaticamente para esta conta após cada boleto pago — sem nenhuma ação manual sua.
            </p>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-slate-500 block mb-1">Tipo de chave PIX</label>
                <select
                  value={f.pixKeyType}
                  onChange={e => set('pixKeyType', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  <option value="cpf">CPF</option>
                  <option value="cnpj">CNPJ</option>
                  <option value="email">E-mail</option>
                  <option value="telefone">Telefone</option>
                  <option value="aleatoria">Chave aleatória (EVP)</option>
                </select>
              </div>

              <Row
                label="Chave PIX"
                hint={
                  f.pixKeyType === 'cpf'       ? 'Ex: 123.456.789-00' :
                  f.pixKeyType === 'cnpj'      ? 'Ex: 12.345.678/0001-90' :
                  f.pixKeyType === 'email'     ? 'Ex: financeiro@suaempresa.com.br' :
                  f.pixKeyType === 'telefone'  ? 'Ex: +5547999998888' :
                  'Cole a chave aleatória gerada pelo seu banco'
                }>
                <Inp
                  value={f.pixKeyRecebimento}
                  onChange={e => set('pixKeyRecebimento', e.target.value)}
                  placeholder={
                    f.pixKeyType === 'cpf'       ? '123.456.789-00' :
                    f.pixKeyType === 'cnpj'      ? '12.345.678/0001-90' :
                    f.pixKeyType === 'email'     ? 'financeiro@empresa.com.br' :
                    f.pixKeyType === 'telefone'  ? '+5547999998888' :
                    'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'
                  }
                  mono
                />
              </Row>
            </div>
          </div>

          {/* ── CNAB / Boleto bancário — múltiplas contas ───────────── */}
          <div className="bg-white border border-slate-100 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-semibold text-slate-800 text-sm">📄 Remessa CNAB — Geração de Boletos</h3>
                <p className="text-xs text-slate-400 mt-0.5">Cadastre as contas bancárias para gerar remessas. Bradesco/Itaú = CNAB 400; Viacredi / Banrisul / Caixa = CNAB 240.</p>
              </div>
              <button
                type="button"
                onClick={() => setCnabForm({ id: crypto.randomUUID(), banco: 'bradesco', label: '', agencia: '', agencia_dv: '', conta: '', conta_dv: '', carteira: '', cod_empresa: '', cedente: '', seq_remessa: 1 })}
                className="px-3 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition whitespace-nowrap">
                + Adicionar conta
              </button>
            </div>

            {/* Lista de contas */}
            {f.cnabContas.length === 0 && (
              <p className="text-xs text-slate-400 italic">Nenhuma conta configurada.</p>
            )}
            <div className="space-y-2">
              {f.cnabContas.map((cc, idx) => (
                <div key={cc.id || idx} className="flex items-center justify-between bg-slate-50 rounded-xl px-3 py-2">
                  <div>
                    <span className="text-xs font-semibold text-slate-700">{cc.label || cc.banco}</span>
                    <span className="text-xs text-slate-400 ml-2">{['bradesco','itau'].includes(cc.banco) ? 'CNAB 400' : 'CNAB 240'} · Ag {cc.agencia}{cc.agencia_dv ? '-' + cc.agencia_dv : ''} / CC {cc.conta}{cc.conta_dv ? '-' + cc.conta_dv : ''}</span>
                  </div>
                  <div className="flex gap-2">
                    {(cc.banco || '').toLowerCase() === 'caixa' && (
                      <button type="button"
                        onClick={() => gerarTesteCaixa(cc)}
                        disabled={caixaTestando !== null}
                        className="text-xs text-emerald-600 hover:underline disabled:opacity-40">
                        {caixaTestando === (cc.id || 'default') ? '⏳ Gerando...' : '⚗️ Teste'}
                      </button>
                    )}
                    <button type="button" onClick={() => setCnabForm({ ...cc })}
                      className="text-xs text-indigo-600 hover:underline">Editar</button>
                    <button type="button" onClick={() => set('cnabContas', f.cnabContas.filter((_, i) => i !== idx))}
                      className="text-xs text-red-500 hover:underline">Remover</button>
                  </div>
                </div>
              ))}
            </div>

            {/* Modal inline de edição */}
            {cnabForm && (
              <div className="mt-4 border border-indigo-200 rounded-xl p-4 bg-indigo-50 space-y-3">
                <h4 className="text-sm font-semibold text-indigo-800">
                  {f.cnabContas.find(c => c.id === cnabForm.id) ? 'Editar conta' : 'Nova conta bancária'}
                </h4>

                <Row label="Banco">
                  <select value={cnabForm.banco} onChange={e => cnabFormSet('banco', e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                    <option value="bradesco">Bradesco (237) — CNAB 400</option>
                    <option value="itau">Itaú (341) — CNAB 400</option>
                    <option value="viacredi">Viacredi / Cecred (085) — CNAB 240</option>
                    <option value="banrisul">Banrisul (041) — CNAB 240</option>
                    <option value="caixa">Caixa Econômica Federal (104) — CNAB 240</option>
                  </select>
                </Row>

                <Row label="Apelido (ex: Bradesco Principal)">
                  <Inp value={cnabForm.label} onChange={e => cnabFormSet('label', e.target.value)} placeholder="Bradesco Principal" />
                </Row>

                {cnabForm.banco === 'bradesco' && (
                  <Row label="Código da Empresa (Cedente)" hint="20 dígitos fornecidos pelo Bradesco (cobrança registrada).">
                    <Inp value={cnabForm.cod_empresa || ''} onChange={e => cnabFormSet('cod_empresa', e.target.value.replace(/\D/g, '').slice(0, 20))}
                      placeholder="00000000000000000000" mono />
                  </Row>
                )}

                {cnabForm.banco === 'caixa' && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <Row label="Código do Cedente" hint="7 dígitos fornecidos pela Caixa. Ex: 0935847">
                        <Inp value={cnabForm.cedente || ''} onChange={e => cnabFormSet('cedente', e.target.value.replace(/\D/g, '').slice(0, 7))}
                          onBlur={() => { if (cnabForm.cedente) cnabFormSet('cedente', cnabForm.cedente.padStart(7, '0')) }}
                          placeholder="0935847" mono />
                      </Row>
                    </div>
                    <div>
                      <Row label="DV do Cedente" hint="Informado pela Caixa. Vazio = calculado automaticamente.">
                        <Inp value={cnabForm.cedente_dv || ''} onChange={e => cnabFormSet('cedente_dv', e.target.value.replace(/\D/g, '').slice(0, 1))}
                          placeholder="1" mono />
                      </Row>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  {cnabForm.banco !== 'itau' && (
                    <Row label="Código do banco (Carteira)" hint="Ex: 09 (Bradesco), 01 (Viacredi/Banrisul)">
                      <Inp value={cnabForm.carteira || ''} onChange={e => cnabFormSet('carteira', e.target.value.replace(/\D/g, '').slice(0, 3))}
                        onBlur={() => { if (cnabForm.carteira) cnabFormSet('carteira', cnabForm.carteira.padStart(2, '0')) }}
                        placeholder="09" mono />
                    </Row>
                  )}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <Row label="Agência">
                        <Inp value={cnabForm.agencia || ''} onChange={e => cnabFormSet('agencia', e.target.value.replace(/\D/g, '').slice(0, 5))}
                          onBlur={() => {}}
                          placeholder="12345" mono />
                      </Row>
                    </div>
                    <div>
                      <Row label="DV">
                        <Inp value={cnabForm.agencia_dv || ''} onChange={e => cnabFormSet('agencia_dv', e.target.value.slice(0, 1))}
                          placeholder="0" mono />
                      </Row>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <Row label="Conta Corrente">
                      <Inp value={cnabForm.conta || ''} onChange={e => cnabFormSet('conta', e.target.value.replace(/\D/g, '').slice(0, 12))}
                        onBlur={() => { if (cnabForm.conta) cnabFormSet('conta', cnabForm.conta.padStart(12, '0')) }}
                        placeholder="1234567" mono />
                    </Row>
                  </div>
                  <div>
                    <Row label="DV">
                      <Inp value={cnabForm.conta_dv || ''} onChange={e => cnabFormSet('conta_dv', e.target.value.slice(0, 1))}
                        placeholder="0" mono />
                    </Row>
                  </div>
                </div>

                <Row label="Próximo Nº de Remessa">
                  <Inp value={String(cnabForm.seq_remessa ?? '')}
                    onChange={e => cnabFormSet('seq_remessa', e.target.value.replace(/\D/g, ''))}
                    onBlur={() => { const n = parseInt(cnabForm.seq_remessa, 10); cnabFormSet('seq_remessa', isNaN(n) || n < 1 ? 1 : n) }}
                    placeholder="1" mono />
                </Row>

                {/* ── Instruções de cobrança — Viacredi, Banrisul, Caixa (CNAB 240) e Itaú (CNAB 400) ── */}
                {(cnabForm.banco === 'viacredi' || cnabForm.banco === 'banrisul' || cnabForm.banco === 'caixa' || cnabForm.banco === 'itau') && (
                  <div className="border-t border-indigo-100 pt-3 space-y-3">
                    <p className="text-xs font-semibold text-indigo-700">
                      Instruções de cobrança ({cnabForm.banco === 'banrisul' ? 'Banrisul' : cnabForm.banco === 'itau' ? 'Itaú' : cnabForm.banco === 'caixa' ? 'Caixa Econômica Federal' : 'Viacredi/AILOS'})
                    </p>

                    {/* Juros de mora */}
                    <div className="grid grid-cols-2 gap-3">
                      <Row label="Juros de mora">
                        <select value={cnabForm.mora_cod ?? (cnabForm.banco === 'itau' ? '0' : '3')} onChange={e => cnabFormSet('mora_cod', e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                          {cnabForm.banco === 'itau'
                            ? <><option value="0">Sem juros</option><option value="1">Valor fixo por dia (R$)</option><option value="2">Taxa mensal (%)</option></>
                            : <><option value="3">Dispensado (sem juros)</option><option value="1">Valor fixo por dia (R$)</option><option value="2">Taxa mensal (%)</option></>
                          }
                        </select>
                      </Row>
                      {(cnabForm.mora_cod === '1' || cnabForm.mora_cod === '2') && (
                        <Row label={cnabForm.mora_cod === '1' ? 'Valor por dia (R$)' : 'Taxa mensal (%)'}>
                          <Inp value={cnabForm.mora_val || ''}
                            onChange={e => cnabFormSet('mora_val', e.target.value.replace(/[^0-9.,]/g, ''))}
                            placeholder={cnabForm.mora_cod === '1' ? '0.50' : '2.00'} mono />
                        </Row>
                      )}
                    </div>

                    {/* Protesto / Baixa — apenas CNAB 240 */}
                    {cnabForm.banco !== 'itau' && (<>
                    <div className="grid grid-cols-2 gap-3">
                      <Row label="Protesto automático">
                        <select value={cnabForm.protesto_cod ?? '3'} onChange={e => cnabFormSet('protesto_cod', e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                          <option value="3">Não protestar (isento)</option>
                          <option value="1">Protestar</option>
                          <option value="2">Negativar (Serasa)</option>
                        </select>
                      </Row>
                      {cnabForm.protesto_cod && !['0','3'].includes(cnabForm.protesto_cod) && (
                        <Row label="Prazo para protesto (dias)">
                          <Inp value={cnabForm.protesto_prazo || ''}
                            onChange={e => cnabFormSet('protesto_prazo', e.target.value.replace(/\D/g, '').slice(0, 2))}
                            placeholder="5" mono />
                        </Row>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <Row label="Baixa automática">
                        <select value={cnabForm.baixa_cod ?? '0'} onChange={e => cnabFormSet('baixa_cod', e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                          <option value="0">Não baixar</option>
                          <option value="1">Baixar automaticamente</option>
                          <option value="2">Devolver ao cedente</option>
                        </select>
                      </Row>
                      {cnabForm.baixa_cod && cnabForm.baixa_cod !== '0' && (
                        <Row label="Prazo para baixa (dias)">
                          <Inp value={cnabForm.baixa_prazo || ''}
                            onChange={e => cnabFormSet('baixa_prazo', e.target.value.replace(/\D/g, '').slice(0, 3))}
                            placeholder="30" mono />
                        </Row>
                      )}
                    </div>
                    </>)}

                    {/* Multa */}
                    <div className="grid grid-cols-2 gap-3">
                      <Row label="Multa por atraso">
                        <select value={cnabForm.multa_cod ?? '0'} onChange={e => cnabFormSet('multa_cod', e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                          <option value="0">Sem multa</option>
                          <option value="1">Valor fixo (R$)</option>
                          <option value="2">Percentual (%)</option>
                        </select>
                      </Row>
                      {cnabForm.multa_cod && cnabForm.multa_cod !== '0' && (
                        <Row label={cnabForm.multa_cod === '1' ? 'Valor fixo (R$)' : 'Percentual (%)'}>
                          <Inp value={cnabForm.multa_val || ''}
                            onChange={e => cnabFormSet('multa_val', e.target.value.replace(/[^0-9,.]/g, '').slice(0, 8))}
                            placeholder={cnabForm.multa_cod === '1' ? '10.00' : '2.00'} mono />
                        </Row>
                      )}
                    </div>

                    {/* Instrução no boleto */}
                    <Row label="Instrução no boleto (texto impresso para o pagador)">
                      <textarea
                        value={cnabForm.instrucao || ''}
                        onChange={e => cnabFormSet('instrucao', e.target.value.slice(0, 200))}
                        placeholder="Ex: Cobrar juros de 1% ao mês após o vencimento."
                        rows={2}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono" />
                      <p className="text-xs text-slate-400 mt-1">Máx. 200 caracteres. Deixe em branco para usar texto automático (competência + imóvel).</p>
                    </Row>
                  </div>
                )}

                <div className="flex gap-2 justify-end pt-1">
                  <button type="button" onClick={() => setCnabForm(null)}
                    className="px-4 py-1.5 text-sm text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-100 transition">
                    Cancelar
                  </button>
                  <button type="button"
                    onClick={() => {
                      const existe = f.cnabContas.find(c => c.id === cnabForm.id)
                      if (existe) {
                        set('cnabContas', f.cnabContas.map(c => c.id === cnabForm.id ? cnabForm : c))
                      } else {
                        set('cnabContas', [...f.cnabContas, cnabForm])
                      }
                      setCnabForm(null)
                    }}
                    className="px-4 py-1.5 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition">
                    Salvar conta
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>
      )}

      {/* ── Classificações de Desembolso ─────────────────── */}
      {tab === 'classificacoes' && isContabilidade && controlaGarantidora && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-100 rounded-2xl p-5 space-y-4">
            <h3 className="font-semibold text-slate-800 text-sm">🏷️ Classificações de Desembolso</h3>
            <p className="text-xs text-slate-400">Categorias disponíveis ao registrar ou importar desembolsos (ex.: Aluguel, Condomínio, IPTU, Manutenção, Outros).</p>

            {/* Adicionar nova */}
            <div className="flex gap-2">
              <input
                value={clsNovo}
                onChange={e => setClsNovo(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addCls()}
                placeholder="Nova classificação…"
                className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-400"/>
              <button
                onClick={addCls}
                disabled={clsSaving || !clsNovo.trim()}
                className="px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-700 disabled:opacity-40 transition">
                {clsSaving ? '…' : 'Adicionar'}
              </button>
            </div>

            {/* Lista */}
            {clsList.length === 0 ? (
              <p className="text-sm text-slate-400 py-4 text-center">Nenhuma classificação cadastrada ainda.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {clsList.map(cl => (
                  <li key={cl.id} className="flex items-center justify-between py-2.5">
                    <span className="text-sm text-slate-700 font-medium">{cl.nome}</span>
                    <button
                      onClick={() => deleteCls(cl.id)}
                      disabled={clsDeleting === cl.id}
                      className="text-xs text-red-400 hover:text-red-600 disabled:opacity-40 transition">
                      {clsDeleting === cl.id ? 'Removendo…' : 'Remover'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* ── Botão salvar ─────────────────────────────────── */}
      <div className={`flex justify-end mt-6 ${tab === 'classificacoes' ? 'hidden' : ''}`}>
        <button
          onClick={save}
          disabled={saving || saved}
          className={`px-6 py-2.5 rounded-xl font-semibold text-sm transition-colors ${
            saved
              ? 'bg-green-500 text-white cursor-default'
              : 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50'
          }`}>
          {saved ? '✓ Alterações salvas' : saving ? 'Salvando…' : 'Salvar alterações'}
        </button>
      </div>

    </div>
  )
}
