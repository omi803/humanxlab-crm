// Mirrors backend/app/permissions.py
import type { User, Rec, EntityName } from "./types";

export type Action = "read" | "create" | "update" | "delete" | "export";

const AREAS: Record<string, EntityName[]> = {
  sales: ["clients", "enquiries", "quotations", "activities"],
  project_lead: ["projects", "activities", "tickets"],
  support: ["tickets", "activities"],
  finance: ["quotations"],
};
const EXPORT_ROLES = ["admin", "manager", "finance"];

export function can(user: User | null, action: Action, entity: EntityName | "users", rec?: Rec): boolean {
  if (!user) return false;
  const r = user.role;
  if (r === "admin") return true;
  if (entity === "users") return action === "read";
  if (action === "read") return true;
  if (action === "export") return EXPORT_ROLES.includes(r);
  if (r === "manager") return true;
  if (r === "viewer") return false;
  if (action === "delete") return false;
  if (AREAS[r]?.includes(entity as EntityName)) return action === "create" || action === "update";
  if (action === "create") return true;
  if (action === "update" && rec) {
    const me = String(user.id);
    return [rec.created_by, rec.assigned_to, rec.owner_id].some((v) => v != null && String(v) === me);
  }
  return false;
}

export const ROLE_INFO: Record<string, { label: string; text: string }> = {
  admin: { label: "Administrator", text: "Full control. Creates and removes accounts, sets roles, resets passwords, and can change or delete any record." },
  manager: { label: "Manager", text: "Runs the business day to day. Creates, edits and deletes all records, and runs reports and exports." },
  sales: { label: "Sales", text: "Owns clients, enquiries, quotations and follow-ups: can create and edit any of them." },
  project_lead: { label: "Project lead", text: "Owns project delivery: can create and edit any project, follow-up or support request." },
  support: { label: "Support", text: "Owns customer support: can create and edit any support request and follow-up." },
  finance: { label: "Finance", text: "Owns quotations and approvals, and can export reports." },
  staff: { label: "Staff", text: "General team member: creates records and edits the ones they created or are assigned to." },
  viewer: { label: "Viewer", text: "Read-only access to every record, for people who only need to see what is happening." },
};

/* ---------------- approval rules (mirrors backend/app/permissions.py) ---------------- */
export interface AccessSettings { approvals_required: boolean; approve_changes: string[]; approve_signups: string[] }
export const DEFAULT_SETTINGS: AccessSettings = { approvals_required: true, approve_changes: ["manager"], approve_signups: [] };
export const SIGNUP_ROLES_FOR_DELEGATES = ["sales", "project_lead", "support", "finance", "staff", "viewer"];

export interface ChangeReq {
  id: string; entity: EntityName; record_id: string | null; action: "create" | "update" | "delete";
  data: Record<string, any> | null; summary: string; important: boolean; status: "pending" | "approved" | "rejected";
  requested_by: string | null; decided_by: string | null; decided_at: string | null; note: string | null; created_at: string;
  can_decide?: boolean;
}

export const needsApproval = (u: User, s: AccessSettings) => u.role !== "admin" && !!s.approvals_required;
export function isImportant(u: User, action: string, entity: string, data: any, rec?: any) {
  if (action === "delete" || u.role === "manager") return true;
  if (entity === "quotations" && data && ["Accepted", "Rejected"].includes(data.status)) return !rec || rec.status !== data.status;
  return false;
}
export function canDecide(u: User, r: ChangeReq, s: AccessSettings) {
  if (r.status !== "pending") return false;
  if (u.role === "admin") return true;
  if (r.important || String(r.requested_by) === String(u.id)) return false;
  return s.approve_changes.includes(u.role);
}
export const canApproveSignups = (u: User, s: AccessSettings) => u.role === "admin" || s.approve_signups.includes(u.role);
export const seesAllRequests = (u: User, s: AccessSettings) => u.role === "admin" || s.approve_changes.includes(u.role);
