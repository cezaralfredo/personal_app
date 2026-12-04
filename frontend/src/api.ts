const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api/v1";

export interface AuthSession {
  access_token: string;
  user: {
    id: string;
    tenant_id: string | null;
    role: "trainer" | "student" | "super_admin";
    full_name: string;
    email: string;
    phone_e164?: string | null;
  };
  tenant?: {
    id: string;
    name: string;
    slug: string;
    primary_color: string;
    plan_tier: string;
  } | null;
  student_profile_id?: string | null;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.detail || `Erro HTTP ${response.status}`);
  }
  return data as T;
}

export function getWhatsAppQrStreamUrl(token: string): string {
  return `${API_BASE}/whatsapp/qr-stream?token=${encodeURIComponent(token)}`;
}
