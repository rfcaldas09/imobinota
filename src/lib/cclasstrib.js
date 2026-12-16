// Tabela oficial de Classificação Tributária IBS/CBS (cClassTrib) — percentuais de redução.
// Dados em ./cclasstrib-reducao.json (gerado/atualizado por scripts/importar-cclasstrib.mjs).
// Código fora da tabela = sem redução.
import TABELA from './cclasstrib-reducao.json'

export const CCLASSTRIB_TABELA_VERSAO = TABELA.versao

/** Redução oficial (%) de IBS e CBS do cClassTrib. */
export function reducaoPadrao(cClassTrib) {
  const e = TABELA.codigos[String(cClassTrib || '').trim()]
  if (!e) return { encontrado: false, ri: 0, rc: 0, cst: '', desc: '' }
  return { encontrado: true, ri: e.ri || 0, rc: e.rc || 0, cst: e.cst, desc: e.d }
}

/** Todos os códigos aceitos em NFS-e, para seletores. */
export const CCLASSTRIB_NFSE = Object.entries(TABELA.codigos)
  .filter(([, e]) => e.nfse)
  .map(([cod, e]) => ({ cod, cst: e.cst, desc: e.d, ri: e.ri, rc: e.rc }))

export const fmtPct = n => String(Math.round((Number(n) || 0) * 100) / 100).replace('.', ',')
