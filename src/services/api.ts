import {
  Incident,
  Resource,
  ResourceAssignment,
  AgentRun,
  IncidentNote,
  Notification,
  AuditLog,
  DashboardSummary,
  User,
  RouteCalculationResult,
  SpecializedAgent,
  SpecializedAgentId,
  SpecializedAgentChatMessage,
  SpecializedAgentChatResponse,
  GridEfficiencySummary,
  AICommandResponse,
  MultiAgentConsensusMessage,
  EmergencyFacility,
  UserLocationContext
} from '../types';

import { localChat, localSummarize } from './localChat';

const API_BASE = '/api'; // non-chat data only; chat is on-device, no API key

function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('er_token');
  const headers: HeadersInit = {
    'Content-Type': 'application/json'
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

/**
 * All API calls time out instead of hanging forever. A timeout used to leave
 * pages on "Loading..." with no way out; now callers get a real error they
 * can show with a Retry button. Default 15s; callers may pass a longer
 * timeout via options (not part of the fetch spec, so it is stripped here).
 */
async function request<T>(
  endpoint: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs = 15000, signal: callerSignal, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  const headers = { ...getAuthHeaders(), ...(rest.headers || {}) };
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${endpoint}`, { ...rest, headers, signal: controller.signal });
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError' && !callerSignal?.aborted) {
      throw new Error('Request timed out. Check your connection and retry.');
    }
    throw err;
  }
  clearTimeout(timer);

  if (!res.ok) {
    let errorMsg = `API Error ${res.status}: ${res.statusText}`;
    try {
      const errorJson = await res.json();
      if (errorJson.message) errorMsg = errorJson.message;
      else if (errorJson.error) errorMsg = errorJson.error;
    } catch {
      // no JSON
    }
    throw new Error(errorMsg);
  }

  return res.json();
}

export const api = {
  // Auth
  login: (credentials: { email: string; password: string }) =>
    request<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials)
    }),

  register: (data: { name: string; email: string; password: string; organization?: string; role?: string }) =>
    request<{ token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  getMe: () => request<{ user: User }>('/auth/me'),

  logout: () => request<{ success: boolean }>('/auth/logout', { method: 'POST' }),

  // Incidents
  getIncidents: (params?: { category?: string; priority?: string; status?: string; search?: string; limit?: number; offset?: number; reporterOnly?: boolean }) => {
    const query = new URLSearchParams();
    if (params?.category) query.set('category', params.category);
    if (params?.priority) query.set('priority', params.priority);
    if (params?.status) query.set('status', params.status);
    if (params?.search) query.set('search', params.search);
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.offset) query.set('offset', String(params.offset));
    if (params?.reporterOnly) query.set('reporterOnly', 'true');
    return request<{ total: number; limit: number; offset: number; incidents: Incident[] }>(`/incidents?${query.toString()}`);
  },

  getIncidentById: (id: string) =>
    request<{
      incident: Incident;
      assignments: ResourceAssignment[];
      notes: IncidentNote[];
      latestAgentRun: AgentRun | null;
    }>(`/incidents/${id}`),

  createIncident: (data: Partial<Incident> & { address?: string; latitude?: number | null; longitude?: number | null; locationVerified?: boolean }) =>
    request<Incident>('/incidents', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  updateIncident: (id: string, updates: Partial<Incident>) =>
    request<Incident>(`/incidents/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates)
    }),

  addNote: (incidentId: string, content: string) =>
    request<IncidentNote>(`/incidents/${incidentId}/notes`, {
      method: 'POST',
      body: JSON.stringify({ content })
    }),

  getNotes: (incidentId: string) => request<IncidentNote[]>(`/incidents/${incidentId}/notes`),

  // Agent Workflows
  runAnalysis: (incidentId: string) =>
    request<AgentRun>(`/incidents/${incidentId}/analyze`, { method: 'POST' }),

  getAgentRuns: (incidentId: string) =>
    request<AgentRun[]>(`/incidents/${incidentId}/agent-runs`),

  getAgentRunDetails: (runId: string) =>
    request<AgentRun>(`/agent-runs/${runId}`),

  retryAgentRun: (runId: string) =>
    request<AgentRun>(`/agent-runs/${runId}/retry`, { method: 'POST' }),

  // Specialized Agents (Police, EMS, Water Hydro, Current/KEB)
  getSpecializedAgents: (incidentId?: string) => {
    const query = incidentId ? `?incidentId=${encodeURIComponent(incidentId)}` : '';
    return request<SpecializedAgent[]>(`/agents/specialized${query}`);
  },

  executeSpecializedAgentAction: (agentId: string, actionId: string, incidentId?: string) =>
    request<{ success: boolean; message: string; updatedAgent: SpecializedAgent }>('/agents/specialized/action', {
      method: 'POST',
      body: JSON.stringify({ agentId, actionId, incidentId })
    }),

  getSpecializedConsensus: (incidentId: string) =>
    request<{ incidentId: string; consensus: MultiAgentConsensusMessage[] }>('/agents/specialized/consensus', {
      method: 'POST',
      body: JSON.stringify({ incidentId })
    }),

  // On-device chat: no API key, no network. See localChat.ts.
  chatWithSpecializedAgent: async (data: {
      agentId: SpecializedAgentId;
      message: string;
      history?: SpecializedAgentChatMessage[];
      incidentId?: string | null;
      language?: 'en' | 'hi' | 'kn';
      userLocation?: UserLocationContext | null;
    }, _signal?: AbortSignal) => localChat(data),

  sendAIChat: async (data: {
      agentId?: SpecializedAgentId;
      message: string;
      history?: SpecializedAgentChatMessage[];
      incidentId?: string | null;
      language?: 'en' | 'hi' | 'kn';
      userLocation?: UserLocationContext | null;
    }, _signal?: AbortSignal) => localChat(data),

  getAIStatus: async () => ({
      provider: 'on-device',
      model: 'AegisAI local intent engine',
      isExternalConfigured: false,
      status: 'Online',
      message: 'Chat answers on this device. No API key or internet needed.',
      supportedLanguages: [
        { code: 'en' as const, name: 'English', nativeName: 'English', speechCode: 'en-IN' },
        { code: 'hi' as const, name: 'Hindi', nativeName: 'हिन्दी', speechCode: 'hi-IN' },
        { code: 'kn' as const, name: 'Kannada', nativeName: 'ಕನ್ನಡ', speechCode: 'kn-IN' },
      ],
    }),

  submitVoiceReport: async (data: any) => {
      const r = localChat({ message: data.description || data.title || '' });
      const id = `LOCAL-${Date.now()}`;
      return { success: true, incidentId: id, incident: { id, title: data.title || 'Voice report', description: data.description || '', category: data.category || 'General', priority: data.priority || 'MEDIUM', status: 'ACTIVE' } as unknown as Incident, reply: r.reply } as any;
    },

  getGridEfficiencyMetrics: () =>
    request<GridEfficiencySummary>('/agents/specialized/metrics'),

  runGridBenchmark: (incidentId?: string | null) =>
    request<GridEfficiencySummary>('/agents/specialized/benchmark', {
      method: 'POST',
      body: JSON.stringify({ incidentId: incidentId || null })
    }),

  executeAICommand: async (command: string, _incidentId?: string | null, _userLocation?: UserLocationContext | null, language?: 'en' | 'hi' | 'kn') => {
      const r = localChat({ message: command, language });
      return { success: true, message: r.reply, reply: r.reply, agentName: r.agentName, timestamp: r.timestamp } as unknown as AICommandResponse;
    },

  // Verified Facilities
  getFacilities: (params?: { type?: string; agentDomain?: string }) => {
    const query = new URLSearchParams();
    if (params?.type) query.set('type', params.type);
    if (params?.agentDomain) query.set('agentDomain', params.agentDomain);
    const qs = query.toString();
    return request<EmergencyFacility[]>(`/facilities${qs ? `?${qs}` : ''}`);
  },

  // Resources
  getResources: (params?: { type?: string; status?: string }) => {
    const query = new URLSearchParams();
    if (params?.type) query.set('type', params.type);
    if (params?.status) query.set('status', params.status);
    return request<Resource[]>(`/resources?${query.toString()}`);
  },

  createResource: (data: Partial<Resource>) =>
    request<Resource>('/resources', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  updateResource: (id: string, updates: Partial<Resource>) =>
    request<Resource>(`/resources/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates)
    }),

  requestAssignment: (incidentId: string, data: { resourceId: string; matchReason?: string; distanceKm?: number; estimatedDurationMins?: number; matchScore?: number }) =>
    request<ResourceAssignment>(`/incidents/${incidentId}/assignments`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  approveAssignment: (assignmentId: string) =>
    request<ResourceAssignment>(`/assignments/${assignmentId}/approve`, { method: 'POST' }),

  rejectAssignment: (assignmentId: string, reason: string) =>
    request<ResourceAssignment>(`/assignments/${assignmentId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    }),

  releaseAssignment: (assignmentId: string) =>
    request<ResourceAssignment>(`/assignments/${assignmentId}/release`, { method: 'POST' }),

  // Routes
  calculateRoute: (data: { startLat: number; startLng: number; destLat: number; destLng: number; isLocationVerified: boolean }) =>
    request<RouteCalculationResult>('/routes/calculate', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  getIncidentRoute: (incidentId: string, resourceId?: string) => {
    const query = resourceId ? `?resourceId=${resourceId}` : '';
    return request<RouteCalculationResult>(`/incidents/${incidentId}/routes${query}`);
  },

  // Notifications
  getNotifications: () => request<Notification[]>('/notifications'),

  markNotificationRead: (id: string) =>
    request<{ success: boolean }>(`/notifications/${id}/read`, { method: 'PATCH' }),

  markAllNotificationsRead: () =>
    request<{ success: boolean }>('/notifications/read-all', { method: 'POST' }),

  // Health — lightweight, used to tell a real backend failure apart from a blank page
  getHealth: () => request<{ status: string; system?: string; timestamp?: string }>('/health'),

  // Kept name for compatibility — fully on-device, no OpenAI, no key.
  openaiChat: async (data: { agent: string; message: string; history?: Array<{ role: 'user' | 'agent'; content: string }>; incidentId?: string | null }) => {
      const r = localChat({ agentId: data.agent, message: data.message });
      return { agent: data.agent, agentName: r.agentName, reply: r.reply, provider: 'on-device', timestamp: r.timestamp };
    },

  summarize: async (data: { incidentId?: string; text?: string; task?: 'summary' | 'analysis' | 'recommendations' }) =>
    ({ task: data.task || 'summary', summary: localSummarize(data.text || ''), incidentId: data.incidentId || null, provider: 'on-device' }),

  searchAI: async (query: string) =>
    ({ query, total: 0, incidents: [] as Incident[], summary: localChat({ message: query }).reply, summaryNotice: 'On-device guidance. For a real emergency, call 112.' }),

  speak: async (text: string): Promise<Blob> => {
    // On-device speech synthesis — no TTS API, no key.
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-IN';
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch { /* voice is optional, text chat is primary */ }
    return new Blob([], { type: 'audio/wav' });
  },

  // Dashboard
  getDashboardSummary: () => request<DashboardSummary>('/dashboard/summary'),

  getDashboardActivity: () =>
    request<{
      recentIncidents: Incident[];
      recentRuns: AgentRun[];
      recentAudits: AuditLog[];
    }>('/dashboard/activity'),

  // Administration
  getUsers: () => request<User[]>('/admin/users'),

  getAuditLogs: () => request<AuditLog[]>('/admin/audit-logs'),

  resetDemoData: () =>
    request<{ success: boolean; message: string }>('/admin/reset-demo', { method: 'POST' })
};
