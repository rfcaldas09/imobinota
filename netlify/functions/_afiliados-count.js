// Helper compartilhado — cobrança por afiliado
//
// A mensalidade do plano = valor base + (nº de afiliados × R$ 35).
// "Afiliado" = profile com parent_user_id = userId (cadastrado pelo modal "Adicionar Afiliado"
// ou vinculado pelo admin). Não depende mais de contrato nem de A1 cadastrado.

const AFILIADO_PRICE_CENTS = 3500 // R$ 35,00 por afiliado

async function contarAfiliados(supabaseUrl, serviceKey, userId) {
  const res = await fetch(
    `${supabaseUrl}/rest/v1/profiles?parent_user_id=eq.${encodeURIComponent(userId)}&select=id&limit=5000`,
    { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
  )
  if (!res.ok) throw new Error(`Erro ao contar afiliados: ${res.status}`)
  const rows = await res.json()
  return Array.isArray(rows) ? rows.length : 0
}

module.exports = { AFILIADO_PRICE_CENTS, contarAfiliados }
