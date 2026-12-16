'use strict'

// ─────────────────────────────────────────────────────────────────────────────
// IBS/CBS 2027 — cálculo compartilhado (simulador + emissão com "valor do contrato
// já inclui IBS/CBS"). Módulo PURO: não acessa banco, rede nem SEFIN.
//
// IMPORTANTE: o SEFIN calcula IBS/CBS por conta própria a partir do cClassTrib.
// Este módulo só faz a conta de TRÁS PARA FRENTE (mensalidade → vServ) e a
// conferência. Por isso as alíquotas/reduções aqui precisam refletir a tabela
// oficial; se divergirem do SEFIN, a conferência pós-emissão acusa a diferença.
//
// Regras (LC 214/2025, Res. Senado 61/2026, NT SE/CGNFS-e 009 v1.01):
//   • PIS/Cofins extintos em 2027 (não entram em base nem em retenção)
//   • Base IBS/CBS = vServ − descontos − ISS
//   • IBS/CBS "por fora": total cobrado = vServ + CBS + IBS
// ─────────────────────────────────────────────────────────────────────────────

const TABELA = require('../../src/lib/cclasstrib-reducao.json')

// Alíquotas de referência 2027 (CBS 10,4% + IBS 0,1% = 10,5%). Sobrescrevíveis por parâmetro.
const REF_2027 = { cbs: 10.4, ibs: 0.1 }

/** Redução oficial (%) do cClassTrib. Código fora da tabela = sem redução. */
function reducaoPadrao(cClassTrib) {
  const e = TABELA.codigos[String(cClassTrib || '').trim()]
  if (!e) return { encontrado: false, ri: 0, rc: 0, cst: '', desc: '' }
  return { encontrado: true, ri: e.ri || 0, rc: e.rc || 0, cst: e.cst, desc: e.d }
}

const num = (v, def = 0) => {
  if (v === undefined || v === null || String(v).trim() === '') return def
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : def
}
const clampPct = n => Math.min(100, Math.max(0, n))
/** Alíquota efetiva = referência × (1 − redução). 4 casas. */
const efetiva = (ref, red) => Math.round(ref * (1 - clampPct(red) / 100) * 10000) / 10000

// ── Cálculo em centavos inteiros ─────────────────────────────────────────────
const toBps = pct => Math.round((Number(pct) || 0) * 100)        // 10,4% → 1040
const rnd   = x => Math.round(x + 1e-9)

/** aliqCbs/aliqIbs = alíquotas EFETIVAS (já com redução). */
function calcular({ modo, valor, aliqIss, aliqCbs, aliqIbs, pIRRF, pCSLL, pINSS }) {
  const issBps = toBps(aliqIss), cbsBps = toBps(aliqCbs), ibsBps = toBps(aliqIbs)
  const valorC = rnd(Number(valor) * 100)

  const calcDe = (vServC) => {
    const issC = rnd(vServC * issBps / 10000)
    const bcC  = vServC - issC                                   // PIS/Cofins não deduzem em 2027+
    const cbsC = rnd(bcC * cbsBps / 10000)
    // IBS total arredondado uma vez; repartição 50/50 UF/Município (sobra de centavo vai ao município)
    const ibsC    = rnd(bcC * ibsBps / 10000)
    const ibsUfC  = rnd(ibsC / 2)
    const ibsMunC = ibsC - ibsUfC
    return { vServC, issC, bcC, cbsC, ibsUfC, ibsMunC, ibsC }
  }

  let c, avisoTotal = null
  if (modo === 'total') {
    // Encontra vServ tal que vServ + CBS + IBS = total informado (mensalidade)
    const k = 1 + (cbsBps + ibsBps) / 10000 * (1 - issBps / 10000)
    const v0 = rnd(valorC / k)
    let best = null
    for (let v = v0 - 3; v <= v0 + 3; v++) {
      const t = calcDe(v)
      const tot = t.vServC + t.cbsC + t.ibsC
      const diff = Math.abs(tot - valorC)
      if (!best || diff < best.diff) best = { t, tot, diff }
    }
    c = best.t
    if (best.diff !== 0) avisoTotal = `Não há valor de serviço que feche exatamente o total informado; diferença de R$ ${(best.diff / 100).toFixed(2).replace('.', ',')}.`
  } else {
    c = calcDe(valorC)
  }

  const irC   = rnd(c.vServC * toBps(pIRRF) / 10000)
  const csllC = rnd(c.vServC * toBps(pCSLL) / 10000)
  const inssC = rnd(c.vServC * toBps(pINSS) / 10000)
  const retC  = irC + csllC + inssC
  const vLiqC = c.vServC - retC
  const novosC = c.cbsC + c.ibsC
  return {
    ...c, irC, csllC, inssC, retC, vLiqC, novosC,
    totalCobrarC: c.vServC + novosC,           // o que o tomador paga (serviço + IBS/CBS)
    totalNfseC:   vLiqC + novosC,              // total da NFS-e após retenções
    avisoTotal,
  }
}

/**
 * Deriva o vServ a partir da MENSALIDADE TOTAL (valor do boleto).
 * redIbs/redCbs em % (já resolvidos: padrão da tabela ou ajuste do usuário).
 */
function derivarVServ({ mensalidade, aliqIss = 0, refCbs = REF_2027.cbs, refIbs = REF_2027.ibs, redIbs = 0, redCbs = 0 }) {
  const aliqCbs = efetiva(refCbs, redCbs)
  const aliqIbs = efetiva(refIbs, redIbs)
  const r = calcular({ modo: 'total', valor: mensalidade, aliqIss, aliqCbs, aliqIbs })
  return { ...r, aliqCbs, aliqIbs, refCbs, refIbs, redIbs, redCbs, aliqIss }
}

module.exports = { TABELA, REF_2027, reducaoPadrao, efetiva, num, clampPct, calcular, derivarVServ }
