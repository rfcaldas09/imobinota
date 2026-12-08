import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import JSZip from 'jszip'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useSubscription } from '../contexts/SubscriptionContext'
import Lc116Picker from '../components/Lc116Picker'
import MonthPicker from '../components/MonthPicker'
import * as XLSX from 'xlsx'
import { CST_OPTIONS, CINDOP_OPTIONS, CST_MIGRATION } from '../lib/reforma-tributaria'
import { getReformaByLc116, CCLASSTRIB_OPTIONS } from '../lib/lc116-reforma'
import NbsPicker from '../components/NbsPicker'

// ── Ícones inline ──────────────────────────────────────────────────
const ic = (d, cls = '') => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" className={`w-4 h-4 ${cls}`}
    dangerouslySetInnerHTML={{ __html: d }} />
)
const IcPlus    = ({ c='' }) => ic('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>', c)
const IcX       = ({ c='' }) => ic('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>', c)
const IcSend    = ({ c='' }) => ic('<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>', c)
const IcEdit    = ({ c='' }) => ic('<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>', c)
const IcTrash   = ({ c='' }) => ic('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>', c)
const IcDoc     = ({ c='' }) => ic('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>', c)
const IcDownload= ({ c='' }) => ic('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>', c)
const IcBan     = ({ c='' }) => ic('<circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>', c)
const IcUpload  = ({ c='' }) => ic('<polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>', c)
const IcCode    = ({ c='' }) => ic('<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>', c)
const IcCopy    = ({ c='' }) => ic('<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', c)

// ── Helpers ────────────────────────────────────────────────────────
const digits  = v => v.replace(/\D/g, '')
const fmtBRL  = v => {
  const s = String(v || '')
  // Suporta formato BR ("36.640,00") e inglês/inteiro ("36640.00", "36640")
  const n = s.includes(',')
    ? parseFloat(s.replace(/\./g, '').replace(',', '.'))
    : parseFloat(s)
  return (isNaN(n) ? 0 : n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}
const fmtDate = d => d ? new Date(d).toLocaleDateString('pt-BR') : '—'
const nowMonth = () => new Date().toISOString().slice(0, 7)

const maskCpfCnpj = raw => {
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

// Padrão nacional — usado quando o perfil não tiver valor configurado
const NAT_RET_DEFAULT = { pIRRF: '1,50', pCSLL: '1,00', pCOFINS: '3,00', pPIS: '0,65', pINSS: '' }

// Constrói defaults de retenção a partir dos dados do perfil.
// Se o campo do perfil for null/undefined → usa padrão nacional.
// Se for 0 → respeita (sem retenção).
const mkRetDefaults = (profile) => ({
  pIRRF:   profile?.ret_irrf   != null ? String(profile.ret_irrf).replace('.', ',')   : NAT_RET_DEFAULT.pIRRF,
  pCSLL:   profile?.ret_csll   != null ? String(profile.ret_csll).replace('.', ',')   : NAT_RET_DEFAULT.pCSLL,
  pCOFINS: profile?.ret_cofins != null ? String(profile.ret_cofins).replace('.', ',') : NAT_RET_DEFAULT.pCOFINS,
  pPIS:    profile?.ret_pis    != null ? String(profile.ret_pis).replace('.', ',')    : NAT_RET_DEFAULT.pPIS,
  pINSS:   profile?.ret_inss   != null ? String(profile.ret_inss).replace('.', ',')   : NAT_RET_DEFAULT.pINSS,
})

const mkBlankForm = (retDefaults = NAT_RET_DEFAULT, reformaDefaults = {}, nfseDefaults = {}) => ({
  nome: '', cpfCnpj: '', email: '',
  valor: '', discriminacao: '', mesRef: nowMonth(), codLc116: '',
  // Endereço do tomador (obrigatório quando ISS é retido)
  tomaLogradouro: '', tomaNumero: '', tamaBairro: '', tamaCep: '', tamaCodMun: '', tamaMunNome: '',
  // Retenções — federais pré-preenchidas com defaults do perfil (ou padrão nacional)
  issRetido: false,
  ...retDefaults,
  // NFS-e por nota: município emissor e IM do prestador (pré-preenchidos com valores do perfil)
  prestMunicipioIbge:      nfseDefaults.municipioIbge      || '',
  prestInscricaoMunicipal: nfseDefaults.inscricaoMunicipal || '',
  // Local da prestação do serviço (cLocPrestacao no DPS) — separado do município emissor
  // Preenchido por-nota: município onde o serviço é prestado, quando diferente do município emissor
  locPrestacaoIbge: '', locPrestacaoNome: '',
  // Reforma Tributária (IBS/CBS) — informativos, pré-preenchidos com defaults do perfil
  nbs:        reformaDefaults.nbs        || '',
  cst:        reformaDefaults.cst        || '',
  cindop:     reformaDefaults.cindop     || '',
  cclasstrib: reformaDefaults.cclasstrib || '',
})

const maskPct = v => {
  const cleaned = v.replace(/[^\d,]/g, '').replace(/,+/g, ',')
  const [int, dec] = cleaned.split(',')
  if (dec !== undefined) return `${(int || '').slice(0, 3)},${dec.slice(0, 2)}`
  return (int || '').slice(0, 3)
}

const parsePct = v => parseFloat((v || '').replace(',', '.')) || 0

// Remove pontos de milhar e converte vírgula decimal → número
// Suporta formato BR ("36.640,00") e formato inglês/inteiro ("36640.00" ou "36640")
const parseBRL = v => {
  const s = String(v || '').trim()
  if (!s) return 0
  // Formato BR: tem vírgula como separador decimal → remove pontos de milhar, converte vírgula
  if (s.includes(',')) return parseFloat(s.replace(/\./g, '').replace(',', '.')) || 0
  // Formato inglês ou inteiro: sem vírgula → parseFloat direto (ponto é decimal, não milhar)
  return parseFloat(s) || 0
}

// Mask BRL: converte dígitos puros em "36.640,00"
const maskBRL = raw => {
  const d = raw.replace(/\D/g, '').replace(/^0+/, '') || '0'
  const cents = d.padStart(3, '0')
  const reais = cents.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${reais},${cents.slice(-2)}`
}

const calcRet  = (valor, pct) => {
  const v = parseBRL(valor)
  return v > 0 && pct > 0 ? (v * pct / 100) : 0
}
const fmtPct   = v => v > 0 ? v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%' : '—'

// ── Status badge ───────────────────────────────────────────────────
function StatusBadge({ status }) {
  const cfg = {
    emitida:   'bg-emerald-50 text-emerald-700',
    erro:      'bg-red-50 text-red-600',
    pendente:  'bg-amber-50 text-amber-700',
    cancelada: 'bg-slate-100 text-slate-500',
  }
  const labels = { emitida: 'Emitida', erro: 'Erro', pendente: 'Pendente', cancelada: 'Cancelada' }
  return (
    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${cfg[status] || 'bg-slate-100 text-slate-500'}`}>
      {labels[status] || status}
    </span>
  )
}

// 48h em ms — mesma janela do backend
const PRAZO_CANCEL_MS = 48 * 60 * 60 * 1000

// ── Modal: adicionar/editar tomador ────────────────────────────────
function TomadorModal({ initial, onSave, onClose, retDefaults, issAliquota = 0, reformaDefaults = {}, nfseDefaults = {}, saveLabel = 'Salvar', saveBusy = false }) {
  const [f, setF]       = useState(initial || mkBlankForm(retDefaults, reformaDefaults, nfseDefaults))
  const set = k => e   => setF(p => ({ ...p, [k]: e.target.value }))
  const setPct = k => e => setF(p => ({ ...p, [k]: maskPct(e.target.value) }))
  const [err, setErr]         = useState('')
  const [warnedNoCpf, setWarnedNoCpf] = useState(false)

  const valorNum = parseBRL(f.valor)

  // Calcula retenções em tempo real conforme valor digitado
  const retIRRF   = calcRet(f.valor, parsePct(f.pIRRF))
  const retCSLL   = calcRet(f.valor, parsePct(f.pCSLL))
  const retCOFINS = calcRet(f.valor, parsePct(f.pCOFINS))
  const retPIS    = calcRet(f.valor, parsePct(f.pPIS))
  const retINSS   = calcRet(f.valor, parsePct(f.pINSS))
  const totalRet  = retIRRF + retCSLL + retCOFINS + retPIS + retINSS
  const liquido   = valorNum - totalRet

  const [cepLoading, setCepLoading] = useState(false)
  const buscarCep = async cep => {
    const c = digits(cep)
    if (c.length !== 8) return
    setCepLoading(true)
    try {
      const r = await fetch(`https://viacep.com.br/ws/${c}/json/`)
      const d = await r.json()
      if (!d.erro) {
        setF(p => ({
          ...p,
          tomaLogradouro: d.logradouro || p.tomaLogradouro,
          tamaBairro:     d.bairro     || p.tamaBairro,
          tamaCodMun:     d.ibge       || p.tamaCodMun,
          tamaMunNome:    d.localidade || p.tamaMunNome,
        }))
      }
    } catch { /* silencia */ } finally { setCepLoading(false) }
  }

  // Re-dispara busca do CEP ao abrir modal com endereço incompleto (tamaCep preenchido mas tamaCodMun vazio)
  useEffect(() => {
    if (f.tamaCep && !f.tamaCodMun) {
      buscarCep(f.tamaCep)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Auto-marca ISS retido quando: tomador é PJ (CNPJ) + mesmo município do prestador + serviço médico (LC 4.xx)
  useEffect(() => {
    const isPj     = digits(f.cpfCnpj || '').length === 14
    const prestMun = nfseDefaults.municipioIbge || f.prestMunicipioIbge
    const sameMun  = f.tamaCodMun && prestMun && f.tamaCodMun === prestMun
    const isMedic  = /^0?4\./.test(f.codLc116 || '')
    if (isPj && sameMun && isMedic && !f.issRetido) {
      setF(p => ({ ...p, issRetido: true }))
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.cpfCnpj, f.tamaCodMun, f.codLc116])

  const handleSave = () => {
    if (!f.nome.trim())        { setErr('Informe o nome do tomador.'); return }
    const v = parseBRL(f.valor)
    if (!v || v <= 0)          { setErr('Informe o valor do serviço.'); return }
    if (!f.mesRef)             { setErr('Informe a competência.'); return }
    if (f.issRetido && !f.cpfCnpj.trim()) {
      setErr('CPF/CNPJ do tomador é obrigatório quando o ISS é retido pelo tomador.')
      return
    }
    if (f.issRetido && (!f.tamaCep.trim() || !f.tamaCodMun.trim() || !f.tomaLogradouro.trim() || !f.tamaBairro.trim())) {
      setErr('Endereço do tomador (CEP, logradouro, bairro) é obrigatório quando o ISS é retido.')
      return
    }
    // Aviso (não bloqueante) se CPF/CNPJ não preenchido: o tomador ficará sem identificação na nota
    if (!f.cpfCnpj.trim() && !warnedNoCpf) {
      setWarnedNoCpf(true)
      setErr('⚠️ Sem CPF/CNPJ o tomador não será identificado na nota fiscal. Clique em Adicionar novamente para confirmar assim mesmo.')
      return
    }
    setErr('')
    setWarnedNoCpf(false)
    // Salva como string mascarada BR ("36.640,00") para que parseBRL a leia corretamente depois
    onSave({ ...f, valor: maskBRL(String(Math.round(v * 100))) })
  }

  const TAX_FIELDS = [
    { key: 'pIRRF',   label: 'IRRF',   ret: retIRRF,   hint: 'Imposto de Renda Retido na Fonte' },
    { key: 'pCSLL',   label: 'CSLL',   ret: retCSLL,   hint: 'Contribuição Social sobre o Lucro Líquido' },
    { key: 'pCOFINS', label: 'COFINS', ret: retCOFINS, hint: 'Contribuição para o Financiamento da Seguridade Social' },
    { key: 'pPIS',    label: 'PIS',    ret: retPIS,    hint: 'Programa de Integração Social' },
    { key: 'pINSS',   label: 'INSS',   ret: retINSS,   hint: 'Previdência Social' },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg my-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-800">Tomador da NFS-e</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><IcX c="w-5 h-5"/></button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {/* ── Dados do tomador ── */}
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="text-xs font-medium text-slate-500 block mb-1">Nome / Razão Social *</label>
              <input value={f.nome} onChange={set('nome')} placeholder="Nome completo ou razão social"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"/>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-500 block mb-1">
                CPF / CNPJ {f.issRetido ? <span className="text-red-500">*</span> : <span className="font-normal text-slate-400">(opcional)</span>}
              </label>
              <input value={f.cpfCnpj}
                onChange={e => { setF(p => ({ ...p, cpfCnpj: maskCpfCnpj(e.target.value) })); setWarnedNoCpf(false); setErr('') }}
                placeholder={f.issRetido ? 'Obrigatório quando ISS é retido' : 'Recomendado — aparece na nota fiscal'}
                className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 font-mono ${f.issRetido && !f.cpfCnpj ? 'border-orange-300' : 'border-slate-200'}`}/>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-500 block mb-1">Competência *</label>
              <input type="month" value={f.mesRef} onChange={set('mesRef')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"/>
            </div>

            {/* Endereço do tomador — obrigatório quando ISS é retido, opcional quando identificado */}
            {(f.issRetido || f.cpfCnpj.trim()) && (
              <div className={`col-span-2 border rounded-xl p-3 space-y-2 ${f.issRetido ? 'border-orange-200 bg-orange-50' : 'border-slate-200 bg-slate-50'}`}>
                <p className={`text-xs font-semibold ${f.issRetido ? 'text-orange-700' : 'text-slate-600'}`}>
                  Endereço do tomador {f.issRetido ? <><span className="text-red-500">*</span> — exigido quando ISS é retido</> : '(opcional)'}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">CEP *</label>
                    <div className="relative">
                      <input value={f.tamaCep}
                        onChange={e => {
                          const v = e.target.value.replace(/\D/g,'').slice(0,8)
                          setF(p => ({ ...p, tamaCep: v }))
                          if (v.length === 8) buscarCep(v)
                        }}
                        placeholder="00000000" maxLength={8}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 font-mono pr-8"/>
                      {cepLoading && <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">…</span>}
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">
                      Município (código IBGE)
                      {f.tamaMunNome && <span className="ml-1 text-slate-400 font-normal normal-case">— {f.tamaMunNome}</span>}
                    </label>
                    <input
                      value={f.tamaCodMun}
                      onChange={e => setF(p => ({ ...p, tamaCodMun: e.target.value.replace(/\D/g, '').slice(0, 7) }))}
                      placeholder="Preenchido pelo CEP (ou insira manualmente)"
                      maxLength={7}
                      className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 font-mono text-xs ${
                        f.issRetido && !f.tamaCodMun ? 'border-red-300 bg-red-50' : 'border-slate-200'
                      }`}
                    />
                    {cepLoading && <p className="text-xs text-slate-400 mt-1">Buscando CEP…</p>}
                    {f.issRetido && !f.tamaCodMun && !cepLoading &&
                      <p className="text-xs text-red-500 mt-1">Obrigatório quando ISS é retido pelo tomador. Digite o CEP para preencher automaticamente.</p>
                    }
                  </div>
                  <div className="col-span-2">
                    <label className="text-xs font-medium text-slate-500 block mb-1">Logradouro *</label>
                    <input value={f.tomaLogradouro} onChange={set('tomaLogradouro')} placeholder="Rua, Avenida..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"/>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Número</label>
                    <input value={f.tomaNumero} onChange={set('tomaNumero')} placeholder="S/N"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"/>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Bairro *</label>
                    <input value={f.tamaBairro} onChange={set('tamaBairro')} placeholder="Bairro"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"/>
                  </div>
                </div>
              </div>
            )}
            <div>
              <label className="text-xs font-medium text-slate-500 block mb-1">E-mail (para envio do PDF)</label>
              <input type="email" value={f.email} onChange={set('email')} placeholder="cliente@email.com"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"/>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-500 block mb-1">Valor do serviço (R$) *</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400 pointer-events-none">R$</span>
                <input
                  value={f.valor}
                  onChange={e => {
                    // Extrai só dígitos do valor atual do input (evita acúmulo de dígitos
                    // ao editar um campo já mascarado como "36.640,00")
                    const raw = e.target.value.replace(/\D/g, '').slice(0, 9)
                    setF(p => ({ ...p, valor: maskBRL(raw) }))
                  }}
                  onFocus={e => e.target.select()}
                  placeholder="0,00"
                  inputMode="numeric"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 font-mono text-right"/>
              </div>
            </div>
            <div className="col-span-2">
              <label className="text-xs font-medium text-slate-500 block mb-1">Discriminação do serviço</label>
              <textarea value={f.discriminacao} onChange={set('discriminacao')}
                placeholder="Descreva o serviço prestado (aparece na nota fiscal)."
                rows={2}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 resize-none"/>
            </div>
            <div className="col-span-2">
              <Lc116Picker
                value={f.codLc116}
                onChange={v => {
                  const r = getReformaByLc116(v)
                  setF(p => ({
                    ...p,
                    codLc116: v,
                    ...(r ? { nbs: r.nbs, cindop: r.indop, cclasstrib: r.cclasstrib } : {}),
                  }))
                }}
                label="Código LC 116 (opcional)"
              />
            </div>
          </div>

          {/* ── Retenções ── sempre visível ── */}
          <div className="border border-slate-200 rounded-xl px-4 py-4 space-y-4">
            <p className="text-sm font-semibold text-slate-700">Retenções de Impostos</p>

            {/* ISS */}
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked={f.issRetido}
                onChange={e => setF(p => ({ ...p, issRetido: e.target.checked }))}
                className="mt-0.5 accent-indigo-600"/>
              <div>
                <p className="text-sm font-medium text-slate-700">ISS retido pelo tomador</p>
                <p className="text-xs text-slate-400 mt-0.5">O tomador desconta e recolhe o ISS diretamente à prefeitura</p>
              </div>
            </label>

            {/* Federais */}
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Retenções Federais</p>
              <div className="space-y-2">
                {TAX_FIELDS.map(({ key, label, ret, hint }) => (
                  <div key={key} className="flex items-center gap-2">
                    <span className="w-16 text-xs font-semibold text-slate-600 shrink-0">{label}</span>
                    <div className="relative flex-shrink-0">
                      <input
                        value={f[key]}
                        onChange={setPct(key)}
                        placeholder="0,00"
                        className="w-20 px-2 py-1.5 text-sm text-right border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 font-mono pr-6"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                    </div>
                    <span className="text-xs text-slate-400 flex-1 truncate" title={hint}>{hint}</span>
                    {ret > 0 && (
                      <span className="text-xs font-semibold text-red-600 shrink-0 min-w-[72px] text-right">
                        − {fmtBRL(ret)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Resumo */}
            {valorNum > 0 && (
              <div className="bg-slate-50 rounded-lg px-3 py-2.5 space-y-1 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Valor bruto</span>
                  <span className="font-semibold">{fmtBRL(valorNum)}</span>
                </div>
                {totalRet > 0 && (
                  <div className="flex justify-between text-red-600">
                    <span>Total de retenções federais</span>
                    <span className="font-semibold">− {fmtBRL(totalRet)}</span>
                  </div>
                )}
                {f.issRetido ? (
                  <div className="flex justify-between text-orange-600">
                    <span>ISS retido pelo tomador</span>
                    <span className="font-semibold">− {fmtBRL(valorNum * (issAliquota / 100))}</span>
                  </div>
                ) : issAliquota > 0 && valorNum > 0 ? (
                  <div className="flex justify-between text-blue-600">
                    <span>ISS próprio ({String(issAliquota).replace('.', ',')}%) — recolhido pelo prestador</span>
                    <span className="font-semibold">{fmtBRL(valorNum * (issAliquota / 100))}</span>
                  </div>
                ) : null}
                <div className="flex justify-between text-slate-900 font-bold border-t border-slate-200 pt-1 mt-1">
                  <span>Valor líquido estimado</span>
                  <span>{fmtBRL(liquido)}</span>
                </div>
              </div>
            )}
          </div>

          {/* ── Município emissor e IM do prestador (por nota) ── */}
          <div className="border border-indigo-200 bg-indigo-50 rounded-xl px-4 py-3 space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-indigo-700">🏙️ Município e Inscrição Municipal do Prestador</span>
              <span className="text-xs text-slate-400">(seu município, não do cliente)</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-500 block mb-1">IBGE do município emissor — <strong>seu</strong> município (7 dígitos)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={7}
                  value={f.prestMunicipioIbge}
                  onChange={e => setF(p => ({ ...p, prestMunicipioIbge: e.target.value.replace(/\D/g, '').slice(0, 7) }))}
                  placeholder="ex: 8105005"
                  className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white font-mono ${
                    nfseDefaults.municipioIbge && f.prestMunicipioIbge && f.prestMunicipioIbge !== nfseDefaults.municipioIbge
                      ? 'border-amber-400 bg-amber-50'
                      : 'border-slate-200'
                  }`}
                />
                {nfseDefaults.municipioIbge && f.prestMunicipioIbge && f.prestMunicipioIbge !== nfseDefaults.municipioIbge && (
                  <p className="text-xs text-amber-600 mt-1">⚠️ Diferente do perfil ({nfseDefaults.municipioIbge}). Corrija se não foi intencional.</p>
                )}
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500 block mb-1">Inscrição Municipal (IM)</label>
                <input
                  type="text"
                  value={f.prestInscricaoMunicipal}
                  onChange={e => setF(p => ({ ...p, prestInscricaoMunicipal: e.target.value }))}
                  placeholder="Deixe vazio se não exigido"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white"
                />
              </div>
            </div>
            <p className="text-[11px] text-indigo-600 leading-snug">
              Pré-preenchido com os valores do perfil. Altere por nota se o serviço for emitido em outro município.
              Deixe a IM vazia se o município não exigir (evita erro E0120).
            </p>
          </div>

          {/* ── Reforma Tributária (IBS/CBS) — informativos ── */}
          <div className="border border-violet-200 bg-violet-50 rounded-xl px-4 py-3 space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-violet-700">🏛️ Reforma Tributária — IBS/CBS</span>
            </div>
            {/* NBS */}
            <NbsPicker value={f.nbs} onChange={v => setF(p => ({ ...p, nbs: v }))} />
            {/* CST */}
            <div>
              <label className="text-xs font-medium text-slate-500 block mb-1">CST — Código de Situação Tributária</label>
              <select
                value={f.cst}
                onChange={e => setF(p => ({ ...p, cst: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-400 bg-white"
              >
                <option value="">— Selecione o CST —</option>
                {CST_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
            {/* cIndOp */}
            <div>
              <label className="text-xs font-medium text-slate-500 block mb-1">cIndOp — Indicador de Operação</label>
              <select
                value={f.cindop}
                onChange={e => setF(p => ({ ...p, cindop: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-400 bg-white"
              >
                <option value="">— Selecione o Indicador de Operação —</option>
                {CINDOP_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
            {/* cClassTrib */}
            <div>
              <label className="text-xs font-medium text-slate-500 block mb-1">cClassTrib — Classificação Tributária</label>
              <select
                value={f.cclasstrib}
                onChange={e => setF(p => ({ ...p, cclasstrib: e.target.value }))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-400 bg-white"
              >
                <option value="">— Selecione a Classificação Tributária —</option>
                {CCLASSTRIB_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* ── Local da Prestação do Serviço ── */}
          <div className="border border-teal-200 bg-teal-50 rounded-xl px-4 py-3 space-y-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-teal-700">📍 Local da Prestação do Serviço</span>
              <span className="text-xs text-slate-400">(onde o serviço foi realizado — campo cLocPrestacao)</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-500 block mb-1">IBGE do município (7 dígitos)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={7}
                  value={f.locPrestacaoIbge}
                  onChange={e => setF(p => ({ ...p, locPrestacaoIbge: e.target.value.replace(/\D/g, '').slice(0, 7) }))}
                  placeholder="Vazio = usa município emissor"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-400 bg-white font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-500 block mb-1">Nome do município</label>
                <input
                  type="text"
                  value={f.locPrestacaoNome}
                  onChange={e => setF(p => ({ ...p, locPrestacaoNome: e.target.value }))}
                  placeholder="Opcional"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-400 bg-white"
                />
              </div>
            </div>
            <p className="text-[11px] text-teal-700 leading-snug">
              Preencha quando o serviço foi realizado em município diferente do seu (ex: ambulatório em outra cidade).
              Deixe vazio para usar o município emissor ({nfseDefaults.municipioIbge || 'do perfil'}).
            </p>
          </div>

          {err && <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg">{err}</p>}
        </div>

        <div className="flex gap-2 px-6 pb-6">
          <button onClick={onClose} disabled={saveBusy}
            className="flex-1 py-2 border border-slate-200 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50">
            Cancelar
          </button>
          <button onClick={handleSave} disabled={saveBusy}
            className="flex-1 py-2 bg-indigo-600 text-white rounded-xl text-sm font-semibold hover:bg-indigo-700 disabled:opacity-60 flex items-center justify-center gap-2">
            {saveBusy
              ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"/> Processando...</>
              : saveLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Parser de planilha XLS → fila de emissão ──────────────────────
const COMP_COLS_UP = ['COMPETÊNCIA','COMPETENCIA','MÊS DE REFERÊNCIA','MES DE REFERENCIA','MÊS','MES','MESREF']

function parseXlsRows(data, fallbackMesRef, retDefaults = NAT_RET_DEFAULT) {
  return data.map((row, i) => {
    // Normaliza chaves para maiúsculas — aceita colunas em qualquer capitalização
    const r = Object.fromEntries(Object.entries(row).map(([k, v]) => [k.trim().toUpperCase(), v]))

    const nome = String(
      r['NOME COMPLETO DA PACIENTE'] ?? r['NOME COMPLETO'] ?? r['NOME'] ?? r['TOMADOR'] ?? r['RAZÃO SOCIAL'] ?? r['RAZAO SOCIAL'] ?? ''
    ).trim()

    const cpfCnpj = String(
      r['CPF DA PACIENTE'] ?? r['CPF/CNPJ'] ?? r['CPF'] ?? r['CNPJ'] ?? ''
    ).trim()

    const email = String(
      r['EMAIL PARA ENVIO DA NOTA FISCAL (SE HOUVER)'] ?? r['E-MAIL'] ?? r['EMAIL'] ?? ''
    ).trim()

    // Valor — aceita número ou string em formato BR
    let valorNum = 0
    const vRaw = r['VALOR (R$)'] ?? r['VALOR R$'] ?? r['VALOR'] ?? ''
    if (typeof vRaw === 'number') {
      valorNum = vRaw
    } else {
      const s = String(vRaw).replace(/[R$\s]/g, '')
      valorNum = parseFloat(s.replace(/\./g, '').replace(',', '.')) || 0
    }

    // Discriminação — concatena motivo + detalhe quando for "outro"
    const motivo       = String(r['MOTIVO DO PAGAMENTO:'] ?? r['MOTIVO DO PAGAMENTO'] ?? r['MOTIVO'] ?? r['DISCRIMINAÇÃO'] ?? r['DISCRIMINACAO'] ?? '').trim()
    const outroDetalhe = String(r['SE O FOR OUTRO, DESCREVA AQUI'] ?? r['DETALHE'] ?? '').trim()
    let discriminacao = motivo
    if (motivo.toLowerCase() === 'outro' && outroDetalhe) {
      discriminacao = outroDetalhe
    } else if (outroDetalhe && outroDetalhe !== motivo) {
      discriminacao = [motivo, outroDetalhe].filter(Boolean).join(' - ')
    }

    // Competência — busca coluna dedicada; senão usa fallback
    const compRaw = COMP_COLS_UP.reduce((f, c) => f || r[c] || '', '')
    let _mesRefFromSheet = null
    if (compRaw) {
      const s = String(compRaw).trim()
      if (/^\d{4}-\d{2}$/.test(s)) {
        _mesRefFromSheet = s
      } else if (/^\d{2}\/\d{4}$/.test(s)) {
        const [mm, yyyy] = s.split('/')
        _mesRefFromSheet = `${yyyy}-${mm}`
      }
    }

    // LC 116
    const lc116Raw = String(r['CÓDIGO SERVIÇO LC 116'] ?? r['CODIGO SERVICO LC 116'] ?? r['LC 116'] ?? r['LC116'] ?? r['LLC116'] ?? r['LC-116'] ?? '').trim()
    const codLc116 = lc116Raw ? lc116Raw.split(' - ')[0].trim() : ''

    // CEP do tomador
    const cepRaw = String(r['CEP'] ?? '').replace(/\D/g, '').padStart(8, '0')
    const tamaCep = cepRaw.replace(/^0+$/, '')

    return {
      _id:              i,
      _mesRefFromSheet,
      nome,
      cpfCnpj,
      email,
      valor:            valorNum > 0 ? maskBRL(String(Math.round(valorNum * 100))) : '',
      discriminacao,
      mesRef:           _mesRefFromSheet || fallbackMesRef,
      codLc116,
      issRetido:        false,
      ...retDefaults,
      tamaCep,
      tomaLogradouro: '', tomaNumero: '', tamaBairro: '', tamaCodMun: '', tamaMunNome: '',
      locPrestacaoIbge: '', locPrestacaoNome: '',
    }
  }).filter(r => r.nome && parseFloat(r.valor) > 0)
}

// ── Modal: importar de planilha XLS ───────────────────────────────
// ── Helpers OFX ──────────────────────────────────────────────────────────────
function parseOfxText(text) {
  // Extrai mês de referência do DTSTART  (ex: "20260701..." → "2026-07")
  const dtStartRaw = (text.match(/<DTSTART>(\d{6})/i) || [])[1] || ''
  const mesRef = dtStartRaw ? `${dtStartRaw.slice(0,4)}-${dtStartRaw.slice(4,6)}` : nowMonth()

  // Extrai todos os blocos <STMTTRN>…</STMTTRN>
  const blockRx = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi
  const txns = []
  let m
  while ((m = blockRx.exec(text)) !== null) {
    const b   = m[1]
    const get = tag => (b.match(new RegExp(`<${tag}>([^<\\n\\r]+)`, 'i')) || [])[1]?.trim() || ''
    const type = get('TRNTYPE')
    if (type !== 'CREDIT') continue
    const amount = parseFloat(get('TRNAMT').replace(',', '.')) || 0
    if (amount <= 0) continue
    const memo = get('MEMO')
    // MEMO: "RECEBIMENTO PIX-PIX_CRED  61550141000172 YELUM SEGUROS S A"
    const cpfCnpjMatch = memo.match(/\b(\d{11}|\d{14})\b/)
    const cnpj = cpfCnpjMatch ? cpfCnpjMatch[1] : ''
    const nome = cnpj
      ? memo.slice(memo.indexOf(cnpj) + cnpj.length).trim()
      : memo.replace(/^[^-]+-[^-]+-\s*/i, '').trim()
    txns.push({ cnpj, nome, amount })
  }

  // Agrupa por CNPJ (ou nome se CNPJ ausente)
  const map = new Map()
  for (const t of txns) {
    const key = t.cnpj || t.nome
    if (!map.has(key)) map.set(key, { cnpj: t.cnpj, nome: t.nome, total: 0, count: 0 })
    const g = map.get(key)
    g.total += t.amount
    g.count += 1
    if (!g.nome && t.nome) g.nome = t.nome
  }

  return { mesRef, groups: [...map.values()] }
}

function fmtCnpj(s) {
  if (!s) return ''
  if (s.length === 14) return s.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  if (s.length === 11) return s.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  return s
}

function ImportOfxModal({ onImport, onClose, defaultLc116 = '' }) {
  const [step,          setStep]          = useState('upload')
  const [mesRef,        setMesRef]        = useState(nowMonth())
  const [discriminacao, setDiscriminacao] = useState('')
  const [lc116,         setLc116]         = useState(defaultLc116)
  const [grupos,        setGrupos]        = useState([])       // grupos por CNPJ
  const [nomes,         setNomes]         = useState({})       // {cnpj: nomeEditado}
  const [selectedKeys,  setSelectedKeys]  = useState(new Set())
  const [fileName,      setFileName]      = useState('')
  const [err,           setErr]           = useState('')
  const [dragOver,      setDragOver]      = useState(false)
  const fileRef = useRef(null)

  const processFile = file => {
    if (!file) return
    setErr('')
    const reader = new FileReader()
    reader.onload = e => {
      try {
        // OFX pode ser latin-1; tenta UTF-8 primeiro, fallback visual apenas
        const text = e.target.result
        const { mesRef: mfx, groups } = parseOfxText(text)
        if (!groups.length) { setErr('Nenhum recebimento (CREDIT) encontrado no arquivo OFX.'); return }
        setMesRef(mfx)
        setGrupos(groups)
        // Sugestão de discriminação com mês por extenso
        const [ano, mes] = mfx.split('-')
        const meses = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro']
        setDiscriminacao(`Comissão de corretagem - ${meses[parseInt(mes,10)-1]}/${ano}`)
        const nomesInit = {}
        const keys = new Set()
        groups.forEach(g => { nomesInit[g.cnpj || g.nome] = g.nome; keys.add(g.cnpj || g.nome) })
        setNomes(nomesInit)
        setSelectedKeys(keys)
        setFileName(file.name)
        setStep('preview')
      } catch (ex) { setErr('Erro ao ler OFX: ' + ex.message) }
    }
    reader.readAsText(file, 'latin1')
  }

  const toggleKey = key => setSelectedKeys(prev => {
    const next = new Set(prev)
    next.has(key) ? next.delete(key) : next.add(key)
    return next
  })

  const handleImport = () => {
    const rows = grupos
      .filter(g => selectedKeys.has(g.cnpj || g.nome))
      .map(g => ({
        _id:          crypto.randomUUID?.() || Math.random().toString(36).slice(2),
        nome:         nomes[g.cnpj || g.nome] || g.nome,
        cpfCnpj:      g.cnpj ? fmtCnpj(g.cnpj) : '',
        email:        '',
        valor:        maskBRL(String(Math.round(g.total * 100))),
        mesRef,
        discriminacao,
        codLc116:     lc116,
        issRetido:    false,
        tamaCep: '', tomaLogradouro: '', tomaNumero: '', tamaBairro: '', tamaCodMun: '', tamaMunNome: '',
        pIRRF: '', pCSLL: '', pCOFINS: '', pPIS: '', pINSS: '',
        prestMunicipioIbge: '', prestInscricaoMunicipal: null,
        locPrestacaoIbge: '', locPrestacaoNome: '',
      }))
    onImport(rows)
  }

  // ── Upload step ───────────────────────────────────────────────
  if (step === 'upload') return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-800">Importar NFS-e de extrato OFX</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl leading-none">×</button>
        </div>
        <p className="text-xs text-slate-500">
          Selecione o arquivo <strong>.ofx</strong> exportado do seu banco. Apenas os <strong>recebimentos (créditos)</strong> serão importados, agrupados por CNPJ do pagador.
        </p>
        <div
          onDragOver={e => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); processFile(e.dataTransfer.files[0]) }}
          onClick={() => fileRef.current?.click()}
          className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors ${dragOver ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200 hover:border-indigo-300'}`}>
          <p className="text-sm font-medium text-slate-600">Arraste o arquivo OFX aqui</p>
          <p className="text-xs text-slate-400 mt-1">ou clique para selecionar</p>
          <input ref={fileRef} type="file" accept=".ofx,.OFX" className="hidden"
            onChange={e => processFile(e.target.files[0])}/>
        </div>
        {err && <p className="text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2">{err}</p>}
      </div>
    </div>
  )

  // ── Preview step ──────────────────────────────────────────────
  const totalSelecionado = grupos
    .filter(g => selectedKeys.has(g.cnpj || g.nome))
    .reduce((s, g) => s + g.total, 0)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-800">Revisão — {fileName}</h2>
            <p className="text-xs text-slate-400 mt-0.5">{grupos.length} seguradora(s) encontrada(s) · apenas créditos</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl leading-none">×</button>
        </div>

        {/* Campos globais */}
        <div className="px-6 py-4 border-b border-slate-100 grid grid-cols-2 gap-3 shrink-0">
          <div>
            <label className="text-xs font-medium text-slate-500 block mb-1">Competência (mês/ano)</label>
            <input type="month" value={mesRef} onChange={e => setMesRef(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"/>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-500 block mb-1">Código LC 116</label>
            <input value={lc116} onChange={e => setLc116(e.target.value)}
              placeholder="ex: 6.04" maxLength={10}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 font-mono"/>
          </div>
          <div className="col-span-2">
            <label className="text-xs font-medium text-slate-500 block mb-1">Discriminação do serviço (aplicada a todas as notas)</label>
            <input value={discriminacao} onChange={e => setDiscriminacao(e.target.value)}
              placeholder="Comissão de corretagem - julho/2026"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"/>
          </div>
        </div>

        {/* Tabela de grupos */}
        <div className="overflow-y-auto flex-1">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white border-b border-slate-100">
              <tr className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                <th className="px-4 py-2.5 w-10">
                  <input type="checkbox"
                    checked={selectedKeys.size === grupos.length}
                    onChange={() => setSelectedKeys(
                      selectedKeys.size === grupos.length ? new Set() : new Set(grupos.map(g => g.cnpj || g.nome))
                    )}
                    className="accent-indigo-600"/>
                </th>
                <th className="px-4 py-2.5 text-left">Nome (editável)</th>
                <th className="px-4 py-2.5 text-left">CNPJ/CPF</th>
                <th className="px-3 py-2.5 text-center">Lançamentos</th>
                <th className="px-4 py-2.5 text-right">Total (R$)</th>
              </tr>
            </thead>
            <tbody>
              {grupos.map(g => {
                const key = g.cnpj || g.nome
                const sel = selectedKeys.has(key)
                return (
                  <tr key={key} className={`border-t border-slate-50 ${sel ? '' : 'opacity-40'}`}>
                    <td className="px-4 py-3 text-center">
                      <input type="checkbox" checked={sel} onChange={() => toggleKey(key)} className="accent-indigo-600"/>
                    </td>
                    <td className="px-4 py-3">
                      <input
                        value={nomes[key] || ''}
                        onChange={e => setNomes(p => ({ ...p, [key]: e.target.value }))}
                        className="w-full px-2 py-1 text-sm border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-indigo-400"/>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">{fmtCnpj(g.cnpj)}</td>
                    <td className="px-3 py-3 text-center text-xs text-slate-500">{g.count}</td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-800">
                      {g.total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <p className="text-sm text-slate-600">
            <span className="font-semibold">{selectedKeys.size}</span> nota(s) · Total:{' '}
            <span className="font-semibold">R$ {totalSelecionado.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
          </p>
          <div className="flex gap-2">
            <button onClick={onClose}
              className="px-4 py-2 text-sm text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-50">
              Cancelar
            </button>
            <button onClick={handleImport} disabled={selectedKeys.size === 0}
              className="px-4 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-40">
              Adicionar {selectedKeys.size} à fila
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function ImportXlsModal({ onImport, onClose, retDefaults = NAT_RET_DEFAULT }) {
  const [step, setStep]           = useState('upload')
  const [defaultMes, setDefaultMes] = useState(nowMonth())
  const [rows, setRows]           = useState([])
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [fileName, setFileName]   = useState('')
  const [dragOver, setDragOver]   = useState(false)
  const [parseErr, setParseErr]   = useState('')
  const [cepLoading, setCepLoading] = useState(false)
  const fileRef = useRef(null)

  const processFile = file => {
    if (!file) return
    setParseErr('')
    const reader = new FileReader()
    reader.onload = async e => {
      try {
        const wb = XLSX.read(e.target.result, { type: 'array', cellDates: true })
        const ws = wb.Sheets[wb.SheetNames[0]]
        const data = XLSX.utils.sheet_to_json(ws, { defval: '' })
        if (!data.length) { setParseErr('Planilha vazia ou sem dados.'); return }
        const parsed = parseXlsRows(data, defaultMes, retDefaults)
        if (!parsed.length) {
          setParseErr('Nenhuma linha válida encontrada. Verifique se a planilha tem colunas "Nome" e "Valor".')
          return
        }
        setRows(parsed)
        setSelectedIds(new Set(parsed.map(r => r._id)))
        setFileName(file.name)
        setStep('preview')

        // Lookup ViaCEP em background para linhas com CEP
        const cepsParaLookup = parsed.filter(r => r.tamaCep)
        if (cepsParaLookup.length) {
          setCepLoading(true)
          const enriched = await Promise.all(parsed.map(async row => {
            if (!row.tamaCep) return row
            try {
              const res = await fetch(`https://viacep.com.br/ws/${row.tamaCep}/json/`)
              const d = await res.json()
              if (!d.erro) return {
                ...row,
                tomaLogradouro: d.logradouro || '',
                tamaBairro:     d.bairro     || '',
                tamaCodMun:     d.ibge        || '',
                tamaMunNome:    d.localidade  || '',
              }
            } catch { /* silencia */ }
            return row
          }))
          setRows(enriched)
          setCepLoading(false)
        }
      } catch (err) { setParseErr('Erro ao ler arquivo: ' + err.message) }
    }
    reader.readAsArrayBuffer(file)
  }

  const allSelected  = rows.length > 0 && selectedIds.size === rows.length
  const noneSelected = selectedIds.size === 0

  const toggleAll = () =>
    allSelected ? setSelectedIds(new Set()) : setSelectedIds(new Set(rows.map(r => r._id)))

  const toggleRow = id => setSelectedIds(prev => {
    const next = new Set(prev)
    next.has(id) ? next.delete(id) : next.add(id)
    return next
  })

  const handleImport = () => {
    const toImport = rows
      .filter(r => selectedIds.has(r._id))
      .map(r => ({ ...r, mesRef: r._mesRefFromSheet || defaultMes }))
    onImport(toImport)
  }

  // ── Upload step ───────────────────────────────────────────────
  if (step === 'upload') return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-800">Importar NFS-e de planilha</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><IcX c="w-5 h-5"/></button>
        </div>

        <div className="px-6 py-5 space-y-5">
          {/* Mês de competência padrão */}
          <div>
            <label className="text-xs font-medium text-slate-500 block mb-1">Mês de competência padrão</label>
            <input type="month" value={defaultMes} onChange={e => setDefaultMes(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"/>
            <p className="text-xs text-slate-400 mt-1">Usado para linhas sem coluna "Competência" na planilha.</p>
          </div>

          {/* Drop zone */}
          <div
            onDragOver={e => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => { e.preventDefault(); setDragOver(false); processFile(e.dataTransfer.files[0]) }}
            onClick={() => fileRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors select-none ${
              dragOver ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200 hover:border-indigo-300 hover:bg-slate-50'
            }`}>
            <IcUpload c="w-8 h-8 mx-auto mb-3 text-slate-300"/>
            <p className="text-sm font-medium text-slate-600">Arraste o arquivo aqui</p>
            <p className="text-xs text-slate-400 mt-1">ou clique para selecionar</p>
            <p className="text-xs text-slate-300 mt-2">.xlsx · .xls</p>
          </div>
          <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden"
            onChange={e => processFile(e.target.files[0])}/>

          {/* Colunas aceitas */}
          <details className="group">
            <summary className="text-xs font-semibold text-indigo-600 cursor-pointer select-none list-none flex items-center gap-1 hover:text-indigo-800">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                className="w-3.5 h-3.5 transition-transform group-open:rotate-90"><polyline points="9 18 15 12 9 6"/></svg>
              Ver colunas aceitas na planilha
            </summary>
            <div className="mt-2 rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-[11px] text-slate-600 space-y-2">
              {[
                { label: 'Nome *',         cols: 'Nome Completo da Paciente, Nome Completo, Nome, Tomador, Razão Social' },
                { label: 'Valor *',        cols: 'Valor (R$), Valor R$, Valor' },
                { label: 'CPF / CNPJ',     cols: 'CPF da Paciente, CPF/CNPJ, CPF, CNPJ' },
                { label: 'E-mail',         cols: 'Email para envio da nota fiscal (se houver), E-mail, Email' },
                { label: 'Discriminação',  cols: 'Motivo do Pagamento:, Motivo do Pagamento, Motivo, Discriminação, Detalhe' },
                { label: 'Competência',    cols: 'Competência, Competencia, Mês de referência, Mês, Mes (formato MM/AAAA ou AAAA-MM)' },
                { label: 'LC 116',         cols: 'Código Serviço LC 116, LC 116, LC116, LLC116, LC-116' },
                { label: 'CEP tomador',    cols: 'CEP (preenche endereço automaticamente via ViaCEP)' },
              ].map(({ label, cols }) => (
                <div key={label} className="flex gap-2">
                  <span className="font-semibold text-slate-700 whitespace-nowrap w-32 shrink-0">{label}</span>
                  <span className="text-slate-500">{cols}</span>
                </div>
              ))}
              <p className="pt-1 text-slate-400">Os nomes das colunas não precisam estar em maiúsculas. * obrigatório.</p>
            </div>
          </details>

          {parseErr && (
            <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg">{parseErr}</p>
          )}
        </div>

        <div className="px-6 pb-6">
          <button onClick={onClose}
            className="w-full py-2 border border-slate-200 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-50">
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )

  // ── Preview step ──────────────────────────────────────────────
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl my-auto">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-800">Revisão da importação</h2>
            <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-1.5">
              {fileName}
              {cepLoading && <><span className="w-3 h-3 border-2 border-slate-300 border-t-indigo-500 rounded-full animate-spin inline-block"/><span>buscando CEPs…</span></>}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><IcX c="w-5 h-5"/></button>
        </div>

        {/* Controls bar */}
        <div className="px-6 py-3 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3 bg-slate-50">
          <div className="flex items-center gap-3">
            <label className="text-xs font-medium text-slate-500">Competência padrão</label>
            <input type="month" value={defaultMes} onChange={e => setDefaultMes(e.target.value)}
              className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white"/>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={toggleAll}
              className="text-xs font-semibold text-indigo-600 hover:underline">
              {allSelected ? 'Desmarcar todos' : 'Selecionar todos'}
            </button>
            <span className="text-xs font-semibold bg-indigo-100 text-indigo-700 px-2.5 py-1 rounded-full">
              {selectedIds.size} de {rows.length} selecionadas
            </span>
          </div>
        </div>

        {/* Table */}
        <div className="max-h-[50vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white z-10 border-b border-slate-100">
              <tr className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                <th className="px-4 py-2.5 w-10">
                  <input type="checkbox" checked={allSelected} onChange={toggleAll} className="accent-indigo-600"/>
                </th>
                <th className="px-3 py-2.5 text-left">Nome</th>
                <th className="px-3 py-2.5 text-left">CPF</th>
                <th className="px-3 py-2.5 text-left">Competência</th>
                <th className="px-3 py-2.5 text-right">Valor</th>
                <th className="px-3 py-2.5 text-left">Discriminação</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const checked     = selectedIds.has(row._id)
                const mesDisplay  = row._mesRefFromSheet || defaultMes
                return (
                  <tr key={row._id} onClick={() => toggleRow(row._id)}
                    className={`border-t border-slate-50 cursor-pointer transition-colors ${
                      checked ? 'hover:bg-slate-50/50' : 'opacity-40 hover:opacity-60 bg-slate-50'
                    }`}>
                    <td className="px-4 py-2.5 text-center" onClick={e => e.stopPropagation()}>
                      <input type="checkbox" checked={checked} onChange={() => toggleRow(row._id)}
                        className="accent-indigo-600"/>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-slate-800 truncate max-w-[190px]">{row.nome}</p>
                      {row.email && <p className="text-xs text-slate-400 truncate max-w-[190px]">{row.email}</p>}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-slate-500">{row.cpfCnpj || '—'}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">
                      {mesDisplay}
                      {row._mesRefFromSheet && (
                        <span className="ml-1 text-indigo-400 font-medium">(planilha)</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-slate-800 whitespace-nowrap">
                      {fmtBRL(row.valor)}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-500 max-w-[160px]">
                      <span className="truncate block" title={row.discriminacao}>
                        {row.discriminacao || '—'}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* Nota */}
        <p className="text-xs text-slate-400 px-6 pt-4">
          💡 Retenções federais padrão (IRRF, CSLL, COFINS, PIS) serão aplicadas a todas as linhas importadas. ISS não retido.
        </p>

        {/* Footer buttons */}
        <div className="flex gap-2 px-6 py-5 border-t border-slate-100 mt-2">
          <button onClick={() => setStep('upload')}
            className="px-4 py-2 border border-slate-200 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-50">
            ← Voltar
          </button>
          <button onClick={handleImport} disabled={noneSelected}
            className="flex-1 py-2 bg-indigo-600 text-white rounded-xl text-sm font-semibold hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed">
            Importar selecionadas ({selectedIds.size})
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Painel de progresso da emissão ─────────────────────────────────
function EmissaoProgress({ items, results, current, done }) {
  const [expanded, setExpanded] = useState(null)
  const total    = items.length
  const finished = results.length
  const pct      = total > 0 ? Math.round((finished / total) * 100) : 0

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 mb-6">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-slate-800 text-sm">
          {done ? '✅ Emissão concluída' : '⚡ Emitindo notas…'}
        </h3>
        <span className="text-xs text-slate-400">{finished}/{total}</span>
      </div>
      <div className="h-2 bg-slate-100 rounded-full overflow-hidden mb-4">
        <div className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all duration-500"
          style={{ width: `${pct}%` }}/>
      </div>
      <div className="space-y-2">
        {items.map((item, i) => {
          const res        = results.find(r => r.index === i)
          const isCurrent  = current === i && !res
          const isPending  = !res && !isCurrent
          const isExpanded = expanded === i

          return (
            <div key={i}>
              <div className="flex items-center justify-between text-sm gap-2">
                <span className="text-slate-700 truncate">{item.nome}</span>
                <span className={`flex-shrink-0 font-medium ${
                  res?.ok    ? 'text-emerald-600' :
                  res?.erro  ? 'text-red-500 cursor-pointer hover:underline' :
                  isCurrent  ? 'text-amber-500' : 'text-slate-300'
                }`}
                  onClick={() => res?.erro && setExpanded(isExpanded ? null : i)}
                  title={res?.erro ? 'Clique para ver o erro completo' : undefined}
                >
                  {res?.ok      ? `✅ NFS-e ${res.numero || ''} emitida com sucesso!` :
                   res?.erro    ? `❌ ${res.erro.length > 80 ? res.erro.slice(0, 80) + '…' : res.erro}` :
                   isCurrent    ? '⏳ Emitindo…' : '—'}
                </span>
              </div>
              {res?.erro && isExpanded && (
                <div className="mt-1 ml-0 text-xs text-red-600 bg-red-50 rounded-lg px-3 py-2 break-all">
                  {res.erro}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Página principal ───────────────────────────────────────────────
export default function NfseAvulsa() {
  const { user, isContabilidade } = useAuth()
  const { isActive: planAtivo = true } = useSubscription() ?? {}
  const lsKey = user ? `nfsa_pending_${user.id}` : null  // rascunho sempre do usuário logado

  // ── Dropdown de afiliados (visível só para usuários contabilidade) ──
  const [affiliates, setAffiliates] = useState([])
  const [activeUserId, setActiveUserId] = useState(null) // null = próprio usuário
  const effectiveUserId = activeUserId ?? user?.id

  // Carrega lista de afiliados se for contabilidade
  useEffect(() => {
    if (!user || !isContabilidade) return
    supabase.from('profiles')
      .select('id, company_name, cnpj')
      .eq('parent_user_id', user.id)
      .then(({ data }) => setAffiliates(data || []))
  }, [user, isContabilidade])

  // Defaults de retenção do perfil do usuário
  const [retDefaults, setRetDefaults] = useState(NAT_RET_DEFAULT)
  const [issAliquota, setIssAliquota] = useState(0) // alíquota ISS próprio do perfil (%)
  const [reformaDefaults, setReformaDefaults] = useState({}) // NBS/CST/cIndOp/cClassTrib do perfil
  const [nfseDefaults, setNfseDefaults] = useState({}) // município e IM do prestador (defaults por nota)
  const [profileLc116, setProfileLc116] = useState('')  // código LC116 padrão do perfil
  const [profileLoading, setProfileLoading] = useState(false)  // carregando perfil do afiliado
  useEffect(() => {
    if (!effectiveUserId) return
    // Limpa os defaults imediatamente ao trocar de usuário,
    // para evitar que o modal abra com valores do usuário anterior.
    setReformaDefaults({})
    setNfseDefaults({})
    setRetDefaults(NAT_RET_DEFAULT)
    setIssAliquota(0)
    setProfileLc116('')
    setProfileLoading(true)
    supabase.from('profiles')
      .select('ret_irrf, ret_csll, ret_cofins, ret_pis, ret_inss, aliquota_iss, nfse_nbs, nfse_cst, nfse_cindop, nfse_cclasstrib, nfse_municipio_ibge, inscricao_municipal, nfse_codigo_servico, nfse_provedor, focus_homologacao')
      .eq('id', effectiveUserId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setRetDefaults(mkRetDefaults(data))
          setIssAliquota(parseFloat(data.aliquota_iss || 0) || 0)
          // Migração automática: CST antigo (2 dígitos ex: '01') → novo (3 dígitos ex: '000')
          const savedCst = data.nfse_cst || ''
          const migratedCst = savedCst.length === 2 ? (CST_MIGRATION[savedCst] || '') : savedCst
          setReformaDefaults({
            nbs:        data.nfse_nbs        || '',
            cst:        migratedCst,
            cindop:     data.nfse_cindop     || '',
            cclasstrib: data.nfse_cclasstrib || '',
          })
          setNfseDefaults({
            municipioIbge:      data.nfse_municipio_ibge      || '',
            inscricaoMunicipal: data.inscricao_municipal       || '',
            nfseProvedor:       data.nfse_provedor             || 'sefin',
            focusHomologacao:   !!data.focus_homologacao,
          })
          setProfileLc116(data.nfse_codigo_servico || '')
        }
        setProfileLoading(false)
      })
  }, [effectiveUserId])

  // Fila de tomadores pendentes (persiste em localStorage)
  const [pending, setPending]       = useState([])
  const [showModal, setShowModal]   = useState(false)
  const [editIdx, setEditIdx]       = useState(null)
  const [showImportModal,    setShowImportModal]    = useState(false)
  const [showImportOfxModal, setShowImportOfxModal] = useState(false)
  const [selectedPending, setSelectedPending] = useState(new Set())

  // Estado de emissão em lote
  const [emitting, setEmitting]       = useState(false)
  const [emitSnapshot, setEmitSnapshot] = useState([])   // cópia de `pending` no momento do disparo
  const [emitResults, setEmitResults] = useState([])
  const [emitCurrent, setEmitCurrent] = useState(null)
  const [emitDone, setEmitDone]       = useState(false)
  const emitStopRef = useRef(false)  // sinaliza interrupção da fila

  // Histórico de avulsas emitidas
  const [history, setHistory]         = useState([])
  const [loadingHistory, setLoadingHistory] = useState(false)

  // Filtro de período do histórico
  const [histView, setHistView] = useState('mensal')
  const [histMes,  setHistMes]  = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [histAno,  setHistAno]  = useState(() => new Date().getFullYear())

  // ── localStorage ──────────────────────────────────────────────
  useEffect(() => {
    if (!lsKey) return
    try { setPending(JSON.parse(localStorage.getItem(lsKey) || '[]')) } catch {}
  }, [lsKey])

  useEffect(() => {
    if (!lsKey) return
    localStorage.setItem(lsKey, JSON.stringify(pending))
  }, [pending, lsKey])

  // ── Histórico ────────────────────────────────────────────────
  const HIST_PAGE_SIZE = 200
  const [histOffset, setHistOffset] = useState(0)
  const [histHasMore, setHistHasMore] = useState(false)

  const loadHistory = useCallback(async (offset = 0, append = false) => {
    if (!effectiveUserId) return
    setLoadingHistory(true)
    const { data } = await supabase
      .from('nfse_emissoes')
      .select('id, numero_nfse, numero_dps, tomador_nome, valor_servico, competencia, status, created_at, erro_msg, chave_acesso, cob_data_json, vencimento_boleto')
      .eq('user_id', effectiveUserId)
      .is('cobranca_id', null)
      .order('created_at', { ascending: false })
      .range(offset, offset + HIST_PAGE_SIZE - 1)
    const rows = data || []
    setHistory(prev => append ? [...prev, ...rows] : rows)
    setHistHasMore(rows.length === HIST_PAGE_SIZE)
    setHistOffset(offset)
    setLoadingHistory(false)
  }, [effectiveUserId])

  const loadMoreHistory = () => {
    const nextOffset = histOffset + HIST_PAGE_SIZE
    loadHistory(nextOffset, true)
  }

  useEffect(() => { loadHistory() }, [loadHistory])

  // ── Adicionar / Editar tomador ────────────────────────────────
  const handleSaveModal = item => {
    if (editIdx !== null) {
      setPending(p => p.map((x, i) => i === editIdx ? item : x))
    } else {
      setPending(p => [...p, item])
    }
    setShowModal(false)
    setEditIdx(null)
  }

  const handleRemove = idx => {
    setPending(p => p.filter((_, i) => i !== idx))
    setSelectedPending(s => { const n = new Set(s); n.delete(idx); return n })
  }

  const handleRemoveSelected = () => {
    setPending(p => p.filter((_, i) => !selectedPending.has(i)))
    setSelectedPending(new Set())
  }

  const allPendingSelected = pending.length > 0 && selectedPending.size === pending.length
  const toggleAllPending = () =>
    allPendingSelected
      ? setSelectedPending(new Set())
      : setSelectedPending(new Set(pending.map((_, i) => i)))
  const togglePendingRow = idx => setSelectedPending(s => {
    const n = new Set(s); n.has(idx) ? n.delete(idx) : n.add(idx); return n
  })

  // ── Importar linhas do XLS ────────────────────────────────────
  const handleImportRows = rows => {
    setPending(p => [...p, ...rows])
    setShowImportModal(false)
  }

  const handleEdit = idx => {
    setEditIdx(idx)
    setShowModal(true)
  }

  // ── Emissão em lote ───────────────────────────────────────────
  const handleEmitirTudo = async () => {
    if (!pending.length) return

    // ── Validação pré-voo: ISS retido exige endereço completo ──
    const semEndereco = pending
      .map((item, i) => ({ item, i }))
      .filter(({ item }) =>
        item.issRetido && (!item.tamaCodMun || !item.tomaLogradouro || !item.tamaCep)
      )
    if (semEndereco.length > 0) {
      const nomes = semEndereco.map(({ item }) => item.nome || 'Sem nome').join('\n• ')
      alert(
        `Não é possível emitir: os itens abaixo têm ISS retido pelo tomador mas ` +
        `falta endereço completo (CEP + Município IBGE + Logradouro).\n\n• ${nomes}\n\n` +
        `Clique no lápis para editar cada item e preencher o endereço.`
      )
      return
    }

    const snapshot = [...pending]   // congela a lista no momento do clique
    setEmitSnapshot(snapshot)
    setEmitting(true)
    setEmitResults([])
    setEmitDone(false)
    emitStopRef.current = false

    // Busca provedor sempre do banco antes de emitir — evita stale state / race condition
    const { data: provProfile } = await supabase
      .from('profiles')
      .select('nfse_provedor, focus_homologacao')
      .eq('id', effectiveUserId)
      .maybeSingle()
    const provedorFinal       = provProfile?.nfse_provedor   || nfseDefaults.nfseProvedor || 'sefin'
    const focusHomologFinal   = provProfile?.focus_homologacao ?? nfseDefaults.focusHomologacao ?? false

    const jwt = (await supabase.auth.getSession())?.data?.session?.access_token

    const delay = ms => new Promise(r => setTimeout(r, ms))

    for (let i = 0; i < snapshot.length; i++) {
      setEmitCurrent(i)
      const item = snapshot[i]
      try {
        const isFocus = (provedorFinal === 'focus')
        const emitFn  = isFocus ? 'nfse-emitir-focus' : 'nfse-emitir'
        const res = await fetch(`/.netlify/functions/${emitFn}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}),
          },
          body: JSON.stringify({
            userId:  effectiveUserId,
            cobId:   null,
            cobData: {
              tenant:          item.nome,
              cpf:             item.cpfCnpj,
              email:           item.email   || '',
              totalValue:      parseBRL(item.valor),
              mesRef:          item.mesRef,
              discriminacao:   item.discriminacao || null,
              codServicoLc116: item.codLc116 || null,
              retencoes: {
                tpRetISSQN: item.issRetido ? 2 : 1,
                pIRRF:   parsePct(item.pIRRF)   || null,
                pCSLL:   parsePct(item.pCSLL)   || null,
                pCOFINS: parsePct(item.pCOFINS) || null,
                pPIS:    parsePct(item.pPIS)    || null,
                pINSS:   parsePct(item.pINSS)   || null,
              },
              tomadorEnd: item.tamaCep && item.tamaCodMun ? {
                logradouro: item.tomaLogradouro || '',
                numero:     item.tomaNumero     || 'S/N',
                bairro:     item.tamaBairro     || '',
                cep:        item.tamaCep        || '',
                codMun:     item.tamaCodMun     || '',
                munNome:    item.tamaMunNome    || '',
              } : null,
              // Por nota: município emissor e IM do prestador (sobrepõem o perfil se preenchidos)
              prestMunicipioIbge:      item.prestMunicipioIbge      || null,
              prestInscricaoMunicipal: item.prestInscricaoMunicipal ?? null,
              // Local da prestação do serviço (cLocPrestacao) — vazio = usa município emissor
              locPrestacaoIbge: item.locPrestacaoIbge || null,
              // Reforma Tributária — NBS por nota (sobrepõe perfil quando preenchido)
              codNbs: item.nbs || null,
            },
            homologacao: isFocus ? focusHomologFinal : false,
          }),
        })
        const data = await res.json()
        if (res.ok && data.ok) {
          setEmitResults(p => [...p, { index: i, ok: true, numero: data.numeroDps || data.numeroNfse }])
        } else {
          setEmitResults(p => [...p, { index: i, ok: false, erro: data.error || 'Erro desconhecido' }])
        }
      } catch (e) {
        setEmitResults(p => [...p, { index: i, ok: false, erro: e.message }])
      }

      // Para aqui se o usuário clicou em Parar
      if (emitStopRef.current) break

      // Aguarda 2s entre notas para evitar rate limiting do SEFIN
      if (i < snapshot.length - 1) await delay(2000)
    }

    setEmitCurrent(null)
    setEmitDone(true)
    setEmitting(false)

    // Remove da fila somente os que foram emitidos com sucesso
    setEmitResults(prev => {
      const successIdx = new Set(prev.filter(r => r.ok).map(r => r.index))
      setPending(p => p.filter((_, i) => !successIdx.has(i)))
      return prev
    })

    // Aguarda 1.5s para o Supabase propagar as linhas antes de recarregar o histórico
    await delay(1500)
    loadHistory()
  }

  // ── Reprocessar / deletar nota com erro ─────────────────────
  const [reprocessingId, setReprocessingId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)

  // ── Replicar nota anterior ───────────────────────────────────
  const [replicarTarget,      setReplicarTarget]      = useState(null)  // formData pré-preenchido
  const [showReplicarPicker,  setShowReplicarPicker]  = useState(false)
  const [replicarPickerNotes, setReplicarPickerNotes] = useState([])
  const [loadingReplicarPicker, setLoadingReplicarPicker] = useState(false)

  const handleOpenReplicarPicker = async () => {
    setShowReplicarPicker(true)
    setLoadingReplicarPicker(true)
    // Calcula mês anterior a partir de hoje
    const hoje = new Date()
    const mesAnterior = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)
    const mesAnteriorStr = `${mesAnterior.getFullYear()}-${String(mesAnterior.getMonth() + 1).padStart(2, '0')}`
    const { data } = await supabase
      .from('nfse_emissoes')
      .select('id, numero_nfse, tomador_nome, valor_servico, competencia, status, cob_data_json')
      .eq('user_id', effectiveUserId)
      .is('cobranca_id', null)
      .eq('status', 'emitida')
      .eq('competencia', mesAnteriorStr)
      .not('cob_data_json', 'is', null)
      .order('created_at', { ascending: false })
      .limit(100)
    setReplicarPickerNotes(data || [])
    setLoadingReplicarPicker(false)
  }

  const handleReplicar = (em) => {
    if (!em.cob_data_json) {
      alert('Dados da emissão não disponíveis para replicar.')
      return
    }
    const cob = em.cob_data_json
    const ret = cob.retencoes || {}
    const te  = cob.tomadorEnd || {}
    const pctFmt = v => (v != null && v > 0) ? String(v).replace('.', ',') : ''

    setReplicarTarget({
      nome:            cob.tenant   || '',
      cpfCnpj:         cob.cpf      || '',
      email:           cob.email    || '',
      valor:           cob.totalValue > 0 ? maskBRL(String(Math.round(cob.totalValue * 100))) : '',
      discriminacao:   cob.discriminacao   || '',
      mesRef:          nowMonth(),   // ← mês atual, não o da nota original
      codLc116:        cob.codServicoLc116 || '',
      issRetido:       (ret.tpRetISSQN || 1) === 2,
      pIRRF:           pctFmt(ret.pIRRF),
      pCSLL:           pctFmt(ret.pCSLL),
      pCOFINS:         pctFmt(ret.pCOFINS),
      pPIS:            pctFmt(ret.pPIS),
      pINSS:           pctFmt(ret.pINSS),
      tomaLogradouro:  te.logradouro || '',
      tomaNumero:      te.numero     || '',
      tamaBairro:      te.bairro     || '',
      tamaCep:         te.cep        || '',
      tamaCodMun:      te.codMun     || '',
      tamaMunNome:     te.munNome    || '',
      prestMunicipioIbge:      cob.prestMunicipioIbge      || nfseDefaults.municipioIbge      || '',
      prestInscricaoMunicipal: cob.prestInscricaoMunicipal ?? nfseDefaults.inscricaoMunicipal ?? '',
      locPrestacaoIbge:  cob.locPrestacaoIbge || '',
      locPrestacaoNome:  '',
      nbs:        cob.codNbs || reformaDefaults.nbs        || '',
      cst:        reformaDefaults.cst        || '',
      cindop:     reformaDefaults.cindop     || '',
      cclasstrib: reformaDefaults.cclasstrib || '',
    })
  }

  // ── Corrigir e Reemitir ──────────────────────────────────────
  const [reemitirTarget, setReemitirTarget] = useState(null) // { em, formData }
  const [reemitirLoading, setReemitirLoading] = useState(false)

  const handleDeleteErro = async (em) => {
    if (!window.confirm(`Excluir registro de erro da nota "${em.tomador_nome}"? Esta ação não pode ser desfeita.`)) return
    setDeletingId(em.id)
    try {
      await supabase.from('nfse_emissoes').delete().eq('id', em.id)
      loadHistory()
    } catch (e) {
      alert('Erro ao excluir registro.')
    } finally {
      setDeletingId(null)
    }
  }

  // ── Seleção múltipla no histórico ────────────────────────────
  const [selectedHistIds, setSelectedHistIds] = useState(new Set())
  const [deletingSelected, setDeletingSelected] = useState(false)
  const [cnabGenerating, setCnabGenerating] = useState(false)
  const [cnabPickerOpen, setCnabPickerOpen] = useState(false)
  const [cnabContas, setCnabContas]         = useState([])  // carregado do perfil
  const [cnabModalOpen, setCnabModalOpen]   = useState(false)
  const [cnabVencimento, setCnabVencimento] = useState('')  // 'YYYY-MM-DD'
  const [cnabIncluirPdfs, setCnabIncluirPdfs] = useState(false) // incluir PDFs dos boletos no ZIP

  const toggleHistSelect = (id) => {
    setSelectedHistIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const handleDeleteSelected = async () => {
    if (selectedHistIds.size === 0) return
    if (!window.confirm(
      `Excluir ${selectedHistIds.size} registro(s) selecionado(s)? Esta ação não pode ser desfeita.`
    )) return
    setDeletingSelected(true)
    try {
      await supabase
        .from('nfse_emissoes')
        .delete()
        .in('id', [...selectedHistIds])
      setSelectedHistIds(new Set())
      loadHistory()
    } catch (e) {
      alert('Erro ao excluir registros.')
    } finally {
      setDeletingSelected(false)
    }
  }

  // ── Gerar arquivo CNAB (400 Bradesco ou 240 Viacredi/Banrisul) ─
  // Para Viacredi: empacota REM + PDFs individuais em um ZIP via jszip
  const handleGerarCNAB = async (contaId, vencimento, incluirPdfs = false) => {
    const emitidaIds = Array.from(selectedHistIds).filter(id => {
      const em = filteredHistory.find(e => e.id === id)
      return em && em.status === 'emitida'
    })
    if (!emitidaIds.length) {
      alert('Selecione pelo menos uma nota com status "emitida" para gerar o arquivo CNAB.')
      return
    }
    setCnabPickerOpen(false)
    setCnabModalOpen(false)
    setCnabGenerating(true)
    try {
      // ── 1. Gera arquivo CNAB ────────────────────────────────
      const res = await fetch('/.netlify/functions/cnab-gerar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: effectiveUserId, emissaoIds: emitidaIds, contaId, vencimento }),
      })
      const data = await res.json()
      if (!res.ok) {
        alert(`Erro ao gerar CNAB: ${data.error || 'Erro desconhecido'}`)
        return
      }
      const { cnabText, filename, totalTitulos, valorTotal } = data

      // Detecta se o banco suporta geração de PDF de boleto
      const contaSel  = cnabContas.find(c => c.id === contaId) || cnabContas[0]
      const bancoNorm = (contaSel?.banco || '').toLowerCase()
      const suportaPdf = bancoNorm === 'viacredi' || bancoNorm === 'bradesco' || bancoNorm === 'itau'

      if (!suportaPdf || !incluirPdfs) {
        // Sem PDFs: só baixa o CNAB (arquivo .txt/.rem)
        const blob = new Blob([cnabText], { type: 'text/plain;charset=ascii' })
        const url  = URL.createObjectURL(blob)
        const a    = document.createElement('a')
        a.href = url; a.download = filename
        document.body.appendChild(a); a.click()
        document.body.removeChild(a); URL.revokeObjectURL(url)
        alert(`Arquivo ${filename} gerado!\n${totalTitulos} título(s) · R$ ${Number(valorTotal).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`)
        return
      }

      // ── 2. Gera PDF individual por emissão (Viacredi + Bradesco) ──
      const pdfResults = await Promise.all(
        emitidaIds.map(async (emId) => {
          try {
            const r = await fetch('/.netlify/functions/boleto-pdf', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ userId: effectiveUserId, emissaoIds: [emId], contaId, vencimento }),
            })
            const d = await r.json()
            if (!r.ok || !d.pdfBase64) return { emId, error: d.error || 'Falha' }
            return { emId, pdfBase64: d.pdfBase64, filename: d.filename }
          } catch (e) {
            return { emId, error: e.message }
          }
        })
      )

      const pdfOk     = pdfResults.filter(p => p.pdfBase64)
      const pdfErrors = pdfResults.filter(p => p.error)

      // ── 3. Monta ZIP com REM + PDFs ─────────────────────────
      const JSZip = (await import('jszip')).default
      const zip   = new JSZip()

      zip.file(filename, cnabText, { binary: false })

      for (const p of pdfOk) {
        const em = filteredHistory.find(e => e.id === p.emId)
        const nf = em?.numero_nfse || em?.numero_dps || p.emId.slice(0, 8)
        // Converte base64 → Uint8Array
        const bin  = atob(p.pdfBase64)
        const buf  = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i)
        zip.file(`boleto_NF${nf}.pdf`, buf, { binary: true })
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' })
      const zipName = filename.replace(/\.(txt|rem)$/i, '') + '_boletos.zip'
      const url  = URL.createObjectURL(zipBlob)
      const a    = document.createElement('a')
      a.href = url; a.download = zipName
      document.body.appendChild(a); a.click()
      document.body.removeChild(a); URL.revokeObjectURL(url)

      const pdfMsg = pdfErrors.length
        ? `\n⚠️ ${pdfErrors.length} boleto(s) não gerado(s): ${pdfErrors.map(p => p.emId.slice(0,8)).join(', ')}`
        : `\n✅ ${pdfOk.length} boleto(s) PDF incluído(s) no ZIP`
      alert(`ZIP ${zipName} gerado!\n${totalTitulos} título(s) · R$ ${Number(valorTotal).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}${pdfMsg}`)

    } catch (err) {
      alert(`Erro ao gerar CNAB: ${err.message}`)
    } finally {
      setCnabGenerating(false)
    }
  }

  // Abre modal de vencimento + seleção de conta antes de gerar
  const handleCNABClick = async () => {
    // Sempre recarrega contas do perfil para refletir mudanças recentes em Config
    let contas = []
    try {
      const { data: prof } = await supabase.from('profiles').select('cnab_config').eq('id', effectiveUserId).single()
      const raw = prof?.cnab_config
      if (Array.isArray(raw)) contas = raw
      else if (raw && typeof raw === 'object' && raw.banco) contas = [{ id: 'legacy', label: raw.banco, ...raw }]
      setCnabContas(contas)
    } catch { /* ignora */ }
    if (contas.length === 0) {
      alert('Nenhuma conta bancária configurada. Vá em Configurações → Integrações → CNAB.')
      return
    }
    // Pré-preenche vencimento: se todas as notas selecionadas tiverem o mesmo
    // vencimento_boleto (salvo ao emitir pelo contrato), usa-o; caso contrário, blank.
    const selectedRows = filteredHistory.filter(em => selectedHistIds.has(em.id))
    const vencDates = [...new Set(selectedRows.map(em => em.vencimento_boleto || '').filter(Boolean))]
    if (vencDates.length === 1) {
      // Converte para YYYY-MM-DD se vier como ISO timestamp
      setCnabVencimento(vencDates[0].slice(0, 10))
    } else {
      setCnabVencimento('')
    }
    setCnabModalOpen(true)
  }

  const handleReprocess = async (em) => {
    if (!em.cob_data_json) {
      alert('Dados da emissão original não disponíveis. Esta nota foi emitida antes do suporte a reprocessamento.')
      return
    }
    setReprocessingId(em.id)
    try {
      // Relê o registro do banco para garantir que usa cob_data_json atualizado
      // (evita usar versão em cache do estado React após um UPDATE manual no banco)
      const { data: fresh } = await supabase
        .from('nfse_emissoes')
        .select('cob_data_json')
        .eq('id', em.id)
        .single()
      const cobData = fresh?.cob_data_json || em.cob_data_json

      const jwt = (await supabase.auth.getSession())?.data?.session?.access_token
      const { data: provR } = await supabase.from('profiles')
        .select('nfse_provedor, focus_homologacao').eq('id', effectiveUserId).maybeSingle()
      const isFocusR = ((provR?.nfse_provedor || nfseDefaults.nfseProvedor || 'sefin') === 'focus')
      const emitFnR  = isFocusR ? 'nfse-emitir-focus' : 'nfse-emitir'
      const res = await fetch(`/.netlify/functions/${emitFnR}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}),
        },
        body: JSON.stringify({
          userId:     effectiveUserId,
          cobId:      null,
          cobData,
          homologacao: isFocusR ? (provR?.focus_homologacao ?? nfseDefaults.focusHomologacao ?? false) : false,
        }),
      })
      const data = await res.json()
      if (res.ok && data.ok) {
        await new Promise(r => setTimeout(r, 1500))
        loadHistory()
      } else {
        alert(`Erro ao reprocessar: ${data.error || 'Erro desconhecido'}`)
        loadHistory()
      }
    } catch (e) {
      alert(`Erro: ${e.message}`)
    } finally {
      setReprocessingId(null)
    }
  }

  // ── Corrigir e Reemitir ──────────────────────────────────────
  const handleOpenReemitir = (em) => {
    if (!em.cob_data_json) {
      alert('Dados da emissão não disponíveis para reemissão.')
      return
    }
    const cob = em.cob_data_json
    const ret = cob.retencoes || {}
    const te  = cob.tomadorEnd || {}
    const pctFmt = v => (v != null && v > 0) ? String(v).replace('.', ',') : ''

    const formData = {
      nome:            cob.tenant   || '',
      cpfCnpj:         cob.cpf      || '',
      email:           cob.email    || '',
      valor:           cob.totalValue > 0 ? maskBRL(String(Math.round(cob.totalValue * 100))) : '',
      discriminacao:   cob.discriminacao   || '',
      mesRef:          cob.mesRef          || nowMonth(),
      codLc116:        cob.codServicoLc116 || '',
      issRetido:       (ret.tpRetISSQN || 1) === 2,
      pIRRF:           pctFmt(ret.pIRRF),
      pCSLL:           pctFmt(ret.pCSLL),
      pCOFINS:         pctFmt(ret.pCOFINS),
      pPIS:            pctFmt(ret.pPIS),
      pINSS:           pctFmt(ret.pINSS),
      tomaLogradouro:  te.logradouro || '',
      tomaNumero:      te.numero     || '',
      tamaBairro:      te.bairro     || '',
      tamaCep:         te.cep        || '',
      tamaCodMun:      te.codMun     || '',
      tamaMunNome:     te.munNome    || '',
      prestMunicipioIbge:      cob.prestMunicipioIbge      || nfseDefaults.municipioIbge      || '',
      prestInscricaoMunicipal: cob.prestInscricaoMunicipal ?? nfseDefaults.inscricaoMunicipal ?? '',
      locPrestacaoIbge:  cob.locPrestacaoIbge || '',
      locPrestacaoNome:  '',
      nbs:        reformaDefaults.nbs        || '',
      cst:        reformaDefaults.cst        || '',
      cindop:     reformaDefaults.cindop     || '',
      cclasstrib: reformaDefaults.cclasstrib || '',
    }
    setReemitirTarget({ em, formData })
  }

  const handleConfirmReemitir = async (formData) => {
    const em = reemitirTarget.em
    setReemitirLoading(true)
    let cancelouOriginal = false
    let avisoPrazo = ''
    try {
      const jwt = (await supabase.auth.getSession())?.data?.session?.access_token
      const headers = {
        'Content-Type': 'application/json',
        ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}),
      }

      // 1. Tenta cancelar a nota original (pode falhar se prazo expirado)
      const dentroDosPrazo = (new Date() - new Date(em.created_at)) < PRAZO_CANCEL_MS
      if (dentroDosPrazo) {
        const cancelFnRe = em.chave_acesso?.startsWith('FOCUS:') ? 'nfse-cancelar-focus' : 'nfse-cancelar'
        const cancelRes = await fetch(`/.netlify/functions/${cancelFnRe}`, {
          method: 'POST', headers,
          body: JSON.stringify({ userId: effectiveUserId, emissaoId: em.id }),
        })
        const cancelData = await cancelRes.json()
        if (!cancelRes.ok) throw new Error(`Erro ao cancelar: ${cancelData.error || 'Falha no cancelamento'}`)
        cancelouOriginal = true
      } else {
        avisoPrazo = `⚠️ Prazo de cancelamento expirado. A nota original (NFS-e ${em.numero_nfse}) NÃO foi cancelada automaticamente — cancele-a manualmente no portal da prefeitura.\n\n`
      }

      // 2. Emite nova nota com os dados corrigidos
      const cobData = {
        tenant:          formData.nome,
        cpf:             formData.cpfCnpj,
        email:           formData.email || '',
        totalValue:      parseBRL(formData.valor),
        mesRef:          formData.mesRef,
        discriminacao:   formData.discriminacao || null,
        codServicoLc116: formData.codLc116 || null,
        retencoes: {
          tpRetISSQN: formData.issRetido ? 2 : 1,
          pIRRF:   parsePct(formData.pIRRF)   || null,
          pCSLL:   parsePct(formData.pCSLL)   || null,
          pCOFINS: parsePct(formData.pCOFINS) || null,
          pPIS:    parsePct(formData.pPIS)    || null,
          pINSS:   parsePct(formData.pINSS)   || null,
        },
        tomadorEnd: formData.tamaCep && formData.tamaCodMun ? {
          logradouro: formData.tomaLogradouro || '',
          numero:     formData.tomaNumero     || 'S/N',
          bairro:     formData.tamaBairro     || '',
          cep:        formData.tamaCep        || '',
          codMun:     formData.tamaCodMun     || '',
          munNome:    formData.tamaMunNome    || '',
        } : null,
        prestMunicipioIbge:      formData.prestMunicipioIbge      || null,
        prestInscricaoMunicipal: formData.prestInscricaoMunicipal ?? null,
        locPrestacaoIbge:        formData.locPrestacaoIbge         || null,
        codNbs:                  formData.nbs                      || null,
      }

      // Busca provedor do banco para evitar stale state
      const { data: provCR } = await supabase.from('profiles')
        .select('nfse_provedor, focus_homologacao').eq('id', effectiveUserId).maybeSingle()
      const isFocusCR = ((provCR?.nfse_provedor || nfseDefaults.nfseProvedor || 'sefin') === 'focus')
      const emitFnCR  = isFocusCR ? 'nfse-emitir-focus' : 'nfse-emitir'
      const focusHomologCR = provCR?.focus_homologacao ?? nfseDefaults.focusHomologacao ?? false
      const emitRes = await fetch(`/.netlify/functions/${emitFnCR}`, {
        method: 'POST', headers,
        body: JSON.stringify({ userId: effectiveUserId, cobId: null, cobData, homologacao: isFocusCR ? focusHomologCR : false }),
      })
      const emitData = await emitRes.json()
      if (!emitRes.ok || !emitData.ok) throw new Error(`Erro ao emitir nova nota: ${emitData.error || 'Falha na emissão'}`)

      setReemitirTarget(null)
      if (avisoPrazo) alert(`${avisoPrazo}Nova nota emitida com sucesso (NFS-e ${emitData.numeroNfse || ''}).`)
      await new Promise(r => setTimeout(r, 1500))
      loadHistory()
    } catch (e) {
      alert(`Erro na reemissão: ${e.message}`)
    } finally {
      setReemitirLoading(false)
    }
  }

  // ── Download PDF ─────────────────────────────────────────────
  const [downloadingId, setDownloadingId] = useState(null)

  // ── Download ZIP (todos PDF + XML do período) ─────────────────
  const [zipLoading, setZipLoading] = useState(false)
  const [reconciling, setReconciling] = useState(false)
  const [zipProgress, setZipProgress] = useState({ done: 0, total: 0 })

  const handleReconciliarFocus = async () => {
    if (reconciling) return
    setReconciling(true)
    try {
      const jwt = (await supabase.auth.getSession())?.data?.session?.access_token
      const res = await fetch('/.netlify/functions/focus-nfse-reconciliar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${jwt}` },
        body: JSON.stringify({ userId: effectiveUserId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      const msg = data.updated > 0
        ? `${data.updated} nota(s) atualizada(s) com sucesso!`
        : 'Nenhuma nota foi atualizada (ainda processando no Focus).'
      alert(msg)
      if (data.updated > 0) loadHistory()
    } catch (e) {
      alert('Erro ao reconciliar: ' + e.message)
    } finally {
      setReconciling(false)
    }
  }

  const downloadZipMes = async () => {
    const emitidas = filteredHistory.filter(em => em.status === 'emitida')
    if (!emitidas.length) { alert('Nenhuma NFS-e emitida neste período.'); return }

    setZipLoading(true)
    setZipProgress({ done: 0, total: emitidas.length * 2 })

    const zip = new JSZip()
    const pdfFolder = zip.folder('PDF')
    const xmlFolder = zip.folder('XML')
    let done = 0

    const jwt = (await supabase.auth.getSession())?.data?.session?.access_token
    const headers = { 'Content-Type': 'application/json', ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}) }

    for (const em of emitidas) {
      // PDF
      try {
        const res  = await fetch('/.netlify/functions/nfse-pdf', { method: 'POST', headers, body: JSON.stringify({ userId: effectiveUserId, emissaoId: em.id }) })
        const data = await res.json()
        if (res.ok && data.pdfBase64) {
          const bytes = Uint8Array.from(atob(data.pdfBase64), c => c.charCodeAt(0))
          pdfFolder.file(data.filename || `NFS-e_${em.numero_nfse || em.id}.pdf`, bytes)
        }
      } catch { /* ignora falha individual */ }
      done++; setZipProgress({ done, total: emitidas.length * 2 })

      // XML
      try {
        const res  = await fetch('/.netlify/functions/nfse-xml', { method: 'POST', headers, body: JSON.stringify({ userId: effectiveUserId, emissaoId: em.id }) })
        const data = await res.json()
        if (res.ok && data.xmlBase64) {
          const bytes = Uint8Array.from(atob(data.xmlBase64), c => c.charCodeAt(0))
          xmlFolder.file(data.filename || `NFS-e_${em.numero_nfse || em.id}.xml`, bytes)
        }
      } catch { /* ignora falha individual */ }
      done++; setZipProgress({ done, total: emitidas.length * 2 })
    }

    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    const label = histView === 'mensal'
      ? `${histMes.getFullYear()}_${String(histMes.getMonth() + 1).padStart(2, '0')}`
      : String(histAno)
    a.download = `NFS-e_Avulsa_${label}.zip`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
    setZipLoading(false)
  }

  // ── Cancelamento de NFS-e ─────────────────────────────────────
  const [cancelConfirmId, setCancelConfirmId] = useState(null) // id da emissão aguardando confirmação
  const [cancellingId,    setCancellingId]    = useState(null) // id em processo de cancelamento

  // ── Cancelamento em lote por range ───────────────────────────
  const [showBulkCancel,    setShowBulkCancel]    = useState(false)
  const [bulkCancelDe,      setBulkCancelDe]      = useState('')
  const [bulkCancelAte,     setBulkCancelAte]     = useState('')
  const [bulkCancelRunning, setBulkCancelRunning] = useState(false)
  const [bulkCancelStop,    setBulkCancelStop]    = useState(false)
  const [bulkCancelLog,     setBulkCancelLog]     = useState([])  // { numero, ok, msg }
  const [bulkCancelCurrent, setBulkCancelCurrent] = useState(null)
  const bulkCancelStopRef = useRef(false)

  const handleBulkCancel = async () => {
    const de  = parseInt(bulkCancelDe,  10)
    const ate = parseInt(bulkCancelAte, 10)
    if (!de || !ate || de > ate) {
      alert('Informe um range válido (De ≤ Até).')
      return
    }
    if (!window.confirm(
      `Vai cancelar todas as NFS-e com número entre ${de} e ${ate} com status "emitida".\n\nIsso NÃO pode ser desfeito. Confirma?`
    )) return

    setBulkCancelRunning(true)
    setBulkCancelStop(false)
    bulkCancelStopRef.current = false
    setBulkCancelLog([])
    setBulkCancelCurrent(null)

    // Busca todas as emitidas do usuário e filtra o range em JS
    // (evita comparação string vs. inteiro no Supabase quando numero_nfse é TEXT)
    const { data: allRows, error } = await supabase
      .from('nfse_emissoes')
      .select('id, numero_nfse, tomador_nome, status')
      .eq('user_id', effectiveUserId)
      .eq('status', 'emitida')
      .order('numero_nfse', { ascending: true })

    if (error) {
      alert(`Erro ao buscar notas: ${error.message}`)
      setBulkCancelRunning(false)
      return
    }

    const rows = (allRows || []).filter(r => {
      const n = parseInt(r.numero_nfse, 10)
      return n >= de && n <= ate
    })

    if (!rows.length) {
      alert(`Nenhuma nota com status "emitida" encontrada no range ${de}–${ate}.`)
      setBulkCancelRunning(false)
      return
    }

    const jwt = (await supabase.auth.getSession())?.data?.session?.access_token
    const delay = ms => new Promise(r => setTimeout(r, ms))

    for (const row of rows) {
      if (bulkCancelStopRef.current) {
        setBulkCancelLog(p => [...p, { numero: row.numero_nfse, ok: null, msg: 'Interrompido pelo usuário' }])
        break
      }
      setBulkCancelCurrent(row.numero_nfse)
      try {
        const cancelFnBulk = row.chave_acesso?.startsWith('FOCUS:') ? 'nfse-cancelar-focus' : 'nfse-cancelar'
        const res = await fetch(`/.netlify/functions/${cancelFnBulk}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}),
          },
          body: JSON.stringify({ userId: effectiveUserId, emissaoId: row.id }),
        })
        const data = await res.json()
        if (res.ok) {
          setBulkCancelLog(p => [...p, { numero: row.numero_nfse, ok: true,  msg: `${row.tomador_nome} — cancelada` }])
        } else {
          setBulkCancelLog(p => [...p, { numero: row.numero_nfse, ok: false, msg: data.error || 'Erro desconhecido' }])
        }
      } catch (e) {
        setBulkCancelLog(p => [...p, { numero: row.numero_nfse, ok: false, msg: e.message }])
      }
      await delay(1500) // respeita rate limit do SEFIN
    }

    setBulkCancelCurrent(null)
    setBulkCancelRunning(false)
    loadHistory()
  }

  const handleCancelar = async (em) => {
    if (cancelConfirmId !== em.id) {
      // Primeiro clique → pede confirmação
      setCancelConfirmId(em.id)
      return
    }
    // Segundo clique → confirma e cancela
    setCancelConfirmId(null)
    setCancellingId(em.id)
    try {
      const jwt = (await supabase.auth.getSession())?.data?.session?.access_token
      const cancelFnH = em.chave_acesso?.startsWith('FOCUS:') ? 'nfse-cancelar-focus' : 'nfse-cancelar'
      const res = await fetch(`/.netlify/functions/${cancelFnH}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}),
        },
        body: JSON.stringify({ userId: effectiveUserId, emissaoId: em.id }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Erro ao cancelar')
      await loadHistory()
    } catch (e) {
      alert(`Erro ao cancelar NFS-e: ${e.message}`)
    } finally {
      setCancellingId(null)
    }
  }

  const handleDownloadPdf = async (emissaoId, tomadorNome) => {
    setDownloadingId(emissaoId)
    try {
      const jwt = (await supabase.auth.getSession())?.data?.session?.access_token
      const res = await fetch('/.netlify/functions/nfse-pdf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}),
        },
        body: JSON.stringify({ userId: effectiveUserId, emissaoId }),
      })
      const data = await res.json()
      if (!res.ok || !data.pdfBase64) throw new Error(data.error || 'Erro ao gerar PDF')
      const link = document.createElement('a')
      link.href = `data:application/pdf;base64,${data.pdfBase64}`
      link.download = data.filename || `nfse-${tomadorNome || emissaoId}.pdf`
      link.click()
    } catch (e) {
      alert(`Erro ao baixar PDF: ${e.message}`)
    } finally {
      setDownloadingId(null)
    }
  }

  const handleDownloadXml = async (emissaoId, tomadorNome) => {
    setDownloadingId(`xml-${emissaoId}`)
    try {
      const jwt = (await supabase.auth.getSession())?.data?.session?.access_token
      const res = await fetch('/.netlify/functions/nfse-xml', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}),
        },
        body: JSON.stringify({ userId: effectiveUserId, emissaoId }),
      })
      const data = await res.json()
      if (!res.ok || !data.xmlBase64) throw new Error(data.error || 'XML não disponível')
      const bytes = Uint8Array.from(atob(data.xmlBase64), c => c.charCodeAt(0))
      const blob  = new Blob([bytes], { type: 'application/xml' })
      const link  = document.createElement('a')
      link.href   = URL.createObjectURL(blob)
      link.download = data.filename || `nfse-${tomadorNome || emissaoId}.xml`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    } catch (e) {
      alert(`Erro ao baixar XML: ${e.message}`)
    } finally {
      setDownloadingId(null)
    }
  }

  // ── KPIs do histórico por período ────────────────────────────
  const filteredHistory = useMemo(() => {
    if (histView === 'mensal') {
      const comp = `${histMes.getFullYear()}-${String(histMes.getMonth()+1).padStart(2,'0')}`
      return history.filter(em => em.competencia === comp)
    } else {
      return history.filter(em => em.competencia?.startsWith(String(histAno)))
    }
  }, [history, histView, histMes, histAno])

  const histEmitidas = useMemo(() => filteredHistory.filter(em => em.status === 'emitida'), [filteredHistory])
  const histTotalVal = useMemo(() => histEmitidas.reduce((s, em) => s + Number(em.valor_servico || 0), 0), [histEmitidas])
  const histErros    = useMemo(() => filteredHistory.filter(em => em.status === 'erro').length, [filteredHistory])

  // ── Render ────────────────────────────────────────────────────
  const successCount = emitResults.filter(r => r.ok).length
  const errorCount   = emitResults.filter(r => !r.ok).length

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">

      {/* ── 1. Header da página ───────────────────────────────── */}
      <div>
        <h1 className="text-xl font-bold text-slate-900">NFS-e Avulsa</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Emita notas fiscais sem vínculo com contratos. Ideal para atendimentos avulsos.
        </p>
      </div>

      {/* ── Dropdown de afiliados (só para contabilidade com afiliados) ── */}
      {isContabilidade && affiliates.length > 0 && (
        <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
          <span className="text-xs font-semibold text-amber-700 whitespace-nowrap">👤 Emitindo em nome de:</span>
          <select
            value={activeUserId ?? ''}
            onChange={e => setActiveUserId(e.target.value || null)}
            className="flex-1 text-xs font-medium border border-amber-300 rounded-lg px-2.5 py-1.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-400 min-w-[200px]">
            <option value="">Você mesmo</option>
            {affiliates.map(a => (
              <option key={a.id} value={a.id}>
                {a.company_name || a.cnpj || a.id}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* ── 2. KPI Cards + toggle de período ─────────────────── */}
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div className="flex gap-2 items-center flex-wrap">
            <div className="flex bg-slate-100 rounded-xl p-1 gap-1">
              {['mensal','anual'].map(v => (
                <button key={v} onClick={() => setHistView(v)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-all ${histView === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                  {v === 'mensal' ? '📅 Mensal' : '📊 Anual'}
                </button>
              ))}
            </div>
            {histView === 'mensal' ? (
              <MonthPicker value={histMes} onChange={setHistMes}/>
            ) : (
              <div className="flex items-center border border-slate-200 rounded-xl bg-slate-50 overflow-hidden select-none">
                <button onClick={() => setHistAno(a => a - 1)}
                  className="px-3 py-2.5 text-slate-500 hover:bg-slate-200 font-bold text-base leading-none">‹</button>
                <span className="px-4 font-semibold text-slate-800 text-sm">{histAno}</span>
                <button onClick={() => setHistAno(a => a + 1)}
                  className="px-3 py-2.5 text-slate-500 hover:bg-slate-200 font-bold text-base leading-none">›</button>
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-gradient-to-br from-indigo-600 to-purple-600 rounded-2xl p-5 text-white">
            <p className="text-indigo-200 text-xs font-semibold uppercase tracking-wide mb-1">Total Emitido</p>
            <p className="text-2xl font-bold mb-0.5">{fmtBRL(histTotalVal)}</p>
            <p className="text-indigo-200 text-xs">
              {histEmitidas.length} nota{histEmitidas.length !== 1 ? 's' : ''} emitida{histEmitidas.length !== 1 ? 's' : ''}
            </p>
          </div>
          <div className="bg-white rounded-2xl p-5 border border-slate-100">
            <p className="text-slate-400 text-xs font-semibold uppercase tracking-wide mb-1">✅ Emitidas</p>
            <p className="text-2xl font-bold text-emerald-600">{histEmitidas.length}</p>
            <p className="text-xs text-slate-400 mt-0.5">{fmtBRL(histTotalVal)}</p>
          </div>
          <div className="bg-white rounded-2xl p-5 border border-slate-100">
            <p className="text-slate-400 text-xs font-semibold uppercase tracking-wide mb-1">❌ Com Erro</p>
            <p className="text-2xl font-bold text-red-500">{histErros}</p>
            <p className="text-xs text-slate-400 mt-0.5">{histErros > 0 ? 'Verifique o histórico' : 'Nenhum erro'}</p>
          </div>
        </div>
      </div>

      {/* ── 3. Fila de emissão ────────────────────────────────── */}
      <div>
        {/* Progress durante emissão */}
        {(emitting || emitDone) && emitSnapshot.length > 0 && (
          <EmissaoProgress
            items={emitSnapshot}
            results={emitResults}
            current={emitCurrent}
            done={emitDone}
          />
        )}

        {/* Resumo pós-emissão */}
        {emitDone && (
          <div className={`rounded-xl px-4 py-3 mb-4 text-sm font-medium ${
            errorCount === 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
          }`}>
            {successCount > 0 && `✅ ${successCount} NFS-e(s) emitida(s) com sucesso. `}
            {errorCount   > 0 && `⚠️ ${errorCount} com erro — verifique abaixo e tente novamente.`}
          </div>
        )}

        <div className="bg-white border border-slate-100 rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50">
            <div className="flex items-center gap-2">
              <IcDoc c="text-indigo-500"/>
              <span className="text-sm font-semibold text-slate-700">Fila de emissão</span>
              {pending.length > 0 && (
                <span className="text-xs font-bold bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">
                  {pending.length}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {selectedPending.size > 0 && !emitting && (
                <button onClick={handleRemoveSelected}
                  className="flex items-center gap-1.5 border border-red-200 text-red-600 px-3 py-2 rounded-xl text-sm font-semibold hover:bg-red-50">
                  <IcTrash c="w-3.5 h-3.5"/> Excluir selecionadas ({selectedPending.size})
                </button>
              )}
              {pending.length > 0 && !emitting && (
                <button onClick={handleEmitirTudo}
                  className="flex items-center gap-1.5 bg-indigo-600 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-indigo-700">
                  <IcSend c="w-3.5 h-3.5"/> Gerar e Enviar Tudo ({pending.length})
                </button>
              )}
              {emitting && (
                <button
                  onClick={() => { emitStopRef.current = true }}
                  className="flex items-center gap-1.5 bg-red-600 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-red-700 animate-pulse">
                  ⏹ Parar após esta nota
                </button>
              )}
<button
                onClick={() => setShowImportModal(true)}
                disabled={emitting || !planAtivo}
                title={!planAtivo ? 'Assine um plano para continuar' : undefined}
                className="flex items-center gap-1.5 border border-emerald-200 text-emerald-700 px-4 py-2 rounded-xl text-sm font-semibold hover:bg-emerald-50 disabled:opacity-50 disabled:cursor-not-allowed">
                <IcUpload c="w-3.5 h-3.5"/> Importar de XLS
              </button>
              <button
                onClick={handleOpenReplicarPicker}
                disabled={emitting || !planAtivo}
                title={!planAtivo ? 'Assine um plano para continuar' : 'Criar nova nota baseada em uma nota emitida no mês anterior'}
                className="flex items-center gap-1.5 border border-violet-200 text-violet-700 px-4 py-2 rounded-xl text-sm font-semibold hover:bg-violet-50 disabled:opacity-50 disabled:cursor-not-allowed">
                <IcCopy c="w-3.5 h-3.5"/> Copiar NF do mês anterior
              </button>
              <button
                onClick={() => { setEditIdx(null); setShowModal(true) }}
                disabled={emitting || !planAtivo || profileLoading}
                title={!planAtivo ? 'Assine um plano para continuar' : profileLoading ? 'Carregando perfil…' : undefined}
                className="flex items-center gap-1.5 border border-indigo-200 text-indigo-600 px-4 py-2 rounded-xl text-sm font-semibold hover:bg-indigo-50 disabled:opacity-50 disabled:cursor-not-allowed">
                <IcPlus/> {profileLoading ? 'Carregando…' : 'Gerar nota fiscal'}
              </button>
            </div>
          </div>

          {pending.length === 0 ? (
            <div className="text-center py-12 text-slate-400">
              <IcDoc c="w-10 h-10 mx-auto mb-3 opacity-30"/>
              <p className="text-sm">Nenhum tomador na fila.</p>
              <p className="text-xs mt-1">Clique em "Adicionar Tomador" para começar.</p>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs font-semibold text-slate-400 uppercase tracking-wide border-b border-slate-50">
                  <th className="px-4 py-2.5 w-10">
                    <input type="checkbox" checked={allPendingSelected} onChange={toggleAllPending}
                      disabled={emitting} className="accent-indigo-600"/>
                  </th>
                  <th className="px-5 py-2.5 text-left">Nome / Razão Social</th>
                  <th className="px-4 py-2.5 text-left">CPF / CNPJ</th>
                  <th className="px-4 py-2.5 text-left">Competência</th>
                  <th className="px-4 py-2.5 text-right">Valor</th>
                  <th className="px-4 py-2.5"/>
                </tr>
              </thead>
              <tbody>
                {pending.map((item, i) => {
                  const checked = selectedPending.has(i)
                  return (
                    <tr key={i} className={`border-t border-slate-50 hover:bg-slate-50/50 ${checked ? 'bg-red-50/30' : ''}`}>
                      <td className="px-4 py-3 text-center">
                        <input type="checkbox" checked={checked} onChange={() => togglePendingRow(i)}
                          disabled={emitting} className="accent-indigo-600"/>
                      </td>
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-800">{item.nome}</p>
                        {item.email && <p className="text-xs text-slate-400">{item.email}</p>}
                        {(item.issRetido || item.pIRRF || item.pCSLL || item.pCOFINS) && (
                          <p className="text-xs text-orange-600 font-medium mt-0.5">
                            {item.issRetido ? '📌 ISS retido ' : ''}{item.pIRRF || item.pCSLL || item.pCOFINS ? '· ret. federais' : ''}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{item.cpfCnpj}</td>
                      <td className="px-4 py-3 text-slate-600">{item.mesRef}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-800">{fmtBRL(item.valor)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button onClick={() => handleEdit(i)} disabled={emitting}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-30">
                            <IcEdit/>
                          </button>
                          <button onClick={() => handleRemove(i)} disabled={emitting}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 disabled:opacity-30">
                            <IcX/>
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* ── 4. Histórico ─────────────────────────────────────── */}
      <div className="bg-white border border-slate-100 rounded-2xl overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-700">Histórico de emissões avulsas</span>
            {loadingHistory && (
              <div className="w-3.5 h-3.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin"/>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {selectedHistIds.size > 0 && (
              <>
                <div className="relative">
                  <button
                    onClick={handleCNABClick}
                    disabled={cnabGenerating}
                    title="Gerar arquivo remessa CNAB para as notas selecionadas"
                    className="flex items-center gap-1.5 bg-blue-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-blue-700 disabled:opacity-50">
                    {cnabGenerating
                      ? <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"/>
                      : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>}
                    Gerar arquivo CNAB (Boleto) ({selectedHistIds.size})
                  </button>
                  {cnabModalOpen && (
                    <>
                      <div className="fixed inset-0 z-40 bg-black/30" onClick={() => setCnabModalOpen(false)} />
                      <div className="fixed z-50 bg-white border border-slate-200 rounded-xl shadow-xl w-80 p-4"
                        style={{ top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}>
                        <p className="font-semibold text-slate-700 mb-3 text-sm">Gerar arquivo CNAB</p>
                        <label className="block text-xs text-slate-500 mb-1">Data de vencimento do boleto</label>
                        <input type="date" value={cnabVencimento}
                          onChange={e => setCnabVencimento(e.target.value)}
                          className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-700 mb-3 focus:outline-none focus:ring-2 focus:ring-blue-500" />
                        <label className="flex items-center gap-2 text-xs text-slate-600 mb-4 cursor-pointer select-none">
                          <input type="checkbox" checked={cnabIncluirPdfs}
                            onChange={e => setCnabIncluirPdfs(e.target.checked)}
                            className="accent-blue-600 w-3.5 h-3.5" />
                          Incluir PDFs dos boletos no ZIP
                        </label>
                        {cnabContas.length > 1 && (
                          <>
                            <label className="block text-xs text-slate-500 mb-1">Conta bancária</label>
                            <div className="flex flex-col gap-1 mb-4">
                              {cnabContas.map(cc => (
                                <button key={cc.id} type="button"
                                  onClick={() => handleGerarCNAB(cc.id, cnabVencimento, cnabIncluirPdfs)}
                                  className="w-full text-left px-3 py-2.5 text-sm border border-slate-200 rounded-lg hover:bg-slate-50 transition">
                                  <span className="font-semibold text-slate-700">{cc.label || cc.banco}</span>
                                  <span className="text-slate-400 ml-2 text-xs">{['bradesco','itau'].includes(cc.banco) ? 'CNAB 400' : 'CNAB 240'}</span>
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                        {cnabContas.length <= 1 && (
                          <button type="button"
                            onClick={() => handleGerarCNAB(cnabContas[0]?.id, cnabVencimento, cnabIncluirPdfs)}
                            className="w-full bg-blue-600 text-white rounded-lg py-2 text-sm font-semibold hover:bg-blue-700 transition mb-2">
                            Gerar arquivo
                          </button>
                        )}
                        <button type="button" onClick={() => setCnabModalOpen(false)}
                          className="w-full text-center text-sm text-slate-400 hover:text-slate-600 py-1">
                          Cancelar
                        </button>
                      </div>
                    </>
                  )}
                </div>
                <button
                  onClick={handleDeleteSelected}
                  disabled={deletingSelected}
                  className="flex items-center gap-1.5 bg-red-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-red-700 disabled:opacity-50">
                  {deletingSelected
                    ? <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"/>
                    : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>}
                  Excluir selecionadas ({selectedHistIds.size})
                </button>
              </>
            )}
            {filteredHistory.some(em => em.status === 'processando' && (em.chave_acesso || '').startsWith('FOCUS:')) && (
              <button
                onClick={handleReconciliarFocus}
                disabled={reconciling}
                title="Consulta o Focus NFe e atualiza as notas que ficaram como processando"
                className="flex items-center gap-1.5 border border-amber-300 text-amber-700 bg-amber-50 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-amber-100 disabled:opacity-50">
                {reconciling
                  ? <div className="w-3.5 h-3.5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin"/>
                  : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.95"/></svg>}
                {reconciling ? 'Consultando Focus…' : 'Atualizar notas processando'}
              </button>
            )}
            <button
              onClick={() => { setShowBulkCancel(v => !v); setBulkCancelLog([]); setBulkCancelRunning(false) }}
              className="flex items-center gap-1.5 border border-red-200 text-red-600 px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-red-50">
              🚫 Cancelar em Lote por Range
            </button>
          </div>
          {filteredHistory.some(em => em.status === 'emitida') && (
            <button
              onClick={downloadZipMes}
              disabled={zipLoading}
              className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 px-4 py-2 rounded-xl font-semibold text-sm hover:bg-slate-50 shadow-sm whitespace-nowrap disabled:opacity-60 disabled:cursor-wait">
              {zipLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-slate-300 border-t-indigo-500 rounded-full animate-spin"/>
                  Gerando ZIP… {zipProgress.done}/{zipProgress.total}
                </>
              ) : (
                <>
                  <IcDownload c="w-4 h-4"/>
                  Baixar todos PDF e XML ({filteredHistory.filter(em => em.status === 'emitida').length} notas)
                </>
              )}
            </button>
          )}
        </div>
        {/* ── Painel cancelamento em lote ── */}
        {showBulkCancel && (
          <div className="border-b border-red-100 bg-red-50 px-5 py-4 space-y-3">
            <p className="text-sm font-semibold text-red-700">Cancelar NFS-e em lote — informe o range de número da nota</p>
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <label className="text-xs text-red-600 font-medium whitespace-nowrap">De (nº):</label>
                <input
                  type="number" min="1" value={bulkCancelDe}
                  onChange={e => setBulkCancelDe(e.target.value)}
                  disabled={bulkCancelRunning}
                  className="w-28 px-3 py-1.5 text-sm border border-red-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-400 font-mono disabled:opacity-50"/>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-red-600 font-medium whitespace-nowrap">Até (nº):</label>
                <input
                  type="number" min="1" value={bulkCancelAte}
                  onChange={e => setBulkCancelAte(e.target.value)}
                  disabled={bulkCancelRunning}
                  className="w-28 px-3 py-1.5 text-sm border border-red-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-400 font-mono disabled:opacity-50"/>
              </div>
              {!bulkCancelRunning ? (
                <button
                  onClick={handleBulkCancel}
                  disabled={!bulkCancelDe || !bulkCancelAte}
                  className="px-4 py-1.5 bg-red-600 text-white text-sm font-semibold rounded-lg hover:bg-red-700 disabled:opacity-40">
                  Iniciar Cancelamento
                </button>
              ) : (
                <button
                  onClick={() => { bulkCancelStopRef.current = true; setBulkCancelStop(true) }}
                  disabled={bulkCancelStop}
                  className="px-4 py-1.5 bg-slate-700 text-white text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50">
                  {bulkCancelStop ? 'Parando após esta nota…' : '⏹ Parar'}
                </button>
              )}
              {bulkCancelRunning && bulkCancelCurrent && (
                <span className="text-xs text-red-600 flex items-center gap-1.5">
                  <div className="w-3 h-3 border-2 border-red-400 border-t-transparent rounded-full animate-spin"/>
                  Cancelando nº {bulkCancelCurrent}…
                </span>
              )}
            </div>

            {/* Log de resultados */}
            {bulkCancelLog.length > 0 && (
              <div className="mt-2 max-h-48 overflow-y-auto border border-red-200 rounded-lg bg-white text-xs font-mono divide-y divide-red-50">
                {[...bulkCancelLog].reverse().map((entry, i) => (
                  <div key={i} className={`px-3 py-1.5 flex items-center gap-2 ${
                    entry.ok === true  ? 'text-green-700' :
                    entry.ok === false ? 'text-red-700'   : 'text-slate-500'
                  }`}>
                    <span className="shrink-0">
                      {entry.ok === true ? '✓' : entry.ok === false ? '✗' : '—'}
                    </span>
                    <span className="font-semibold">NF {entry.numero}</span>
                    <span className="truncate">{entry.msg}</span>
                  </div>
                ))}
              </div>
            )}

            {!bulkCancelRunning && bulkCancelLog.length > 0 && (
              <p className="text-xs text-slate-500">
                {bulkCancelLog.filter(e => e.ok).length} canceladas,{' '}
                {bulkCancelLog.filter(e => e.ok === false).length} com erro,{' '}
                {bulkCancelLog.filter(e => e.ok === null).length} interrompidas.
              </p>
            )}
          </div>
        )}

        {filteredHistory.length === 0 && !loadingHistory ? (
          <p className="text-center text-sm text-slate-400 py-10">Nenhuma emissão neste período.</p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] font-semibold text-slate-400 uppercase tracking-wide border-b border-slate-50">
                <th className="pl-3 pr-1 py-2 w-7">
                  <input
                    type="checkbox"
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-400 cursor-pointer"
                    checked={filteredHistory.length > 0 && filteredHistory.every(em => selectedHistIds.has(em.id))}
                    onChange={e => {
                      if (e.target.checked) {
                        setSelectedHistIds(prev => {
                          const next = new Set(prev)
                          filteredHistory.forEach(em => next.add(em.id))
                          return next
                        })
                      } else {
                        setSelectedHistIds(prev => {
                          const next = new Set(prev)
                          filteredHistory.forEach(em => next.delete(em.id))
                          return next
                        })
                      }
                    }}
                  />
                </th>
                <th className="px-3 py-2 text-left max-w-[9rem]">Tomador</th>
                <th className="px-2 py-2 text-left whitespace-nowrap">Comp.</th>
                <th className="px-2 py-2 text-right">Valor</th>
                <th className="px-2 py-2 text-center">Status</th>
                <th className="px-2 py-2 text-left w-12">NFS-e</th>
                <th className="px-2 py-2 text-left w-12">DPS</th>
                <th className="px-2 py-2 text-left">Data</th>
                <th className="px-1 py-2"/>
              </tr>
            </thead>
            <tbody>
              {filteredHistory.map(em => (
                <tr key={em.id} className={`border-t border-slate-50 hover:bg-slate-50/50 ${selectedHistIds.has(em.id) ? 'bg-indigo-50/40' : ''}`}>
                  <td className="pl-3 pr-1 py-2 w-7">
                    <input
                      type="checkbox"
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-400 cursor-pointer"
                      checked={selectedHistIds.has(em.id)}
                      onChange={() => toggleHistSelect(em.id)}
                    />
                  </td>
                  <td className="px-3 py-2 font-medium text-slate-800 max-w-[9rem] truncate" title={em.tomador_nome}>{em.tomador_nome || '—'}</td>
                  <td className="px-2 py-2 text-slate-500 whitespace-nowrap">{em.competencia || '—'}</td>
                  <td className="px-2 py-2 text-right font-semibold text-slate-800">{fmtBRL(em.valor_servico)}</td>
                  <td className="px-2 py-2 text-center"><StatusBadge status={em.status}/></td>
                  <td className="px-2 py-2 font-mono text-slate-500 w-12 max-w-[3rem]">
                    {em.numero_nfse || '—'}
                    {em.erro_msg && (
                      <span className="block text-red-500 text-[10px] w-32 truncate" title={em.erro_msg}>
                        {em.erro_msg}
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2 font-mono text-slate-400 w-12 max-w-[3rem]">
                    {em.numero_dps || '—'}
                  </td>
                  <td className="px-2 py-2 text-slate-400">{fmtDate(em.created_at)}</td>
                  <td className="px-1 py-2">
                    {em.status === 'erro' && (
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleReprocess(em)}
                          disabled={reprocessingId === em.id || deletingId === em.id}
                          title={em.cob_data_json ? 'Tentar emitir novamente' : 'Dados originais não disponíveis'}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors
                            ${em.cob_data_json
                              ? 'text-amber-700 border-amber-200 bg-amber-50 hover:bg-amber-100'
                              : 'text-slate-400 border-slate-200 bg-slate-50 cursor-not-allowed opacity-50'}`}>
                          {reprocessingId === em.id
                            ? <div className="w-3 h-3 border-2 border-amber-500 border-t-transparent rounded-full animate-spin"/>
                            : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3 h-3"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.51"/></svg>}
                          Reprocessar
                        </button>
                        <button
                          onClick={() => handleDeleteErro(em)}
                          disabled={deletingId === em.id || reprocessingId === em.id}
                          title="Excluir registro de erro"
                          className="flex items-center justify-center w-7 h-7 rounded-lg border border-red-200 bg-red-50 text-red-500 hover:bg-red-100 transition-colors disabled:opacity-40">
                          {deletingId === em.id
                            ? <div className="w-3 h-3 border-2 border-red-400 border-t-transparent rounded-full animate-spin"/>
                            : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>}
                        </button>
                      </div>
                    )}
                    {em.status === 'cancelada' && (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => handleDownloadPdf(em.id, em.tomador_nome)}
                          disabled={!!downloadingId}
                          title="Baixar PDF da NFS-e (cancelada)"
                          className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2 py-1 rounded-lg whitespace-nowrap transition-colors disabled:opacity-50">
                          {downloadingId === em.id
                            ? <div className="w-3 h-3 border-2 border-slate-300 border-t-slate-600 rounded-full animate-spin"/>
                            : <IcDownload c="w-3 h-3"/>}
                          PDF
                        </button>
                        <button
                          onClick={() => handleDeleteErro(em)}
                          disabled={deletingId === em.id}
                          title="Excluir registro de nota cancelada"
                          className="flex items-center justify-center w-7 h-7 rounded-lg border border-red-200 bg-red-50 text-red-500 hover:bg-red-100 transition-colors disabled:opacity-40">
                          {deletingId === em.id
                            ? <div className="w-3 h-3 border-2 border-red-400 border-t-transparent rounded-full animate-spin"/>
                            : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>}
                        </button>
                      </div>
                    )}
                    {em.status === 'emitida' && (() => {
                      const dentroDosPrazo = (new Date() - new Date(em.created_at)) < PRAZO_CANCEL_MS
                      const confirmando    = cancelConfirmId === em.id
                      const cancelando     = cancellingId    === em.id
                      return (
                        <div className="flex flex-wrap items-center gap-1">
                          {/* Botão download PDF */}
                          <button
                            onClick={() => handleDownloadPdf(em.id, em.tomador_nome)}
                            disabled={!!downloadingId || cancelando}
                            title="Baixar PDF da NFS-e"
                            className="flex items-center gap-1 text-[11px] font-semibold text-indigo-700 border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-2 py-1 rounded-lg whitespace-nowrap transition-colors disabled:opacity-50">
                            {downloadingId === em.id
                              ? <div className="w-3 h-3 border-2 border-indigo-300 border-t-indigo-600 rounded-full animate-spin"/>
                              : <IcDownload c="w-3 h-3"/>}
                            PDF
                          </button>

                          {/* Botão download XML */}
                          <button
                            onClick={() => handleDownloadXml(em.id, em.tomador_nome)}
                            disabled={!!downloadingId || cancelando}
                            title="Baixar XML da NFS-e"
                            className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2 py-1 rounded-lg whitespace-nowrap transition-colors disabled:opacity-50">
                            {downloadingId === `xml-${em.id}`
                              ? <div className="w-3 h-3 border-2 border-emerald-300 border-t-emerald-600 rounded-full animate-spin"/>
                              : <span className="font-mono font-bold text-[10px]">&lt;/&gt;</span>}
                            XML
                          </button>

                          {/* Botão corrigir e reemitir */}
                          {em.cob_data_json && (
                            <button
                              onClick={() => handleOpenReemitir(em)}
                              disabled={cancelando || !!downloadingId}
                              title={dentroDosPrazo
                                ? 'Corrigir dados e reemitir (cancela esta e emite nova)'
                                : 'Corrigir e emitir nova (prazo expirado: cancele a original manualmente no portal)'}
                              className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 transition-colors disabled:opacity-40 whitespace-nowrap">
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3 h-3"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.51"/></svg>
                              Corrigir ↻
                            </button>
                          )}

                          {/* Botão replicar — pode quebrar linha */}
                          {em.cob_data_json && (
                            <button
                              onClick={() => handleReplicar(em)}
                              disabled={cancelando || !!downloadingId}
                              title="Criar nova nota para o mês atual com os mesmos dados"
                              className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 transition-colors disabled:opacity-40 whitespace-nowrap">
                              <IcCopy c="w-3 h-3"/>
                              Replicar
                            </button>
                          )}

                          {/* Botão cancelar */}
                          {dentroDosPrazo ? (
                            confirmando ? (
                              /* Estado de confirmação: mostra "Confirmar?" + "Não" */
                              <span className="flex items-center gap-1 text-[11px]">
                                <button
                                  onClick={() => handleCancelar(em)}
                                  disabled={cancelando}
                                  className="px-2 py-0.5 rounded bg-red-600 text-white font-semibold hover:bg-red-700 disabled:opacity-40 transition-colors">
                                  {cancelando ? '...' : 'Confirmar'}
                                </button>
                                <button
                                  onClick={() => setCancelConfirmId(null)}
                                  className="px-1.5 py-0.5 rounded text-slate-500 hover:bg-slate-100 transition-colors">
                                  Não
                                </button>
                              </span>
                            ) : (
                              <button
                                onClick={() => handleCancelar(em)}
                                disabled={cancelando || downloadingId === em.id}
                                title="Cancelar NFS-e"
                                className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40 transition-colors">
                                {cancelando
                                  ? <div className="w-3.5 h-3.5 border-2 border-red-400 border-t-transparent rounded-full animate-spin"/>
                                  : <IcBan/>}
                              </button>
                            )
                          ) : (
                            /* Fora do prazo: ícone cinza com tooltip */
                            <span title="Prazo de cancelamento expirado (máximo 48h após emissão)"
                              className="p-1 cursor-not-allowed opacity-30">
                              <IcBan/>
                            </span>
                          )}
                        </div>
                      )
                    })()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {/* Botão carregar mais registros */}
        {histHasMore && (
          <div className="flex justify-center pt-4 pb-2">
            <button
              onClick={loadMoreHistory}
              disabled={loadingHistory}
              className="flex items-center gap-2 px-5 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 transition-colors disabled:opacity-50">
              {loadingHistory
                ? <div className="w-4 h-4 border-2 border-slate-400 border-t-transparent rounded-full animate-spin"/>
                : null}
              Carregar mais
            </button>
          </div>
        )}
      </div>

      {/* Modal — adicionar/editar tomador */}
      {showModal && (
        <TomadorModal
          initial={editIdx !== null ? pending[editIdx] : null}
          onSave={handleSaveModal}
          onClose={() => { setShowModal(false); setEditIdx(null) }}
          retDefaults={retDefaults}
          issAliquota={issAliquota}
          reformaDefaults={reformaDefaults}
          nfseDefaults={nfseDefaults}
        />
      )}

      {/* Modal — corrigir e reemitir nota do histórico */}
      {reemitirTarget && (
        <TomadorModal
          initial={reemitirTarget.formData}
          onSave={handleConfirmReemitir}
          onClose={() => !reemitirLoading && setReemitirTarget(null)}
          retDefaults={retDefaults}
          issAliquota={issAliquota}
          reformaDefaults={reformaDefaults}
          nfseDefaults={nfseDefaults}
          saveLabel="Cancelar original e emitir nova"
          saveBusy={reemitirLoading}
        />
      )}

      {/* Modal — picker de nota do mês anterior para replicar */}
      {showReplicarPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div>
                <h3 className="font-semibold text-slate-800">Replicar nota do mês anterior</h3>
                <p className="text-xs text-slate-500 mt-0.5">Selecione uma nota emitida no mês passado para usar como base</p>
              </div>
              <button
                onClick={() => setShowReplicarPicker(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition-colors">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div className="overflow-y-auto flex-1 p-3">
              {loadingReplicarPicker ? (
                <div className="flex items-center justify-center py-12 text-slate-400">
                  <div className="w-6 h-6 border-2 border-violet-300 border-t-violet-600 rounded-full animate-spin mr-2"/>
                  Buscando notas...
                </div>
              ) : replicarPickerNotes.length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  <IcDoc c="w-10 h-10 mx-auto mb-3 opacity-30"/>
                  <p className="text-sm">Nenhuma nota emitida no mês anterior.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {replicarPickerNotes.map(em => (
                    <button
                      key={em.id}
                      onClick={() => { setShowReplicarPicker(false); handleReplicar(em) }}
                      className="w-full flex items-center justify-between px-3 py-3 rounded-xl hover:bg-violet-50 transition-colors text-left group">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-slate-800 text-sm truncate">{em.tomador_nome || '—'}</p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {em.numero_nfse ? `NFS-e ${em.numero_nfse}` : 'Sem número'} · {em.competencia || ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 ml-3 shrink-0">
                        <span className="text-sm font-semibold text-slate-700">
                          {em.valor_servico != null
                            ? `R$ ${Number(em.valor_servico).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
                            : '—'}
                        </span>
                        <IcCopy c="w-4 h-4 text-violet-400 group-hover:text-violet-600 transition-colors"/>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal — replicar nota para o mês atual */}
      {replicarTarget && (
        <TomadorModal
          initial={replicarTarget}
          onSave={formData => {
            setPending(p => [...p, formData])
            setReplicarTarget(null)
          }}
          onClose={() => setReplicarTarget(null)}
          retDefaults={retDefaults}
          issAliquota={issAliquota}
          reformaDefaults={reformaDefaults}
          nfseDefaults={nfseDefaults}
          saveLabel="Adicionar à fila de emissão"
        />
      )}

      {/* Modal — importar de OFX */}
      {showImportOfxModal && (
        <ImportOfxModal
          onImport={rows => { setPending(p => [...p, ...rows]); setShowImportOfxModal(false) }}
          onClose={() => setShowImportOfxModal(false)}
          defaultLc116={profileLc116}
        />
      )}

      {/* Modal — importar de XLS */}
      {showImportModal && (
        <ImportXlsModal
          onImport={handleImportRows}
          onClose={() => setShowImportModal(false)}
          retDefaults={retDefaults}
        />
      )}
    </div>
  )
}
