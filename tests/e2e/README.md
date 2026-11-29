# Teste E2E do fluxo Eloop

Cobre o fluxo real pela interface: operador registra um lote de **12,5 kg**, o evento permanece pendente, um validador ativo aprova, o operador gera o certificado PDF e exporta o CSV SINIR. Também cobre pesos inválidos, QR duplicado, aprovação não autorizada, certificado para evento pendente/rejeitado e isolamento entre operadores.

## Limites do teste

- O processo de teste inicia uma instância local separada do aplicativo com a chave da Polygon vazia. **Nenhuma transação mainnet pode ser assinada.** Por isso, o teste confirma a aprovação pelo validador, não a integração blockchain.
- A tela de registro usa peso manual e foto. `ocrPesoFromImage` não está ligado a esse fluxo; o teste não declara validação por OCR.
- O relatório é um CSV gerado internamente. Não há transmissão nem homologação no SINIR.
- O teste cria três contas sintéticas exclusivas — operador principal, validador ativo e outro operador — com senha aleatória que só existe na memória da execução. Cada conta entra pela tela de login em uma sessão separada. Nenhum dado pessoal é usado.
- Ao final, somente as contas e os dados criados nesta execução são removidos. A exclusão dos eventos reverte os efeitos dos gatilhos no saldo de teste e no total de ELP, e o teste confirma essa restauração.

## Variáveis obrigatórias

```bash
export SUPABASE_URL='<url do backend de teste>'
export SUPABASE_SERVICE_ROLE_KEY='<chave administrativa local de teste>'
```

Use um backend destinado a testes. A chave administrativa é necessária somente para provisionar/remover as contas descartáveis e conferir a persistência; ela nunca é enviada ao navegador nem gravada nas evidências.

## Execução

```bash
bun run test:e2e
```

Para guardar as evidências em um local específico:

```bash
ELOOP_E2E_EVIDENCE_DIR='/tmp/eloop-e2e-evidence' bun run test:e2e
```

O comando inicia e encerra sozinho uma porta local livre, executa o Playwright e grava `RELATORIO.md`, `resultado.json`, capturas, o PDF e o CSV. Credenciais e tokens nunca são copiados para as evidências.
