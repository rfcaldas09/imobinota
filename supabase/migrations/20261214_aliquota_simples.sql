-- Alíquota efetiva do Simples Nacional (DAS) — usada em totTrib/pTotTribSN (Lei 12.741/2012)
-- na NFS-e. Se nula, o sistema usa a alíquota de ISS como fallback (comportamento anterior).
alter table profiles add column if not exists aliquota_simples text;
