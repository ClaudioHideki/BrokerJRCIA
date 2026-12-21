import { expect, test } from "@playwright/test";
import { signIn } from "./helpers.js";
import { randomBytes } from "node:crypto";
test("imports, edits and reopens an R2 draft without publishing", async ({
  page,
}) => {
  test.setTimeout(90000);
  await signIn(page);
  const bot = randomBytes(12).toString("hex"),
    child = randomBytes(12).toString("hex");
  const raw = JSON.stringify([
    {
      bot: "Demo",
      nav: "",
      nodes: [
        { id: bot, type: "StartPoint", fields: [] },
        { id: child, type: "Script", fields: ["Privado", "sentinela-local"] },
      ],
      edges: [[bot, "Edge from " + bot + " to " + child]],
    },
  ]);
  const uploads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/v1/automations") && r.method() !== "GET")
      uploads.push(r.url() + " " + r.postData());
  });
  async function open() {
    await page.goto("/automations/new");
    await page
      .getByRole("button", { name: "Revisar mapa da Ligo (R2)" })
      .click();
    await page.getByLabel("Mapa da Ligo").setInputFiles({
      name: "mapa.json",
      mimeType: "application/json",
      buffer: Buffer.from(raw),
    });
    await page.getByRole("button", { name: "Criar rascunho da Ligo" }).click();
    await expect(page).toHaveURL(/automations\/[a-f0-9-]+\/edit/);
  }
  await open();
  const url = page.url();
  await page
    .getByRole("button", { name: "Configurar Revisar · Script 2" })
    .click();
  await page.getByLabel("Nome do bloco").fill("Pendente de revisão");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(
    page.getByText("Rascunho salvo.", { exact: true }),
  ).toBeVisible();
  await open();
  expect(page.url()).toBe(url);
  await expect(
    page.getByRole("button", { name: "Configurar Pendente de revisão" }),
  ).toBeVisible();
  expect(uploads.join(" ")).not.toMatch(/sentinela-local|\/publish|\/bindings/);
});

test("persists a confirmed condition without importing inventory literals", async ({
  page,
}) => {
  test.setTimeout(90000);
  await signIn(page);
  const id = () => randomBytes(12).toString("hex");
  const a = id(),
    b = id(),
    c = id(),
    d = id();
  const map = [
    {
      bot: "Demo",
      nav: "",
      nodes: [a, b, c, d].map((id, i) => ({
        id,
        type: ["StartPoint", "Conditional", "Text", "Text"][i],
        fields: [],
      })),
      edges: [
        [a, b],
        [b, c],
        [b, d],
      ].map(([s, t]) => [id(), "Edge from " + s + " to " + t]),
    },
  ];
  const inventory = [
    {
      tipo: "Conditional",
      diagrama: 0,
      id: b,
      quantidade: 1,
      comparacoes: [
        {
          ordem: 1,
          operador: "==",
          variavel: "original_field",
          valor: "original_value",
          id_destino: c,
        },
      ],
    },
  ];
  const bodies: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") bodies.push(r.url() + " " + r.postData());
  });
  await page.goto("/automations/new");
  await page.getByRole("button", { name: "Revisar mapa da Ligo (R2)" }).click();
  const upload = (label: string, data: unknown) =>
    page.getByLabel(label).setInputFiles({
      name: "sample.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(data)),
    });
  await upload("Mapa da Ligo", map);
  await page.getByText("Simular condições do inventário").click();
  await upload("Inventário R2", inventory);
  await page.getByLabel("Variável no Broker").fill("message");
  await page.getByLabel("Valor literal no Broker").fill("sim");
  await page.getByLabel("Destino se não corresponder").selectOption(d);
  await page.getByRole("button", { name: "Aplicar condição à prévia" }).click();
  await expect(page.getByText("Conditional → condition")).toBeVisible();
  if (process.env.JRC_VISUAL_DIR)
    await page
      .getByRole("group", { name: "Adaptar para condição do Broker" })
      .screenshot({
        path:
          process.env.JRC_VISUAL_DIR +
          "/condicao" +
          (page.viewportSize()!.width < 680 ? "-mobile" : "") +
          ".png",
        mask: [
          page.getByText(/Se igual, seguir para/),
          page.getByLabel("Destino se não corresponder"),
        ],
        maskColor: "#dfe8f1",
      });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Criar rascunho da Ligo" }).click();
  await expect(page).toHaveURL(/automations\/[a-f0-9-]+\/edit/);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Configurar Condição · message" }),
  ).toBeVisible();
  expect(bodies.join(" ")).not.toMatch(
    /original_field|original_value|\/publish|\/bindings/,
  );
  expect(bodies.join(" ")).toContain('"operator":"equals"');
});
test('traces the visible menu path and saves an isolated rehearsal without publishing',async({page})=>{
 test.setTimeout(90000)
 await signIn(page)
 await page.goto('/automations/new')
 await page.getByRole('button',{name:'Revisar mapa da Ligo (R2)'}).click()
 const id=()=>randomBytes(12).toString('hex'),start=id(),menu=id(),survey=id()
 const raw=[{bot:'Demo',nav:'',nodes:[{type:'StartPoint',fields:[],id:start},{type:'Menu',fields:['Menu','Escolha','Pedidos','Suporte'],id:menu},{type:'Nps',fields:[],id:survey}],
 edges:[[id(),'Edge from '+start+' to '+menu],[id(),'Edge from '+menu+' to '+survey]]}]
 await page.getByLabel('Mapa da Ligo').setInputFiles({name:'mapa.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))})
 await page.getByText('Conferir caminhos',{exact:false}).click()
 await page.getByLabel('Destino para revisão').selectOption(survey)
 await page.getByRole('button',{name:'1 · StartPoint',exact:true}).click()
 await expect(page.getByLabel('Buscar bloco por tipo')).toHaveValue(start)
 await page.getByRole('button',{name:'Limpar filtro de blocos'}).click()
 await expect(page.getByRole('button',{name:'Criar ensaio de menu'})).toHaveCount(0)
 await page.getByLabel('Incluir textos literais').check()
 const body=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/v1/automations'))
 await page.getByRole('button',{name:'Criar ensaio de menu'}).click()
 const payload=(await body).postDataJSON()
 expect(payload.ligo).toBeUndefined()
 expect(JSON.stringify(payload)).not.toContain(menu)
 await expect(page).toHaveURL(/automations\/[a-f0-9-]+\/edit/)
 await page.reload()
 await expect(page.getByRole('button',{name:'Configurar Ensaio de menu'})).toBeVisible()
})
test('prepares a reviewed API and native transform without importing source code',async({page})=>{
 await signIn(page)
 await page.goto('/automations/new')
 await page.getByRole('button',{name:'Revisar mapa da Ligo (R2)'}).click()
 const root=randomBytes(12).toString('hex'),a=randomBytes(12).toString('hex'),b=randomBytes(12).toString('hex')
 const file=(name:string,value:unknown)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))})
 const raw=[{bot:'Demo',nav:'',nodes:[{id:root,type:'StartPoint',fields:[]},{id:a,type:'APIV2',fields:[]},{id:b,type:'Script',fields:['sentinela']}],edges:[[a,'Edge from '+root+' to '+a],[b,'Edge from '+a+' to '+b]]}]
 await page.getByLabel('Mapa da Ligo').setInputFiles(file('mapa.json',raw))
 const items=[{id:a,group:root,kind:'APIV2',purpose:'LOOKUP',method:'POST',timeout:10},{id:b,group:root,kind:'Script',purpose:'PHONE_BR'}]
 const upload=page.getByLabel('Plano de revisão')
 await upload.setInputFiles(file('revisao.json',{version:1,bot:root,items,code:'no'}))
 await expect(page.getByText('Confira o bot, os blocos e os destinos do arquivo.')).toBeVisible()
 await upload.setInputFiles(file('revisao.json',{version:1,bot:root,items}))
 await expect(page.getByText('POST · 10 s',{exact:false})).toBeVisible()
 const types=page.getByRole('group',{name:'Filtrar por tipo de contrato'})
 await types.getByRole('button',{name:'Scripts · 1'}).click()
 await expect(page.getByRole('button',{name:'Criar ensaio de API'})).toHaveCount(0)
 await types.getByRole('button',{name:'APIs · 1'}).click()
 await expect(page.getByRole('button',{name:'Criar ensaio de API'})).toBeVisible()
 await page.getByLabel('Aplicar adaptações revisadas').check()
 const sent=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/v1/automations'))
 await page.getByRole('button',{name:'Criar rascunho da Ligo'}).click()
 const payload=(await sent).postDataJSON()
 expect(payload.graph.nodes[1].data).toMatchObject({method:'POST',timeoutMs:10000,url:'',credentialId:''})
 expect(payload.graph.nodes[2].data.operation).toBe('PHONE_BR')
 expect(JSON.stringify(payload)).not.toContain('sentinela')
 await expect(page).toHaveURL(/automations\/[a-f0-9-]+\/edit/)
 await page.reload()
 await expect(page.getByRole('button',{name:/Configurar Telefone sem DDI/})).toBeVisible()
})
test('previews a multi-question form and reopens the isolated rehearsal',async({page})=>{
 await signIn(page)
 await page.goto('/automations/new')
 await page.getByRole('button',{name:'Revisar mapa da Ligo (R2)'}).click()
 const root=randomBytes(12).toString('hex'),a=randomBytes(12).toString('hex'),b=randomBytes(12).toString('hex')
 const file=(name:string,value:unknown)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))})
 const raw=[{bot:'Demo',nav:'',nodes:[{id:root,type:'StartPoint',fields:[]},{id:a,type:'Form',fields:['sentinela']},{id:b,type:'Text',fields:[]}],edges:[[a,'Edge from '+root+' to '+a],[b,'Edge from '+a+' to '+b]]}]
 await page.getByLabel('Mapa da Ligo').setInputFiles(file('mapa.json',raw))
 const items=[{id:a,group:root,kind:'Form',purpose:'QUESTIONS',questions:[{variable:'captura_email',text:'Qual é o e-mail?',inputType:'email'},{variable:'captura_nome',text:'Nome?',inputType:'text'}]}]
 await page.getByLabel('Plano de revisão').setInputFiles(file('revisao.json',{version:1,bot:root,items}))
 await page.getByLabel('Aplicar adaptações revisadas').check()
 await expect(page.getByText('Form → input')).toHaveCount(2)
 await expect(page.getByText('captura_email · EMAIL · 3 tentativas')).toBeVisible()
 const panel=page.getByRole('region',{name:'Contratos e rotas'})
 if(process.env.JRC_VISUAL_DIR)await panel.screenshot({path:process.env.JRC_VISUAL_DIR+'/formulario'+(page.viewportSize()!.width<680?'-mobile':'')+'.png'})
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true)
 const sent=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/v1/automations'))
 await page.getByRole('button',{name:'Criar ensaio de formulário'}).click()
 const payload=(await sent).postDataJSON()
 expect(payload.ligo).toBeUndefined()
 expect(JSON.stringify(payload)).not.toContain('sentinela')
 expect(payload.graph.nodes.filter((n:{type:string})=>n.type==='input')).toHaveLength(2)
 await expect(page).toHaveURL(/automations\/[a-f0-9-]+\/edit/)
 await page.reload()
 await expect(page.getByRole('button',{name:/Configurar Pergunta · email/})).toBeVisible()
})

test('persists explicitly reviewed menu destinations across reload',async({page})=>{
 test.setTimeout(90000)
 await signIn(page)
 await page.goto('/automations/new')
 await page.getByRole('button',{name:'Revisar mapa da Ligo (R2)'}).click()
 const id=()=>randomBytes(12).toString('hex'),start=id(),menu=id(),one=id(),two=id()
 const nodes=[{type:'StartPoint',fields:[],id:start},{type:'Menu',fields:['Menu','Escolha','Obras','Prazos'],id:menu},
   {type:'Text',fields:['Text','Primeira rota'],id:one},{type:'Text',fields:['Text','Segunda rota'],id:two}]
 const edges=[[start,menu],[menu,two],[menu,one]].map(([from,to])=>[id(),'Edge from '+from+' to '+to])
 await page.getByLabel('Mapa da Ligo').setInputFiles({name:'mapa.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify([{bot:'Demo',nav:'',nodes,edges}]))})
 await page.getByLabel('Incluir textos literais').check()
 const choices=page.getByLabel(/Saída do menu/)
 await expect(choices).toHaveCount(2)
 await choices.first().selectOption('option-2')
 await choices.last().selectOption('option-1')
 await expect(page.getByText('Destinos do menu · 0 de 2 por revisar')).toBeVisible()
 await page.getByRole('button',{name:'Criar rascunho da Ligo'}).click()
 await expect(page).toHaveURL(/automations\/[a-f0-9-]+\/edit/)
 await page.reload()
 await page.getByRole('button',{name:'Configurar Menu 2',exact:true}).click()
 await expect(page.getByLabel('Destino Opção 1',{exact:true})).toHaveValue(one)
 await expect(page.getByLabel('Destino Opção 2',{exact:true})).toHaveValue(two)
})

test("R2 map keeps zoom reachable, opens a child and returns to its parent", async ({page})=>{
  test.setTimeout(90000);
  await signIn(page);
  const id=()=>randomBytes(12).toString("hex"),root=id(),child=id();
  const raw=[
    {bot:"Demo",nav:"",nodes:[{id:root,type:"StartPoint",fields:[]},{id:child,type:"Group",fields:[]}],edges:[[id(),"Edge from "+root+" to "+child]]},
    {bot:"Demo",nav:"Demo / Grupo exemplo",nodes:[{id:child,type:"StartPoint",fields:[]}],edges:[]}
  ];
  await page.goto("/automations/new");
  await page.getByRole("button",{name:"Revisar mapa da Ligo (R2)"}).click();
  await page.getByLabel("Mapa da Ligo").setInputFiles({name:"mapa.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(raw))});
  await page.getByText("Importar mapa com títulos e opções",{exact:true}).click();
  const diagrams=page.getByRole("button",{name:"Diagramas 2",exact:true});
  await expect(diagrams).toBeVisible();
  const parent=page.url();
  for(const size of [{width:1366,height:800},{width:319,height:524}]){
    await page.setViewportSize(size);
    const controls=page.getByRole("button",{name:"Visão geral",exact:true});
    await expect.poll(async()=>{
      const top=await diagrams.boundingBox(),bottom=await controls.boundingBox();
      return !!top&&!!bottom&&top.y+top.height<bottom.y&&bottom.y+bottom.height<=size.height;
    }).toBe(true);
    await controls.click({timeout:5000});
    const more=page.getByRole('button',{name:'Mais',exact:true});
    if(size.width<1160)await more.click({timeout:5000});
    await page.getByRole('button',{name:'Variáveis',exact:true}).click({timeout:5000});
    await expect(page.getByRole('searchbox',{name:'Buscar em Variáveis'})).toBeVisible();
    await page.getByRole('button',{name:'Fechar painel',exact:true}).click();
    if(size.width<1160)await more.click({timeout:5000});
    await page.getByRole('button',{name:'Personalizar editor',exact:true}).click({timeout:5000});
    await page.getByRole('button',{name:'Compacto',exact:true}).click();
    await expect(page.getByRole('button',{name:'Compacto',exact:true})).toHaveAttribute('aria-pressed','true');
    await page.getByRole('button',{name:'Fechar personalização'}).click();
  }
  await diagrams.click();
  await page.getByRole("link",{name:/↳ .*Grupo exemplo/}).click();
  await expect(page.getByText("1 bloco · 0 conexões",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Principal",exact:true}).click();
  await expect(page).toHaveURL(parent);
  await expect(page.getByRole("link",{name:"Abrir grupo Grupo exemplo",exact:true})).toBeAttached();
});
