// Tipo de empresa do usuário. Hoje é persistido em profiles.is_contabilidade (boolean):
//   true  → 'contabilidade_imobiliaria'  (libera afiliados, inadimplência, pacote de aluguel etc.)
//   false → 'outros' (padrão)
// Para incluir novos tipos no futuro: adicionar aqui e migrar a coluna para texto (profiles.tipo_empresa).
export const TIPOS_EMPRESA = [
  { value: 'outros',                    label: 'Outros',                      short: 'Outros',          isContabilidade: false },
  { value: 'contabilidade_imobiliaria', label: 'Contabilidade / Imobiliária', short: 'Contab. / Imob.', isContabilidade: true  },
]

export const tipoEmpresaFromContabilidade = (isContabilidade) =>
  isContabilidade ? 'contabilidade_imobiliaria' : 'outros'

export const tipoEmpresaInfo = (value) =>
  TIPOS_EMPRESA.find(t => t.value === value) || TIPOS_EMPRESA[0]
