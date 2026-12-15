import type { Backend, EntityName, Rec, User } from "./types";
import { AppError } from "./types";

const KEY = "hx_token";

function norm<T extends Record<string, any>>(r: T): T {
  // API uses integer ids; the UI treats every id as a string.
  const o: any = { ...r };
  for (const k of ["id", "created_by", "assigned_to", "owner_id", "client_id", "project_id", "enquiry_id"]) if (o[k] != null) o[k] = String(o[k]);
  return o;
}
function denorm(d: Record<string, any>) {
  const o: any = { ...d };
  for (const k of ["assigned_to", "owner_id", "client_id", "project_id", "enquiry_id"]) if (k in o) o[k] = o[k] === "" || o[k] == null ? null : Number(o[k]);
  for (const k of Object.keys(o)) if (o[k] === "") o[k] = null;
  return o;
}

export function httpBackend(base: string): Backend {
  let token: string | null = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
  async function call(path: string, opts: RequestInit = {}) {
    const headers: any = { ...(opts.headers || {}) };
    if (!(opts.body instanceof FormData)) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = "Bearer " + token;
    let res: Response;
    try { res = await fetch(base + path, { ...opts, headers }); }
    catch { throw new AppError("Cannot reach the server. Check that the backend is running."); }
    const ct = res.headers.get("content-type") || "";
    const body = ct.includes("json") ? await res.json() : await res.text();
    if (!res.ok) {
      const d = (body as any)?.detail;
      const msg = typeof d === "string" ? d : Array.isArray(d) ? d.map((x: any) => `${(x.loc || []).slice(-1)[0]}: ${x.msg}`).join("; ") : "Request failed";
      if (res.status === 401 && path !== "/api/auth/login") { token = null; localStorage.removeItem(KEY); }
      throw new AppError(msg);
    }
    return body;
  }
  return {
    kind: "api",
    async ready() { try { const r = await call("/api/auth/signup-open"); return { ok: true, hasUsers: r.hasUsers }; } catch (e: any) { return { ok: false, message: e.message }; } },
    async session() { if (!token) return null; try { return norm(await call("/api/auth/me")); } catch { return null; } },
    async login(email, password) {
      const r = await call("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      token = r.token; localStorage.setItem(KEY, r.token); return norm(r.user);
    },
    register: (d) => call("/api/auth/register", { method: "POST", body: JSON.stringify(d) }),
    async logout() { token = null; localStorage.removeItem(KEY); },
    async updateProfile(d) { return norm(await call("/api/auth/me", { method: "PATCH", body: JSON.stringify(d) })); },
    async changePassword(current_password, new_password) { await call("/api/auth/password", { method: "POST", body: JSON.stringify({ current_password, new_password }) }); },
    async listUsers() { return (await call("/api/users")).map(norm); },
    async createUser(d) { return norm(await call("/api/users", { method: "POST", body: JSON.stringify(d) })); },
    async updateUser(id, d) { return norm(await call(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(d) })); },
    async resetPassword(id, new_password) { await call(`/api/users/${id}/password`, { method: "POST", body: JSON.stringify({ new_password }) }); },
    async deleteUser(id) { await call(`/api/users/${id}`, { method: "DELETE" }); },
    async list(e: EntityName) { return (await call(`/api/${e}`)).map(norm) as Rec[]; },
    async create(e, d) { const r = await call(`/api/${e}`, { method: "POST", body: JSON.stringify(denorm(d)) }); return r.pending ? r : norm(r); },
    async update(e, id, d) { const r = await call(`/api/${e}/${id}`, { method: "PATCH", body: JSON.stringify(denorm(d)) }); return r.pending ? r : norm(r); },
    async remove(e, id) { const r = await call(`/api/${e}/${id}`, { method: "DELETE" }); if (r?.pending) return r; },
    async listRequests() { return call("/api/requests"); },
    async decide(id, approve, note) { await call(`/api/requests/${id}/decision`, { method: "POST", body: JSON.stringify({ approve, note }) }); },
    async getSettings() { return call("/api/settings"); },
    async saveSettings(s) { await call("/api/settings", { method: "PUT", body: JSON.stringify(s) }); },
    demoAccounts: () => call("/api/auth/demo-accounts"),
    forgotPassword: (email) => call("/api/auth/forgot", { method: "POST", body: JSON.stringify({ email }) }),
    async resetWithToken(token, new_password) { await call("/api/auth/reset", { method: "POST", body: JSON.stringify({ token, new_password }) }); },
    async unlockUser(id) { await call(`/api/users/${id}/unlock`, { method: "POST" }); },
    async decideSignup(id, approve, role) { await call(`/api/users/${id}/signup`, { method: "POST", body: JSON.stringify({ approve, role }) }); },
    async upload(file) {
      const fd = new FormData(); fd.append("file", file);
      const r = await call("/api/uploads", { method: "POST", body: fd });
      return { name: r.name, url: base + r.url };
    },
    async download(filename, text) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
      a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
  };
}
