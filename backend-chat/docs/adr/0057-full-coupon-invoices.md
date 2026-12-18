# 0057 — Fatura zerada por cupom de 100%

## Decisão

- Uma fatura de assinatura (`subscription_create` ou `subscription_cycle`) zerada por desconto conta como cobertura confirmada, gravada com `amount_paid = 0`. É o caso do cupom de 100% aplicado pelo operador no painel da Stripe a uma assinatura existente.
- O adaptador só aceita o zero quando todas estas condições valem:
  - `total`, `amount_due` e `amount_remaining` são zero;
  - não há saldo de cliente (`starting_balance = 0`), notas de crédito ou pagamentos;
  - a fatura tem uma única linha, com valor positivo, do price congelado;
  - `total_discount_amounts` (descontos `di_…`) soma exatamente o valor dessa linha.
- A fatura de R$ 0 do teste grátis tem linha zero e continua sem conceder cobertura. Uma fatura marcada como paga fora da Stripe, ou paga com saldo de cliente, também continua sem conceder cobertura.
- O checkout não aceita códigos promocionais. Só o operador concede cupons.
- A migration `00043` troca a restrição para `amount_paid >= 0`. O rollback é recusado se existir alguma fatura zerada.

## Consequências

- Descontos parciais já eram aceitos, porque continuam com pagamento confirmado. Agora o cupom de 100% "forever" mantém a barbearia ativa sem cobrança e sem reembolso manual.
- Relatórios de receita que somarem `amount_paid` contam essas faturas como zero.

## Adendo: fim antecipado do teste

Encerrar o teste antes da hora pelo Dashboard gera uma fatura `subscription_update` que abre o primeiro período pago. Por isso `subscription_update` também conta como cobertura. As outras exigências continuam valendo: uma linha só, sem proração, do price congelado, paga ou zerada por cupom. Faturas de mudança de plano com proração continuam recusadas.
