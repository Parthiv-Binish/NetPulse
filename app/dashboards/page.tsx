"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Activity, ArrowLeft, RefreshCw, LayoutDashboard, AlertTriangle, CheckCircle2, CircleDashed } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getSupabase } from "@/lib/supabase";
import "./dashboards.css";

type Row = Record<string, any>;
const fmt=(value:unknown)=>value===null||value===undefined?"—":String(value);
export default function DashboardsPage(){
 const [dashboards,setDashboards]=useState<Row[]>([]),[active,setActive]=useState(""),[panels,setPanels]=useState<Row[]>([]);
 const [devices,setDevices]=useState<Row[]>([]),[incidents,setIncidents]=useState<Row[]>([]),[dependencies,setDependencies]=useState<Row[]>([]);
 const [metrics,setMetrics]=useState<Row[]>([]),[samples,setSamples]=useState<Row[]>([]),[checks,setChecks]=useState<Row[]>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[role,setRole]=useState("");
 const sb=getSupabase();
 const load=useCallback(async()=>{
  if(!sb){setError("Supabase is not configured. Dashboards require live database access.");return;}
  setBusy(true);setError("");
  const {data:{user}}=await sb.auth.getUser();
  if(!user){setError("Sign in to view workspace dashboards.");setBusy(false);return;}
  const {data:member}=await sb.from("organization_members").select("role").eq("user_id",user.id).maybeSingle();
  if(!member){setError("This account is not a workspace member. Open Master data to complete first-owner bootstrap if this is the oldest confirmed Auth account.");setBusy(false);return;}
  setRole(member.role);
  const [d,p,i,dep,metric,sample,ping]=await Promise.all([
   sb.from("saved_dashboards").select("*").order("is_default",{ascending:false}).order("name"),
   sb.from("devices").select("id,name,host,current_status,current_latency_ms,current_packet_loss,environment,criticality").order("name"),
   sb.from("incidents").select("id,device_id,title,severity,status,started_at,resolved_at").order("started_at",{ascending:false}).limit(100),
   sb.from("service_dependencies").select("id,service_device_id,dependency_device_id,dependency_type,description"),
   sb.from("metric_catalog").select("id,metric_key,display_name,unit,metric_type").eq("enabled",true),
   sb.from("metric_samples").select("metric_id,device_id,value,sampled_at").order("sampled_at",{ascending:false}).limit(1000),
   sb.from("ping_results").select("device_id,checked_at,latency_ms,success,packet_loss").gte("checked_at",new Date(Date.now()-86400000).toISOString()).order("checked_at",{ascending:false}).limit(1000)
  ]);
  const failed=[d,p,i,dep,metric,sample,ping].find(x=>x.error);
  if(failed){setError(failed.error!.message);setBusy(false);return;}
  setDashboards(d.data||[]);setDevices(p.data||[]);setIncidents(i.data||[]);setDependencies(dep.data||[]);setMetrics(metric.data||[]);setSamples(sample.data||[]);setChecks(ping.data||[]);
  const chosen=(d.data||[]).find(x=>x.is_default)||d.data?.[0];
  if(chosen)setActive(chosen.id);
  setBusy(false);
 },[sb]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{let alive=true;(async()=>{if(!sb||!active)return;const {data,error:e}=await sb.from("dashboard_panels").select("*").eq("dashboard_id",active).order("position");if(!alive)return;if(e)setError(e.message);else setPanels(data||[]);})();return()=>{alive=false};},[sb,active]);
 const current=useMemo(()=>dashboards.find(d=>d.id===active),[dashboards,active]);
 const activeIncidents=incidents.filter(i=>i.status!=="resolved");
 const avgLatency=checks.filter(c=>c.success&&c.latency_ms!==null).reduce((a,c)=>a+Number(c.latency_ms),0)/(checks.filter(c=>c.success&&c.latency_ms!==null).length||1);
 const deviceMap=useMemo(()=>new Map(devices.map(d=>[d.id,d])),[devices]);
 function panelData(panel:Row){
  const cfg=panel.query_config||{};
  if(panel.panel_type==="stat"){
   const key=cfg.value||"devices_total";
   const scopedChecks=checks.filter(c=>!cfg.device_id||c.device_id===cfg.device_id);
   const successful=scopedChecks.filter(c=>c.success);
   const scopedLatency=successful.filter(c=>c.latency_ms!==null);
   const value=key==="devices_total"?devices.length:key==="devices_up"?devices.filter(d=>d.current_status==="up").length:key==="active_incidents"?activeIncidents.length:key==="avg_latency_ms"?(scopedLatency.reduce((a,c)=>a+Number(c.latency_ms),0)/(scopedLatency.length||1)).toFixed(1):key==="devices_down"?devices.filter(d=>d.current_status==="down").length:key==="uptime_24h"?(scopedChecks.length?`${Math.round(successful.length/scopedChecks.length*100)}%`:"—"):"—";
   return <div className="db-stat"><strong>{value}</strong><span>{cfg.label||key.replaceAll("_"," ")}</span></div>;
  }
  if(panel.panel_type==="timeseries"){
   const metric=metrics.find(m=>m.metric_key===cfg.metric_key);
   const points=metric?samples.filter(x=>x.metric_id===metric.id&&(!cfg.device_id||x.device_id===cfg.device_id)).slice(0,120).reverse().map(x=>({time:new Date(x.sampled_at).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}),value:Number(x.value)})):checks.filter(x=>!cfg.device_id||x.device_id===cfg.device_id).slice(0,120).reverse().map(x=>({time:new Date(x.checked_at).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}),value:x.success?Number(x.latency_ms):null}));
   return points.length?<div className="db-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={points}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="time" minTickGap={28}/><YAxis/><Tooltip/><Line type="monotone" dataKey="value" dot={false} strokeWidth={2}/></LineChart></ResponsiveContainer></div>:<div className="db-empty">No matching metric samples or check history yet.</div>;
  }
  if(panel.panel_type==="status"){
   return <div className="db-list">{devices.map(d=><div key={d.id}><span className={d.current_status==="up"?"up":d.current_status==="down"?"down":"unknown"}/><strong>{d.name}</strong><small>{d.current_status||"unknown"}</small></div>)}</div>;
  }
  if(panel.panel_type==="incidents"){
   return <div className="db-list">{activeIncidents.map(i=><div key={i.id}><span className={i.severity==="critical"?"down":"unknown"}/><strong>{i.title}</strong><small>{deviceMap.get(i.device_id)?.name||i.status}</small></div>)}{!activeIncidents.length&&<div className="db-empty">No active incidents.</div>}</div>;
  }
  if(panel.panel_type==="topology"){
   return <div className="db-list">{dependencies.map(d=><div key={d.id}><span className="db-link-dot"/><strong>{deviceMap.get(d.service_device_id)?.name||d.service_device_id}</strong><small>{d.dependency_type.replaceAll("_"," ")} → {deviceMap.get(d.dependency_device_id)?.name||d.dependency_device_id}</small></div>)}{!dependencies.length&&<div className="db-empty">No service dependencies configured.</div>}</div>;
  }
  const source=cfg.source==="incidents"?incidents:devices;
  return <div className="db-table-wrap"><table><thead><tr>{(panel.query_config?.columns||["name","host","current_status"]).map((c:string)=><th key={c}>{c.replaceAll("_"," ")}</th>)}</tr></thead><tbody>{source.slice(0,50).map((r:Row)=><tr key={r.id}>{(cfg.columns||["name","host","current_status"]).map((c:string)=><td key={c}>{fmt(r[c])}</td>)}</tr>)}{!source.length&&<tr><td colSpan={3} className="db-empty">No records available.</td></tr>}</tbody></table></div>;
 }
 return <main className="db-shell">
  <header className="db-header"><Link href="/" className="db-back"><ArrowLeft size={16}/> Operations</Link><div className="db-title"><LayoutDashboard size={22}/><div><h1>Dashboards</h1><p>Persisted panels · live workspace data</p></div></div><button onClick={()=>void load()} disabled={busy}><RefreshCw size={15}/> Refresh</button></header>
  {error&&<div className="db-error"><AlertTriangle size={16}/>{error}</div>}
  <div className="db-toolbar"><div className="db-select-wrap"><label htmlFor="dashboard-select">Dashboard</label><select id="dashboard-select" value={active} onChange={e=>setActive(e.target.value)}><option value="">Choose dashboard</option>{dashboards.map(d=><option key={d.id} value={d.id}>{d.name}{d.is_default?" · Default":""}</option>)}</select></div><div className="db-counts"><span><CheckCircle2 size={14}/>{devices.length} devices</span><span><CircleDashed size={14}/>{activeIncidents.length} active incidents</span></div></div>
  {current&&<section className="db-heading"><div><span className="db-kicker">WORKSPACE DASHBOARD</span><h2>{current.name}</h2><p>{current.description||"Live operational overview."}</p></div><Link href="/master-data">Configure dashboards and panels</Link></section>}
  {!current&&!busy&&!error&&<div className="db-empty-large">No dashboards have been created. Create a dashboard and panels in Master data.</div>}
  <section className="db-grid">{panels.map(panel=><article className="db-panel" key={panel.id}><header><div><span>{panel.panel_type.toUpperCase()}</span><h3>{panel.title}</h3></div></header>{panelData(panel)}</article>)}</section>
  {current&&panels.length===0&&<div className="db-empty-large">This dashboard has no panels yet. Add panels in Master data to populate it with live records.</div>}
  <footer className="db-footer">Role: {role||"—"} · Data source: Supabase · No seeded or simulated metrics</footer>
 </main>;
}
