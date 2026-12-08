"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Database, Pencil, Plus, RefreshCw, Save, Search, Trash2 } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import "./master-data.css";

type Field = { key: string; label: string; kind?: "text"|"number"|"textarea"|"select"|"boolean"|"json"; required?: boolean; options?: {label:string;value:string}[]; min?:number; max?:number; hint?:string };
type Master = { key:string; title:string; table:string; description:string; fields:Field[]; admin?:boolean };
const choice=(values:string[])=>values.map(value=>({label:value.replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase()),value}));
const masters:Master[]=[
 {key:"members",title:"Workspace members",table:"organization_members",description:"Manage existing Supabase Auth users by UUID and workspace role. This does not create Auth accounts or send invitations.",admin:true,fields:[
  {key:"user_id",label:"Supabase Auth user UUID",required:true,hint:"Add an existing Auth user UUID from the Supabase dashboard."},
  {key:"role",label:"Workspace role",kind:"select",required:true,options:choice(["admin","operator","viewer"])}
 ]},
 {key:"groups",title:"Device groups",table:"device_groups",description:"Hierarchical inventory groupings and ownership.",fields:[
  {key:"name",label:"Group name",required:true},{key:"description",label:"Description",kind:"textarea"},{key:"owner_team",label:"Owning team"}
 ]},
 {key:"tags",title:"Device tags",table:"device_tags",description:"Reusable labels for filtering and operational ownership.",fields:[
  {key:"name",label:"Tag name",required:true},{key:"color",label:"Color",kind:"select",options:choice(["slate","blue","green","amber","red","violet"])},{key:"description",label:"Description",kind:"textarea"}
 ]},
 {key:"tagAssignments",title:"Device tag assignments",table:"device_tag_assignments",description:"Assign existing tags to real devices for inventory filtering and classification.",fields:[
  {key:"device_id",label:"Device",kind:"select",required:true,options:[]},{key:"tag_id",label:"Tag",kind:"select",required:true,options:[]}
 ]},
 {key:"profiles",title:"Check profiles",table:"check_profiles",description:"Reusable probe policy: protocol, cadence, timeout and failure/recovery thresholds.",admin:true,fields:[
  {key:"name",label:"Profile name",required:true},{key:"protocol",label:"Protocol",kind:"select",required:true,options:choice(["http","tcp","dns","ping"])},
  {key:"description",label:"Description",kind:"textarea"},{key:"interval_seconds",label:"Interval (seconds)",kind:"number",required:true,min:2,max:3600},
  {key:"timeout_seconds",label:"Timeout (seconds)",kind:"number",required:true,min:1,max:60},{key:"failure_threshold",label:"Failures before incident",kind:"number",required:true,min:1,max:20},
  {key:"recovery_threshold",label:"Successes to recover",kind:"number",required:true,min:1,max:20},{key:"request_method",label:"HTTP method",kind:"select",options:choice(["GET","HEAD","POST"])},
  {key:"expected_status_min",label:"Expected HTTP status min",kind:"number",min:100,max:599},{key:"expected_status_max",label:"Expected HTTP status max",kind:"number",min:100,max:599},
  {key:"dns_record_type",label:"DNS record type",kind:"select",options:choice(["A","AAAA","CNAME","MX","TXT","NS"])},{key:"enabled",label:"Enabled",kind:"boolean"}
 ]},
 {key:"policies",title:"Alert policies",table:"alert_policies",description:"Incident severity, debounce thresholds, evaluation window and repeat cadence.",admin:true,fields:[
  {key:"name",label:"Policy name",required:true},{key:"description",label:"Description",kind:"textarea"},{key:"severity",label:"Severity",kind:"select",options:choice(["info","warning","critical"])},
  {key:"failure_threshold",label:"Failure threshold",kind:"number",min:1,max:20},{key:"recovery_threshold",label:"Recovery threshold",kind:"number",min:1,max:20},
  {key:"evaluation_window_seconds",label:"Evaluation window (seconds)",kind:"number",min:10,max:86400},{key:"repeat_interval_seconds",label:"Repeat interval (seconds)",kind:"number",min:60,max:604800},
  {key:"applies_to_environment",label:"Environment scope"},{key:"enabled",label:"Enabled",kind:"boolean"}
 ]},
 {key:"channels",title:"Notification channels",table:"notification_channels",description:"Notification destinations. Credentials stay in Render environment variables; only the variable name is stored here.",admin:true,fields:[
  {key:"name",label:"Channel name",required:true},{key:"provider",label:"Provider",kind:"select",required:true,options:choice(["ntfy","webhook","slack","discord"])},
  {key:"destination",label:"Non-secret destination label"},{key:"secret_env_key",label:"Render secret environment variable name",required:true,hint:"Required. Store the actual topic or webhook URL in Render, not in Postgres."},{key:"description",label:"Description",kind:"textarea"},{key:"enabled",label:"Enabled",kind:"boolean"}
 ]},
 {key:"alertRoutes",title:"Alert routing",table:"alert_policy_channels",description:"Connect alert policies to notification channels. An unassigned policy uses all enabled channels.",admin:true,fields:[
  {key:"policy_id",label:"Alert policy",kind:"select",required:true,options:[]},{key:"channel_id",label:"Notification channel",kind:"select",required:true,options:[]}
 ]},
 {key:"metrics",title:"Metric catalog",table:"metric_catalog",description:"Metric definitions used to describe time-series measurements.",admin:true,fields:[
  {key:"metric_key",label:"Metric key",required:true,hint:"Use a stable key such as host.cpu.percent"},{key:"display_name",label:"Display name",required:true},{key:"description",label:"Description",kind:"textarea"},
  {key:"unit",label:"Unit",required:true},{key:"metric_type",label:"Metric type",kind:"select",options:choice(["gauge","counter","histogram"])},
  {key:"source",label:"Source",kind:"select",options:choice(["agent","probe","worker","custom"])},{key:"enabled",label:"Enabled",kind:"boolean"}
 ]},
 {key:"dependencies",title:"Service dependencies",table:"service_dependencies",description:"Model upstream dependencies to support service-impact and topology views.",fields:[
  {key:"service_device_id",label:"Service",kind:"select",required:true,options:[]},{key:"dependency_device_id",label:"Depends on",kind:"select",required:true,options:[]},
  {key:"dependency_type",label:"Relationship",kind:"select",options:choice(["requires","degrades_with","connects_to"])},{key:"description",label:"Description",kind:"textarea"}
 ]}
];
const defaults:Record<string,Record<string,unknown>>={
 members:{user_id:"",role:"viewer"},\n groups:{name:"",parent_id:"",description:"",owner_team:""},tags:{name:"",color:"slate",description:""},
 tagAssignments:{device_id:"",tag_id:""},
 profiles:{name:"",protocol:"http",description:"",interval_seconds:60,timeout_seconds:5,failure_threshold:3,recovery_threshold:1,request_method:"GET",expected_status_min:"",expected_status_max:"",dns_record_type:"A",enabled:true},
 policies:{name:"",description:"",severity:"critical",failure_threshold:3,recovery_threshold:1,evaluation_window_seconds:300,repeat_interval_seconds:1800,applies_to_environment:"",enabled:true},
 channels:{name:"",provider:"ntfy",destination:"",secret_env_key:"",description:"",enabled:false},
 alertRoutes:{policy_id:"",channel_id:""},
 metrics:{metric_key:"",display_name:"",description:"",unit:"count",metric_type:"gauge",source:"agent",enabled:true},
 dependencies:{service_device_id:"",dependency_device_id:"",dependency_type:"requires",description:""}
};
const labelize=(key:string)=>key.replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
export default function MasterDataPage(){
 const [active,setActive]=useState("groups"),[rows,setRows]=useState<Record<string,any[]>>({}),[devices,setDevices]=useState<any[]>([]);
 const [draft,setDraft]=useState<Record<string,unknown>>({}),[editing,setEditing]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[search,setSearch]=useState(""),[role,setRole]=useState("");
 const sb=getSupabase(); const config=masters.find(m=>m.key===active)!;
 const load=useCallback(async()=>{
  if(!sb){setError("Supabase is not configured. No local or mock-data mode is available.");return;}
  setBusy(true);setError("");
  const {data:{user}}=await sb.auth.getUser();
  if(!user){setError("Sign in to manage workspace master data.");setBusy(false);return;}
  let {data:membership,error:me}=await sb.from("organization_members").select("role").eq("user_id",user.id).maybeSingle();
  if(!membership&&!me){
   const bootstrap=await sb.from("organization_members").insert({user_id:user.id,role:"admin"});
   if(!bootstrap.error){membership={role:"admin"} as any;}
   else {const retry=await sb.from("organization_members").select("role").eq("user_id",user.id).maybeSingle();membership=retry.data;me=retry.error;}
  }
  if(me||!membership){setError("This account is not provisioned as a NetPulse workspace member. The first-user bootstrap is available only while the workspace has no members; ask an existing administrator to grant membership.");setBusy(false);return;}
  setRole(membership.role);
  const results=await Promise.all([...masters.map(m=>sb.from(m.table).select("*").order("created_at",{ascending:false}).limit(500)),sb.from("devices").select("id,name,host").order("name")]);
  const next:Record<string,any[]>={};masters.forEach((m,i)=>{if(results[i].error){setError(results[i].error!.message);return;}next[m.key]=results[i].data||[];});
  setRows(next);setDevices(results[masters.length].data||[]);setBusy(false);
 },[sb]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{setDraft({...defaults[active]});setEditing(null);setNotice("");},[active]);
 const visible=useMemo(()=> (rows[active]||[]).filter(row=>JSON.stringify(row).toLowerCase().includes(search.toLowerCase())),[rows,active,search]);
 const fields=config.fields.map(f=>{
  if(config.key==="dependencies"&&(f.key==="service_device_id"||f.key==="dependency_device_id"))return {...f,options:devices.map(d=>({label:d.name+" · "+d.host,value:d.id}))};
  if(config.key==="groups"&&f.key==="parent_id")return {...f,options:(rows.groups||[]).filter(r=>r.id!==editing).map(r=>({label:r.name,value:r.id}))};
  if(config.key==="tagAssignments"&&f.key==="device_id")return {...f,options:devices.map(d=>({label:d.name+" · "+d.host,value:d.id}))};
  if(config.key==="tagAssignments"&&f.key==="tag_id")return {...f,options:(rows.tags||[]).map(r=>({label:r.name,value:r.id}))};
  if(config.key==="panels"&&f.key==="dashboard_id")return {...f,options:(rows.dashboards||[]).map(r=>({label:r.name,value:r.id}))};
  if(config.key==="alertRoutes"&&f.key==="policy_id")return {...f,options:(rows.policies||[]).map(r=>({label:r.name,value:r.id}))};
  if(config.key==="alertRoutes"&&f.key==="channel_id")return {...f,options:(rows.channels||[]).map(r=>({label:r.name+" · "+r.provider,value:r.id}))};
  return f;
 });
 function edit(row:Record<string,any>){setEditing(String(row.id));const copy={...defaults[active]};for(const f of config.fields)copy[f.key]=f.kind==="json"&&row[f.key]!==undefined?JSON.stringify(row[f.key],null,2):(row[f.key]??(f.kind==="boolean"?false:""));setDraft(copy);setNotice("");}
 async function save(e:FormEvent){e.preventDefault();if(!sb)return;setBusy(true);setError("");setNotice("");
  const payload:Record<string,any>={};
  for(const f of config.fields){const raw=draft[f.key];if(raw===""||raw===undefined){if(f.kind==="number")payload[f.key]=null;else if(f.kind!=="boolean"&&f.required){setError(f.label+" is required.");setBusy(false);return;}else if(f.kind!=="boolean")payload[f.key]=null;continue;}
   if(f.kind==="json"){try{payload[f.key]=JSON.parse(String(raw));}catch{setError(f.label+" must be valid JSON.");setBusy(false);return;}}
   else payload[f.key]=f.kind==="number"?Number(raw):raw;
  }
  const {data:{user}}=await sb.auth.getUser();if(["check_profiles","alert_policies","notification_channels","saved_dashboards"].includes(config.table))payload.created_by=user?.id;
  if(config.table==="device_tag_assignments")payload.assigned_by=user?.id;
  const query=editing?sb.from(config.table).update(payload).eq("id",editing):sb.from(config.table).insert(payload);
  const {error:writeError}=await query;if(writeError){setError(writeError.message);setBusy(false);return;}
  setNotice(editing?"Record updated.":"Record created.");setDraft({...defaults[active]});setEditing(null);await load();
 }
 async function remove(row:Record<string,any>){if(!sb||!confirm("Delete this master-data record? Related records may be detached or cascade according to the database relationships."))return;setBusy(true);const {error:deleteError}=await sb.from(config.table).delete().eq("id",row.id);if(deleteError)setError(deleteError.message);else setNotice("Record deleted.");await load();}
 const canWrite=role==="admin"||role==="operator";const canEdit=canWrite&&(!config.admin||role==="admin");
 return <main className="md-shell">
  <header className="md-header"><Link href="/" className="md-back"><ArrowLeft size={16}/> Operations</Link><div className="md-title"><Database size={22}/><div><h1>Master data</h1><p>Enterprise configuration registry · live Supabase records</p></div></div><button className="md-refresh" onClick={()=>void load()} disabled={busy}><RefreshCw size={15}/> Refresh</button></header>
  <section className="md-tabs" aria-label="Master data tables">{masters.map(m=><button key={m.key} className={active===m.key?"selected":""} onClick={()=>setActive(m.key)}>{m.title}<span>{rows[m.key]?.length??"—"}</span></button>)}</section>
  <section className="md-layout">
   <div className="md-panel md-editor"><div className="md-panel-head"><div><span className="md-kicker">DATA ENTRY</span><h2>{editing?"Edit":"Create"} {config.title.slice(0,-1)||config.title}</h2><p>{config.description}</p></div></div>
    {!canEdit&&role&&<div className="md-notice">Read-only for your role. {config.admin?"Only workspace admins can change this configuration.":"Operators or admins can edit this table."}</div>}
    <form onSubmit={save} className="md-form">{fields.map(f=><label key={f.key} className={f.kind==="textarea"?"wide":""}><span>{f.label}{f.required?" *":""}</span>
      {f.kind==="textarea"||f.kind==="json"?<textarea value={String(draft[f.key]??"")} onChange={e=>setDraft(p=>({...p,[f.key]:e.target.value}))} disabled={!canEdit||busy} spellCheck={f.kind!=="json"}/>:f.kind==="boolean"?<input type="checkbox" checked={Boolean(draft[f.key])} onChange={e=>setDraft(p=>({...p,[f.key]:e.target.checked}))} disabled={!canEdit||busy}/>:f.kind==="select"?<select value={String(draft[f.key]??"")} onChange={e=>setDraft(p=>({...p,[f.key]:e.target.value}))} disabled={!canEdit||busy}><option value="">Select…</option>{(f.options||[]).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:<input type={f.kind==="number"?"number":"text"} value={String(draft[f.key]??"")} min={f.min} max={f.max} required={f.required} onChange={e=>setDraft(p=>({...p,[f.key]:e.target.value}))} disabled={!canEdit||busy} placeholder={f.hint||""}/>}
      {f.hint&&<small>{f.hint}</small>}</label>)}
      <div className="md-form-actions">{editing&&<button type="button" className="md-secondary" onClick={()=>{setDraft({...defaults[active]});setEditing(null);}}>Cancel edit</button>}<button type="submit" disabled={!canEdit||busy}><Save size={15}/>{busy?"Saving…":editing?"Save changes":"Create record"}</button></div>
    </form>
    {error&&<div className="md-error">{error}</div>}{notice&&<div className="md-success">{notice}</div>}
   </div>
   <div className="md-panel md-records"><div className="md-panel-head md-records-head"><div><span className="md-kicker">MASTER TABLE</span><h2>{config.title}</h2><p>{visible.length} record(s) · database-backed</p></div><div className="md-search"><Search size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Filter records"/></div></div>
    <div className="md-table-wrap"><table><thead><tr><th>Record</th>{config.fields.slice(1,4).map(f=><th key={f.key}>{f.label}</th>)}<th>Actions</th></tr></thead><tbody>{visible.map(row=><tr key={row.id}><td><strong>{row.name||row.display_name||row.metric_key||row.user_id||row.id}</strong><small>{row.id}</small></td>{config.fields.slice(1,4).map(f=><td key={f.key}>{typeof row[f.key]==="boolean"?(row[f.key]?"Enabled":"Disabled"):String(row[f.key]??"—")}</td>)}<td><div className="md-actions"><button onClick={()=>edit(row)} disabled={!canEdit} aria-label="Edit record"><Pencil size={14}/></button><button onClick={()=>void remove(row)} disabled={!canEdit} aria-label="Delete record"><Trash2 size={14}/></button></div></td></tr>)}
    {!visible.length&&<tr><td colSpan={5} className="md-empty">{busy?"Loading records…":"No records in this table yet. Create the first real record using the form."}</td></tr>}</tbody></table></div>
   </div>
  </section>
  <footer className="md-footer">No seeded records · no browser-side secrets · role-based access enforced by Supabase RLS.</footer>
 </main>;
}
