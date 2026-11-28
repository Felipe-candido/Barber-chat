# 0054 — Editar agendamentos antes do atendimento

Status: implementado.

O painel move reservas agendadas ou confirmadas antes do início. Donos podem
trocar o profissional da unidade quando não há venda ligada à reserva, pois a
origem da venda pertence ao profissional que a registrou. Barbeiros atuam na
própria agenda. Trocar o serviço registra os termos correntes do serviço novo.
Manter o mesmo serviço conserva seu snapshot. A reserva mantém o cliente, o
código e o histórico comercial, incluindo descontos ajustados separadamente.

Booking adquire os locks das duas agendas em ordem de UUID, revalida a autoridade
e a referência, bloqueia a reserva e recalcula o intervalo com a mesma grade das
novas reservas, excluindo apenas esta reserva. A exclusão GiST segue como proteção
final. O update incrementa a versão e grava a auditoria em `appointment_schedule_edits`
na mesma transação pela migration 00033. Mudanças de agenda e mudanças de situação
têm auditorias próprias. Um PUT já aplicado que coincide com a reserva atual
retorna o resultado atual sem repetir o evento ou o lembrete.

O banco invalida envios pendentes do horário anterior. Na mesma transação, o
planejador cria o lembrete correspondente à nova data ou serviço quando a
política, a autorização, o telefone verificado no payload e o código protegido
ainda permitem o envio. A política de antecedência define a nova janela. Edição
não dispara nova confirmação. Mensagens já entregues ou em envio podem conter
os dados anteriores; o formulário orienta avisar o cliente sobre a mudança.
