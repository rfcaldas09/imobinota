// OnboardingWizard.jsx — wizard de primeiro acesso + banner de alerta
import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { MUNICIPIOS_SUL, MUNICIPIOS_SUL_ORDENADOS, ISS_IBGE } from '../lib/municipios'
import { LC116 } from '../lib/lc116'

// Lista LC 116/2003: fonte única em src/lib/lc116.js (cópia própria anterior tinha códigos errados)

const PIX_TYPES = [
  { value: 'cpf',       label: 'CPF'       },
  { value: 'cnpj',      label: 'CNPJ'      },
  { value: 'email',     label: 'E-mail'    },
  { value: 'telefone',  label: 'Telefone'  },
  { value: 'aleatoria', label: 'Aleatória' },
]

const digits      = v => v.replace(/\D/g, '')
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
const maskPhone = raw => {
  const d = raw.replace(/\D/g, '').slice(0, 11)
  if (d.length === 0) return ''
  if (d.length <= 2)  return `(${d}`
  if (d.length <= 6)  return `(${d.slice(0,2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`
  return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`
}

const maskAliquota = raw => {
  const c = raw.replace(/[^\d,]/g, '').replace(/,+/g, ',')
  const [int, dec] = c.split(',')
  if (dec !== undefined) return `${(int||'').slice(0,3)},${dec.slice(0,2)}`
  return (int||'').slice(0,3)
}

// ─────────────────────────────────────────────────────────────────────────────
// Texto integral dos Termos de Uso (versão 1.0)
// ─────────────────────────────────────────────────────────────────────────────
export const TERMOS_VERSAO = '1.0'
export const TERMOS_TEXTO = `TERMO DE ACEITE DE USO E RESPONSABILIDADE

Ao realizar seu cadastro e utilizar o sistema de emissão de documentos fiscais eletrônicos disponibilizado pela Techlinker, o USUÁRIO declara que leu, compreendeu e concorda integralmente com os termos abaixo.

1. OBJETO
O presente Termo estabelece as condições de utilização da plataforma de emissão de documentos fiscais eletrônicos disponibilizada pela Techlinker.
A plataforma constitui ferramenta tecnológica destinada à geração, transmissão e gerenciamento de documentos fiscais eletrônicos, não se caracterizando como serviço de consultoria contábil, fiscal, tributária ou jurídica.

2. RESPONSABILIDADE PELAS INFORMAÇÕES
O USUÁRIO declara ser o único responsável pelo cadastramento, atualização e manutenção de todas as informações utilizadas para emissão dos documentos fiscais, incluindo, mas não se limitando a:
• Dados cadastrais da empresa;
• Regime tributário;
• Certificado Digital;
• Produtos e serviços;
• NCM;
• CFOP;
• CST, CSOSN e demais códigos tributários;
• Alíquotas de impostos;
• Clientes e fornecedores;
• Demais informações exigidas pela legislação vigente.
O USUÁRIO declara que todas as informações fornecidas são verdadeiras, completas e atualizadas.

3. RESPONSABILIDADE FISCAL
O USUÁRIO reconhece que é o único responsável pela correta classificação fiscal, tributária e contábil das operações realizadas por meio da plataforma.
A Techlinker não realiza validação da tributação aplicada, classificação fiscal, enquadramento tributário, benefícios fiscais, cálculo de impostos ou qualquer conferência das informações inseridas pelo USUÁRIO.
A emissão dos documentos fiscais ocorrerá com base exclusivamente nas informações cadastradas pelo próprio USUÁRIO.

4. RESPONSABILIDADE POR MULTAS E PENALIDADES
O USUÁRIO assume integral responsabilidade por quaisquer multas, autuações, penalidades, encargos, perdas ou danos decorrentes de:
• Informações incorretas ou incompletas;
• Dados desatualizados;
• Erros de cadastramento;
• Utilização inadequada da plataforma;
• Descumprimento da legislação fiscal, tributária ou contábil.
A Techlinker não responderá por prejuízos ocasionados por informações fornecidas pelo próprio USUÁRIO.

5. DISPONIBILIDADE DA PLATAFORMA
A Techlinker compromete-se a disponibilizar a plataforma para emissão dos documentos fiscais, observadas eventuais indisponibilidades decorrentes de:
• Manutenções programadas;
• Atualizações do sistema;
• Falhas de comunicação;
• Indisponibilidade dos serviços da Secretaria da Fazenda (SEFAZ);
• Problemas de internet ou infraestrutura de terceiros;
• Eventos de caso fortuito ou força maior.

6. ATUALIZAÇÕES LEGAIS
A Techlinker poderá realizar atualizações na plataforma para atender alterações técnicas e legais relacionadas aos documentos fiscais eletrônicos.
Todavia, permanece sendo responsabilidade do USUÁRIO manter corretamente configuradas as informações fiscais, tributárias e cadastrais de sua empresa.

7. PROTEÇÃO DO CERTIFICADO DIGITAL
Quando utilizado certificado digital para emissão dos documentos fiscais, o USUÁRIO declara ser responsável por sua guarda, validade, renovação e utilização, comprometendo-se a impedir o acesso de terceiros não autorizados.

8. ACEITE ELETRÔNICO
O USUÁRIO declara que a manifestação de concordância realizada eletronicamente, por meio da seleção da opção "Li e concordo com o Termo de Aceite de Uso e Responsabilidade", possui validade jurídica e produz os mesmos efeitos de uma assinatura manuscrita, nos termos da legislação brasileira aplicável.

9. DISPOSIÇÕES GERAIS
Ao aceitar este Termo, o USUÁRIO declara estar ciente de que:
• a Techlinker fornece exclusivamente a plataforma tecnológica para emissão de documentos fiscais eletrônicos;
• a responsabilidade pelas informações transmitidas à SEFAZ é exclusivamente do emitente;
• recomenda-se que todas as configurações tributárias sejam definidas ou revisadas pelo contador responsável pela empresa antes da emissão dos documentos fiscais.

O uso da plataforma implica a concordância integral com todas as disposições deste Termo.`

// ─────────────────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────────────────
export function useOnboarding() {
  const { user } = useAuth()
  const [state, setState] = useState({ loading: true, wizardOpen: false, certSet: false, termsOnly: false })

  const check = useCallback(async () => {
    if (!user) { setState({ loading: false, wizardOpen: false, certSet: false, termsOnly: false }); return }
    const { data } = await supabase
      .from('profiles')
      .select('nfse_cert_path, company_name, cnpj, onboarding_done, termos_aceite_at')
      .eq('id', user.id)
      .maybeSingle()
    const certSet          = !!data?.nfse_cert_path
    const profileComplete  = !!(data?.company_name && data?.cnpj)
    const dismissed        = !!data?.onboarding_done
    const termsAccepted    = !!data?.termos_aceite_at
    // Se perfil já está preenchido, marca como concluído automaticamente
    if (profileComplete && !dismissed) {
      await supabase.from('profiles').update({ onboarding_done: true }).eq('id', user.id)
    }
    const needsOnboarding = !dismissed && !profileComplete
    // Wizard só abre para usuários não-dismissed. Usuários com onboarding_done=true
    // (inclusive os que foram auto-dismissed acima) nunca veem o modal novamente.
    const wizardOpen      = !dismissed && (!profileComplete || !termsAccepted)
    // termsOnly: usuário ainda não completou o cadastro mas precisa aceitar os termos
    const termsOnly       = !needsOnboarding && !termsAccepted && !dismissed
    setState({ loading: false, wizardOpen, certSet, termsOnly })
  }, [user])

  useEffect(() => { check() }, [check])

  const openWizard  = () => setState(s => ({ ...s, wizardOpen: true }))
  const closeWizard = async () => {
    if (user) await supabase.from('profiles').update({ onboarding_done: true }).eq('id', user.id)
    setState(s => ({ ...s, wizardOpen: false }))
  }

  return { ...state, openWizard, closeWizard }
}

// ─────────────────────────────────────────────────────────────────────────────
// Banner compacto
// ─────────────────────────────────────────────────────────────────────────────
export function OnboardingBanner() {
  const navigate = useNavigate()
  return (
    <div className="bg-amber-50 border border-amber-300 border-l-4 border-l-amber-500 rounded-2xl px-5 py-4 flex items-center gap-4 mb-5">
      <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-xl shrink-0">⚠️</div>
      <div className="flex-1 min-w-0">
        <p className="font-bold text-amber-900 text-sm">Certificado Digital A1 não configurado</p>
        <p className="text-xs text-amber-700 mt-0.5 leading-relaxed">
          Faça o upload do seu certificado .pfx em <strong>Configurações → Empresa</strong> para habilitar a emissão de NFS-e.
        </p>
      </div>
      <button onClick={() => navigate('/config')}
        className="shrink-0 bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors whitespace-nowrap shadow-sm">
        Ir para Configurações →
      </button>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Passo — Termos de Uso
// ─────────────────────────────────────────────────────────────────────────────
function StepTermos({ checked, setChecked }) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-black text-slate-900">Termos de Uso 📋</h2>
        <p className="text-slate-500 mt-2 text-sm leading-relaxed">
          Leia com atenção e aceite os termos para continuar usando a plataforma.
        </p>
      </div>

      {/* Caixa de texto com scroll */}
      <div className="border-2 border-slate-200 rounded-2xl bg-slate-50 overflow-hidden">
        <div className="overflow-y-auto max-h-72 p-4 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap font-mono">
          {TERMOS_TEXTO}
        </div>
      </div>

      {/* Checkbox de aceite */}
      <label className={`flex items-start gap-3 cursor-pointer p-3 rounded-xl border-2 transition-all ${
        checked ? 'border-indigo-400 bg-indigo-50' : 'border-slate-200 bg-white hover:border-slate-300'
      }`}>
        <div className="relative mt-0.5 shrink-0">
          <input
            type="checkbox"
            checked={checked}
            onChange={e => setChecked(e.target.checked)}
            className="sr-only"
          />
          <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${
            checked ? 'bg-indigo-600 border-indigo-600' : 'border-slate-300 bg-white'
          }`}>
            {checked && (
              <svg className="w-3 h-3 text-white" viewBox="0 0 12 12" fill="none">
                <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            )}
          </div>
        </div>
        <span className={`text-sm font-medium leading-snug ${checked ? 'text-indigo-800' : 'text-slate-600'}`}>
          Li e aceito os <strong>Termos de Aceite de Uso e Responsabilidade</strong> da plataforma NotaFacil, declarando que compreendo e concordo integralmente com todas as suas disposições.
        </span>
      </label>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Passo 0 — Boas-vindas
// ─────────────────────────────────────────────────────────────────────────────
function StepWelcome() {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-black text-slate-900">Bem-vindo ao NotaFacil! 🎉</h2>
        <p className="text-slate-500 mt-2 leading-relaxed">
          Vamos configurar o essencial para que você possa <strong className="text-slate-700">emitir NFS-e e enviar cobranças automaticamente</strong> para seus clientes. Leva menos de 3 minutos.
        </p>
      </div>
      <div className="bg-slate-50 rounded-2xl p-4 space-y-4">
        {[
          { icon:'🧾', title:'NFS-e emitida automaticamente', desc:'A nota fiscal é gerada e enviada ao cliente no momento do pagamento, sem nenhuma ação manual. Direto no portal da prefeitura.' },
          { icon:'💸', title:'Cobrança via PIX com baixa automática', desc:'O QR Code é gerado e enviado por e-mail. Quando o cliente paga, a baixa é registrada automaticamente.' },
          { icon:'📊', title:'Gestão centralizada', desc:'Contratos, clientes, cobranças e notas em um único painel. Fim das planilhas e dos processos manuais.' },
        ].map(({ icon, title, desc }) => (
          <div key={title} className="flex items-start gap-3">
            <div className="w-9 h-9 bg-white rounded-xl border border-slate-200 flex items-center justify-center text-lg shrink-0 shadow-sm">{icon}</div>
            <div>
              <p className="font-semibold text-slate-800 text-sm">{title}</p>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{desc}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Passo 1 — Dados da empresa
// ─────────────────────────────────────────────────────────────────────────────
function StepEmpresa({ company, setCompany, cnpj, setCnpj, inscMun, setInscMun, telefone, setTelefone, email, setEmail }) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-black text-slate-900">Dados da sua empresa 🏢</h2>
        <p className="text-slate-500 mt-2 leading-relaxed">
          Identificamos seu prestador de serviços para emitir as NFS-e corretamente. Esses dados aparecem nas notas fiscais enviadas aos seus clientes.
        </p>
      </div>
      <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3 flex items-start gap-3">
        <span className="text-lg leading-none mt-0.5">🧾</span>
        <p className="text-sm text-indigo-800">
          <strong>Por que precisamos?</strong> A prefeitura exige CNPJ, razão social e inscrição municipal para aceitar a emissão de NFS-e via API.
        </p>
      </div>
      <div className="space-y-3">
        <div>
          <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">Nome / Razão social *</label>
          <input type="text" value={company} onChange={e => setCompany(e.target.value)}
            placeholder="Sua Empresa Ltda"
            className="w-full px-4 py-2.5 border-2 border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-400 bg-white"/>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">CNPJ / CPF *</label>
            <input type="text" value={cnpj} onChange={e => setCnpj(maskCpfCnpj(e.target.value))}
              placeholder="00.000.000/0001-00"
              className="w-full px-4 py-2.5 border-2 border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-400 bg-white"/>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">
                Inscrição municipal *
                <span className="ml-1 normal-case font-normal text-slate-400" title="Obrigatória para emissão de NFS-e. Consta no alvará ou junto à prefeitura do seu município.">ⓘ</span>
              </label>
            <input type="text" value={inscMun} onChange={e => setInscMun(e.target.value.replace(/[^0-9a-zA-Z\-\/\.]/g, '').slice(0, 20))}
              placeholder="Ex: 94389348"
              className="w-full px-4 py-2.5 border-2 border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-400 bg-white"/>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">Telefone</label>
            <input type="tel" value={telefone} onChange={e => setTelefone(maskPhone(e.target.value))}
              placeholder="(47) 99999-0000"
              className="w-full px-4 py-2.5 border-2 border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-400 bg-white"/>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">E-mail de contato</label>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)}
              placeholder="contato@empresa.com.br"
              className="w-full px-4 py-2.5 border-2 border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-400 bg-white"/>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Passo 2 — Configuração Fiscal / NFS-e
// ─────────────────────────────────────────────────────────────────────────────
function StepFiscal({ ibge, setIbge, ibgeNome, setIbgeNome, codServico, setCodServico, aliquota, setAliquota, issAutoFilled, setIssAutoFilled }) {
  const [ibgeSearch,  setIbgeSearch]  = useState('')
  // Inicializa o display do serviço a partir do codServico já preenchido (pré-populate)
  const [servSearch,  setServSearch]  = useState(() => {
    if (!codServico) return ''
    const s = LC116.find(s => s.cod === codServico)
    return s ? `${s.cod} — ${s.desc}` : codServico
  })
  const [servOpen,    setServOpen]    = useState(false)

  const filteredMun = MUNICIPIOS_SUL_ORDENADOS.filter(m =>
    m.nome.toLowerCase().includes(ibgeSearch.toLowerCase())
  )
  const filteredServ = LC116.filter(s =>
    s.cod.includes(servSearch) ||
    s.desc.toLowerCase().includes(servSearch.toLowerCase())
  )

  const selectMunicipio = m => {
    setIbge(m.ibge)
    setIbgeNome(m.nome.split(' —')[0])
    setIbgeSearch('')
    const iss = ISS_IBGE[m.ibge]
    if (iss) { setAliquota(iss); setIssAutoFilled(true) }
  }

  const selectServico = s => {
    setCodServico(s.cod)
    setServSearch(s.cod + ' — ' + s.desc)
    setServOpen(false)
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-black text-slate-900">Configuração Fiscal — NFS-e 📄</h2>
        <p className="text-slate-500 mt-2 leading-relaxed">
          Esses dados são exigidos pela prefeitura para emitir notas fiscais via API. São específicos do seu município e tipo de serviço.
        </p>
      </div>
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-start gap-3">
        <span className="text-lg leading-none mt-0.5">✅</span>
        <p className="text-sm text-emerald-800">
          <strong>Benefício:</strong> Com esses dados configurados, sua NFS-e é emitida e enviada ao cliente <strong>automaticamente</strong> assim que o pagamento é confirmado.
        </p>
      </div>
      <div className="space-y-3">

        {/* Município */}
        <div>
          <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">Município *</label>
          {ibge ? (
            <div className="flex items-center gap-2">
              <div className="flex-1 px-4 py-2.5 border-2 border-emerald-400 bg-emerald-50 rounded-xl text-sm text-emerald-800 font-medium">
                {ibgeNome} <span className="text-xs text-emerald-600 font-normal">(IBGE: {ibge})</span>
              </div>
              <button onClick={() => { setIbge(''); setIbgeNome(''); setIssAutoFilled(false) }}
                className="text-slate-400 hover:text-red-500 p-2 rounded-lg hover:bg-red-50 transition-colors text-xs">
                Trocar
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <input
                type="text" value={ibgeSearch}
                onChange={e => setIbgeSearch(e.target.value)}
                placeholder="Digite o nome do município…"
                className="w-full px-4 py-2.5 border-2 border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-400 bg-white"
              />
              {ibgeSearch.length > 1 && (
                <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden max-h-40 overflow-y-auto">
                  {filteredMun.length === 0 ? (
                    <p className="text-xs text-slate-400 px-4 py-3">Município não encontrado — insira o código IBGE manualmente abaixo</p>
                  ) : (
                    filteredMun.map(m => (
                      <button key={m.ibge} onClick={() => selectMunicipio(m)}
                        className="w-full text-left px-4 py-2.5 text-sm hover:bg-indigo-50 hover:text-indigo-700 border-b border-slate-50 last:border-0 transition-colors">
                        {m.nome} <span className="text-xs text-slate-400">({m.ibge})</span>
                      </button>
                    ))
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <input type="text" value={ibge} onChange={e => setIbge(e.target.value)}
                  placeholder="Código IBGE (ex: 4202008)"
                  className="px-3 py-2 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-indigo-400 bg-white"/>
                <input type="text" value={ibgeNome} onChange={e => setIbgeNome(e.target.value)}
                  placeholder="Nome do município"
                  className="px-3 py-2 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-indigo-400 bg-white"/>
              </div>
              <p className="text-xs text-slate-400">
                Código IBGE disponível em{' '}
                <a href="https://www.ibge.gov.br/cidades-e-estados" target="_blank" rel="noreferrer"
                  className="text-indigo-600 underline">ibge.gov.br/cidades-e-estados</a>
              </p>
            </div>
          )}
        </div>

        {/* Código de serviço LC 116 — dropdown buscável */}
        <div>
          <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">
            Código do serviço — LC 116/2003
          </label>
          <div className="relative">
            <input
              type="text"
              value={servSearch}
              onChange={e => { setServSearch(e.target.value); setServOpen(true); if (!e.target.value) setCodServico('') }}
              onFocus={() => setServOpen(true)}
              placeholder="Digite para buscar por código ou descrição…"
              className="w-full px-4 py-2.5 border-2 border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-400 bg-white pr-8"
            />
            {codServico && (
              <button onClick={() => { setCodServico(''); setServSearch(''); setServOpen(false) }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-300 hover:text-slate-500 text-xs">✕</button>
            )}
            {servOpen && servSearch.length > 0 && (
              <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg max-h-52 overflow-y-auto">
                {filteredServ.length === 0 ? (
                  <p className="text-xs text-slate-400 px-4 py-3">Nenhum código encontrado para "{servSearch}"</p>
                ) : (
                  filteredServ.map(s => (
                    <button key={s.cod} onClick={() => selectServico(s)}
                      className="w-full text-left px-4 py-2.5 text-sm hover:bg-indigo-50 border-b border-slate-50 last:border-0 transition-colors">
                      <span className="font-mono text-indigo-700 font-bold text-xs">{s.cod}</span>
                      {' — '}
                      <span className="text-slate-700">{s.desc}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Código da atividade econômica conforme Lei Complementar 116/2003. Ex: "1.01" para desenvolvimento de sistemas.
          </p>
        </div>

        {/* Alíquota ISS */}
        <div>
          <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">
            Alíquota ISS (%)
            {issAutoFilled && <span className="ml-2 text-emerald-600 font-normal normal-case">✓ preenchida automaticamente</span>}
          </label>
          <input type="text" value={aliquota}
            onChange={e => { setAliquota(maskAliquota(e.target.value)); setIssAutoFilled(false) }}
            placeholder="Ex: 2,00"
            className={`w-full px-4 py-2.5 border-2 rounded-xl text-sm focus:outline-none bg-white ${
              issAutoFilled ? 'border-emerald-400 bg-emerald-50' : 'border-slate-200 focus:border-indigo-400'
            }`}
          />
          <p className="text-xs text-slate-400 mt-1">
            {issAutoFilled
              ? 'Valor sugerido para o município selecionado — confirme com a prefeitura ou seu contador antes de usar.'
              : 'Definida pela prefeitura do seu município (entre 2% e 5%).'}
          </p>
        </div>

      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Passo 3 — PIX
// ─────────────────────────────────────────────────────────────────────────────
function StepPix({ pixType, setPixType, pixKey, setPixKey }) {
  const placeholder = {
    cpf:       '000.000.000-00',
    cnpj:      '00.000.000/0001-00',
    email:     'financeiro@empresa.com.br',
    telefone:  '+55 (47) 99999-8888',
    aleatoria: 'Cole a chave aleatória gerada pelo seu banco',
  }[pixType]

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-black text-slate-900">Chave PIX para recebimento 💸</h2>
        <p className="text-slate-500 mt-2 leading-relaxed">
          Configure onde o valor vai cair quando o cliente efetuar o pagamento.
        </p>
      </div>
      <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex items-start gap-3">
        <span className="text-lg leading-none mt-0.5">💡</span>
        <p className="text-sm text-blue-800">
          <strong>Opcional agora.</strong> Você pode configurar depois em <strong>Configurações → Integrações</strong>. Mas com a chave PIX ativa, as cobranças são quitadas automaticamente assim que o cliente paga.
        </p>
      </div>
      <div>
        <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-2">Tipo de chave</label>
        <div className="grid grid-cols-5 gap-1.5 mb-4">
          {PIX_TYPES.map(t => (
            <button key={t.value} onClick={() => setPixType(t.value)}
              className={`py-2.5 rounded-xl text-xs font-semibold border-2 transition-all ${
                pixType === t.value
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 text-slate-500 hover:border-slate-300 bg-white'
              }`}>
              {t.label}
            </button>
          ))}
        </div>
        <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">Chave PIX</label>
        <input type="text" value={pixKey} onChange={e => setPixKey(e.target.value)}
          placeholder={placeholder}
          className="w-full px-4 py-3 border-2 border-slate-200 rounded-xl text-sm focus:outline-none focus:border-indigo-400 bg-white"
        />
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Passo 4 — Tudo pronto
// ─────────────────────────────────────────────────────────────────────────────
function StepDone({ onNavigate }) {
  return (
    <div className="space-y-5">
      <div className="text-center">
        <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center text-4xl mx-auto mb-4">✅</div>
        <h2 className="text-2xl font-black text-slate-900">Dados básicos salvos!</h2>
        <p className="text-slate-500 mt-2 leading-relaxed">
          Agora complete os dois passos abaixo em <strong>Configurações</strong> para ativar a emissão automática de NFS-e.
        </p>
      </div>
      <div className="space-y-3">
        <p className="text-xs font-bold text-slate-400 uppercase tracking-wide">Próximos passos obrigatórios para NFS-e</p>
        <button onClick={() => onNavigate('/config')}
          className="w-full flex items-center gap-4 bg-indigo-50 border-2 border-indigo-200 rounded-2xl px-4 py-4 hover:border-indigo-400 transition-all group text-left">
          <div className="w-10 h-10 bg-indigo-100 rounded-xl flex items-center justify-center text-xl shrink-0 group-hover:bg-indigo-200 transition-colors">🔐</div>
          <div className="flex-1">
            <p className="font-bold text-indigo-900 text-sm">Upload do certificado digital A1</p>
            <p className="text-xs text-indigo-600 mt-0.5">Necessário para assinar as NFS-e junto à prefeitura. Vá em Configurações → Fiscal / NFS-e.</p>
          </div>
          <span className="text-indigo-400 text-lg group-hover:translate-x-1 transition-transform">→</span>
        </button>
        <button onClick={() => onNavigate('/config')}
          className="w-full flex items-center gap-4 bg-slate-50 border-2 border-slate-200 rounded-2xl px-4 py-4 hover:border-indigo-300 transition-all group text-left">
          <div className="w-10 h-10 bg-slate-100 rounded-xl flex items-center justify-center text-xl shrink-0 group-hover:bg-slate-200 transition-colors">✉️</div>
          <div className="flex-1">
            <p className="font-bold text-slate-800 text-sm">Personalizar template do e-mail</p>
            <p className="text-xs text-slate-500 mt-0.5">Configure o e-mail enviado ao cliente com o boleto e a NFS-e. Vá em Configurações → Template.</p>
          </div>
          <span className="text-slate-400 text-lg group-hover:translate-x-1 transition-transform">→</span>
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 pt-1">
        {[
          { icon:'👤', title:'Adicionar clientes',  desc:'Cadastre seus clientes',           path:'/inquilinos' },
          { icon:'🏠', title:'Criar contratos',     desc:'Cadastre contratos de serviço',    path:'/contratos'  },
        ].map(({ icon, title, desc, path }) => (
          <button key={title} onClick={() => onNavigate(path)}
            className="bg-white border border-slate-100 rounded-2xl p-4 hover:border-indigo-200 hover:shadow-sm transition-all text-left">
            <div className="text-2xl mb-2">{icon}</div>
            <p className="font-bold text-slate-800 text-sm">{title}</p>
            <p className="text-xs text-slate-500 mt-0.5">{desc}</p>
          </button>
        ))}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Wizard principal
// ─────────────────────────────────────────────────────────────────────────────
const STEPS = [
  { id: 'welcome'                                    },
  { id: 'termos',  label: 'Termos',   skippable: false },
  { id: 'empresa', label: 'Empresa',  skippable: false },
  { id: 'fiscal',  label: 'Fiscal',   skippable: true  },
  { id: 'done'                                       },
]
const CONTENT_STEPS = STEPS.filter(s => s.id !== 'welcome' && s.id !== 'done')

// termsOnly = true quando o usuário já concluiu o onboarding mas ainda não aceitou os termos
export default function OnboardingWizard({ onComplete, termsOnly = false }) {
  const { user }    = useAuth()
  const navigate    = useNavigate()
  // Se termsOnly, começa direto no step de termos (índice 1), pulando welcome
  const [step,    setStep]    = useState(termsOnly ? 1 : 0)
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState('')

  // Termos
  const [termsChecked, setTermsChecked] = useState(false)

  // Dados empresa
  const [company,  setCompany]  = useState('')
  const [cnpj,     setCnpj]     = useState('')
  const [inscMun,  setInscMun]  = useState('')
  const [telefone, setTelefone] = useState('')
  const [emailCon, setEmailCon] = useState('')

  // Dados fiscal
  const [ibge,          setIbge]          = useState('')
  const [ibgeNome,      setIbgeNome]      = useState('')
  const [codServico,    setCodServico]    = useState('')
  const [aliquota,      setAliquota]      = useState('')
  const [issAutoFilled, setIssAutoFilled] = useState(false)

  // ── Pré-preenchimento: lê metadata do signup + profile do banco ──────────
  useEffect(() => {
    if (!user) return
    const meta = user.user_metadata || {}

    // Campos disponíveis imediatamente via auth metadata (gravados no signup)
    if (meta.company_name) setCompany(c => c || meta.company_name)
    if (meta.whatsapp)     setTelefone(t => t || meta.whatsapp)
    if (user.email)        setEmailCon(e => e || user.email)

    // Busca profile completo no banco (pode ter dados fiscais, PIX, etc.)
    supabase
      .from('profiles')
      .select('company_name, cnpj, inscricao_municipal, telefone, email_contato, nfse_municipio_ibge, nfse_municipio_nome, nfse_codigo_servico, aliquota_iss, pix_key_recebimento, pix_key_type')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data: p }) => {
        if (!p) return
        if (p.company_name)        setCompany(v => v || p.company_name)
        if (p.cnpj)                setCnpj(v => v || p.cnpj)
        if (p.inscricao_municipal) setInscMun(v => v || p.inscricao_municipal)
        if (p.telefone)            setTelefone(v => v || p.telefone)
        if (p.email_contato)       setEmailCon(v => v || p.email_contato)
        if (p.nfse_municipio_ibge) setIbge(v => v || p.nfse_municipio_ibge)
        if (p.nfse_municipio_nome) setIbgeNome(v => v || p.nfse_municipio_nome)
        if (p.nfse_codigo_servico) setCodServico(v => v || p.nfse_codigo_servico)
        if (p.aliquota_iss != null) setAliquota(v => v || String(p.aliquota_iss).replace('.', ','))
      })
  }, [user]) // eslint-disable-line react-hooks/exhaustive-deps

  const current = STEPS[step]
  const isDone  = current.id === 'done'
  // stepIdx para a barra de progresso (desconsidera welcome e done)
  const stepIdx = CONTENT_STEPS.findIndex(s => s.id === current.id)

  // Botão fechar: bloqueado no step de termos (aceite obrigatório)
  const canClose = current.id !== 'termos'

  const handleNext = async () => {
    setError('')

    if (current.id === 'termos') {
      if (!termsChecked) {
        setError('Você precisa marcar a caixa de aceite para continuar.')
        return
      }
      setSaving(true)
      const { error: e } = await supabase.from('profiles').update({
        termos_aceite_at:    new Date().toISOString(),
        termos_aceite_texto: TERMOS_TEXTO,
        termos_versao:       TERMOS_VERSAO,
      }).eq('id', user.id)
      setSaving(false)
      if (e) { setError('Erro ao registrar aceite: ' + e.message); return }
      // Se o usuário já tinha feito onboarding, apenas fecha
      if (termsOnly) { onComplete?.(); return }
    }

    if (current.id === 'empresa') {
      if (!company.trim()) { setError('Informe o nome da empresa para continuar.'); return }
      if (!cnpj.trim())    { setError('Informe o CNPJ/CPF para continuar.'); return }
      setSaving(true)
      const { error: e } = await supabase.from('profiles').update({
        company_name:        company.trim()  || null,
        cnpj:                cnpj.trim()     || null,
        inscricao_municipal: inscMun.trim()  || null,
        telefone:            telefone.trim() || null,
        email_contato:       emailCon.trim() || null,
      }).eq('id', user.id)
      setSaving(false)
      if (e) { setError('Erro ao salvar: ' + e.message); return }
    }

    if (current.id === 'fiscal' && (ibge || codServico || aliquota)) {
      setSaving(true)
      await supabase.from('profiles').update({
        nfse_municipio_ibge: ibge.trim()       || null,
        nfse_municipio_nome: ibgeNome.trim()   || null,
        nfse_codigo_servico: codServico.trim() || null,
        aliquota_iss: aliquota.replace(',', '.') ? parseFloat(aliquota.replace(',', '.')) || null : null,
      }).eq('id', user.id)
      setSaving(false)
    }

    if (isDone) {
      if (user) await supabase.from('profiles').update({ onboarding_done: true }).eq('id', user.id)
      onComplete?.()
      return
    }

    setStep(s => s + 1)
  }

  // Chamado pelos botões da tela done
  const handleNavigate = async (path) => {
    if (user) await supabase.from('profiles').update({ onboarding_done: true }).eq('id', user.id)
    onComplete?.()
    navigate(path)
  }

  // Fechar/dispensar wizard — grava onboarding_done no Supabase
  const handleClose = async () => {
    if (!canClose) return
    if (user) await supabase.from('profiles').update({ onboarding_done: true }).eq('id', user.id)
    onComplete?.()
  }

  const handleSkip = () => setStep(s => s + 1)

  return (
    <div className="fixed inset-0 z-[200] bg-slate-900/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg my-auto overflow-hidden">

        {/* Botão fechar — oculto no step de termos */}
        <div className="flex justify-end pt-4 pr-4 pb-0 min-h-[2.5rem]">
          {canClose && (
            <button onClick={handleClose}
              title="Fechar"
              className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors text-lg">
              ✕
            </button>
          )}
        </div>

        {step > 0 && !isDone && (
          <div className="h-1.5 bg-slate-100">
            <div className="h-full bg-indigo-500 rounded-r-full transition-all duration-500"
              style={{ width: `${((stepIdx + 1) / CONTENT_STEPS.length) * 100}%` }}/>
          </div>
        )}

        <div className="p-8 pt-4">
          {step > 0 && !isDone && (
            <div className="flex items-center gap-2 mb-5 overflow-x-auto pb-1">
              {CONTENT_STEPS.map((s, i) => (
                <div key={s.id} className="flex items-center gap-2 shrink-0">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                    i < stepIdx   ? 'bg-indigo-600 text-white'
                    : i === stepIdx ? 'bg-indigo-100 text-indigo-700 ring-2 ring-indigo-400'
                    : 'bg-slate-100 text-slate-400'
                  }`}>{i < stepIdx ? '✓' : i + 1}</div>
                  <span className={`text-xs font-medium ${i === stepIdx ? 'text-slate-700' : 'text-slate-400'}`}>{s.label}</span>
                  {i < CONTENT_STEPS.length - 1 && <div className="w-5 h-px bg-slate-200 mx-1"/>}
                </div>
              ))}
            </div>
          )}

          {current.id === 'welcome' && <StepWelcome />}
          {current.id === 'termos'  && (
            <StepTermos checked={termsChecked} setChecked={setTermsChecked} />
          )}
          {current.id === 'empresa' && (
            <StepEmpresa
              company={company} setCompany={setCompany}
              cnpj={cnpj} setCnpj={setCnpj}
              inscMun={inscMun} setInscMun={setInscMun}
              telefone={telefone} setTelefone={setTelefone}
              email={emailCon} setEmail={setEmailCon}
            />
          )}
          {current.id === 'fiscal' && (
            <StepFiscal
              ibge={ibge} setIbge={setIbge}
              ibgeNome={ibgeNome} setIbgeNome={setIbgeNome}
              codServico={codServico} setCodServico={setCodServico}
              aliquota={aliquota} setAliquota={setAliquota}
              issAutoFilled={issAutoFilled} setIssAutoFilled={setIssAutoFilled}
            />
          )}
          {current.id === 'done' && <StepDone onNavigate={handleNavigate} />}

          {error && (
            <div className="mt-4 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="flex gap-3 mt-7">
            {current.skippable && (
              <button onClick={handleSkip}
                className="py-3 px-4 rounded-xl border-2 border-slate-200 text-slate-500 font-semibold hover:bg-slate-50 text-sm transition-colors">
                Pular por agora
              </button>
            )}
            <button
              onClick={handleNext}
              disabled={saving || (current.id === 'termos' && !termsChecked)}
              className="flex-1 py-3 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm transition-colors shadow-md shadow-indigo-200">
              {saving ? (
                <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"/> Salvando…</>
              ) : current.id === 'welcome' ? 'Vamos começar →'
                : current.id === 'termos' ? 'Aceitar e continuar →'
                : isDone ? 'Ir para Configurações →'
                : 'Próximo →'}
            </button>
          </div>

          {current.id === 'termos' && (
            <p className="text-center text-xs text-slate-400 mt-4">
              O aceite é obrigatório para utilizar a plataforma NotaFacil.
            </p>
          )}

          {!isDone && current.id !== 'termos' && (
            <p className="text-center text-xs text-slate-400 mt-4">
              Todas as informações podem ser alteradas em <strong className="text-slate-500">Configurações</strong>.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
