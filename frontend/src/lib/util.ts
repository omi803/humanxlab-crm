export const todayStr = () => { const d = new Date(); return ymd(d); };
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (s: string, n: number) => { const [y, m, d] = s.split("-").map(Number); return ymd(new Date(y, m - 1, d + n)); };
export const fmtDate = (s?: string | null) => {
  if (!s) return "";
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  if (!y) return s;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};
export const money = (n?: number | null) => n == null || n === ("" as any) ? "" : new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 }).format(Number(n));
export const initials = (n = "") => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");

export function toCsv(rows: Record<string, any>[], cols: { k: string; l: string; f?: (r: any) => any }[]) {
  const esc = (v: any) => { const s = v == null ? "" : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.map((c) => esc(c.l)).join(","), ...rows.map((r) => cols.map((c) => esc(c.f ? c.f(r) : r[c.k])).join(","))].join("\r\n");
}

export function errMsg(e: any): string {
  if (!e) return "Something went wrong";
  if (typeof e === "string") return e;
  return e.message || "Something went wrong";
}

// Password rule (same as backend/app/security.py): 8+ characters, upper and lower case letters, a number and a special character.
export const PASSWORD_RULES: { t: string; ok: (p: string) => boolean }[] = [
  { t: "At least 8 characters", ok: (p) => p.length >= 8 },
  { t: "One capital letter (A-Z)", ok: (p) => /[A-Z]/.test(p) },
  { t: "One small letter (a-z)", ok: (p) => /[a-z]/.test(p) },
  { t: "One number (0-9)", ok: (p) => /[0-9]/.test(p) },
  { t: "One special character, like @ # $ !", ok: (p) => /[^A-Za-z0-9]/.test(p) },
];
export const passwordProblem = (p: string) => {
  const bad = PASSWORD_RULES.filter((r) => !r.ok(p));
  return bad.length ? "Password needs: " + bad.map((r) => r.t).join(", ") : null;
};

// Sample sign-ins shown on the sign-in page. Each disappears once that account's password is changed.
export const DEMO_PASSWORDS: Record<string, string> = {
  "admin@humanxlab.fahad": "Admin@12345", "manager@humanxlab.demo": "Manager@12345", "sales@humanxlab.demo": "Sales@12345",
  "projects@humanxlab.demo": "Projects@12345", "support@humanxlab.demo": "Support@12345", "finance@humanxlab.demo": "Finance@12345",
  "staff@humanxlab.demo": "Staff@12345", "tom@humanxlab.demo": "Staff@12345", "viewer@humanxlab.demo": "Viewer@12345",
};
