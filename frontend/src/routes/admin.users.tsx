import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2, LockKeyhole, Pencil, Plus, Search, UserX, Users } from "lucide-react";
import { toast } from "sonner";
import adminDashboardBanner from "@/assets/admin-dashboard-banner.png";
import { AppShell } from "@/components/wms/app-shell";
import { StatCard } from "@/components/wms/primitives";
import { StaffAccountDialog, type StaffRole, type StaffUser as User } from "@/components/wms/staff-account-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/users")({ component: UserManagementPage });
type Role = { value: string; label: string };
function UserManagementPage(){
 const [users,setUsers]=useState<User[]>([]),[roles,setRoles]=useState<StaffRole[]>([]),[loading,setLoading]=useState(true);
 const [tab,setTab]=useState<"staff"|"deactivated">("staff"),[query,setQuery]=useState(""),[role,setRole]=useState("ALL"),[status,setStatus]=useState("ALL"),[shift,setShift]=useState("ALL"),[page,setPage]=useState(1);
 const [open,setOpen]=useState(false),[editing,setEditing]=useState<User|null>(null);
 const load=async()=>{setLoading(true);try{const [u,r]=await Promise.all([api.getAdminUsers(),api.getAdminRoles()]);setUsers(u.map((x:any)=>({...x,full_name:x.full_name||x.username,shift_name:x.shift_name||"GENERAL",page_permissions:x.page_permissions||{}})));setRoles(r)}catch(e:any){toast.error(e.message||"Unable to load users")}finally{setLoading(false)}};
 useEffect(()=>{void load()},[]); useEffect(()=>setPage(1),[tab,query,role,status,shift]);
 const active=users.filter(u=>u.status==="ACTIVE").length;
 const filtered=useMemo(()=>users.filter(u=>{if(tab==="staff"&&u.status==="INACTIVE")return false;if(tab==="deactivated"&&u.status!=="INACTIVE")return false;const q=query.toLowerCase();return(!q||[u.full_name,u.username,u.email,u.employee_id,u.role].some(v=>v?.toLowerCase().includes(q)))&&(role==="ALL"||u.role===role)&&(status==="ALL"||u.status===status)&&(shift==="ALL"||(u.shift_name||"GENERAL")===shift)}),[users,tab,query,role,status,shift]);
 const create=()=>{setEditing(null);setOpen(true);setTab("staff")};
 const edit=(u:User)=>{setEditing(u);setOpen(true)};
 const saved=(u:User)=>setUsers(a=>a.some(v=>v.id===u.id)?a.map(v=>v.id===u.id?u:v):[...a,u]);
 const shifts=[...new Set(["GENERAL",...users.map(u=>u.shift_name||"GENERAL")])];
 // Roles that exist on accounts but are no longer offered still need to be filterable.
 const roleFilters:Role[]=[...roles,...[...new Set(users.map(u=>u.role))].filter(v=>!roles.some(r=>r.value===v)).map(v=>({value:v,label:v.replaceAll("_"," ")}))];
 const toggle=async(u:User)=>{try{const x=await api.updateAdminUser(u.id,{status:u.status==="ACTIVE"?"INACTIVE":"ACTIVE"});setUsers(a=>a.map(v=>v.id===x.id?x:v));toast.success("User access updated")}catch(e:any){toast.error(e.message)}};
 return <AppShell title="" mainClassName="bg-[#F5F8FF]">
  <section aria-labelledby="user-management-title" className="relative isolate mb-6 overflow-hidden rounded-2xl border border-[#102D57] bg-gradient-to-r from-[#071D3B] via-[#0B2A59] to-[#0866FF] shadow-lg shadow-[#071D3B]/20">
    <div className="pointer-events-none absolute -left-20 -top-24 h-56 w-80 rounded-full bg-[#00D4FF]/20 blur-3xl" />
    <div className="pointer-events-none absolute -bottom-20 right-1/3 h-48 w-72 rounded-full bg-[#0866FF]/30 blur-2xl" />
    <div className="relative z-10 grid gap-4 px-6 py-6 sm:px-8 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-center">
      <div className="text-white">
        <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-[#00D4FF]">
          <span aria-hidden="true" className="h-5 w-1 shrink-0 rounded-full bg-[#00D4FF] shadow-[0_0_10px_3px_rgba(0,212,255,0.9)] motion-safe:animate-pulse" />
          User Management Workspace
        </div>
        <div className="flex items-center gap-4">
          <span className="hidden size-14 shrink-0 place-items-center rounded-2xl border border-white/20 bg-white/10 shadow-md backdrop-blur-md sm:grid">
            <Users className="size-7 text-[#00D4FF]" />
          </span>
          <div>
            <h1 id="user-management-title" className="text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-[38px]">User Management</h1>
            <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-[#DCE6F3]/90 sm:text-base">
              Manage staff accounts, assign roles, control page access, and activate or deactivate users in one centralized workspace.
            </p>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold text-white/95">
          <span className="flex items-center gap-2"><Users className="size-4 text-[#00D4FF]" /> Smarter User Administration</span>
          <span className="flex items-center gap-2"><LockKeyhole className="size-4 text-[#00D4FF]" /> Better Access Control</span>
          <span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-[#00D4FF]" /> Clear Account Status</span>
        </div>
      </div>
      <img
        src={adminDashboardBanner}
        alt="User management workspace with staff profiles, access security, and role assignment checklist"
        className="pointer-events-none mx-auto w-full max-w-[280px] object-contain xl:justify-self-end"
        style={{
          maskImage: "linear-gradient(to right, transparent, black 4%, black 96%, transparent), linear-gradient(to bottom, transparent, black 4%, black 96%, transparent)",
          WebkitMaskImage: "linear-gradient(to right, transparent, black 4%, black 96%, transparent), linear-gradient(to bottom, transparent, black 4%, black 96%, transparent)",
          maskComposite: "intersect",
          WebkitMaskComposite: "source-in",
        }}
      />
      <div className="flex justify-end xl:col-span-2">
        <Button onClick={create} disabled={loading||roles.length===0} className="h-[46px] rounded-xl border border-white bg-white px-6 font-bold text-[#071D3B] shadow-lg shadow-black/15 hover:bg-[#E8F2FF] hover:text-[#071D3B]"><Plus className="size-4" /> Create user</Button>
      </div>
    </div>
  </section>
  <div className="space-y-5">
  <div className="grid gap-3 sm:grid-cols-3"><Metric icon={Users} label="Total Users" value={users.length}/><Metric icon={CheckCircle2} label="Active Users" value={active}/><Metric icon={LockKeyhole} label="Inactive Users" value={users.length-active}/></div>
  <div className="flex w-fit rounded-xl border bg-white p-1 shadow-sm"><Tab active={tab==="staff"} onClick={()=>setTab("staff")} icon={Users}>Staff Accounts</Tab><Tab active={tab==="deactivated"} onClick={()=>setTab("deactivated")} icon={UserX}>Deactivated <span className="rounded-full bg-muted px-2 text-xs">{users.length-active}</span></Tab></div>
  <Card className="overflow-hidden rounded-2xl"><CardHeader className="border-b p-4"><div className="grid gap-3 lg:grid-cols-[1fr_180px_160px_160px]"><div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/><Input className="pl-9" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search users..."/></div><Select value={role} set={setRole} options={[{value:"ALL",label:"All Roles"},...roleFilters]}/><Select value={status} set={setStatus} options={[{value:"ALL",label:"All Status"},{value:"ACTIVE",label:"Active"},{value:"INACTIVE",label:"Inactive"}]}/><Select value={shift} set={setShift} options={[{value:"ALL",label:"All Shifts"},...shifts.map(x=>({value:x,label:x}))]}/></div></CardHeader><CardContent className="overflow-x-auto p-0">{loading?<div className="flex h-40 items-center justify-center"><Loader2 className="animate-spin"/></div>:<UserTable users={filtered.slice((page-1)*10,page*10)} roles={roles} edit={edit} toggle={toggle}/>} {!loading&&!filtered.length&&<p className="py-10 text-center text-muted-foreground">No users found.</p>}{filtered.length>10&&<div className="flex justify-end gap-2 border-t p-3"><Button variant="outline" size="sm" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</Button><span className="p-2 text-sm">{page} / {Math.ceil(filtered.length/10)}</span><Button variant="outline" size="sm" disabled={page>=Math.ceil(filtered.length/10)} onClick={()=>setPage(page+1)}>Next</Button></div>}</CardContent></Card>
 </div><StaffAccountDialog open={open} onOpenChange={setOpen} editing={editing} roles={roles} shifts={shifts} onSaved={saved}/></AppShell>
}
function Metric({icon,label,value}:any){return <StatCard icon={icon} label={label} value={String(value)} tone="primary" compact />}
function Tab({active,icon:Icon,children,onClick}:any){return <button onClick={onClick} className={cn("flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold",active?"bg-primary text-primary-foreground":"text-muted-foreground hover:bg-muted")}><Icon className="size-4"/>{children}</button>}
function Select({value,set,options}:any){return <select value={value} onChange={e=>set(e.target.value)} className="h-10 rounded-md border bg-background px-3 text-sm">{options.map((o:Role)=><option key={o.value} value={o.value}>{o.label}</option>)}</select>}
function UserTable({users,roles,edit,toggle}:any){return <table className="w-full min-w-[1000px] text-left text-sm"><thead className="border-b bg-muted/50 text-xs"><tr>{["User","Employee ID","Role","Shift","Created via","Last Login","Status","Actions"].map(h=><th className="px-4 py-3" key={h}>{h}</th>)}</tr></thead><tbody>{users.map((u:User)=><tr className="border-b" key={u.id}><td className="px-4 py-4"><b>{u.full_name}</b><div className="text-xs text-muted-foreground">{u.email}</div></td><td className="px-4 font-mono text-xs">{u.employee_id}</td><td className="px-4">{roles.find((r:Role)=>r.value===u.role)?.label||u.role}</td><td className="px-4">{u.shift_name||"GENERAL"}</td><td className="px-4 text-muted-foreground">{u.source==="WAREHOUSE"?"Warehouse":"Admin"}</td><td className="px-4 text-muted-foreground">{u.last_login?new Date(u.last_login).toLocaleString():"Never"}</td><td className="px-4"><span className={cn("rounded-full px-2.5 py-1 text-xs",u.status==="ACTIVE"?"bg-emerald-100 text-emerald-700":"bg-slate-100")}>{u.status==="ACTIVE"?"Active":"Inactive"}</span></td><td className="px-4"><div className="flex justify-end gap-2"><Button size="sm" variant="outline" onClick={()=>edit(u)}><Pencil/> Edit</Button><Button size="sm" variant="outline" onClick={()=>toggle(u)}>{u.status==="ACTIVE"?"Deactivate":"Activate"}</Button></div></td></tr>)}</tbody></table>}
