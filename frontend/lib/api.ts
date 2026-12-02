import type { Echo, EchoInput, Message, PublicEcho, User } from '../types';
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';
export const CHAT_INITIAL_DRAFT_KEY = 'echo-chat-initial-draft';

export class ApiResponseError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiResponseError';
  }
}

export function isUnauthorizedError(cause: unknown): boolean {
  return cause instanceof ApiResponseError && cause.status === 401;
}

export function apiWebSocketUrl(path: string): string {
  const url = new URL(`${API_BASE_URL.replace(/\/$/, '')}${path}`, window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

function apiErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === 'string') return payload.trim() || fallback;
  if (Array.isArray(payload)) {
    const messages = payload
      .map(item => apiErrorMessage(item, ''))
      .filter(Boolean);
    return messages.join('; ') || fallback;
  }
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (typeof record.msg === 'string' && record.msg.trim()) {
      const location = Array.isArray(record.loc)
        ? record.loc.filter((part): part is string | number => typeof part === 'string' || typeof part === 'number').join('.')
        : '';
      return location ? `${location}: ${record.msg}` : record.msg;
    }
    for (const key of ['detail', 'message', 'msg', 'error']) {
      if (record[key] === undefined || record[key] === payload) continue;
      const message = apiErrorMessage(record[key], '');
      if (message) return message;
    }
  }
  return fallback;
}

export async function apiResponseError(response: Response, fallback: string): Promise<Error> {
  const payload = await response.json().catch(() => undefined);
  return new ApiResponseError(`${apiErrorMessage(payload, fallback)} (HTTP ${response.status})`, response.status);
}

export async function transcribeVoiceRecording(recording: Blob, signal: AbortSignal): Promise<string> {
  const form = new FormData();
  form.append('audio', recording, 'recording.wav');
  const response = await fetch(`${API_BASE_URL}/avatar/transcribe`, {
    method: 'POST',
    credentials: 'include',
    body: form,
    signal,
  });
  if (!response.ok) throw await apiResponseError(response, 'Voice transcription failed');
  const payload: unknown = await response.json();
  if (
    !payload
    || typeof payload !== 'object'
    || !('text' in payload)
    || typeof payload.text !== 'string'
    || !payload.text.trim()
  ) {
    throw new Error('Transcription returned no words. Try recording again or type your message.');
  }
  return payload.text.trim();
}

export async function synthesizeVoice(text: string, voice: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}/avatar/speech`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice }),
    signal,
  });
  if (!response.ok) throw await apiResponseError(response, 'Local voice generation failed');
  return response.blob();
}

export async function uploadAvatarPhoto(photo: File, presentation: 'female' | 'male'): Promise<{ status: string; progress: number; model_available: boolean; source: string }> {
  const bytes = new Uint8Array(await photo.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  const response = await fetch(`${API_BASE_URL}/avatar/generation`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      photo_base64: btoa(binary),
      content_type: photo.type,
      consent: true,
      presentation,
    }),
  });
  if (!response.ok) {
    throw await apiResponseError(response, 'Avatar generation failed');
  }
  return response.json();
}

export async function fetchAvatarModel(): Promise<Blob> {
  const response = await fetch(`${API_BASE_URL}/avatar/model`, { credentials: 'include' });
  if (!response.ok) {
    throw await apiResponseError(response, 'Avatar download failed');
  }
  return response.blob();
}

export async function importAvatarModel(model: File): Promise<{ status: string; progress: number; model_available: boolean; source: string }> {
  const form = new FormData();
  form.append('model', model);
  const response = await fetch(`${API_BASE_URL}/avatar/model/import`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  if (!response.ok) {
    throw await apiResponseError(response, 'Avatar import failed');
  }
  return response.json();
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init, credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });
  if (!response.ok) {
    throw await apiResponseError(response, 'Request failed');
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

async function streamChat(
  path: string,
  message: string,
  history: Message[],
  onToken: (token: string) => void,
  conversationId?: string,
): Promise<{ reply: string; demo: boolean; sources: Array<{ id: string; title: string }> }> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ message, history, ...(conversationId ? { conversation_id: conversationId } : {}) }),
  });
  if (!response.ok) throw await apiResponseError(response, 'Could not send your message');
  if (!response.body) throw new Error('Streaming is not supported by this browser.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let reply = '';
  let result: { demo: boolean; sources: Array<{ id: string; title: string }> } | undefined;

  function consume(block: string) {
    const data = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
    if (!data) return;
    const event = JSON.parse(data) as {
      token?: string;
      done?: boolean;
      demo?: boolean;
      sources?: Array<{ id: string; title: string }>;
      error?: string;
    };
    if (event.error) throw new Error(event.error);
    if (typeof event.token === 'string') {
      reply += event.token;
      onToken(event.token);
    }
    if (event.done) result = { demo: event.demo === true, sources: event.sources || [] };
  }

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, '\n');
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';
      for (const block of blocks) consume(block);
      if (done) break;
    }
    if (buffer.trim()) consume(buffer);
  } finally {
    reader.releaseLock();
  }
  if (!result) throw new Error('The AI response ended before it was complete.');
  return { reply, ...result };
}

export const auth = {
  me: (init?: RequestInit) => request<User>('/auth/me', init),
  register: (body: { name: string; email: string; password: string }) => request<User>('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body: { email: string; password: string }) => request<User>('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  logout: () => request('/auth/logout', { method: 'POST', body: '{}' }),
  requestPasswordReset: (email: string) => request<{ message: string }>('/auth/password-reset/request', { method: 'POST', body: JSON.stringify({ email }) }),
  confirmPasswordReset: (body: { token: string; password: string }) => request<{ message: string }>('/auth/password-reset/confirm', { method: 'POST', body: JSON.stringify(body) }),
};
export const account = {
  exportData: () => request<Record<string, unknown>>('/account/export'),
};
export const echoes = {
  list: () => request<Echo[]>('/echoes'),
  get: (id: string) => request<Echo>(`/echoes/${id}`),
  create: (body: EchoInput) => request<Echo>('/echoes', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: EchoInput) => request<Echo>(`/echoes/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: string) => request<void>(`/echoes/${id}`, { method: 'DELETE', body: '{}' }),
  public: (handle: string) => request<PublicEcho>(`/public/${encodeURIComponent(handle)}`),
  chat: (path: string, message: string, history: Message[], signal?: AbortSignal) => request<{ reply: string; demo: boolean; sources?: Array<{id:string;title:string}> }>(path, { method: 'POST', body: JSON.stringify({ message, history }), signal }),
  chatStream: streamChat,
  history: (id: string) => request<Array<{id:string;user_message:string;assistant_message:string;created_at:string}>>(`/echoes/${encodeURIComponent(id)}/chat/history`),
  clearHistory: (id: string) => request<void>(`/echoes/${encodeURIComponent(id)}/chat/history`, { method: 'DELETE', body: '{}' }),
  conversations: (id: string) => request<Array<{id:string;title:string;created_at:string;updated_at:string}>>(`/echoes/${encodeURIComponent(id)}/conversations`),
  createConversation: (id: string) => request<{id:string;title:string;created_at:string;updated_at:string}>(`/echoes/${encodeURIComponent(id)}/conversations`, { method: 'POST', body: '{}' }),
  conversationHistory: (echoId: string, conversationId: string) =>
    request<Array<{id:string;user_message:string;assistant_message:string;created_at:string}>>(`/echoes/${encodeURIComponent(echoId)}/conversations/${encodeURIComponent(conversationId)}/history`),
  removeConversation: (echoId: string, conversationId: string) =>
    request<void>(`/echoes/${encodeURIComponent(echoId)}/conversations/${encodeURIComponent(conversationId)}`, { method: 'DELETE', body: '{}' }),
};

export const world = {
  discover: (q = '') => request<Array<Pick<Echo, 'id' | 'handle' | 'name' | 'tagline' | 'avatar_color' | 'avatar_style'>>>(`/world/discover?q=${encodeURIComponent(q)}`),
  communities: () => request<any[]>('/world/communities'),
  createCommunity: (data: {slug:string;name:string;description:string}) => request<any>('/world/communities', {method:'POST',body:JSON.stringify(data)}),
  join: (id:string) => request<any>(`/world/communities/${id}/join`, {method:'POST',body:'{}'}),
  posts: (id:string) => request<any[]>(`/world/communities/${id}/posts`),
  post: (id:string, content:string) => request<any>(`/world/communities/${id}/posts`, {method:'POST',body:JSON.stringify({content})}),
  connections: () => request<any[]>('/world/connections'),
  connect: (recipient_id:string) => request<any>('/world/connections', {method:'POST',body:JSON.stringify({recipient_id})}),
  accept: (id:string) => request<any>(`/world/connections/${id}/accept`, {method:'POST',body:'{}'}),
  intros: () => request<any[]>('/world/agent-introductions'),
  propose: (requester_echo_id:string, recipient_echo_id:string) => request<any>('/world/agent-introductions', {method:'POST',body:JSON.stringify({requester_echo_id,recipient_echo_id})}),
  approve: (id:string) => request<any>(`/world/agent-introductions/${id}/approve`, {method:'POST',body:'{}'}),
  dialogue: (id:string) => request<any>(`/world/agent-introductions/${id}/dialogue`, {method:'POST',body:'{}'}),
  run: (id:string) => request<any>(`/world/agent-introductions/${id}/run`, {method:'POST',body:'{}'}),
};
export type UploadedKnowledgeDocument = {
  id: string;
  filename: string;
  visibility: 'private' | 'public';
  content_type: string;
  characters: number;
  created_at: string;
  truncated?: boolean;
};

export type TaskRecord = {
  id: string;
  title: string;
  description: string;
  due_at: string | null;
  priority: 'low' | 'normal' | 'high';
  completed: boolean;
  created_at: string;
  updated_at: string;
};

export type TaskInput = Pick<TaskRecord, 'title' | 'description' | 'due_at' | 'priority'>;
export type BillingOverview = { plan: string; chat_count: number; chat_limit: number; period: string; billing_enabled: boolean; message: string };

export const tasks = {
  list: () => request<TaskRecord[]>('/tasks'),
  create: (body: TaskInput) => request<TaskRecord>('/tasks', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: Partial<TaskInput> & { completed?: boolean }) =>
    request<TaskRecord>(`/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  remove: (id: string) => request<void>(`/tasks/${encodeURIComponent(id)}`, { method: 'DELETE', body: '{}' }),
};

export const documents = {
  list: (echoId: string) => request<UploadedKnowledgeDocument[]>(`/studio/${encodeURIComponent(echoId)}/uploaded-documents`),
  upload: async (echoId: string, file: File, visibility: 'private' | 'public'): Promise<UploadedKnowledgeDocument> => {
    const form = new FormData();
    form.append('file', file);
    form.append('visibility', visibility);
    const response = await fetch(`${API_BASE_URL}/studio/${encodeURIComponent(echoId)}/uploaded-documents`, {
      method: 'POST', credentials: 'include', body: form,
    });
    if (!response.ok) {
      throw await apiResponseError(response, 'Upload failed');
    }
    return response.json();
  },
  setVisibility: (echoId: string, documentId: string, visibility: 'private' | 'public') =>
    request<UploadedKnowledgeDocument>(`/studio/${encodeURIComponent(echoId)}/uploaded-documents/${encodeURIComponent(documentId)}`, {
      method: 'PATCH', body: JSON.stringify({ visibility }),
    }),
  remove: (echoId: string, documentId: string) =>
    request<void>(`/studio/${encodeURIComponent(echoId)}/uploaded-documents/${encodeURIComponent(documentId)}`, {
      method: 'DELETE', body: '{}',
    }),
};

export async function importKnowledgeDocument(
  echoId: string, file: File, visibility: 'private' | 'public', confirmPublic: boolean,
): Promise<{memory:{id:string;title:string;content:string;visibility:string};sections:number;truncated:boolean;notice:string}> {
  const body = new FormData();
  body.append('file', file);
  body.append('visibility', visibility);
  body.append('allow_public', String(confirmPublic));
  const response = await fetch(`${API_BASE_URL}/studio/${encodeURIComponent(echoId)}/documents/import`, {
    method: 'POST', credentials: 'include', body,
  });
  if (!response.ok) {
    throw await apiResponseError(response, 'Import failed');
  }
  return response.json();
}

export type KnowledgeDocument = {
  id: string; echo_id: string; title: string;
  visibility: 'private' | 'public'; section_count: number; created_at: string;
};
export const studio = {
  documents: (id:string) => request<KnowledgeDocument[]>(`/studio/${id}/documents`),
  setDocumentVisibility: (echoId:string,documentId:string,visibility:'private'|'public',allow_public:boolean) =>
    request<KnowledgeDocument>(`/studio/${echoId}/documents/${documentId}`, {
      method:'PATCH',body:JSON.stringify({visibility,allow_public}),
    }),
  removeDocument: (echoId:string,documentId:string) =>
    request<void>(`/studio/${echoId}/documents/${documentId}`, {method:'DELETE',body:'{}'}),
  memories: (id:string) => request<any[]>(`/studio/${id}/memories`),
  addMemory: (id:string, data:{title:string;content:string;visibility:string;category:string}) => request<any>(`/studio/${id}/memories`,{method:'POST',body:JSON.stringify(data)}),
  updateMemory: (id:string,memoryId:string,data:{title?:string;content?:string;visibility?:'private'|'public';category?:string}) => request<any>(`/studio/${id}/memories/${memoryId}`,{method:'PATCH',body:JSON.stringify(data)}),
  removeMemory: (id:string,memoryId:string) => request<void>(`/studio/${id}/memories/${memoryId}`,{method:'DELETE',body:'{}'}),
  billing: () => request<BillingOverview>('/billing/overview'),
};

export type LiveAvatar = {
  id: string;
  name: string;
  type: string;
  status: string;
  preview_url?: string | null;
  thumbnail_url?: string | null;
  default_voice_agent_id?: string | null;
  configured_slot?: number;
  configured_voice_id?: string | null;
  configured_model?: string | null;
  configured_model_supported?: boolean;
  is_1080p?: boolean;
  source: string;
};

export type LiveAvatarCatalog = {
  provider: 'liveavatar';
  avatars: LiveAvatar[];
  default_avatar_id: string | null;
  sandbox: boolean;
  configured_slots: { slot: number; configured: boolean; available: boolean; message?: string | null }[];
};

export type LiveAvatarSessionToken = {
  provider: 'liveavatar';
  mode: 'FULL';
  session_id: string;
  session_token: string;
  avatar_id: string;
  sandbox: boolean;
  credits_per_minute: number;
  ai_operated?: boolean;
  echo_id?: string | null;
};

export type LiveAvatarLiteSession = {
  provider: 'liveavatar';
  mode: 'LITE';
  session_id: string;
  avatar_id: string;
  sandbox: boolean;
  credits_per_minute: number;
  livekit_url: string;
  livekit_client_token: string;
  ws_url?: string | null;
  max_session_duration?: number | null;
};

export type TavusFace = {
  id: string;
  name: string;
  preview_url?: string | null;
  thumbnail_url?: string | null;
  status: string;
  face_type?: string;
  available_for_plan?: boolean;
  selectable?: boolean;
  configured?: boolean;
  slot?: number | null;
  is_default?: boolean;
};

export type TavusFacesResponse = {
  faces: TavusFace[];
  default_face_id?: string | null;
  pal_name?: string | null;
  conferencing_email?: string | null;
  configured_face_slots?: Array<{ slot: number; name?: string | null; available: boolean }>;
  configured_faces_missing?: number;
};

export type UnifiedAvatar = {
  provider: 'local' | 'liveavatar' | 'tavus';
  id: string;
  name: string;
  status?: string;
  selectable: boolean;
  thumbnail_url?: string | null;
  preview_url?: string | null;
  configured_slot?: number | null;
  is_default?: boolean;
  available_for_plan?: boolean;
  configured?: boolean;
  slot?: number | null;
};

export type AvatarProviderDescriptor = {
  id: 'local' | 'liveavatar' | 'tavus';
  name: string;
  kind: string;
  enabled: boolean;
  configured: boolean;
  available: boolean;
  billable: boolean;
  credentials_required: boolean;
  capabilities: Record<string, boolean>;
  message: string;
  error: string | null;
  sandbox?: boolean;
  default_avatar_id?: string | null;
  pal_name?: string | null;
  default_face_id?: string | null;
  conferencing_email?: string | null;
};

async function uploadForm<T>(path: string, form: FormData): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  if (!response.ok) {
    throw await apiResponseError(response, 'Upload failed');
  }
  return response.json();
}

export const liveAvatars = {
  status: () => request<any>('/avatar/providers/status'),
  list: () => request<LiveAvatarCatalog>('/avatar/live/avatars'),
  avatarStatus: (avatarId: string) => request<LiveAvatar>(`/avatar/live/avatars/${encodeURIComponent(avatarId)}`),
  preference: () => request<{ avatar_id: string | null }>('/avatar/live/preference'),
  setPreference: (avatar_id: string) => request<{ avatar_id: string }>('/avatar/live/preference', {
    method: 'PUT',
    body: JSON.stringify({ avatar_id }),
  }),
  createImage: (file: File, resolution: 720 | 1080, consent: boolean) => {
    const form = new FormData();
    form.append('file', file);
    form.append('resolution', String(resolution));
    form.append('consent', String(consent));
    return uploadForm<LiveAvatar>('/avatar/live/avatars/image', form);
  },
  createSession: (
    mode: 'FULL' | 'LITE',
    avatar_id: string,
    options: { echo_id?: string; share_echo_persona?: boolean; include_private_knowledge?: boolean } = {},
  ) => request<LiveAvatarSessionToken | LiveAvatarLiteSession>('/avatar/live/sessions', {
    method: 'POST',
    body: JSON.stringify({ mode, avatar_id, ...options }),
  }),
  usage: () => request<any>('/avatar/live/usage'),
  keepAlive: (sessionId: string) => request<{ status: string }>(`/avatar/live/sessions/${encodeURIComponent(sessionId)}/keep-alive`, {
    method: 'POST',
    body: '{}',
  }),
  stop: (sessionId: string) => request<{ status: string }>(`/avatar/live/sessions/${encodeURIComponent(sessionId)}/stop`, {
    method: 'POST',
    body: '{}',
  }),
  markClosed: (sessionId: string) => request<{ status: string }>(`/avatar/live/sessions/${encodeURIComponent(sessionId)}/closed`, {
    method: 'POST',
    body: '{}',
  }),
  markStarted: (sessionId: string) => request<{ status: string }>(`/avatar/live/sessions/${encodeURIComponent(sessionId)}/started`, {
    method: 'POST',
    body: '{}',
  }),
  catalog: () => request<{
    avatars: UnifiedAvatar[];
    providers: Record<'local' | 'liveavatar' | 'tavus', AvatarProviderDescriptor>;
  }>('/avatar/catalog'),
  tavusFaces: () => request<TavusFacesResponse>('/avatar/tavus/faces'),
  tavusPreference: () => request<{ face_id: string | null }>('/avatar/tavus/preference'),
  setTavusPreference: (face_id: string) => request<{ face_id: string }>('/avatar/tavus/preference', {
    method: 'PUT',
    body: JSON.stringify({ face_id }),
  }),
  createTavusFace: (body: {
    face_name: string;
    model_name: 'phoenix-4.5' | 'phoenix-4';
    train_image_url?: string;
    train_video_url?: string;
    voice_name?: string;
    default_voice_id?: string;
    consent: boolean;
  }) => request<{
    face_id: string;
    face_name: string;
    status: string;
    message: string;
  }>('/avatar/tavus/faces', {
    method: 'POST',
    body: JSON.stringify(body),
  }),
  tavusFaceStatus: (faceId: string) => request<{
    face_id: string;
    face_name: string;
    status: string;
    finetune_status?: string | null;
    thumbnail_url?: string | null;
    thumbnail_video_url?: string | null;
    available_for_plan?: boolean;
  }>(`/avatar/tavus/faces/${encodeURIComponent(faceId)}`),
  createTavusVoice: (body: {
    voice_name: string;
    training_audio_url: string;
    description?: string;
    consent: boolean;
  }) => request<{
    voice_id: string;
    voice_name: string;
    status: string;
    message: string;
  }>('/avatar/tavus/voices', {
    method: 'POST',
    body: JSON.stringify(body),
  }),
  tavusVoiceStatus: (voiceId: string) => request<{
    voice_id: string;
    voice_name: string;
    status: string;
    error_message?: string | null;
  }>(`/avatar/tavus/voices/${encodeURIComponent(voiceId)}`),
  tavusUsage: () => request<{
    session_count: number;
    active_sessions: number;
    tracked_duration_seconds: number;
    provider_credits: number | null;
    billing_note: string;
  }>('/avatar/tavus/usage'),
  tavusConversationStatus: (conversationId: string) => request<{
    conversation_id: string;
    status: string;
    created_at?: string | null;
    updated_at?: string | null;
    source: 'echo' | 'tavus';
  }>(`/avatar/tavus/conversations/${encodeURIComponent(conversationId)}/status`),
  createTavusConversation: (face_id?: string) => request<{
    provider: 'tavus';
    conversation_id: string;
    conversation_url?: string;
    status?: string;
    face_id: string;
    message: string;
  }>('/avatar/tavus/conversations', {
    method: 'POST',
    body: JSON.stringify(face_id ? { face_id } : {}),
  }),
  endTavusConversation: (conversationId: string) => request<{ status: string }>(`/avatar/tavus/conversations/${encodeURIComponent(conversationId)}/end`, {
    method: 'POST',
    body: '{}',
  }),
};
