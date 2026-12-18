# 0056 — Teste grátis na primeira assinatura

## Decisão

- O teste grátis é pedido na Checkout Session (`subscription_data[trial_period_days]`), nunca no price. O price continua mensal, em BRL e sem trial, e a API recusa um price com trial.
- `STRIPE_TRIAL_DAYS` (0 a 730, padrão 0) define os dias. A oferta só tem teste quando a barbearia nunca teve uma assinatura, inclusive cancelada. Os dias entram no `OfferID` (só quando são maiores que zero) e ficam congelados na tentativa de checkout (`trial_days`). Assim, uma nova tentativa com a mesma chave de idempotência envia os mesmos parâmetros, mesmo que a configuração mude.
- Com teste, o checkout exige cartão (`payment_method_collection=always`). Sem forma de pagamento no fim do teste, a Stripe cancela (`missing_payment_method=cancel`). A sessão aberta precisa ter total zero, e o subtotal pode ser zero ou o valor do price.
- O status `trialing` da Stripe vira `active` localmente, mas não libera nada sozinho. A janela `[trial_start, trial_end)` da assinatura é gravada em `billing_subscriptions.trial_from/trial_until` e funciona como cobertura de acesso, separada das faturas pagas. A fatura de R$ 0 do teste nunca entra em `billing_paid_invoices`.
- O motivo de acesso `trial` aparece enquanto o teste cobre o momento atual. Quando o teste termina, só a fatura paga confirmada estende o acesso (regra anterior). Pagamento falho, suspensão ou cancelamento encerram o acesso.
- Estender o teste de uma barbearia é feito no painel da Stripe (data de fim do trial da assinatura). O webhook de atualização grava a nova janela.

## Consequências

- `active` passa a aceitar cobertura de teste sem fatura paga (restrição `billing_subscription_active_coverage`). `pending` continua sem cobertura e sem teste.
- O frontend precisa conhecer o motivo `trial` antes da API passar a enviá-lo. Publique o frontend junto ou antes.
