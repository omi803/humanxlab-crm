// Backend that runs inside a claude.ai artifact, storing data in the artifact's shared database.
// It applies the same role rules as the Python API, but in the browser: suitable for a demo prototype.
import type { Backend, EntityName, Rec, Role, User } from "./types";
import { AppError, ENTITY_NAMES } from "./types";
import { can, needsApproval, isImportant, canDecide, canApproveSignups, seesAllRequests, DEFAULT_SETTINGS, SIGNUP_ROLES_FOR_DELEGATES, type AccessSettings, type ChangeReq } from "./permissions";
import { passwordProblem } from "./util";

declare global { interface Window { claude?: { use(name: string): Promise<any> } } }

const SKEY = "hx_art_session";
const ROUNDS = 310000;
const MAX_FAILS = 5, LOCK_MIN = 15;
const strongOrThrow = (pw: string) => { const m = passwordProblem(pw); if (m) throw new AppError(m); };
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(pw: string, salt: Uint8Array, rounds: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: rounds }, key, 256));
}
export async function hashPassword(pw: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2_sha256$${ROUNDS}$${b64(salt)}$${b64(await pbkdf2(pw, salt, ROUNDS))}`;
}
async function verify(pw: string, stored: string) {
  try {
    const [, r, s, d] = stored.split("$");
    const calc = await pbkdf2(pw, unb64(s), Number(r));
    const want = unb64(d);
    return calc.length === want.length && calc.every((b, i) => b === want[i]);
  } catch { return false; }
}
const nowIso = () => new Date().toISOString();
const newId = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "").slice(0, 16) : String(Date.now()) + Math.random().toString(36).slice(2, 8));
const strip = (u: any): User => { const { password_hash, failed_logins, ...rest } = u; return rest as User; };

export function artifactBackend(): Backend {
  let db: any = null;
  let assets: any = null;
  let downloads: any = null;
  const cache: Record<string, Map<string, any>> = {};
  const loaded: Record<string, boolean> = {};
  const waiters: Record<string, (() => void)[]> = {};
  const listeners = new Set<() => void>();
  let me: User | null = null;
  const COLS = ["users", ...ENTITY_NAMES, "requests", "settings"];
  let notifyTimer: any = null;
  const notify = () => { clearTimeout(notifyTimer); notifyTimer = setTimeout(() => listeners.forEach((f) => f()), 30); };

  function col(name: string) { return "hx_" + name; }
  function waitLoaded(name: string, ms = 12000) {
    if (loaded[name]) return Promise.resolve();
    return new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new AppError("The shared database did not answer. Check your connection and reload.")), ms);
      (waiters[name] ||= []).push(() => { clearTimeout(t); res(); });
    });
  }
  function subscribe(name: string) {
    cache[name] = new Map();
    db.collection(col(name)).onSnapshot((snap: any) => {
      const m = new Map<string, any>();
      for (const d of snap.docs) m.set(d.id, { ...d.data(), id: d.id });
      cache[name] = m;
      if (!snap.metadata.fromCache && !loaded[name]) { loaded[name] = true; (waiters[name] || []).forEach((f) => f()); waiters[name] = []; }
      if (me && name === "users") { const u = m.get(String(me.id)); if (u) me = strip(u); }
      notify();
    }, (e: any) => { console.warn("db listener", name, e); });
  }
  const all = (name: string) => [...(cache[name]?.values() || [])];
  function requireMe() { if (!me) throw new AppError("Please sign in again"); return me; }
  function requireAdmin() { const u = requireMe(); if (u.role !== "admin") throw new AppError("Only an administrator can do this"); return u; }
  const findEmail = (email: string) => all("users").find((u) => u.email === email.trim().toLowerCase());
  const settings = (): AccessSettings => ({ ...DEFAULT_SETTINGS, ...(cache.settings?.get("access") || {}) });
  const LABEL: Record<string, string> = { clients: "client", enquiries: "enquiry", quotations: "quotation", projects: "project", activities: "follow-up", tickets: "support request" };
  function summary(e: string, action: string, data: any, rec?: any) {
    const t = ["organisation", "title", "name", "subject", "reference"].map((k) => data?.[k] || rec?.[k]).find(Boolean) || "";
    return `${{ create: "Add", update: "Change", delete: "Delete" }[action]} ${LABEL[e]}: ${t}`.slice(0, 250);
  }
  async function request(u: User, e: EntityName, action: "create" | "update" | "delete", data: any, rec?: any) {
    const important = isImportant(u, action, e, data, rec);
    const id = newId();
    await write("requests", id, { entity: e, record_id: rec ? String(rec.id) : null, action, data: data ?? null, summary: summary(e, action, data, rec),
      important, status: "pending", requested_by: String(u.id), decided_by: null, decided_at: null, note: null, created_at: nowIso() }, "set");
    return { pending: true as const, important };
  }
  async function applyReq(r: ChangeReq) {
    const data: any = { ...(r.data || {}) };
    if (r.action === "create") {
      const id = newId();
      if (r.entity === "quotations" && !data.reference) data.reference = nextRef();
      await write(r.entity, id, { ...data, created_by: r.requested_by, created_at: nowIso(), updated_at: nowIso() }, "set");
      return;
    }
    if (!cache[r.entity].get(String(r.record_id))) throw new AppError("That record no longer exists");
    if (r.action === "delete") { await db.doc(`${col(r.entity)}/${r.record_id}`).delete(); const m = new Map(cache[r.entity]); m.delete(String(r.record_id)); cache[r.entity] = m; return; }
    await write(r.entity, String(r.record_id), { ...data, updated_at: nowIso() }, "update");
  }
  function nextRef() {
    const y = new Date().getFullYear();
    const nums = all("quotations").map((q) => Number(String(q.reference || "").split("-")[2]) || 0);
    return `Q-${y}-${String(Math.max(0, ...nums) + 1).padStart(3, "0")}`;
  }
  const activeAdmins = () => all("users").filter((u) => u.role === "admin" && u.status === "active");

  async function write(name: string, id: string, data: any, mode: "set" | "update") {
    try {
      const ref = db.doc(`${col(name)}/${id}`);
      if (mode === "set") await ref.set(data); else await ref.update(data);
      const m = new Map(cache[name]);
      m.set(id, mode === "set" ? { ...data, id } : { ...(m.get(id) || {}), ...data, id });
      cache[name] = m;
    } catch (e: any) {
      if (e?.code === "invalid_argument") throw new AppError("Your claude.ai access to this page is view-only, so changes cannot be saved. Ask the owner to make you a Contributor.");
      if (e?.code === "quota_exceeded") throw new AppError("The database is full. Delete old records and try again.");
      throw new AppError(e?.message || "Could not save");
    }
  }

  return {
    kind: "artifact",
    async ready() {
      if (!window.claude) return { ok: false, message: "This page needs to be opened on claude.ai to load its data." };
      db = await window.claude.use("db");
      if (!db) return { ok: false, message: "Sign in to claude.ai to use this app. The shared database is only available to signed-in viewers." };
      window.claude.use("assets").then((a) => (assets = a)).catch(() => {});
      window.claude.use("downloads").then((d) => (downloads = d)).catch(() => {});
      COLS.forEach(subscribe);
      await waitLoaded("users");
      return { ok: true, hasUsers: all("users").length > 0 };
    },
    async session() {
      try {
        const s = JSON.parse(localStorage.getItem(SKEY) || "null");
        if (!s || s.exp < Date.now()) return null;
        const u = cache.users.get(s.uid);
        if (!u || u.status !== "active") return null;
        me = strip(u); return me;
      } catch { return null; }
    },
    async login(email, password) {
      await waitLoaded("users");
      const u = findEmail(email);
      const LOCKED = "This account is locked after 5 wrong passwords. Ask the administrator to unlock it.";
      if (u?.account_locked) throw new AppError(LOCKED);
      if (!u || !(await verify(password, u.password_hash))) {
        if (u) {
          const n = (u.failed_logins || 0) + 1;
          if (n >= MAX_FAILS) { await write("users", u.id, { failed_logins: 0, account_locked: true }, "update").catch(() => {}); throw new AppError(LOCKED); }
          await write("users", u.id, { failed_logins: n }, "update").catch(() => {});
          const left = MAX_FAILS - n;
          throw new AppError(`Wrong email or password. ${left} ${left === 1 ? "try" : "tries"} left before the account is locked`);
        }
        throw new AppError("Wrong email or password");
      }
      if (u.status === "pending") throw new AppError("Your account is waiting for an administrator to approve it");
      if (u.status === "disabled") throw new AppError("Your account has been disabled. Contact an administrator");
      me = strip(u);
      try { localStorage.setItem(SKEY, JSON.stringify({ uid: u.id, exp: Date.now() + 8 * 3600e3 })); } catch {}
      write("users", u.id, { last_login: nowIso(), failed_logins: 0 }, "update").catch(() => {});
      return me;
    },
    async register(d) {
      await waitLoaded("users");
      const email = d.email.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new AppError("Enter a valid email address");
      strongOrThrow(d.password);
      if (findEmail(email)) throw new AppError("An account with this email already exists");
      const first = all("users").length === 0;
      const id = newId();
      const role: Role = first ? "admin" : "staff";
      await write("users", id, { name: d.name.trim(), email, phone: d.phone || "", role, status: first ? "active" : "pending",
        password_hash: await hashPassword(d.password), created_at: nowIso(), last_login: null }, "set");
      return { pending: !first, role };
    },
    async logout() { me = null; try { localStorage.removeItem(SKEY); } catch {} },
    async updateProfile(d) {
      const u = requireMe();
      await write("users", String(u.id), { name: d.name ?? u.name, phone: d.phone ?? u.phone ?? "" }, "update");
      me = { ...u, ...d }; return me;
    },
    async changePassword(current, next) {
      const u = cache.users.get(String(requireMe().id));
      if (!(await verify(current, u.password_hash))) throw new AppError("Current password is wrong");
      strongOrThrow(next);
      await write("users", u.id, { password_hash: await hashPassword(next), must_change_password: false, is_demo: false }, "update");
      if (me) me = { ...me, must_change_password: false };
    },
    async listUsers() {
      const u = requireMe();
      const pendingOk = canApproveSignups(u, settings());
      return all("users").filter((x) => u.role === "admin" || x.status === "active" || (pendingOk && x.status === "pending")).map(strip).sort((a, b) => a.name.localeCompare(b.name));
    },
    async createUser(d) {
      requireAdmin();
      const email = d.email.trim().toLowerCase();
      if (findEmail(email)) throw new AppError("An account with this email already exists");
      strongOrThrow(d.password);
      const id = newId();
      const doc = { name: d.name.trim(), email, phone: d.phone || "", role: d.role, status: d.status, password_hash: await hashPassword(d.password), must_change_password: true, created_at: nowIso(), last_login: null };
      await write("users", id, doc, "set");
      return strip({ ...doc, id });
    },
    async updateUser(id, d) {
      requireAdmin();
      const u = cache.users.get(String(id));
      if (!u) throw new AppError("User not found");
      if (u.role === "admin" && ((d.role && d.role !== "admin") || (d.status && d.status !== "active")) && activeAdmins().length <= 1)
        throw new AppError("Keep at least one active administrator");
      const patch: any = { ...d };
      if (patch.email) { patch.email = patch.email.trim().toLowerCase(); const o = findEmail(patch.email); if (o && o.id !== u.id) throw new AppError("Another account uses this email"); }
      await write("users", u.id, patch, "update");
      return strip({ ...u, ...patch });
    },
    async resetPassword(id, pw) {
      requireAdmin();
      strongOrThrow(pw);
      await write("users", String(id), { password_hash: await hashPassword(pw), must_change_password: true, failed_logins: 0, account_locked: false, reset_requested_at: null, is_demo: false }, "update");
    },
    async deleteUser(id) {
      const a = requireAdmin();
      if (String(id) === String(a.id)) throw new AppError("You cannot remove your own account");
      const u = cache.users.get(String(id));
      if (u?.role === "admin" && u.status === "active" && activeAdmins().length <= 1) throw new AppError("Keep at least one active administrator");
      try { await db.doc(`${col("users")}/${id}`).delete(); const m = new Map(cache.users); m.delete(String(id)); cache.users = m; } catch (e: any) { throw new AppError(e?.message || "Could not delete"); }
    },
    async list(e) { requireMe(); await waitLoaded(e); return all(e) as Rec[]; },
    async create(e, d) {
      const u = requireMe();
      if (!can(u, "create", e)) throw new AppError("Your role cannot create this");
      if (needsApproval(u, settings())) return request(u, e, "create", d);
      const id = newId();
      const data: any = { ...d, created_by: String(u.id), created_at: nowIso(), updated_at: nowIso() };
      if (e === "quotations" && !data.reference) data.reference = nextRef();
      await write(e, id, data, "set");
      return { ...data, id };
    },
    async update(e, id, d) {
      const u = requireMe();
      const rec = cache[e].get(String(id));
      if (!rec) throw new AppError("This record no longer exists");
      if (!can(u, "update", e, rec)) throw new AppError("Your role cannot change this record");
      const patch: any = { ...d, updated_at: nowIso() };
      delete patch.id; delete patch.created_by; delete patch.created_at;
      if (needsApproval(u, settings())) {
        const changed: any = {};
        for (const [k, v] of Object.entries(d)) if (!["id", "created_by", "created_at", "updated_at"].includes(k) && JSON.stringify(v ?? null) !== JSON.stringify(rec[k] ?? null)) changed[k] = v;
        if (!Object.keys(changed).length) return rec;
        return request(u, e, "update", changed, rec);
      }
      await write(e, String(id), patch, "update");
      return { ...rec, ...patch };
    },
    async remove(e, id) {
      const u = requireMe();
      const rec = cache[e].get(String(id));
      if (!can(u, "delete", e, rec)) throw new AppError("Your role cannot delete records");
      if (needsApproval(u, settings())) return request(u, e, "delete", null, rec);
      try { await db.doc(`${col(e)}/${id}`).delete(); const m = new Map(cache[e]); m.delete(String(id)); cache[e] = m; } catch (err: any) { throw new AppError(err?.message || "Could not delete"); }
    },
    async upload(file) {
      if (!assets) throw new AppError("File uploads are not available for your access level on this page.");
      try { const a = await assets.upload(file); return { name: file.name, url: a.url || "/_blob/" + a.id }; }
      catch (e: any) { throw new AppError(e?.message || "Upload failed"); }
    },
    async download(filename, text) {
      if (!downloads) throw new AppError("NO_DOWNLOADS");
      await downloads.save({ filename, data: text });
    },
    async listRequests() {
      const u = requireMe(); await waitLoaded("requests"); const s = settings();
      return (all("requests") as ChangeReq[]).filter((r) => seesAllRequests(u, s) || String(r.requested_by) === String(u.id))
        .map((r) => ({ ...r, can_decide: canDecide(u, r, s) })).sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async decide(id, approve, note) {
      const u = requireMe(); const r = cache.requests.get(String(id)) as ChangeReq;
      if (!r || r.status !== "pending") throw new AppError("This request is no longer waiting");
      if (!canDecide(u, r, settings())) throw new AppError(r.important ? "Only the administrator can decide this request" : "You cannot decide this request");
      if (approve) await applyReq(r);
      await write("requests", String(id), { status: approve ? "approved" : "rejected", decided_by: String(u.id), decided_at: nowIso(), note: note || null }, "update");
    },
    async getSettings() { await waitLoaded("settings"); return settings(); },
    async saveSettings(s) {
      requireAdmin();
      const clean: any = { ...settings(), ...s };
      for (const k of ["approve_changes", "approve_signups"]) clean[k] = (clean[k] || []).filter((r: string) => r !== "admin");
      await write("settings", "access", clean, "set");
    },
    async demoAccounts() { return all("users").filter((u) => u.is_demo && u.status === "active").map((u) => ({ email: u.email, role: u.role })); },
    async forgotPassword(email) {
      await waitLoaded("users");
      const u = findEmail(email);
      if (u && u.status === "active") await write("users", u.id, { reset_requested_at: nowIso() }, "update").catch(() => {});
      return { mode: "admin" as const };
    },
    async unlockUser(id) { requireAdmin(); await write("users", String(id), { account_locked: false, failed_logins: 0 }, "update"); },
    async decideSignup(id, approve, role) {
      const u = requireMe();
      if (!canApproveSignups(u, settings())) throw new AppError("Only the administrator can approve or deny sign-ups");
      const t = cache.users.get(String(id));
      if (!t || t.status !== "pending") throw new AppError("This sign-up is no longer waiting");
      if (!approve) { await db.doc(`${col("users")}/${id}`).delete(); const m = new Map(cache.users); m.delete(String(id)); cache.users = m; return; }
      if (u.role !== "admin" && !SIGNUP_ROLES_FOR_DELEGATES.includes(role)) throw new AppError("Only the administrator can give that role");
      await write("users", String(id), { role, status: "active" }, "update");
    },
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  };
}
