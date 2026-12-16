-- Reforma Tributária 2027: "valor do contrato já inclui IBS/CBS" + redução de alíquota por contrato.
-- Tudo opcional e sem efeito até ser ligado: padrão = comportamento atual.

-- Perfil: quando true, e competência >= 2027-01, a mensalidade é tratada como TOTAL (com IBS/CBS)
-- e o vServ da NFS-e é derivado (nfse-emitir). Padrão: desligado.
alter table profiles  add column if not exists valor_inclui_ibs_cbs boolean not null default false;

-- Contrato: ajuste manual da redução (%). NULL = usa o padrão da tabela oficial do cClassTrib.
alter table contratos add column if not exists reducao_ibs numeric(5,2);
alter table contratos add column if not exists reducao_cbs numeric(5,2);
