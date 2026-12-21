import { it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import {
  attendanceDatabase,
  seedAttendanceTenant,
} from "./helpers/attendance.js";
import { createAutomationService } from "../../src/modules/automations/service.js";
import {
  buildLigoDraft,
  parseLigo,
  mapMenuEdge,
  reviewTopology,
  prepareMenuRoute,
} from "../../../web/src/automations/ligo.js";
it("reopens the edited native draft across requests and scopes import identity to the tenant, bot, group and revision", async () => {
  const db = await attendanceDatabase();
  try {
    const { org } = await seedAttendanceTenant(db.database, false),
      other = (await seedAttendanceTenant(db.database, false)).org;
    await db.database.pool.query(
      "insert into flow_features(organization_id,enabled) values($1,true),($2,true) on conflict(organization_id) do update set enabled=true",
      [org, other],
    );
    const bot = "a".repeat(24),
      menu = "b".repeat(24),
      end = "c".repeat(24);
    const [diagram] = parseLigo(
      JSON.stringify([
        {
          bot: "Demo",
          nav: "",
          nodes: [
            { id: bot, type: "StartPoint", fields: [] },
            {
              id: menu,
              type: "Menu",
              fields: ["Menu", "Escolha", "Primeiro", "Segundo"],
            },
            { id: end, type: "Script", fields: [] },
          ],
          edges: [
            [bot, "Edge from " + bot + " to " + menu],
            [menu, "Edge from " + menu + " to " + end],
          ],
        },
      ]),
    );
    const graph = buildLigoDraft(diagram!, true);
    const input = {
      name: "Exemplo",
      graph,
      ligo: { bot, group: bot, revision: "r2" },
    };
    const svc = createAutomationService({ transact: db.transact });
    const [first, second] = await Promise.all([
      svc.create(org, input, randomUUID()),
      svc.create(org, input, randomUUID()),
    ]);
    expect(first.id).toBe(second.id);
    expect(first.activeVersion).toBeNull();
    await expect(svc.get(other, first.id)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect((await svc.create(other, input)).id).not.toBe(first.id);
    const edit = mapMenuEdge(graph, menu, "option-2");
    await svc.save(org, first.id, {
      name: "Revisado",
      graph: edit,
      revision: 1,
    });
    const reopened = await createAutomationService({
      transact: db.transact,
    }).create(org, input, randomUUID());
    expect(reopened.name).toBe("Revisado");
    expect(reopened.draft).toEqual({ revision: 2, graph: edit });
    expect((await svc.validate(org, first.id)).valid).toBe(false);
    await expect(svc.publish(org, first.id, 2)).rejects.toMatchObject({
      code: "AUTOMATION_INVALID",
    });
    await expect(
      svc.create(org, { ...input, graph: edit }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(
      (
        await svc.create(org, {
          ...input,
          ligo: { ...input.ligo, revision: "r3" },
        })
      ).id,
    ).not.toBe(first.id);
  } finally {
    await db.dispose();
  }
}, 60000);

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateAutomationGraph } from "@jrc/contracts";
it("imports related diagrams atomically, keeping every original and local start", async () => {
  const db = await attendanceDatabase();
  try {
    const { org } = await seedAttendanceTenant(db.database, false);
    await db.database.pool.query(
      "insert into flow_features(organization_id,enabled) values($1,true) on conflict(organization_id) do update set enabled=true",
      [org],
    );
    const svc = createAutomationService({ transact: db.transact });
    expect(svc.importLigo).toBeTypeOf("function");
    const a = "1".repeat(24),
      b = "2".repeat(24);
    const node = (id: string, type: string) => ({ id, type, fields: [] });
    const diagrams = parseLigo(
      JSON.stringify([
        {
          bot: "Demo",
          nav: "",
          nodes: [node(a, "StartPoint"), node(b, "Group")],
          edges: [],
        },
        {
          bot: "Demo",
          nav: "Demo / Grupo",
          nodes: [node(b, "StartPoint")],
          edges: [],
        },
      ]),
    );
    const batch = diagrams.map((d) => ({
      name: d.name,
      graph: buildLigoDraft(d, false),
      ligo: { bot: a, group: d.root, revision: "r2" },
    }));
    const child = await svc.create(org, batch[1]!);
    const changed = structuredClone(batch);
    changed[1]!.graph.nodes[0]!.label = "Alterado";
    await expect(svc.importLigo(org, changed)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect((await svc.ligoHistory(org)).data).toHaveLength(1);
    const result = await svc.importLigo(org, batch);
    expect(result.data[1]?.id).toBe(child.id);
    expect((await svc.ligoHistory(org)).data).toHaveLength(2);
    await expect(svc.importLigo(org, batch.slice(0, 1))).rejects.toMatchObject({
      statusCode: 400,
    });
    if (process.env.LIGO_R2) {
      let nodes = 0,
        edges = 0,
        groups = 0,
        blocked = 0;
      for (const dir of ["01_Construtora", "02_JRC", "03_Agencia"]) {
        const maps = parseLigo(
          readFileSync(join(process.env.LIGO_R2, dir, "mapa.json"), "utf8"),
        );
        const input = maps.map((d, i) => ({
          name: "Diagrama " + i,
          graph: buildLigoDraft(d, false),
          ligo: { bot: maps[0]!.root, group: d.root, revision: "r2" },
        }));
        const { data } = await svc.importLigo(org, input);
        for (const item of data) {
          const { draft } = await svc.get(org, item.id);
          groups++;
          nodes += draft.graph.nodes.length;
          edges += draft.graph.edges.length;
          if (validateAutomationGraph(draft.graph).length) blocked++;
        }
      }
      expect([groups, nodes, edges, blocked]).toEqual([35, 524, 516, 35]);
    }
  } finally {
    await db.dispose();
  }
}, 90000);

import {
  decideLigo,
  readConditions,
} from "../../../web/src/automations/ligo.js";
if (process.env.LIGO_R2)
  it("checks every isolated R2 comparison and counts unresolved routes without exposing values", () => {
    const root = process.env.LIGO_R2!;
    const read = (path: string) =>
      readFileSync(join(root, path + ".json"), "utf8");
    const cases = JSON.parse(read("Casos_condicoes")) as {
      id: string;
      ordem: number;
      entrada: Record<string, unknown>;
      identificador: string | null;
    }[];
    const conditions = ["01_Construtora", "02_JRC", "03_Agencia"].flatMap(
      (dir) =>
        readConditions(read("inventario"), parseLigo(read(dir + "/mapa"))),
    );
    expect(conditions.length).toBe(30);
    let matched = 0,
      unresolved = 0;
    for (const c of cases) {
      const route = conditions.find((i) => i.id === c.id)!.routes[c.ordem - 1]!;
      const result = decideLigo([route], c.entrada);
      if (result.status === "matched" && result.to === c.identificador)
        matched++;
      if (result.status === "unresolved" && !c.identificador) unresolved++;
    }
    expect([cases.length, matched, unresolved]).toEqual([65, 58, 7]);
  });

import { readRules } from "../../../web/src/automations/ligo.js";
if (process.env.LIGO_R2)
  it("retains the 41 global rules, including unbound triggers and timers", () => {
    const read = (path: string) =>
      readFileSync(join(process.env.LIGO_R2!, path + ".json"), "utf8");
    const rules = ["01_Construtora", "02_JRC", "03_Agencia"].flatMap((dir) =>
      readRules(read(dir + "/regras_globais"), parseLigo(read(dir + "/mapa"))),
    );
    expect(rules).toHaveLength(41);
    expect(rules.filter((r) => r.seconds !== null)).toHaveLength(13);
  });

it("filters definitions before pagination, treats wildcards literally and preserves tenant boundaries", async () => {
  const db = await attendanceDatabase();
  try {
    const { org } = await seedAttendanceTenant(db.database, false),
      other = (await seedAttendanceTenant(db.database, false)).org;
    const svc = createAutomationService({ transact: db.transact });
    await db.database.pool.query(
      "insert into flow_features(organization_id,enabled) values($1,true),($2,true) on conflict(organization_id) do update set enabled=true",
      [org, other],
    );
    const graph = {
      nodes: [
        {
          id: "s",
          label: "Início",
          type: "start",
          data: {},
          position: { x: 1, y: 1 },
        },
      ],
      edges: [],
    };
    const create = (tenant: string, name: string) =>
      svc.create(tenant, { name, graph });
    const key = randomUUID();
    const base = {
      name: "Recepção",
      graph,
      description: "  Atendimento inicial  ",
    };
    const entry = await svc.create(org, base, key);
    expect(entry.description).toBe("Atendimento inicial");
    expect((await svc.list(org, { q: entry.id })).data[0]?.description).toBe(
      entry.description,
    );
    await expect(svc.get(other, entry.id)).rejects.toThrow();
    await expect(
      svc.save(other, entry.id, { ...base, revision: 1 }),
    ).rejects.toThrow();
    await expect(
      svc.create(org, { ...base, description: "Outro" }, key),
    ).rejects.toThrow();
    await expect(
      svc.create(org, { ...base, description: "x".repeat(151) }),
    ).rejects.toThrow();
    const legacy = await svc.save(org, entry.id, {
      name: base.name,
      graph,
      revision: entry.draft.revision,
    });
    expect(legacy.description).toBe(entry.description);
    const revised = await svc.save(org, entry.id, {
      ...base,
      description: "Nova descrição",
      revision: legacy.draft.revision,
    });
    expect((await svc.get(org, entry.id)).description).toBe("Nova descrição");
    await expect(
      svc.save(org, entry.id, { ...base, revision: legacy.draft.revision }),
    ).rejects.toThrow();
    await svc.save(org, entry.id, {
      ...base,
      description: "",
      revision: revised.draft.revision,
    });
    expect((await svc.get(org, entry.id)).description).toBeUndefined();
    await create(org, "Bot 10%_azul");
    await create(org, "Bot 10%_verde");
    await create(org, "Bot 100amarelo");
    await create(other, "Bot 10%_outro");
    const filter = { q: "BOT 10%_", status: "DRAFT" as const, pageSize: 1 };
    const first = await svc.list(org, filter);
    expect(first.data[0]!.name).toBe("Bot 10%_verde");
    const second = await svc.list(org, {
      ...filter,
      cursor: first.nextCursor!,
    });
    expect(second.data.map((d) => d.name)).toEqual(["Bot 10%_azul"]);
    expect(second.nextCursor).toBeNull();
    expect((await svc.list(org, { q: first.data[0]!.id })).data).toHaveLength(
      1,
    );
    expect(
      (await svc.list(org, { ...filter, status: "ARCHIVED" })).data,
    ).toHaveLength(0);
  } finally {
    await db.dispose();
  }
}, 60000);

import { canAdapt } from "../../../web/src/automations/ligo.js";
if (process.env.LIGO_R2)
  it("counts only local two-way choices in the R2 kit", () => {
    const read = (name: string) =>
      readFileSync(join(process.env.LIGO_R2!, name + ".json"), "utf8");
    const inventory = read("inventario");
    const outcomes = ["01_Construtora", "02_JRC", "03_Agencia"].flatMap(
      (dir) => {
        const maps = parseLigo(read(dir + "/mapa"));
        return readConditions(inventory, maps).map((c) => {
          const edges = maps
            .find((m) => m.root === c.group)!
            .edges.filter((e) => e.source === c.id);
          if (canAdapt(c, edges)) return "eligible";
          if (!c.routes.length) return "empty";
          if (c.routes.length > 1) return "multiple";
          if (!c.routes[0]!.id_destino) return "missing";
          if (edges.length === 1) return "singleEdge";
          if (!["==", "!="].includes(c.routes[0]!.operador))
            return "otherOperator";
          return "unexpected";
        });
      },
    );
    const counts: Record<string, number> = {};
    for (const outcome of outcomes)
      counts[outcome] = (counts[outcome] ?? 0) + 1;
    expect(counts).toEqual({
      eligible: 6,
      empty: 1,
      multiple: 10,
      missing: 3,
      singleEdge: 8,
      otherOperator: 2,
    });
  });

it("reopens and simulates menu answer storage only in the draft tenant", async () => {
  const db = await attendanceDatabase();
  try {
    const { org } = await seedAttendanceTenant(db.database, false);
    const other = (await seedAttendanceTenant(db.database, false)).org;
    await db.database.pool.query(
      "insert into flow_features(organization_id,enabled) values($1,true),($2,true) on conflict(organization_id) do update set enabled=true",
      [org, other],
    );
    const node = (
      id: string,
      type: string,
      data: Record<string, unknown> = {},
    ) => ({ id, type, label: id, position: { x: 0, y: 0 }, data });
    const edge = (source: string, target: string, port = "next") => ({
      id: source + "-" + port,
      source,
      target,
      port,
    });
    const graph = {
      nodes: [
        node("start", "start"),
        node("menu", "menu", {
          text: "Escolha",
          menuConfigVersion: 2,
          maxAttempts: 3,
          errorMessage: "Tente novamente",
          variable: "choice",
          choiceStorage: "LABEL",
          options: [
            { value: "1", label: "Suporte" },
            { value: "2", label: "Vendas" },
          ],
        }),
        node("end", "end"),
      ],
      edges: [
        edge("start", "menu"),
        edge("menu", "end", "option-1"),
        edge("menu", "end", "option-2"),
        edge("menu", "end", "exhausted"),
      ],
    };
    expect(validateAutomationGraph(graph)).toEqual([]);
    const svc = createAutomationService({ transact: db.transact });
    const { id } = await svc.create(org, { name: "Menu de teste", graph });
    const session = createAutomationService({ transact: db.transact });
    const draft = await session.get(org, id);
    expect(draft.activeVersion).toBeNull();
    expect(draft.draft.graph).toEqual(graph);
    const input = { text: "Oi", replies: ["0", "2"] };
    await expect(session.simulate(other, id, input)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(
      (await session.simulate(org, id, input)).state.variables.choice,
    ).toBe("Vendas");
    const updated = structuredClone(graph);
    updated.nodes[1]!.data.choiceStorage = "NONE";
    await session.save(org, id, {
      name: "Menu de teste",
      revision: 1,
      graph: updated,
    });
    expect(
      (await svc.simulate(org, id, input)).state.variables.choice,
    ).toBeUndefined();
    expect((await svc.get(org, id)).draft.revision).toBe(2);
  } finally {
    await db.dispose();
  }
}, 60000);

import { seedMetaConnection } from "./helpers/meta-fixture.js";
it("saves Meta flow drafts only for a local non-revoked public connection and blocks publication", async () => {
  const db = await attendanceDatabase();
  try {
    const a = await seedAttendanceTenant(db.database, false),
      b = await seedAttendanceTenant(db.database, false);
    await db.database.pool.query(
      "insert into flow_features(organization_id,enabled) values($1,true),($2,true) on conflict(organization_id) do update set enabled=true",
      [a.org, b.org],
    );
    const id = randomUUID();
    await seedMetaConnection(db.database.pool, {
      org: a.org,
      channel: a.channel,
      id,
    });
    const svc = createAutomationService({ transact: db.transact });
    const draft = (connectionId: string) => {
      const node = (
        id: string,
        type: string,
        data: Record<string, unknown> = {},
      ) => ({ id, type, label: id, data, position: { x: 0, y: 0 } });
      const edge = (source: string, target: string, port: string) => ({
        id: port,
        source,
        target,
        port,
      });
      return {
        name: "Prévia",
        graph: {
          nodes: [
            node("start", "start"),
            node("form", "whatsapp-flow", {
              flowVersion: 1,
              connectionId,
              flowId: "12345",
              screen: "INICIO",
              body: "Olá",
              cta: "Abrir",
            }),
            node("end", "end"),
          ],
          edges: [
            edge("start", "form", "next"),
            ...["completed", "error", "timeout"].map((p) =>
              edge("form", "end", p),
            ),
          ],
        },
      };
    };
    const invalid = { code: "AUTOMATION_META_CONNECTION_UNAVAILABLE" };
    await expect(svc.create(b.org, draft(id))).rejects.toMatchObject(invalid);
    await expect(svc.create(a.org, draft(a.channel))).rejects.toMatchObject(
      invalid,
    );
    const item = await svc.create(a.org, draft(id));
    expect((await svc.get(a.org, item.id)).draft.graph).toEqual(
      draft(id).graph,
    );
    await expect(svc.publish(a.org, item.id, 1)).rejects.toMatchObject({
      code: "AUTOMATION_INVALID",
    });
    const pending = await svc.simulate(a.org, item.id, { text: "Oi" });
    expect(pending.flowWait?.field).toBe("resposta");
    const simulated = await svc.simulate(a.org, item.id, {
      text: "Oi",
      events: [
        {
          type: "FLOW_REPLY",
          nodeId: "form",
          waitId: pending.flowWait!.waitId,
          fields: { resposta: "ok" },
        },
      ],
    });
    expect(simulated.state.variables.respostaFlow).toBe("ok");
    await expect(
      svc.simulate(b.org, item.id, { text: "Oi" }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await db.database.pool.query(
      "update meta_connections set status='REVOKED',encrypted_token=null where id=$1",
      [id],
    );
    await expect(
      svc.simulate(a.org, item.id, { text: "Oi" }),
    ).rejects.toMatchObject(invalid);
    await expect(
      svc.save(a.org, item.id, { ...draft(id), revision: 1 }),
    ).rejects.toMatchObject(invalid);
    await svc.save(a.org, item.id, { ...draft(""), revision: 1 });
    expect((await svc.get(a.org, item.id)).draft.revision).toBe(2);
  } finally {
    await db.dispose();
  }
}, 60000);

import {readApiInventory,adaptApiMethods} from '../../../web/src/automations/ligo.js'
if(process.env.LIGO_R2)it('matches 33 API v2 methods by ID across all 35 diagrams without importing requests',()=>{
 const read=(path:string)=>readFileSync(join(process.env.LIGO_R2!,path+'.json'),'utf8')
 const inventory=read('inventario')
 const drafts=['01_Construtora','02_JRC','03_Agencia'].flatMap(dir=>{
  const maps=parseLigo(read(dir+'/mapa')),methods=readApiInventory(inventory,maps)
  return maps.map(map=>adaptApiMethods(buildLigoDraft(map,false),methods))
 })
 expect(drafts).toHaveLength(35)
 const calls=drafts.flatMap(g=>g.nodes.filter(n=>n.type==='http'))
 expect(calls.filter(n=>n.data.method==='POST')).toHaveLength(30)
 expect(calls.filter(n=>n.data.method==='GET')).toHaveLength(3)
 for(const node of calls){
  expect(node.data).toMatchObject({url:'',credentialId:'',queryParameters:{},retryAttempts:0})
  if(node.data.method==='POST')expect(node.data).toMatchObject({bodyJson:'{}',headers:{}})
 }
})

if(process.env.JRC_REVIEW_MAPS)it('persists and reopens all sanitized visual maps without enabling any automation',async()=>{
 const db=await attendanceDatabase()
 try{
  const left=(await seedAttendanceTenant(db.database,false)).org
  const right=(await seedAttendanceTenant(db.database,false)).org
  await db.database.pool.query("insert into flow_features(organization_id,enabled) values($1,true),($2,true) on conflict(organization_id) do update set enabled=true",[left,right])
  const svc=createAutomationService({transact:db.transact})
  let nodes=0,edges=0,groups=0,visible=0,trials=0
  for(const key of ['lens','ativa','medical','financeiro','samaritano']){
   const [org,other]=key==='samaritano'?[right,left] as const:[left,right] as const
   const maps=parseLigo(readFileSync(join(process.env.JRC_REVIEW_MAPS!,key,'mapa.json'),'utf8'))
   const batch=maps.map(d=>({name:d.name,graph:buildLigoDraft(d,false),ligo:{bot:maps[0]!.root,group:d.root,revision:'visual1'}}))
   const first=await svc.importLigo(org,batch)
   const again=await svc.importLigo(org,batch)
   expect(first.data.map(a=>a.id)).toEqual(again.data.map(a=>a.id))
   for(const row of again.data){
    const saved=await svc.get(org,row.id)
    await expect(svc.get(other,row.id)).rejects.toMatchObject({statusCode:404})
    const diagram=maps.find(d=>d.root===row.group)!
    expect(saved.draft.graph).toEqual(buildLigoDraft(diagram,false))
    visible+=reviewTopology(diagram).routes.size
    for(const source of diagram.nodes.filter(n=>n.type==='Menu'&&n.fields.length>=4)){
      const trial=await svc.create(org,{name:'Ensaio '+(++trials),graph:prepareMenuRoute(source)})
      expect((await svc.validate(org,trial.id)).valid).toBe(true)
      expect((await svc.get(org,trial.id)).activeVersion).toBeNull()
      await expect(svc.get(other,trial.id)).rejects.toMatchObject({statusCode:404})
    }
    expect(saved.activeVersion).toBeNull()
    expect(validateAutomationGraph(saved.draft.graph).length).toBeGreaterThan(0)
    nodes+=saved.draft.graph.nodes.length;edges+=saved.draft.graph.edges.length;groups++
   }
  }
  expect([nodes,edges,groups,visible,trials]).toEqual([445,396,17,242,20])
 }finally{await db.dispose()}
},90000)
import {applyReviewPlan,readReviewPlan,prepareQueryRoute,prepareFormRoute} from '../../../web/src/automations/ligo-review-plan.js'
if(process.env.JRC_REVIEW_MAPS)it('persists reviewed plans and isolated response drafts without activating a channel',async()=>{
 const db=await attendanceDatabase()
 try{
  const left=(await seedAttendanceTenant(db.database,false)).org
  const right=(await seedAttendanceTenant(db.database,false)).org
  await db.database.pool.query("insert into flow_features(organization_id,enabled) values($1,true),($2,true) on conflict(organization_id) do update set enabled=true",[left,right])
  const svc=createAutomationService({transact:db.transact})
  let drafts=0,trials=0,forms=0,modern=false
  for(const key of ['lens','ativa','medical','financeiro','samaritano']){
   const [org,other]=key==='samaritano'?[right,left] as const:[left,right] as const
   const load=(file:string)=>readFileSync(join(process.env.JRC_REVIEW_MAPS!,key,file+'.json'),'utf8')
   const maps=parseLigo(load('mapa')),plan=readReviewPlan(load('revisao'),maps)
   modern ||= plan.items.some(r=>r.kind==='APIV2'&&!!r.profile)
   for(const r of plan.items)if(r.kind==='Form'){
    const graph=prepareFormRoute(r)
    const draft=await svc.create(org,{name:'Form '+(++forms),graph})
    await expect(svc.get(other,draft.id)).rejects.toMatchObject({statusCode:404})
    const saved=await svc.get(org,draft.id)
    expect(saved.activeVersion).toBeNull()
    expect(saved.draft.graph).toEqual(graph)
    expect((await svc.validate(org,draft.id)).valid).toBe(true)
   }
   const batch=maps.map(d=>({name:d.name,graph:applyReviewPlan(buildLigoDraft(d,false),d,plan),ligo:{bot:maps[0]!.root,group:d.root,revision:'contracts1'}}))
   const imported=await svc.importLigo(org,batch)
   expect((await svc.importLigo(org,batch)).data).toEqual(imported.data)
   for(const row of imported.data){
    const saved=await svc.get(org,row.id)
    await expect(svc.get(other,row.id)).rejects.toMatchObject({statusCode:404})
    expect(saved.draft.graph).toEqual(batch.find(x=>x.ligo.group===row.group)!.graph)
    expect(saved.activeVersion).toBeNull()
    expect((await svc.validate(org,row.id)).valid).toBe(false)
    drafts++
   }
   for(const r of plan.items)if(r.kind==='APIV2'&&r.purpose!=='CONTEXT'){
    const graph=prepareQueryRoute(r)
    const draft=await svc.create(org,{name:'API '+(++trials),graph})
    await expect(svc.get(other,draft.id)).rejects.toMatchObject({statusCode:404})
    expect((await svc.get(org,draft.id)).draft.graph).toEqual(graph)
    await expect(svc.publish(org,draft.id,1)).rejects.toMatchObject({code:'AUTOMATION_INVALID'})
   }
  }
  expect([drafts,trials,forms]).toEqual([17,8,modern?14:0])
 }finally{await db.dispose()}
},90000)
