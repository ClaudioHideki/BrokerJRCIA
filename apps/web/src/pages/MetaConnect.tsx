import { useLayoutEffect, useRef, useState } from "react";
import {channelSetupNavigation} from "../channels/setup-navigation.js";
import { Link } from "react-router";
import { useApiClient, useSession } from "../auth/SessionProvider.js";

import {MetaInboxes,type Inbox} from "./MetaInboxes.js";
interface Connection {
  id: string;
  channelId: string;
  wabaId: string;
  phoneNumberId: string;
  status: "PENDING" | "READY" | "REVOKED";
  pending: string[];
  partnerMode?: "VERIFY" | "LIVE";
  managementEvents?: Array<{field:string;receivedAt:string}>;
}
interface Signup {
  state: string;
  expiresAt: string;
  appId: string;
  configId: string;
  graphVersion: string;
}
interface CanonicalMetaSetup { provider: "META"; action: Signup & { type: "EMBEDDED_SIGNUP" } }
interface FacebookSdk {
  init(options: {
    appId: string;
    version: string;
    cookie: boolean;
    xfbml: boolean;
  }): void;
  login(
    callback: (response: { authResponse?: { code?: string } }) => void,
    options: Record<string, unknown>,
  ): void;
}
declare global {
  interface Window {
    FB?: FacebookSdk;
  }
}
let sdkFlight: Promise<FacebookSdk> | undefined;
export function loadFacebookSdk(): Promise<FacebookSdk> {
  if (window.FB) return Promise.resolve(window.FB);
  return (sdkFlight ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://connect.facebook.net/pt_BR/sdk.js";
    script.async = true;
    const failed = () => {
      clearTimeout(timer);
      sdkFlight = undefined;
      script.remove();
      reject(new Error("Não foi possível carregar a conexão Meta."));
    };
    const timer = setTimeout(failed, 20_000);
    script.onload = () => {
      if(!window.FB) return failed();
      clearTimeout(timer);
      resolve(window.FB);
    };
    script.onerror = failed;
    document.head.append(script);
  }));
}
const pendingLabels: Record<string, string> = {
  PHONE_REGISTRATION_REQUIRED: "Registrar o número",
  META_PAYMENT_METHOD_REQUIRED: "Configurar pagamento na Meta",
  META_BUSINESS_REVIEW_REQUIRED: "Concluir análise da empresa na Meta",
  WEBHOOK_SUBSCRIPTION_REQUIRED: "Concluir assinatura dos eventos",
  META_PERMISSION_REMOVAL_EXTERNAL:
    "Revisar permissões do aplicativo nas configurações Meta",
  META_HEALTH_UNAVAILABLE: "Verificar disponibilidade do número na Meta",
  META_ACCOUNT_HEALTH_REVIEW_REQUIRED: "Verificar restrições de envio na Meta",
  META_AUTHORIZATION_RECHECK_REQUIRED: "Consultar novamente a autorização na Meta",
};
const partnerLabels = {
  NEEDS_ACCESS: "Falta configurar a credencial de envio do aplicativo responsável.",
  NEEDS_ROUTING: "Credencial do parceiro confirmada. Confira na Meta quem recebe as mensagens deste número.",
  UNVERIFIED: "Não foi possível validar o aplicativo, as permissões e o número. O envio continua sem confirmação.",
  VERIFY: "Aplicativo e permissões confirmados. O receptor ainda está em teste.",
  LIVE: "Aplicativo, permissões e roteamento confirmados. Confira a entrega no WhatsApp.",
};
const managementLabels:Record<string,string>={
 account_update:'Conta atualizada',account_review_update:'Análise da conta atualizada',
 phone_number_name_update:'Nome do número atualizado',phone_number_quality_update:'Qualidade do número atualizada',
 business_capability_update:'Capacidade da conta atualizada',message_template_status_update:'Estado de template atualizado',
 message_template_quality_update:'Qualidade de template atualizada',
};
export function MetaConnectPage() {
  const client = useApiClient();
  const { session, tenantRevision } = useSession();
  const organizationId = session?.activeOrganization.id;
  const [boxes,setBoxes]=useState<Inbox[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [configured, setConfigured] = useState(false);
  const [query,setQuery]=useState("");
  const [status,setStatus]=useState("");
  const filtered=connections.filter(c=>(!status||status===c.status)&&[c.phoneNumberId,c.wabaId].some(value=>value?.includes(query.trim())));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [signup, setSignup] = useState<Signup | null>(null);
  const version = useRef(0);
  const stop = useRef<(() => void) | null>(null);
  const canManage =
    session?.activeOrganization.role === "OWNER" ||
    session?.activeOrganization.role === "ADMIN";
  async function load(current = version.current, signal?: AbortSignal) {
    if (current !== version.current) return;
    const data = await client.request<{
      configured: boolean;
      connections: Connection[];inboxes?:Inbox[];
    }>("/v1/meta-onboarding", signal ? { signal } : undefined);
    if (current === version.current) {
      setConfigured(data.configured);
      setConnections(data.connections);setBoxes(data.inboxes??[]);
    }
  }
  useLayoutEffect(() => {
    const controller = new AbortController();
    const current = ++version.current;
    setConfigured(false);
    setConnections([]);setBoxes([]);
    setQuery("");setStatus("");
    setSignup(null);
    setError("");
    setNotice("");
    setLoading(true);
    setBusy(false);
    stop.current?.();
    if (canManage)
      void load(current, controller.signal)
        .catch(() => {
          if (current === version.current)
            setError("Não foi possível consultar suas conexões oficiais.");
        })
        .finally(() => {
          if (current === version.current) setLoading(false);
        });
    else setLoading(false);
    return () => {
      version.current++;
      controller.abort();
      stop.current?.();
    };
  }, [client, tenantRevision, canManage, organizationId]);
  async function action(operation: (current: number) => Promise<void>) {
    const current = version.current;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation(current);
    } catch {
      if (current === version.current)
        setError(
          "Não foi possível concluir. Verifique as pendências ou tente novamente.",
        );
    } finally {
      if (current === version.current) setBusy(false);
    }
  }
  function authorize() {
    if (!signup || !window.FB || busy) return;
    const current = version.current;
    setBusy(true);
    setError("");
    setNotice("");
    let code: string | undefined;
    let assets: { wabaId: string; phoneNumberId: string } | undefined;
    let completing = false;
    let ended = false;
    const cleanup = () => {
      ended = true;
      window.removeEventListener("message", receive);
      clearTimeout(timer);
      stop.current = null;
    };
    const complete = () => {
      if (!code || !assets || completing || ended || current !== version.current) return;
      completing = true;
      cleanup();
      // Completion consumes state even if Graph fails; retry must start a new authorization.
      setSignup(null);
      void action(async () => {
        await client.request("/v1/meta-onboarding/complete", {
          method: "POST",
          body: JSON.stringify({ state: signup.state, code, ...assets }),
        });
        if (current !== version.current) return;
        setSignup(null);
        await load(current);
        if (current === version.current)
          setNotice(
            "Autorização recebida. Confira as etapas restantes para ativar o número.",
          );
      });
    };
    const receive = (event: MessageEvent) => {
      if (
        !["https://www.facebook.com", "https://facebook.com"].includes(
          event.origin,
        )
      )
        return;
      let data: unknown;
      try {
        data =
          typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      const item = data as {
        type?: string;
        event?: string;
        data?: { waba_id?: string; phone_number_id?: string };
      };
      if(item?.type==='WA_EMBEDDED_SIGNUP' && ['CANCEL','ERROR'].includes(item.event??'')) {
        finishAttempt(item.event==='ERROR'?'A Meta não concluiu a autorização. Inicie novamente.':undefined);
        return;
      }
      if (
        item?.type === "WA_EMBEDDED_SIGNUP" &&
        item.event === "FINISH" &&
        /^\d+$/.test(item.data?.waba_id ?? "") &&
        /^\d+$/.test(item.data?.phone_number_id ?? "")
      ) {
        assets = {
          wabaId: item.data!.waba_id!,
          phoneNumberId: item.data!.phone_number_id!,
        };
        complete();
      }
    };
    const finishAttempt = (message?:string) => {
      if(ended || current!==version.current) return;
      cleanup();setBusy(false);setSignup(null);
      if(message) setError(message);
      else setNotice('Autorização cancelada. Seus ativos permanecem na Meta.');
    };
    const timer = setTimeout(() => {
      cleanup();
      if (current === version.current) {
        setBusy(false);
        setSignup(null);
        setError("Autorização não concluída no prazo. Inicie novamente.");
      }
    }, 180_000);
    window.addEventListener("message", receive);
    stop.current = cleanup;
    try { window.FB.login(
      (response) => {
        if (ended || current !== version.current) return;
        code = response.authResponse?.code;
        if (!code) {
          finishAttempt();
          return;
        }
        complete();
      },
      {
        config_id: signup.configId,
        response_type: "code",
        override_default_response_type: true,
        extras: { setup: {}, sessionInfoVersion: "3" },
      },
    ); } catch {finishAttempt('Não foi possível abrir a janela da Meta. Inicie novamente.');}
  }
  const ready = connections.filter(connection => connection.status === "READY");
  const target = ready.length === 1 ? encodeURIComponent(ready[0]!.channelId) : "all";
  return (
    <section className="page-content">
      <div className="page-heading">
        <div>
          <h1>WhatsApp oficial</h1>
          <p>
            Conecte os ativos da sua empresa ao aplicativo JRC com autorização
            da Meta.
          </p>
        </div>
        <Link className="button button--primary" to={"/mensagens?meta="+target}>
          Abrir conversas
        </Link>
      </div>
      {!canManage ? (
        <div className="state-card">
          Somente o proprietário ou administrador da empresa pode gerenciar a
          autorização Meta.
        </div>
      ) : (
        <>
          {error && (
            <p className="notice notice--error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="notice">
              {notice}
            </p>
          )}
          <section className="panel">
            <h2>Conectar uma conta</h2>
            <p>
              Entre na Meta, escolha a empresa e autorize o número. Os ativos
              continuam pertencendo à sua empresa.
            </p>
            {loading ? (
              <p role="status">Consultando configuração…</p>
            ) : !configured ? (
              <p>
                A conexão oficial está aguardando configuração do aplicativo
                JRC. Entre em contato com o suporte.
              </p>
            ) : signup ? (
              <button
                className="button button--primary"
                disabled={busy}
                onClick={authorize}
              >
                {busy ? "Aguardando Meta…" : "Continuar na Meta"}
              </button>
            ) : (
              <button
                className="button button--primary"
                disabled={busy}
                onClick={() =>
                  void action(async (current) => {
                    const [setup, sdk] = await Promise.all([
                      client.request<CanonicalMetaSetup>("/v1/channels", {
                        method: "POST",
                        headers: { "Idempotency-Key": crypto.randomUUID() },
                        body: JSON.stringify({ provider: "META" }),
                      }),
                      loadFacebookSdk(),
                    ]);
                    const ready = 'action' in setup ? setup.action : setup as unknown as Signup;
                    if (current !== version.current) return;
                    sdk.init({
                      appId: ready.appId,
                      version: ready.graphVersion,
                      cookie: false,
                      xfbml: false,
                    });
                    setSignup(ready);
                  })
                }
              >
                {busy ? "Preparando…" : "Preparar conexão oficial"}
              </button>
            )}
          </section>
          <section
            className="panel meta-connection-guide"
            aria-labelledby="meta-connection-guide-title"
          >
            <h2 id="meta-connection-guide-title">
              Como funciona a conexão oficial
            </h2>
            <p>
              Após a liberação do aplicativo JRC, o responsável pela empresa
              realiza a autorização na janela da Meta.
            </p>
            <ol className="meta-connection-steps">
              <li>
                <strong>Autorizar a empresa</strong>
                <p>
                  Entre com seu Facebook e escolha o portfólio empresarial que
                  possui os ativos do WhatsApp.
                </p>
              </li>
              <li>
                <strong>Selecionar o número</strong>
                <p>
                  Selecione ou cadastre a conta WhatsApp Business e o número que
                  será usado no atendimento.
                </p>
              </li>
              <li>
                <strong>Concluir as verificações</strong>
                <p>
                  Conclua a validação do número e as pendências de cadastro,
                  pagamento e permissões apresentadas pela Meta.
                </p>
              </li>
              <li>
                <strong>Validar envio e recebimento</strong>
                <p>
                  Confira a situação da conexão e realize um teste autorizado
                  antes de iniciar o atendimento.
                </p>
              </li>
            </ol>
            <p>
              Os ativos continuam pertencendo à sua empresa. A chave de API JRC
              não substitui esta autorização. Vincular o canal ao JRC Conversa é
              uma etapa adicional de integração.
            </p>
          </section>
          {!loading&&<MetaInboxes key={JSON.stringify([organizationId,tenantRevision,boxes])} boxes={boxes} connections={connections} busy={busy} save={data=>void action(async current=>{
            const result=await client.request<{created?:number}>('/v1/meta-onboarding/inboxes'+('id' in data?'/'+data.id+'/connection':''),{
              method:'id' in data?'PUT':'POST',body:JSON.stringify('id' in data?{connectionId:data.connectionId}:data)
            });
            await load(current);
            if(current===version.current)setNotice('id' in data?'Número vinculado à caixa.':result.created===0?'Caixas já cadastradas.':'Caixas salvas.');
          })}/>}
          <h2>Contas autorizadas</h2>
          {!connections.length && !loading && (
            <p>Nenhuma conta oficial autorizada nesta empresa.</p>
          )}
          {connections.length>0&&<section className="meta-flow-filter" aria-label="Filtros dos números oficiais">
            <label>Pesquisar por ID do número ou WABA<input type="search" maxLength={64} value={query} onChange={e=>setQuery(e.target.value)} /></label>
            <label>Situação da conexão<select value={status} onChange={e=>setStatus(e.target.value)}>
              <option value="">Todas</option><option value="READY">Pronta</option><option value="PENDING">Pendente</option><option value="REVOKED">Desativada</option>
            </select></label>
            <button className="button button--secondary" type="button" onClick={()=>{setQuery("");setStatus("")}}>Limpar filtros</button>
            <span role="status">{filtered.length?filtered.length+" de "+connections.length:"Nenhuma conexão corresponde aos filtros."}</span>
          </section>}
          <ul className="connection-grid meta-official-grid">
            {filtered.map((connection) => (
              <li key={connection.id} className="panel">
                <h3>Número Meta {connection.phoneNumberId}</h3>
                <small>ID do número na API oficial · WABA {connection.wabaId}</small>
                <span
                  className={`status status--${connection.status === "READY" && !connection.partnerMode ? "success" : connection.status === "REVOKED" ? "danger" : "pending"}`}
                >
                  {connection.status === "READY"
                    ? connection.partnerMode === "VERIFY" ? "Cadastro validado · recepção em teste"
                      : connection.partnerMode === "LIVE" ? "Receptor ativo · verificar envio" : "Pronto para envio"
                    : connection.status === "REVOKED"
                      ? "Autorização desativada"
                      : "Etapas pendentes"}
                </span>
                <ul>
                  {connection.pending.map((item) => (
                    <li key={item}>
                      {pendingLabels[item] ?? "Verificar pendência na Meta"}
                    </li>
                  ))}
                </ul>
                <MetaFlowLinks connection={connection}/>
                {!!connection.managementEvents?.length && <details>
                  <summary>Últimos avisos da Meta</summary>
                  <ul>{connection.managementEvents.map(event=><li key={event.field}>
                    {managementLabels[event.field]??'Atualização da Meta'} — recebido em {new Date(event.receivedAt).toLocaleString('pt-BR')}
                  </li>)}</ul>
                  <p>Os avisos não aprovam o envio. A situação é consultada na Meta; templates são verificados novamente antes do envio.</p>
                </details>}
                {connection.status !== "REVOKED" && (
                  <>
                    <div className="dialog-actions">
                      <button
                        className="button button--secondary"
                        disabled={busy}
                        onClick={() =>
                          void action(async (current) => {
                            const result=await client.request<{partnerCheck?:keyof typeof partnerLabels}>(
                              `/v1/meta-onboarding/${connection.id}/refresh`,
                              { method: "POST", body: "{}" },
                            );
                            await load(current);
                            if (current === version.current)
                              setNotice(result?.partnerCheck ? partnerLabels[result.partnerCheck] : "Situação consultada na Meta.");
                          })
                        }
                      >
                        Verificar pendências
                      </button>
                      {connection.status === "READY" && (
                        <Link className="button button--primary" to={"/mensagens?meta="+encodeURIComponent(connection.channelId)}>
                          Conversas e modelos
                        </Link>
                      )}
                      <button
                        className="button button--ghost"
                        disabled={busy}
                        onClick={() =>
                          void action(async (current) => {
                            await client.request(
                              `/v1/meta-onboarding/${connection.id}/revoke`,
                              { method: "POST", body: "{}" },
                            );
                            await load(current);
                            if (current === version.current)
                              setNotice(
                                "Envios desta autorização desativados na JRC. Revise também as permissões na Meta.",
                              );
                          })
                        }
                      >
                        Desativar autorização JRC
                      </button>
                    </div>
                    {connection.pending.includes(
                      "PHONE_REGISTRATION_REQUIRED",
                    ) && (
                      <form
                        className="form-grid"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const form = event.currentTarget;
                          const pin = new FormData(form).get("pin");
                          void action(async (current) => {
                            await client.request(
                              `/v1/meta-onboarding/${connection.id}/register`,
                              { method: "POST", body: JSON.stringify({ pin }) },
                            );
                            if (current !== version.current) return;
                            form.reset();
                            await load(current);
                          });
                        }}
                      >
                        <label>
                          PIN de verificação em duas etapas
                          <input
                            name="pin"
                            type="password"
                            inputMode="numeric"
                            pattern="[0-9]{6}"
                            maxLength={6}
                            required
                            autoComplete="off"
                          />
                        </label>
                        <button
                          className="button button--primary"
                          disabled={busy}
                        >
                          Registrar número na Meta
                        </button>
                      </form>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function MetaFlowLinks({connection}:{connection:Connection}){
  if(connection.status==="REVOKED")return null;
  const nav=channelSetupNavigation("?channel="+encodeURIComponent(connection.id)+"&area=flow");
  if(!nav.channelPath)return null;
  return <section className="meta-flow-links">
    <strong>Chatbot desta caixa</strong>
    <p>{connection.status==="READY"?"Confira o vínculo e a versão na aba Flow.":"Prepare o rascunho enquanto resolve as pendências da Meta."} Abrir o editor não ativa o bot nem envia mensagens.</p>
    <Link className="button button--secondary" to={nav.channelPath}>Flow da caixa</Link>
    <Link className="button button--secondary" to={"/automations"+nav.suffix}>Abrir chatbots</Link>
  </section>
}
