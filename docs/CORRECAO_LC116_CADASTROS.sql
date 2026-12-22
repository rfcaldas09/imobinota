-- ============================================================================
-- CORREÇÃO DOS CÓDIGOS LC 116 (lista antiga estava errada) — 22/12/2026
-- Rode os blocos NA ORDEM, um por vez, no SQL Editor do Supabase.
-- ============================================================================

-- ── BLOCO 1: cria a tabela de-para (rodar uma vez) ──────────────────────────
create table if not exists lc116_mapa (cod_antigo text primary key, cod_novo text not null);
insert into lc116_mapa (cod_antigo, cod_novo) values
  ('12.02','12.16'),
  ('12.03','12.14'),
  ('12.04','12.17'),
  ('12.07','12.10'),
  ('12.09','12.12'),
  ('12.10','12.13'),
  ('12.14','13.02'),
  ('12.15','13.03'),
  ('12.16','13.04'),
  ('15.05','15.16'),
  
  ('15.10','15.12'),
  ('15.16','15.14'),
  ('17.07','17.08'),
  ('17.08','17.09'),
  ('17.09','17.10'),
  ('17.10','17.11'),
  ('17.11','17.12'),
  ('17.12','17.13'),
  ('17.13','17.14'),
  ('17.14','17.15'),
  ('17.15','17.16'),
  ('17.16','17.17'),
  ('17.17','17.18'),
  ('17.18','17.19'),
  ('17.19','17.20'),
  ('17.20','17.21'),
  ('17.21','17.22'),
  ('17.22','17.23'),
  ('17.23','17.24'),
  ('17.24','17.25'),
  ('20.01','13.05')
on conflict (cod_antigo) do update set cod_novo = excluded.cod_novo;

-- ── BLOCO 2: PERFIS afetados (só leitura) ───────────────────────────────────
select p.id, au.email, p.company_name, p.nfse_municipio_nome,
       p.nfse_codigo_servico as cod_salvo, m.cod_novo as sugerido
from profiles p
join lc116_mapa m on m.cod_antigo = p.nfse_codigo_servico
left join auth.users au on au.id = p.id
order by p.company_name;

-- ── BLOCO 3: CONTRATOS afetados (só leitura) ────────────────────────────────
select c.id, p.company_name, c.cod_servico_lc116 as cod_salvo, m.cod_novo as sugerido
from contratos c
join lc116_mapa m on m.cod_antigo = c.cod_servico_lc116
left join profiles p on p.id = c.user_id
order by p.company_name;

-- ── BLOCO 4: NOTAS COM ERRO que guardam código antigo (só leitura) ──────────
select p.company_name, e.id, e.numero_dps, e.cob_data_json->>'codServicoLc116' as cod_na_nota, m.cod_novo as sugerido
from nfse_emissoes e
join profiles p on p.id = e.user_id
join lc116_mapa m on m.cod_antigo = e.cob_data_json->>'codServicoLc116'
where e.status = 'erro'
order by p.company_name, e.numero_dps;

-- ── BLOCO 5: códigos SEM equivalente seguro → revisar com o cliente (só leitura)
select 'perfil' as origem, p.company_name, p.nfse_codigo_servico as cod_salvo
from profiles p where p.nfse_codigo_servico in ('12.05', '12.06', '12.08', '12.11', '12.13', '12.17', '15.04', '15.06', '15.07', '15.08', '15.11', '15.12', '15.13', '15.14', '15.17', '19.01', '25.02')
union all
select 'contrato', p.company_name, c.cod_servico_lc116
from contratos c left join profiles p on p.id = c.user_id
where c.cod_servico_lc116 in ('12.05', '12.06', '12.08', '12.11', '12.13', '12.17', '15.04', '15.06', '15.07', '15.08', '15.11', '15.12', '15.13', '15.14', '15.17', '19.01', '25.02');

-- ── BLOCO 6: CORREÇÃO DA CG ASSESSORIA (17.18 -> 17.19) ─────────────────────
update profiles set nfse_codigo_servico = '17.19'
 where id = (select id from auth.users where email = 'fiscal@cgassessoria.com')
   and nfse_codigo_servico = '17.18';

update contratos set cod_servico_lc116 = '17.19'
 where user_id = (select id from auth.users where email = 'fiscal@cgassessoria.com')
   and cod_servico_lc116 = '17.18';

update nfse_emissoes
   set cob_data_json = jsonb_set(cob_data_json::jsonb, '{codServicoLc116}', to_jsonb('17.19'::text))
 where status = 'erro'
   and user_id = (select id from auth.users where email = 'fiscal@cgassessoria.com')
   and cob_data_json->>'codServicoLc116' = '17.18';

-- ── BLOCO 7 (NÃO RODAR se o bloco 6 já foi executado!) ──────────────────────
-- O mapa é um deslocamento em cadeia (17.18->17.19, 17.19->17.20...). Quem já foi corrigido à mão
-- seria deslocado DE NOVO (ex.: CG 17.19 viraria 17.20). Prefira corrigir caso a caso.
-- 15.09 foi retirado do mapa: na lei 15.09 é leasing e 15.08 é crédito — corretora de seguros usa 10.01.
-- update profiles  p set nfse_codigo_servico = m.cod_novo from lc116_mapa m where m.cod_antigo = p.nfse_codigo_servico;
-- update contratos c set cod_servico_lc116   = m.cod_novo from lc116_mapa m where m.cod_antigo = c.cod_servico_lc116;

-- ── BLOCO 8: limpeza (quando terminar tudo) ─────────────────────────────────
-- drop table lc116_mapa;
