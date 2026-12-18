# 0058 — Mensagem completa editável e avisos pelo WhatsApp

## Mensagem completa

- `MessageTemplates` ganhou `confirmation_body` e `reminder_body`. Quando o campo está preenchido, ele substitui o layout padrão inteiro, inclusive a abertura e o encerramento.
- O texto aceita quebras de linha e as variáveis `{cliente}`, `{barbearia}`, `{servico}`, `{profissional}`, `{data}`, `{dia_semana}`, `{hora}`, `{valor}`, `{endereco}` e `{codigo}`. Variáveis desconhecidas e chaves soltas são recusadas ao salvar, para que um erro de digitação não chegue ao cliente.
- Limites: 1000 caracteres por texto e 10 KiB para o conjunto de templates em JSON. Os templates viajam dentro de cada snapshot criptografado do agendamento, que tem limite de 16 KiB. A restrição do banco passou de 6 KiB para 16 KiB (migration `00044`).
- A confirmação de remarcação continua com o texto padrão, para o cliente sempre saber que o horário mudou.

## Avisos

- Um aviso (`whatsapp_announcements`) é um texto do dono enviado para todos os contatos ou para contatos escolhidos. Aceita as variáveis `{cliente}` (primeiro nome) e `{barbearia}`.
- A API só grava o aviso. Quem envia é o worker de notificações: uma mensagem por vez, com intervalo aleatório de 15 a 30 segundos por barbearia e no máximo 300 por dia. Isso reduz o risco de bloqueio do número, já que o WhatsApp não é a API oficial.
- Regras:
  - um aviso em andamento por barbearia;
  - até 1000 destinatários por aviso;
  - todos os contatos escolhidos precisam ser da barbearia;
  - só o dono cria e cancela avisos.
- Desfechos de envio:
  - Se a mensagem não saiu do servidor (provedor indisponível), o contato volta a "pending" e é tentado de novo depois.
  - Se o envio ficou incerto (sem confirmação), ou se a tentativa foi interrompida e passou de 5 minutos, o contato vira "uncertain" e não é reenviado, para evitar mensagem duplicada.
  - Cancelar o aviso para os contatos ainda pendentes.
- Requer `NOTIFICATION_DELIVERY_ENABLED` e `NOTIFICATION_AUTOMATIC_ENABLED`, com o worker ativo.
- A permissão de mensagem dada no agendamento não é consentimento para marketing. A interface pede que o dono confirme que os contatos esperam receber recados da barbearia. O conteúdo enviado é responsabilidade dele.
