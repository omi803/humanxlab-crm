export type Role = "admin" | "manager" | "sales" | "project_lead" | "support" | "finance" | "staff" | "viewer";
export type UserStatus = "active" | "pending" | "disabled";
export type Id = string;

export interface User {
  id: Id; name: string; email: string; phone?: string | null;
  role: Role; status: UserStatus; created_at?: string; last_login?: string | null; must_change_password?: boolean; account_locked?: boolean; reset_requested_at?: string | null;
}

export type EntityName = "clients" | "enquiries" | "quotations" | "projects" | "activities" | "tickets";
export const ENTITY_NAMES: EntityName[] = ["clients", "enquiries", "quotations", "projects", "activities", "tickets"];

// Records are kept loose: field names follow the API (snake_case).
export type Rec = { id: Id; created_by?: Id | null; created_at?: string; updated_at?: string; [k: string]: any };

export interface Milestone { title: string; due?: string | null; done: boolean }

export interface Backend {
  kind: "api" | "artifact";
  ready(): Promise<{ ok: boolean; message?: string; hasUsers?: boolean }>;
  session(): Promise<User | null>;
  login(email: string, password: string): Promise<User>;
  register(d: { name: string; email: string; password: string; phone?: string }): Promise<{ pending: boolean; role: Role }>;
  logout(): Promise<void>;
  updateProfile(d: { name?: string; phone?: string }): Promise<User>;
  changePassword(current: string, next: string): Promise<void>;
  listUsers(): Promise<User[]>;
  createUser(d: { name: string; email: string; password: string; role: Role; status: UserStatus; phone?: string }): Promise<User>;
  updateUser(id: Id, d: Partial<Pick<User, "name" | "email" | "phone" | "role" | "status">>): Promise<User>;
  resetPassword(id: Id, password: string): Promise<void>;
  deleteUser(id: Id): Promise<void>;
  list(e: EntityName): Promise<Rec[]>;
  // When the change needs approval these resolve to { pending: true, important } instead of the record.
  create(e: EntityName, d: Record<string, any>): Promise<Rec | Pending>;
  update(e: EntityName, id: Id, d: Record<string, any>): Promise<Rec | Pending>;
  remove(e: EntityName, id: Id): Promise<void | Pending>;
  listRequests(): Promise<import("./permissions").ChangeReq[]>;
  decide(id: Id, approve: boolean, note?: string): Promise<void>;
  getSettings(): Promise<import("./permissions").AccessSettings>;
  saveSettings(s: Partial<import("./permissions").AccessSettings>): Promise<void>;
  decideSignup(id: Id, approve: boolean, role: Role): Promise<void>;
  demoAccounts(): Promise<{ email: string; role: Role }[]>;
  forgotPassword(email: string): Promise<{ mode: "email" | "admin" }>;
  resetWithToken?(token: string, password: string): Promise<void>;
  unlockUser(id: Id): Promise<void>;
  upload?(file: File): Promise<{ name: string; url: string }>;
  download?(filename: string, text: string): Promise<void>;
  onChange?(cb: () => void): () => void;
}

export class AppError extends Error {}
export interface Pending { pending: true; important?: boolean }
export const isPending = (x: any): x is Pending => !!x && x.pending === true;
