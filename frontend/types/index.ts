export type User = { id: string; email: string; name: string };
export type LocalAvatarId = 'daniel' | 'emily' | 'alex';
export type Echo = {
  id: string; owner_id: string; handle: string; name: string; tagline: string;
  personality: string; private_knowledge: string; public_knowledge: string;
  avatar_color: string; avatar_style: string; is_public: boolean;
  local_avatar_id: LocalAvatarId;
};
export type EchoInput = Omit<Echo, 'id' | 'owner_id' | 'local_avatar_id'> & {
  local_avatar_id?: LocalAvatarId;
};
export type PublicEcho = Pick<Echo, 'handle' | 'name' | 'tagline' | 'avatar_color' | 'avatar_style'>;
export type Message = { role: 'user' | 'assistant'; content: string };
