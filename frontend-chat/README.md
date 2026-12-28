# Na Regua — frontend

Next.js, React, TypeScript e Tailwind. Login Supabase, identidade local no Go, seleção de unidades, catálogo, cadastro de barbeiros e agendamento público estão integrados. Usuários, barbearias e vínculos continuam cadastrados manualmente. O chat permite reservar, receber comprovante/código, consultar e cancelar sem conta de cliente; WhatsApp permanece adiado.

## Rodar

No PowerShell:

```powershell
cd frontend-chat
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm.cmd install
npm.cmd run dev
```

Configure NEXT_PUBLIC_API_BASE_URL com a URL HTTP da API, NEXT_PUBLIC_SUPABASE_URL com a URL do projeto Supabase e NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY com a chave pública/publishable. No backend, configure SUPABASE_URL para o mesmo projeto e FRONTEND_ORIGIN=http://127.0.0.1:3000. Não há slug fixo de ambiente.

Abra [Login](http://127.0.0.1:3000/login). O formulário envia e-mail/senha diretamente ao Supabase, que persiste e renova a sessão no navegador. Depois, o frontend chama /api/v1/admin/me e /api/v1/admin/shops com o access token. Com uma unidade, o painel abre diretamente a agenda em /admin/{slug}. Com várias, /admin mostra a seleção. Leituras e escritas administrativas usam Bearer e a senha fica com o Supabase. O catálogo público fica em /b/{slug}. A rota /chat orienta a obter o link da barbearia.

Variáveis `NEXT_PUBLIC_*` são incorporadas ao JavaScript do navegador. A URL e a chave publishable do Supabase são públicas por design; nunca coloque `service_role`, chave `sb_secret_*`, `DATABASE_URL` ou senha de banco no frontend. Reinicie `npm.cmd run dev` depois de alterar `.env.local`.

O Go valida JWT ES256 do projeto configurado, usuário local e vínculo ativo em cada operação por unidade. /me identifica o usuário, /shops lista unidades elegíveis e serviços administrativos revalidam o vínculo; a seleção visual não é prova de permissão. Uma conta no Auth sem perfil local ativo recebe 403; um perfil sem unidades recebe uma lista vazia. O catálogo público continua sem token.

## Integração

- Lista, cadastra e edita serviços; exclui com confirmação e preserva o histórico dos atendimentos.
- Exibe carregamento, lista vazia, erro, sucesso e envio pendente.
- Faz buscas locais sobre a lista recebida.
- Consome o slug da unidade escolhida no painel e o slug da URL no catálogo público.
- Não usa serviços/agendamentos simulados, nem fallback em localStorage.
- Cadastra barbeiro, serviços habilitados e expediente inicial pelo painel Barbeiros.
- Agenda pelo chat público, mostra comprovante/código e oferece consulta/cancelamento.
- Mantém a chave da confirmação em memória para repetição segura após falha de rede.
- Serviços excluídos deixam de aparecer em novas reservas. Reativação de serviços não está disponível.
- Autentica e-mail/senha com `@supabase/supabase-js`, restaura/renova a sessão e usa Bearer somente em chamadas administrativas.
- Oferece troca de unidade e logout deste navegador, limpando estado antigo e cancelando consultas pendentes.

[API-INTEGRATION.md](API-INTEGRATION.md) contém contratos, configuração e limites. [Autenticação](../backend-chat/docs/authentication-proposal.md) detalha provisionamento manual e o fluxo implementado.

Para testar: aplicar migrations até 00005 no backend, iniciar a API, entrar em /login, escolher unidade, cadastrar um serviço e depois um barbeiro vinculado a ele. No painel, abrir o chat público, escolher profissional/data/horário, revisar e confirmar. Guardar o código e testar “Já tenho um código” em outra aba. Cancelamento só antes do início. Em falha ambígua de confirmação, manter a aba aberta e repetir com a mesma tentativa; não criar outra reserva às cegas.

## Verificar

```powershell
npm.cmd run typecheck
npm.cmd run format:check
npm.cmd run build
npm.cmd test
```

Testes Playwright usam Edge instalado, servidor isolado na porta 3100 e respostas HTTP de teste, sem escrever no banco real. O build de produção e os testes de navegador são validações distintas. Para formatar: npm.cmd run format.

## Organização

src/lib/api centraliza HTTP, contratos e erros; src/hooks/use-services.ts compartilha o ciclo de consulta. AdminAccessProvider guarda os resultados de /me e /shops em memória, AdminAccessGuard aguarda validação e ShopPanel fornece a unidade selecionada. app define as rotas; FeedbackProvider cuida dos avisos. O token permanece gerenciado pelo SDK, sem cópia no contexto React. Detalhes em API-INTEGRATION.md.

A identidade Palma é uma referência visual; a API ainda não fornece marca/dados públicos da barbearia. Logo original e reconstruída em public/brand. [BRANDING.md](BRANDING.md) registra a origem.

## Cadastrar e editar barbeiros

Em **Equipe → Cadastrar barbeiro**, informe o nome, selecione os serviços e os
dias de atendimento. Para reservar o almoço, marque **Dividir em dois períodos**.
Por exemplo, para atender das 9h às 12h e das 13h às 18h, informe 09:00 e 12:00
no primeiro período e 13:00 e 18:00 no segundo. A pausa vale para todos os dias
selecionados. Em **Grade e margem**, ajuste o intervalo entre inícios e o tempo
extra, se necessário.

Em **Equipe → Editar barbeiro**, o proprietário altera nome, ativação, serviços,
intervalo entre horários e tempo extra. Abra cada dia para ajustar seus períodos.
Para uma pausa de almoço, use um período antes e outro depois; os horários podem
ser diferentes em cada dia. Use 24:00 para terminar à meia-noite.

Retirar todos os serviços ou dias pausa novas opções de agendamento. Desativar
também impede o acesso da conta de barbeiro à unidade. Reservas já marcadas,
histórico e folgas continuam salvos; confira a agenda antes de mudar a escala.
Se outra pessoa editar o cadastro, recarregue os dados e revise antes de salvar.
Falhas de conexão permitem repetir a confirmação sem duplicar a alteração.

## Folgas e férias

Na **Agenda → Folgas e férias**, escolha o barbeiro (para proprietários) e informe
o primeiro e o último dia sem atendimento. Repita a data para uma folga de um dia.
Ambas as datas ficam bloqueadas por inteiro no horário da barbearia, sem alterar
o expediente semanal. O barbeiro gerencia somente seus dias. Reservas existentes
impedem o bloqueio; nenhum atendimento é cancelado automaticamente. Para voltar
ao expediente habitual, escolha **Remover período → Liberar dias**.

É possível programar até um ano por período, dentro dos próximos dois anos. Em
falhas de rede, **Repetir confirmação** recupera o mesmo bloqueio sem duplicar.

## Textos e navegação

As mensagens das telas usam linguagem voltada a barbeiros e proprietários:
explicam o que aconteceu e como continuar, sem termos de infraestrutura ou
instruções de configuração. Códigos de erro continuam internos. Falhas de envio
preservam o aviso de conferir os dados antes de reenviar, evitando duplicidade.
Avisos sobre cartões em pagamentos de demonstração permanecem quando aplicáveis.

O menu usa Agenda, Serviços, Produtos, Vendas, Relatórios, Clientes, Equipe,
Acessos da equipe e Configurações. O painel abre a agenda diretamente quando a
conta tem acesso a uma só barbearia. Com mais de uma, o usuário escolhe a unidade.
Em **Configurações → Minhas barbearias**, o proprietário pode cadastrar outra
unidade na mesma conta ou abrir a agenda de outra barbearia à qual tem acesso.
Serviços podem ser cadastrados, editados e excluídos pelo proprietário. A exclusão
mantém os atendimentos já registrados.
