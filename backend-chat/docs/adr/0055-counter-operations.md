# 0055 — Operação de balcão, comanda e remarcação

## Decisão

- O início reservado libera a conclusão manual. A conclusão automática continua usando o fim reservado.
- A comanda registra recebimentos e devoluções em um histórico por versão. O checkout usa a mesma transação para pagar, aplicar desconto ao serviço, concluir o atendimento e gravar a venda e os movimentos de estoque. Pix, cartão e dinheiro representam valores recebidos ou devolvidos no caixa. Operações financeiras no provedor e devoluções físicas seguem os fluxos próprios.
- O encaixe autorizado pelo proprietário usa passos de cinco minutos dentro do expediente. Continua respeitando a duração, a folga configurada, os bloqueios e as demais reservas. Um atendimento pode reunir até oito serviços habilitados do mesmo profissional. O pedido da fila sai da lista quando o agendamento vinculado é confirmado.
- O estabelecimento define a antecedência para cancelar ou remarcar pelo código. A remarcação mantém o código, o profissional e o serviço e usa o mesmo lock da agenda. O agendamento ganha uma geração nova, os avisos antigos são invalidados e a confirmação de mudança e o lembrete são planejados na transação quando houver consentimento, configuração e janela de envio.
- O estoque preserva os movimentos de entrada e saída. A contagem registra a diferença entre o saldo esperado e o inventário físico. O cadastro tem custo, fornecedor, SKU e código de barras. A margem exibida é a margem unitária bruta. A importação CSV registra os produtos e o estoque inicial em uma transação.
- Os modelos de WhatsApp acrescentam abertura e encerramento personalizados aos dados obrigatórios. Novos planos mantêm a cópia cifrada até o início reservado para permitir a remarcação após a janela do lembrete. As janelas de envio e os controles de consentimento são independentes dessa retenção. Mensagens antigas cujo conteúdo já expirou podem ficar sem aviso de remarcação.
