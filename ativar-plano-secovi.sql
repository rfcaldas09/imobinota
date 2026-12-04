-- Ativa plano Essencial para contato@secovifloripa.com.br
-- Vencimento: 45 dias a partir de hoje
-- Rodar no Supabase SQL Editor (usa service_role, bypassa RLS)

UPDATE profiles
SET
  plano_tipo   = 'essencial',
  plano_inicio = now(),
  plano_fim    = now() + interval '45 days'
WHERE id = (
  SELECT id FROM auth.users WHERE email = 'contato@secovifloripa.com.br'
)
RETURNING id, plano_tipo, plano_inicio, plano_fim;
