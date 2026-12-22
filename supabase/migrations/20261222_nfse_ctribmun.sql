-- Código tributário municipal (cTribMun, 3 dígitos) enviado na DPS.
-- Necessário em municípios que desdobram o cTribNac (ex.: São Paulo 04.01.01 + 097).
alter table profiles add column if not exists nfse_ctribmun text;
