// Reviewed 2026-12-29 against /api/docs/models/all and /api/docs/deprecations.
// Chat Completions, text and strict structured output, no announced API shutdown.
export const openAIConversationModels=[
  'gpt-6-luna','gpt-6.1-terra','gpt-6.2-sol','gpt-6.3-astra',
  'gpt-6.2-astra','gpt-6.1-sol','gpt-6-astra','gpt-6-sol',
  'gpt-5.6-luna','gpt-5.6-terra','gpt-5.6-sol','gpt-5.5','gpt-5.4','gpt-5.4-mini','gpt-5.2',
] as const;
export const storedOpenAIConversationModels=[...openAIConversationModels,'gpt-4.1-mini','gpt-4.1'] as const;
export type OpenAIConversationModel=typeof openAIConversationModels[number];
export type StoredOpenAIConversationModel=typeof storedOpenAIConversationModels[number];
export function isOpenAIConversationModel(value:unknown):value is OpenAIConversationModel{
  return openAIConversationModels.some(id=>id===value);
}
export function isStoredOpenAIConversationModel(value:unknown):value is StoredOpenAIConversationModel{
  return storedOpenAIConversationModels.some(id=>id===value);
}

// Some models reject 'none'. Never silently increase the configured generation budget.
const requiresReasoning=new Set<OpenAIConversationModel>([
  'gpt-6.3-astra','gpt-6.2-astra','gpt-6-astra','gpt-6.2-sol','gpt-6.1-sol',
]);
export function openAIChatParameters(model:string,max:number){
  if(!isOpenAIConversationModel(model))return {max_tokens:max};
  return {max_completion_tokens:max,reasoning_effort:requiresReasoning.has(model)?'low':'none'};
}

const snapshots:Partial<Record<StoredOpenAIConversationModel,string>>={
  'gpt-5.5':'gpt-5.5-2026-04-23','gpt-5.4':'gpt-5.4-2026-03-05',
  'gpt-5.4-mini':'gpt-5.4-mini-2026-03-17','gpt-5.2':'gpt-5.2-2025-12-11',
  'gpt-4.1-mini':'gpt-4.1-mini-2025-04-14','gpt-4.1':'gpt-4.1-2025-04-14',
};
export function matchesOpenAIModel(model:string,returned:unknown){
  return typeof returned==='string'&&(returned===model||
    (isStoredOpenAIConversationModel(model)&&snapshots[model]===returned));
}
