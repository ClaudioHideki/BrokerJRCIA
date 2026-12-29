# 0023. Autenticação HTTP com vários cabeçalhos

O Helpdesk recebe o token de acesso à API e o identificador autenticado da empresa na mesma requisição. Gravar cada valor isoladamente permite combinar revisões de momentos diferentes. A nova opção armazena todos os cabeçalhos em um só segredo cifrado, com um identificador, uma revisão e uma origem HTTPS fixa por empresa. Mantemos os cadastros individuais existentes e o formato de banco atual.

Em **Credenciais → Personalizada**, um administrador cadastra nome, domínio HTTPS e JSON com um objeto `headers`. O editor do Flow referencia a credencial por nome. O servidor valida os nomes de autenticação, a empresa, a revisão e o destino. Os perfis HTTP versionados não aceitam redirecionamentos. Não são aceitos scripts, cookies, opções de transporte, credenciais na URL ou parâmetros de consulta no JSON. A troca de domínio exige um novo cadastro.

O [KSYS](../operations/jade-ksys.md) tem uma opção dedicada para editar o mesmo formato com dois campos protegidos. O modo legado com dois registros continua disponível para perfis anteriores. Trocar uma chave exige confirmar a nova revisão nos vínculos. O worker que envia as requisições precisa suportar a nova versão antes de ativar fluxos que usem a credencial.

Os testes de contrato, cofre, despacho HTTP, Jade e tela de credenciais usam valores fictícios. A homologação com o fornecedor requer uma consulta autorizada.
