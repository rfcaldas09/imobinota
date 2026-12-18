# Plano de pendências — Reforma Tributária (IBS/CBS) na NFS-e a partir de 01/01/2027

Criado em 16/12/2026. Registro do que já foi feito, do que falta mudar, **onde** (arquivo) e **por quê**.
Ressalva: o texto oficial da NT SE/CGNFS-e 009 e a liberação em produção do leiaute novo no SEFIN **não foram confirmados**;
os itens 1–3 dependem disso. Datas divergem entre fontes (01/01/2027 para a maioria dos serviços; 01/03/2027 plataformas
digitais e alguns subitens LC 116; confira Atos Conjuntos RFB/CGIBS 4/2026 e 7/2026).

## Já implementado (tudo opt-in / desligado por padrão)

| O quê | Onde | Por quê |
|---|---|---|
| Tabela oficial de reduções por cClassTrib (129 códigos, IBS e CBS separados; 200027 = 70/70; 200025 = IBS 60 / CBS 100) | `src/lib/cclasstrib-reducao.json`, `src/lib/cclasstrib.js`, `netlify/functions/_ibs-cbs-2027.js` | O SEFIN aplica a redução do cClassTrib; nós precisamos do % para derivar vServ e conferir. **Carga inicial veio de espelho (buscadorncm.com.br) — reimportar do portal oficial.** |
| Script de importação | `scripts/importar-cclasstrib.mjs <csv/json oficial> [--dry]` | Atualizar a tabela quando sair versão nova (portal: dfe-portal.svrs.rs.gov.br/Nfe/ClassificacaoTributaria; v1.71 de 30/10/2026) |
| Opção "valor do contrato já inclui IBS/CBS" | Config → Fiscal; `profiles.valor_inclui_ibs_cbs`; migration `supabase/migrations/20261216_ibs_cbs_valor_inclui.sql` | Mensalidade = total (valor do boleto); vServ da DPS é derivado: vServ = mensalidade ÷ (1 + taxa×(1−ISS)) |
| Derivação do vServ + conferência pós-SEFIN | `netlify/functions/nfse-emitir.js` (bloco "Valor do contrato JÁ INCLUI IBS/CBS", `vServNota`, `conferenciaIbsCbs`, `alertaIbsCbs`) | Só competência ≥ 2027-01, regime não Simples, com cst/cclasstrib/cindop. Boleto/PIX/CNAB seguem com a mensalidade (`totalValue`) |
| Redução IBS/CBS por contrato (editável na emissão) | `contratos.reducao_ibs/reducao_cbs`; `src/pages/Contratos.jsx` (DocModal) | Padrão da tabela; ajuste fica no contrato |
| PDF: "VALOR TOTAL DA NFS-e (serviço + IBS/CBS)" no lugar de "VALOR BRUTO DA NOTA" | `netlify/functions/nfse-pdf-lib.js` | Só competência ≥ 2027-01 com IBS/CBS > 0; evita o cliente achar que o valor da nota ≠ boleto |
| Simulador NFS-e 2027 (PDF sem valor fiscal) | `netlify/functions/nfse-simular-2027.js`, `src/components/SimuladorNfse2027.jsx`; liberado para financeiro@outplan.com.br e contato@soloimobiliaria.com.br (env `SIMULADOR_NFSE_EMAILS` tem prioridade) | Validar números sem emitir |

## PENDENTE — antes de 01/01/2027 (bloqueantes)

1. **Testar o XML em homologação com competência 2027** (Lucro Presumido e imóvel com cIndOp/grupo imóvel/CIB).
   Onde: `nfse-emitir.js` → bloco `<IBSCBS>` (hoje `<gIBSCBS><CST/><cClassTrib/></gIBSCBS>` dentro de `<valores><trib>`).
   Por quê: NT 009 v1.01 reportadamente moveu CST/cClassTrib para `<trib><CST/><cClassTrib/><gIBSCBS>`. Se mudou, o SEFIN rejeita as notas.
   Também conferir: o SEFIN devolve vIBS/vCBS iguais ao nosso cálculo (arredondamento, divisão UF/Município do IBS) — a conferência pós-emissão acusa.
2. **PIS/COFINS extintos em 2027**: zerar default de retenção e o grupo `piscofins` para competência ≥ 2027-01.
   Onde: `nfse-emitir.js` (`NAT_RET_DEFAULT_CTR`/`mkRetDefaultsCtr` em Contratos.jsx, `pisCofinsXml`, `tpRetPisCofins`, `<totTrib>` federal).
   Por quê: PIS/Cofins deixam de existir; CSLL/IRRF/INSS seguem (retenção de PIS/COFINS acabar é fonte secundária — confirmar).
3. **Simples Nacional**: hoje o IBSCBS só é enviado quando `!isSimples`. Optantes precisam informar IBS/CBS em 2027
   (`regApIBSCBSSN`, `cAtvSN`, `vReceitaBrutaSN`, `gTribSN` com pIBSSN/vIBSSN/pCBSSN/vCBSSN; `opSimpNac` 4 para MEI).
   Onde: `nfse-emitir.js` (`isSimples`, `regTribXml`, bloco IBSCBS). Por quê: Res. CGSN 191/196, Ato Conjunto 4/2026.
   Simples "puro": total da nota não muda (não repassa por fora). Regime regular opcional (janela 1–31/03/2027): segue regra por fora.

## PENDENTE — primeiras semanas de janeiro

4. **Alíquotas padrão por ano** (hoje 2026: CBS 0,9 / IBS 0,1 / UF 1/6 e Mun 5/6). 2027: CBS 10,4 + IBS 0,1 (UF/Mun 50/50 é premissa).
   Onde: `src/pages/Config.jsx` (aliquota_cbs/ibs/ibs_uf/ibs_mun), `netlify/functions/nfse-emitir-focus.js` (rota Focus), `netlify/functions/nfse-pdf.js` (fallback; base ainda deduz PIS/COFINS próprio — em 2027+ base = vServ − ISS).
5. **cClassTrib por contrato** (hoje só no perfil: `profiles.nfse_cclasstrib`). Imobiliárias: locação geral 70% (200027), temporada ≤90 dias 40% (hotelaria, 200048), comercial/residencial; sugerir por LC116 com `src/lib/lc116-reforma.js`.
   Onde: Contratos.jsx (cadastro) + `nfse-emitir.js` (usar o do contrato, fallback perfil).
6. **Redutor social do aluguel residencial** (~R$ 651/imóvel/mês; original R$ 600 atualizado por IPCA; não vale p/ comercial) — grupo `gDedRedIBSCBS` da NT. Muda bastante o IBS/CBS residencial; hoje não entra na conta (nem no simulador).
   Onde: `_ibs-cbs-2027.js` (base) + `nfse-emitir.js` (grupo XML) + PDF.
7. **Pessoa física locadora (afiliados PF)**: não contribuinte → cClassTrib 410028 (sem IBS/CBS); contribuinte (≥4 imóveis e receita > ~R$ 260,5 mil no ano anterior) precisa CNPJ e emitir nota (Decreto 13.075/2026). Avisar/validar no cadastro de afiliado.

## Operação / comunicação

8. Comunicar clientes: antes de ligar "valor inclui IBS/CBS", o cliente decide se o preço do contrato já inclui os tributos ou se acrescenta por fora (decisão comercial).
9. Relatórios/conciliação: valor da nota (vServ, ex.: 2.409,00) ≠ cobrança (2.661,95). Ambos ficam em `nfse_emissoes.cob_data_json` (`derivacaoIbsCbs`, `conferenciaIbsCbs`); `valor_servico` = mensalidade.
10. Reimportar tabela cClassTrib oficial no início de janeiro e a cada versão nova (script acima).
11. Rodar migrations pendentes: `20261214_aliquota_simples.sql` e `20261216_ibs_cbs_valor_inclui.sql`.

## Pendências antigas (não relacionadas à reforma, só para não esquecer)
- `contratos.cert_senha` ainda é gravada em texto puro (deveria ser criptografada na gravação).
- Caixa CNAB 240: aguardando retorno de homologação.
