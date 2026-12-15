"use client";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Backend, EntityName, Id, Milestone, Rec, Role, User, UserStatus } from "../lib/types";
import { ENTITY_NAMES } from "../lib/types";
import { can, ROLE_INFO, DEFAULT_SETTINGS, canApproveSignups, SIGNUP_ROLES_FOR_DELEGATES, needsApproval, type AccessSettings, type ChangeReq } from "../lib/permissions";
import { isPending } from "../lib/types";
import { addDays, errMsg, fmtDate, initials, money, toCsv, todayStr, PASSWORD_RULES, passwordProblem, DEMO_PASSWORDS } from "../lib/util";
import { ENT, STAGES, type Field } from "./config";

type Data = Record<EntityName, Rec[]>;
const EMPTY: Data = { clients: [], enquiries: [], quotations: [], projects: [], activities: [], tickets: [] };

interface Ctx {
  be: Backend; me: User; users: User[]; data: Data; requests: ChangeReq[]; settings: AccessSettings;
  done: (r: any, okMsg: string) => void;
  userName: (id?: Id | null) => string; clientName: (id?: Id | null) => string; projectName: (id?: Id | null) => string;
  go: (v: string) => void; edit: (e: EntityName, r?: Rec | null, preset?: Record<string, any>) => void;
  toast: (m: string, bad?: boolean) => void; reload: () => Promise<void>;
  ask: (q: string, yes: string) => Promise<boolean>; exportCsv: (name: string, csv: string) => void;
}
const C = React.createContext<Ctx>(null as any);
const useC = () => React.useContext(C);

/* ---------------- icons (inline, stroke) ---------------- */
const P: Record<string, string> = {
  dashboard: "M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z",
  clients: "M16 11a4 4 0 1 0-8 0M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1M12 7a4 4 0 1 0 0 0",
  enquiries: "M3 5h18M6 12h12M10 19h4",
  quotations: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  projects: "M3 7h18v13H3zM8 7V4h8v3",
  activities: "M8 2v4M16 2v4M3 9h18M5 5h14v16H5z",
  tickets: "M12 2a7 7 0 0 0-7 7v4l-2 3h18l-2-3V9a7 7 0 0 0-7-7zM10 20a2 2 0 0 0 4 0",
  reports: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  users: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  plus: "M12 5v14M5 12h14", x: "M6 6l12 12M18 6L6 18", menu: "M3 6h18M3 12h18M3 18h18",
  out: "M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3",
  back: "M15 18l-6-6 6-6", approvals: "M9 12l2 2 4-4M12 3l7 4v5c0 4.5-3 8-7 9-4-1-7-4.5-7-9V7z", download: "M12 3v12M7 10l5 5 5-5M5 21h14", trash: "M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15",
};
const Icon = ({ n, s = 18 }: { n: string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
);
const Logo = ({ s = 34 }: { s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 40 40" aria-hidden="true">
    <rect width="40" height="40" rx="10" fill="#22c55e" />
    <path d="M11 10v20M11 20h8M19 10v20" stroke="#063b22" strokeWidth="3.4" strokeLinecap="round" />
    <path d="M24 12l7 16M31 12l-7 16" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" />
  </svg>
);

/* ---------------- helpers ---------------- */
const NAV: { v: string; l: string; i: string; roles?: Role[] }[] = [
  { v: "dashboard", l: "Dashboard", i: "dashboard" },
  { v: "clients", l: "Clients", i: "clients" },
  { v: "enquiries", l: "Enquiries", i: "enquiries" },
  { v: "quotations", l: "Quotations", i: "quotations" },
  { v: "projects", l: "Projects", i: "projects" },
  { v: "activities", l: "Follow-ups", i: "activities" },
  { v: "tickets", l: "Support", i: "tickets" },
  { v: "reports", l: "Reports", i: "reports" },
  { v: "approvals", l: "Approvals", i: "approvals" },
  { v: "users", l: "Users and roles", i: "users", roles: ["admin"] },
];
const isOpenAct = (a: Rec) => a.status !== "Done";
const tone = (s?: string) => {
  const v = (s || "").toLowerCase();
  if (["won", "accepted", "completed", "done", "resolved", "active", "closed"].includes(v)) return "ok";
  if (["lost", "rejected", "cancelled", "urgent", "disabled", "inactive"].includes(v)) return "bad";
  if (["pending approval", "on hold", "high", "pending", "negotiation"].includes(v)) return "warn";
  return "info";
};
const Badge = ({ v }: { v?: string }) => (v ? <span className={"badge " + tone(v)}>{v}</span> : null);
const RoleBadge = ({ r }: { r: string }) => <span className={"role r-" + r}>{ROLE_INFO[r]?.label || r}</span>;
const Avatar = ({ name }: { name: string }) => <span className="avatar">{initials(name) || "?"}</span>;

function useHash(): [string, (v: string) => void] {
  const get = () => (typeof location !== "undefined" ? location.hash.replace(/^#/, "") : "") || "dashboard";
  const [h, setH] = useState(get);
  useEffect(() => { const f = () => setH(get()); window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, []);
  return [h, (v: string) => { if (location.hash !== "#" + v) location.hash = v; else setH(v); window.scrollTo(0, 0); }];
}

/* ====================================================================== */
export default function App({ backend }: { backend: Backend }) {
  const be = backend;
  const [phase, setPhase] = useState<"loading" | "down" | "auth" | "app">("loading");
  const [downMsg, setDownMsg] = useState("");
  const [hasUsers, setHasUsers] = useState(true);
  const [me, setMe] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [data, setData] = useState<Data>(EMPTY);
  const [requests, setRequests] = useState<ChangeReq[]>([]);
  const [settings, setSettings] = useState<AccessSettings>(DEFAULT_SETTINGS);
  const [loadingData, setLoadingData] = useState(true);
  const [view, go] = useHash();
  const [modal, setModal] = useState<{ e: EntityName; r?: Rec | null; preset?: any } | null>(null);
  const [toasts, setToasts] = useState<{ id: number; m: string; bad?: boolean }[]>([]);
  const [dialog, setDialog] = useState<{ q: string; yes: string; res: (b: boolean) => void } | null>(null);
  const [csv, setCsv] = useState<{ name: string; text: string } | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [q, setQ] = useState("");

  const toast = useCallback((m: string, bad?: boolean) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, m, bad }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const reload = useCallback(async () => {
    try {
      const [u, rq, st, ...lists] = await Promise.all([be.listUsers(), be.listRequests(), be.getSettings(), ...ENTITY_NAMES.map((e) => be.list(e))]);
      setUsers(u); setRequests(rq as ChangeReq[]); setSettings(st as AccessSettings);
      const d: any = {}; ENTITY_NAMES.forEach((e, i) => (d[e] = lists[i])); setData(d);
      if (be.kind === "artifact") { const s = await be.session(); if (!s) { setMe(null); setPhase("auth"); return; } setMe(s); }
    } catch (e) { toast(errMsg(e), true); }
    finally { setLoadingData(false); }
  }, [be, toast]);

  useEffect(() => {
    let off: (() => void) | undefined;
    (async () => {
      const r = await be.ready();
      if (!r.ok) { setDownMsg(r.message || "Not available"); setPhase("down"); return; }
      setHasUsers(r.hasUsers !== false);
      const s = await be.session();
      if (s) { setMe(s); setPhase("app"); } else setPhase("auth");
    })();
    return () => off?.();
  }, [be]);

  useEffect(() => {
    if (phase !== "app") return;
    setLoadingData(true); reload();
    if (be.onChange) { const off = be.onChange(() => reload()); return () => { off(); }; }
  }, [phase, be, reload]);

  // Security: sign out automatically after 30 minutes without activity.
  useEffect(() => {
    if (phase !== "app") return;
    const LIMIT = 30 * 60 * 1000;
    let last = Date.now();
    const bump = () => (last = Date.now());
    const evs = ["mousedown", "keydown", "touchstart", "scroll"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(async () => {
      if (Date.now() - last > LIMIT) { await be.logout(); setMe(null); setPhase("auth"); setIdleOut(true); }
    }, 30000);
    return () => { clearInterval(t); evs.forEach((e) => window.removeEventListener(e, bump)); };
  }, [phase, be]);
  const [idleOut, setIdleOut] = useState(false);

  const ask = useCallback((q: string, yes: string) => new Promise<boolean>((res) => setDialog({ q, yes, res })), []);
  const exportCsv = useCallback(async (name: string, text: string) => {
    try { if (!be.download) throw new Error("NO_DOWNLOADS"); await be.download(name, text); toast("Exported " + name); }
    catch (e: any) { setCsv({ name, text }); }
  }, [be, toast]);

  const maps = useMemo(() => {
    const u = new Map(users.map((x) => [String(x.id), x.name]));
    const c = new Map(data.clients.map((x) => [String(x.id), x.organisation]));
    const p = new Map(data.projects.map((x) => [String(x.id), x.name]));
    return { u, c, p };
  }, [users, data]);

  if (phase === "loading") return <div className="center"><Logo s={48} /><p className="muted">Loading Human x Lab…</p></div>;
  if (phase === "down") return <div className="center"><Logo s={48} /><h2>Can't open the app yet</h2><p className="muted narrow">{downMsg}</p></div>;
  if (phase === "auth" || !me) return <Auth be={be} hasUsers={hasUsers} notice={idleOut ? "You were signed out after 30 minutes without activity." : ""} onIn={(u) => { setIdleOut(false); setMe(u); setHasUsers(true); setPhase("app"); go("dashboard"); }} />;

  const ctx: Ctx = {
    be, me, users, data, toast, reload, ask, exportCsv, go,
    userName: (id) => (id ? maps.u.get(String(id)) || "Former user" : ""),
    clientName: (id) => (id ? maps.c.get(String(id)) || "Removed client" : ""),
    projectName: (id) => (id ? maps.p.get(String(id)) || "" : ""),
    edit: (e, r, preset) => setModal({ e, r, preset }), requests, settings,
    done: (r, okMsg) => toast(isPending(r) ? (r.important ? "Sent to the administrator for approval" : "Sent for approval. It will appear once approved") : okMsg),
  };
  const nav = NAV.filter((n) => !n.roles || n.roles.includes(me.role));
  const base = view.split("-")[0];
  const pending = me.role === "admin" ? users.filter((u) => u.status === "pending").length : 0;
  const toDecide = requests.filter((r) => r.status === "pending" && r.can_decide).length + (canApproveSignups(me, settings) ? users.filter((u) => u.status === "pending").length : 0)
    + (me.role === "admin" ? users.filter((u) => u.account_locked || u.reset_requested_at).length : 0);

  let body: React.ReactNode;
  if (view === "dashboard") body = <Dashboard />;
  else if (view.startsWith("client-")) body = <ClientDetail id={view.slice(7)} />;
  else if ((ENTITY_NAMES as string[]).includes(view)) body = <RecordList e={view as EntityName} key={view} />;
  else if (view === "reports") body = <Reports />;
  else if (view === "approvals") body = <Approvals />;
  else if (view === "users" && me.role === "admin") body = <UsersView />;
  else if (view === "profile") body = <Profile onMe={setMe} />;
  else if (view === "search") body = <SearchView q={q} />;
  else body = <Dashboard />;

  return (
    <C.Provider value={ctx}>
      <div className={"shell" + (navOpen ? " navopen" : "")}>
        <aside className="side" onClick={() => setNavOpen(false)}>
          <div className="brand"><Logo /><div><b>Human x Lab</b><small>Client and project hub</small></div></div>
          <nav>
            {nav.map((n) => (
              <a key={n.v} href={"#" + n.v} className={base === n.v || (n.v === "clients" && base === "client") ? "on" : ""}>
                <Icon n={n.i} /> <span>{n.l}</span>{n.v === "users" && pending > 0 && <em className="pill">{pending}</em>}{n.v === "approvals" && toDecide > 0 && <em className="pill">{toDecide}</em>}
              </a>
            ))}
          </nav>
          <div className="sidefoot">
            <a href="#profile" className={"me" + (view === "profile" ? " on" : "")}><Avatar name={me.name} /><span><b>{me.name}</b><small>{ROLE_INFO[me.role].label}</small></span></a>
          </div>
        </aside>
        <div className="scrim" onClick={() => setNavOpen(false)} />
        <main>
          <header className="top">
            <button className="icon ghost mob" aria-label="Open menu" onClick={() => setNavOpen(true)}><Icon n="menu" /></button>
            <form className="search" onSubmit={(e) => { e.preventDefault(); go("search"); }}>
              <Icon n="search" />
              <input id="global-search" value={q} onChange={(e) => { setQ(e.target.value); if (e.target.value && view !== "search") go("search"); }} placeholder="Search clients, projects, enquiries…" aria-label="Search" />
            </form>
            <RoleBadge r={me.role} />
            <button className="ghost" onClick={async () => { await be.logout(); setMe(null); setPhase("auth"); }} title="Sign out"><Icon n="out" /><span className="hide-sm">Sign out</span></button>
          </header>
          <div className="content">{loadingData ? <div className="loading">Loading records…</div> : body}</div>
        </main>
      </div>
      {modal && <RecordForm e={modal.e} rec={modal.r || null} preset={modal.preset} onClose={() => setModal(null)} />}
      {dialog && (
        <div className="overlay" onClick={() => { dialog.res(false); setDialog(null); }}>
          <div className="dialog small" role="alertdialog" onClick={(e) => e.stopPropagation()}>
            <p>{dialog.q}</p>
            <div className="actions"><button className="ghost" onClick={() => { dialog.res(false); setDialog(null); }}>Cancel</button>
              <button className="danger" autoFocus onClick={() => { dialog.res(true); setDialog(null); }}>{dialog.yes}</button></div>
          </div>
        </div>
      )}
      {csv && (
        <div className="overlay" onClick={() => setCsv(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <div className="dh"><h3>{csv.name}</h3><button className="icon ghost" onClick={() => setCsv(null)} aria-label="Close"><Icon n="x" /></button></div>
            <p className="muted">Downloads are not available here, so copy the CSV below and paste it into Excel or save it as a .csv file.</p>
            <textarea readOnly value={csv.text} rows={12} className="mono" />
            <div className="actions"><button onClick={() => navigator.clipboard.writeText(csv.text).then(() => toast("Copied"), () => toast("Select the text and copy it", true))}>Copy CSV</button></div>
          </div>
        </div>
      )}
      <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={"toast" + (t.bad ? " bad" : "")}>{t.m}</div>)}</div>
    </C.Provider>
  );
}

/* ---------------- auth ---------------- */
function Auth({ be, hasUsers, onIn, notice }: { be: Backend; hasUsers: boolean; onIn: (u: User) => void; notice?: string }) {
  const resetToken = typeof location !== "undefined" ? new URLSearchParams(location.search).get("reset") : null;
  const [mode, setMode] = useState<"in" | "up" | "forgot" | "reset">(!hasUsers ? "up" : resetToken && be.resetWithToken ? "reset" : "in");
  const [demos, setDemos] = useState<{ email: string; role: Role }[]>([]);
  useEffect(() => { if (hasUsers) be.demoAccounts().then(setDemos).catch(() => {}); }, [be, hasUsers]);
  const [f, setF] = useState({ name: "", email: "", password: "", confirm: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; ok?: boolean } | null>(null);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(null); setBusy(true);
    try {
      if (mode === "forgot") {
        const r = await be.forgotPassword(f.email);
        setMsg({ ok: true, t: r.mode === "email" ? "If that email has an account, a reset link is on its way. It works for 30 minutes." : "Your request has been sent to the administrator, who will set a new password for you." });
        setMode("in"); setBusy(false); return;
      }
      if (mode === "reset") {
        const weak = passwordProblem(f.password); if (weak) throw new Error(weak);
        if (f.password !== f.confirm) throw new Error("Passwords do not match");
        await be.resetWithToken!(resetToken!, f.password);
        history.replaceState(null, "", location.pathname);
        setMsg({ ok: true, t: "Password changed. Sign in with your new password." }); setMode("in"); setF({ ...f, password: "", confirm: "" }); setBusy(false); return;
      }
      if (mode === "in") onIn(await be.login(f.email, f.password));
      else {
        const weak = passwordProblem(f.password);
        if (weak) throw new Error(weak);
        if (f.password !== f.confirm) throw new Error("Passwords do not match");
        const r = await be.register({ name: f.name, email: f.email, password: f.password, phone: f.phone || undefined });
        if (r.pending) { setMsg({ t: "Request sent. The administrator will approve it and give you a role, then you can sign in.", ok: true }); setMode("in"); }
        else onIn(await be.login(f.email, f.password));
      }
    } catch (err) { setMsg({ t: errMsg(err) }); }
    setBusy(false);
  }
  return (
    <div className="auth">
      <section className="authside">
        <div className="brand"><Logo s={42} /><div><b>Human x Lab</b><small>Client and project management</small></div></div>
        <div>
          <h1>Run the whole business from one place.</h1>
          <p>Clients, enquiries, quotations, projects and support, shared by the team with the right access for each role.</p>
        </div>
        <ul className="feats">
          {[["clients", "Client records and full interaction history"], ["enquiries", "Enquiry pipeline from first contact to won"], ["projects", "Projects, milestones and deadlines"], ["reports", "Live dashboard, reports and Excel export"]].map(([i, t]) => (
            <li key={i}><span className="fi"><Icon n={i} /></span>{t}</li>))}
        </ul>
        <small className="lock"><Icon n="users" s={14} /> Internal system for Human x Lab staff</small>
      </section>
      <div className="authmain"><div className="authcard">
        <form onSubmit={submit} className="authform">
          {!hasUsers ? <><h2>Set up your workspace</h2><p className="muted">Create the first account. It becomes the administrator.</p></> : (
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={mode === "in"} className={mode === "in" ? "on" : ""} onClick={() => { setMode("in"); setMsg(null); }}>Sign in</button>
              <button type="button" role="tab" aria-selected={mode === "up"} className={mode === "up" ? "on" : ""} onClick={() => { setMode("up"); setMsg(null); }}>Request an account</button>
            </div>)}
          {notice && !msg && <div className="note">{notice}</div>}
          {mode === "forgot" && <><h3>Forgot your password?</h3><p className="muted small">Enter your email. {be.kind === "api" ? "We will email you a reset link, or pass the request to the administrator." : "The administrator will set a new password for you."}</p></>}
          {mode === "reset" && <><h3>Choose a new password</h3></>}
          {mode === "up" && <label>Full name<input id="reg-name" required value={f.name} onChange={set("name")} autoComplete="name" /></label>}
          {mode !== "reset" && <label>Email<input id="auth-email" type="email" required value={f.email} onChange={set("email")} autoComplete="email" /></label>}
          {mode === "up" && <label>Phone (optional)<input id="reg-phone" value={f.phone} onChange={set("phone")} autoComplete="tel" /></label>}
          {mode !== "forgot" && <label>{mode === "reset" ? "New password" : "Password"}<PwInput id="auth-password" required value={f.password} onChange={set("password")} autoComplete={mode === "in" ? "current-password" : "new-password"} /></label>}
          {(mode === "up" || mode === "reset") && <PwRules pw={f.password} />}
          {(mode === "up" || mode === "reset") && <label>Confirm password<PwInput id="reg-confirm" required value={f.confirm} onChange={set("confirm")} autoComplete="new-password" /></label>}
          {msg && <div className={"note " + (msg.ok ? "ok" : "bad")}>{msg.t}</div>}
          <button className="primary wide" disabled={busy}>{busy ? "Please wait…" : mode === "in" ? "Sign in" : mode === "forgot" ? "Send reset request" : mode === "reset" ? "Save new password" : hasUsers ? "Send request" : "Create administrator"}</button>
          {mode === "in" && hasUsers && <button type="button" className="linkbtn" onClick={() => { setMode("forgot"); setMsg(null); }}>Forgot password?</button>}
          {(mode === "forgot" || mode === "reset") && <button type="button" className="linkbtn" onClick={() => { setMode("in"); setMsg(null); }}>Back to sign in</button>}
          {mode === "in" && <p className="muted small">After 5 wrong passwords an account is locked until the administrator unlocks it.</p>}
          {mode === "up" && hasUsers && <p className="muted small">Your request goes to the administrator, who approves it and gives you a role. You can sign in once it is approved.</p>}
        </form>
        {mode === "in" && demos.length > 0 && (
          <div className="demo">
            <b>Sign-in details for each role</b>
            <span className="muted small">Tap one to fill the form. Each one disappears from here once that person changes their password.</span>
            <div className="demogrid">{demos.filter((d) => DEMO_PASSWORDS[d.email]).sort((x, y) => Object.keys(ROLE_INFO).indexOf(x.role) - Object.keys(ROLE_INFO).indexOf(y.role)).map((d) => (
              <button type="button" key={d.email} className="ghost" onClick={() => setF({ ...f, email: d.email, password: DEMO_PASSWORDS[d.email] })}>
                <RoleBadge r={d.role} /><small>{d.email}</small><small className="pwtxt">{DEMO_PASSWORDS[d.email]}</small></button>))}</div>
          </div>)}
      </div></div>
    </div>
  );
}

function PwInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <span className="pw"><input {...props} type={show ? "text" : "password"} />
      <button type="button" className="pwbtn" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>{show ? "Hide" : "Show"}</button></span>
  );
}

function PwRules({ pw }: { pw: string }) {
  return <ul className="pwrules" aria-label="Password rules">{PASSWORD_RULES.map((r) => <li key={r.t} className={r.ok(pw) ? "ok" : ""}>{r.ok(pw) ? "✓" : "•"} {r.t}</li>)}</ul>;
}

/* ---------------- dashboard ---------------- */
function Dashboard() {
  const { data, me, userName, clientName, go, edit, users } = useC();
  const today = todayStr(), week = addDays(today, 7);
  const openActs = data.activities.filter(isOpenAct);
  const overdue = openActs.filter((a) => a.due_date && a.due_date < today).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const upcoming = openActs.filter((a) => a.due_date && a.due_date >= today && a.due_date <= week).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const pendingQ = data.quotations.filter((x) => ["Draft", "Pending approval", "Sent"].includes(x.status));
  const ongoing = data.projects.filter((p) => ["Planning", "In progress", "On hold"].includes(p.status));
  const openPipe = data.enquiries.filter((e) => !["Won", "Lost"].includes(e.stage));
  const kpis = [
    { l: "Active clients", v: data.clients.filter((c) => c.status === "Active").length, go: "clients" },
    { l: "New enquiries", v: data.enquiries.filter((e) => e.stage === "New Enquiry").length, go: "enquiries" },
    { l: "Pending quotations", v: pendingQ.length, sub: money(pendingQ.reduce((s, x) => s + (Number(x.amount) || 0), 0)), go: "quotations" },
    { l: "Ongoing projects", v: ongoing.length, go: "projects" },
    { l: "Follow-ups this week", v: upcoming.length, go: "activities" },
    { l: "Overdue activities", v: overdue.length, go: "activities", alert: overdue.length > 0 },
  ];
  const byStage = STAGES.map((s) => { const r = data.enquiries.filter((e) => e.stage === s); return { s, n: r.length, v: r.reduce((a, x) => a + (Number(x.value) || 0), 0) }; });
  const maxV = Math.max(1, ...byStage.map((b) => b.n));
  const mine = (r: Rec) => [r.assigned_to, r.owner_id].some((v) => v && String(v) === String(me.id));
  const myWork = [
    ...openActs.filter(mine).map((r) => ({ e: "activities" as EntityName, r, t: r.subject, d: r.due_date, k: r.type })),
    ...data.tickets.filter((t) => mine(t) && !["Resolved", "Closed"].includes(t.status)).map((r) => ({ e: "tickets" as EntityName, r, t: r.title, d: "", k: "Support" })),
    ...openPipe.filter(mine).map((r) => ({ e: "enquiries" as EntityName, r, t: r.title, d: "", k: r.stage })),
  ].slice(0, 8);
  const hour = new Date().getHours();
  return (
    <div className="stack-lg">
      <section className="welcome">
        <div><small>{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })} · {ROLE_INFO[me.role]?.label}</small>
          <h1>{hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}, {me.name.split(" ")[0]}</h1>
          <p>{overdue.length ? `${overdue.length} overdue ${overdue.length === 1 ? "activity needs" : "activities need"} attention.` : "Nothing overdue. Nice work."} {openPipe.length} open enquiries worth {money(openPipe.reduce((a, x) => a + (Number(x.value) || 0), 0))}.</p></div>
        <HxArt />
        <div className="wact">
          {can(me, "create", "enquiries") && <button className="light" onClick={() => edit("enquiries")}><Icon n="plus" />New enquiry</button>}
          {can(me, "create", "activities") && <button className="outline" onClick={() => edit("activities")}><Icon n="activities" />Add follow-up</button>}
        </div>
      </section>
      {me.must_change_password && <div className="note ok row"><span className="grow">You are signed in with the password the administrator gave you. You can keep it or change it to your own.</span><a className="btnlike ghost" href="#profile">Change password</a></div>}
      <div className="kpis">{kpis.map((k) => (
        <button key={k.l} className={"kpi" + (k.alert ? " alert" : "")} onClick={() => go(k.go)}><span className="ki"><Icon n={k.go} s={18} /></span><span>{k.l}</span><b>{k.v}</b>{k.sub && <small>{k.sub}</small>}</button>
      ))}</div>
      <div className="grid2">
        <section className="card">
          <div className="ch"><h3>Enquiry pipeline</h3><a href="#enquiries">Open board</a></div>
          <div className="bars">{byStage.map((b) => (
            <div key={b.s} className="bar"><span className="bl">{b.s}</span><span className="track"><i className={"st-" + b.s.split(" ")[0].toLowerCase()} style={{ width: `${(b.n / maxV) * 100}%` }} /></span><span className="bv"><b>{b.n}</b> {b.v ? money(b.v) : ""}</span></div>
          ))}</div>
        </section>
        <section className="card">
          <div className="ch"><h3>Overdue and upcoming</h3><a href="#activities">All follow-ups</a></div>
          {overdue.length + upcoming.length === 0 && <p className="muted">No open follow-ups in the next 7 days.</p>}
          <ul className="list">{[...overdue, ...upcoming].slice(0, 7).map((a) => (
            <li key={a.id} onClick={() => edit("activities", a)} className="click">
              <span className={"date" + (a.due_date < today ? " late" : "")}>{a.due_date < today ? "Overdue" : fmtDate(a.due_date)}</span>
              <span className="grow"><b>{a.subject}</b><small>{a.type} · {clientName(a.client_id) || "No client"} · {userName(a.assigned_to) || "Unassigned"}</small></span>
            </li>))}</ul>
        </section>
        <section className="card">
          <div className="ch"><h3>Project delivery</h3><a href="#projects">All projects</a></div>
          {ongoing.length === 0 && <p className="muted">No ongoing projects.</p>}
          <ul className="list">{ongoing.slice(0, 6).map((p) => (
            <li key={p.id} className="click" onClick={() => edit("projects", p)}>
              <span className="grow"><b>{p.name}</b><small>{clientName(p.client_id)} · due {fmtDate(p.due_date) || "not set"}</small></span>
              <span className="prog"><span className="track"><i style={{ width: `${p.progress || 0}%` }} /></span><small>{p.progress || 0}%</small></span>
            </li>))}</ul>
        </section>
        <section className="card">
          <div className="ch"><h3>My open work</h3><span className="muted small">{users.length} team members</span></div>
          {myWork.length === 0 && <p className="muted">Nothing is assigned to you right now.</p>}
          <ul className="list">{myWork.map((w) => (
            <li key={w.e + w.r.id} className="click" onClick={() => edit(w.e, w.r)}>
              <Badge v={w.k} /><span className="grow"><b>{w.t}</b><small>{clientName(w.r.client_id)}{w.d ? " · " + fmtDate(w.d) : ""}</small></span>
            </li>))}</ul>
        </section>
      </div>
    </div>
  );
}

/* ---------------- generic list ---------------- */
function cell(ctx: Ctx, t: string | undefined, v: any) {
  if (t === "user") return ctx.userName(v);
  if (t === "client") return ctx.clientName(v);
  if (t === "date") return fmtDate(v);
  if (t === "number") return money(v);
  if (t === "range") return <span className="prog"><span className="track"><i style={{ width: `${v || 0}%` }} /></span><small>{v || 0}%</small></span>;
  return v;
}

function RecordList({ e }: { e: EntityName }) {
  const ctx = useC();
  const { data, me, edit, go, be, toast, ask } = ctx;
  const cfg = ENT[e];
  const [f, setF] = useState("");
  const [st, setSt] = useState("");
  const [mineOnly, setMine] = useState(false);
  const [board, setBoard] = useState(e === "enquiries");
  const today = todayStr();
  const rows = useMemo(() => {
    const ql = f.trim().toLowerCase();
    return data[e]
      .filter((r) => !st || r[cfg.status!] === st || (st === "Overdue" && isOpenAct(r) && r.due_date && r.due_date < today))
      .filter((r) => !mineOnly || [r[cfg.assignee], r.created_by].some((v) => v && String(v) === String(me.id)))
      .filter((r) => !ql || [...Object.values(r), ctx.clientName(r.client_id), ctx.userName(r[cfg.assignee])].some((v) => v != null && typeof v !== "object" && String(v).toLowerCase().includes(ql)))
      .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
  }, [data, e, f, st, mineOnly, cfg, me, ctx, today]);
  const open = (r: Rec) => (e === "clients" ? go("client-" + r.id) : edit(e, r));
  async function move(r: Rec, stage: string) {
    try { const x = await be.update("enquiries", r.id, { stage }); await ctx.reload(); ctx.done(x, `Moved to ${stage}`); } catch (err) { toast(errMsg(err), true); }
  }
  async function del(r: Rec) {
    if (!(await ask(`Delete "${cfg.title(r)}"? This cannot be undone.`, "Delete"))) return;
    try { const x = await be.remove(e, r.id); await ctx.reload(); ctx.done(x, "Deleted"); } catch (err) { toast(errMsg(err), true); }
  }
  const opts = e === "activities" ? ["Open", "Done", "Overdue"] : cfg.statusOpts || [];
  return (
    <div className="stack">
      <div className="pagehead"><div><h1>{cfg.label}</h1><p className="muted">{data[e].length} {data[e].length === 1 ? cfg.single : cfg.label.toLowerCase()}</p></div>
        <div className="row">
          {e === "enquiries" && <div className="seg"><button className={board ? "on" : ""} onClick={() => setBoard(true)}>Board</button><button className={!board ? "on" : ""} onClick={() => setBoard(false)}>Table</button></div>}
          {can(me, "export", e) && <button className="ghost" onClick={() => ctx.exportCsv(`${e}-${today}.csv`, toCsv(rows, csvCols(ctx, e)))}><Icon n="download" />Export</button>}
          {can(me, "create", e) && <button className="primary" onClick={() => edit(e)}><Icon n="plus" />New {cfg.single}</button>}
        </div>
      </div>
      <div className="filters">
        <input id={`filter-${e}`} className="filter" placeholder={`Filter ${cfg.label.toLowerCase()}…`} value={f} onChange={(x) => setF(x.target.value)} aria-label="Filter" />
        {!(board && e === "enquiries") && <div className="chips"><button className={!st ? "on" : ""} onClick={() => setSt("")}>All</button>{opts.map((o) => <button key={o} className={st === o ? "on" : ""} onClick={() => setSt(o)}>{o}</button>)}</div>}
        <label className="check"><input type="checkbox" checked={mineOnly} onChange={(x) => setMine(x.target.checked)} />Mine only</label>
      </div>
      {board && e === "enquiries" ? (
        <div className="board">{STAGES.map((s) => {
          const items = rows.filter((r) => r.stage === s);
          return (
            <div key={s} className="lane"><div className="lh"><b>{s}</b><span>{items.length}</span></div>
              {items.map((r) => (
                <div key={r.id} className="tile">
                  <button className="tb" onClick={() => edit(e, r)}><b>{r.title}</b><small>{ctx.clientName(r.client_id) || "No client"}</small>
                    <span className="tm">{money(r.value)}<span>{ctx.userName(r.assigned_to)}</span></span></button>
                  {can(me, "update", e, r) && <select aria-label="Move to stage" value={r.stage} onChange={(x) => move(r, x.target.value)}>{STAGES.map((o) => <option key={o}>{o}</option>)}</select>}
                </div>))}
              {items.length === 0 && <p className="muted small pad">Empty</p>}
            </div>);
        })}</div>
      ) : (
        <div className="card flush"><table className="stk tbl">
          <thead><tr>{cfg.cols.map((c) => <th key={c.k}>{c.l}</th>)}<th aria-label="Actions" /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className="click" onClick={() => open(r)}>
              {cfg.cols.map((c, i) => <td key={c.k} data-l={c.l} className={i === 0 ? "strong" : ""}>{c.k === cfg.status || c.k === "priority" || c.k === "type" ? <Badge v={r[c.k]} /> : c.k === "due_date" && e === "activities" && isOpenAct(r) && r.due_date < today ? <span className="late">{fmtDate(r.due_date)}</span> : cell(ctx, c.t, r[c.k])}</td>)}
              <td className="act" onClick={(x) => x.stopPropagation()}>{can(me, "delete", e, r) && <button className="icon ghost" aria-label="Delete" onClick={() => del(r)}><Icon n="trash" s={16} /></button>}</td>
            </tr>))}</tbody>
        </table>{rows.length === 0 && <p className="muted pad">No {cfg.label.toLowerCase()} match.</p>}</div>
      )}
    </div>
  );
}

function csvCols(ctx: Ctx, e: EntityName) {
  return ENT[e].fields.filter((f) => f.t !== "file").map((f) => ({
    k: f.k, l: f.l,
    f: (r: any) => f.t === "user" ? ctx.userName(r[f.k]) : f.t === "client" ? ctx.clientName(r[f.k]) : f.t === "project" ? ctx.projectName(r[f.k])
      : f.t === "milestones" ? (r[f.k] || []).map((m: Milestone) => `${m.done ? "[x]" : "[ ]"} ${m.title}`).join("; ") : r[f.k],
  })).concat([{ k: "created_at", l: "Created", f: (r: any) => (r.created_at || "").slice(0, 10) }]);
}

/* ---------------- client detail ---------------- */
function ClientDetail({ id }: { id: string }) {
  const ctx = useC();
  const { data, me, edit, go, userName } = ctx;
  const c = data.clients.find((x) => String(x.id) === id);
  if (!c) return <div className="card"><p>This client was not found.</p><a href="#clients">Back to clients</a></div>;
  const rel = (e: EntityName) => data[e].filter((r) => String(r.client_id) === id);
  const hist = [
    ...rel("activities").map((a) => ({ d: a.due_date || a.created_at, t: `${a.type}: ${a.subject}`, s: a.notes, e: "activities" as EntityName, r: a })),
    ...rel("enquiries").map((a) => ({ d: a.created_at, t: `Enquiry: ${a.title}`, s: a.stage, e: "enquiries" as EntityName, r: a })),
    ...rel("quotations").map((a) => ({ d: a.created_at, t: `Quotation ${a.reference}`, s: `${money(a.amount)} · ${a.status}`, e: "quotations" as EntityName, r: a })),
    ...rel("tickets").map((a) => ({ d: a.created_at, t: `Support: ${a.title}`, s: a.status, e: "tickets" as EntityName, r: a })),
  ].sort((a, b) => String(b.d || "").localeCompare(String(a.d || "")));
  const sect = (e: EntityName, render: (r: Rec) => React.ReactNode) => (
    <section className="card">
      <div className="ch"><h3>{ENT[e].label} <span className="muted">{rel(e).length}</span></h3>{can(me, "create", e) && <button className="ghost sm" onClick={() => edit(e, null, { client_id: id })}><Icon n="plus" s={14} />Add</button>}</div>
      <ul className="list">{rel(e).map((r) => <li key={r.id} className="click" onClick={() => edit(e, r)}>{render(r)}</li>)}</ul>
      {rel(e).length === 0 && <p className="muted small">None yet.</p>}
    </section>
  );
  return (
    <div className="stack">
      <button className="ghost sm back" onClick={() => go("clients")}><Icon n="back" s={14} />Clients</button>
      <div className="clienthead card">
        <div className="ct"><Avatar name={c.organisation} /><div><h1>{c.organisation}</h1><p className="muted">{[c.industry, c.services].filter(Boolean).join(" · ")}</p></div><Badge v={c.status} /></div>
        <dl className="facts">
          <div><dt>Contact</dt><dd>{c.contact_name || "Not set"}</dd></div>
          <div><dt>Email</dt><dd>{c.email || "Not set"}</dd></div>
          <div><dt>Phone</dt><dd>{c.phone || "Not set"}</dd></div>
          <div><dt>Address</dt><dd>{c.address || "Not set"}</dd></div>
          <div><dt>Account owner</dt><dd>{userName(c.owner_id) || "Unassigned"}</dd></div>
        </dl>
        {c.notes && <p className="notes">{c.notes}</p>}
        <div className="row"><button onClick={() => edit("clients", c)}>{can(me, "update", "clients", c) ? "Edit client" : "View details"}</button>
          {can(me, "create", "activities") && <button className="ghost" onClick={() => edit("activities", null, { client_id: id, type: "Meeting" })}>Schedule meeting</button>}
          {can(me, "create", "activities") && <button className="ghost" onClick={() => edit("activities", null, { client_id: id, type: "Note", status: "Done", due_date: todayStr() })}>Log communication</button>}</div>
      </div>
      <div className="grid2">
        <section className="card span2">
          <div className="ch"><h3>Interaction history</h3><span className="muted small">{hist.length} entries</span></div>
          <ol className="timeline">{hist.map((h, i) => (
            <li key={i} className="click" onClick={() => edit(h.e, h.r)}><span className="dot" /><span className="grow"><b>{h.t}</b>{h.s && <small>{h.s}</small>}</span><span className="muted small">{fmtDate(String(h.d || "").slice(0, 10))}</span></li>
          ))}</ol>
          {hist.length === 0 && <p className="muted small">No interactions recorded yet.</p>}
        </section>
        {sect("enquiries", (r) => <><span className="grow"><b>{r.title}</b><small>{money(r.value)}</small></span><Badge v={r.stage} /></>)}
        {sect("quotations", (r) => <><span className="grow"><b>{r.reference}</b><small>{money(r.amount)}</small></span><Badge v={r.status} /></>)}
        {sect("projects", (r) => <><span className="grow"><b>{r.name}</b><small>due {fmtDate(r.due_date) || "not set"}</small></span><span className="prog"><span className="track"><i style={{ width: `${r.progress || 0}%` }} /></span><small>{r.progress || 0}%</small></span></>)}
        {sect("tickets", (r) => <><span className="grow"><b>{r.title}</b><small>{r.priority}</small></span><Badge v={r.status} /></>)}
      </div>
    </div>
  );
}

/* ---------------- record form ---------------- */
function RecordForm({ e, rec, preset, onClose }: { e: EntityName; rec: Rec | null; preset?: any; onClose: () => void }) {
  const ctx = useC();
  const { be, me, data, users, toast, reload, ask } = ctx;
  const cfg = ENT[e];
  const isNew = !rec;
  const editable = isNew ? can(me, "create", e) : can(me, "update", e, rec!);
  const init = () => {
    const o: any = {};
    cfg.fields.forEach((f) => (o[f.k] = rec ? rec[f.k] ?? (f.t === "milestones" ? [] : "") : preset?.[f.k] ?? f.def ?? ""));
    if (isNew && !o[cfg.assignee] && me.role !== "viewer") o[cfg.assignee] = String(me.id);
    return o;
  };
  const [v, setV] = useState<any>(init);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: string, val: any) => setV((p: any) => ({ ...p, [k]: val }));
  const first = useRef<HTMLDivElement>(null);
  useEffect(() => {
    first.current?.querySelector<HTMLElement>("input,select,textarea")?.focus();
    const k = (x: KeyboardEvent) => x.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  async function save(x: React.FormEvent) {
    x.preventDefault(); setErr("");
    for (const f of cfg.fields) if (f.req && !String(v[f.k] ?? "").trim()) return setErr(`${f.l} is required`);
    const out: any = {};
    cfg.fields.forEach((f) => { let val = v[f.k]; if (f.t === "number" || f.t === "range") val = val === "" || val == null ? null : Number(val); out[f.k] = val === "" ? null : val; });
    if (e === "quotations") out.attachment_name = v.attachment_name || null;
    setBusy(true);
    try { const r = isNew ? await be.create(e, out) : await be.update(e, rec!.id, out); await reload(); ctx.done(r, isNew ? `${cap(cfg.single)} created` : "Saved"); onClose(); }
    catch (z) { setErr(errMsg(z)); }
    setBusy(false);
  }
  async function del() {
    if (!(await ask(`Delete this ${cfg.single}? This cannot be undone.`, "Delete"))) return;
    try { const r = await be.remove(e, rec!.id); await reload(); ctx.done(r, "Deleted"); onClose(); } catch (z) { setErr(errMsg(z)); }
  }
  async function upload(file?: File) {
    if (!file || !be.upload) return;
    setBusy(true);
    try { const r = await be.upload(file); setV((p: any) => ({ ...p, attachment_url: r.url, attachment_name: r.name })); toast("File attached. Save to keep it."); }
    catch (z) { setErr(errMsg(z)); }
    setBusy(false);
  }
  const activeUsers = users.filter((u) => u.status === "active" && u.role !== "viewer");
  const input = (f: Field) => {
    const id = `f-${e}-${f.k}`;
    const val = v[f.k] ?? "";
    const dis = !editable;
    switch (f.t) {
      case "textarea": return <textarea id={id} rows={3} value={val} disabled={dis} onChange={(x) => set(f.k, x.target.value)} />;
      case "select": return <select id={id} value={val} disabled={dis} onChange={(x) => set(f.k, x.target.value)}><option value="">Choose…</option>{f.opts!.map((o) => <option key={o}>{o}</option>)}</select>;
      case "user": return <select id={id} value={val ? String(val) : ""} disabled={dis} onChange={(x) => set(f.k, x.target.value)}><option value="">Unassigned</option>{activeUsers.map((u) => <option key={u.id} value={String(u.id)}>{u.name}</option>)}{val && !activeUsers.some((u) => String(u.id) === String(val)) && <option value={String(val)}>{ctx.userName(val)}</option>}</select>;
      case "client": return <select id={id} value={val ? String(val) : ""} disabled={dis} onChange={(x) => set(f.k, x.target.value)}><option value="">No client</option>{[...data.clients].sort((a, b) => a.organisation.localeCompare(b.organisation)).map((c) => <option key={c.id} value={String(c.id)}>{c.organisation}</option>)}</select>;
      case "project": return <select id={id} value={val ? String(val) : ""} disabled={dis} onChange={(x) => set(f.k, x.target.value)}><option value="">No project</option>{data.projects.filter((p) => !v.client_id || String(p.client_id) === String(v.client_id)).map((p) => <option key={p.id} value={String(p.id)}>{p.name}</option>)}</select>;
      case "enquiry": return <select id={id} value={val ? String(val) : ""} disabled={dis} onChange={(x) => set(f.k, x.target.value)}><option value="">None</option>{data.enquiries.filter((p) => !v.client_id || String(p.client_id) === String(v.client_id)).map((p) => <option key={p.id} value={String(p.id)}>{p.title}</option>)}</select>;
      case "number": return <input id={id} type="number" min="0" step="any" inputMode="decimal" value={val ?? ""} disabled={dis} onChange={(x) => set(f.k, x.target.value)} />;
      case "date": return <input id={id} type="date" value={val ? String(val).slice(0, 10) : ""} disabled={dis} onChange={(x) => set(f.k, x.target.value)} />;
      case "email": return <input id={id} type="email" value={val} disabled={dis} onChange={(x) => set(f.k, x.target.value)} />;
      case "range": return <div className="range"><input id={id} type="range" min="0" max="100" step="5" value={val || 0} disabled={dis} onChange={(x) => set(f.k, Number(x.target.value))} /><b>{val || 0}%</b></div>;
      case "milestones": return <Milestones list={val || []} dis={dis} onChange={(l) => set(f.k, l)} onProgress={(p) => set("progress", p)} />;
      case "file": return (
        <div className="file">{v.attachment_url ? <a href={v.attachment_url} target="_blank" rel="noreferrer">{v.attachment_name || "Open attachment"}</a> : <span className="muted small">No document attached</span>}
          {editable && be.upload && <label className="ghost btnlike">{v.attachment_url ? "Replace" : "Attach file"}<input type="file" hidden onChange={(x) => upload(x.target.files?.[0])} /></label>}
          {editable && v.attachment_url && <button type="button" className="ghost sm" onClick={() => setV((p: any) => ({ ...p, attachment_url: "", attachment_name: "" }))}>Remove</button>}</div>);
      default: return <input id={id} value={val} disabled={dis} onChange={(x) => set(f.k, x.target.value)} />;
    }
  };
  return (
    <div className="overlay" onMouseDown={onClose}>
      <form className="dialog" onMouseDown={(x) => x.stopPropagation()} onSubmit={save} role="dialog" aria-modal="true" aria-label={`${isNew ? "New" : "Edit"} ${cfg.single}`}>
        <div className="dh"><h3>{isNew ? `New ${cfg.single}` : cfg.title(rec) || cap(cfg.single)}</h3><button type="button" className="icon ghost" onClick={onClose} aria-label="Close"><Icon n="x" /></button></div>
        {!editable && <div className="note">You can view this {cfg.single}. {me.role === "viewer" ? "Viewers have read-only access." : "Only its creator, the assigned person, managers and admins can change it."}</div>}
        {editable && needsApproval(me, ctx.settings) && <div className="note">Changes you save here are sent for approval first.</div>}
        {rec && <p className="muted small">Created {fmtDate(String(rec.created_at || "").slice(0, 10))}{rec.created_by ? ` by ${ctx.userName(rec.created_by)}` : ""} · updated {fmtDate(String(rec.updated_at || "").slice(0, 10))}</p>}
        <div className="fields" ref={first}>{cfg.fields.map((f) => (
          <div key={f.k} className={"fld" + (f.full || f.t === "milestones" ? " full" : "")}>
            <label htmlFor={`f-${e}-${f.k}`}>{f.l}{f.req && " *"}</label>{input(f)}{f.hint && <small className="muted">{f.hint}</small>}
          </div>))}</div>
        {err && <div className="note bad">{err}</div>}
        <div className="actions">
          {!isNew && can(me, "delete", e, rec!) && <button type="button" className="danger ghost left" onClick={del}><Icon n="trash" s={16} />Delete</button>}
          {e === "clients" && !isNew && <a className="ghost btnlike" href={`#client-${rec!.id}`} onClick={onClose}>Open profile</a>}
          <button type="button" className="ghost" onClick={onClose}>{editable ? "Cancel" : "Close"}</button>
          {editable && <button className="primary" disabled={busy}>{busy ? "Saving…" : needsApproval(me, ctx.settings) ? "Send for approval" : isNew ? "Create" : "Save changes"}</button>}
        </div>
      </form>
    </div>
  );
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Milestones({ list, dis, onChange, onProgress }: { list: Milestone[]; dis: boolean; onChange: (l: Milestone[]) => void; onProgress: (p: number) => void }) {
  const [t, setT] = useState(""); const [d, setD] = useState("");
  const upd = (l: Milestone[]) => { onChange(l); if (l.length) onProgress(Math.round((l.filter((m) => m.done).length / l.length) * 100)); };
  return (
    <div className="ms">
      {list.map((m, i) => (
        <div key={i} className="msr">
          <label className="check"><input type="checkbox" checked={!!m.done} disabled={dis} onChange={(x) => upd(list.map((y, j) => (j === i ? { ...y, done: x.target.checked } : y)))} /><span className={m.done ? "done" : ""}>{m.title}</span></label>
          <span className="muted small">{fmtDate(m.due)}</span>
          {!dis && <button type="button" className="icon ghost" aria-label="Remove milestone" onClick={() => upd(list.filter((_, j) => j !== i))}><Icon n="x" s={14} /></button>}
        </div>))}
      {list.length === 0 && <p className="muted small">No milestones yet.</p>}
      {!dis && <div className="msadd"><input id="ms-title" placeholder="Milestone" value={t} onChange={(x) => setT(x.target.value)} /><input id="ms-due" type="date" value={d} onChange={(x) => setD(x.target.value)} aria-label="Milestone due date" />
        <button type="button" className="ghost" onClick={() => { if (!t.trim()) return; upd([...list, { title: t.trim(), due: d || null, done: false }]); setT(""); setD(""); }}>Add</button></div>}
      <small className="muted">Ticking milestones updates the progress bar.</small>
    </div>
  );
}

/* ---------------- reports ---------------- */
function Reports() {
  const ctx = useC();
  const { data, users, me, exportCsv } = ctx;
  const today = todayStr();
  const [from, setFrom] = useState(addDays(today, -90));
  const [to, setTo] = useState(today);
  const inRange = (s?: string) => { const d = String(s || "").slice(0, 10); return d && d >= from && d <= to; };
  const staff = users.filter((u) => u.role !== "viewer");
  const rows = staff.map((u) => {
    const mine = (r: Rec) => String(r.assigned_to) === String(u.id);
    const acts = data.activities.filter((a) => mine(a) && inRange(a.due_date || a.created_at));
    const enq = data.enquiries.filter((x) => mine(x) && inRange(x.created_at));
    return {
      name: u.name, role: ROLE_INFO[u.role].label,
      done: acts.filter((a) => a.status === "Done").length, open: acts.filter(isOpenAct).length,
      overdue: data.activities.filter((a) => mine(a) && isOpenAct(a) && a.due_date && a.due_date < today).length,
      enquiries: enq.length, won: enq.filter((x) => x.stage === "Won").reduce((s, x) => s + (Number(x.value) || 0), 0),
      tickets: data.tickets.filter((t) => mine(t) && !["Resolved", "Closed"].includes(t.status)).length,
    };
  });
  const qs = ["Draft", "Pending approval", "Sent", "Accepted", "Rejected"].map((s) => { const r = data.quotations.filter((q) => q.status === s); return { s, n: r.length, v: r.reduce((a, x) => a + (Number(x.amount) || 0), 0) }; });
  const maxQ = Math.max(1, ...qs.map((x) => x.v));
  const won = data.enquiries.filter((x) => x.stage === "Won").length, lost = data.enquiries.filter((x) => x.stage === "Lost").length;
  const canExport = can(me, "export", "clients");
  const reportCols = [{ k: "name", l: "Team member" }, { k: "role", l: "Role" }, { k: "done", l: "Activities done" }, { k: "open", l: "Activities open" }, { k: "overdue", l: "Overdue now" }, { k: "enquiries", l: "Enquiries" }, { k: "won", l: "Won value (AUD)" }, { k: "tickets", l: "Open support" }];
  return (
    <div className="stack">
      <div className="pagehead"><div><h1>Reports</h1><p className="muted">Win rate {won + lost ? Math.round((won / (won + lost)) * 100) : 0}% from {won + lost} closed enquiries.</p></div>
        <div className="row"><label className="inline">From<input id="rep-from" type="date" value={from} onChange={(x) => setFrom(x.target.value)} /></label><label className="inline">To<input id="rep-to" type="date" value={to} onChange={(x) => setTo(x.target.value)} /></label></div></div>
      <section className="card flush">
        <div className="ch pad"><h3>Activity report by team member</h3>{canExport && <button className="ghost sm" onClick={() => exportCsv(`activity-report-${from}-to-${to}.csv`, toCsv(rows, reportCols))}><Icon n="download" s={14} />Export CSV</button>}</div>
        <div className="scroll"><table className="tbl num">
          <thead><tr>{reportCols.map((c) => <th key={c.k}>{c.l}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.name}><td className="strong">{r.name}</td><td>{r.role}</td><td>{r.done}</td><td>{r.open}</td><td className={r.overdue ? "late" : ""}>{r.overdue}</td><td>{r.enquiries}</td><td>{money(r.won)}</td><td>{r.tickets}</td></tr>)}</tbody>
        </table></div>
      </section>
      <div className="grid2">
        <section className="card"><div className="ch"><h3>Quotations by status</h3></div>
          <div className="bars">{qs.map((b) => <div key={b.s} className="bar"><span className="bl">{b.s}</span><span className="track"><i style={{ width: `${(b.v / maxQ) * 100}%` }} /></span><span className="bv"><b>{b.n}</b> {money(b.v)}</span></div>)}</div></section>
        <section className="card"><div className="ch"><h3>Export records</h3></div>
          {canExport ? <div className="exports">{ENTITY_NAMES.map((e) => <button key={e} className="ghost" onClick={() => exportCsv(`${e}-${today}.csv`, toCsv(data[e], csvCols(ctx, e)))}><Icon n="download" s={14} />{ENT[e].label} <span className="muted">({data[e].length})</span></button>)}</div>
            : <p className="muted">Managers and administrators can export records to CSV, which opens in Excel.</p>}
        </section>
      </div>
    </div>
  );
}

/* ---------------- search ---------------- */
function SearchView({ q }: { q: string }) {
  const ctx = useC();
  const ql = q.trim().toLowerCase();
  if (!ql) return <div className="card"><p className="muted">Type in the search box to find clients, projects, enquiries, quotations, follow-ups and support requests.</p></div>;
  const hits = ENTITY_NAMES.map((e) => ({ e, r: ctx.data[e].filter((r) => Object.entries(r).some(([k, v]) => !["id", "created_by", "assigned_to", "owner_id", "client_id", "project_id"].includes(k) && v != null && typeof v !== "object" && String(v).toLowerCase().includes(ql)) || ctx.clientName(r.client_id).toLowerCase().includes(ql)) }));
  const total = hits.reduce((s, h) => s + h.r.length, 0);
  return (
    <div className="stack"><div className="pagehead"><div><h1>Search</h1><p className="muted">{total} results for "{q}"</p></div></div>
      {hits.filter((h) => h.r.length).map((h) => (
        <section key={h.e} className="card"><div className="ch"><h3>{ENT[h.e].label}</h3></div>
          <ul className="list">{h.r.slice(0, 20).map((r) => <li key={r.id} className="click" onClick={() => (h.e === "clients" ? ctx.go("client-" + r.id) : ctx.edit(h.e, r))}><span className="grow"><b>{ENT[h.e].title(r)}</b><small>{h.e === "clients" ? r.contact_name : ctx.clientName(r.client_id)}</small></span><Badge v={r[ENT[h.e].status!]} /></li>)}</ul></section>))}
    </div>
  );
}

/* ---------------- users (admin) ---------------- */
function UsersView() {
  const { users, be, me, toast, reload, ask } = useC();
  const [adding, setAdding] = useState(false);
  const [reset, setReset] = useState<User | null>(null);
  const [nu, setNu] = useState({ name: "", email: "", password: "", role: "staff" as Role, status: "active" as UserStatus, phone: "" });
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const pending = users.filter((u) => u.status === "pending");
  async function patch(u: User, d: any, msg: string) { try { await be.updateUser(u.id, d); await reload(); toast(msg); } catch (e) { toast(errMsg(e), true); } }
  async function signup(u: User, ok: boolean, role: Role) {
    try { await be.decideSignup(u.id, ok, role); await reload(); toast(ok ? `${u.name} approved as ${ROLE_INFO[role].label}` : `${u.name}'s request denied`); } catch (e) { toast(errMsg(e), true); }
  }
  async function unlock(u: User) { try { await be.unlockUser(u.id); await reload(); toast(`${u.name} can sign in again`); } catch (e) { toast(errMsg(e), true); } }
  async function remove(u: User) {
    if (!(await ask(`Remove ${u.name}'s account? They will no longer be able to sign in.`, "Remove"))) return;
    try { await be.deleteUser(u.id); await reload(); toast("Account removed"); } catch (e) { toast(errMsg(e), true); }
  }
  async function create(x: React.FormEvent) {
    x.preventDefault(); setErr("");
    const weak = passwordProblem(nu.password); if (weak) return setErr(weak);
    try { await be.createUser({ ...nu, phone: nu.phone || undefined }); await reload(); toast("Account created"); setAdding(false); setNu({ name: "", email: "", password: "", role: "staff", status: "active", phone: "" }); }
    catch (e) { setErr(errMsg(e)); }
  }
  async function doReset(x: React.FormEvent) {
    x.preventDefault(); setErr("");
    const weak = passwordProblem(pw); if (weak) return setErr(weak);
    try { await be.resetPassword(reset!.id, pw); toast(`Password reset for ${reset!.name}`); setReset(null); setPw(""); } catch (e) { setErr(errMsg(e)); }
  }
  return (
    <div className="stack">
      <div className="pagehead"><div><h1>Users and roles</h1><p className="muted">{users.length} accounts · only administrators see this page</p></div>
        <button className="primary" onClick={() => { setAdding(true); setErr(""); }}><Icon n="plus" />Add person</button></div>
      {pending.length > 0 && (
        <section className="card attention"><div className="ch"><h3>Waiting for approval</h3><span className="muted small">{pending.length}</span></div>
          <ul className="list">{pending.map((u) => (
            <li key={u.id}><Avatar name={u.name} /><span className="grow"><b>{u.name}</b><small>{u.email}</small></span>
              <select aria-label="Role on approval" defaultValue="staff" id={`appr-${u.id}`}>{Object.keys(ROLE_INFO).map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}</select>
              <button className="primary sm" onClick={() => signup(u, true, (document.getElementById(`appr-${u.id}`) as HTMLSelectElement).value as Role)}>Approve</button>
              <button className="ghost sm" onClick={() => signup(u, false, "staff")}>Deny</button></li>))}</ul></section>)}
      <AccessPanel />
      <div className="card flush"><table className="tbl stk">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th aria-label="Actions" /></tr></thead>
        <tbody>{users.map((u) => (
          <tr key={u.id}>
            <td data-l="Name" className="strong"><span className="who"><Avatar name={u.name} />{u.name}{String(u.id) === String(me.id) && <em className="muted small"> (you)</em>}</span></td>
            <td data-l="Email">{u.email}</td>
            <td data-l="Role"><select aria-label={`Role for ${u.name}`} value={u.role} onChange={(x) => patch(u, { role: x.target.value }, `${u.name} is now ${ROLE_INFO[x.target.value].label}`)}>{Object.keys(ROLE_INFO).map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}</select></td>
            <td data-l="Status"><select aria-label={`Status for ${u.name}`} value={u.status} onChange={(x) => patch(u, { status: x.target.value }, `Status changed to ${x.target.value}`)}><option value="active">Active</option><option value="pending">Pending</option><option value="disabled">Disabled</option></select></td>
            <td data-l="Last sign-in">{u.last_login ? fmtDate(String(u.last_login).slice(0, 10)) : "Never"}
              {u.account_locked && <div><span className="badge bad">Locked</span> <button className="ghost sm" onClick={() => unlock(u)}>Unlock</button></div>}
              {u.reset_requested_at && <div><span className="badge warn">Asked for new password</span></div>}</td>
            <td className="act"><button className="ghost sm" onClick={() => { setReset(u); setPw(""); setErr(""); }}>Reset password</button>{String(u.id) !== String(me.id) && <button className="icon ghost" aria-label={`Remove ${u.name}`} onClick={() => remove(u)}><Icon n="trash" s={16} /></button>}</td>
          </tr>))}</tbody></table></div>
      <section className="card"><div className="ch"><h3>What each role can do</h3></div>
        <div className="roles">{Object.entries(ROLE_INFO).map(([k, r]) => <div key={k}><RoleBadge r={k} /><p>{r.text}</p></div>)}</div></section>
      {adding && (
        <div className="overlay" onMouseDown={() => setAdding(false)}><form className="dialog" onMouseDown={(x) => x.stopPropagation()} onSubmit={create}>
          <div className="dh"><h3>Add a person</h3><button type="button" className="icon ghost" onClick={() => setAdding(false)} aria-label="Close"><Icon n="x" /></button></div>
          <div className="fields">
            <div className="fld"><label htmlFor="nu-name">Full name *</label><input id="nu-name" required value={nu.name} onChange={(x) => setNu({ ...nu, name: x.target.value })} /></div>
            <div className="fld"><label htmlFor="nu-email">Email *</label><input id="nu-email" type="email" required value={nu.email} onChange={(x) => setNu({ ...nu, email: x.target.value })} /></div>
            <div className="fld"><label htmlFor="nu-role">Role</label><select id="nu-role" value={nu.role} onChange={(x) => setNu({ ...nu, role: x.target.value as Role })}>{Object.keys(ROLE_INFO).map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}</select></div>
            <div className="fld"><label htmlFor="nu-phone">Phone</label><input id="nu-phone" value={nu.phone} onChange={(x) => setNu({ ...nu, phone: x.target.value })} /></div>
            <div className="fld full"><label htmlFor="nu-pw">Temporary password *</label><input id="nu-pw" required value={nu.password} onChange={(x) => setNu({ ...nu, password: x.target.value })} /><PwRules pw={nu.password} /><small className="muted">Share this password with them. They sign in with it and can change it to their own any time.</small></div>
          </div>
          <p className="muted small">{ROLE_INFO[nu.role].text}</p>
          {err && <div className="note bad">{err}</div>}
          <div className="actions"><button type="button" className="ghost" onClick={() => setAdding(false)}>Cancel</button><button className="primary">Create account</button></div>
        </form></div>)}
      {reset && (
        <div className="overlay" onMouseDown={() => setReset(null)}><form className="dialog small" onMouseDown={(x) => x.stopPropagation()} onSubmit={doReset}>
          <div className="dh"><h3>Reset password for {reset.name}</h3></div>
          <div className="fld"><label htmlFor="rp">New password</label><input id="rp" autoFocus required value={pw} onChange={(x) => setPw(x.target.value)} /><PwRules pw={pw} /></div>
          {err && <div className="note bad">{err}</div>}
          <div className="actions"><button type="button" className="ghost" onClick={() => setReset(null)}>Cancel</button><button className="primary">Set password</button></div>
        </form></div>)}
    </div>
  );
}

/* ---------------- profile ---------------- */
function Profile({ onMe }: { onMe: (u: User) => void }) {
  const { me, be, toast, reload } = useC();
  const [p, setP] = useState({ name: me.name, phone: me.phone || "" });
  const [pw, setPw] = useState({ cur: "", next: "", conf: "" });
  const [err, setErr] = useState(""); const [err2, setErr2] = useState("");
  async function saveP(x: React.FormEvent) { x.preventDefault(); setErr(""); try { onMe(await be.updateProfile(p)); await reload(); toast("Profile saved"); } catch (e) { setErr(errMsg(e)); } }
  async function savePw(x: React.FormEvent) {
    x.preventDefault(); setErr2("");
    if (pw.next !== pw.conf) return setErr2("New passwords do not match");
    const weak = passwordProblem(pw.next); if (weak) return setErr2(weak);
    try { await be.changePassword(pw.cur, pw.next); setPw({ cur: "", next: "", conf: "" }); toast("Password changed"); } catch (e) { setErr2(errMsg(e)); }
  }
  return (
    <div className="stack">
      <div className="pagehead"><div><h1>My profile</h1><p className="muted">{me.email}</p></div><RoleBadge r={me.role} /></div>
      <div className="grid2">
        <form className="card" onSubmit={saveP}><div className="ch"><h3>Details</h3></div>
          <div className="fld"><label htmlFor="pf-name">Full name</label><input id="pf-name" value={p.name} onChange={(x) => setP({ ...p, name: x.target.value })} /></div>
          <div className="fld"><label htmlFor="pf-phone">Phone</label><input id="pf-phone" value={p.phone} onChange={(x) => setP({ ...p, phone: x.target.value })} /></div>
          {err && <div className="note bad">{err}</div>}
          <div className="actions"><button className="primary">Save</button></div></form>
        <form className="card" onSubmit={savePw}><div className="ch"><h3>Change password</h3></div>
          <div className="fld"><label htmlFor="pw-cur">Current password</label><PwInput id="pw-cur" autoComplete="current-password" value={pw.cur} onChange={(x) => setPw({ ...pw, cur: x.target.value })} /></div>
          <div className="fld"><label htmlFor="pw-new">New password</label><PwInput id="pw-new" autoComplete="new-password" value={pw.next} onChange={(x) => setPw({ ...pw, next: x.target.value })} /><PwRules pw={pw.next} /></div>
          <div className="fld"><label htmlFor="pw-conf">Confirm new password</label><PwInput id="pw-conf" autoComplete="new-password" value={pw.conf} onChange={(x) => setPw({ ...pw, conf: x.target.value })} /></div>
          {err2 && <div className="note bad">{err2}</div>}
          <div className="actions"><button className="primary">Update password</button></div></form>
        <section className="card span2"><div className="ch"><h3>Your access</h3></div><p>{ROLE_INFO[me.role].text}</p>{me.role !== "admin" && <p className="muted small">Need different access? Ask an administrator to change your role.</p>}</section>
      </div>
    </div>
  );
}

/* ---------------- approvals ---------------- */
const FIELD_LABEL = (e: EntityName, k: string) => ENT[e].fields.find((f) => f.k === k)?.l || k;
function Approvals() {
  const ctx = useC();
  const { requests, me, users, be, toast, reload, settings, userName } = ctx;
  const [tab, setTab] = useState<"todo" | "mine" | "history">("todo");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const signups = canApproveSignups(me, settings) ? users.filter((u) => u.status === "pending") : [];
  const todo = requests.filter((r) => r.status === "pending" && r.can_decide);
  const mine = requests.filter((r) => String(r.requested_by) === String(me.id));
  const history = requests.filter((r) => r.status !== "pending");
  const waitingAdmin = requests.filter((r) => r.status === "pending" && !r.can_decide && String(r.requested_by) !== String(me.id));
  const list = tab === "todo" ? [...todo, ...waitingAdmin] : tab === "mine" ? mine : history;
  async function decide(r: ChangeReq, ok: boolean) {
    try { await be.decide(r.id, ok, notes[r.id]); await reload(); toast(ok ? "Approved and applied" : "Rejected"); } catch (e) { toast(errMsg(e), true); }
  }
  async function signup(u: User, ok: boolean, role: Role) {
    try { await be.decideSignup(u.id, ok, role); await reload(); toast(ok ? `${u.name} approved` : "Request denied"); } catch (e) { toast(errMsg(e), true); }
  }
  const val = (r: ChangeReq, k: string, v: any) => {
    const f = ENT[r.entity].fields.find((x) => x.k === k);
    if (f?.t === "user") return userName(v); if (f?.t === "client") return ctx.clientName(v); if (f?.t === "project") return ctx.projectName(v);
    if (f?.t === "milestones") return (v || []).map((m: Milestone) => m.title).join(", ");
    if (f?.t === "number") return money(v); if (f?.t === "date") return fmtDate(v);
    return v == null || v === "" ? "empty" : String(v);
  };
  const current = (r: ChangeReq) => r.record_id ? ctx.data[r.entity].find((x) => String(x.id) === String(r.record_id)) : null;
  const roleOpts = me.role === "admin" ? Object.keys(ROLE_INFO) : SIGNUP_ROLES_FOR_DELEGATES;
  const help = me.role === "admin" ? users.filter((u) => u.account_locked || u.reset_requested_at) : [];
  const [pwFor, setPwFor] = useState<Record<string, string>>({});
  async function unlock(u: User) { try { await be.unlockUser(u.id); await reload(); toast(`${u.name} can sign in again`); } catch (e) { toast(errMsg(e), true); } }
  async function setPw(u: User) {
    const pw = pwFor[u.id] || ""; const weak = passwordProblem(pw); if (weak) return toast(weak, true);
    try { await be.resetPassword(u.id, pw); await reload(); toast(`New password set for ${u.name}. Share it with them.`); setPwFor({ ...pwFor, [u.id]: "" }); } catch (e) { toast(errMsg(e), true); }
  }
  return (
    <div className="stack">
      <div className="pagehead"><div><h1>Approvals</h1>
        <p className="muted">{me.role === "admin" ? "You have the final say on every change." : settings.approve_changes.includes(me.role) ? "You can approve everyday changes. Important ones go to the administrator." : "Changes you make are sent here for approval."}{!settings.approvals_required && " Approvals are currently switched off by the administrator."}</p></div></div>
      {signups.length > 0 && (
        <section className="card attention"><div className="ch"><h3>Account requests</h3><span className="muted small">{signups.length} waiting</span></div>
          <ul className="list">{signups.map((u) => (
            <li key={u.id}><Avatar name={u.name} /><span className="grow"><b>{u.name}</b><small>{u.email}{u.phone ? " · " + u.phone : ""}</small></span>
              <select aria-label="Role" defaultValue="staff" id={`sg-${u.id}`}>{roleOpts.map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}</select>
              <button className="primary sm" onClick={() => signup(u, true, (document.getElementById(`sg-${u.id}`) as HTMLSelectElement).value as Role)}>Approve</button>
              <button className="ghost sm" onClick={() => signup(u, false, "staff")}>Deny</button></li>))}</ul></section>)}
      {help.length > 0 && (
        <section className="card attention"><div className="ch"><h3>Locked accounts and password help</h3><span className="muted small">{help.length}</span></div>
          <ul className="list">{help.map((u) => (
            <li key={u.id}><Avatar name={u.name} /><span className="grow"><b>{u.name}</b><small>{u.email} · {u.account_locked ? "locked after 5 wrong passwords" : "forgot their password"}</small></span>
              {u.account_locked && <button className="primary sm" onClick={() => unlock(u)}>Unlock</button>}
              <input className="pwset" placeholder="New password" value={pwFor[u.id] || ""} onChange={(x) => setPwFor({ ...pwFor, [u.id]: x.target.value })} aria-label={`New password for ${u.name}`} />
              <button className="ghost sm" onClick={() => setPw(u)}>Set password</button></li>))}</ul></section>)}
      <div className="seg">
        <button className={tab === "todo" ? "on" : ""} onClick={() => setTab("todo")}>Waiting ({todo.length + waitingAdmin.length})</button>
        <button className={tab === "mine" ? "on" : ""} onClick={() => setTab("mine")}>My requests ({mine.length})</button>
        <button className={tab === "history" ? "on" : ""} onClick={() => setTab("history")}>History</button>
      </div>
      {list.length === 0 && <div className="card"><p className="muted">Nothing here.</p></div>}
      {list.map((r) => {
        const cur = current(r);
        return (
          <section key={r.id} className={"card req" + (r.important ? " imp" : "")}>
            <div className="ch"><div><h3>{r.summary}</h3><small className="muted">Requested by {userName(r.requested_by) || "someone"} · {fmtDate(r.created_at.slice(0, 10))}</small></div>
              <div className="row">{r.important && <span className="badge bad">Admin decision</span>}<Badge v={r.status === "pending" ? "Pending" : r.status === "approved" ? "Approved" : "Rejected"} /></div></div>
            {r.action !== "delete" && r.data && (
              <table className="tbl diff"><tbody>{Object.entries(r.data).filter(([k, v]) => v !== null && v !== "" && !(Array.isArray(v) && !v.length) || r.action === "update").map(([k, v]) => (
                <tr key={k}><td className="muted">{FIELD_LABEL(r.entity, k)}</td>{r.action === "update" && <td className="old">{cur ? val(r, k, cur[k]) : ""}</td>}<td className="strong">{val(r, k, v)}</td></tr>))}</tbody></table>)}
            {r.action === "delete" && <p className="note bad">This will permanently delete the record.</p>}
            {r.status !== "pending" && <p className="muted small">{r.status === "approved" ? "Approved" : "Rejected"} by {userName(r.decided_by)} {r.decided_at ? "on " + fmtDate(r.decided_at.slice(0, 10)) : ""}{r.note ? `: "${r.note}"` : ""}</p>}
            {r.status === "pending" && r.can_decide && (
              <div className="row"><input className="grow" placeholder="Note (optional)" value={notes[r.id] || ""} onChange={(x) => setNotes({ ...notes, [r.id]: x.target.value })} aria-label="Note" />
                <button className="ghost" onClick={() => decide(r, false)}>Reject</button><button className="primary" onClick={() => decide(r, true)}>Approve</button></div>)}
            {r.status === "pending" && !r.can_decide && String(r.requested_by) !== String(me.id) && <p className="muted small">Waiting for the administrator.</p>}
          </section>);
      })}
    </div>
  );
}

function AccessPanel() {
  const { settings, be, toast, reload } = useC();
  const [s, setS] = useState<AccessSettings>(settings);
  useEffect(() => setS(settings), [settings]);
  const roles = Object.keys(ROLE_INFO).filter((r) => r !== "admin");
  const toggle = (k: "approve_changes" | "approve_signups", r: string) => setS({ ...s, [k]: s[k].includes(r) ? s[k].filter((x) => x !== r) : [...s[k], r] });
  async function save() { try { await be.saveSettings(s); await reload(); toast("Access settings saved"); } catch (e) { toast(errMsg(e), true); } }
  return (
    <section className="card"><div className="ch"><h3>Access and approvals</h3><span className="muted small">Only you can see this</span></div>
      <label className="check big"><input type="checkbox" checked={s.approvals_required} onChange={(x) => setS({ ...s, approvals_required: x.target.checked })} />Changes by other roles need approval before they are applied</label>
      <div className="grid2 tight">
        <div><b>Who can approve everyday changes</b><p className="muted small">Deletes, accepted or rejected quotations and anything a manager asks for always come to you.</p>
          {roles.map((r) => <label key={r} className="check"><input type="checkbox" checked={s.approve_changes.includes(r)} onChange={() => toggle("approve_changes", r)} />{ROLE_INFO[r].label}</label>)}</div>
        <div><b>Who can approve or deny account requests</b><p className="muted small">Give this for a while when you are away. They cannot give the Administrator or Manager role.</p>
          {roles.map((r) => <label key={r} className="check"><input type="checkbox" checked={s.approve_signups.includes(r)} onChange={() => toggle("approve_signups", r)} />{ROLE_INFO[r].label}</label>)}</div>
      </div>
      <div className="actions"><button className="primary" onClick={save}>Save access settings</button></div>
    </section>
  );
}

/* Dashboard picture: the Human x Lab team working on the client journey */
function HxArt() {
  return (
    <svg className="hxart" viewBox="0 0 260 150" role="img" aria-label="Human x Lab team managing clients and projects">
      <rect x="18" y="22" width="150" height="100" rx="12" fill="#ffffff" />
      <rect x="18" y="22" width="150" height="20" rx="12" fill="#dcf7e6" />
      <circle cx="32" cy="32" r="4" fill="#22c55e" /><circle cx="44" cy="32" r="4" fill="#bbf0cd" />
      <rect x="32" y="96" width="14" height="16" rx="3" fill="#bbf0cd" /><rect x="54" y="80" width="14" height="32" rx="3" fill="#22c55e" />
      <rect x="76" y="64" width="14" height="48" rx="3" fill="#15803d" /><rect x="98" y="72" width="14" height="40" rx="3" fill="#22c55e" />
      <rect x="120" y="54" width="14" height="58" rx="3" fill="#0b5132" />
      <path d="M36 88 L61 74 L83 58 L105 66 L127 46 L148 38" fill="none" stroke="#063b22" strokeWidth="3" strokeLinecap="round" />
      <circle cx="148" cy="38" r="5" fill="#063b22" />
      <circle cx="205" cy="52" r="16" fill="#bbf0cd" /><path d="M180 122c0-20 11-34 25-34s25 14 25 34z" fill="#22c55e" />
      <circle cx="232" cy="74" r="11" fill="#ffffff" /><path d="M214 124c0-14 8-24 18-24s18 10 18 24z" fill="#dcf7e6" />
      <rect x="176" y="18" width="58" height="22" rx="11" fill="#22c55e" /><path d="M188 29l5 5 9-10" fill="none" stroke="#063b22" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <text x="207" y="34" fill="#063b22" fontSize="10" fontWeight="700" fontFamily="sans-serif">OK</text>
    </svg>
  );
}
