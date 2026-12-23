import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export type PageAccess = "NONE" | "READ" | "WRITE";
export type RolePage = { path: string; label: string; can_edit: boolean; default: PageAccess };
export type StaffRole = { value: string; label: string; pages: RolePage[] };
export type StaffUser = {
  id: string;
  username: string;
  full_name: string;
  email: string;
  employee_id: string;
  role: string;
  shift_name?: string;
  page_permissions?: Record<string, PageAccess>;
  supplier_id?: string | null;
  status: string;
  last_login?: string;
  source?: string;
};

type Access = Record<string, PageAccess>;
type SupplierOption = { id: string; name: string };

const blankForm = { full_name: "", username: "", email: "", password: "", shift_name: "GENERAL" };
const defaultAccess = (pages: RolePage[]): Access =>
  Object.fromEntries(pages.map((page) => [page.path, page.default]));
const fieldClass = "flex flex-col gap-2 text-sm font-medium text-foreground";
const selectClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

export function StaffAccountDialog({
  open,
  onOpenChange,
  editing,
  roles,
  shifts,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: StaffUser | null;
  roles: StaffRole[];
  shifts: string[];
  onSaved: (user: StaffUser) => void;
}) {
  const [form, setForm] = useState(blankForm);
  const [role, setRole] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [suppliers, setSuppliers] = useState<SupplierOption[] | null>(null);
  const [access, setAccess] = useState<Access>({});
  const [accessTouched, setAccessTouched] = useState(false);
  // Pages of an existing account whose role is no longer offered for new staff.
  const [legacyPages, setLegacyPages] = useState<RolePage[]>([]);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const offeredRole = roles.find((item) => item.value === role);
  const pages = useMemo(() => offeredRole?.pages ?? legacyPages, [offeredRole, legacyPages]);
  const isSupplier = role === "SUPPLIER";
  const isAdministrator = Boolean(editing) && ["ADMIN", "SUPERUSER"].includes(role.toUpperCase());

  useEffect(() => {
    if (!open) return;
    setAccessTouched(false);
    setLegacyPages([]);
    if (!editing) {
      setForm(blankForm);
      setRole("");
      setSupplierId("");
      setAccess({});
      return;
    }
    setForm({
      full_name: editing.full_name,
      username: editing.username,
      email: editing.email,
      password: "",
      shift_name: editing.shift_name || "GENERAL",
    });
    setRole(editing.role);
    setSupplierId(editing.supplier_id || "");
    const saved = editing.page_permissions || {};
    const show = (rolePages: RolePage[]) =>
      setAccess(
        Object.keys(saved).length
          ? Object.fromEntries(rolePages.map((page) => [page.path, saved[page.path] || "NONE"]))
          : defaultAccess(rolePages),
      );
    const offered = roles.find((item) => item.value === editing.role);
    if (offered) {
      show(offered.pages);
      return;
    }
    let cancelled = false;
    api
      .getAdminRolePages(editing.role)
      .then((rolePages: RolePage[]) => {
        if (cancelled) return;
        setLegacyPages(rolePages);
        show(rolePages);
      })
      .catch((error: Error) => toast.error(error.message || "Unable to load page access"));
    return () => {
      cancelled = true;
    };
  }, [open, editing, roles]);

  useEffect(() => {
    if (!open || !isSupplier || suppliers) return;
    api
      .getSuppliers()
      .then((rows: any[]) =>
        setSuppliers(
          rows
            .filter((row) => String(row.status || "").toUpperCase() === "ACTIVE")
            .map((row) => ({
              id: String(row.supplierId),
              name: row.supplierName || row.registeredCompanyName,
            })),
        ),
      )
      .catch((error: Error) => toast.error(error.message || "Unable to load suppliers"));
  }, [open, isSupplier, suppliers]);

  const changeRole = (value: string) => {
    setRole(value);
    setAccess(defaultAccess(roles.find((item) => item.value === value)?.pages ?? legacyPages));
    setAccessTouched(true);
  };
  // Selecting one level replaces the other; clearing the selected level means No Access.
  const toggle = (path: string, level: PageAccess) => {
    setAccess((current) => ({ ...current, [path]: current[path] === level ? "NONE" : level }));
    setAccessTouched(true);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (form.full_name.trim().length < 2 || form.username.trim().length < 3)
      return void toast.error("Enter a full name and a username of at least 3 characters");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
      return void toast.error("Enter a valid email address");
    if ((!editing || form.password) && form.password.length < 7)
      return void toast.error("Password must be at least 7 characters");
    if (!role) return void toast.error("Select a role");
    if (isSupplier && !supplierId) return void toast.error("Select the supplier company");
    const payload: Record<string, unknown> = {
      full_name: form.full_name.trim(),
      username: form.username.trim().toLowerCase(),
      email: form.email.trim().toLowerCase(),
      role,
      shift_name: form.shift_name.trim().toUpperCase() || "GENERAL",
    };
    if (form.password) payload.password = form.password;
    if (isSupplier) payload.supplier_id = supplierId;
    if (!isAdministrator && (!editing || accessTouched)) payload.page_permissions = access;
    setSaving(true);
    try {
      const saved = editing
        ? await api.updateAdminUser(editing.id, payload)
        : await api.createAdminUser(payload);
      toast.success(editing ? "User details updated" : `Account created · ${saved.employee_id}`);
      onSaved(saved);
      onOpenChange(false);
    } catch (error: any) {
      toast.error(error.message || "Unable to save account", { id: "staff-account-save" });
    } finally {
      setSaving(false);
    }
  };

  const textField = (
    key: keyof typeof blankForm,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <label className={fieldClass}>
      <span>{label}</span>
      <Input
        value={form[key]}
        onChange={(event) => {
          if (key === "username" || key === "email") toast.dismiss("staff-account-save");
          setForm({ ...form, [key]: event.target.value });
        }}
        {...props}
      />
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden rounded-2xl border border-[#DCE6F3] bg-white p-0 shadow-2xl sm:max-w-3xl [&>button]:right-5 [&>button]:top-5 [&>button]:text-white/80 hover:[&>button]:text-white">
        <DialogHeader className="shrink-0 bg-gradient-to-r from-[#071D3B] via-[#0B2A59] to-[#0866FF] px-6 py-5 text-white">
          <DialogTitle className="pr-8 text-xl font-bold tracking-tight text-white">
            {editing ? "Edit Staff Account" : "Create Staff Account"}
          </DialogTitle>
          <DialogDescription className="text-sm text-white/80">
            {editing
              ? `Employee ID ${editing.employee_id} cannot be changed.`
              : "Enter the staff details, choose a role and set page access."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto bg-white px-6 py-5">
            <section aria-labelledby="staff-details-title" className="space-y-4 rounded-2xl border border-[#DCE6F3] bg-[#F5F8FF] p-4">
              <h3 id="staff-details-title" className="text-sm font-semibold text-foreground">Staff Details</h3>
              <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2 md:grid-cols-3">
              {textField("full_name", "Full Name", { autoComplete: "name", placeholder: "Full name" })}
              {textField("username", "Username", { autoComplete: "off", placeholder: "Username" })}
              {textField("email", "Email", { type: "email", autoComplete: "off", placeholder: "name@company.com" })}
              <label className={fieldClass}>
                <span>{editing ? "New Password (optional)" : "Password"}</span>
                <span className="relative block">
                  <Input
                    className="pr-11"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    minLength={7}
                    maxLength={128}
                    placeholder={editing ? "7 characters minimum · leave blank to keep current password" : "At least 7 characters"}
                    value={form.password}
                    onChange={(event) => setForm({ ...form, password: event.target.value })}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((shown) => !shown)}
                    className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </span>
              </label>
              <label className={fieldClass}>
                <span>Role</span>
                <select
                  aria-label="Role"
                  className={selectClass}
                  value={role}
                  onChange={(event) => changeRole(event.target.value)}
                >
                  <option value="" disabled>
                    Select role
                  </option>
                  {editing && !roles.some((item) => item.value === editing.role) && (
                    <option value={editing.role}>{editing.role.replaceAll("_", " ")}</option>
                  )}
                  {roles.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              {textField("shift_name", "Work Shift", { list: "staff-shifts" })}
              <datalist id="staff-shifts">
                {shifts.map((shift) => (
                  <option key={shift} value={shift} />
                ))}
              </datalist>
              {isSupplier && (
                <label className={cn(fieldClass, "sm:col-span-2")}>
                  <span>Supplier Company</span>
                  <select
                    aria-label="Supplier Company"
                    className={selectClass}
                    value={supplierId}
                    disabled={!suppliers}
                    onChange={(event) => setSupplierId(event.target.value)}
                  >
                    <option value="" disabled>
                      {!suppliers
                        ? "Loading suppliers…"
                        : suppliers.length
                          ? "Select the company this account represents"
                          : "No active suppliers. Onboard a supplier first."}
                    </option>
                    {suppliers?.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              </div>
            </section>

            <section aria-labelledby="page-access-title" className="space-y-2">
              <div className="space-y-1">
                <h3 id="page-access-title" className="text-sm font-semibold text-foreground">
                Page Access
                </h3>
                <p className="text-xs text-muted-foreground">
                {isAdministrator
                  ? "Administrators have full access to every page."
                  : "Leave both boxes clear for No Access."}
                </p>
              </div>
              {isAdministrator && (
                <div className="rounded-xl border border-[#DCE6F3] bg-[#F5F8FF] px-4 py-3 text-sm text-[#526580]">
                  This account can access all pages with administrator permissions.
                </div>
              )}
              {!isAdministrator && (
                <div className="max-h-[320px] overflow-auto rounded-2xl border border-[#DCE6F3] bg-[#F5F8FF]" data-testid="page-access">
                  <table className="w-full table-fixed text-sm">
                    <colgroup>
                      <col />
                      <col className="w-24 sm:w-36" />
                      <col className="w-20 sm:w-36" />
                    </colgroup>
                    <thead className="sticky top-0 z-10 bg-[#135B91] text-xs font-bold tracking-wide text-white shadow-[0_1px_0_#DCE6F3]">
                      <tr>
                        <th scope="col" className="px-4 py-3 text-left">PAGE</th>
                        <th scope="col" className="px-2 py-3 text-center">READ ONLY</th>
                        <th scope="col" className="px-2 py-3 text-center">EDIT</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {pages.map((page) => (
                        <tr key={page.path} className="border-b border-[#B9D0FF] last:border-0 hover:bg-white/70">
                          <td className="px-4 py-3 font-medium">{page.label}</td>
                          <td className="px-2 py-2.5 text-center">
                            <Checkbox
                              className="mx-auto"
                              aria-label={`${page.label}: Read Only`}
                              checked={access[page.path] === "READ"}
                              onCheckedChange={() => toggle(page.path, "READ")}
                            />
                          </td>
                          <td className="px-2 py-2.5 text-center">
                            <Checkbox
                              className="mx-auto"
                              aria-label={`${page.label}: Edit`}
                              checked={access[page.path] === "WRITE"}
                              onCheckedChange={() => toggle(page.path, "WRITE")}
                            />
                          </td>
                        </tr>
                      ))}
                      {!pages.length && (
                        <tr>
                          <td colSpan={3} className="px-4 py-8 text-center text-muted-foreground">
                            Select a role to see its pages.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <DialogFooter className="shrink-0 justify-start border-t border-[#DCE6F3] bg-white px-6 py-4">
            <Button type="button" variant="ghost" className="text-[#526580] hover:bg-[#F5F8FF] hover:text-[#071D3B]" disabled={saving} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />}
              {editing ? "Save Changes" : "Create Account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
