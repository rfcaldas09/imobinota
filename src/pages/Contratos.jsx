import { useState, useMemo, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { emitirUmaCobranca, mesLabel, MESES } from '../lib/cobrancas'
import { reducaoPadrao, fmtPct, CCLASSTRIB_TABELA_VERSAO } from '../lib/cclasstrib'
import MonthPicker from '../components/MonthPicker'
import Badge from '../components/Badge'
import Lc116Picker from '../components/Lc116Picker'
import OnboardingWizard, { OnboardingBanner, useOnboarding } from '../components/OnboardingWizard'
import AfiliadoModal from '../components/AfiliadoModal'
import SimuladorNfse2027, { podeSimularNfse2027 } from '../components/SimuladorNfse2027'
import * as XLSX from 'xlsx'

const ic = (d, cls='') => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" className={`w-5 h-5 ${cls}`}
    dangerouslySetInnerHTML={{ __html: d }} />
)
const IcSearch  = ({ c='' }) => ic('<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>', c)
const IcPlus    = ({ c='' }) => ic('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>', c)
const IcSend    = ({ c='' }) => ic('<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>', c)
const IcX       = ({ c='' }) => ic('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>', c)
const IcCheck   = ({ c='' }) => ic('<polyline points="20 6 9 17 4 12"/>', c)
const IcMail    = ({ c='' }) => ic('<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>', c)
const IcPencil  = ({ c='' }) => ic('<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>', c)
const IcChevR   = ({ c='' }) => ic('<polyline points="9 18 15 12 9 6"/>', c)
const IcChevL   = ({ c='' }) => ic('<polyline points="15 18 9 12 15 6"/>', c)
const IcScan    = ({ c='' }) => ic('<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="3" y1="12" x2="21" y2="12"/>', c)
const IcTrash   = ({ c='' }) => ic('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>', c)
const IcUpload  = ({ c='' }) => ic('<polyline points="16 16 12 12 8 16"/><line x1="12" y1="12" x2="12" y2="21"/><path d="M20.39 18.39A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.3"/>', c)

const fmt     = v => Number(v).toLocaleString('pt-BR', { style:'currency', currency:'BRL' })
const fmtDate = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR') : '—'

// ── EmailTagInput — campo de múltiplos e-mails estilo Outlook ─────
function EmailTagInput({ value, onChange, placeholder = 'email@exemplo.com' }) {
  const [inputVal, setInputVal] = useState('')
  const inputRef = useRef(null)
  const tags = (value || '').split(';').map(e => e.trim()).filter(Boolean)

  const addTag = (email) => {
    const t = email.trim()
    if (!t) return
    const newTags = [...tags, t]
    onChange(newTags.join(';'))
    setInputVal('')
  }

  const removeTag = (idx) => {
    const newTags = tags.filter((_, i) => i !== idx)
    onChange(newTags.join(';'))
  }

  const handleKeyDown = (e) => {
    if (e.key === ';' || e.key === 'Enter') {
      e.preventDefault()
      addTag(inputVal)
    } else if (e.key === 'Backspace' && !inputVal && tags.length > 0) {
      removeTag(tags.length - 1)
    }
  }

  const handleChange = (e) => {
    const v = e.target.value
    if (v.includes(';')) {
      const parts = v.split(';')
      parts.slice(0, -1).forEach(p => { if (p.trim()) addTag(p) })
      setInputVal(parts[parts.length - 1])
    } else {
      setInputVal(v)
    }
  }

  const handleBlur = () => { if (inputVal.trim()) addTag(inputVal) }

  return (
    <div
      className="flex flex-wrap gap-1 items-start min-h-[36px] border border-slate-200 rounded-lg px-2 py-1.5 bg-white focus-within:ring-2 focus-within:ring-emerald-400 focus-within:border-transparent cursor-text"
      onMouseDown={e => { if (e.target === e.currentTarget) { e.preventDefault(); inputRef.current?.focus() } }}
    >
      {tags.map((tag, i) => (
        <span key={i} className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-800 text-xs font-medium px-2 py-0.5 rounded-full border border-emerald-200 mt-0.5">
          {tag}
          <button type="button" onMouseDown={e => { e.preventDefault(); removeTag(i) }}
            className="text-emerald-400 hover:text-emerald-700 leading-none">×</button>
        </span>
      ))}
      <input
        ref={inputRef}
        type="text"
        value={inputVal}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        placeholder={tags.length === 0 ? placeholder : '+ adicionar'}
        className="flex-1 min-w-[140px] text-sm text-slate-700 outline-none bg-transparent py-0.5"
      />
    </div>
  )
}

// ── Máscaras de input ──────────────────────────────────────────────
const digits = v => v.replace(/\D/g, '')

const maskCpfCnpj = raw => {
  const d = digits(raw).slice(0, 14)
  if (d.length <= 11) {
    // CPF: 000.000.000-00
    if (d.length <= 3) return d
    if (d.length <= 6) return `${d.slice(0,3)}.${d.slice(3)}`
    if (d.length <= 9) return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6)}`
    return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9)}`
  }
  // CNPJ: 00.000.000/0000-00
  if (d.length <= 2) return d
  if (d.length <= 5) return `${d.slice(0,2)}.${d.slice(2)}`
  if (d.length <= 8) return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5)}`
  if (d.length <= 12) return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5,8)}/${d.slice(8)}`
  return `${d.slice(0,2)}.${d.slice(2,5)}.${d.slice(5,8)}/${d.slice(8,12)}-${d.slice(12)}`
}

const maskPhone = raw => {
  const d = digits(raw).slice(0, 11)
  if (d.length === 0) return ''
  if (d.length <= 2) return `(${d}`
  if (d.length <= 6) return `(${d.slice(0,2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`
  return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}` // celular: (00) 00000-0000
}

const isCpfCnpjValid = v => {
  const d = digits(v)
  return d.length === 0 || d.length === 11 || d.length === 14
}
const isPhoneValid = v => {
  const d = digits(v)
  return d.length === 0 || d.length === 10 || d.length === 11
}

const FILTERS  = ['Todos', 'Ativo', 'Inativo', 'Por Vencer']
const PER_PAGE = 50

const isExpiringSoon = (c) => {
  if (!c.end) return false
  const diff = (new Date(c.end) - new Date()) / 86400000
  return diff >= 0 && diff <= 60
}

// Converte string com vírgula decimal ou número para float (ex: '3,00' → 3)
// parsePctMod: converte string com vírgula decimal para float (ex: '3,00' → 3)
const parsePctMod = v => parseFloat((v || '').toString().replace(',', '.')) || null

// Padrão nacional de retenções federais
const NAT_RET_DEFAULT_CTR = { pIRRF: '1,50', pCSLL: '1,00', pCOFINS: '3,00', pPIS: '0,65', pINSS: '' }

// Constrói defaults de retenção a partir dos dados do perfil
const mkRetDefaultsCtr = (profile) => ({
  pIRRF:   profile?.ret_irrf   != null ? String(profile.ret_irrf).replace('.', ',')   : NAT_RET_DEFAULT_CTR.pIRRF,
  pCSLL:   profile?.ret_csll   != null ? String(profile.ret_csll).replace('.', ',')   : NAT_RET_DEFAULT_CTR.pCSLL,
  pCOFINS: profile?.ret_cofins != null ? String(profile.ret_cofins).replace('.', ',') : NAT_RET_DEFAULT_CTR.pCOFINS,
  pPIS:    profile?.ret_pis    != null ? String(profile.ret_pis).replace('.', ',')    : NAT_RET_DEFAULT_CTR.pPIS,
  pINSS:   profile?.ret_inss   != null ? String(profile.ret_inss).replace('.', ',')   : NAT_RET_DEFAULT_CTR.pINSS,
})

// ── Parser de planilha XLS → contratos ────────────────────────────
function parseContratosXls(data, retDefaults = NAT_RET_DEFAULT_CTR) {
  return data.map((row, i) => {
    // Normaliza todas as chaves para maiúsculas — aceita colunas em qualquer capitalização
    const r = Object.fromEntries(Object.entries(row).map(([k, v]) => [k.trim().toUpperCase(), v]))

    const nome = String(r['NOME COMPLETO'] || r['NOME'] || '').trim()

    // CPF: Excel armazena como número, perdendo zeros à esquerda → repadding
    let cpfRaw = String(r['CPF/CNPJ'] || r['CPF'] || r['CNPJ'] || '').replace(/\D/g, '')
    if (cpfRaw && cpfRaw.length < 11)  cpfRaw = cpfRaw.padStart(11, '0')   // CPF
    else if (cpfRaw && cpfRaw.length > 11 && cpfRaw.length < 14) cpfRaw = cpfRaw.padStart(14, '0') // CNPJ
    const cpf = cpfRaw ? maskCpfCnpj(cpfRaw) : ''

    const email    = String(r['E-MAIL'] || r['EMAIL'] || '').trim()
    const phone    = String(r['TELEFONE'] || '').trim()
    // Contato do locatário (colunas separadas — não sobrescreve email/phone do proprietário)
    const locTel   = String(r['LOCATÁRIO TELEFONE'] || r['LOCATARIO TELEFONE'] || '').trim()
    const locEmail = String(r['LOCATÁRIO EMAIL'] || r['LOCATARIO EMAIL'] || r['E-MAIL LOCATÁRIO'] || '').trim()
    const property = String(r['REFERÊNCIA'] || r['REFERENCIA'] || '').trim()

    // Datas — openpyxl e XLSX retornam Date ou string
    const parseDate = v => {
      if (!v) return ''
      if (v instanceof Date) return v.toISOString().slice(0, 10)
      const s = String(v)
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
      return ''
    }
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1)
    const defaultStart = tomorrow.toISOString().slice(0, 10)
    const start = parseDate(r['INÍCIO DO CONTRATO'] || r['INICIO DO CONTRATO'] || r['INÍCIO'] || r['INICIO']) || defaultStart
    const end   = parseDate(r['FIM DO CONTRATO'] || r['FIM'] || '')

    // Valor
    const vRaw = r['VALOR'] ?? 0
    const value = typeof vRaw === 'number' ? vRaw : parseFloat(String(vRaw).replace(/\./g,'').replace(',','.')) || 0

    const dueDay = parseInt(r['DIA VENC.'] || r['DIA VENCIMENTO'] || r['DIA VENC'] || 10) || 10

    const discriminacaoServico = String(
      r['DISCRIMINAÇÃO DO SERVIÇO'] || r['DISCRIMINAÇÃO'] ||
      r['MOTIVO DO PAGAMENTO:'] || r['MOTIVO DO PAGAMENTO'] || r['MOTIVO'] ||
      r['DADOS PGTO. (OBS.)'] || r['OBS'] || r['OBSERVAÇÃO'] || ''
    ).trim()

    // LC 116 da planilha — extrai só o código (ex: "25.03 - ..." → "25.03")
    const lc116Raw = String(r['CÓDIGO SERVIÇO LC 116'] || r['LC 116'] || r['LC116'] || r['LLC116'] || r['LC-116'] || '').trim()
    const codServicoLc116 = lc116Raw ? lc116Raw.split(' - ')[0].trim() : ''

    // ── Dados do imóvel (modo contabilidade — locação imobiliária) ──
    const parseCep8 = v => { const d = String(v||'').replace(/\D/g,'').padStart(8,'0'); return d.replace(/^0+$/,'') }
    const imovelCib             = String(r['CIB'] || r['CIB IMÓVEL'] || '').trim().toUpperCase() || null
    const imovelInscricaoFiscal = String(r['INSCRIÇÃO FISCAL'] || r['INSCRICAO FISCAL'] || r['INSCRIÇÃO IMOBILIÁRIA'] || r['INSCRICAO IMOBILIARIA'] || '').trim() || null
    const imovelFinalidade      = String(r['FINALIDADE'] || r['FINALIDADE IMÓVEL'] || '').toLowerCase().includes('comercial') ? 'comercial' : 'residencial'
    const imovelCep             = parseCep8(r['CEP IMÓVEL'] || r['CEP IMOVEL'])

    // CEP do tomador — usa coluna 'CEP' se existir, caso contrário usa CEP do imóvel
    const cepRaw = String(r['CEP'] || '').replace(/\D/g, '').padStart(8, '0')
    const tamaCepExplicito = cepRaw.replace(/^0+$/, '')
    const tamaCep = tamaCepExplicito || imovelCep // fallback: mesmo CEP do imóvel
    const imovelLogradouro      = String(r['LOGRADOURO IMÓVEL'] || r['LOGRADOURO IMOVEL'] || r['ENDEREÇO IMÓVEL'] || r['ENDERECO IMOVEL'] || '').trim() || null
    const imovelNumero          = String(r['NÚMERO IMÓVEL'] || r['NUMERO IMOVEL'] || r['NRO IMÓVEL'] || r['NRO IMOVEL'] || '').trim() || null
    const imovelComplemento     = String(r['COMPLEMENTO IMÓVEL'] || r['COMPLEMENTO IMOVEL'] || '').trim() || null
    const imovelBairro          = String(r['BAIRRO IMÓVEL'] || r['BAIRRO IMOVEL'] || '').trim() || null
    const imovelCodMun          = String(r['CÓD. MUNICÍPIO IMÓVEL'] || r['COD MUNICIPIO IMOVEL'] || r['IBGE IMÓVEL'] || r['IBGE IMOVEL'] || '').replace(/\D/g,'').slice(0,7) || null
    const imovelMunNome         = String(r['MUNICÍPIO IMÓVEL'] || r['MUNICIPIO IMOVEL'] || '').trim() || null
    const codNbs                = String(r['NBS'] || r['CÓD. NBS'] || r['COD NBS'] || '').trim() || null

    // ── Campos de gestão legado ──
    const numContrato = String(r['Nº CONTRATO'] || r['N CONTRATO'] || r['NUM CONTRATO'] || r['NUMERO CONTRATO'] || '').trim() || null
    const situacaoLocacaoRaw = String(r['Situação'] || r['Situacao'] || '').trim()
    const situacaoLocacao = ['Andamento','Em desocupação','Desocupado'].includes(situacaoLocacaoRaw) ? situacaoLocacaoRaw : 'Andamento'
    // Chaves já normalizadas em maiúsculas (r = chaves .toUpperCase())
    const pctMulta    = parseFloat(String(r['MULTA (%)'] || r['% MULTA'] || r['PCT MULTA'] || '').replace(',','.')) || null
    const pctJurosMes = parseFloat(String(r['JUROS MÊS (%)'] || r['JUROS MES (%)'] || r['% JUROS'] || r['PCT JUROS'] || '').replace(',','.')) || null

    return {
      _id:                    i,
      tenant:                 nome,
      cpf,
      email,
      phone,
      property,
      start,
      end,
      value,
      dueDay,
      discriminacaoServico,
      codServicoLc116,   // vem da planilha; fallback para o campo do modal no handleImport
      tamaCep,
      // Endereço do tomador — preenchido pelo lookup ViaCEP após o parse
      tomaLogradouro: '', tomaNumero: '', tamaBairro: '', tamaCodMun: '', tamaMunNome: '',
      seguroFinanceiro: parseFloat(String(r['GARANTIDORA'] || r['SEGURO FINANCEIRO'] || r['PARCELA GARANTIDORA'] || 0).replace(',','.')) || 0,
      seguroIncendio:         0,
      iptu:                   0,
      status:                 'Ativo',
      solicitarDiscriminacaoMensal: false,
      issRetido:              false,
      // Imóvel (contabilidade)
      imovelCib, imovelInscricaoFiscal, imovelFinalidade,
      imovelCep, imovelLogradouro, imovelNumero, imovelComplemento,
      imovelBairro, imovelCodMun, imovelMunNome, codNbs,
      // Gestão legado
      numContrato, situacaoLocacao,
      pctMulta: pctMulta != null ? String(pctMulta).replace('.',',') : '',
      pctJurosMes: pctJurosMes != null ? String(pctJurosMes).replace('.',',') : '',
      sitImovel: String(r['SIT IMOVEL'] || r['SIT IMÓVEL'] || r['SITUAÇÃO DO IMÓVEL'] || '').trim(),
      locatarioNome:     String(r['LOCATÁRIO NOME'] || r['LOCATARIO NOME'] || r['NOME LOCATÁRIO'] || '').trim(),
      locatarioTelefone: locTel,
      locatarioEmail:    locEmail,
      obsContrato: '', indiceCorrecao: 'Nenhum',
      ...retDefaults,
    }
  }).filter(r => r.tenant && r.value > 0)
}

// ── Modal: importar contratos de planilha XLS ─────────────────────
function ImportContratosModal({ onImport, onClose, retDefaults = NAT_RET_DEFAULT_CTR }) {
  const [step, setStep]           = useState('upload')
  const [rows, setRows]           = useState([])
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [fileName, setFileName]   = useState('')
  const [dragOver, setDragOver]   = useState(false)
  const [parseErr, setParseErr]   = useState('')
  const [lc116, setLc116]         = useState('')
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
        const parsed = parseContratosXls(data, retDefaults)
        if (!parsed.length) {
          setParseErr('Nenhuma linha válida encontrada. Verifique se a planilha tem "NOME COMPLETO" e "VALOR".')
          return
        }
        setRows(parsed)
        setSelectedIds(new Set(parsed.map(r => r._id)))
        setFileName(file.name)
        setStep('preview')

        // Lookup ViaCEP em background para CEP do tomador e do imóvel
        const fetchCep = async cep => {
          try {
            const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`)
            const d = await res.json()
            return d.erro ? null : d
          } catch { return null }
        }

        const hasToma  = parsed.some(r => r.tamaCep)
        const hasImovel = parsed.some(r => r.imovelCep)
        if (hasToma || hasImovel) {
          setCepLoading(true)
          const enriched = await Promise.all(parsed.map(async row => {
            let out = { ...row }
            if (row.tamaCep) {
              const d = await fetchCep(row.tamaCep)
              if (d) Object.assign(out, {
                tomaLogradouro: d.logradouro || '',
                tamaBairro:     d.bairro     || '',
                tamaCodMun:     d.ibge       || '',
                tamaMunNome:    d.localidade || '',
              })
            }
            if (row.imovelCep) {
              const d = await fetchCep(row.imovelCep)
              if (d) Object.assign(out, {
                imovelLogradouro: out.imovelLogradouro || d.logradouro || '',
                imovelBairro:     out.imovelBairro     || d.bairro     || '',
                imovelCodMun:     out.imovelCodMun     || d.ibge       || '',
                imovelMunNome:    out.imovelMunNome     || d.localidade || '',
              })
            }
            return out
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
  const toggleAll    = () => allSelected ? setSelectedIds(new Set()) : setSelectedIds(new Set(rows.map(r => r._id)))
  const toggleRow    = id => setSelectedIds(prev => {
    const next = new Set(prev)
    next.has(id) ? next.delete(id) : next.add(id)
    return next
  })

  const handleImport = () => {
    const toImport = rows
      .filter(r => selectedIds.has(r._id))
      .map(r => ({ ...r, codServicoLc116: r.codServicoLc116 || lc116 || null }))
    onImport(toImport)
  }

  const fmtVal = v => Number(v || 0).toLocaleString('pt-BR', { style:'currency', currency:'BRL' })

  // ── Upload step ─────────────────────────────────────────────────
  if (step === 'upload') return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100">
          <h2 className="text-base font-bold text-slate-800">Importar Contratos de planilha</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><IcX c="w-5 h-5"/></button>
        </div>
        <div className="px-6 py-5 space-y-5">
          {/* Código LC 116 padrão */}
          <div>
            <Lc116Picker
              value={lc116}
              onChange={setLc116}
              label="Código LC 116 padrão (usado quando a planilha não tiver preenchido)"
            />
            <p className="text-xs text-slate-400 mt-1">Contratos com LC 116 preenchido na planilha usarão o valor da planilha.</p>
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
              <p className="font-bold text-slate-500 uppercase tracking-wide text-[10px]">Dados do Contrato</p>
              {[
                { label: 'Nome',           cols: 'Nome Completo, Nome' },
                { label: 'CPF / CNPJ',    cols: 'CPF/CNPJ, CPF, CNPJ' },
                { label: 'E-mail',         cols: 'E-mail, Email' },
                { label: 'Telefone',       cols: 'Telefone' },
                { label: 'Referência',     cols: 'Referência, Referencia' },
                { label: 'Valor',          cols: 'Valor' },
                { label: 'Dia vencimento', cols: 'Dia Venc., Dia Vencimento, Dia Venc' },
                { label: 'Início',         cols: 'Início do Contrato, Inicio do Contrato, Início, Inicio' },
                { label: 'Fim',            cols: 'Fim do Contrato, Fim' },
                { label: 'Discriminação',  cols: 'Discriminação do Serviço, Discriminação, Motivo do Pagamento:, Motivo do Pagamento, Motivo, Dados Pgto. (Obs.), Obs, Observação' },
                { label: 'LC 116',         cols: 'Código Serviço LC 116, LC 116, LC116, LLC116, LC-116' },
                { label: 'CEP tomador',    cols: 'CEP (preenche endereço do tomador automaticamente via ViaCEP)' },
              ].map(({ label, cols }) => (
                <div key={label} className="flex gap-2">
                  <span className="font-semibold text-slate-700 whitespace-nowrap w-36 shrink-0">{label}</span>
                  <span className="text-slate-500">{cols}</span>
                </div>
              ))}
              <p className="pt-2 font-bold text-amber-600 uppercase tracking-wide text-[10px]">Dados do Imóvel (modo contabilidade)</p>
              {[
                { label: 'CIB',                cols: 'CIB, CIB Imóvel' },
                { label: 'Inscrição fiscal',   cols: 'Inscrição Fiscal, Inscricao Fiscal, Inscrição Imobiliária, Inscricao Imobiliaria' },
                { label: 'Finalidade',         cols: 'Finalidade, Finalidade Imóvel  (valores: residencial ou comercial)' },
                { label: 'CEP imóvel',         cols: 'CEP Imóvel, CEP Imovel' },
                { label: 'Logradouro',         cols: 'Logradouro Imóvel, Logradouro Imovel, Endereço Imóvel, Endereco Imovel' },
                { label: 'Número',             cols: 'Número Imóvel, Numero Imovel, Nro Imóvel, Nro Imovel' },
                { label: 'Complemento',        cols: 'Complemento Imóvel, Complemento Imovel' },
                { label: 'Bairro',             cols: 'Bairro Imóvel, Bairro Imovel' },
                { label: 'Cód. município',     cols: 'Cód. Município Imóvel, Cod Municipio Imovel, IBGE Imóvel, IBGE Imovel' },
                { label: 'Município',          cols: 'Município Imóvel, Municipio Imovel' },
                { label: 'NBS',                cols: 'NBS, Cód. NBS, Cod NBS  (ex: 1.1002.10.00)' },
              ].map(({ label, cols }) => (
                <div key={label} className="flex gap-2">
                  <span className="font-semibold text-slate-700 whitespace-nowrap w-36 shrink-0">{label}</span>
                  <span className="text-slate-500">{cols}</span>
                </div>
              ))}
              <p className="pt-1 text-slate-400">Os nomes das colunas não precisam estar em maiúsculas.</p>
            </div>
          </details>

          {parseErr && <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg">{parseErr}</p>}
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

  // ── Preview step ────────────────────────────────────────────────
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl my-auto">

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

        {/* Controls */}
        <div className="px-6 py-3 border-b border-slate-100 flex items-center justify-between flex-wrap gap-3 bg-slate-50">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="min-w-64">
              <Lc116Picker value={lc116} onChange={setLc116} label="Código LC 116 padrão"/>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={toggleAll} className="text-xs font-semibold text-indigo-600 hover:underline">
              {allSelected ? 'Desmarcar todos' : 'Selecionar todos'}
            </button>
            <span className="text-xs font-semibold bg-indigo-100 text-indigo-700 px-2.5 py-1 rounded-full">
              {selectedIds.size} de {rows.length} selecionados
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
                <th className="px-3 py-2.5 text-left">Referência</th>
                <th className="px-3 py-2.5 text-right">Valor</th>
                <th className="px-3 py-2.5 text-center">Dia Venc.</th>
                <th className="px-3 py-2.5 text-left">Início</th>
                <th className="px-3 py-2.5 text-left">Obs.</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const checked = selectedIds.has(row._id)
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
                      <p className="font-medium text-slate-800 truncate max-w-[180px]">{row.tenant}</p>
                      {row.email && <p className="text-xs text-slate-400 truncate max-w-[180px]">{row.email}</p>}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-slate-500">{row.cpf || '—'}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-600 max-w-[140px] truncate" title={row.property}>
                      {row.property || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-slate-800 whitespace-nowrap">
                      {fmtVal(row.value)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-slate-600">{row.dueDay}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-500">{row.start || '—'}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-400 max-w-[140px] truncate" title={row.discriminacaoServico}>
                      {row.discriminacaoServico || '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* Nota */}
        <p className="text-xs text-slate-400 px-6 pt-4">
          💡 Retenções federais padrão serão aplicadas (IRRF 1,5%, CSLL 1%, COFINS 3%, PIS 0,65%). ISS não retido. Cobrança do mês corrente criada automaticamente ao importar.
        </p>

        {/* Footer */}
        <div className="flex gap-2 px-6 py-5 border-t border-slate-100 mt-2">
          <button onClick={() => setStep('upload')}
            className="px-4 py-2 border border-slate-200 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-50">
            ← Voltar
          </button>
          <button onClick={handleImport} disabled={noneSelected}
            className="flex-1 py-2 bg-indigo-600 text-white rounded-xl text-sm font-semibold hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed">
            Importar selecionados ({selectedIds.size})
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Componentes do formulário (fora do ContractForm para não perder foco) ──
function FormInp({ value, onChange, invalid, ...rest }) {
  const border = invalid
    ? 'border-red-400 focus:ring-red-300'
    : 'border-slate-200 focus:ring-indigo-500'
  return (
    <input value={value ?? ''} onChange={onChange}
      className={`w-full px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 transition-colors ${border}`}
      {...rest} />
  )
}

function Row({ label, children }) {
  return (
    <div>
      <label className="text-xs font-medium text-slate-500 block mb-1">{label}</label>
      {children}
    </div>
  )
}

// Valida formato CIB: AAAAAAA-D (7 alfanum + hífen + 1 dígito)
const isCibValid = v => !v || /^[A-Z0-9]{7}-\d$/.test(v.toUpperCase())

// ── Formulário compartilhado (Novo / Editar) ──────────────────────
function ContractForm({ initial, onSave, onClose, title, saveLabel, accentColor = 'bg-indigo-500', saving, retDefaults = NAT_RET_DEFAULT_CTR, isContabilidade = false }) {
  const { controlaGarantidora } = useAuth()
  const isPacoteUser = isContabilidade && controlaGarantidora
  const blank = {
    tenant: '', cpf: '', property: '', value: '', seguroFinanceiro: '0',
    seguroIncendio: '0', iptu: '0', dueDay: '10',
    email: '', phone: '', start: new Date().toISOString().slice(0,10),
    end: '', status: 'Ativo', codServicoLc116: '',
    discriminacaoServico: '', solicitarDiscriminacaoMensal: false,
    // Endereço do tomador (locatário)
    tomaLogradouro: '', tomaNumero: '', tamaBairro: '', tamaCep: '', tamaCodMun: '', tamaMunNome: '',
    // Dados do imóvel (modo contabilidade)
    imovelCib: '', imovelInscricaoFiscal: '', imovelFinalidade: 'residencial',
    imovelLogradouro: '', imovelNumero: '', imovelComplemento: '', imovelBairro: '',
    imovelCep: '', imovelCodMun: '', imovelMunNome: '',
    codNbs: null,
    // Certificado A1 por proprietário (modo contabilidade)
    certPfxPath: '', certSenha: '',
    // Gestão (modo contabilidade — legado)
    numContrato: '', situacaoLocacao: 'Andamento', sitImovel: '', obsContrato: '',
    locatarioNome: '', locatarioTelefone: '', locatarioEmail: '',
    pctMulta: '', pctJurosMes: '', indiceCorrecao: 'Nenhum',
    // Pacote de aluguel (Cau ê — is_contabilidade)
    condominio: '', estimativaAgua: '', estimativaEnergia: '', outrosEncargos: '',
    // Retenções — federais pré-preenchidas com defaults do perfil (ou padrão nacional)
    issRetido: false, ...retDefaults,
  }
  const [f, setF] = useState({ ...blank, ...initial })
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  const maskPct = v => {
    const c = v.replace(/[^\d,]/g, '').replace(/,+/g, ',')
    const [int, dec] = c.split(',')
    return dec !== undefined ? `${(int||'').slice(0,3)},${dec.slice(0,2)}` : (int||'').slice(0,3)
  }
  const parsePctLocal = v => parseFloat((v||'').replace(',','.')) || 0

  const [cepLoading, setCepLoading] = useState(false)
  const buscarCep = async (cep, target = 'tomador') => {
    const digits = cep.replace(/\D/g, '')
    if (digits.length !== 8) return
    setCepLoading(target)
    try {
      const r = await fetch(`https://viacep.com.br/ws/${digits}/json/`)
      const d = await r.json()
      if (!d.erro) {
        if (target === 'tomador') {
          setF(p => ({
            ...p,
            tomaLogradouro: d.logradouro || p.tomaLogradouro,
            tamaBairro:     d.bairro     || p.tamaBairro,
            tamaCodMun:     d.ibge       || p.tamaCodMun,
            tamaMunNome:    d.localidade || p.tamaMunNome,
          }))
        } else {
          setF(p => ({
            ...p,
            imovelLogradouro: d.logradouro || p.imovelLogradouro,
            imovelBairro:     d.bairro     || p.imovelBairro,
            imovelCodMun:     d.ibge       || p.imovelCodMun,
            imovelMunNome:    d.localidade || p.imovelMunNome,
          }))
        }
      }
    } catch { /* silencia */ } finally { setCepLoading(false) }
  }

  // Certificado A1 por proprietário
  const [certUploading, setCertUploading] = useState(false)
  const [certMsg, setCertMsg]             = useState(null)
  const certFileRef = useRef(null)

  const handleCertUpload = async (file, userId) => {
    if (!file) return
    setCertUploading(true)
    setCertMsg(null)
    try {
      const { supabase: sb } = await import('../lib/supabase')
      const safeName = file.name
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/_+/g, '_')
      // path relativo ao bucket — NÃO incluir o nome do bucket aqui
      const path = `${userId}/contratos/${Date.now()}_${safeName}`
      const { error: upErr } = await sb.storage.from('certificados-nfse').upload(path, file, { upsert: true, contentType: 'application/x-pkcs12' })
      if (upErr) throw upErr
      set('certPfxPath', path)
      setCertMsg({ ok: true, msg: `Certificado "${file.name}" enviado.` })
    } catch (err) {
      setCertMsg({ ok: false, msg: err.message || 'Erro ao enviar certificado.' })
    } finally { setCertUploading(false) }
  }

  const vServNum = parseFloat(f.value||0) || 0
  const calcRetV = pct => pct > 0 ? (vServNum * pct / 100) : 0
  const retIRRF   = calcRetV(parsePctLocal(f.pIRRF))
  const retCSLL   = calcRetV(parsePctLocal(f.pCSLL))
  const retCOFINS = calcRetV(parsePctLocal(f.pCOFINS))
  const retPIS    = calcRetV(parsePctLocal(f.pPIS))
  const retINSS   = calcRetV(parsePctLocal(f.pINSS))
  const totalRet  = retIRRF + retCSLL + retCOFINS + retPIS + retINSS

  const TAX_FIELDS_C = [
    { key: 'pIRRF',   label: 'IRRF',   ret: retIRRF   },
    { key: 'pCSLL',   label: 'CSLL',   ret: retCSLL   },
    { key: 'pCOFINS', label: 'COFINS', ret: retCOFINS },
    { key: 'pPIS',    label: 'PIS',    ret: retPIS    },
    { key: 'pINSS',   label: 'INSS',   ret: retINSS   },
  ]

  useEffect(() => {
    const handle = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [onClose])

  const totalValue = (parseFloat(f.value)||0) + (parseFloat(f.seguroFinanceiro)||0) +
                     (parseFloat(f.seguroIncendio)||0) + (parseFloat(f.iptu)||0)

  const handle = () => {
    if (!f.tenant || !f.value) return
    onSave({
      ...f,
      value:            parseFloat(f.value)||0,
      seguroFinanceiro: parseFloat(f.seguroFinanceiro)||0,
      seguroIncendio:   parseFloat(f.seguroIncendio)||0,
      iptu:             parseFloat(f.iptu)||0,
      totalValue,
      dueDay:           parseInt(f.dueDay)||10,
      codServicoLc116:             f.codServicoLc116             || null,
      discriminacaoServico:        f.discriminacaoServico         || null,
      solicitarDiscriminacaoMensal: !!f.solicitarDiscriminacaoMensal,
      // Endereço do tomador (locatário)
      tomaLogradouro: f.tomaLogradouro || '',
      tomaNumero:     f.tomaNumero     || '',
      tamaBairro:     f.tamaBairro     || '',
      tamaCep:        f.tamaCep        || '',
      tamaCodMun:     f.tamaCodMun     || '',
      tamaMunNome:    f.tamaMunNome    || '',
      // Dados do imóvel (modo contabilidade)
      imovelCib:              f.imovelCib              || null,
      imovelInscricaoFiscal:  f.imovelInscricaoFiscal  || null,
      imovelFinalidade:       f.imovelFinalidade        || null,
      imovelLogradouro:       f.imovelLogradouro        || null,
      imovelNumero:           f.imovelNumero            || null,
      imovelComplemento:      f.imovelComplemento       || null,
      imovelBairro:           f.imovelBairro            || null,
      imovelCep:              f.imovelCep               || null,
      imovelCodMun:           f.imovelCodMun            || null,
      imovelMunNome:          f.imovelMunNome           || null,
      codNbs:                 f.codNbs                  || null,
      certPfxPath:            f.certPfxPath             || null,
      certSenha:              f.certSenha               || null,
      // Gestão legado (contabilidade)
      numContrato:      f.numContrato      || null,
      situacaoLocacao:  f.situacaoLocacao  || null,
      sitImovel:        f.sitImovel        || null,
      obsContrato:      f.obsContrato      || null,
      pctMulta:         parsePctLocal(f.pctMulta)    || null,
      pctJurosMes:      parsePctLocal(f.pctJurosMes) || null,
      indiceCorrecao:   f.indiceCorrecao  || null,
      // Retenções
      issRetido:  !!f.issRetido,
      pIRRF:   parsePctLocal(f.pIRRF)   || null,
      pCSLL:   parsePctLocal(f.pCSLL)   || null,
      pCOFINS: parsePctLocal(f.pCOFINS) || null,
      pPIS:    parsePctLocal(f.pPIS)    || null,
      pINSS:   parsePctLocal(f.pINSS)   || null,
    })
  }

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden max-h-[92vh] flex flex-col"
        onClick={e => e.stopPropagation()}>
        <div className={`h-1.5 ${accentColor}`} />
        <div className="flex items-center justify-between px-6 pt-5 pb-3">
          <h3 className="font-bold text-slate-900 text-lg">{title}</h3>
          <button onClick={onClose} className="text-slate-300 hover:text-slate-600"><IcX c="w-5 h-5"/></button>
        </div>

        <div className="overflow-y-auto px-6 pb-2 space-y-3 flex-1">
          {/* Cliente */}
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wide pt-1">Cliente</p>
          <div className="grid grid-cols-2 gap-3">
            <Row label="Nome Completo *">
              <FormInp value={f.tenant} onChange={e => set('tenant', e.target.value)} placeholder="Nome completo"/>
            </Row>
            <Row label={`CPF / CNPJ${f.cpf && !isCpfCnpjValid(f.cpf) ? ' — incompleto' : ''}`}>
              <FormInp
                value={f.cpf}
                onChange={e => set('cpf', maskCpfCnpj(e.target.value))}
                placeholder="000.000.000-00"
                inputMode="numeric"
                invalid={f.cpf && !isCpfCnpjValid(f.cpf)}
              />
            </Row>
          </div>
          <Row label="E-mail">
            <EmailTagInput value={f.email} onChange={v => set('email', v)} placeholder="cliente@email.com"/>
          </Row>
          <div className="grid grid-cols-2 gap-3">
            <Row label={`Telefone${f.phone && !isPhoneValid(f.phone) ? ' — incompleto' : ''}`}>
              <FormInp
                value={f.phone}
                onChange={e => set('phone', maskPhone(e.target.value))}
                placeholder="(47) 99999-0000"
                inputMode="numeric"
                invalid={f.phone && !isPhoneValid(f.phone)}
              />
            </Row>
          </div>

          {/* Endereço do tomador — sempre visível */}
          <div className="border border-slate-200 bg-slate-50 rounded-xl p-3 space-y-2">
              <p className="text-xs font-semibold text-slate-600">Endereço do tomador (opcional — usado na NFS-e)</p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-medium text-slate-500 block mb-1">CEP</label>
                  <div className="relative">
                    <input value={f.tamaCep}
                      onChange={e => {
                        const v = e.target.value.replace(/\D/g,'').slice(0,8)
                        set('tamaCep', v)
                        if (v.length === 8) buscarCep(v)
                      }}
                      placeholder="00000000" maxLength={8}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 font-mono pr-8 bg-white"/>
                    {cepLoading && <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">…</span>}
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500 block mb-1">Município</label>
                  <input value={f.tamaMunNome ? `${f.tamaMunNome} (${f.tamaCodMun})` : f.tamaCodMun}
                    readOnly placeholder="Preenchido pelo CEP"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-100 text-slate-500 font-mono text-xs"/>
                </div>
                <div className="col-span-2">
                  <label className="text-xs font-medium text-slate-500 block mb-1">Logradouro</label>
                  <input value={f.tomaLogradouro} onChange={e => set('tomaLogradouro', e.target.value)} placeholder="Rua, Avenida..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white"/>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500 block mb-1">Número</label>
                  <input value={f.tomaNumero} onChange={e => set('tomaNumero', e.target.value)} placeholder="S/N"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white"/>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-500 block mb-1">Bairro</label>
                  <input value={f.tamaBairro} onChange={e => set('tamaBairro', e.target.value)} placeholder="Bairro"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white"/>
                </div>
              </div>
            </div>

          {/* ── DADOS DO IMÓVEL (apenas modo contabilidade) ── */}
          {isContabilidade && (
            <>
              <p className="text-xs font-bold text-amber-600 uppercase tracking-wide pt-1">Dados do Imóvel (NFS-e Locação)</p>
              <div className="border border-amber-200 bg-amber-50 rounded-xl p-3 space-y-3">

                {/* Referência do Imóvel */}
                <div>
                  <label className="text-xs font-medium text-slate-500 block mb-1">Referência do Imóvel</label>
                  <input value={f.property} onChange={e => set('property', e.target.value)}
                    placeholder="Ex: Apto 302 — Rua das Flores"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"/>
                </div>

                {/* Dados do Locatário */}
                <div>
                  <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wide mb-1">Locatário</p>
                  <div className="space-y-2">
                    <div>
                      <label className="text-xs font-medium text-slate-500 block mb-1">Nome do Locatário</label>
                      <input value={f.locatarioNome || ''} onChange={e => set('locatarioNome', e.target.value)}
                        placeholder="Nome completo do locatário"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"/>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-medium text-slate-500 block mb-1">Telefone</label>
                        <input value={f.locatarioTelefone || ''} onChange={e => set('locatarioTelefone', e.target.value)}
                          placeholder="(47) 99999-0000"
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"/>
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate-500 block mb-1">E-mail</label>
                        <input value={f.locatarioEmail || ''} onChange={e => set('locatarioEmail', e.target.value)}
                          type="email" placeholder="locatario@email.com"
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"/>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Finalidade */}
                <div>
                  <label className="text-xs font-medium text-slate-500 block mb-1">Finalidade</label>
                  <select value={f.imovelFinalidade}
                    onChange={e => {
                      const v = e.target.value
                      set('imovelFinalidade', v)
                      set('codNbs', v === 'residencial' ? '1.1002.10.00' : '1.1002.20.00')
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-400">
                    <option value="residencial">Residencial</option>
                    <option value="comercial">Comercial / Não-Residencial</option>
                  </select>
                </div>

                {/* CIB e Inscrição fiscal */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">
                      CIB{f.imovelCib && !isCibValid(f.imovelCib) ? ' — formato inválido' : ''}
                    </label>
                    <input value={f.imovelCib || ''}
                      onChange={e => set('imovelCib', e.target.value.toUpperCase())}
                      placeholder="AAAAAAA-D"
                      maxLength={9}
                      className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 font-mono bg-white ${
                        f.imovelCib && !isCibValid(f.imovelCib)
                          ? 'border-red-400 focus:ring-red-300'
                          : 'border-slate-200 focus:ring-amber-400'
                      }`}/>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Inscrição Imobiliária (IPTU)</label>
                    <input value={f.imovelInscricaoFiscal || ''}
                      onChange={e => set('imovelInscricaoFiscal', e.target.value)}
                      placeholder="Número da inscrição"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 font-mono bg-white"/>
                  </div>
                </div>

                {/* Código NBS (calculado, editável) */}
                <div>
                  <label className="text-xs font-medium text-slate-500 block mb-1">Código NBS</label>
                  <input value={f.codNbs || ''}
                    onChange={e => set('codNbs', e.target.value)}
                    placeholder="1.1002.10.00"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 font-mono bg-white"/>
                  <p className="text-[11px] text-slate-400 mt-0.5">Auto-preenchido pela finalidade. 1.1002.10.00 = residencial · 1.1002.20.00 = comercial</p>
                </div>

                {/* Endereço do imóvel */}
                <div>
                  <label className="text-xs font-medium text-slate-500 block mb-1">CEP do Imóvel</label>
                  <div className="relative">
                    <input value={f.imovelCep || ''}
                      onChange={e => {
                        const v = e.target.value.replace(/\D/g,'').slice(0,8)
                        set('imovelCep', v)
                        if (v.length === 8) buscarCep(v, 'imovel')
                      }}
                      placeholder="00000000" maxLength={8}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 font-mono pr-8 bg-white"/>
                    {cepLoading === 'imovel' && <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">…</span>}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <label className="text-xs font-medium text-slate-500 block mb-1">Logradouro</label>
                    <input value={f.imovelLogradouro || ''} onChange={e => set('imovelLogradouro', e.target.value)}
                      placeholder="Rua, Avenida…"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"/>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Número</label>
                    <input value={f.imovelNumero || ''} onChange={e => set('imovelNumero', e.target.value)}
                      placeholder="S/N"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"/>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Complemento</label>
                    <input value={f.imovelComplemento || ''} onChange={e => set('imovelComplemento', e.target.value)}
                      placeholder="Apto, Sala…"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"/>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Bairro</label>
                    <input value={f.imovelBairro || ''} onChange={e => set('imovelBairro', e.target.value)}
                      placeholder="Bairro"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"/>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Município</label>
                    <input value={f.imovelMunNome ? `${f.imovelMunNome} (${f.imovelCodMun})` : (f.imovelCodMun || '')}
                      readOnly placeholder="Preenchido pelo CEP"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-100 text-slate-500 font-mono text-xs"/>
                  </div>
                </div>
              </div>

              {/* ── GESTÃO DO CONTRATO ── */}
              <p className="text-xs font-bold text-amber-700 uppercase tracking-wide">Gestão do Contrato</p>
              <div className="border border-amber-100 bg-amber-50 rounded-xl px-4 py-4 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Row label="Nº Contrato (legado)">
                    <FormInp value={f.numContrato} onChange={e => set('numContrato', e.target.value)} placeholder="Ex: 1340"/>
                  </Row>
                  <Row label="Situação da Locação">
                    <select value={f.situacaoLocacao} onChange={e => set('situacaoLocacao', e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-400">
                      {['Andamento','Em desocupação','Desocupado'].map(s => <option key={s}>{s}</option>)}
                    </select>
                  </Row>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Row label="Situação do Imóvel">
                    <select value={f.sitImovel} onChange={e => set('sitImovel', e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-400">
                      <option value="">—</option>
                      {['Baixado','Relocado','Baixado - Foi relocado'].map(s => <option key={s}>{s}</option>)}
                    </select>
                  </Row>
                  <Row label="Índice de Correção">
                    <select value={f.indiceCorrecao} onChange={e => set('indiceCorrecao', e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-400">
                      {['Nenhum','IGP-M','IPCA','INPC'].map(s => <option key={s}>{s}</option>)}
                    </select>
                  </Row>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Multa por Atraso (%)</label>
                    <div className="relative">
                      <input value={f.pctMulta} onChange={e => set('pctMulta', maskPct(e.target.value))}
                        placeholder="0,00"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-400 pr-6"/>
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-500 block mb-1">Juros ao Mês (%)</label>
                    <div className="relative">
                      <input value={f.pctJurosMes} onChange={e => set('pctJurosMes', maskPct(e.target.value))}
                        placeholder="0,00"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-400 pr-6"/>
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                    </div>
                  </div>
                </div>
                <Row label="Observações">
                  <textarea value={f.obsContrato} onChange={e => set('obsContrato', e.target.value)}
                    placeholder="Observações internas sobre o contrato…"
                    rows={2} maxLength={1000}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none"/>
                </Row>
              </div>

            </>
          )}

          {/* ── VIGÊNCIA DO CONTRATO ── */}
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wide pt-1">Vigência do Contrato</p>
          <div className="border border-slate-200 bg-slate-50 rounded-xl p-3 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Row label="Início do Contrato">
                <FormInp value={f.start} onChange={e => set('start', e.target.value)} type="date"/>
              </Row>
              <Row label="Fim do Contrato">
                <FormInp value={f.end} onChange={e => set('end', e.target.value)} type="date"/>
              </Row>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Row label="Dia de Vencimento">
                <FormInp value={f.dueDay} onChange={e => set('dueDay', e.target.value)} type="number" min="1" max="31"/>
              </Row>
              <Row label="Status do contrato">
                <select value={f.status} onChange={e => set('status', e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                  {['Ativo','Inativo'].map(s => <option key={s}>{s}</option>)}
                </select>
              </Row>
            </div>
          </div>

          {/* Composição financeira */}
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wide pt-1">Composição da Cobrança</p>
          <div className="grid grid-cols-2 gap-3">
            <Row label="Valor (R$) *">
              <FormInp value={f.value} onChange={e => set('value', e.target.value)} type="number" placeholder="0,00"/>
            </Row>
            {isContabilidade && (
              <Row label="Garantidora (R$)">
                <FormInp value={f.seguroFinanceiro} onChange={e => set('seguroFinanceiro', e.target.value)} type="number" placeholder="0,00"/>
              </Row>
            )}
          </div>
          {isContabilidade && (
            <div className="grid grid-cols-2 gap-3">
              <Row label="Seguro Incêndio (R$)">
                <FormInp value={f.seguroIncendio} onChange={e => set('seguroIncendio', e.target.value)} type="number" placeholder="0,00"/>
              </Row>
              <Row label="IPTU (R$)">
                <FormInp value={f.iptu} onChange={e => set('iptu', e.target.value)} type="number" placeholder="0,00"/>
              </Row>
            </div>
          )}

          {/* Total calculado */}
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3 flex justify-between items-center">
            <div>
              <p className="text-xs text-indigo-600 font-semibold">Valor Total da Cobrança</p>
              <p className="text-xs text-indigo-400">Calculado automaticamente</p>
            </div>
            <p className="text-xl font-bold text-indigo-800 tabular-nums">{fmt(totalValue)}</p>
          </div>

          {/* Pacote de aluguel — apenas caue@imoveisportal.com + is_contabilidade */}
          {isPacoteUser && (() => {
            const cond  = parseFloat((f.condominio       || '').toString().replace(',','.')) || 0
            const agua  = parseFloat((f.estimativaAgua   || '').toString().replace(',','.')) || 0
            const energ = parseFloat((f.estimativaEnergia|| '').toString().replace(',','.')) || 0
            const outr  = parseFloat((f.outrosEncargos   || '').toString().replace(',','.')) || 0
            const totalPacote = cond + agua + energ + outr
            return (
              <div className="border border-violet-200 bg-violet-50 rounded-xl p-4 space-y-3">
                <p className="text-xs font-bold text-violet-500 uppercase tracking-wide">Composição do Pacote de Aluguel</p>
                <div className="grid grid-cols-2 gap-3">
                  <Row label="Condomínio (R$)">
                    <FormInp value={f.condominio} onChange={e => set('condominio', e.target.value)} type="number" placeholder="0,00"/>
                  </Row>
                  <Row label="Estimativa de Água (R$)">
                    <FormInp value={f.estimativaAgua} onChange={e => set('estimativaAgua', e.target.value)} type="number" placeholder="0,00"/>
                  </Row>
                  <Row label="Energia (R$)">
                    <FormInp value={f.estimativaEnergia} onChange={e => set('estimativaEnergia', e.target.value)} type="number" placeholder="0,00"/>
                  </Row>
                  <Row label="Outros Encargos (R$)">
                    <FormInp value={f.outrosEncargos} onChange={e => set('outrosEncargos', e.target.value)} type="number" placeholder="0,00"/>
                  </Row>
                </div>
                <div className="flex justify-between items-center bg-violet-100 rounded-lg px-3 py-2">
                  <p className="text-xs font-semibold text-violet-700">Total do Pacote</p>
                  <p className="text-sm font-bold text-violet-800 tabular-nums">
                    {totalPacote.toLocaleString('pt-BR', { style:'currency', currency:'BRL' })}
                  </p>
                </div>
              </div>
            )
          })()}

          {/* ── CERTIFICADO A1 DO PROPRIETÁRIO ── */}
          {isContabilidade && (
            <>
              <p className="text-xs font-bold text-amber-600 uppercase tracking-wide pt-1">Certificado A1 do Proprietário</p>
              <div className="border border-amber-200 bg-amber-50 rounded-xl p-3 space-y-2">
                <p className="text-[11px] text-slate-500">Certificado e-CPF ou e-CNPJ do proprietário do imóvel. A NFS-e será emitida com este certificado.</p>
                <div className="flex items-center gap-2">
                  <input ref={certFileRef} type="file" accept=".pfx,.p12" className="hidden"
                    onChange={e => {
                      const file = e.target.files?.[0]
                      if (file) handleCertUpload(file, /* userId passado via prop */ initial?._userId)
                      e.target.value = ''
                    }}/>
                  <button type="button" onClick={() => certFileRef.current?.click()} disabled={certUploading}
                    className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-amber-300 text-amber-700 rounded-lg hover:bg-amber-100 disabled:opacity-50">
                    {certUploading ? 'Enviando…' : f.certPfxPath ? '↑ Substituir certificado' : '↑ Enviar certificado .pfx'}
                  </button>
                  {f.certPfxPath && !certUploading && (
                    <span className="text-xs text-emerald-600 font-medium">✓ Certificado salvo</span>
                  )}
                  {f.certPfxPath && !certUploading && (
                    <button type="button"
                      onClick={() => {
                        if (!window.confirm('Remover o certificado A1 deste contrato? As próximas notas usarão o certificado da sua conta. A remoção só vale depois de "Salvar Alterações".')) return
                        set('certPfxPath', '')
                        set('certSenha', '')
                        setCertMsg({ ok: true, msg: 'Certificado removido deste contrato. Clique em "Salvar Alterações" para confirmar.' })
                      }}
                      className="ml-auto px-3 py-2 text-xs font-semibold border border-red-200 text-red-600 rounded-lg hover:bg-red-50">
                      🗑 Remover certificado
                    </button>
                  )}
                </div>
                {certMsg && (
                  <p className={`text-xs px-2 py-1 rounded ${certMsg.ok ? 'text-emerald-700 bg-emerald-50' : 'text-red-600 bg-red-50'}`}>
                    {certMsg.msg}
                  </p>
                )}
                <div>
                  <label className="text-xs font-medium text-slate-500 block mb-1">Senha do certificado</label>
                  <input type="password" name="contrato_cert_senha" autoComplete="new-password" value={f.certSenha || ''}
                    onChange={e => set('certSenha', e.target.value)}
                    placeholder="Senha do arquivo .pfx"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white"/>
                </div>
              </div>
            </>
          )}

          {/* ── FISCAL (NFS-e) ── */}
          <p className="text-xs font-bold text-indigo-600 uppercase tracking-wide pt-1">Fiscal (NFS-e)</p>
          <div className="border border-indigo-200 bg-indigo-50 rounded-xl p-3 space-y-3">
            <div>
              <Lc116Picker value={f.codServicoLc116} onChange={v => set('codServicoLc116', v)} />
            </div>

            <Row label="Código NBS (opcional)">
              <select
                value={f.codNbs || ''}
                onChange={e => set('codNbs', e.target.value || null)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">— Padrão do perfil —</option>
                <option value="1.1002.10.00">1.1002.10.00 — Locação Residencial</option>
                <option value="1.1002.20.00">1.1002.20.00 — Locação Comercial / Não-Residencial</option>
              </select>
            </Row>

            <Row label="Discriminação do serviço (texto fixo)">
              <textarea
                value={f.discriminacaoServico}
                onChange={e => set('discriminacaoServico', e.target.value)}
                placeholder="Texto que aparecerá na Discriminação do Serviço da NFS-e. Deixe vazio para usar a descrição do código LC 116."
                rows={3}
                maxLength={2000}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
              />
            </Row>

            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={!!f.solicitarDiscriminacaoMensal}
                onChange={e => set('solicitarDiscriminacaoMensal', e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <div>
                <span className="text-sm text-slate-700 font-medium">Solicitar discriminação a cada emissão</span>
                <p className="text-xs text-slate-400 mt-0.5">Antes de emitir, o sistema pedirá o texto — útil para contratos com número de ordem de compra ou referência que muda todo mês.</p>
              </div>
            </label>
          </div>

          {/* Retenções — sempre visível */}
          <div className="border border-slate-200 rounded-xl px-4 py-4 space-y-4">
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wide">Retenções de Impostos</p>

            {/* ISS */}
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked={!!f.issRetido}
                onChange={e => set('issRetido', e.target.checked)}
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
                {TAX_FIELDS_C.map(({ key, label, ret }) => (
                  <div key={key} className="flex items-center gap-2">
                    <span className="w-16 text-xs font-semibold text-slate-600 shrink-0">{label}</span>
                    <div className="relative shrink-0">
                      <input value={f[key]}
                        onChange={e => set(key, maskPct(e.target.value))}
                        placeholder="0,00"
                        className="w-20 px-2 py-1.5 text-sm text-right border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400 font-mono pr-6"/>
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                    </div>
                    {ret > 0 && (
                      <span className="text-xs font-semibold text-red-500">
                        − {ret.toLocaleString('pt-BR', { style:'currency', currency:'BRL' })}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Resumo */}
            {vServNum > 0 && (
              <div className="bg-slate-50 rounded-lg px-3 py-2 text-xs space-y-1">
                <div className="flex justify-between text-slate-600">
                  <span>Valor bruto</span>
                  <span className="font-semibold">{vServNum.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</span>
                </div>
                {totalRet > 0 && (
                  <div className="flex justify-between text-red-500">
                    <span>Retenções federais</span>
                    <span className="font-semibold">− {totalRet.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</span>
                  </div>
                )}
                {f.issRetido && (
                  <div className="flex justify-between text-orange-600">
                    <span>ISS retido pelo tomador</span>
                    <span className="font-semibold">retido na fonte</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-slate-800 border-t border-slate-200 pt-1">
                  <span>Valor líquido estimado</span>
                  <span>{(vServNum - totalRet).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex gap-3 px-6 py-4 border-t border-slate-100">
          <button onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-50">
            Cancelar
          </button>
          <button onClick={handle} disabled={!f.tenant || !f.value || saving}
            className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2">
            {saving ? 'Salvando…' : saveLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Preview de boleto / NFS-e ─────────────────────────────────────
function DocModal({ type, contract: c, onClose, onToast }) {
  const { user }   = useAuth()
  const isBoleto   = type === 'boleto'
  const now        = new Date()
  const dueStr     = `${String(c.dueDay).padStart(2,'0')}/${String(now.getMonth()+1).padStart(2,'0')}/${now.getFullYear()}`

  // Estado do picker e da emissão
  const [mesRef, setMesRef]   = useState(() => new Date(now.getFullYear(), now.getMonth(), 1))
  const [emitindo, setEmitindo] = useState(false)
  const [emissao, setEmissao]   = useState(null) // null | 'created' | 'already' | 'error'
  const [nfseResult, setNfseResult] = useState(null) // null | { ok, numero?, erro? }

  // Reforma 2027: "valor do contrato já inclui IBS/CBS" (perfil) + redução IBS/CBS (%) deste contrato.
  // Padrão vem da tabela oficial do cClassTrib; o usuário pode ajustar e o ajuste fica no contrato.
  const [valorInclui, setValorInclui]   = useState(false)
  const [cClassTribPerfil, setCClassTribPerfil] = useState('')
  const [redIbs, setRedIbs] = useState(c.reducaoIbs ?? '')   // '' = usar padrão da tabela
  const [redCbs, setRedCbs] = useState(c.reducaoCbs ?? '')
  useEffect(() => {
    if (!user || type === 'boleto') return
    // select separado: se a migration 20261216 ainda não rodou, falha em silêncio (nada muda)
    supabase.from('profiles').select('nfse_cclasstrib, valor_inclui_ibs_cbs').eq('id', user.id).single()
      .then(({ data, error }) => {
        if (error || !data) return
        setValorInclui(!!data.valor_inclui_ibs_cbs)
        setCClassTribPerfil(data.nfse_cclasstrib || '')
      })
  }, [user, type])
  const padraoRed   = reducaoPadrao(cClassTribPerfil)
  const mostrarRed  = valorInclui && !!cClassTribPerfil
  const redIbsEf    = redIbs === '' ? padraoRed.ri : (parseFloat(String(redIbs).replace(',', '.')) || 0)
  const redCbsEf    = redCbs === '' ? padraoRed.rc : (parseFloat(String(redCbs).replace(',', '.')) || 0)

  // Vencimento do boleto gerado a partir da nota
  const [vencimentoBoleto, setVencimentoBoleto] = useState('')

  // Configuração do provedor NFS-e do usuário
  const [nfseProvedor, setNfseProvedor]         = useState('sefin')
  const [focusHomologacao, setFocusHomologacao] = useState(false)
  // Toggle local de homologação — só para provedor Nacional (sefin); Focus usa flag global do perfil
  const [homologacaoLocal, setHomologacaoLocal] = useState(false)

  // Opção de pagamento junto à NFS-e: 'boleto' | 'pix' | 'none'
  const [pagamentoOpcao, setPagamentoOpcao] = useState('boleto_sem_cnab')
  const [boletoContaId, setBoletoContaId]   = useState('')
  const [cnabContas, setCnabContas]         = useState([])
  const [pixKey, setPixKey]                 = useState('')
  const [gerandoBoleto, setGerandoBoleto]   = useState(false)

  useEffect(() => {
    if (!user || isBoleto) return
    supabase.from('profiles')
      .select('nfse_provedor, focus_homologacao, cnab_config, pix_key_recebimento')
      .eq('id', user.id)
      .single()
      .then(({ data }) => {
        if (data?.nfse_provedor) setNfseProvedor(data.nfse_provedor)
        setFocusHomologacao(!!data?.focus_homologacao)
        const raw = data?.cnab_config
        const contas = Array.isArray(raw) ? raw : (raw ? [raw] : [])
        setCnabContas(contas)
        if (contas.length > 0) setBoletoContaId(contas[0].id || '')
        const pk = data?.pix_key_recebimento || ''
        setPixKey(pk)
        // Define opção padrão: boleto se tiver conta, pix se só tiver pix, nenhum se não tiver nada
        if (contas.length === 0 && pk) setPagamentoOpcao('pix')
        else if (contas.length === 0 && !pk) setPagamentoOpcao('none')
      })
  }, [user, isBoleto])

  useEffect(() => {
    const handle = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [onClose])

  const emitir = async () => {
    if (!user) return
    setEmitindo(true)
    const res = await emitirUmaCobranca(user.id, c, mesRef)
    setEmitindo(false)
    if (res.error)   { setEmissao('error');   onToast('Erro ao registrar cobrança', 'error'); return }
    if (res.already) { setEmissao('already'); return }
    setEmissao('created')
    onToast(`Cobrança de ${mesLabel(mesRef)} registrada para ${c.tenant}`, 'success')
  }

  const emitirNfse = async () => {
    if (!user) return
    setEmitindo(true)
    setNfseResult(null)
    try {
      const jwt = (await supabase.auth.getSession())?.data?.session?.access_token
      const mesRefStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`
      const parsePct = v => parseFloat((v || '').toString().replace(',', '.')) || null
      const cobData = {
        tenant:          c.tenant,
        cpf:             c.cpf || '',
        email:           c.email || '',
        totalValue:      c.value,
        mesRef:          mesRefStr,
        discriminacao:      c.discriminacaoServico || null,
        codServicoLc116:    c.codServicoLc116 || null,
        codigoNbs:          c.codNbs || null,   // NBS por contrato — para nfse-emitir-focus.js
        codNbs:             c.codNbs || null,   // NBS por contrato — para nfse-emitir.js (padrão)
        vencimento_boleto:  vencimentoBoleto || null,
        // Redução IBS/CBS (%) — só usada pelo backend quando o perfil marca "valor do contrato inclui IBS/CBS"
        reducaoIbs: mostrarRed ? redIbsEf : null,
        reducaoCbs: mostrarRed ? redCbsEf : null,
        // Grupo IBSCBS/imovel da DPS (E0932): mesmo formato enviado por Cobrancas.jsx
        imovel: (c.imovelCib || c.imovelCep) ? {
          cib:             c.imovelCib             || null,
          inscricaoFiscal: c.imovelInscricaoFiscal || null,
          finalidade:      c.imovelFinalidade      || null,
          logradouro:      c.imovelLogradouro      || '',
          numero:          c.imovelNumero          || 'S/N',
          complemento:     c.imovelComplemento     || null,
          bairro:          c.imovelBairro          || '',
          cep:             c.imovelCep             || '',
          codMun:          c.imovelCodMun          || '',
          munNome:         c.imovelMunNome         || '',
        } : null,
        retencoes: {
          tpRetISSQN: c.issRetido ? 2 : 1,
          pIRRF:   parsePct(c.pIRRF),
          pCSLL:   parsePct(c.pCSLL),
          pCOFINS: parsePct(c.pCOFINS),
          pPIS:    parsePct(c.pPIS),
          pINSS:   parsePct(c.pINSS),
        },
        // Inclui tomadorEnd se tiver qualquer dado de endereço (CEP ou logradouro).
        // Não exige tamaCodMun: nfse-pdf.js e nfse-emitir.js fazem fallback ViaCEP para o município.
        tomadorEnd: (c.tamaCep || c.tomaLogradouro) ? {
          logradouro: c.tomaLogradouro || '',
          numero:     c.tomaNumero     || 'S/N',
          bairro:     c.tamaBairro     || '',
          cep:        c.tamaCep        || '',
          codMun:     c.tamaCodMun     || '',
          munNome:    c.tamaMunNome    || '',
        } : null,
      }
      // Guarda no contrato o ajuste da redução (NULL = volta ao padrão da tabela). Falha não bloqueia a emissão.
      if (mostrarRed && c.id) {
        try {
          const ibsSalvar = redIbs === '' || redIbsEf === padraoRed.ri ? null : redIbsEf
          const cbsSalvar = redCbs === '' || redCbsEf === padraoRed.rc ? null : redCbsEf
          await supabase.from('contratos').update({ reducao_ibs: ibsSalvar, reducao_cbs: cbsSalvar }).eq('id', c.id)
        } catch (e) { console.warn('[DocModal] não salvou redução no contrato:', e?.message) }
      }
      const emitFn = nfseProvedor === 'focus' ? 'nfse-emitir-focus' : 'nfse-emitir'
      const res = await fetch(`/.netlify/functions/${emitFn}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}) },
        body: JSON.stringify({
          userId: user.id, cobId: null, cobData,
          homologacao: nfseProvedor === 'focus' ? focusHomologacao : homologacaoLocal,
          skipEmail: pagamentoOpcao !== 'none', // email será enviado depois com boleto ou pix
        }),
      })
      const data = await res.json()
      if (res.ok && data.ok) {
        setNfseResult({ ok: true, numero: data.numeroNfse || data.numeroDps, alerta: data.alertaIbsCbs || null })
        onToast(`NFS-e ${data.numeroNfse || data.numeroDps || ''} emitida para ${c.tenant}`, 'success')
        // Pós-emissão: gera boleto ou PIX e envia email
        if (pagamentoOpcao === 'boleto' && data.emissaoId) {
          await gerarBoletoEEmail(data.emissaoId, jwt, { gerarCnab: true })
        } else if (pagamentoOpcao === 'boleto_sem_cnab' && data.emissaoId) {
          await gerarBoletoEEmail(data.emissaoId, jwt, { gerarCnab: false })
        } else if (pagamentoOpcao === 'pix' && data.emissaoId) {
          await gerarPixEEmail(data.emissaoId, jwt)
        }
      } else {
        setNfseResult({ ok: false, erro: data.error || 'Erro desconhecido' })
        onToast('Erro ao emitir NFS-e', 'error')
      }
    } catch (e) {
      setNfseResult({ ok: false, erro: e.message })
      onToast('Erro ao emitir NFS-e', 'error')
    } finally {
      setEmitindo(false)
    }
  }

  const gerarBoletoEEmail = async (emissaoId, jwt, { gerarCnab = true } = {}) => {
    setGerandoBoleto(true)
    const headers = { 'Content-Type': 'application/json', ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}) }
    try {
      // 1. Gera boleto PDF
      const boletoRes = await fetch('/.netlify/functions/boleto-pdf', {
        method: 'POST', headers,
        body: JSON.stringify({ userId: user.id, emissaoIds: [emissaoId], contaId: boletoContaId, vencimento: vencimentoBoleto }),
      })
      const boletoData = await boletoRes.json()
      const boletoPdfBase64 = boletoData?.pdfBase64 || null
      const boletoFilename  = boletoData?.filename  || `boleto_${emissaoId.slice(0,8)}.pdf`

      // 2. Gera arquivo CNAB e baixa ZIP (apenas se gerarCnab = true)
      if (gerarCnab) {
        const cnabRes = await fetch('/.netlify/functions/cnab-gerar', {
          method: 'POST', headers,
          body: JSON.stringify({ userId: user.id, emissaoIds: [emissaoId], contaId: boletoContaId, vencimento: vencimentoBoleto }),
        })
        const cnabData = await cnabRes.json()

        if (cnabData?.cnabText) {
          const { default: JSZip } = await import('jszip')
          const zip = new JSZip()
          zip.file(cnabData.filename || 'remessa.txt', cnabData.cnabText, { binary: false })
          if (boletoPdfBase64) {
            const bin = atob(boletoPdfBase64)
            const buf = new Uint8Array(bin.length)
            for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i)
            zip.file(boletoFilename, buf, { binary: true })
          }
          const zipBlob = await zip.generateAsync({ type: 'blob' })
          const zipName = (cnabData.filename || 'remessa').replace(/\.(txt|rem)$/i, '') + '_boleto.zip'
          const url = URL.createObjectURL(zipBlob)
          const a   = document.createElement('a')
          a.href = url; a.download = zipName
          document.body.appendChild(a); a.click()
          document.body.removeChild(a); URL.revokeObjectURL(url)
        }
      }

      // 3. Envia email com NFS-e + boleto PDF anexados
      if (boletoPdfBase64) {
        const emailRes = await fetch('/.netlify/functions/nfse-email-boleto', {
          method: 'POST', headers,
          body: JSON.stringify({ userId: user.id, emissaoId, boletoPdfBase64, boletoFilename }),
        })
        if (!emailRes.ok) {
          const ed = await emailRes.json()
          console.warn('[DocModal] falha ao enviar email com boleto:', ed.error)
          onToast('Boleto gerado, mas houve falha ao enviar email', 'error')
          return
        }
      }
      onToast('Boleto gerado e email enviado com sucesso!', 'success')
    } catch (e) {
      console.error('[DocModal] erro ao gerar boleto+email:', e)
      onToast('Erro ao gerar boleto: ' + e.message, 'error')
    } finally {
      setGerandoBoleto(false)
    }
  }

  const gerarPixEEmail = async (emissaoId, jwt) => {
    setGerandoBoleto(true)
    const headers = { 'Content-Type': 'application/json', ...(jwt ? { 'Authorization': `Bearer ${jwt}` } : {}) }
    try {
      // Envia email com NFS-e + chave PIX estática (sem integração externa)
      const emailRes = await fetch('/.netlify/functions/nfse-email-boleto', {
        method: 'POST', headers,
        body: JSON.stringify({ userId: user.id, emissaoId, pixBrCode: pixKey }),
      })
      if (!emailRes.ok) {
        const ed = await emailRes.json()
        console.warn('[DocModal] falha ao enviar email com PIX:', ed.error)
        onToast('Houve falha ao enviar email com chave PIX', 'error')
        return
      }
      onToast('Email com chave PIX enviado com sucesso!', 'success')
    } catch (e) {
      console.error('[DocModal] erro ao gerar pix+email:', e)
      onToast('Erro ao enviar email com PIX: ' + e.message, 'error')
    } finally {
      setGerandoBoleto(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
        onClick={e => e.stopPropagation()}>
        <div className={`h-1.5 ${isBoleto ? 'bg-blue-500' : 'bg-emerald-500'}`}/>
        <div className="p-6">
          <div className="flex items-start justify-between mb-5">
            <div>
              <span className={`text-xs font-bold uppercase tracking-widest ${isBoleto?'text-blue-600':'text-emerald-600'}`}>
                {isBoleto ? '💳 Boleto de Cobrança' : '📄 NFS-e — Nota Fiscal de Serviço'}
              </span>
              <h3 className="text-base font-bold text-slate-900 mt-0.5">
                {isBoleto ? 'Via OpenPIX / Banco Inter' : nfseProvedor === 'focus' ? 'Via Focus NFe' : 'API Nacional NFS-e — Gov.br'}
              </h3>
            </div>
            <button onClick={onClose} className="text-slate-300 hover:text-slate-600 mt-1"><IcX c="w-5 h-5"/></button>
          </div>

          {/* Dados do documento */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl divide-y divide-slate-100 text-sm mb-4">
            {[
              [isBoleto ? 'Pagador' : 'Tomador', c.tenant],
              ['Referência', c.property],
              [isBoleto ? 'Vencimento' : 'Competência',
               isBoleto ? dueStr : now.toLocaleDateString('pt-BR',{month:'long',year:'numeric'})],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between px-4 py-2.5">
                <span className="text-slate-500">{k}</span>
                <span className="font-medium text-slate-800 text-right max-w-[60%] truncate">{v}</span>
              </div>
            ))}
          </div>

          {/* Composição (boleto) */}
          {isBoleto && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden mb-4">
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-100">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Composição do Boleto</p>
              </div>
              <div className="divide-y divide-slate-50 text-sm">
                {[
                  ['Valor', c.value],
                  ...(c.seguroFinanceiro > 0 ? [['Garantidora', c.seguroFinanceiro]] : []),
                  ...(c.seguroIncendio   > 0 ? [['Seguro Incêndio',   c.seguroIncendio]]   : []),
                  ...(c.iptu             > 0 ? [['IPTU',               c.iptu]]             : []),
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between px-4 py-2">
                    <span className="text-slate-500">{k}</span>
                    <span className="font-medium text-slate-700">{fmt(v)}</span>
                  </div>
                ))}
                <div className="flex justify-between px-4 py-2.5 bg-indigo-50">
                  <span className="font-semibold text-indigo-800">Total a Pagar</span>
                  <span className="font-bold text-indigo-900">{fmt(c.totalValue)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Seletor de mês + status de emissão (apenas boleto) */}
          {isBoleto && (
            <div className="mb-4">
              <p className="text-xs font-semibold text-slate-500 mb-2">Mês de referência da cobrança</p>
              <MonthPicker value={mesRef} onChange={v => { setMesRef(v); setEmissao(null) }}/>
              {emissao === 'already' && (
                <div className="mt-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 text-xs text-amber-700">
                  ⚠️ Cobrança já emitida para <strong>{mesLabel(mesRef)}</strong>. Selecione outro mês ou feche.
                </div>
              )}
              {emissao === 'created' && (
                <div className="mt-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2.5 text-xs text-emerald-700">
                  ✅ Cobrança registrada para <strong>{mesLabel(mesRef)}</strong>. Envio de e-mail disponível em breve.
                </div>
              )}
            </div>
          )}

          {/* Toggle homologação — apenas NFS-e Nacional (Focus usa flag global do perfil) */}
          {!isBoleto && nfseProvedor !== 'focus' && !nfseResult?.ok && (
            <div className="mb-4">
              <button
                type="button"
                onClick={() => setHomologacaoLocal(v => !v)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-xs font-medium transition-colors ${
                  homologacaoLocal
                    ? 'bg-amber-50 border-amber-300 text-amber-700'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span className={`w-9 h-5 rounded-full relative shrink-0 transition-colors ${homologacaoLocal ? 'bg-amber-400' : 'bg-slate-300'}`}>
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${homologacaoLocal ? 'translate-x-4' : 'translate-x-0.5'}`}/>
                </span>
                {homologacaoLocal ? '⚠️ Homologação (teste)' : '✅ Transmitir oficialmente'}
              </button>
              {homologacaoLocal && (
                <p className="text-xs text-amber-600 mt-1 px-1">
                  Nota enviada ao ambiente de teste da SEFIN — sem validade fiscal. E-mail irá apenas para o prestador.
                </p>
              )}
            </div>
          )}

          {/* Data de vencimento + opção de pagamento — apenas para NFS-e */}
          {!isBoleto && !nfseResult?.ok && (
            <div className="mb-4 space-y-3">
              {pagamentoOpcao !== 'none' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">
                    Data de vencimento <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={vencimentoBoleto}
                    onChange={e => setVencimentoBoleto(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                  />
                  {!vencimentoBoleto && (
                    <p className="text-xs text-red-400 mt-1">Informe a data de vencimento.</p>
                  )}
                </div>
              )}

              {/* Opções de pagamento: Nenhum / Boleto / PIX */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <p className="text-xs font-semibold text-slate-500 mb-1">Opção de pagamento no e-mail</p>

                {/* Nenhum */}
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="radio" name="pagamentoOpcao" value="none"
                    checked={pagamentoOpcao === 'none'}
                    onChange={() => setPagamentoOpcao('none')}
                    className="mt-0.5 accent-slate-500"/>
                  <div>
                    <span className="text-xs font-semibold text-slate-700">Só enviar a NFS-e</span>
                    <p className="text-xs text-slate-400 mt-0.5">Email enviado apenas com o PDF da nota fiscal.</p>
                  </div>
                </label>

                {/* Boleto PDF sem CNAB */}
                <label className={`flex items-start gap-2 ${cnabContas.length === 0 ? 'opacity-50' : 'cursor-pointer'}`}>
                  <input type="radio" name="pagamentoOpcao" value="boleto_sem_cnab"
                    checked={pagamentoOpcao === 'boleto_sem_cnab'}
                    onChange={() => setPagamentoOpcao('boleto_sem_cnab')}
                    disabled={cnabContas.length === 0}
                    className="mt-0.5 accent-emerald-600"/>
                  <div>
                    <span className="text-xs font-semibold text-slate-700">Boleto PDF</span>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Email enviado com NFS-e + boleto. Gere a remessa CNAB consolidada depois em Emitir Nota Avulsa.
                      {cnabContas.length === 0 && <span className="text-amber-500"> Configure uma conta em Config → Integrações.</span>}
                    </p>
                  </div>
                </label>
                {pagamentoOpcao === 'boleto_sem_cnab' && cnabContas.length > 1 && (
                  <select
                    value={boletoContaId}
                    onChange={e => setBoletoContaId(e.target.value)}
                    className="ml-5 w-[calc(100%-1.25rem)] border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                  >
                    {cnabContas.map(cc => (
                      <option key={cc.id} value={cc.id}>{cc.label || cc.banco}</option>
                    ))}
                  </select>
                )}

                {/* Boleto + CNAB individual */}
                <label className={`flex items-start gap-2 ${cnabContas.length === 0 ? 'opacity-50' : 'cursor-pointer'}`}>
                  <input type="radio" name="pagamentoOpcao" value="boleto"
                    checked={pagamentoOpcao === 'boleto'}
                    onChange={() => setPagamentoOpcao('boleto')}
                    disabled={cnabContas.length === 0}
                    className="mt-0.5 accent-emerald-600"/>
                  <div>
                    <span className="text-xs font-semibold text-slate-700">Boleto + CNAB (ZIP)</span>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Gera remessa CNAB + PDF do boleto. Email enviado com NFS-e + boleto.
                      {cnabContas.length === 0 && <span className="text-amber-500"> Configure uma conta em Config → Integrações.</span>}
                    </p>
                  </div>
                </label>
                {pagamentoOpcao === 'boleto' && cnabContas.length > 1 && (
                  <select
                    value={boletoContaId}
                    onChange={e => setBoletoContaId(e.target.value)}
                    className="ml-5 w-[calc(100%-1.25rem)] border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                  >
                    {cnabContas.map(cc => (
                      <option key={cc.id} value={cc.id}>{cc.label || cc.banco}</option>
                    ))}
                  </select>
                )}

                {/* PIX */}
                <label className={`flex items-start gap-2 ${!pixKey ? 'opacity-50' : 'cursor-pointer'}`}>
                  <input type="radio" name="pagamentoOpcao" value="pix"
                    checked={pagamentoOpcao === 'pix'}
                    onChange={() => setPagamentoOpcao('pix')}
                    disabled={!pixKey}
                    className="mt-0.5 accent-indigo-600"/>
                  <div>
                    <span className="text-xs font-semibold text-slate-700">PIX de cobrança</span>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Email enviado com NFS-e + sua chave PIX cadastrada em Configurações.
                      {!pixKey && <span className="text-amber-500"> Configure a chave PIX em Config → Integrações.</span>}
                    </p>
                  </div>
                </label>
              </div>
            </div>
          )}

          {!isBoleto && mostrarRed && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-3 space-y-2">
              <p className="text-xs font-semibold text-amber-900">Redução de alíquota IBS/CBS (reforma 2027)</p>
              <div className="grid grid-cols-2 gap-3">
                {[['IBS', redIbs, setRedIbs, padraoRed.ri], ['CBS', redCbs, setRedCbs, padraoRed.rc]].map(([nome, val, setVal, pad]) => (
                  <div key={nome}>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">{nome} (%)</label>
                    <input value={val} onChange={e => setVal(e.target.value)} placeholder={fmtPct(pad)}
                      className="w-full border border-slate-200 rounded-lg px-3 py-1.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-400"/>
                    <p className="text-[10px] text-slate-400 mt-0.5">Padrão da tabela: {fmtPct(pad)}%</p>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">
                cClassTrib {cClassTribPerfil}{padraoRed.encontrado ? ` — ${padraoRed.desc}` : ' (sem redução na tabela)'}.
                A redução oficial é aplicada pelo SEFIN; este percentual só calcula o valor do serviço da nota a partir da mensalidade
                (R$ {Number(c.value || 0).toFixed(2).replace('.', ',')}). Ajustes ficam salvos neste contrato. Tabela {CCLASSTRIB_TABELA_VERSAO}.
              </p>
            </div>
          )}

          {!isBoleto && nfseResult?.ok && nfseResult.alerta && (
            <div className="mb-4 rounded-xl px-3 py-2.5 text-xs border bg-amber-50 border-amber-300 text-amber-800">⚠️ {nfseResult.alerta}</div>
          )}

          {!isBoleto && nfseResult && (
            <div className={`mb-4 rounded-xl px-3 py-2.5 text-xs border ${nfseResult.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
              {nfseResult.ok
                ? <>✅ NFS-e <strong>{nfseResult.numero}</strong> emitida com sucesso!
                    {gerandoBoleto && (
                      <span className="ml-2 opacity-70">
                        {pagamentoOpcao === 'pix' ? 'Gerando PIX e enviando e-mail…' : 'Gerando boleto e enviando e-mail…'}
                      </span>
                    )}
                  </>
                : <>❌ {nfseResult.erro}</>
              }
            </div>
          )}

          <div className="flex gap-3">
            <button onClick={onClose}
              className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-50">
              Fechar
            </button>
            {isBoleto ? (
              <button onClick={emitir} disabled={emitindo || emissao === 'created'}
                className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                {emitindo
                  ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"/> Registrando…</>
                  : emissao === 'created'
                  ? <><IcCheck c="w-4 h-4"/> Cobrança Registrada</>
                  : <><IcSend c="w-4 h-4"/> Registrar e Enviar</>
                }
              </button>
            ) : (
              <button onClick={emitirNfse}
                disabled={emitindo || gerandoBoleto || nfseResult?.ok || (pagamentoOpcao !== 'none' && !vencimentoBoleto)}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                {gerandoBoleto
                  ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"/> {pagamentoOpcao === 'pix' ? 'Gerando PIX…' : 'Gerando boleto…'}</>
                  : emitindo
                  ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"/> Emitindo…</>
                  : nfseResult?.ok
                  ? <><IcCheck c="w-4 h-4"/> NFS-e Emitida</>
                  : <>📄 Emitir NFS-e</>
                }
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}


// ── Scan Modal ────────────────────────────────────────────────────
function ScanModal({ contract: c, onClose, onToast }) {
  const [phase, setPhase] = useState('idle')
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    if (phase !== 'idle') return
    const handle = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [onClose, phase])

  const start = () => {
    setPhase('scanning')
    let p = 0
    const iv = setInterval(() => {
      p = Math.min(p + Math.random() * 12, 100)
      setProgress(Math.round(p))
      if (p >= 100) { clearInterval(iv); setTimeout(() => setPhase('done'), 400) }
    }, 150)
  }

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={phase === 'idle' ? onClose : undefined}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden"
        onClick={e => e.stopPropagation()}>
        <div className="h-1.5 bg-slate-700"/>
        <div className="p-6">
          {phase === 'idle' && (
            <>
              <div className="w-14 h-14 bg-slate-100 rounded-2xl flex items-center justify-center mb-4">
                <IcScan c="w-7 h-7 text-slate-600"/>
              </div>
              <h3 className="font-bold text-slate-900 text-lg mb-1">Escanear Contrato</h3>
              <p className="text-sm text-slate-500 mb-4">
                Cliente: <strong className="text-slate-800">{c.tenant}</strong><br/>
                Referência: {c.property}
              </p>
              <div className="border-2 border-dashed border-slate-200 rounded-xl p-8 text-center mb-4">
                <IcScan c="w-8 h-8 text-slate-300 mx-auto mb-3"/>
                <p className="text-sm text-slate-400">Arraste o PDF do contrato aqui ou</p>
                <button onClick={start} className="text-indigo-600 text-sm font-medium hover:underline mt-1">clique para selecionar</button>
              </div>
              <div className="flex gap-2">
                <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-50">Cancelar</button>
                <button onClick={start} className="flex-1 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 flex items-center justify-center gap-2">
                  <IcScan c="w-4 h-4"/> Escanear
                </button>
              </div>
            </>
          )}
          {phase === 'scanning' && (
            <div className="text-center py-4">
              <div className="w-14 h-14 bg-indigo-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <div className="w-7 h-7 border-2 border-indigo-300 border-t-indigo-600 rounded-full animate-spin"/>
              </div>
              <p className="font-bold text-slate-900 mb-1">Analisando documento…</p>
              <p className="text-xs text-slate-400 mb-4">OCR + extração de dados com IA</p>
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden mb-1">
                <div className="h-full bg-indigo-500 rounded-full transition-all" style={{width:`${progress}%`}}/>
              </div>
              <p className="text-xs text-slate-400">{progress}%</p>
            </div>
          )}
          {phase === 'done' && (
            <>
              <div className="w-14 h-14 bg-emerald-100 rounded-2xl flex items-center justify-center mb-4">
                <IcCheck c="w-7 h-7 text-emerald-600"/>
              </div>
              <h3 className="font-bold text-slate-900 text-lg mb-1">Escaneamento concluído!</h3>
              <p className="text-sm text-slate-500 mb-4">Dados extraídos e vinculados ao contrato.</p>
              <div className="bg-slate-50 rounded-xl p-4 space-y-2 text-sm mb-4">
                {[['Cliente',c.tenant],['Referência',c.property],
                  ['Vigência',`${fmtDate(c.start)} → ${fmtDate(c.end)}`],
                  ['Valor',fmt(c.value)]].map(([k,v]) => (
                  <div key={k} className="flex justify-between">
                    <span className="text-slate-500">{k}</span>
                    <span className="font-medium text-slate-700 text-right max-w-[65%] truncate">{v}</span>
                  </div>
                ))}
              </div>
              <button onClick={() => { onClose(); onToast(`Contrato de ${c.tenant} escaneado com sucesso!`, 'success') }}
                className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700">Concluir</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Modal de confirmação de exclusão ──────────────────────────────
function DeleteModal({ contract: c, onConfirm, onClose, deleting }) {
  useEffect(() => {
    const handle = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [onClose])

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
        <div className="w-12 h-12 bg-red-100 rounded-2xl flex items-center justify-center mb-4">
          <IcTrash c="w-6 h-6 text-red-600"/>
        </div>
        <h3 className="font-bold text-slate-900 text-lg mb-1">Excluir Contrato</h3>
        <p className="text-sm text-slate-500 mb-5">
          Tem certeza que deseja excluir o contrato de <strong className="text-slate-800">{c.tenant}</strong>? Esta ação não pode ser desfeita.
        </p>
        <div className="flex gap-3">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-50">Cancelar</button>
          <button onClick={onConfirm} disabled={deleting}
            className="flex-1 py-2.5 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50">
            {deleting ? 'Excluindo…' : 'Excluir'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Drawer de detalhe do contrato ─────────────────────────────────
function ContractDrawer({ contract: c, onClose, onEdit, onScan, onDelete, onToast }) {
  const [docType, setDocType] = useState(null)
  const { user: drawerUser } = useAuth()
  const [showSim, setShowSim] = useState(false)             // simulador NFS-e 2027 (conta liberada)
  const podeSimular = podeSimularNfse2027(drawerUser?.email)

  useEffect(() => {
    const handle = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [onClose])

  return (
    <>
      <div className="fixed inset-0 z-50 flex">
        <div className="flex-1 bg-black/30" onClick={onClose}/>
        <div className="w-full max-w-sm bg-white h-full shadow-2xl overflow-y-auto flex flex-col">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
            <h2 className="font-bold text-slate-900">Detalhes do Contrato</h2>
            <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><IcX c="w-5 h-5"/></button>
          </div>
          <div className="p-5 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-700 text-lg font-bold">
                {c.tenant[0]}
              </div>
              <div>
                <p className="font-semibold text-slate-900">{c.tenant}</p>
                <p className="text-xs text-slate-500">{c.cpf || 'CPF não informado'}</p>
              </div>
            </div>

            <div className="space-y-2">
              {[
                ['Referência', c.property],
                ['E-mail', c.email || '—'],
                ['Telefone', c.phone || '—'],
                ['Vencimento', `Dia ${c.dueDay} de cada mês`],
                ['Início', fmtDate(c.start)],
                ['Término', fmtDate(c.end)],
              ].map(([label, value]) => (
                <div key={label} className="flex gap-2 text-sm">
                  <span className="text-slate-400 w-24 flex-shrink-0">{label}</span>
                  <span className="text-slate-700 font-medium">{value}</span>
                </div>
              ))}
            </div>

            <div className="bg-slate-50 rounded-xl p-4 space-y-2">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Composição da Cobrança</p>
              {[['Valor', c.value],
                ['Garantidora', c.seguroFinanceiro],
                ['Seg. Incêndio', c.seguroIncendio],
                ['IPTU', c.iptu]].map(([l,v]) => v > 0 && (
                <div key={l} className="flex justify-between text-sm">
                  <span className="text-slate-500">{l}</span>
                  <span className="text-slate-700">{fmt(v)}</span>
                </div>
              ))}
              <div className="flex justify-between text-sm font-bold border-t border-slate-200 pt-2 mt-1">
                <span className="text-slate-900">Total</span>
                <span className="text-indigo-700">{fmt(c.totalValue)}</span>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-sm text-slate-500">Status atual</span>
              <Badge status={c.status}/>
            </div>

            <div className="space-y-2 pt-1">
              <button onClick={() => setDocType('nfse')}
                className="w-full flex items-center justify-center gap-2 bg-emerald-600 text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-emerald-700 transition-colors">
                📄 Emitir NFS-e &amp; Boleto
              </button>
              {podeSimular && (
                <button onClick={() => setShowSim(true)}
                  className="w-full flex items-center justify-center gap-2 bg-amber-50 text-amber-700 border border-amber-200 py-2.5 rounded-xl font-semibold text-sm hover:bg-amber-100 transition-colors">
                  🧪 Simular NFS-e 2027 (IBS/CBS)
                </button>
              )}
              <button onClick={() => { onClose(); onEdit(c) }}
                className="w-full flex items-center justify-center gap-2 bg-slate-100 text-slate-700 py-2.5 rounded-xl font-semibold text-sm hover:bg-slate-200 transition-colors">
                <IcPencil c="w-4 h-4"/> Editar Contrato
              </button>
              <button onClick={() => { onClose(); onScan(c) }}
                className="w-full flex items-center justify-center gap-2 bg-slate-100 text-slate-700 py-2.5 rounded-xl font-semibold text-sm hover:bg-slate-200 transition-colors">
                <IcScan c="w-4 h-4"/> Escanear Contrato
              </button>
              <button onClick={() => { onToast(`Lembrete enviado para ${c.email || c.tenant}`, 'success') }}
                className="w-full flex items-center justify-center gap-2 bg-slate-100 text-slate-700 py-2.5 rounded-xl font-semibold text-sm hover:bg-slate-200 transition-colors">
                <IcMail c="w-4 h-4"/> Enviar Lembrete
              </button>
              <button onClick={() => { onClose(); onDelete(c) }}
                className="w-full flex items-center justify-center gap-2 bg-red-50 text-red-600 py-2.5 rounded-xl font-semibold text-sm hover:bg-red-100 transition-colors">
                <IcTrash c="w-4 h-4"/> Excluir Contrato
              </button>
            </div>
          </div>
        </div>
      </div>
      {docType && <DocModal type={docType} contract={c} onClose={() => setDocType(null)} onToast={onToast}/>}
      {showSim && podeSimular && <SimuladorNfse2027 contract={c} onClose={() => setShowSim(false)}/>}
    </>
  )
}

// ── Toast local ────────────────────────────────────────────────────
function useToast() {
  const [toasts, setToasts] = useState([])
  const add = (msg, type='success') => {
    const id = Date.now()
    setToasts(t => [...t, { id, msg, type }])
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4000)
  }
  const remove = id => setToasts(t => t.filter(x => x.id !== id))
  return { toasts, toast: add, remove }
}

function ToastArea({ toasts }) {
  const colors = { success:'bg-emerald-600', error:'bg-red-600', info:'bg-indigo-600' }
  return (
    <div className="fixed bottom-6 right-6 flex flex-col gap-2 z-[200]">
      {toasts.map(t => (
        <div key={t.id} className={`${colors[t.type]??colors.info} text-white text-sm px-4 py-3 rounded-xl shadow-xl flex items-center gap-2`}>
          <IcCheck c="w-4 h-4"/> {t.msg}
        </div>
      ))}
    </div>
  )
}

// ── Helpers de mapeamento DB ↔ UI ─────────────────────────────────
const mapRow = row => ({
  id:               row.id,
  inquilino_id:     row.inquilino_id,
  tenant:           row.inquilinos?.nome   || '',
  cpf:              row.inquilinos?.cpf    || '',
  email:            row.inquilinos?.email  || '',
  phone:            row.inquilinos?.telefone || '',
  property:         row.imovel,
  value:            Number(row.valor_aluguel)     || 0,
  seguroFinanceiro: Number(row.seguro_financeiro) || 0,
  seguroIncendio:   Number(row.seguro_incendio)   || 0,
  iptu:             Number(row.iptu)              || 0,
  dueDay:           row.dia_vencimento,
  start:            row.data_inicio,
  end:              row.data_fim,
  status:           (['Ativo','Inativo'].includes(row.status) ? row.status : 'Ativo'),
  codServicoLc116:             row.cod_servico_lc116             || '',
  discriminacaoServico:        row.discriminacao_servico         || '',
  solicitarDiscriminacaoMensal: !!row.solicitar_discriminacao_mensal,
  issRetido:  !!row.iss_retido,
  pIRRF:   row.pct_irrf   != null ? String(row.pct_irrf).replace('.', ',')   : '',
  pCSLL:   row.pct_csll   != null ? String(row.pct_csll).replace('.', ',')   : '',
  pCOFINS: row.pct_cofins != null ? String(row.pct_cofins).replace('.', ',') : '',
  pPIS:    row.pct_pis    != null ? String(row.pct_pis).replace('.', ',')    : '',
  pINSS:   row.pct_inss   != null ? String(row.pct_inss).replace('.', ',')   : '',
  tomaLogradouro: row.toma_logradouro || '',
  tomaNumero:     row.toma_numero     || '',
  tamaBairro:     row.toma_bairro     || '',
  tamaCep:        row.toma_cep        || '',
  tamaCodMun:     row.toma_cod_mun    || '',
  tamaMunNome:    row.toma_mun_nome   || '',
  // Dados do imóvel (contabilidade)
  imovelCib:             row.imovel_cib              || '',
  imovelInscricaoFiscal: row.imovel_inscricao_fiscal || '',
  imovelFinalidade:      row.imovel_finalidade       || 'residencial',
  imovelLogradouro:      row.imovel_logradouro       || '',
  imovelNumero:          row.imovel_numero           || '',
  imovelComplemento:     row.imovel_complemento      || '',
  imovelBairro:          row.imovel_bairro           || '',
  imovelCep:             row.imovel_cep              || '',
  imovelCodMun:          row.imovel_cod_mun          || '',
  imovelMunNome:         row.imovel_mun_nome         || '',
  codNbs:                row.cod_nbs                 || null,
  // Redução IBS/CBS ajustada neste contrato ('' = usa o padrão da tabela oficial do cClassTrib)
  reducaoIbs:            row.reducao_ibs != null ? String(row.reducao_ibs).replace('.', ',') : '',
  reducaoCbs:            row.reducao_cbs != null ? String(row.reducao_cbs).replace('.', ',') : '',
  certPfxPath:           row.cert_pfx_path           || '',
  // certSenha nunca volta do banco para o frontend
  certSenha: '',
  // Gestão (modo contabilidade — legado)
  numContrato:     row.num_contrato      || '',
  situacaoLocacao: row.situacao_locacao  || 'Andamento',
  sitImovel:         row.sit_imovel          || '',
  obsContrato:       row.obs_contrato        || '',
  locatarioNome:     row.locatario_nome      || '',
  locatarioTelefone: row.locatario_telefone  || '',
  locatarioEmail:    row.locatario_email     || '',
  pctMulta:        row.pct_multa        != null ? String(row.pct_multa).replace('.', ',')     : '',
  pctJurosMes:     row.pct_juros_mes    != null ? String(row.pct_juros_mes).replace('.', ',') : '',
  indiceCorrecao:  row.indice_correcao   || 'Nenhum',
  condominio:       row.condominio        != null ? String(row.condominio) : '',
  estimativaAgua:   row.estimativa_agua   != null ? String(row.estimativa_agua) : '',
  estimativaEnergia:row.estimativa_energia!= null ? String(row.estimativa_energia) : '',
  outrosEncargos:   row.outros_encargos   != null ? String(row.outros_encargos) : '',
  totalValue:       (Number(row.valor_aluguel)||0) + (Number(row.seguro_financeiro)||0) +
                    (Number(row.seguro_incendio)||0) + (Number(row.iptu)||0),
})

// ── Página principal ───────────────────────────────────────────────
export default function Contratos() {
  const { user, isContabilidade }  = useAuth()
  const { certSet, loading: onboardingLoading } = useOnboarding()

  // Defaults de retenção do perfil do usuário
  const [retDefaults, setRetDefaults] = useState(NAT_RET_DEFAULT_CTR)
  useEffect(() => {
    if (!user) return
    supabase.from('profiles')
      .select('ret_irrf, ret_csll, ret_cofins, ret_pis, ret_inss')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data }) => { if (data) setRetDefaults(mkRetDefaultsCtr(data)) })
  }, [user])
  const [showWizard, setShowWizard] = useState(false)
  const [contracts, setContracts] = useState([])
  const [loading, setLoading]     = useState(true)
  const [saving, setSaving]       = useState(false)
  const [deleting, setDeleting]   = useState(false)
  const [search, setSearch]       = useState('')
  const [filter, setFilter]       = useState('Todos')
  const [page, setPage]           = useState(1)
  const [selected, setSelected]   = useState(null)
  const [editing, setEditing]     = useState(null)
  const [adding, setAdding]           = useState(false)
  const [scanning, setScanning]       = useState(null)
  const [toDelete, setToDelete]       = useState(null)
  const [isRenewal, setIsRenewal]     = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [importProgress, setImportProgress]   = useState(null) // { running, done, items:[{nome,status,error}] }
  const [checkedIds, setCheckedIds]           = useState(new Set()) // seleção para exclusão em massa
  const [deletingBulk, setDeletingBulk]       = useState(false)
  const [confirmBulk, setConfirmBulk]         = useState(false)
  const { toasts, toast }             = useToast()

  // ── Afiliados (somente contabilidade) ──────────────────────────
  const [affiliates, setAffiliates]       = useState([])
  const [afiliadoModal, setAfiliadoModal] = useState(null)   // null | { id: string|null }
  const [afiliadoSel, setAfiliadoSel]     = useState('')
  const loadAffiliates = async () => {
    if (!user || !isContabilidade) return
    const { data } = await supabase.from('profiles')
      .select('id, company_name, cnpj')
      .eq('parent_user_id', user.id)
      .order('company_name', { ascending: true })
    setAffiliates(data || [])
  }
  useEffect(() => { loadAffiliates() }, [user, isContabilidade])

  // ── Carregar contratos ─────────────────────────────────────────
  const load = async () => {
    if (!user) return
    setLoading(true)
    const { data, error } = await supabase
      .from('contratos')
      .select('*, inquilinos(nome, cpf, email, telefone)')
      .eq('user_id', user.id)
      .order('inquilinos(nome)', { ascending: true })
    if (error) { toast('Erro ao carregar contratos', 'error') }
    else setContracts((data || []).map(mapRow))
    setLoading(false)
  }

  useEffect(() => { load() }, [user])

  // ── Criar contrato ─────────────────────────────────────────────
  const handleAdd = async (data) => {
    setSaving(true)
    try {
      // 1. Upsert inquilino
      let inquilino_id = null
      if (data.cpf) {
        const { data: existing } = await supabase
          .from('inquilinos').select('id').eq('user_id', user.id).eq('cpf', data.cpf).maybeSingle()
        if (existing) {
          inquilino_id = existing.id
          await supabase.from('inquilinos').update({ nome: data.tenant, email: data.email, telefone: data.phone }).eq('id', existing.id)
        }
      }
      if (!inquilino_id) {
        const { data: inq, error: errInq } = await supabase
          .from('inquilinos').insert({ user_id: user.id, nome: data.tenant, cpf: data.cpf || null, email: data.email || null, telefone: data.phone || null }).select().single()
        if (errInq) throw errInq
        inquilino_id = inq.id
      }
      // 2. Criar contrato
      const { data: newContract, error } = await supabase.from('contratos').insert({
        user_id: user.id, inquilino_id,
        imovel:              data.property,
        valor_aluguel:       data.value,
        seguro_financeiro:   data.seguroFinanceiro,
        seguro_incendio:     data.seguroIncendio,
        iptu:                data.iptu,
        dia_vencimento:      data.dueDay,
        data_inicio:         data.start || null,
        data_fim:            data.end   || null,
        status:              data.status,
        cod_servico_lc116:             data.codServicoLc116             || null,
        discriminacao_servico:         data.discriminacaoServico         || null,
        solicitar_discriminacao_mensal: !!data.solicitarDiscriminacaoMensal,
        iss_retido:  !!data.issRetido,
        pct_irrf:    data.pIRRF   || null,
        pct_csll:    data.pCSLL   || null,
        pct_cofins:  data.pCOFINS || null,
        pct_pis:     data.pPIS    || null,
        pct_inss:    data.pINSS   || null,
        toma_logradouro: data.tomaLogradouro || null,
        toma_numero:     data.tomaNumero     || null,
        toma_bairro:     data.tamaBairro     || null,
        toma_cep:        data.tamaCep        || null,
        toma_cod_mun:    data.tamaCodMun     || null,
        toma_mun_nome:   data.tamaMunNome    || null,
        // Imóvel (contabilidade)
        imovel_cib:              data.imovelCib             || null,
        imovel_inscricao_fiscal: data.imovelInscricaoFiscal || null,
        imovel_finalidade:       data.imovelFinalidade       || null,
        imovel_logradouro:       data.imovelLogradouro       || null,
        imovel_numero:           data.imovelNumero           || null,
        imovel_complemento:      data.imovelComplemento      || null,
        imovel_bairro:           data.imovelBairro           || null,
        imovel_cep:              data.imovelCep              || null,
        imovel_cod_mun:          data.imovelCodMun           || null,
        imovel_mun_nome:         data.imovelMunNome          || null,
        cod_nbs:                 data.codNbs                 || null,
        cert_pfx_path:           data.certPfxPath            || null,
        cert_senha:              data.certSenha              || null,
        locatario_nome:          data.locatarioNome          || null,
        locatario_telefone:      data.locatarioTelefone      || null,
        locatario_email:         data.locatarioEmail         || null,
      }).select().single()
      if (error) throw error

      // 3. Auto-criar cobrança no mês corrente (ou próximo se dia já passou)
      try {
        const today = new Date()
        const dueDay = parseInt(data.dueDay, 10)
        const thisMonthDue = new Date(today.getFullYear(), today.getMonth(), dueDay)
        const mesRef = thisMonthDue >= today
          ? new Date(today.getFullYear(), today.getMonth(), 1)
          : new Date(today.getFullYear(), today.getMonth() + 1, 1)
        const totalValue = Number(data.value) + Number(data.seguroFinanceiro)
          + Number(data.seguroIncendio) + Number(data.iptu)
        await emitirUmaCobranca(user.id, {
          id:               newContract.id,
          inquilino_id,
          value:            Number(data.value),
          seguroFinanceiro: Number(data.seguroFinanceiro),
          seguroIncendio:   Number(data.seguroIncendio),
          iptu:             Number(data.iptu),
          totalValue,
          dueDay,
        }, mesRef)
      } catch { /* falha silenciosa — contrato criado com sucesso */ }

      setAdding(false)
      toast(`Contrato de ${data.tenant} adicionado!`, 'success')
      load()
    } catch (err) {
      toast(err.message || 'Erro ao criar contrato', 'error')
    } finally { setSaving(false) }
  }

  // ── Importar contratos em lote ─────────────────────────────────
  const handleImportContratos = async (rows) => {
    setShowImportModal(false)
    setImportProgress({ running: true, done: false, items: rows.map(r => ({ nome: r.tenant, status: 'pending' })) })

    for (let i = 0; i < rows.length; i++) {
      setImportProgress(p => ({ ...p, items: p.items.map((it, idx) => idx === i ? { ...it, status: 'running' } : it) }))
      try {
        const data = rows[i]
        const cpfDigits = data.cpf ? data.cpf.replace(/\D/g, '') : null

        // 1. Upsert inquilino
        let inquilino_id = null
        if (cpfDigits) {
          const { data: existing } = await supabase.from('inquilinos').select('id').eq('user_id', user.id).eq('cpf', cpfDigits).maybeSingle()
          if (existing) {
            inquilino_id = existing.id
            await supabase.from('inquilinos').update({ nome: data.tenant, email: data.email || null, telefone: data.phone || null }).eq('id', existing.id)
          }
        }
        if (!inquilino_id) {
          const { data: inq, error: errInq } = await supabase.from('inquilinos').insert({
            user_id: user.id, nome: data.tenant, cpf: cpfDigits || null, email: data.email || null, telefone: data.phone || null,
          }).select().single()
          if (errInq) throw errInq
          inquilino_id = inq.id
        }

        // 2. Criar contrato
        const { data: newContract, error } = await supabase.from('contratos').insert({
          user_id: user.id, inquilino_id,
          imovel:              data.property,
          valor_aluguel:       data.value,
          seguro_financeiro:   data.seguroFinanceiro || 0,
          seguro_incendio:     0,
          iptu:                0,
          dia_vencimento:      data.dueDay,
          data_inicio:         data.start  || null,
          data_fim:            data.end    || null,
          status:              'Ativo',
          cod_servico_lc116:             data.codServicoLc116 || null,
          discriminacao_servico:         data.discriminacaoServico || null,
          solicitar_discriminacao_mensal: false,
          iss_retido:  false,
          pct_irrf:    parsePctMod(data.pIRRF),
          pct_csll:    parsePctMod(data.pCSLL),
          pct_cofins:  parsePctMod(data.pCOFINS),
          pct_pis:     parsePctMod(data.pPIS),
          pct_inss:    parsePctMod(data.pINSS),
          toma_cep:        data.tamaCep        || null,
          toma_logradouro: data.tomaLogradouro || null,
          toma_bairro:     data.tamaBairro     || null,
          toma_cod_mun:    data.tamaCodMun     || null,
          toma_mun_nome:   data.tamaMunNome    || null,
          // Imóvel (modo contabilidade)
          imovel_cib:              data.imovelCib             || null,
          imovel_inscricao_fiscal: data.imovelInscricaoFiscal || null,
          imovel_finalidade:       data.imovelFinalidade       || null,
          imovel_cep:              data.imovelCep             || null,
          imovel_logradouro:       data.imovelLogradouro      || null,
          imovel_numero:           data.imovelNumero          || null,
          imovel_complemento:      data.imovelComplemento     || null,
          imovel_bairro:           data.imovelBairro          || null,
          imovel_cod_mun:          data.imovelCodMun          || null,
          imovel_mun_nome:         data.imovelMunNome         || null,
          cod_nbs:                 data.codNbs                || null,
          // Gestão legado
          num_contrato:            data.numContrato           || null,
          situacao_locacao:        data.situacaoLocacao       || 'Andamento',
          sit_imovel:              data.sitImovel             || null,
          // Locatário
          locatario_nome:          data.locatarioNome         || null,
          locatario_telefone:      data.locatarioTelefone     || null,
          locatario_email:         data.locatarioEmail        || null,
        }).select().single()
        if (error) throw error

        // 3. Auto-criar cobrança no mês corrente
        try {
          const today = new Date()
          const dueDay = parseInt(data.dueDay, 10)
          const thisMonthDue = new Date(today.getFullYear(), today.getMonth(), dueDay)
          const mesRef = thisMonthDue >= today
            ? new Date(today.getFullYear(), today.getMonth(), 1)
            : new Date(today.getFullYear(), today.getMonth() + 1, 1)
          await emitirUmaCobranca(user.id, {
            id: newContract.id, inquilino_id, value: data.value,
            seguroFinanceiro: 0, seguroIncendio: 0, iptu: 0,
            totalValue: data.value, dueDay,
          }, mesRef)
        } catch { /* falha silenciosa */ }

        setImportProgress(p => ({ ...p, items: p.items.map((it, idx) => idx === i ? { ...it, status: 'ok' } : it) }))
      } catch (err) {
        setImportProgress(p => ({ ...p, items: p.items.map((it, idx) => idx === i ? { ...it, status: 'error', error: err.message } : it) }))
      }
    }

    setImportProgress(p => ({ ...p, running: false, done: true }))
    load()
  }

  // ── Editar contrato ────────────────────────────────────────────
  const handleSave = async (data) => {
    setSaving(true)
    try {
      if (data.inquilino_id) {
        await supabase.from('inquilinos').update({
          nome: data.tenant, cpf: data.cpf || null, email: data.email || null, telefone: data.phone || null,
        }).eq('id', data.inquilino_id)
      }
      const { error } = await supabase.from('contratos').update({
        imovel:              data.property,
        valor_aluguel:       data.value,
        seguro_financeiro:   data.seguroFinanceiro,
        seguro_incendio:     data.seguroIncendio,
        iptu:                data.iptu,
        dia_vencimento:      data.dueDay,
        data_inicio:         data.start || null,
        data_fim:            data.end   || null,
        cod_servico_lc116:             data.codServicoLc116             || null,
        discriminacao_servico:         data.discriminacaoServico         || null,
        solicitar_discriminacao_mensal: !!data.solicitarDiscriminacaoMensal,
        iss_retido:  !!data.issRetido,
        pct_irrf:    data.pIRRF   || null,
        pct_csll:    data.pCSLL   || null,
        pct_cofins:  data.pCOFINS || null,
        pct_pis:     data.pPIS    || null,
        pct_inss:    data.pINSS   || null,
        toma_logradouro: data.tomaLogradouro || null,
        toma_numero:     data.tomaNumero     || null,
        toma_bairro:     data.tamaBairro     || null,
        toma_cep:        data.tamaCep        || null,
        toma_cod_mun:    data.tamaCodMun     || null,
        toma_mun_nome:   data.tamaMunNome    || null,
        // Imóvel (contabilidade)
        imovel_cib:              data.imovelCib             || null,
        imovel_inscricao_fiscal: data.imovelInscricaoFiscal || null,
        imovel_finalidade:       data.imovelFinalidade       || null,
        imovel_logradouro:       data.imovelLogradouro       || null,
        imovel_numero:           data.imovelNumero           || null,
        imovel_complemento:      data.imovelComplemento      || null,
        imovel_bairro:           data.imovelBairro           || null,
        imovel_cep:              data.imovelCep              || null,
        imovel_cod_mun:          data.imovelCodMun           || null,
        imovel_mun_nome:         data.imovelMunNome          || null,
        cod_nbs:                 data.codNbs                 || null,
        cert_pfx_path:           data.certPfxPath            || null,
        // senha informada → grava; certificado removido → limpa a senha; senão mantém a existente
        ...(data.certSenha ? { cert_senha: data.certSenha } : (!data.certPfxPath ? { cert_senha: null } : {})),
        status:                        data.status,
        // Gestão legado
        num_contrato:            data.numContrato      || null,
        situacao_locacao:        data.situacaoLocacao  || 'Andamento',
        sit_imovel:              data.sitImovel        || null,
        obs_contrato:            data.obsContrato      || null,
        pct_multa:               parsePctMod(data.pctMulta)    || null,
        pct_juros_mes:           parsePctMod(data.pctJurosMes) || null,
        indice_correcao:         data.indiceCorrecao   || 'Nenhum',
        // Locatário
        locatario_nome:          data.locatarioNome      || null,
        locatario_telefone:      data.locatarioTelefone  || null,
        locatario_email:         data.locatarioEmail     || null,
        // Pacote de aluguel
        condominio:         parseFloat(String(data.condominio        ||'').replace(',','.')) || null,
        estimativa_agua:    parseFloat(String(data.estimativaAgua    ||'').replace(',','.')) || null,
        estimativa_energia: parseFloat(String(data.estimativaEnergia ||'').replace(',','.')) || null,
        outros_encargos:    parseFloat(String(data.outrosEncargos    ||'').replace(',','.')) || null,
      }).eq('id', data.id)
      if (error) throw error

      // Auto-atualizar cobrança do mês atual se ainda não foi paga
      try {
        const today = new Date()
        const mesRefStr = new Date(today.getFullYear(), today.getMonth(), 1)
          .toISOString().slice(0, 10)
        const { data: cobAtual } = await supabase
          .from('cobrancas')
          .select('id')
          .eq('contrato_id', data.id)
          .eq('mes_referencia', mesRefStr)
          .neq('status', 'Pago')
          .maybeSingle()
        if (cobAtual) {
          const totalValue = Number(data.value) + Number(data.seguroFinanceiro)
            + Number(data.seguroIncendio) + Number(data.iptu)
          const dueDay = parseInt(data.dueDay, 10)
          await supabase.from('cobrancas').update({
            valor_aluguel:     Number(data.value),
            seguro_financeiro: Number(data.seguroFinanceiro),
            seguro_incendio:   Number(data.seguroIncendio),
            iptu:              Number(data.iptu),
            valor_total:       totalValue,
            dia_vencimento:    dueDay,
            data_vencimento:   new Date(today.getFullYear(), today.getMonth(), dueDay)
              .toISOString().slice(0, 10),
          }).eq('id', cobAtual.id)
        }
      } catch { /* falha silenciosa — contrato atualizado com sucesso */ }

      setEditing(null)
      setIsRenewal(false)
      toast(`Contrato de ${data.tenant} atualizado!`, 'success')
      // Atualização otimista: evita race condition quando o usuário clica na linha
      // antes de load() concluir, o que causava endereço antigo no PDF da NFS-e
      setContracts(prev => prev.map(c => c.id !== data.id ? c : {
        ...c,
        property:               data.property,
        value:                  data.value,
        seguroFinanceiro:       data.seguroFinanceiro,
        seguroIncendio:         data.seguroIncendio,
        iptu:                   data.iptu,
        dueDay:                 data.dueDay,
        start:                  data.start,
        end:                    data.end,
        tenant:                 data.tenant,
        tomaLogradouro:         data.tomaLogradouro     || '',
        tomaNumero:             data.tomaNumero         || '',
        tamaBairro:             data.tamaBairro         || '',
        tamaCep:                data.tamaCep            || '',
        tamaCodMun:             data.tamaCodMun         || '',
        tamaMunNome:            data.tamaMunNome        || '',
        codServicoLc116:        data.codServicoLc116    || '',
        discriminacaoServico:   data.discriminacaoServico || '',
        solicitarDiscriminacaoMensal: !!data.solicitarDiscriminacaoMensal,
        issRetido:              !!data.issRetido,
        pIRRF:                  data.pIRRF   || '',
        pCSLL:                  data.pCSLL   || '',
        pCOFINS:                data.pCOFINS || '',
        pPIS:                   data.pPIS    || '',
        pINSS:                  data.pINSS   || '',
        numContrato:            data.numContrato     || '',
        situacaoLocacao:        data.situacaoLocacao || 'Andamento',
        sitImovel:              data.sitImovel       || '',
        obsContrato:            data.obsContrato     || '',
        status:                 data.status,
      }))
      load()
      // Sincroniza valor do plano Stripe em background (caso A1 tenha mudado)
      fetch('/.netlify/functions/stripe-sync-plan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id }),
      }).catch(() => {})
    } catch (err) {
      toast(err.message || 'Erro ao atualizar contrato', 'error')
    } finally { setSaving(false) }
  }

  // ── Excluir contrato ───────────────────────────────────────────
  const handleDelete = async () => {
    if (!toDelete) return
    setDeleting(true)
    const { error } = await supabase.from('contratos').delete().eq('id', toDelete.id)
    if (error) { toast('Erro ao excluir contrato', 'error') }
    else { toast(`Contrato de ${toDelete.tenant} excluído`, 'info'); load() }
    setToDelete(null)
    setDeleting(false)
  }

  // ── Excluir em massa ───────────────────────────────────────────
  const handleDeleteBulk = async () => {
    if (checkedIds.size === 0) return
    setDeletingBulk(true)
    const ids = [...checkedIds]
    const { error } = await supabase.from('contratos').delete().in('id', ids)
    if (error) { toast('Erro ao excluir contratos', 'error') }
    else { toast(`${ids.length} contrato${ids.length !== 1 ? 's' : ''} excluído${ids.length !== 1 ? 's' : ''}`, 'info'); load() }
    setCheckedIds(new Set())
    setConfirmBulk(false)
    setDeletingBulk(false)
  }

  // ── Filtros e paginação ────────────────────────────────────────
  const isPorVencer = filter === 'Por Vencer'

  const filtered = useMemo(() => contracts.filter(c => {
    const q = search.toLowerCase()
    const matchSearch = !q || c.tenant.toLowerCase().includes(q) ||
      c.property.toLowerCase().includes(q) || (c.cpf || '').includes(q)
    if (isPorVencer) return isExpiringSoon(c) && matchSearch
    const matchStatus = filter === 'Todos' || c.status === filter
    return matchStatus && matchSearch
  }), [contracts, search, filter, isPorVencer])

  const total = filtered.length
  const pages = Math.ceil(total / PER_PAGE) || 1
  const slice = filtered.slice((page-1)*PER_PAGE, page*PER_PAGE)

  const handleFilter = f => { setFilter(f); setPage(1) }
  const handleSearch = e => { setSearch(e.target.value); setPage(1) }

  return (
    <div className="p-6 space-y-5 max-w-7xl mx-auto">
      {/* Banner de onboarding — visível se chave PIX ainda não configurada */}
      {!onboardingLoading && !certSet && <OnboardingBanner />}

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Contratos</h1>
          <p className="text-sm text-slate-500">
            {loading ? 'Carregando…' : `${total} contrato${total!==1?'s':''} encontrado${total!==1?'s':''}`}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap justify-end">
          {isContabilidade && (
            <>
              {affiliates.length > 0 && (
                <div className="flex items-center gap-1">
                  <select value={afiliadoSel} onChange={e => setAfiliadoSel(e.target.value)}
                    className="px-3 py-2.5 border border-slate-200 rounded-xl text-sm bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 max-w-[14rem]">
                    <option value="">Afiliados…</option>
                    {affiliates.map(a => (
                      <option key={a.id} value={a.id}>{a.company_name || a.cnpj || a.id.slice(0, 8)}</option>
                    ))}
                  </select>
                  <button onClick={() => afiliadoSel && setAfiliadoModal({ id: afiliadoSel })}
                    disabled={!afiliadoSel}
                    title="Editar dados do afiliado selecionado"
                    className="flex items-center gap-1.5 bg-white border border-slate-200 text-slate-700 px-3 py-2.5 rounded-xl font-semibold text-sm hover:bg-slate-50 disabled:opacity-40 transition-colors">
                    <IcPencil c="w-4 h-4"/> Editar
                  </button>
                </div>
              )}
              <button onClick={() => setAfiliadoModal({ id: null })}
                className="flex items-center gap-2 bg-white border border-indigo-200 text-indigo-700 px-4 py-2.5 rounded-xl font-semibold text-sm hover:bg-indigo-50 transition-colors">
                <IcPlus c="w-4 h-4"/> Adicionar Afiliado
              </button>
            </>
          )}
          <button onClick={() => setShowImportModal(true)}
            className="flex items-center gap-2 bg-white border border-emerald-200 text-emerald-700 px-4 py-2.5 rounded-xl font-semibold text-sm hover:bg-emerald-50 transition-colors">
            <IcUpload c="w-4 h-4"/> Importar Excel
          </button>
          <button onClick={() => setAdding(true)}
            className="flex items-center gap-2 bg-white border border-slate-200 text-slate-700 px-4 py-2.5 rounded-xl font-semibold text-sm hover:bg-slate-50 transition-colors">
            <IcPlus c="w-4 h-4"/> Novo Contrato
          </button>
        </div>
      </div>

      {/* Busca + Filtros */}
      <div className="flex gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <IcSearch c="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"/>
          <input value={search} onChange={handleSearch}
            placeholder="Buscar por cliente, referência ou CPF…"
            className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"/>
        </div>
        <div className="flex bg-white border border-slate-200 rounded-xl p-1 gap-1">
          {FILTERS.map(f => (
            <button key={f} onClick={() => handleFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${filter===f?'bg-indigo-600 text-white shadow-sm':'text-slate-500 hover:text-slate-800'}`}>
              {f}
            </button>
          ))}
        </div>
      </div>

      {/* Banner "Por Vencer" */}
      {isPorVencer && (
        <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-2xl px-5 py-3.5 text-sm text-amber-800">
          <span className="text-amber-500 text-base mt-0.5">⏰</span>
          <div>
            <p className="font-semibold">Contratos vencendo nos próximos 60 dias</p>
            <p className="text-amber-700 text-xs mt-0.5">Clique em um contrato para renovar a data de término e negociar os valores.</p>
          </div>
        </div>
      )}

      {/* Barra de ações bulk */}
      {checkedIds.size > 0 && (
        <div className="flex items-center justify-between bg-red-50 border border-red-200 rounded-2xl px-5 py-3">
          <span className="text-sm font-semibold text-red-700">
            {checkedIds.size} contrato{checkedIds.size !== 1 ? 's' : ''} selecionado{checkedIds.size !== 1 ? 's' : ''}
          </span>
          <div className="flex items-center gap-2">
            <button onClick={() => setCheckedIds(new Set())}
              className="text-xs text-slate-500 font-semibold hover:underline px-3 py-1.5">
              Cancelar
            </button>
            <button onClick={() => setConfirmBulk(true)}
              className="flex items-center gap-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 px-3 py-1.5 rounded-lg transition-colors">
              <IcTrash c="w-3.5 h-3.5"/> Excluir selecionados
            </button>
          </div>
        </div>
      )}

      {/* Tabela */}
      <div className="bg-white rounded-2xl border border-slate-100 overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-slate-400 text-sm">
            <div className="w-5 h-5 border-2 border-slate-200 border-t-indigo-500 rounded-full animate-spin mr-3"/>
            Carregando contratos…
          </div>
        ) : slice.length === 0 ? (
          <div className="text-center py-20">
            <p className="text-slate-400 text-sm mb-1">Nenhum contrato encontrado</p>
            {filter === 'Todos' && !search && (
              <button onClick={() => setAdding(true)}
                className="mt-3 text-indigo-600 text-sm font-semibold hover:underline">
                + Adicionar primeiro contrato
              </button>
            )}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50">
                <th className="px-4 py-3 w-10">
                  <input
                    type="checkbox"
                    checked={slice.length > 0 && slice.every(c => checkedIds.has(c.id))}
                    onChange={e => {
                      if (e.target.checked) setCheckedIds(prev => new Set([...prev, ...slice.map(c => c.id)]))
                      else setCheckedIds(prev => { const next = new Set(prev); slice.forEach(c => next.delete(c.id)); return next })
                    }}
                    className="accent-red-600 w-4 h-4 cursor-pointer"
                    title="Marcar/desmarcar todos da página"
                  />
                </th>
                <th className="text-left px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Cliente</th>
                <th className="text-left px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide hidden md:table-cell">Referência</th>
                <th className="text-left px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide hidden lg:table-cell">
                  {isPorVencer ? 'Término' : 'Venc.'}
                </th>
                <th className="text-right px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Valor</th>
                <th className="text-center px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  {isPorVencer ? 'Dias Restantes' : 'Status'}
                </th>
                <th className="px-5 py-3"/>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {slice.map(c => {
                const daysLeft = isPorVencer ? Math.ceil((new Date(c.end) - new Date()) / 86400000) : null
                const urgency  = daysLeft !== null && daysLeft <= 15
                return (
                  <tr key={c.id} className="hover:bg-slate-50/60 transition-colors cursor-pointer"
                    onClick={() => { if (isPorVencer) { setEditing(c); setIsRenewal(true) } else { setSelected(c) } }}>
                    <td className="px-4 py-3.5 w-10" onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={checkedIds.has(c.id)}
                        onChange={() => setCheckedIds(prev => {
                          const next = new Set(prev)
                          next.has(c.id) ? next.delete(c.id) : next.add(c.id)
                          return next
                        })}
                        className="accent-red-600 w-4 h-4 cursor-pointer"
                      />
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${isPorVencer ? 'bg-amber-100 text-amber-700' : 'bg-indigo-100 text-indigo-700'}`}>
                          {c.tenant[0]?.toUpperCase()}
                        </div>
                        <div>
                          <p className="font-medium text-slate-800">{c.tenant}</p>
                          <p className="text-xs text-slate-400">{c.cpf || '—'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-slate-500 hidden md:table-cell max-w-xs truncate">{c.property}</td>
                    <td className="px-5 py-3.5 text-slate-500 hidden lg:table-cell">
                      {isPorVencer ? fmtDate(c.end) : `Dia ${c.dueDay}`}
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold text-slate-700">{fmt(c.totalValue)}</td>
                    <td className="px-5 py-3.5 text-center">
                      {isPorVencer ? (
                        <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full ${urgency ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>
                          {urgency ? '🔴' : '⚠️'} {daysLeft}d
                        </span>
                      ) : (
                        <Badge status={c.status}/>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-slate-300 text-right">
                      {isPorVencer
                        ? <span className="text-xs text-amber-500 font-semibold">Renovar</span>
                        : <IcChevR c="w-4 h-4"/>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}

        {!loading && pages > 1 && (
          <div className="flex items-center justify-between px-5 py-3 border-t border-slate-100 bg-slate-50">
            <p className="text-xs text-slate-500">{(page-1)*PER_PAGE+1}–{Math.min(page*PER_PAGE,total)} de {total}</p>
            <div className="flex gap-1">
              <button onClick={() => setPage(p=>Math.max(1,p-1))} disabled={page===1}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 disabled:opacity-30 hover:bg-slate-100 transition-colors">
                <IcChevL c="w-4 h-4"/>
              </button>
              <button onClick={() => setPage(p=>Math.min(pages,p+1))} disabled={page===pages}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 disabled:opacity-30 hover:bg-slate-100 transition-colors">
                <IcChevR c="w-4 h-4"/>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal confirmação exclusão em massa */}
      {confirmBulk && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-red-100 rounded-xl flex items-center justify-center text-xl">🗑️</div>
              <div>
                <p className="font-bold text-slate-900 text-sm">Excluir contratos</p>
                <p className="text-xs text-slate-400">Esta ação não pode ser desfeita</p>
              </div>
            </div>
            <p className="text-sm text-slate-600">
              Deseja excluir permanentemente <strong>{checkedIds.size} contrato{checkedIds.size !== 1 ? 's' : ''}</strong>?
            </p>
            <div className="flex gap-3">
              <button onClick={() => setConfirmBulk(false)} disabled={deletingBulk}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-medium text-sm hover:bg-slate-50 disabled:opacity-40">
                Cancelar
              </button>
              <button onClick={handleDeleteBulk} disabled={deletingBulk}
                className="flex-1 py-2.5 rounded-xl bg-red-600 text-white font-semibold text-sm hover:bg-red-700 disabled:opacity-40 flex items-center justify-center gap-2">
                {deletingBulk
                  ? <div className="w-4 h-4 border-2 border-red-300 border-t-white rounded-full animate-spin"/>
                  : <><IcTrash c="w-4 h-4"/> Excluir</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modais */}
      {selected && !editing && !scanning && (
        <ContractDrawer contract={selected} onClose={() => setSelected(null)}
          onEdit={c => { setSelected(null); setEditing(c) }}
          onScan={c => { setSelected(null); setScanning(c) }}
          onDelete={c => { setSelected(null); setToDelete(c) }}
          onToast={toast}/>
      )}
      {editing && (
        <ContractForm
          title={isRenewal ? '🔄 Renovar Contrato' : 'Editar Contrato'}
          accentColor={isRenewal ? 'bg-amber-400' : 'bg-purple-500'}
          saving={saving}
          isContabilidade={isContabilidade}
          saveLabel={isRenewal
            ? <><IcCheck c="w-4 h-4"/> Renovar Contrato</>
            : <><IcPencil c="w-4 h-4"/> Salvar Alterações</>}
          initial={{
            ...editing,
            _userId: user?.id,
            value:            String(editing.value),
            seguroFinanceiro: String(editing.seguroFinanceiro || 0),
            seguroIncendio:   String(editing.seguroIncendio   || 0),
            iptu:             String(editing.iptu             || 0),
            dueDay:           String(editing.dueDay),
          }}
          onClose={() => { setEditing(null); setIsRenewal(false) }}
          onSave={data => handleSave({ ...data, id: editing.id, inquilino_id: editing.inquilino_id })}/>
      )}
      {adding && (
        <ContractForm title="Novo Contrato" saving={saving}
          saveLabel={<><IcPlus c="w-4 h-4"/> Adicionar</>}
          onClose={() => setAdding(false)} onSave={handleAdd}
          retDefaults={retDefaults}
          isContabilidade={isContabilidade}
          initial={{ _userId: user?.id }}/>
      )}
      {afiliadoModal && (
        <AfiliadoModal
          afiliadoId={afiliadoModal.id}
          onClose={() => setAfiliadoModal(null)}
          onSaved={r => {
            const novo = !afiliadoModal.id
            setAfiliadoModal(null)
            loadAffiliates()
            toast(novo ? 'Afiliado criado e vinculado à sua conta!' : 'Afiliado atualizado!', 'success')
            // Novo afiliado altera a mensalidade (R$ 35 por afiliado): sincroniza a assinatura Stripe
            if (novo && user?.id) {
              fetch('/.netlify/functions/stripe-sync-plan', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: user.id }),
              }).catch(() => {})
            }
          }}/>
      )}
      {scanning && <ScanModal contract={scanning} onClose={() => setScanning(null)} onToast={toast}/>}
      {toDelete && (
        <DeleteModal contract={toDelete} deleting={deleting}
          onConfirm={handleDelete} onClose={() => setToDelete(null)}/>
      )}

      {/* Painel de progresso da importação em lote */}
      {importProgress && (
        <div className="fixed bottom-6 right-6 z-50 bg-white rounded-2xl shadow-2xl border border-slate-100 w-80 p-4">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-bold text-slate-800">
              {importProgress.done ? '✅ Importação concluída' : '⏳ Importando contratos…'}
            </p>
            {importProgress.done && (
              <button onClick={() => setImportProgress(null)}
                className="text-slate-400 hover:text-slate-600"><IcX c="w-4 h-4"/></button>
            )}
          </div>
          {/* Barra de progresso */}
          {(() => {
            const total    = importProgress.items.length
            const finished = importProgress.items.filter(it => it.status === 'ok' || it.status === 'error').length
            const pct      = total > 0 ? Math.round((finished / total) * 100) : 0
            return (
              <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden mb-3">
                <div className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all duration-300"
                  style={{ width: `${pct}%` }}/>
              </div>
            )
          })()}
          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {importProgress.items.map((it, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <span className="shrink-0 mt-0.5">
                  {it.status === 'ok'      ? '✅' :
                   it.status === 'error'   ? '❌' :
                   it.status === 'running' ? '⏳' : '○'}
                </span>
                <span className={`flex-1 truncate ${it.status === 'error' ? 'text-red-600' : 'text-slate-700'}`}
                  title={it.error || it.nome}>
                  {it.nome}
                  {it.error && <span className="block text-red-400 text-[10px] truncate">{it.error}</span>}
                </span>
              </div>
            ))}
          </div>
          {importProgress.done && (() => {
            const ok  = importProgress.items.filter(it => it.status === 'ok').length
            const err = importProgress.items.filter(it => it.status === 'error').length
            return (
              <p className={`text-xs mt-3 font-semibold ${err > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                {ok} importado{ok !== 1 ? 's' : ''}{err > 0 ? ` · ${err} com erro` : ''}
              </p>
            )
          })()}
        </div>
      )}

      {/* Modal — importar de XLS */}
      {showImportModal && (
        <ImportContratosModal
          onImport={handleImportContratos}
          onClose={() => setShowImportModal(false)}
          retDefaults={retDefaults}
        />
      )}

      <ToastArea toasts={toasts}/>
    </div>
  )
}
