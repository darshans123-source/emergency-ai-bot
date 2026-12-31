// AegisAI on-device chat — NO API key, NO network call.
// Answers come from the local intent engine (src/demo/aegisEngine.ts +
// src/data/aegisKnowledge.json, 37 intents + general fallback).
// Decision support / general first aid only. Real emergency: call 112.
import { generateStructuredResponse, structuredToText, ConversationContext } from '../demo/aegisEngine';
import { AgentSlug } from '../demo/demoAiEngine';
import { SpecializedAgentId, SpecializedAgentChatResponse } from '../types';

const ID_TO_SLUG: Record<string, AgentSlug> = {
  POLICE_TACTICAL: 'rakshak',
  HOSPITAL_EMS: 'jeevan',
  WATER_HYDRO: 'sanrakshak',
  CURRENT_KEB: 'sanrakshak',
  rakshak: 'rakshak',
  jeevan: 'jeevan',
  agni: 'agni',
  sanrakshak: 'sanrakshak',
};
const SLUG_TO_ID: Record<AgentSlug, SpecializedAgentId> = {
  rakshak: 'POLICE_TACTICAL',
  jeevan: 'HOSPITAL_EMS',
  agni: 'CURRENT_KEB',
  sanrakshak: 'WATER_HYDRO',
};

const contexts = new Map<string, ConversationContext>();

export function localChat(data: {
  agentId?: string;
  message: string;
  language?: 'en' | 'hi' | 'kn';
}): SpecializedAgentChatResponse {
  const slug = ID_TO_SLUG[data.agentId || ''] || 'rakshak';
  const ctx = contexts.get(slug) || { turnCount: 0 };
  const { response, context } = generateStructuredResponse(slug, data.message, ctx);
  contexts.set(slug, context);
  const reply = [
    response.summary,
    '',
    `Category: ${response.category} · Priority: ${response.priority}`,
    `Risk: ${response.risk_assessment}`,
    'What to do now:',
    ...response.recommended_actions.map((a, i) => `${i + 1}. ${a}`),
    response.follow_up_question ? `\n${response.follow_up_question}` : '',
    '\nOn-device guidance only — no service has been dispatched. For a real emergency, call 112.',
  ].join('\n');
  return {
    agentId: SLUG_TO_ID[response.agentSlug],
    agentName: response.agent,
    reply,
    language: data.language || 'en',
    timestamp: new Date().toISOString(),
    providerStatus: 'Online',
    providerNotice: 'On-device engine — works without internet or API key.',
    incidentContext: null,
    incidentDraft: null,
    createdIncidentId: null,
    updatedAgent: undefined as any,
  };
}

export function localSummarize(text: string): string {
  const clean = (text || '').trim();
  if (!clean) return 'Nothing to summarize yet. Add a title and description first.';
  const first = clean.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
  return `Summary (on-device): ${first} For a real emergency, call 112.`;
}

export { structuredToText };
