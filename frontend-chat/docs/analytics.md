# Analytics: Google Analytics 4, Google Ads e Meta Pixel

Tudo é opcional e configurado por variáveis `NEXT_PUBLIC_*` (Netlify → Site configuration → Environment variables). Sem nenhum ID, nada é carregado e o banner de cookies não aparece. Depois de mudar uma variável, faça um novo deploy: os valores entram no build.

## Consentimento (LGPD)

- As tags só carregam depois que o visitante toca em **Aceitar** no banner. Antes disso, nenhuma requisição vai para Google ou Meta.
- Eventos da página atual ficam em memória até a escolha. Ao recusar ou sair da página, são descartados.
- A origem UTM é guardada somente com consentimento, por até 30 dias. Revogar limpa esses dados e atualiza as tags carregadas. Aceitar novamente restaura a medição.
- A escolha fica no navegador (`nr-consent`). O rodapé da landing tem **Preferências de cookies** para mudar, e a página `/cookies` explica a medição.
- As páginas de agendamento das barbearias (`/b/...`), de confirmação de e-mail e de definição de senha nunca carregam tags.
- Nenhum nome, e-mail, telefone, código de agendamento ou dado de pagamento é enviado. O endereço enviado ao Google perde a query string, menos os parâmetros `utm_*`.

## Variáveis

| Variável | Onde pegar |
| --- | --- |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | GA4 → Administrador → Fluxos de dados → Web → ID da métrica (`G-...`) |
| `NEXT_PUBLIC_GOOGLE_ADS_ID` | Google Ads → Metas → Conversões → configurar tag → ID da conversão (`AW-...`) |
| `NEXT_PUBLIC_GOOGLE_ADS_SIGNUP_LABEL` | Rótulo da conversão "Cadastro" (o texto depois da barra em `AW-123/abc`) |
| `NEXT_PUBLIC_GOOGLE_ADS_TRIAL_LABEL` | Rótulo da conversão "Teste grátis iniciado" |
| `NEXT_PUBLIC_META_PIXEL_ID` | Meta Gerenciador de Eventos → Fontes de dados → Pixel → ID |
| `NEXT_PUBLIC_META_DOMAIN_VERIFICATION` | Meta Configurações do negócio → Segurança da marca → Domínios → código da meta tag `facebook-domain-verification` |

## Funil e eventos

| Momento | GA4 | Google Ads | Meta |
| --- | --- | --- | --- |
| Qualquer página (menos as excluídas) | `page_view` | | `PageView` |
| Clique em criar conta/começar grátis (cabeçalho, hero, preço, final) | `cta_click` (`location`) | | `CTAClick` (custom) |
| Clique no WhatsApp de vendas | `generate_lead` (`method: whatsapp`) | | `Contact` |
| Viu o card de preço | `view_pricing` | | `ViewContent` |
| Abriu uma dúvida | `faq_open` (`question`) | | `FAQOpen` (custom) |
| Cadastro confirmado (sessão criada pelo cadastro ou confirmação do e-mail) | `sign_up` | conversão de cadastro | `CompleteRegistration` |
| Barbearia criada | `shop_created` | | `ShopCreated` (custom) |
| Serviço ou barbeiro cadastrado | `setup_step` (`step`) | | `SetupStep` (custom) |
| Abriu a página de pagamento | `begin_checkout` (`value`, `currency`) | | `InitiateCheckout` |
| Volta do checkout com teste grátis confirmado pela API | `start_trial` | conversão de teste | `StartTrial` |
| Link de agendamento publicado | `publish_booking_link` | | `PublishBookingLink` (custom) |
| Link copiado | `share` (`content_type: booking_link`) | | `ShareBookingLink` (custom) |

`sign_up` usa a conta confirmada para deduplicação. `shop_created`, `start_trial` e `publish_booking_link` usam a unidade. As conversões usam um identificador derivado, enviado como `transaction_id` para o Google Ads e `eventID` para a Meta. Somente parâmetros UTM são guardados pelo app e incluídos nos eventos de conversão do GA4. As próprias tags gerenciam a atribuição publicitária.

## Configuração recomendada

**GA4**
1. Marque como eventos principais (conversões): `sign_up`, `start_trial`, `publish_booking_link`.
2. Crie dimensões personalizadas no escopo do evento para `location`, `step` e `question`.
3. Monte uma exploração de funil: `page_view` (landing) → `cta_click` → `sign_up` → `shop_created` → `setup_step` → `begin_checkout` → `start_trial` → `publish_booking_link`.
4. Vincule GA4 e Google Ads (Administrador → Vinculações de produtos) para importar públicos.
5. No fluxo web do GA4, desative a medição de mudanças de página pelo histórico do navegador. O app já envia os eventos `page_view`.

**Google Ads**
1. Crie duas conversões do tipo site com configuração manual: "Cadastro" (categoria Inscrição, valor sem valor, contar uma) e "Teste grátis iniciado" (categoria Assinatura, usar valor do evento, contar uma).
2. Copie o ID (`AW-...`) e os rótulos para as variáveis.
3. Use "Teste grátis iniciado" como meta principal das campanhas e "Cadastro" como secundária enquanto houver poucos dados.

**Meta**
1. Crie o Pixel no Gerenciador de Eventos e coloque o ID na variável.
2. Em "Configurações", adicione `na-regua.api.br` aos domínios verificados (Configurações do negócio → Segurança da marca → Domínios).
3. Em "Mensuração de eventos agregados", priorize: `StartTrial`, `CompleteRegistration`, `InitiateCheckout`, `Contact`.
4. Otimize campanhas para `CompleteRegistration` no início e para `StartTrial` quando passar de ~50 por semana.

## Links com UTM

Use sempre UTM nos links divulgados, por exemplo:

- Bio do Instagram: `https://www.na-regua.api.br/?utm_source=instagram&utm_medium=bio`
- Reels/anúncio Meta: `...?utm_source=instagram&utm_medium=paid&utm_campaign=<nome>`
- Google Ads: ative a marcação automática (gclid); UTM opcional.
- WhatsApp: `...?utm_source=whatsapp&utm_medium=mensagem`

`?origem=instagram` também continua funcionando para a mensagem pronta do botão de WhatsApp.

## Limites e próximos passos

- O teste grátis é medido com consentimento na abertura de um checkout Stripe em produção e no retorno bem-sucedido pelo mesmo navegador. O plano e o valor vêm da oferta, e o app exige que a API confirme a cobertura em teste. Se o webhook ainda estiver pendente, use **Atualizar situação** na tela de retorno. Um retorno cancelado, uma renovação ou uma assinatura paga ficam fora dessa conversão.
- A medição no navegador depende da volta ao app e da execução das tags. O webhook da Stripe pode dar origem a uma integração futura com as APIs de conversão, respeitando a autorização de medição.
- Bloqueadores de anúncio impedem as tags em parte dos visitantes; isso é esperado.
