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
    ...((options.headers as Record<string, string>) || {}),
  };
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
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

export async function uploadVideoFile(
  file: File,
  token: string
): Promise<{ video_url: string; video_provider: string }> {
  const formData = new FormData();
  formData.append("file", file);
  return apiRequest<{ video_url: string; video_provider: string }>(
    "/exercises/upload-video",
    { method: "POST", body: formData },
    token
  );
}

export function getWhatsAppQrStreamUrl(token: string): string {
  return `${API_BASE}/whatsapp/qr-stream?token=${encodeURIComponent(token)}`;
}
