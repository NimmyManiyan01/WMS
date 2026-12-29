/**
 * KaizenX Mobile API Service
 * Connects directly to Python FastAPI backend (Port 8000)
 */

let serverBaseUrl = "";
let accessToken: string | null = null;

export function setServerBaseUrl(url: string) {
  if (url && url.trim()) {
    let clean = url.trim();
    if (!clean.startsWith("http://") && !clean.startsWith("https://")) {
      clean = `https://${clean}`;
    }
    if (clean.endsWith("/")) {
      clean = clean.slice(0, -1);
    }
    if (!clean.startsWith("https://")) throw new Error("HTTPS is required");
    serverBaseUrl = clean;
  }
}

export function getServerBaseUrl(): string {
  return serverBaseUrl;
}

export async function mobileRequest<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  if (!serverBaseUrl) throw new Error("Configure the HTTPS server address first");
  const url = `${serverBaseUrl}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;
  const headers = new Headers(options.headers || {});
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  if (typeof options.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      let errorDetail = `HTTP ${response.status} ${response.statusText}`;
      try {
        const payload = await response.json();
        if (payload && typeof payload === "object") {
          errorDetail = payload.detail || payload.message || errorDetail;
        }
      } catch {
        // fallback
      }
      throw new Error(errorDetail);
    }

    if (response.status === 204) return undefined as T;
    return response.json();
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

export const mobileApi = {
  // Check backend health
  async checkHealth(): Promise<boolean> {
    try {
      const res = await fetch(`${serverBaseUrl}/`, { method: "GET" });
      return res.ok;
    } catch {
      return false;
    }
  },

  // Login Gate Security Staff
  async loginStaff(username: string, password: string): Promise<any> {
    accessToken = null;
    const user = await mobileRequest<any>("/api/v1/auth/login", {
      method: "POST", body: JSON.stringify({ username, password, account_kind: "staff", client: "mobile" }),
    });
    accessToken = user.token;
    return user;
  },
  async logout(): Promise<void> {
    try { await mobileRequest("/api/v1/auth/logout", { method: "POST" }); }
    finally { accessToken = null; }
  },

  async getPurchaseOrders(): Promise<any[]> {
    return mobileRequest<any[]>("/api/v1/procurement/purchase-orders");
  },
  async getAsns(): Promise<any[]> {
    return mobileRequest<any[]>("/api/v1/procurement/asns");
  },
  async getGateEntries(): Promise<any[]> {
    return mobileRequest<any[]>("/api/gate-entries");
  },

  // Submit New Gate Entry directly to backend
  async createGateEntry(data: {
    po_number: string;
    vehicle_number: string;
    driver_name: string;
    driver_contact?: string;
    supplier_name: string;
    asn_reference?: string;
    line_items?: any[];
    remarks?: string;
  }): Promise<any> {
    const payload = {
      po_number: data.po_number,
      vehicle_number: data.vehicle_number,
      driver_name: data.driver_name,
      driver_contact: data.driver_contact || "",
      supplier_name: data.supplier_name,
      asn_reference: data.asn_reference || "",
      line_items: data.line_items || [],
      remarks: data.remarks || "Gate Entry recorded via KaizenX Mobile Scanner",
      status: "PO_VERIFIED",
    };

    return mobileRequest<any>("/api/gate-entries", {
      method: "POST", body: JSON.stringify(payload),
    });
  },
};
