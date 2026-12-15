# 0012 · Histórico original do Flow R05 no LAB

Proposta restrita à candidata de laboratório em 15/12/2026. Complementa a [decisão 0011](0011-consolidacao-r05-e-qr.md).

## Evidência

Os 98 primeiros registros do LAB coincidem com o manifesto. Os cinco seguintes têm as datas previstas e os hashes dos arquivos de bcf8ce014aca usados na criação do LAB. Ao converter apenas CRLF em LF nesses arquivos, seus cinco SHA-256 coincidem com os do Git e da imagem 60dfd45. A divergência reproduzida impedia a reconciliação de QR.

## Decisão proposta

Reconhecer em leitura somente a sequência original completa de 0099_ligo_origin a 0103_meta_flow_waits, nas posições previstas antes ou depois de inserir QR. Fixar ambos os hashes, o nome e o instante de cada arquivo. Manter a checagem individual de todos os demais registros. Recusar mistura de históricos ou arquivos diferentes. Não normalizar SQL em execução nem alterar hashes aplicados. A opção explícita de reconciliação continua obrigatória para inserir a migração QR ausente.

## Verificação

O teste de integração r05-consolidation reproduz o histórico em banco descartável. Confere recusa do conjunto misto, autorização explícita, idempotência, preservação dos hashes e restrição de mídia. Quatro casos passaram na VM, incluindo a origem QR e a recusa de divergência. A mudança não autoriza operações fora do LAB.
