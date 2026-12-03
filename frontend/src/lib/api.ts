import { setServerWaking } from "./serverStatus";

export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const custom = localStorage.getItem("quorum_custom_api_url");
    if (custom && custom.trim()) {
      return custom.trim().replace(/\/$/, "");
    }
  }
  // Default: same-origin. Next.js rewrites (next.config.ts, driven by BACKEND_URL) proxy /api/* to the
  // backend, so cookies stay first-party and CORS isn't involved. Set NEXT_PUBLIC_API_URL only to call
  // the backend directly (then the backend's CORS_ORIGINS and SameSite=None cookies must be configured).
  return (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
}

export interface UserResponse {
  id: string;
  email: string;
  full_name: string;
  role: string;
  created_at: string;
  totp_enabled?: boolean;
  /** one-click guest workspace, deleted at guest_expires_at */
  is_guest?: boolean;
  guest_expires_at?: string | null;
}

export interface ExtractedField {
  id: string;
  field_key: string;
  extracted_value: string | null;
  critic_score: number;
  auditor_score: number;
  consensus_value: string | null;
  confidence_score: number;
  is_modified: boolean;
  validation_status: "VALID" | "FLAGGED" | "MANUAL_CORRECTION";
  validation_notes: string | null;
  page_number?: number | null;
  bounding_box?: [number, number, number, number] | null;
  evidence_text?: string | null;
  chunk_id?: string | null;
}

export interface DocumentResponse {
  id: string;
  filename: string;
  file_type: string;
  category: "INVOICE" | "RFQ" | "PURCHASE_ORDER" | "CONTRACT" | "COMPLIANCE" | "UNKNOWN";
  status: "INGESTED" | "PROCESSING" | "FAILED" | "AWAITING_REVIEW" | "PROCESSED";
  ocr_text: string | null;
  consensus_score: number | null;
  executive_summary?: string | null;
  vendor_name?: string | null;
  total_amount?: number | null;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
  fields: ExtractedField[];
}

export interface BatchUploadItem {
  filename: string;
  document_id: string | null;
  category: string | null;
  status: string;
  error: string | null;
}

export interface BatchUploadResponse {
  total: number;
  successful: number;
  failed: number;
  items: BatchUploadItem[];
}

export interface DocumentSimpleResponse {
  id: string;
  filename: string;
  file_type: string;
  category: string;
  status: string;
  consensus_score: number | null;
  created_at: string;
  uploader_name?: string;
  updated_at?: string;
}

export interface KPIMetrics {
  total_documents: number;
  processed_documents: number;
  pending_review: number;
  failed_documents: number;
  average_accuracy: number;
  human_review_rate: number;
  /** processed with no person involved (no review, no edited field) */
  auto_verified_documents: number;
  /** auto_verified_documents as a percentage of documents that finished processing */
  auto_verified_rate: number;
  average_processing_time_seconds: number;
}

export interface ChartData {
  category_distribution: { category: string; count: number }[];
  status_distribution: { status: string; count: number }[];
  daily_trends: { date: string; count: number }[];
}

export interface AuditLogResponse {
  id: string;
  document_id: string | null;
  filename: string;
  operator: string;
  action: string;
  details: Record<string, unknown> | null;
  timestamp: string;
}

export interface NotificationResponse {
  id: string;
  title: string;
  message: string;
  is_read: boolean;
  read?: boolean;
  created_at: string;
  timestamp?: string;
}

export interface BookmarkResponse {
  id: string;
  user_id?: string;
  name: string;
  title?: string | null;
  query_text: string;
  query?: string | null;
  filters: Record<string, unknown> | null;
  tags?: string[] | null;
  created_at: string;
}

export interface BookmarkCreate {
  name?: string;
  title?: string;
  query_text: string;
  query?: string;
  filters?: Record<string, unknown>;
  tags?: string[];
}

export interface CrawledPage {
  id: string;
  url: string;
  title: string | null;
  pagerank: number;
  last_crawled_at: string;
  page_content?: string;
}

export interface HealthStatus {
  status: string;
  checks: Record<string, { status: string; type?: string; error?: string; latency?: string; active_workers?: number }>;
}

export interface SemanticSearchResult {
  id: string;
  filename: string;
  category: string | null;
  confidence_score: number;
  excerpt: string;
  score?: number;
  consensus_score?: number | null;
  type?: "file" | "web";
}

export interface SearchResultItem {
  id: string;
  filename: string;
  type: "file" | "web";
  category: string;
  url?: string;
  consensus_score: number | null;
  created_at: string;
  snippet?: string;
  excerpt?: string;
  score?: number | null;
}

export interface ApiKeyResponse {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  expires_at: string | null;
  is_active: boolean;
}

export interface WebhookResponse {
  id: string;
  url: string;
  event_type: string;
  is_active: boolean;
  created_at: string | null;
}

export interface WebhookCreateRequest {
  url: string;
  event_type: string;
}

export interface WebhookCreateResponse {
  status: string;
  message: string;
  id: string;
}

export interface ExpandQueryResponse {
  original_query: string;
  expanded_queries: string[];
  expansions?: string[];
}

export interface ApiKeyCreateResponse extends ApiKeyResponse {
  api_key: string;
}

export interface CommentResponse {
  id: string;
  document_id: string;
  field_key: string | null;
  user_id: string | null;
  content: string;
  created_at: string;
  user_name: string;
}

export interface BenchmarkReport {
  timestamp: string;
  sample_size: number;
  dataset: string;
  methodology: string;
  metrics: {
    field_accuracy: number;
    line_item_count_accuracy: number;
    clean_auto_verify_rate: number;
    tamper_detection_rate: number;
    false_approvals: number;
    avg_seconds_per_document: number;
  };
  per_layout_field_accuracy: Record<string, number>;
  counts: { clean: number; tampered: number; fields_compared: number };
  sample_failures: { layout: string; field: string; expected: unknown; got: unknown }[];
}

export function clearLegacyTokens(): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem("doc_intel_token");
    localStorage.removeItem("doc_intel_refresh_token");
  }
}

// ── Session refresh ─────────────────────────────────────────────────────────
// Access tokens live 15 minutes; the refresh token (httpOnly cookie, 7 days) renews them. All concurrent
// 401s in a tab share one refresh call, because refresh tokens are single-use (rotation).
let refreshInFlight: Promise<boolean> | null = null;

export async function tryRefreshSession(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const stored = localStorage.getItem("doc_intel_refresh_token");
        const r = await fetch(`${getApiBaseUrl()}/api/auth/refresh`, {
          method: "POST",
          credentials: "include",
          headers: stored ? { "Content-Type": "application/json" } : undefined,
          body: stored ? JSON.stringify({ refresh_token: stored }) : undefined,
        });
        if (!r.ok) return false;
        const data = await r.json().catch(() => ({}));
        if (data?.access_token) localStorage.setItem("doc_intel_token", data.access_token);
        if (data?.refresh_token) localStorage.setItem("doc_intel_refresh_token", data.refresh_token);
        return true;
      } catch {
        return false;
      } finally {
        setTimeout(() => { refreshInFlight = null; }, 0);
      }
    })();
  }
  return refreshInFlight;
}

function handleSessionExpired(): void {
  clearLegacyTokens();
  const publicPaths = ["/", "/pricing"];
  if (typeof window !== "undefined" && !publicPaths.includes(window.location.pathname)) {
    // back to sign-in, then straight back to this page
    const here = window.location.pathname + window.location.search;
    window.location.href = `/?signin=1&session=expired&next=${encodeURIComponent(here)}`;
  }
}

// ── Request wrapper ─────────────────────────────────────────────────────────

/*
 * The API runs on a free plan that sleeps when idle. While it boots, the proxy answers 502/503/504 or the
 * connection fails. Requests wait it out (with a visible notice) instead of failing on the first try. A 504 is
 * not retried for writes: the server may have received them.
 */
const WAKE_BUDGET_MS = 75_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchWhileWaking(url: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method || "GET").toUpperCase();
  const idempotent = method === "GET" || method === "HEAD";
  const started = Date.now();
  for (let attempt = 0; ; attempt++) {
    let retry: boolean;
    try {
      const res = await fetch(url, init);
      retry = res.status === 502 || res.status === 503 || (res.status === 504 && idempotent);
      if (!retry || Date.now() - started > WAKE_BUDGET_MS) {
        setServerWaking(false);
        return res;
      }
    } catch (err) {
      if (Date.now() - started > WAKE_BUDGET_MS) {
        setServerWaking(false);
        throw err;
      }
    }
    setServerWaking(true);
    await sleep(Math.min(1000 * 2 ** attempt, 8000));
  }
}

/**
 * A sentence a person can act on, never "Request failed (500)". The server's own reason wins when it gave one
 * (it is written for users); validation errors name the first field; otherwise the status decides.
 */
export function describeFailure(status: number, detail: unknown): string {
  if (typeof detail === "string" && detail.trim() && status < 500) return detail;
  if (Array.isArray(detail) && detail.length) {
    const first = detail[0] as { loc?: unknown[]; msg?: string };
    const field = Array.isArray(first.loc) ? String(first.loc[first.loc.length - 1]).replace(/_/g, " ") : "";
    if (first.msg) return field ? `${field[0].toUpperCase()}${field.slice(1)}: ${first.msg}` : first.msg;
  }
  if (status === 413) return "That file is too large to upload.";
  if (status === 429) return "Too many attempts in a short time. Wait a minute and try again.";
  if (status === 403) return "You don't have access to this.";
  if (status === 404) return "That item no longer exists. It may have been deleted.";
  if (status >= 500) return "Quorum's server hit a problem. Try again in a moment.";
  return "Something went wrong. Try again.";
}

async function request<T>(path: string, options: RequestInit = {}, retried = false): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (typeof window !== "undefined") {
    const token = localStorage.getItem("doc_intel_token");
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  let response: Response;
  try {
    response = await fetchWhileWaking(`${getApiBaseUrl()}${path}`, {
      ...options,
      headers,
      credentials: "include",
    });
  } catch {
    throw new Error("Can't reach Quorum's server. Check your connection and try again.");
  }

  if (response.status === 401) {
    // Login attempts: surface the server's reason ("Invalid email or password", "2FA code required")
    if (path.startsWith("/api/auth/login")) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.detail || "Invalid email or password");
    }
    const isAuthCall = /^\/api\/auth\/(login|refresh|register|guest)/.test(path);
    if (!isAuthCall && !retried && (await tryRefreshSession())) {
      return request<T>(path, options, true);
    }
    if (!isAuthCall) handleSessionExpired();
    throw new Error("Your session has expired. Please sign in again.");
  }

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(describeFailure(response.status, errData.detail));
  }

  if (response.status === 204) {
    return null as unknown as T;
  }

  return response.json() as Promise<T>;
}

// ── Exported API Client ─────────────────────────────────────────────────────

export const api = {
  // Authentication
  login: async (email: string, password: string, totpCode?: string): Promise<{ access_token: string; refresh_token: string; token_type: string }> => {
    const data = await request<{ access_token: string; refresh_token: string; token_type: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, ...(totpCode ? { totp_code: totpCode } : {}) }),
    });
    if (typeof window !== "undefined" && data?.access_token) {
      localStorage.setItem("doc_intel_token", data.access_token);
      if (data.refresh_token) {
        localStorage.setItem("doc_intel_refresh_token", data.refresh_token);
      }
    }
    return data;
  },

  logout: async (): Promise<void> => {
    clearLegacyTokens();
    return request("/api/auth/logout", {
      method: "POST",
    });
  },

  register: async (email: string, password: string, fullName: string, role: string): Promise<UserResponse> => {
    return request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password, full_name: fullName, role }),
    });
  },

  getMe: async (): Promise<UserResponse> => {
    return request("/api/auth/me");
  },

  /** A private workspace on the real pipeline, no sign-up; deleted after a day. */
  startGuest: async (): Promise<void> => {
    const data = await request<{ access_token: string; refresh_token: string }>("/api/auth/guest", { method: "POST" });
    if (typeof window !== "undefined" && data?.access_token) {
      localStorage.setItem("doc_intel_token", data.access_token);
      if (data.refresh_token) localStorage.setItem("doc_intel_refresh_token", data.refresh_token);
    }
  },

  /** Keep a guest workspace: turn it into a permanent account. */
  claimGuest: async (email: string, password: string, fullName: string): Promise<UserResponse> => {
    return request("/api/auth/guest/claim", {
      method: "POST",
      body: JSON.stringify({ email, password, full_name: fullName }),
    });
  },

  updateProfile: async (data: { full_name?: string; email?: string }): Promise<UserResponse> => {
    return request("/api/auth/me", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  changePassword: async (currentPassword: string, newPassword: string): Promise<void> => {
    return request("/api/auth/me/password", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    });
  },

  // Team Management (Admin only)
  listUsers: async (): Promise<UserResponse[]> => {
    return request("/api/auth/users");
  },

  updateUserRole: async (userId: string, role: string): Promise<UserResponse> => {
    return request(`/api/auth/users/${userId}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    });
  },

  deleteUser: async (userId: string): Promise<void> => {
    return request(`/api/auth/users/${userId}`, { method: "DELETE" });
  },

  refreshToken: async (refreshToken?: string): Promise<{ access_token: string; refresh_token: string; token_type: string }> => {
    return request("/api/auth/refresh", {
      method: "POST",
      body: refreshToken ? JSON.stringify({ refresh_token: refreshToken }) : undefined,
    });
  },

  // Documents
  uploadDocument: async (file: File): Promise<DocumentResponse> => {
    const formData = new FormData();
    formData.append("file", file);
    return request("/api/documents/upload", {
      method: "POST",
      body: formData,
    });
  },

  batchUploadDocuments: async (files: File[]): Promise<BatchUploadResponse> => {
    const formData = new FormData();
    files.forEach((file) => formData.append("files", file));
    return request("/api/documents/batch-upload", {
      method: "POST",
      body: formData,
    });
  },

  exportDocumentErp: async (documentId: string, format: "quickbooks" | "xero" | "sap" | "universal"): Promise<any> => {
    return request(`/api/documents/${documentId}/export/${format}`);
  },

  listDocuments: async (category?: string, status?: string, skip?: number, limit?: number): Promise<DocumentSimpleResponse[]> => {
    let url = "/api/documents";
    const params = new URLSearchParams();
    if (category) params.append("category", category);
    if (status) params.append("status", status);
    if (skip !== undefined) params.append("skip", skip.toString());
    if (limit !== undefined) params.append("limit", limit.toString());
    if (params.toString()) {
      url += `?${params.toString()}`;
    }
    return request(url);
  },

  getDocument: async (id: string): Promise<DocumentResponse> => {
    return request(`/api/documents/${id}`);
  },

  reprocessDocument: async (id: string): Promise<DocumentResponse> => {
    return request(`/api/documents/${id}/reprocess`, {
      method: "POST",
    });
  },

  deleteDocument: async (id: string): Promise<void> => {
    return request(`/api/documents/${id}`, {
      method: "DELETE",
    });
  },

  updateDocument: async (id: string, data: { filename?: string; category?: string }): Promise<DocumentResponse> => {
    return request(`/api/documents/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  bulkDeleteDocuments: async (documentIds: string[]): Promise<{ message: string; count: number }> => {
    return request("/api/documents/bulk-delete", {
      method: "POST",
      body: JSON.stringify({ document_ids: documentIds }),
    });
  },

  // Notifications
  getNotifications: async (): Promise<NotificationResponse[]> => {
    return request("/api/notifications");
  },

  markNotificationRead: async (id: string): Promise<unknown> => {
    return request(`/api/notifications/${id}/read`, { method: "POST" });
  },

  // Review
  getReviewQueue: async (): Promise<DocumentSimpleResponse[]> => {
    return request("/api/review/queue");
  },

  lockDocument: async (id: string): Promise<{ message: string; locked_by: string }> => {
    return request(`/api/review/${id}/lock`, {
      method: "POST",
    });
  },

  unlockDocument: async (id: string, lockToken?: string): Promise<{ message: string }> => {
    const queryStr = lockToken ? `?lock_token=${lockToken}` : "";
    return request(`/api/review/${id}/unlock${queryStr}`, {
      method: "POST",
    });
  },

  heartbeatDocumentLock: async (id: string, lockToken?: string): Promise<{ message: string; ttl_seconds: number }> => {
    const queryStr = lockToken ? `?lock_token=${lockToken}` : "";
    return request(`/api/review/${id}/heartbeat${queryStr}`, {
      method: "POST",
    });
  },

  updateField: async (documentId: string, fieldId: string, data: { extracted_value?: string; consensus_value?: string; validation_status?: string; validation_notes?: string }): Promise<ExtractedField> => {
    return request(`/api/review/${documentId}/fields/${fieldId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  approveDocument: async (id: string): Promise<{ message: string; document_id: string; status: string }> => {
    return request(`/api/review/${id}/approve`, {
      method: "POST",
    });
  },

  rejectDocument: async (id: string): Promise<{ message: string; document_id: string; status: string }> => {
    return request(`/api/review/${id}/reject`, {
      method: "POST",
    });
  },

  // Search
  searchDocuments: async (query: string, filters?: { category?: string; status?: string; min_confidence?: number } | string, status?: string, minScore?: number, expand?: boolean): Promise<SearchResultItem[]> => {
    const params = new URLSearchParams({ q: query });
    if (typeof filters === "object" && filters !== null) {
      if (filters.category) params.append("category", filters.category);
      if (filters.status) params.append("status", filters.status);
      if (filters.min_confidence !== undefined) params.append("min_confidence", filters.min_confidence.toString());
    } else {
      if (typeof filters === "string") params.append("category", filters);
      if (status) params.append("status", status);
      if (minScore !== undefined) params.append("min_score", minScore.toString());
      if (expand) params.append("expand", "true");
    }
    return request(`/api/search?${params.toString()}`);
  },

  searchMetadata: async (query: string, category?: string, status?: string, minScore?: number, expand?: boolean): Promise<SearchResultItem[]> => {
    const params = new URLSearchParams({ q: query });
    if (category) params.append("category", category);
    if (status) params.append("status", status);
    if (minScore !== undefined) params.append("min_score", minScore.toString());
    if (expand) params.append("expand", "true");
    return request(`/api/search?${params.toString()}`);
  },

  ragQuery: async (documentIds: string[], question: string): Promise<{ answer: unknown }> => {
    return request("/api/search/rag", {
      method: "POST",
      body: JSON.stringify({ document_ids: documentIds, question }),
    });
  },

  semanticSearch: async (query: string, category?: string, limit?: number): Promise<SemanticSearchResult[]> => {
    const rows = await request<{ document_id: string; filename: string; category: string | null; confidence_score: number; excerpt: string }[]>(
      "/api/search/semantic",
      { method: "POST", body: JSON.stringify({ query, category: category || null, n_results: limit || 10 }) }
    );
    return (rows || []).map((r) => ({
      id: r.document_id,
      filename: r.filename,
      category: r.category,
      confidence_score: r.confidence_score,
      excerpt: r.excerpt,
      score: r.confidence_score,
      consensus_score: r.confidence_score,
      type: "file" as const,
    }));
  },

  searchSemantic: async (query: string, category?: string, limit?: number): Promise<SemanticSearchResult[]> => {
    return api.semanticSearch(query, category, limit);
  },

  searchSuggestions: async (query: string): Promise<string[]> => {
    return request(`/api/search/suggest?q=${encodeURIComponent(query)}`);
  },

  searchSuggest: async (query: string): Promise<string[]> => {
    return request(`/api/search/suggest?q=${encodeURIComponent(query)}`);
  },

  getBookmarks: async (): Promise<BookmarkResponse[]> => {
    return request("/api/bookmarks");
  },

  listBookmarks: async (): Promise<BookmarkResponse[]> => {
    return request("/api/bookmarks");
  },

  createBookmark: async (
    dataOrName: BookmarkCreate | string,
    queryText?: string,
    filters?: Record<string, unknown>
  ): Promise<BookmarkResponse> => {
    const payload = typeof dataOrName === "string"
      ? { name: dataOrName, query_text: queryText || "", filters }
      : dataOrName;
    return request("/api/bookmarks", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteBookmark: async (id: string): Promise<void> => {
    return request(`/api/bookmarks/${id}`, {
      method: "DELETE",
    });
  },

  expandSearch: async (query: string): Promise<ExpandQueryResponse> => {
    return request("/api/search/expand", {
      method: "POST",
      body: JSON.stringify({ query }),
    });
  },

  expandQuery: async (query: string): Promise<ExpandQueryResponse> => {
    return request("/api/search/expand", {
      method: "POST",
      body: JSON.stringify({ query }),
    });
  },

  exportSearchResults: async (query: string, format: "csv" | "pdf", category?: string, status?: string, minScore?: number): Promise<Blob> => {
    const params = new URLSearchParams({ format });
    if (query) params.append("query", query);
    if (category) params.append("category", category);
    if (status) params.append("status", status);
    if (minScore !== undefined) params.append("min_score", minScore.toString());

    let token: string | null = null;
    const cookieMatch = typeof document !== "undefined" && document.cookie && document.cookie.match(/(?:^|; )access_token=([^;]*)/);
    if (cookieMatch) {
      token = decodeURIComponent(cookieMatch[1]);
    }
    const legacyToken = typeof window !== "undefined" ? localStorage.getItem("doc_intel_token") : null;
    if (legacyToken) {
      token = legacyToken;
    }

    const send = () => {
      const fresh = typeof window !== "undefined" ? localStorage.getItem("doc_intel_token") : null;
      const auth = fresh || token;
      return fetch(`${getApiBaseUrl()}/api/search/export?${params.toString()}`, {
        headers: { ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        credentials: "include",
      });
    };
    let response = await send();
    if (response.status === 401 && (await tryRefreshSession())) response = await send();
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(`Export failed. ${describeFailure(response.status, errData.detail)}`);
    }
    return response.blob();
  },

  // Analytics
  getKpis: async (): Promise<KPIMetrics> => {
    return request("/api/analytics/kpis");
  },

  getCharts: async (): Promise<ChartData> => {
    return request("/api/analytics/charts");
  },

  getAuditLogs: async (limit: number = 50): Promise<AuditLogResponse[]> => {
    return request(`/api/analytics/audit-logs?limit=${limit}`);
  },

  getSpendByVendor: async (days: number = 30): Promise<{ vendor_name: string; currency: string | null; invoice_count: number; without_total: number; total_spend: number; avg_invoice_value: number; confidence: number }[]> => {
    return request(`/api/analytics/spend-by-vendor?days=${days}`);
  },

  getSpendAlerts: async (): Promise<{ id: string; severity: string; type: string; title: string; message: string; document_id?: string; vendor_name?: string; timestamp: string }[]> => {
    return request("/api/analytics/alerts");
  },

  getDynamicAlerts: async (): Promise<any[]> => {
    return request("/api/analytics/alerts");
  },

  getReconciliationVariances: async (): Promise<any> => {
    return request("/api/analytics/reconciliation-variances");
  },

  getAgentStats: async (): Promise<{
    avg_critic_score: number;
    avg_auditor_score: number;
    avg_confidence: number;
    flagged_fields_count: number;
    total_fields: number;
    flag_rate_pct: number;
    documents_processed: number;
    documents_failed: number;
    agent_latency: { name: string; latency: number }[];
  }> => {
    return request("/api/analytics/agent-stats");
  },

  getSearchStats: async (): Promise<{
    top_queries: { text: string; count: number }[];
    zero_result_queries: { query: string; timestamp: string; count: number }[];
    avg_latency_ms: number;
    daily_volume: { date: string; count: number }[];
  }> => {
    return request("/api/analytics/search-stats");
  },

  getCrawlStats: async (): Promise<{
    total_pages: number;
    avg_pagerank: number;
    top_pages: { name: string; rank: number; url: string }[];
    pagerank_distribution: { bucket: string; count: number }[];
  }> => {
    return request("/api/analytics/crawl-stats");
  },

  getVolumeTrends: async (days: number = 30): Promise<{ date: string; count: number; spend: number }[]> => {
    return request(`/api/analytics/volume-trends?days=${days}`);
  },

  // Web Crawler
  crawlUrl: async (url: string, maxDepth: number = 2): Promise<{ job_id: string; status: string; pages_crawled?: number }> => {
    return request("/api/crawl", {
      method: "POST",
      body: JSON.stringify({ url, max_depth: maxDepth }),
    });
  },

  startCrawl: async (startUrl: string, maxDepth: number = 2): Promise<{ message: string; job_id?: string }> => {
    return request("/api/crawl", {
      method: "POST",
      body: JSON.stringify({ url: startUrl, max_depth: maxDepth }),
    });
  },

  getCrawledPages: async (): Promise<CrawledPage[]> => {
    return request("/api/crawl/pages");
  },

  recalculatePageRank: async (): Promise<{ message: string }> => {
    return request("/api/crawl/pagerank", {
      method: "POST",
    });
  },

  // Review Submissions
  submitReview: async (
    documentId: string,
    updates: any[],
    lockToken?: string,
    deletedKeys?: string[]
  ): Promise<{ message: string; document?: DocumentResponse }> => {
    const lockQuery = lockToken ? `?lock_token=${encodeURIComponent(lockToken)}` : "";
    return request(`/api/review/${documentId}/submit${lockQuery}`, {
      method: "POST",
      body: JSON.stringify({
        updates: updates.map((u) => ({
          field_key: u.field_key,
          consensus_value: String(u.consensus_value ?? u.corrected_value ?? u.value ?? ""),
          confidence: u.confidence || 1.0,
        })),
        deleted_field_keys: deletedKeys,
      }),
    });
  },

  streamDocumentPipeline: (documentId: string): EventSource => {
    const url = `${getApiBaseUrl()}/api/streaming/documents/${encodeURIComponent(documentId)}/stream`;
    const token = typeof window !== "undefined" ? localStorage.getItem("doc_intel_token") : null;
    const cookieMatch = typeof document !== "undefined" && document.cookie
      ? document.cookie.match(/(?:^|; )access_token=([^;]*)/)
      : null;
    const cookieToken = cookieMatch ? decodeURIComponent(cookieMatch[1]) : null;
    const authToken = token || cookieToken;

    if (!authToken) {
      return new EventSource(url, { withCredentials: true });
    }

    const separator = url.includes("?") ? "&" : "?";
    return new EventSource(`${url}${separator}token=${encodeURIComponent(authToken)}`, {
      withCredentials: true,
    });
  },

  // API Keys (Settings)
  generateApiKey: async (name: string, expiresInDays?: number): Promise<ApiKeyCreateResponse> => {
    return request("/api/auth/apikeys", {
      method: "POST",
      body: JSON.stringify({ name, expires_in_days: expiresInDays }),
    });
  },

  listApiKeys: async (): Promise<ApiKeyResponse[]> => {
    return request("/api/auth/apikeys");
  },

  revokeApiKey: async (id: string): Promise<void> => {
    return request(`/api/auth/apikeys/${id}`, {
      method: "DELETE",
    });
  },

  // Comments (Review Workspace)
  getComments: async (documentId: string): Promise<CommentResponse[]> => {
    return request(`/api/documents/${documentId}/comments`);
  },

  createComment: async (documentId: string, content: string, fieldKey: string | null = null): Promise<CommentResponse> => {
    return request(`/api/documents/${documentId}/comments`, {
      method: "POST",
      body: JSON.stringify({ content, field_key: fieldKey }),
    });
  },

  deleteComment: async (commentId: string): Promise<void> => {
    return request(`/api/documents/comments/${commentId}`, {
      method: "DELETE",
    });
  },

  // RAG Chat
  askRag: async (
    documentIds: string[],
    question: string,
    sessionId?: string,
    history?: { role: string; content: string }[]
  ): Promise<{
    session_id: string;
    answer: string;
    citations: { document_id: string; filename: string; field_key?: string; quote: string; verified?: boolean }[];
    latency_ms: number;
    /** "primary:<gemini model>", "secondary_groq:<model>", "cache" or "local-extractive" */
    answered_by?: string;
  }> => {
    return request("/api/rag/ask", {
      method: "POST",
      body: JSON.stringify({
        document_ids: documentIds,
        question,
        session_id: sessionId,
        history: history ?? [],
      }),
    });
  },

  askRagStream: (
    _documentIds: string[],
    _question: string,
    _sessionId?: string,
    _history?: { role: string; content: string }[]
  ): EventSource => {
    void _documentIds;
    void _question;
    void _sessionId;
    void _history;
    throw new Error("Use fetchRagStream for streaming.");
  },

  fetchRagStream: async (
    documentIds: string[],
    question: string,
    sessionId?: string,
    history?: { role: string; content: string }[]
  ): Promise<Response> => {
    try {
      const send = () => fetch(`${getApiBaseUrl()}/api/rag/stream`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(typeof window !== "undefined" && localStorage.getItem("doc_intel_token")
            ? { Authorization: `Bearer ${localStorage.getItem("doc_intel_token")}` }
            : {}),
        },
        credentials: "include",
        body: JSON.stringify({
          document_ids: documentIds,
          question,
          session_id: sessionId,
          history: history ?? [],
        }),
      });
      let res = await send();
      if (res.status === 401 && (await tryRefreshSession())) res = await send();
      return res;
    } catch (err) {
      throw err;
    }
  },

  getRagSession: async (sessionId: string): Promise<{
    session_id: string;
    messages: { role: string; content: string }[];
    turn_count: number;
  }> => {
    return request(`/api/rag/session/${sessionId}`);
  },

  clearRagSession: async (sessionId: string): Promise<void> => {
    return request(`/api/rag/session/${sessionId}`, { method: "DELETE" });
  },

  getRagHistory: async (limit = 20): Promise<{
    id: string;
    session_id: string;
    question: string;
    answer_preview: string;
    doc_count: number;
    citations_count: number;
    timestamp: string;
  }[]> => {
    return request(`/api/rag/history?limit=${limit}`);
  },

  // 2FA / TOTP
  setup2FA: async (): Promise<{
    secret: string;
    qr_code_uri: string;
    qr_code_image: string;
    message: string;
  }> => {
    return request("/api/auth/2fa/setup", { method: "POST" });
  },

  verify2FA: async (totpCode: string): Promise<{ message: string; totp_enabled: boolean }> => {
    return request("/api/auth/2fa/verify", { method: "POST", body: JSON.stringify({ totp_code: totpCode }) });
  },

  disable2FA: async (totpCode: string): Promise<{ message: string; totp_enabled: boolean }> => {
    return request("/api/auth/2fa/disable", { method: "POST", body: JSON.stringify({ totp_code: totpCode }) });
  },

  validate2FA: async (totpCode: string): Promise<{ valid: boolean; message: string }> => {
    return request("/api/auth/2fa/validate", { method: "POST", body: JSON.stringify({ totp_code: totpCode }) });
  },

  // Synonyms & Line Items
  getSynonyms: async (): Promise<Record<string, string[]>> => {
    return request("/api/documents/settings/synonyms");
  },

  updateSynonyms: async (data: Record<string, string[]>): Promise<any> => {
    return request("/api/documents/settings/synonyms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  },

  getDocumentProbabilities: async (documentId: string): Promise<Record<string, number>> => {
    return request(`/api/documents/${documentId}/probabilities`);
  },

  getDocumentAuditLineItems: async (documentId: string): Promise<{
    line_items: any[];
    audit_results: any[];
  }> => {
    return request(`/api/documents/${documentId}/audit-line-items`);
  },

  getFormalAudit: async (documentId: string): Promise<{
    document_id: string;
    smt_verification: {
      is_satisfiable: boolean;
      status: 'SAT' | 'UNSAT';
      claimed_total: number;
      computed_total: number;
      arithmetic_delta: number;
      subtotal: number;
      tax_amount: number;
      math_accuracy_score: number;
      unsat_core_reasons: string[];
    };
    merkle_provenance: {
      seal_id: string;
      merkle_root: string;
      algorithm: string;
      leaf_count: number;
      timestamp: string;
      field_hashes: Record<string, string>;
      audit_receipt: Record<string, any>;
    };
  }> => {
    return request(`/api/documents/${documentId}/formal-audit`);
  },

  // Benchmarks
  getBenchmarks: async (): Promise<BenchmarkReport> => {
    return request("/api/v1/benchmarks/latest");
  },

  runBenchmarks: async (sampleSize = 12): Promise<BenchmarkReport> => {
    return request(`/api/v1/benchmarks/run?sample_size=${sampleSize}`, { method: "POST" });
  },

  // Webhooks
  listWebhooks: async (): Promise<WebhookResponse[]> => {
    return request("/api/webhooks");
  },

  registerWebhook: async (data: WebhookCreateRequest): Promise<WebhookCreateResponse> => {
    return request("/api/webhooks", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  deleteWebhook: async (webhookId: string): Promise<void> => {
    return request(`/api/webhooks/${webhookId}`, {
      method: "DELETE",
    });
  },

  revokeWebhook: async (webhookId: string): Promise<void> => {
    return request(`/api/webhooks/${webhookId}`, {
      method: "DELETE",
    });
  },

  // Health
  getHealth: async (): Promise<HealthStatus> => {
    return request("/health");
  },

  // Generic HTTP
  get: async <T>(path: string): Promise<T> => {
    return request<T>(path, { method: "GET" });
  },

  post: async <T>(path: string, body?: unknown): Promise<T> => {
    return request<T>(path, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    });
  },

  put: async <T>(path: string, body?: unknown): Promise<T> => {
    return request<T>(path, {
      method: "PUT",
      body: body ? JSON.stringify(body) : undefined,
    });
  },

  delete: async <T = void>(path: string): Promise<T> => {
    return request<T>(path, { method: "DELETE" });
  },
};
