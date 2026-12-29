import {describe,expect,it} from 'vitest';
import {isOpenAIConversationModel,isStoredOpenAIConversationModel,matchesOpenAIModel,
  openAIChatParameters,openAIConversationModels} from '../src/openai-models.js';

describe('OpenAI · catálogo do atendimento',()=>{
  it('limita o cadastro a aliases estáveis para Chat Completions e JSON estrito',()=>{
    expect(openAIConversationModels[0]).toBe('gpt-6-luna');
    expect(new Set(openAIConversationModels).size).toBe(15);
    for(const model of ['gpt-4.1','gpt-4.1-mini','gpt-4o','gpt-4o-mini','gpt-5.1','gpt-5.4-nano',
        'gpt-5.5-pro','gpt-audio-1.5','gpt-transcribe','gpt-5-mini','chat-latest',undefined,null,'constructor']){
      expect(isOpenAIConversationModel(model)).toBe(false);
      expect(isStoredOpenAIConversationModel(model)).toBe(model==='gpt-4.1'||model==='gpt-4.1-mini');
    }
  });
  it.each(['gpt-6.3-astra','gpt-6.2-astra','gpt-6-astra','gpt-6.2-sol','gpt-6.1-sol'])('usa low com %s',model=>{
    expect(openAIChatParameters(model,856)).toEqual({max_completion_tokens:856,reasoning_effort:'low'});
  });
  it.each(['gpt-6-luna','gpt-6.1-terra','gpt-6-sol','gpt-5.6-luna','gpt-5.6-terra','gpt-5.6-sol',
      'gpt-5.5','gpt-5.4','gpt-5.4-mini','gpt-5.2'])('usa none com %s',model=>{
    expect(openAIChatParameters(model,400)).toEqual({max_completion_tokens:400,reasoning_effort:'none'});
  });
  it('reconhece apenas o modelo confirmado e suas versões documentadas',()=>{
    expect(openAIChatParameters('gpt-4.1-mini',250)).toEqual({max_tokens:250});
    expect(matchesOpenAIModel('gpt-5.4-mini','gpt-5.4-mini-2026-03-17')).toBe(true);
    expect(matchesOpenAIModel('gpt-5.4','gpt-5.4-mini-2026-03-17')).toBe(false);
    expect(matchesOpenAIModel('gpt-5.4-mini','gpt-5.4-mini-2027-05-01')).toBe(false);
    expect(matchesOpenAIModel('gpt-6-luna',undefined)).toBe(false);
  });
});
