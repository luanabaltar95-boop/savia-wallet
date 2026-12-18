-- Situação das vagas de NOVAS conexões (só leitura, sem dados pessoais).
select c.ambiente, c.limite_global, c.limite_pessoa_padrao,
       (select count(*) from bank_privado.cotas_pessoa p where p.ambiente = c.ambiente) as excecoes_por_pessoa,
       (select count(*) from bank_privado.vagas v where v.ambiente = c.ambiente and v.estado = 'consumida') as consumidas,
       (select count(*) from bank_privado.vagas v where v.ambiente = c.ambiente and v.estado = 'reservada' and v.expira_em > now()) as reservas_abertas,
       (select count(*) from bank_privado.vagas v where v.ambiente = c.ambiente and v.estado = 'reservada' and v.expira_em <= now()) as reservas_vencidas_a_conferir,
       c.itens_painel, c.conferido_em,
       (bank_privado.vagas_uso(c.ambiente))->>'efetivo' as uso_efetivo,
       (select count(*) from public.bank_conexoes x where x.ambiente = c.ambiente) as conexoes_registradas
from bank_privado.cotas c order by c.ambiente;
