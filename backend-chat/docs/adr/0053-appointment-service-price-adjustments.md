# 0053 — Valor ajustado do serviço por agendamento

Data: 24/11/2026. Status: implementado.

O dono pode ajustar o valor de um serviço na agenda da unidade. O barbeiro
pode ajustar os próprios atendimentos. Reservas agendadas, confirmadas e
realizadas aceitam desconto, acréscimo ou cortesia (zero).

A migration 00032 cria um registro somente de inclusão por ajuste, com unidade,
agendamento, versão do preço, valor em centavos, autor e horário. O evento mais
recente substitui o valor original na agenda administrativa e nas projeções de
relatório de serviços. O comprovante da reserva guarda o preço original; os
itens de produto continuam nas vendas e o ajuste não registra pagamento.

O comando reutiliza a autorização e a ordem de locks do ciclo de vida. Depois
de bloquear o profissional, validar a autoridade e bloquear o agendamento, o
comando compara a versão do preço corrente. A versão de situação é independente.
Uma repetição com o valor atual confirma o resultado sem criar outro evento;
um valor diferente com versão antiga retorna conflito. O mesmo lock coordena
cancelamento e conclusão automática com o ajuste.
