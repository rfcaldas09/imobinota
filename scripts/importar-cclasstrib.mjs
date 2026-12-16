#!/usr/bin/env node
// Atualiza src/lib/cclasstrib-reducao.json a partir da exportação OFICIAL da tabela de
// Classificação Tributária (Portal da Conformidade Fácil / SVRS → botões "CSV" ou "JSON").
//
//   node scripts/importar-cclasstrib.mjs <arquivo.json|arquivo.csv> [--versao "IT 2025.002 v1.7x"] [--dry]
//
// O leiaute exato da exportação pode mudar; o script procura as colunas por nome (insensível a
// acento/caixa): código (cClassTrib/Código), CST, descrição, redução IBS (pRedIBS/"Red. IBS"),
// redução CBS (pRedCBS/"Red. CBS") e documentos (procura "NFS-e"). Sempre rode com --dry primeiro e
// confira o resumo (total de códigos, quantos têm redução, 200027 = 70/70).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const arq = args.find(a => !a.startsWith('--'))
const dry = args.includes('--dry')
const vi = args.indexOf('--versao')
const versao = vi >= 0 ? args[vi + 1] : `Importação oficial ${new Date().toISOString().slice(0, 10)}`
if (!arq) { console.error('Uso: node scripts/importar-cclasstrib.mjs <arquivo.json|csv> [--versao "..."] [--dry]'); process.exit(1) }

const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const txt = fs.readFileSync(arq, 'utf8').replace(/^﻿/, '')

function parseCsv(t) {
  const sep = (t.split('\n')[0].match(/;/g) || []).length >= (t.split('\n')[0].match(/,/g) || []).length ? ';' : ','
  const rows = []; let cur = [], cell = '', q = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (q) { if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false; else cell += ch }
    else if (ch === '"') q = true
    else if (ch === sep) { cur.push(cell); cell = '' }
    else if (ch === '\n') { cur.push(cell.replace(/\r$/, '')); rows.push(cur); cur = []; cell = '' }
    else cell += ch
  }
  if (cell || cur.length) { cur.push(cell); rows.push(cur) }
  const [h, ...r] = rows
  return r.filter(x => x.some(Boolean)).map(x => Object.fromEntries(h.map((k, i) => [k, x[i] ?? ''])))
}

let registros
if (arq.toLowerCase().endsWith('.json')) {
  const j = JSON.parse(txt)
  registros = Array.isArray(j) ? j : (j.dados || j.data || j.itens || j.classificacoes || Object.values(j).find(Array.isArray) || [])
} else registros = parseCsv(txt)

const pick = (r, ...cands) => {
  const map = Object.fromEntries(Object.keys(r).map(k => [norm(k), k]))
  for (const c of cands) { const k = map[norm(c)]; if (k !== undefined && r[k] !== '' && r[k] != null) return r[k] }
  // casamento parcial
  for (const c of cands) { const k = Object.keys(map).find(n => n.includes(norm(c))); if (k) return r[map[k]] }
  return ''
}
const pct = v => { const n = parseFloat(String(v).replace('%', '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }

const codigos = {}
for (const r of registros) {
  const cod = String(pick(r, 'cClassTrib', 'Código de Classificação Tributária', 'Código')).replace(/\D/g, '').padStart(6, '0')
  if (!/^\d{6}$/.test(cod)) continue
  const docs = JSON.stringify(r)
  codigos[cod] = {
    cst: String(pick(r, 'CST', 'Código de Situação Tributária')).replace(/\D/g, '').padStart(3, '0'),
    d: String(pick(r, 'Descrição', 'Descricao', 'Descrição do Código de Classificação Tributária', 'Nome')).trim(),
    ri: pct(pick(r, 'pRedIBS', 'Red. IBS', 'Redução IBS', 'Reducao IBS')),
    rc: pct(pick(r, 'pRedCBS', 'Red. CBS', 'Redução CBS', 'Reducao CBS')),
    nfse: /nfs-?e(?![\s-]?via)/i.test(docs),
  }
}

const total = Object.keys(codigos).length
const comRed = Object.values(codigos).filter(x => x.ri || x.rc).length
console.log(`Códigos lidos: ${total} | com redução: ${comRed} | 200027:`, codigos['200027'] || 'AUSENTE')
if (!total) { console.error('Nenhum código reconhecido — confira as colunas do arquivo.'); process.exit(2) }
if (dry) { console.log('(--dry) nada gravado.'); process.exit(0) }

const out = {
  versao,
  fonte: `Exportação oficial da Tabela de Classificação Tributária IBS/CBS (Portal da Conformidade Fácil / SVRS), arquivo ${path.basename(arq)}`,
  geradoEm: new Date().toISOString().slice(0, 10),
  observacao: 'Código ausente desta tabela = sem redução. ri = % redução IBS; rc = % redução CBS.',
  codigos: Object.fromEntries(Object.entries(codigos).sort(([a], [b]) => a.localeCompare(b))),
}
const dest = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/lib/cclasstrib-reducao.json')
fs.writeFileSync(dest, JSON.stringify(out, null, 1))
console.log('Gravado:', dest)
