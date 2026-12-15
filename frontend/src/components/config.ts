import type { EntityName } from "../lib/types";

export type FieldType = "text" | "textarea" | "select" | "number" | "date" | "email" | "client" | "user" | "project" | "enquiry" | "milestones" | "file" | "range";
export interface Field { k: string; l: string; t?: FieldType; req?: boolean; opts?: string[]; full?: boolean; def?: any; hint?: string }

export const STAGES = ["New Enquiry", "Consultation", "Quotation", "Negotiation", "Won", "Lost"];
export const Q_STATUS = ["Draft", "Pending approval", "Sent", "Accepted", "Rejected"];
export const P_STATUS = ["Planning", "In progress", "On hold", "Completed", "Cancelled"];
export const T_STATUS = ["Open", "In progress", "Resolved", "Closed"];

export interface EntityCfg {
  label: string; single: string; title: (r: any) => string;
  fields: Field[];
  cols: { k: string; l: string; t?: FieldType }[];
  status?: string; statusOpts?: string[];
  assignee: string;
}

export const ENT: Record<EntityName, EntityCfg> = {
  clients: {
    label: "Clients", single: "client", title: (r) => r.organisation, assignee: "owner_id",
    status: "status", statusOpts: ["Active", "Prospect", "Inactive"],
    fields: [
      { k: "organisation", l: "Organisation", req: true },
      { k: "industry", l: "Industry" },
      { k: "contact_name", l: "Main contact" },
      { k: "email", l: "Email", t: "email" },
      { k: "phone", l: "Phone" },
      { k: "status", l: "Status", t: "select", opts: ["Active", "Prospect", "Inactive"], def: "Active" },
      { k: "address", l: "Address", full: true },
      { k: "services", l: "Services", full: true, hint: "What you provide or could provide them" },
      { k: "owner_id", l: "Account owner", t: "user" },
      { k: "notes", l: "Notes", t: "textarea", full: true },
    ],
    cols: [{ k: "organisation", l: "Organisation" }, { k: "contact_name", l: "Contact" }, { k: "industry", l: "Industry" }, { k: "status", l: "Status" }, { k: "owner_id", l: "Owner", t: "user" }],
  },
  enquiries: {
    label: "Enquiries", single: "enquiry", title: (r) => r.title, assignee: "assigned_to",
    status: "stage", statusOpts: STAGES,
    fields: [
      { k: "title", l: "Enquiry", req: true, full: true },
      { k: "client_id", l: "Client", t: "client" },
      { k: "stage", l: "Stage", t: "select", opts: STAGES, def: "New Enquiry" },
      { k: "service", l: "Service" },
      { k: "source", l: "Source", t: "select", opts: ["Website form", "Email", "Phone", "Referral", "Event", "Existing client", "Other"] },
      { k: "value", l: "Estimated value (AUD)", t: "number" },
      { k: "assigned_to", l: "Responsible staff", t: "user" },
      { k: "notes", l: "Notes", t: "textarea", full: true },
    ],
    cols: [{ k: "title", l: "Enquiry" }, { k: "client_id", l: "Client", t: "client" }, { k: "stage", l: "Stage" }, { k: "value", l: "Value", t: "number" }, { k: "assigned_to", l: "Responsible", t: "user" }],
  },
  quotations: {
    label: "Quotations", single: "quotation", title: (r) => r.reference || "Quotation", assignee: "assigned_to",
    status: "status", statusOpts: Q_STATUS,
    fields: [
      { k: "reference", l: "Reference", hint: "Leave blank to number it automatically" },
      { k: "client_id", l: "Client", t: "client" },
      { k: "enquiry_id", l: "From enquiry", t: "enquiry" },
      { k: "status", l: "Approval status", t: "select", opts: Q_STATUS, def: "Draft" },
      { k: "amount", l: "Estimated cost (AUD)", t: "number" },
      { k: "valid_until", l: "Valid until", t: "date" },
      { k: "assigned_to", l: "Prepared by", t: "user" },
      { k: "services", l: "Proposed services", t: "textarea", full: true },
      { k: "attachment_url", l: "Quotation document", t: "file", full: true },
      { k: "notes", l: "Notes", t: "textarea", full: true },
    ],
    cols: [{ k: "reference", l: "Reference" }, { k: "client_id", l: "Client", t: "client" }, { k: "amount", l: "Amount", t: "number" }, { k: "status", l: "Status" }, { k: "valid_until", l: "Valid until", t: "date" }],
  },
  projects: {
    label: "Projects", single: "project", title: (r) => r.name, assignee: "assigned_to",
    status: "status", statusOpts: P_STATUS,
    fields: [
      { k: "name", l: "Project name", req: true, full: true },
      { k: "client_id", l: "Client", t: "client" },
      { k: "status", l: "Status", t: "select", opts: P_STATUS, def: "Planning" },
      { k: "start_date", l: "Start date", t: "date" },
      { k: "due_date", l: "Expected completion", t: "date" },
      { k: "assigned_to", l: "Project lead", t: "user" },
      { k: "progress", l: "Progress", t: "range", def: 0 },
      { k: "requirements", l: "Requirements", t: "textarea", full: true },
      { k: "milestones", l: "Milestones", t: "milestones", full: true, def: [] },
    ],
    cols: [{ k: "name", l: "Project" }, { k: "client_id", l: "Client", t: "client" }, { k: "status", l: "Status" }, { k: "progress", l: "Progress", t: "range" }, { k: "due_date", l: "Due", t: "date" }],
  },
  activities: {
    label: "Follow-ups", single: "follow-up", title: (r) => r.subject, assignee: "assigned_to",
    status: "status", statusOpts: ["Open", "Done"],
    fields: [
      { k: "subject", l: "Subject", req: true, full: true },
      { k: "type", l: "Type", t: "select", opts: ["Meeting", "Call", "Email", "Follow-up", "Note"], def: "Follow-up" },
      { k: "status", l: "Status", t: "select", opts: ["Open", "Done"], def: "Open" },
      { k: "client_id", l: "Client", t: "client" },
      { k: "project_id", l: "Project", t: "project" },
      { k: "due_date", l: "Date or deadline", t: "date" },
      { k: "assigned_to", l: "Assigned to", t: "user" },
      { k: "notes", l: "Notes or communication record", t: "textarea", full: true },
    ],
    cols: [{ k: "subject", l: "Subject" }, { k: "type", l: "Type" }, { k: "client_id", l: "Client", t: "client" }, { k: "due_date", l: "Due", t: "date" }, { k: "assigned_to", l: "Assigned", t: "user" }, { k: "status", l: "Status" }],
  },
  tickets: {
    label: "Support", single: "support request", title: (r) => r.title, assignee: "assigned_to",
    status: "status", statusOpts: T_STATUS,
    fields: [
      { k: "title", l: "Request", req: true, full: true },
      { k: "client_id", l: "Client", t: "client" },
      { k: "project_id", l: "Project", t: "project" },
      { k: "priority", l: "Priority", t: "select", opts: ["Low", "Medium", "High", "Urgent"], def: "Medium" },
      { k: "status", l: "Resolution status", t: "select", opts: T_STATUS, def: "Open" },
      { k: "assigned_to", l: "Assigned to", t: "user" },
      { k: "description", l: "Description", t: "textarea", full: true },
      { k: "resolution", l: "Resolution notes", t: "textarea", full: true },
    ],
    cols: [{ k: "title", l: "Request" }, { k: "client_id", l: "Client", t: "client" }, { k: "priority", l: "Priority" }, { k: "status", l: "Status" }, { k: "assigned_to", l: "Assigned", t: "user" }],
  },
};
