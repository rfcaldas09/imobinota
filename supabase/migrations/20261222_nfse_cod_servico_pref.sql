-- Código de serviço da prefeitura (provedores municipais próprios, ex.: São Paulo — 5 dígitos, 04030).
-- Usado pelo fluxo Focus NFe quando o município emissor é São Paulo (3550308).
alter table profiles add column if not exists nfse_cod_servico_pref text;
