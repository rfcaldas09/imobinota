import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { LC116 } from '../lib/lc116'

// ─────────────────────────────────────────────────────────────────────────────
// Simulador de NFS-e 2027 (IBS/CBS) — recurso isolado, liberado só para contas
// específicas. Gera um PDF de SIMULAÇÃO (sem valor fiscal) via função
// nfse-simular-2027. Não emite nota, não grava nada e não consome numeração.
// A liberação real é feita no servidor; aqui o filtro é só para esconder o botão.
// ─────────────────────────────────────────────────────────────────────────────

export const SIMULADOR_NFSE_EMAILS = ['financeiro@outplan.com.br', 'contato@soloimobiliaria.com.br', 'flores@cidadesimobiliaria.com.br']
export const podeSimularNfse2027 = (email) =>
  SIMULADOR_NFSE_EMAILS.includes(String(email || '').trim().toLowerCase())

const brl = n => 'R$ ' + (Number(n) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const parseNum = v => {
  const s = String(v ?? '').trim()
  if (!s) return NaN
  // aceita "2.661,95" e "2661,95" e "2661.95"
  const norm = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s
  return Number(norm)
}

function Campo({ label, children, hint }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-500 mb-1">{label}</label>
      {children}
      {hint && <p className="text-[11px] text-slate-400 mt-0.5">{hint}</p>}
    </div>
  )
}
const inputCls = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-400'

export default function SimuladorNfse2027({ contract: c, onClose }) {
  const [valor, setValor]       = useState(() => String(c.value ?? '').replace('.', ','))
  const [redIbs, setRedIbs]   = useState('')   // '' = padrão da tabela oficial do cClassTrib
  const [redCbs, setRedCbs]   = useState('')
  const [competencia, setComp]  = useState('2027-01')
  const [aliqIss, setAliqIss]   = useState('0')
  const [aliqCbs, setAliqCbs]   = useState('10,4')
  const [aliqIbs, setAliqIbs]   = useState('0,1')
  const [pIRRF, setPIRRF]       = useState('0')
  const [pCSLL, setPCSLL]       = useState('0')
  const [pINSS, setPINSS]       = useState('0')
  const [loading, setLoading]   = useState(false)
  const [erro, setErro]         = useState('')
  const [res, setRes]           = useState(null)
  const [pdfUrl, setPdfUrl]     = useState('')

  const gerar = async () => {
    setErro(''); setRes(null)
    const v = parseNum(valor)
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    setLoading(true)
    try {
      const jwt = (await supabase.auth.getSession())?.data?.session?.access_token
      const lc = LC116.find(x => x.cod === c.codServicoLc116)
      const body = {
        modo: 'total', valor: v, competencia,
        aliqIss: parseNum(aliqIss) || 0, aliqCbs: parseNum(aliqCbs), aliqIbs: parseNum(aliqIbs),
        ...(redIbs.trim() !== '' ? { reducaoIbs: parseNum(redIbs) } : {}),
        ...(redCbs.trim() !== '' ? { reducaoCbs: parseNum(redCbs) } : {}),
        pIRRF: parseNum(pIRRF) || 0, pCSLL: parseNum(pCSLL) || 0, pINSS: parseNum(pINSS) || 0,
        tenant: c.tenant, cpf: c.cpf || '', email: c.email || '',
        discriminacao: c.discriminacaoServico || '',
        codServicoLc116: c.codServicoLc116 || '',
        atividade: lc ? `Atividade: ${lc.cod} - ${lc.desc}` : '',
        nbs: c.codNbs || '',
        tomadorEnd: (c.tamaCep || c.tomaLogradouro) ? {
          logradouro: c.tomaLogradouro || '', numero: c.tomaNumero || 'S/N', bairro: c.tamaBairro || '',
          cep: c.tamaCep || '', codMun: c.tamaCodMun || '', munNome: c.tamaMunNome || '',
        } : null,
      }
      const r = await fetch('/.netlify/functions/nfse-simular-2027', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: JSON.stringify(body),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok || !d.ok) throw new Error(d.error || `Erro ao simular (${r.status})`)
      const bin = atob(d.pdfBase64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      if (pdfUrl) URL.revokeObjectURL(pdfUrl)
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
      setPdfUrl(url)
      setRes(d)
    } catch (e) {
      setErro(e.message || 'Erro ao simular.')
    } finally {
      setLoading(false)
    }
  }

  const R = res?.resumo
  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-[60] p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="h-1.5 bg-amber-500"/>
        <div className="p-6 space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-bold uppercase tracking-widest text-amber-600">🧪 Simulador — Reforma Tributária 2027</span>
              <h3 className="text-base font-bold text-slate-900 mt-0.5">{c.tenant}</h3>
              <p className="text-xs text-slate-400 mt-0.5">Gera um PDF de simulação. Não emite nota, não grava nada e não tem valor fiscal.</p>
            </div>
            <button onClick={onClose} className="text-slate-300 hover:text-slate-600 text-xl leading-none">×</button>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
            <p className="text-xs text-slate-600">
              Informe só a <b>mensalidade total</b> (o mesmo valor do boleto, já com IBS/CBS).
              O sistema calcula o valor real do serviço que iria na nota.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Campo label="Mensalidade total (R$)">
              <input className={inputCls} value={valor} onChange={e => setValor(e.target.value)} placeholder="2661,95"/>
            </Campo>
            <Campo label="Competência">
              <input type="month" min="2027-01" className={inputCls} value={competencia} onChange={e => setComp(e.target.value)}/>
            </Campo>
            <Campo label="ISS (%)" hint="0 se o serviço não tem ISS. Em 2027 o ISS segue integral.">
              <input className={inputCls} value={aliqIss} onChange={e => setAliqIss(e.target.value)} placeholder="0"/>
            </Campo>
            <Campo label="CBS (%)" hint="Padrão 2027: 10,4%">
              <input className={inputCls} value={aliqCbs} onChange={e => setAliqCbs(e.target.value)} placeholder="10,4"/>
            </Campo>
            <Campo label="IBS (%)" hint="Padrão 2027: 0,1% (50% UF / 50% município)">
              <input className={inputCls} value={aliqIbs} onChange={e => setAliqIbs(e.target.value)} placeholder="0,1"/>
            </Campo>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Campo label="Redução IBS (%)" hint={res?.aliquotas ? `Padrão da tabela (cClassTrib ${res.aliquotas.cClassTrib || '—'}): ${res.aliquotas.padraoIbs}%` : 'Vazio = padrão da tabela oficial do cClassTrib do perfil'}>
              <input className={inputCls} value={redIbs} onChange={e => setRedIbs(e.target.value)} placeholder={res?.aliquotas ? String(res.aliquotas.padraoIbs) : 'padrão'}/>
            </Campo>
            <Campo label="Redução CBS (%)" hint={res?.aliquotas ? `Padrão da tabela: ${res.aliquotas.padraoCbs}%` : 'Ex.: locação de imóveis = 70%'}>
              <input className={inputCls} value={redCbs} onChange={e => setRedCbs(e.target.value)} placeholder={res?.aliquotas ? String(res.aliquotas.padraoCbs) : 'padrão'}/>
            </Campo>
          </div>
          {res?.aliquotas && (
            <p className="text-[11px] text-slate-500 -mt-2">
              Alíquotas efetivas usadas: CBS {String(res.aliquotas.cbsEfetiva).replace('.', ',')}% · IBS {String(res.aliquotas.ibsEfetiva).replace('.', ',')}%
              {!res.aliquotas.naTabela && ' — cClassTrib sem redução na tabela'}
            </p>
          )}

          <details className="text-xs">
            <summary className="cursor-pointer text-slate-500 font-semibold">Retenções do tomador (opcional — PIS/Cofins não existem em 2027)</summary>
            <div className="grid grid-cols-3 gap-3 mt-2">
              <Campo label="IRRF (%)"><input className={inputCls} value={pIRRF} onChange={e => setPIRRF(e.target.value)}/></Campo>
              <Campo label="CSLL (%)"><input className={inputCls} value={pCSLL} onChange={e => setPCSLL(e.target.value)}/></Campo>
              <Campo label="INSS (%)"><input className={inputCls} value={pINSS} onChange={e => setPINSS(e.target.value)}/></Campo>
            </div>
          </details>

          {erro && <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl px-3 py-2">{erro}</div>}

          {R && (
            <div className="border border-amber-200 bg-amber-50/50 rounded-xl overflow-hidden text-sm">
              <div className="divide-y divide-amber-100">
                {[
                  ['Valor do serviço na nota (vServ)', R.valorServico],
                  ['ISS', R.iss],
                  ['Base IBS/CBS (serviço − ISS)', R.baseIbsCbs],
                  ['CBS', R.cbs],
                  ['IBS estadual', R.ibsUf],
                  ['IBS municipal', R.ibsMun],
                  ['Total IBS/CBS', R.totalIbsCbs],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between px-4 py-1.5">
                    <span className="text-slate-500">{k}</span><span className="font-medium text-slate-700">{brl(v)}</span>
                  </div>
                ))}
                {R.retencoes > 0 && (
                  <div className="flex justify-between px-4 py-1.5">
                    <span className="text-slate-500">Retenções</span><span className="font-medium text-slate-700">− {brl(R.retencoes)}</span>
                  </div>
                )}
                <div className="flex justify-between px-4 py-2.5 bg-amber-100">
                  <span className="font-semibold text-amber-900">Mensalidade total (serviço + IBS/CBS)</span>
                  <span className="font-bold text-amber-900">{brl(R.totalCobrar)}</span>
                </div>
              </div>
              {res.avisoTotal && <p className="text-[11px] text-amber-700 px-4 py-2">{res.avisoTotal}</p>}
            </div>
          )}

          <div className="flex gap-2">
            <button onClick={onClose} className="flex-1 border border-slate-200 text-slate-600 py-2.5 rounded-xl text-sm font-semibold hover:bg-slate-50">Fechar</button>
            <button onClick={gerar} disabled={loading}
              className="flex-1 bg-amber-500 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-amber-600 disabled:opacity-60">
              {loading ? 'Gerando…' : res ? 'Recalcular' : 'Gerar simulação'}
            </button>
          </div>
          {pdfUrl && (
            <div className="flex gap-2">
              <a href={pdfUrl} target="_blank" rel="noreferrer"
                className="flex-1 text-center bg-slate-800 text-white py-2.5 rounded-xl text-sm font-semibold hover:bg-slate-900">Abrir PDF</a>
              <a href={pdfUrl} download={`simulacao_nfse_2027_${(c.tenant || 'cliente').replace(/[^\w]+/g, '_')}.pdf`}
                className="flex-1 text-center border border-slate-300 text-slate-700 py-2.5 rounded-xl text-sm font-semibold hover:bg-slate-50">Baixar PDF</a>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
