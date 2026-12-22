import { useState, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { MUNICIPIOS_SUL, MUNICIPIOS_SUL_ORDENADOS } from '../lib/municipios'
import { CST_OPTIONS, CINDOP_OPTIONS, CST_MIGRATION } from '../lib/reforma-tributaria'
import { CCLASSTRIB_OPTIONS, getReformaByLc116 } from '../lib/lc116-reforma'
import NbsPicker from './NbsPicker'
import { Inp, Row, Lc116Picker, maskCpfCnpj, maskPhone, maskAliquota } from '../pages/Config'

// Campo de senha com botão "Ver/Ocultar"
function SenhaInp(props) {
  const [ver, setVer] = useState(false)
  return (
    <div className="relative">
      <Inp {...props} type={ver ? 'text' : 'password'}/>
      <button type="button" onClick={() => setVer(v => !v)} tabIndex={-1}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-500 hover:text-indigo-600 bg-white px-1">
        {ver ? 'Ocultar' : 'Ver'}
      </button>
    </div>
  )
}

// ── Modal "Adicionar / Editar afiliado" (contabilidade) ─────────────
// Cria (ou edita) um cliente da contabilidade com login próprio, dados da empresa,
// dados fiscais e certificado A1. Toda escrita passa pela função afiliado-salvar
// (service key) — o vínculo parent_user_id é sempre o usuário logado.
//
// Props:
//   afiliadoId  — null/undefined = criar; id = editar
//   onClose()   — fecha sem salvar
//   onSaved(r)  — chamado após salvar com a resposta da função ({ afiliadoId, cert })

const TABS = [
  { id: 'acesso',  label: 'Acesso' },
  { id: 'empresa', label: 'Empresa' },
  { id: 'fiscal',  label: 'Fiscal / NFS-e' },
  { id: 'cert',    label: 'Certificado A1' },
]

const EMPTY = {
  email: '', senha: '',
  company: '', cnpj: '', inscMun: '', telefone: '', emailContato: '',
  regime: 'simples', aliquota: '', aliquotaSimples: '',
  retIRRF: '', retCSLL: '', retCOFINS: '', retPIS: '', retINSS: '',
  municipioIbge: '', municipioNome: '', codigoServico: '6.04', ctribmun: '', codServicoPref: '', descServico: '',
  logradouro: '', numeroEnd: '', bairro: '', cep: '', numeroInicial: '1',
  nbs: '', cst: '', cindop: '', cclasstrib: '',
  aliquotaCbs: '0.9', aliquotaIbs: '0.1', aliquotaIbsUf: '0.0167', aliquotaIbsMun: '0.0833',
  aliquotaPisProprio: '0.65', aliquotaCofinsProprio: '3',
}

const parseRet = v => {
  const n = parseFloat(String(v || '').replace(',', '.'))
  return isNaN(n) ? null : n
}
const parseNum = (v, d) => parseFloat(String(v || d).replace(',', '.')) || null

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload  = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(new Error('Não foi possível ler o arquivo'))
    r.readAsDataURL(file)
  })
}

const selectCls = 'w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500'

export default function AfiliadoModal({ afiliadoId, onClose, onSaved }) {
  const isEdit = !!afiliadoId
  const [tab, setTab]         = useState('acesso')
  const [f, setF]             = useState(EMPTY)
  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving]   = useState(false)
  const [error, setError]     = useState('')
  const [certFile, setCertFile]         = useState(null)
  const [certPassword, setCertPassword] = useState('')
  const [certExistente, setCertExistente] = useState(false)
  const [removendoCert, setRemovendoCert] = useState(false)
  const [result, setResult]   = useState(null)   // resposta da função (tela final com info do A1)
  const fileRef = useRef(null)
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))

  // Município fora da lista (IBGE digitado): busca o nome na API do IBGE para não salvar vazio.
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

  // ── Edição: carrega dados do afiliado ─────────────────────────
  useEffect(() => {
    if (!isEdit) return
    let cancel = false
    ;(async () => {
      try {
        const { data: sess } = await supabase.auth.getSession()
        const jwt = sess?.session?.access_token || ''
        const [{ data }, emailRes] = await Promise.all([
          supabase.from('profiles').select(
            'company_name, cnpj, inscricao_municipal, telefone, email_contato, regime_tributario, aliquota_iss, aliquota_simples,' +
            'ret_irrf, ret_csll, ret_cofins, ret_pis, ret_inss,' +
            'nfse_municipio_ibge, nfse_municipio_nome, nfse_codigo_servico, nfse_ctribmun, nfse_cod_servico_pref, nfse_desc_servico,' +
            'nfse_logradouro, nfse_numero_end, nfse_bairro, nfse_cep, nfse_ultimo_numero,' +
            'nfse_nbs, nfse_cst, nfse_cindop, nfse_cclasstrib,' +
            'aliquota_cbs, aliquota_ibs, aliquota_ibs_uf, aliquota_ibs_mun, aliquota_pis_proprio, aliquota_cofins_proprio,' +
            'nfse_cert_path'
          ).eq('id', afiliadoId).maybeSingle(),
          fetch('/.netlify/functions/afiliado-salvar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
            body: JSON.stringify({ mode: 'get', afiliadoId }),
          }).then(r => r.json()).catch(() => ({})),
        ])
        if (cancel) return
        const ret = v => v != null ? String(v).replace('.', ',') : ''
        const cstRaw = data?.nfse_cst || ''
        setF({
          ...EMPTY,
          email:        emailRes?.email || '',
          company:      data?.company_name || '',
          cnpj:         maskCpfCnpj(data?.cnpj || ''),
          inscMun:      data?.inscricao_municipal || '',
          telefone:     data?.telefone || '',
          emailContato: data?.email_contato || '',
          regime:       data?.regime_tributario || 'simples',
          aliquota:     data?.aliquota_iss || '',
          aliquotaSimples: data?.aliquota_simples || '',
          retIRRF: ret(data?.ret_irrf), retCSLL: ret(data?.ret_csll), retCOFINS: ret(data?.ret_cofins),
          retPIS: ret(data?.ret_pis), retINSS: ret(data?.ret_inss),
          municipioIbge: data?.nfse_municipio_ibge || '',
          municipioNome: data?.nfse_municipio_nome || '',
          codigoServico: data?.nfse_codigo_servico || '6.04',
          ctribmun:      data?.nfse_ctribmun || '',
          codServicoPref: data?.nfse_cod_servico_pref || '',
          descServico:   data?.nfse_desc_servico || '',
          logradouro: data?.nfse_logradouro || '', numeroEnd: data?.nfse_numero_end || '',
          bairro: data?.nfse_bairro || '', cep: data?.nfse_cep || '',
          numeroInicial: String((data?.nfse_ultimo_numero || 0) + 1),
          nbs: data?.nfse_nbs || '',
          cst: cstRaw.length === 2 ? (CST_MIGRATION[cstRaw] || cstRaw) : cstRaw,
          cindop: data?.nfse_cindop || '', cclasstrib: data?.nfse_cclasstrib || '',
          aliquotaCbs:    data?.aliquota_cbs    != null ? String(data.aliquota_cbs)    : '0.9',
          aliquotaIbs:    data?.aliquota_ibs    != null ? String(data.aliquota_ibs)    : '0.1',
          aliquotaIbsUf:  data?.aliquota_ibs_uf != null ? String(data.aliquota_ibs_uf) : '0.0167',
          aliquotaIbsMun: data?.aliquota_ibs_mun != null ? String(data.aliquota_ibs_mun) : '0.0833',
          aliquotaPisProprio:    data?.aliquota_pis_proprio    != null ? String(data.aliquota_pis_proprio)    : '0.65',
          aliquotaCofinsProprio: data?.aliquota_cofins_proprio != null ? String(data.aliquota_cofins_proprio) : '3',
        })
        setCertExistente(!!data?.nfse_cert_path)
      } catch (e) {
        if (!cancel) setError(`Erro ao carregar afiliado: ${e.message}`)
      } finally {
        if (!cancel) setLoading(false)
      }
    })()
    return () => { cancel = true }
  }, [afiliadoId, isEdit])

  // ── Pendências para habilitar o botão ─────────────────────────
  // Criar: Acesso + Empresa + Certificado A1 (arquivo e senha) obrigatórios.
  // Editar: Acesso + Empresa; certificado só é exigido se ainda não houver um.
  const cnpjLen = f.cnpj.replace(/\D/g, '').length
  const pendencias = []
  if (!/^\S+@\S+\.\S+$/.test(f.email.trim()))        pendencias.push('e-mail de login')
  if (!isEdit && f.senha.length < 8)                 pendencias.push('senha (mín. 8)')
  if (!f.company.trim() || (cnpjLen !== 11 && cnpjLen !== 14)) pendencias.push('dados da empresa')
  // Certificado só é obrigatório na criação; ao editar pode ficar em branco (ex.: após remover)
  if (!isEdit && (!certFile || !certPassword))       pendencias.push('certificado A1 e senha')
  const podeSalvar = pendencias.length === 0

  // ── Remover A1 + senha do afiliado (ação imediata, com confirmação) ──
  const removerCert = async () => {
    if (!window.confirm('Remover o certificado A1 e a senha deste afiliado? Ele ficará sem certificado até que um novo seja enviado.')) return
    setError('')
    setRemovendoCert(true)
    try {
      const { data: sess } = await supabase.auth.getSession()
      const jwt = sess?.session?.access_token || ''
      const res = await fetch('/.netlify/functions/afiliado-salvar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: JSON.stringify({ mode: 'remove-cert', afiliadoId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) throw new Error(data.error || `Erro ao remover (${res.status})`)
      setCertExistente(false)
      setCertFile(null)
      setCertPassword('')
      if (fileRef.current) fileRef.current.value = ''
    } catch (e) {
      setError(e.message)
    } finally {
      setRemovendoCert(false)
    }
  }

  // ── Salvar ────────────────────────────────────────────────────
  const save = async () => {
    setError('')
    // Validações mínimas (levam para a aba com o problema)
    const emailOk = /^\S+@\S+\.\S+$/.test(f.email.trim())
    if (!emailOk)                       { setTab('acesso');  return setError('Informe um e-mail válido para o login.') }
    if (!isEdit && f.senha.length < 8)  { setTab('acesso');  return setError('A senha deve ter ao menos 8 caracteres.') }
    if (isEdit && f.senha && f.senha.length < 8) { setTab('acesso'); return setError('A nova senha deve ter ao menos 8 caracteres.') }
    if (!f.company.trim())              { setTab('empresa'); return setError('Informe a razão social / nome.') }
    const cnpjDigits = f.cnpj.replace(/\D/g, '')
    if (cnpjDigits.length !== 11 && cnpjDigits.length !== 14) { setTab('empresa'); return setError('CNPJ/CPF inválido.') }
    if (certFile && !certPassword)      { setTab('cert');    return setError('Informe a senha do certificado.') }

    setSaving(true)
    try {
      const ibge = f.municipioIbge === 'outro' ? '' : f.municipioIbge
      const profile = {
        company_name: f.company.trim(), cnpj: cnpjDigits, inscricao_municipal: f.inscMun,
        telefone: f.telefone, email_contato: f.emailContato || f.email.trim(),
        regime_tributario: f.regime, aliquota_iss: f.aliquota, aliquota_simples: f.aliquotaSimples || null,
        ret_irrf: parseRet(f.retIRRF), ret_csll: parseRet(f.retCSLL), ret_cofins: parseRet(f.retCOFINS),
        ret_pis: parseRet(f.retPIS), ret_inss: parseRet(f.retINSS),
        nfse_municipio_ibge: ibge, nfse_municipio_nome: f.municipioNome,
        nfse_codigo_servico: f.codigoServico, nfse_ctribmun: f.ctribmun || null, nfse_cod_servico_pref: f.codServicoPref || null, nfse_desc_servico: f.descServico || null,
        nfse_serie: 'NFSE',
        nfse_logradouro: f.logradouro, nfse_numero_end: f.numeroEnd, nfse_bairro: f.bairro, nfse_cep: f.cep,
        nfse_ultimo_numero: Math.max(0, parseInt(f.numeroInicial || '1', 10) - 1),
        nfse_nbs: f.nbs || null, nfse_cst: f.cst || null, nfse_cindop: f.cindop || null, nfse_cclasstrib: f.cclasstrib || null,
        aliquota_cbs: parseNum(f.aliquotaCbs, '0.9'), aliquota_ibs: parseNum(f.aliquotaIbs, '0.1'),
        aliquota_ibs_uf: parseNum(f.aliquotaIbsUf, '0.0167'), aliquota_ibs_mun: parseNum(f.aliquotaIbsMun, '0.0833'),
        aliquota_pis_proprio: parseNum(f.aliquotaPisProprio, '0.65'), aliquota_cofins_proprio: parseNum(f.aliquotaCofinsProprio, '3'),
      }

      let cert
      if (certFile) {
        cert = { base64: await fileToBase64(certFile), filename: certFile.name, password: certPassword }
      } else if (certPassword && certExistente) {
        cert = { password: certPassword }
      }

      const body = isEdit
        ? { mode: 'update', afiliadoId, email: f.email.trim(), password: f.senha || undefined, profile, cert }
        : { mode: 'create', email: f.email.trim(), password: f.senha, profile, cert }
      const call = async (jwt) => fetch('/.netlify/functions/afiliado-salvar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: JSON.stringify(body),
      })
      // Sessão do usuário pode ter expirado com o modal aberto ("Token inválido"):
      // renova antes de enviar e, se ainda vier 401, renova e tenta mais uma vez.
      let { data: sess } = await supabase.auth.getSession()
      let jwt = sess?.session?.access_token || ''
      if (!jwt) {
        const { data: rf } = await supabase.auth.refreshSession()
        jwt = rf?.session?.access_token || ''
      }
      let res = await call(jwt)
      if (res.status === 401) {
        const { data: rf } = await supabase.auth.refreshSession()
        const jwt2 = rf?.session?.access_token || ''
        if (jwt2) res = await call(jwt2)
        if (res.status === 401) throw new Error('Sua sessão expirou. Saia e entre novamente no NotaFácil e repita o cadastro.')
      }
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) throw new Error(data.error || `Erro ao salvar (${res.status})`)

      if (data.cert) setResult(data)       // mostra tela final com dados do A1
      else onSaved?.(data)
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  // ── Tela final (após enviar A1) ───────────────────────────────
  if (result) {
    const c = result.cert
    const validade = c?.validade ? new Date(c.validade).toLocaleDateString('pt-BR') : '—'
    return (
      <Overlay>
        <div className="p-6">
          <h2 className="text-lg font-bold text-slate-800 mb-1">✅ Afiliado salvo</h2>
          <p className="text-sm text-slate-500 mb-4">{f.company}</p>
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm space-y-1 mb-4">
            <p><span className="text-slate-500">Titular do A1:</span> <strong>{c?.titular || '—'}</strong></p>
            <p><span className="text-slate-500">Validade:</span> <strong>{validade}</strong></p>
          </div>
          {c?.exigeProcuracao && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-4 text-sm mb-4">
              <p className="font-semibold mb-1">⚠️ O certificado é de outro CNPJ</p>
              <p>
                Para emitir em nome deste cliente com o A1 da contabilidade, o cliente precisa conceder
                <strong> procuração eletrônica de NFS-e</strong> à contabilidade no Portal de Serviços da Receita Federal
                (Nova Autorização → serviço NFS-e). Sem ela o SEFIN rejeita a nota com o erro E0718.
              </p>
            </div>
          )}
          <button onClick={() => onSaved?.(result)}
            className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700">
            Concluir
          </button>
        </div>
      </Overlay>
    )
  }

  return (
    <Overlay wide>
      <div className="px-6 pt-5 pb-3 border-b border-slate-100 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-800">{isEdit ? 'Editar afiliado' : 'Adicionar afiliado'}</h2>
          <p className="text-xs text-slate-400">Cliente da contabilidade com login, dados fiscais e certificado próprios.</p>
        </div>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-600 text-xl leading-none" title="Fechar">×</button>
      </div>

      <div className="flex gap-1 px-6 pt-3 border-b border-slate-100">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === t.id ? 'border-indigo-500 text-indigo-600' : 'border-transparent text-slate-400 hover:text-slate-600'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="px-6 py-4 overflow-y-auto" style={{ maxHeight: '60vh' }}>
        {loading ? (
          <div className="flex items-center gap-2 text-slate-400 text-sm py-6">
            <div className="w-4 h-4 border-2 border-slate-200 border-t-indigo-500 rounded-full animate-spin"/> Carregando…
          </div>
        ) : (
          <>
            {tab === 'acesso' && (
              <div className="space-y-3">
                <Row label="E-mail de login do afiliado">
                  <Inp type="email" name="afiliado_login_email" autoComplete="off" value={f.email} onChange={e => set('email', e.target.value)} placeholder="cliente@empresa.com.br"/>
                </Row>
                <Row label={isEdit ? 'Nova senha (deixe em branco para manter)' : 'Senha de acesso'}
                     hint="Mínimo de 8 caracteres. Você define a senha e a repassa ao cliente, se ele for acessar o sistema.">
                  <SenhaInp name="afiliado_login_senha" autoComplete="new-password" value={f.senha} onChange={e => set('senha', e.target.value)} placeholder="••••••••"/>
                </Row>
              </div>
            )}

            {tab === 'empresa' && (
              <div className="space-y-3">
                <Row label="Razão Social / Nome">
                  <Inp value={f.company} onChange={e => set('company', e.target.value)} placeholder="Nome da empresa ou pessoa física"/>
                </Row>
                <div className="grid grid-cols-2 gap-3">
                  <Row label="CNPJ / CPF">
                    <Inp value={f.cnpj} onChange={e => set('cnpj', maskCpfCnpj(e.target.value))} placeholder="00.000.000/0001-00"/>
                  </Row>
                  <Row label="Inscrição Municipal">
                    <Inp value={f.inscMun} onChange={e => set('inscMun', e.target.value)} placeholder="000000-0"/>
                  </Row>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Row label="Telefone">
                    <Inp value={f.telefone} onChange={e => set('telefone', maskPhone(e.target.value))} placeholder="(00) 00000-0000"/>
                  </Row>
                  <Row label="E-mail de contato" hint="Se vazio, usa o e-mail de login.">
                    <Inp type="email" value={f.emailContato} onChange={e => set('emailContato', e.target.value)} placeholder="contato@empresa.com.br"/>
                  </Row>
                </div>
              </div>
            )}

            {tab === 'fiscal' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Row label="Regime Tributário">
                    <select value={f.regime} onChange={e => set('regime', e.target.value)} className={selectCls}>
                      <option value="simples">Simples Nacional</option>
                      <option value="presumido">Lucro Presumido</option>
                      <option value="real">Lucro Real</option>
                      <option value="mei">MEI</option>
                    </select>
                  </Row>
                  <Row label="Alíquota ISS (%)">
                    <Inp value={f.aliquota} onChange={e => set('aliquota', maskAliquota(e.target.value))} placeholder="2,00"/>
                  </Row>
                  {(f.regime === 'simples' || f.regime === 'mei') && (
                    <Row label="Alíquota efetiva do Simples (%)">
                      <Inp value={f.aliquotaSimples} onChange={e => set('aliquotaSimples', maskAliquota(e.target.value))} placeholder="Ex.: 6,00 (do DAS)"/>
                      <p className="text-xs text-slate-400 mt-1">Aparece em "Totais aproximados dos tributos". Vazio = usa a alíquota de ISS.</p>
                    </Row>
                  )}
                </div>

                <Row label="Município de prestação do serviço">
                  <select className={selectCls} value={f.municipioIbge}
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
                  {(f.municipioIbge === 'outro' || (f.municipioIbge && !MUNICIPIOS_SUL.find(m => m.ibge === f.municipioIbge))) && (
                    <div className="mt-2">
                      <Inp mono value={f.municipioIbge === 'outro' ? '' : f.municipioIbge}
                        onChange={e => set('municipioIbge', e.target.value.replace(/\D/g, '').slice(0, 7))}
                        placeholder="Código IBGE (7 dígitos)"/>
                    </div>
                  )}
                </Row>

                <Lc116Picker value={f.codigoServico} onChange={v => {
                  const r = getReformaByLc116(v)
                  setF(p => ({ ...p, codigoServico: v, ...(r ? { nbs: r.nbs, cindop: r.indop, cclasstrib: r.cclasstrib } : {}) }))
                }} />

                <Row label="Código municipal (cTribMun) — opcional" hint="3 dígitos. Só preencha se o município desdobra o código nacional (ex.: São Paulo — Medicina PJ = 097). Em branco, não é enviado.">
                  <Inp value={f.ctribmun} onChange={e => set('ctribmun', e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="Ex: 097"/>
                </Row>

                <Row label="Código de serviço da prefeitura — opcional" hint="Só para emissão pelo sistema municipal (via Focus NFe). Em São Paulo são 5 dígitos, ex.: 04030 (Medicina e biomedicina PJ).">
                  <Inp value={f.codServicoPref} onChange={e => set('codServicoPref', e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder="Ex: 04030"/>
                </Row>

                <Row label="Descrição do serviço na NFS-e" hint='Campo "xDescServ". Máx. 150 caracteres.'>
                  <Inp value={f.descServico} onChange={e => set('descServico', e.target.value.slice(0, 150))} placeholder="Ex: Serviços de consultoria"/>
                </Row>

                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide pt-1">Endereço do prestador (para a DPS)</p>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2"><Row label="Logradouro"><Inp value={f.logradouro} onChange={e => set('logradouro', e.target.value)} placeholder="Rua das Flores"/></Row></div>
                  <Row label="Número"><Inp value={f.numeroEnd} onChange={e => set('numeroEnd', e.target.value)} placeholder="100"/></Row>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Row label="Bairro"><Inp value={f.bairro} onChange={e => set('bairro', e.target.value)} placeholder="Centro"/></Row>
                  <Row label="CEP"><Inp mono value={f.cep} onChange={e => set('cep', e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="89010000"/></Row>
                </div>

                <Row label="Número inicial da NFS-e (DPS)" hint="A próxima nota usará este número. Em cliente novo, deixe 1.">
                  <Inp mono type="number" value={f.numeroInicial} onChange={e => set('numeroInicial', e.target.value.replace(/\D/g, '') || '1')}/>
                </Row>

                <details className="border border-slate-200 rounded-xl px-4 py-3">
                  <summary className="text-sm font-semibold text-slate-600 cursor-pointer">Retenções federais padrão</summary>
                  <p className="text-xs text-slate-400 my-2">Em branco = padrão nacional. Para não reter, informe 0.</p>
                  <div className="grid grid-cols-2 gap-3">
                    {[['retIRRF', 'IRRF (%)'], ['retCSLL', 'CSLL (%)'], ['retCOFINS', 'COFINS (%)'], ['retPIS', 'PIS (%)'], ['retINSS', 'INSS (%)']].map(([k, label]) => (
                      <Row key={k} label={label}><Inp value={f[k]} onChange={e => set(k, maskAliquota(e.target.value))}/></Row>
                    ))}
                  </div>
                </details>

                <details className="border border-violet-200 rounded-xl px-4 py-3">
                  <summary className="text-sm font-semibold text-violet-700 cursor-pointer">Reforma Tributária — IBS/CBS</summary>
                  <div className="space-y-3 mt-3">
                    <NbsPicker value={f.nbs} onChange={v => set('nbs', v)} />
                    <Row label="CST — Código de Situação Tributária">
                      <select className={selectCls} value={f.cst} onChange={e => set('cst', e.target.value)}>
                        <option value="">— Selecione o CST —</option>
                        {CST_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </Row>
                    <Row label="cIndOp — Indicador de Operação">
                      <select className={selectCls} value={f.cindop} onChange={e => set('cindop', e.target.value)}>
                        <option value="">— Selecione —</option>
                        {CINDOP_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </Row>
                    <Row label="cClassTrib — Classificação Tributária">
                      <select className={selectCls} value={f.cclasstrib} onChange={e => set('cclasstrib', e.target.value)}>
                        <option value="">— Selecione —</option>
                        {CCLASSTRIB_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </Row>
                    <div className="grid grid-cols-2 gap-3">
                      <Row label="Alíquota CBS (%)"><Inp mono type="number" value={f.aliquotaCbs} onChange={e => set('aliquotaCbs', e.target.value)}/></Row>
                      <Row label="Alíquota IBS total (%)">
                        <Inp mono type="number" value={f.aliquotaIbs} onChange={e => {
                          const v = e.target.value
                          const n = parseFloat(v.replace(',', '.')) || 0
                          set('aliquotaIbs', v)
                          set('aliquotaIbsUf', String(parseFloat((n / 6).toFixed(4))))
                          set('aliquotaIbsMun', String(parseFloat((n * 5 / 6).toFixed(4))))
                        }}/>
                      </Row>
                      <Row label="PIS Próprio (%)"><Inp mono type="number" value={f.aliquotaPisProprio} onChange={e => set('aliquotaPisProprio', e.target.value)}/></Row>
                      <Row label="COFINS Próprio (%)"><Inp mono type="number" value={f.aliquotaCofinsProprio} onChange={e => set('aliquotaCofinsProprio', e.target.value)}/></Row>
                      <Row label="IBS UF (%)"><Inp mono type="number" value={f.aliquotaIbsUf} onChange={e => set('aliquotaIbsUf', e.target.value)}/></Row>
                      <Row label="IBS Município (%)"><Inp mono type="number" value={f.aliquotaIbsMun} onChange={e => set('aliquotaIbsMun', e.target.value)}/></Row>
                    </div>
                  </div>
                </details>
              </div>
            )}

            {tab === 'cert' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  Envie o A1 do próprio cliente <strong>ou o A1 da contabilidade</strong>. Se o certificado for de outro CNPJ,
                  o cliente precisa ter concedido procuração eletrônica de NFS-e à contabilidade na Receita Federal.
                </p>
                <input ref={fileRef} type="file" accept=".pfx,.p12" className="hidden"
                  onChange={e => setCertFile(e.target.files?.[0] || null)} />
                {certFile ? (
                  <div className="flex items-center gap-3 bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3">
                    <span className="text-xl">📄</span>
                    <p className="flex-1 text-sm text-indigo-800 truncate">{certFile.name}</p>
                    <button onClick={() => { setCertFile(null); if (fileRef.current) fileRef.current.value = '' }}
                      className="text-xs text-slate-500 hover:underline">Remover</button>
                  </div>
                ) : certExistente ? (
                  <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
                    <span className="text-xl">✅</span>
                    <p className="flex-1 text-sm text-emerald-800">Certificado já configurado para este afiliado.</p>
                    <button onClick={() => fileRef.current?.click()} disabled={removendoCert}
                      className="text-xs text-indigo-600 hover:underline font-medium disabled:opacity-50">Substituir</button>
                    <button onClick={removerCert} disabled={removendoCert}
                      className="text-xs text-red-600 hover:underline font-medium disabled:opacity-50">
                      {removendoCert ? 'Removendo…' : 'Remover'}
                    </button>
                  </div>
                ) : (
                  <div onClick={() => fileRef.current?.click()}
                    className="border-2 border-dashed border-slate-200 rounded-xl p-6 text-center hover:border-indigo-300 cursor-pointer">
                    <p className="text-2xl mb-1">📁</p>
                    <p className="text-slate-500 text-sm font-medium">Clique para selecionar o arquivo .pfx</p>
                  </div>
                )}
                <Row label={certExistente && !certFile ? 'Nova senha do certificado (opcional)' : 'Senha do certificado'}
                     hint="Validada no envio e criptografada (AES-128) antes de ser salva.">
                  <SenhaInp name="afiliado_cert_senha" autoComplete="new-password" value={certPassword} onChange={e => setCertPassword(e.target.value)} placeholder="Senha do .pfx"/>
                </Row>
              </div>
            )}
          </>
        )}
      </div>

      {error && <div className="mx-6 mb-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</div>}

      <div className="px-6 py-4 border-t border-slate-100 flex gap-2 justify-end items-center">
        {!loading && !podeSalvar && (
          <p className="flex-1 text-xs text-slate-400">Falta preencher: {pendencias.join(', ')}.</p>
        )}
        <button onClick={onClose} disabled={saving}
          className="px-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50">
          Cancelar
        </button>
        <button onClick={save} disabled={saving || loading || !podeSalvar}
          title={!podeSalvar ? `Falta preencher: ${pendencias.join(', ')}` : undefined}
          className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2">
          {saving && <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"/>}
          {isEdit ? 'Salvar alterações' : 'Criar afiliado'}
        </button>
      </div>
    </Overlay>
  )
}

function Overlay({ children, wide = false }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className={`bg-white rounded-2xl shadow-xl w-full ${wide ? 'max-w-2xl' : 'max-w-md'} max-h-[92vh] overflow-hidden`}>
        {children}
      </div>
    </div>
  )
}
