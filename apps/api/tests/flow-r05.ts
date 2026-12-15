// R05 · synthetic demonstration drafts. These labels do not represent business rules.
export const labMenus = [
  { name: 'Construtora · LAB', first: 'Empreendimentos', second: 'Assistência técnica' },
  { name: 'JRC Institucional · LAB', first: 'Suporte', second: 'Comercial' },
  { name: 'Agência · LAB', first: 'Novo projeto', second: 'Projetos em andamento' },
];

export function labGraph({ first, second }: typeof labMenus[number]) {
  const node = (id: string, type: string, label: string, x: number, y: number, data: Record<string, unknown> = {}) =>
    ({ id, type, label, position: { x, y }, data });
  const edge = (source: string, target: string, port = 'next') =>
    ({ id: source + '-' + port, source, target, port });
  return {
    nodes: [
      node('start', 'start', 'Início', 50, 240),
      node('menu', 'menu', 'Escolha o assunto', 340, 240, {
        text: 'Olá! Escolha o assunto para continuar.',
        menuConfigVersion: 2, maxAttempts: 3,
        errorMessage: 'Escolha uma das opções do menu.',
        variable: 'assunto', choiceStorage: 'LABEL',
        options: [{ value: '1', label: first }, { value: '2', label: second }],
      }),
      node('first', 'message', first, 680, 55, { text: `Você escolheu ${first}. Esta é uma demonstração.` }),
      node('second', 'message', second, 680, 285, { text: `Você escolheu ${second}. Esta é uma demonstração.` }),
      node('invalid', 'message', 'Limite de tentativas', 680, 535, { text: 'Limite de tentativas atingido.' }),
      node('end', 'end', 'Encerrar', 1030, 240),
    ],
    edges: [
      edge('start', 'menu'), edge('menu', 'first', 'option-1'), edge('menu', 'second', 'option-2'),
      edge('menu', 'invalid', 'exhausted'), edge('first', 'end'), edge('second', 'end'), edge('invalid', 'end'),
    ],
  };
}
