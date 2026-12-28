# ADR 0015 · Separar a prova do contrato do uso dos agentes

**Status** Proposta em 22/12/2026

## Contexto

Os fluxos existentes incluem agentes que podem acionar chamados, mensagens e registros externos. A ordem das conexões no diagrama pode divergir da ordem das opções. Um teste de migração não deve transferir a posse de um atendimento.

## Decisão proposta

Preservar os diagramas em rascunhos sem vínculos. Tratar cada saída como uma associação explícita entre bloco, opção e destino. Testar n8n com uma escuta temporária em workflow separado. Um comando de operação consulta somente os metadados necessários e transmite um lote sintético.

## Consequências

A prova cobre o transporte e a correlação das respostas. Permanecem fora do escopo do ensaio as credenciais de agentes reais, os efeitos de negócio, a persistência entre reinícios e a entrega na central humana.

## Evidência e validação

[Procedimento de verificação](../operations/n8n-flow-lab.md), testes de rotas agrupadas e testes de contrato. A implantação de processamento contínuo depende de outra decisão.
