# Persistência

0099_ligo_origin adiciona quatro colunas opcionais na tabela automation_definitions, preservando RLS, chave por organização e revisão otimista. A restrição admite todos os campos nulos em definições anteriores ou os quatro válidos. O índice único parcial usa organization_id, ligo_bot, ligo_group e ligo_revision. O ID do nó é local ao grafo. O StartPoint do filho pode ter o mesmo ID do Group no pai.

O serviço calcula SHA-256 sobre o grafo canônico e toma trava transacional por origem. Duas chaves HTTP diferentes podem recuperar a mesma definição. O hash permanece o da projeção inicial. Nome editado e alterações do canvas permanecem. Campos descartados na leitura local não participam do hash. Reimportação de projeção diferente exige outra revisão. O histórico lista até 200 definições não arquivadas, não todas as operações de importação. Revisar política de arquivamento antes da liberação.

O probe verifica índice e colunas. Somente bancos descartáveis receberam 0099. A outra experiência local de importação em tabela separada não faz parte deste checkout e não deve ser combinada com esta migração.
