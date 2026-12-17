// @vitest-environment jsdom
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AUTOMATION_NODE_CATALOG_V1, type FlowGraph } from "@jrc/contracts";
import { FlowCanvas } from "./FlowCanvas.js";

it.each([
  ["Script", "expression", "error"],
  ["Conditional", "switch", "default"],
  ["Form", "input", "next"],
  ["Video", "media", "error"],
])(
  "lets the author explicitly replace %s and map its unresolved edge",
  (sourceType, type, port) => {
    const position = { x: 45, y: 65 };
    const initial: FlowGraph = {
      nodes: [
        {
          id: "source",
          label: "Pendente",
          position,
          type: "unsupported",
          data: { sourceType },
        },
        {
          id: "dest",
          label: "Destino",
          type: "end",
          position: { x: 500, y: 50 },
          data: {},
        },
      ],
      edges: [{ id: "e", source: "source", target: "dest", port: "review-1" }],
    };
    let changed = initial;
    function Editor() {
      const [graph, setGraph] = useState(initial);
      return (
        <FlowCanvas
          graph={graph}
          catalog={AUTOMATION_NODE_CATALOG_V1}
          editable
          onChange={(g) => {
            changed = g;
            setGraph(g);
          }}
        />
      );
    }
    render(<Editor />);
    fireEvent.click(
      screen.getByRole("button", { name: "Configurar Pendente" }),
    );
    const choices = screen.getByLabelText(
      "Adaptar bloco importado",
    ) as HTMLSelectElement;
    expect(Array.from(choices.options).map((o) => o.value)).not.toContain(
      "code",
    );
    fireEvent.change(choices, { target: { value: type } });
    expect(changed.nodes[0]).toMatchObject({ id: "source", position, type });
    expect(changed.edges).toEqual(initial.edges);
    fireEvent.change(screen.getByLabelText("Associar à saída"), {
      target: { value: port },
    });
    expect(changed.edges[0]).toEqual({ ...initial.edges[0], port });
  },
);

it("searches native blocks and the 142 references without adding unavailable types", () => {
  const change = vi.fn();
  render(
    <FlowCanvas
      graph={{ nodes: [], edges: [] }}
      catalog={AUTOMATION_NODE_CATALOG_V1.filter(
        (n) => n.availability === "AVAILABLE",
      )}
      editable
      onChange={change}
    />,
  );
  fireEvent.change(screen.getByLabelText("Buscar bloco"), {
    target: { value: "condicao" },
  });
  expect(screen.getByRole("button", { name: "Condicional" })).toBeVisible();
  fireEvent.click(screen.getByText("Referência Ligo · 142 blocos"));
  const input = screen.getByLabelText("Pesquisar referência");
  fireEvent.change(input, { target: { value: "formulario" } });
  expect(screen.getByText("Formulário")).toBeVisible();
  fireEvent.change(input, { target: { value: "ticket" } });
  expect(screen.getByText("18 resultados")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Biblioteca de origem"), {
    target: { value: "URA" },
  });
  fireEvent.change(input, { target: { value: "audio" } });
  expect(screen.getByText("8 resultados")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Adicionar Áudio/ })).toBeNull();
  expect(change).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Biblioteca de origem"), {
    target: { value: "Chatbot" },
  });
  fireEvent.change(input, { target: { value: "JRC-001" } });
  fireEvent.click(
    screen.getByRole("button", { name: "Adicionar Enviar texto" }),
  );
  expect(change.mock.calls[0]![0].nodes[0].type).toBe("message");
});

it("keeps reference actions read-only and never exposes a disabled catalog type", () => {
  const change = vi.fn();
  const catalog = AUTOMATION_NODE_CATALOG_V1;
  const graph = { nodes: [], edges: [] };
  const { rerender } = render(
    <FlowCanvas
      graph={graph}
      catalog={catalog}
      editable={false}
      onChange={change}
    />,
  );
  fireEvent.click(screen.getByText("Referência Ligo · 142 blocos"));
  expect(screen.getByText("82 resultados")).toBeVisible();
  const search = screen.getByLabelText("Pesquisar referência");
  fireEvent.change(search, { target: { value: "JRC-001" } });
  const button = screen.getByRole("button", { name: "Adicionar Enviar texto" });
  expect(button).toBeDisabled();
  fireEvent.click(button);
  fireEvent.change(search, { target: { value: "JRC-029" } });
  expect(screen.getByText("Script").closest("li")?.querySelector("button")).toBeDisabled();
  fireEvent.change(search, { target: { value: "JRC-001" } });
  rerender(
    <FlowCanvas
      graph={graph}
      catalog={catalog.filter((n) => n.type !== "message" && n.type !== "variable")}
      editable
      onChange={change}
    />,
  );
  expect(
    screen.queryByRole("button", { name: "Adicionar Enviar texto" }),
  ).toBeNull();
  fireEvent.change(search, { target: { value: "programacao" } });
  expect(screen.getByText("4 resultados")).toBeVisible();
  expect(
    screen.getByText("Script").closest("li")?.querySelector("button"),
  ).toBeNull();
  fireEvent.change(search, { target: { value: "inexistente" } });
  expect(screen.getByText("Nenhum bloco encontrado")).toBeVisible();
  fireEvent.keyDown(search, { key: "Escape" });
  fireEvent.change(screen.getByLabelText("Biblioteca de origem"), {
    target: { value: "URA" },
  });
  expect(screen.getByText("60 resultados")).toBeVisible();
  expect(document.querySelector(".ligo-palette button")).toBeNull();
  expect(change).not.toHaveBeenCalled();
});

it("reviews broken routes, unreachable nodes and unresolved imports without mutating", () => {
  const change = vi.fn();
  const node = (id: string, type: string) => ({
    id,
    type,
    label: id,
    position: { x: 0, y: 0 },
    data: {},
  });
  const graph = {
    nodes: [
      node("inicio", "start"),
      node("decidir", "condition"),
      node("revisar", "unsupported"),
      node("isolado", "end"),
    ],
    edges: [
      { id: "e1", source: "inicio", port: "next", target: "decidir" },
      { id: "e2", source: "decidir", port: "review-2", target: "revisar" },
    ],
  };
  render(
    <FlowCanvas
      graph={graph}
      catalog={AUTOMATION_NODE_CATALOG_V1}
      editable={false}
      onChange={change}
    />,
  );
  fireEvent.click(screen.getByText("Revisar caminhos"));
  expect(screen.getByText("Saída não associada")).toBeVisible();
  expect(screen.getByText("Bloco sem adaptação")).toBeVisible();
  expect(screen.getAllByText("Fora do caminho inicial").length).toBeGreaterThan(
    0,
  );
  fireEvent.click(screen.getByRole("button", { name: "Localizar isolado" }));
  expect(change).not.toHaveBeenCalled();
});

it("appends a question from the input inspector with one graph change", () => {
  const graph = {
    nodes: [
      {
        id: "ask",
        label: "Primeira",
        position: { x: 0, y: 0 },
        type: "input",
        data: { inputConfigVersion: 1, text: "Nome?", variable: "nome" },
      },
    ],
    edges: [],
  };
  const change = vi.fn();
  render(
    <FlowCanvas
      graph={graph}
      catalog={AUTOMATION_NODE_CATALOG_V1}
      editable
      onChange={change}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Configurar Primeira" }));
  fireEvent.click(screen.getByRole("button", { name: "Adicionar pergunta" }));
  expect(change).toHaveBeenCalledTimes(1);
  const next = change.mock.calls[0]![0];
  expect(next.nodes[1].data.variable).toBe("resposta2");
  expect(next.edges[0]).toMatchObject({
    source: "ask",
    port: "next",
    target: next.nodes[1].id,
  });
});
it('offers a local rating menu for a pending survey and keeps all ports for review',()=>{
 const changed=vi.fn()
 const position={x:0,y:0}
 const graph={nodes:[{id:'survey',label:'Pesquisa',type:'unsupported',position,data:{sourceType:'Nps'}}],edges:[]}
 render(<FlowCanvas graph={graph} catalog={AUTOMATION_NODE_CATALOG_V1} editable onChange={changed}/>)
 fireEvent.click(screen.getByRole('button',{name:'Configurar Pesquisa'}))
 fireEvent.click(screen.getByRole('button',{name:'Configurar pesquisa local de 1 a 5'}))
 expect(changed.mock.calls[0]![0].nodes[0]).toMatchObject({id:'survey',type:'menu',data:{variable:'nota',maxAttempts:3}})
})
it.each(['GET','POST','PUT','PATCH'])('prepares %s without carrying credentials or guessing an API exit',method=>{
 const changed=vi.fn()
 const position={x:0,y:0},id='1'.repeat(24)
 const graph={nodes:[{id,label:'Consulta',type:'unsupported',position,data:{sourceType:'APIV2',url:'private',credentialId:'private'}}],edges:[]}
 render(<FlowCanvas graph={graph} catalog={AUTOMATION_NODE_CATALOG_V1} editable onChange={changed}/>)
 fireEvent.click(screen.getByRole('button',{name:'Configurar Consulta'}))
 fireEvent.change(screen.getByLabelText('Método da API v2'),{target:{value:method}})
 const replacement=changed.mock.calls[0]![0].nodes[0]
 expect(replacement).toMatchObject({id,type:'http',data:{method,url:'',credentialId:'',retryAttempts:0,httpConfigVersion:method==='GET'?1:2}})
 expect(JSON.stringify(replacement)).not.toContain('private')
})
