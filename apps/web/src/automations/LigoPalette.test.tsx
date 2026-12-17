// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { fireEvent, render, within } from "@testing-library/react";
import { AUTOMATION_NODE_CATALOG_V1 } from "@jrc/contracts";
import { LigoPalette } from "./LigoPalette.js";
import { references } from "./ligo-palette.js";

it("checks each of 142 rows and the complete allowlist of native shortcuts", () => {
  const add = vi.fn();
  const screen = render(
    <LigoPalette catalog={AUTOMATION_NODE_CATALOG_V1} editable onAdd={add} />,
  );
  fireEvent.click(screen.getByText("Referência Ligo · 142 blocos"));
  const allowed = new Map<number, string>([
    [1, "message"],
    [2, "menu"],
    [4, "input"],
    [7, "delay"],
    [11, "media"],
    [12, "media"],
    [13, "media"],
    [14, "media"],
    [31, "redirect"],
    [35, "annotation"],
    [16, "ai-generate"],
    [21, "handoff"],
    [27, "http"],
    [28, "http"],
    [29, "variable"],
    [33, "subflow"],
    [34, "condition"],
  ]);
  for (const origin of ["Chatbot", "URA"]) {
    fireEvent.change(screen.getByLabelText("Biblioteca de origem"), {
      target: { value: origin },
    });
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(origin === "Chatbot" ? 82 : 60);
    references
      .filter((r) => r[1] === origin)
      .forEach(([id, , category, name], index) => {
        const row = within(rows[index]!);
        expect(row.getByText(category + " · " + id)).toBeVisible();
        expect(row.getByText(name)).toBeVisible();
        const type = allowed.get(Number(id.slice(4)));
        if (!type) {
          expect(row.queryByRole("button")).toBeNull();
          return;
        }
        fireEvent.click(row.getByRole("button"));
        expect(add).toHaveBeenLastCalledWith(type);
      });
  }
  expect(add).toHaveBeenCalledTimes(17);
});

it("filters the open studio catalog and inserts a variable for Script", () => {
  const add = vi.fn();
  const page = render(<LigoPalette expanded editable catalog={AUTOMATION_NODE_CATALOG_V1} onAdd={add} />);
  fireEvent.change(page.getByLabelText("Categoria de bloco"), {target:{value:"PROGRAMAÇÃO"}});
  expect(page.getAllByRole("listitem")).toHaveLength(4);
  const script = page.getByText("Script").closest("li")!;
  fireEvent.click(within(script).getByRole("button"));
  expect(add).toHaveBeenCalledWith("variable");
  fireEvent.change(page.getByLabelText("Biblioteca de origem"), {target:{value:"URA"}});
  expect(page.getAllByRole("listitem")).toHaveLength(60);
});

it("separa inserção, prévia e consulta e ensina a testar API v2",()=>{
 const view=render(<LigoPalette expanded editable catalog={AUTOMATION_NODE_CATALOG_V1} onAdd={vi.fn()} onPreview={vi.fn()}/>);
 const mode=view.getByLabelText("Disponibilidade do bloco");
 fireEvent.change(mode,{target:{value:"native"}});
 expect(view.getAllByRole("listitem")).toHaveLength(17);
 fireEvent.change(view.getByLabelText("Pesquisar referência"),{target:{value:"webhook"}});
 expect(view.getAllByRole("listitem")).toHaveLength(2);
 const api=within(view.getByText("API v2").closest("li")!);
 fireEvent.click(api.getByText("Como configurar e testar"));
 expect(api.getByText(/resposta simulada/i)).toBeVisible();
 fireEvent.change(view.getByLabelText("Pesquisar referência"),{target:{value:""}});
 fireEvent.change(mode,{target:{value:"preview"}});
 expect(view.getAllByRole("listitem")).toHaveLength(1);
 fireEvent.change(mode,{target:{value:"reference"}});
 expect(view.getAllByRole("listitem")).toHaveLength(64);
});

it("insere pesquisa local apenas com o menu habilitado",()=>{
 const survey=vi.fn();
 const props={expanded:true,editable:true,onAdd:vi.fn(),onSurvey:survey};
 const view=render(<LigoPalette {...props} catalog={AUTOMATION_NODE_CATALOG_V1}/>);
 fireEvent.click(view.getByRole("button",{name:"Adicionar pesquisa de 1 a 5"}));
 expect(survey).toHaveBeenCalledOnce();
 view.rerender(<LigoPalette {...props} catalog={[]}/>);
 expect(view.queryByRole("button",{name:"Adicionar pesquisa de 1 a 5"})).toBeNull();
});

it("mantém o primeiro resultado dentro do painel ao filtrar uma lista já rolada", () => {
  const {container}=render(<aside className="flows-palette">
    <LigoPalette expanded catalog={[]} editable={false} onAdd={()=>{}}/>
  </aside>);
  const panel=container.querySelector("aside")!;
  const list=container.querySelector("ul")!;
  const search=container.querySelector("input[type=search]")!;
  panel.getBoundingClientRect=()=>new DOMRect(0,120,320,300);
  list.scrollTop=82;
  // O painel e a lista interna rolam independentemente.
  const measure=vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockImplementation(function(this:HTMLElement){
    if(this.tagName!=="LI")return new DOMRect();
    return new DOMRect(0,380-panel.scrollTop-list.scrollTop,300,86);
  });
  try {
    fireEvent.change(search,{target:{value:"ticket"}});
    expect(list.scrollTop).toBe(0);
    expect(list.firstElementChild!.getBoundingClientRect().bottom).toBeLessThanOrEqual(420);
    panel.scrollTop=310;
    fireEvent.change(container.querySelector("select")!,{target:{value:"URA"}});
    fireEvent.change(search,{target:{value:"audio"}});
    expect(list.firstElementChild!.getBoundingClientRect().top).toBeGreaterThanOrEqual(120);
  } finally {
    measure.mockRestore();
  }
});
