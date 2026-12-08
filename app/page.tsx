"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity, AlertTriangle, ArrowUpRight, Bell, Check, ChevronDown, ChevronRight,
  CircleHelp, Clock3, Download, ExternalLink, Filter, Gauge, Globe2, HardDrive, LayoutDashboard,
  MapPin, Menu, MoreHorizontal, Network, Plus, RefreshCw, Search, Settings2, ShieldCheck,
  Siren, X, Zap, Pencil, Server, Building2, CheckCircle2, RadioTower, History, Wrench
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { getSupabase } from "@/lib/supabase";
import type { Device, Incident, Location, Status, TargetType, PingPoint } from "@/lib/types";

type Page = "Overview" | "Devices" | "Locations" | "Agents" | "Incidents" | "Reports" | "Maintenance" | "Settings";
const nav: { label: Page; icon: typeof LayoutDashboard }[] = [
  { label: "Overview", icon: LayoutDashboard }, { label: "Devices", icon: Server }, { label: "Locations", icon: MapPin },
  { label: "Agents", icon: RadioTower }, { label: "Incidents", icon: Siren }, { label: "Reports", icon: Activity },
  { label: "Maintenance", icon: Wrench }, { label: "Settings", icon: Settings2 }
];
const statusLabel: Record<Status, string> = { up: "Online", down: "Down", unknown: "Unknown", maintenance: "Maintenance" };
const fmtTime = (value: string | null) => value ? new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "Never";
const duration = (value: string) => { const m = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000)); return m < 60 ? `${m}m ago` : `${Math.floor(m/60)}h ${m%60}m ago`; };
const elapsed = (start: string, end?: string | null) => { const mins = Math.max(0, Math.floor(((end ? new Date(end).getTime() : Date.now()) - new Date(start).getTime()) / 60000)); return mins < 60 ? mins + "m" : Math.floor(mins/60) + "h " + (mins%60) + "m"; };
function buildUptimeMap(rows: { device_id: string; success: boolean }[] | null) { const map = new Map<string, { total: number; success: number }>(); for (const row of rows || []) { const item = map.get(row.device_id) || { total: 0, success: 0 }; item.total += 1; if (row.success) item.success += 1; map.set(row.device_id, item); } return map; }

function StatusPill({ status }: { status: Status }) {
  const cls = status === "up" ? "status-up" : status === "down" ? "status-down" : status === "maintenance" ? "status-maintenance" : "status-unknown";
  const Icon = status === "up" ? CheckCircle2 : status === "down" ? AlertTriangle : status === "maintenance" ? Wrench : CircleHelp;
  return <span className={`status-pill ${cls}`}><Icon size={12}/>{statusLabel[status]}</span>;
}

function StatCard({ title, value, detail, icon: Icon, tone = "mint" }: { title: string; value: string; detail: string; icon: typeof Activity; tone?: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{title}</span><span className={`stat-icon ${tone}`}><Icon size={17}/></span></div><div className="stat-value">{value}</div><div className="stat-detail">{detail}</div></div>;
}

export default function Home() {
  const [page, setPage] = useState<Page>("Overview");
  const [devices, setDevices] = useState<Device[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [historyPoints, setHistoryPoints] = useState<PingPoint[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [deviceGroups, setDeviceGroups] = useState<any[]>([]);
  const [checkProfiles, setCheckProfiles] = useState<any[]>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [targetFilter, setTargetFilter] = useState("all");
  const [selectedLocation, setSelectedLocation] = useState("all");
  const [showAdd, setShowAdd] = useState(false);
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [showLocation, setShowLocation] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [newDevice, setNewDevice] = useState({ name: "", host: "", target_type: "public" as TargetType, check_type: "ping" as "ping" | "http" | "tcp" | "dns", location_id: "", category: "", interval_seconds: 60, group_id: "", check_profile_id: "", environment: "production", criticality: "medium", owner_team: "", description: "" });
  const [newLocation, setNewLocation] = useState({ name: "", type: "other", parent_id: "" });
  const [historyDevice, setHistoryDevice] = useState<Device | null>(null);
  const [orgSettings, setOrgSettings] = useState({ id: "", name: "My Organization", timezone: "UTC", default_interval_seconds: 60, ping_attempts: 3, ping_timeout_seconds: 2, history_retention_days: 30 });
  const [maintenanceRows, setMaintenanceRows] = useState<any[]>([]);
  const [newMaintenance, setNewMaintenance] = useState({ name: "", starts_at: "", ends_at: "", device_id: "", location_id: "" });
  const [maintenanceBusy, setMaintenanceBusy] = useState(false);


  useEffect(() => {
    const sb = getSupabase();
    if (!sb) { setAuthReady(true); return; }
    setIsDemo(false);
    let alive = true;
    let refreshTimer: ReturnType<typeof setInterval> | undefined;
    (async () => {
      const { data: { session } } = await sb.auth.getSession();
      if (!alive) return;
      setAuthReady(true);
      setUserEmail(session?.user.email || "");
      if (!session) return;
      const { data: locs, error: le } = await sb.from("locations").select("id,name,location_type,parent_id,description").order("name");
      const [{ data: settingRows }, { data: windows }, { data: groupRows }, { data: profileRows }] = await Promise.all([
        sb.from("organization_settings").select("id,name,timezone,default_interval_seconds,ping_attempts,ping_timeout_seconds,history_retention_days").order("created_at").limit(1),
        sb.from("maintenance_windows").select("id,name,starts_at,ends_at,device_id,location_id").order("starts_at", { ascending: true })
      ]);
      if (alive && settingRows?.[0]) { setOrgSettings(settingRows[0]); setNewDevice(prev => ({ ...prev, interval_seconds: settingRows[0].default_interval_seconds })); }
      if (alive && windows) setMaintenanceRows(windows);
      if (alive && groupRows) setDeviceGroups(groupRows);
      if (alive && profileRows) setCheckProfiles(profileRows);

      if (alive && !le && locs) { const mapped = locs.map((l: any) => ({ id: l.id, name: l.name, type: l.location_type, parent_id: l.parent_id, description: l.description })); setLocations(mapped); setNewDevice(prev => ({ ...prev, location_id: mapped.some((l: Location) => l.id === prev.location_id) ? prev.location_id : (mapped[0]?.id || "") })); setNewLocation(prev => ({ ...prev, parent_id: mapped.some((l: Location) => l.id === prev.parent_id) ? prev.parent_id : (mapped[0]?.id || "") })); }
      const { data, error } = await sb.from("devices").select("id,name,host,target_type,check_type,location_id,enabled,interval_seconds,category,agent_id,group_id,check_profile_id,environment,criticality,owner_team,description,current_status,current_latency_ms,current_packet_loss,last_checked_at").order("name");
      const { data: uptimeRows, error: uptimeError } = await sb.from("ping_results").select("device_id,success").gte("checked_at", new Date(Date.now() - 86400000).toISOString()).limit(10000);
      const uptime = buildUptimeMap(uptimeRows);
      if (alive && !error && data) setDevices(data.map((d: any) => { const u=uptime.get(d.id); return { id: d.id, name: d.name, host: d.host, target_type: d.target_type, check_type: d.check_type || "ping", location_id: d.location_id, enabled: d.enabled, interval_seconds: d.interval_seconds, category: d.category || "Other", agent_id: d.agent_id, group_id:d.group_id || "", check_profile_id:d.check_profile_id || "", environment:d.environment || "production", criticality:d.criticality || "medium", owner_team:d.owner_team || "", description:d.description || "", status: d.enabled ? (d.current_status || "unknown") : "maintenance", latency_ms: d.current_latency_ms, packet_loss: d.current_packet_loss ?? 100, last_checked_at: d.last_checked_at, uptime_24h: u ? 100 * u.success / u.total : null }; }));
      const { data: trendRows, error: trendError } = await sb.from("ping_results").select("checked_at,latency_ms,packet_loss,success").order("checked_at", { ascending: false }).limit(24);
      if (alive && !trendError && trendRows) setHistoryPoints(trendRows.slice().reverse().map((r: any) => ({ time: new Date(r.checked_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}), latency: r.success ? Number(r.latency_ms) : null, loss: r.packet_loss })));
      const { data: incidentRows, error: incidentError } = await sb.from("incidents").select("id,device_id,title,severity,status,started_at,resolved_at,acknowledged_at,acknowledged_by").order("started_at", { ascending: false }).limit(50);
      if (alive && !incidentError && incidentRows) setIncidents(incidentRows as Incident[]);
      const { data: agentRows, error: agentError } = await sb.from("monitoring_agents").select("id,name,location_id,status,last_seen_at,version,hostname,platform,cpu_percent,memory_percent,disk_percent,network_sent_bytes,network_recv_bytes,health_updated_at").order("name");
      if (alive && !agentError && agentRows) setAgents(agentRows);
      if (alive && (le || error || uptimeError || trendError || incidentError || agentError)) setToast("Connected to Supabase, but some monitoring data could not be loaded. Check schema and RLS.");
      refreshTimer = setInterval(async () => {
        const [deviceRefresh, incidentRefresh, trendRefresh, agentRefresh, uptimeRefresh] = await Promise.all([
          sb.from("devices").select("id,name,host,target_type,check_type,location_id,enabled,interval_seconds,category,agent_id,group_id,check_profile_id,environment,criticality,owner_team,description,current_status,current_latency_ms,current_packet_loss,last_checked_at").order("name"),
          sb.from("incidents").select("id,device_id,title,severity,status,started_at,resolved_at,acknowledged_at,acknowledged_by").order("started_at", { ascending: false }).limit(50),
          sb.from("ping_results").select("checked_at,latency_ms,packet_loss,success").order("checked_at", { ascending: false }).limit(24),
          sb.from("monitoring_agents").select("id,name,location_id,status,last_seen_at,version,hostname,platform,cpu_percent,memory_percent,disk_percent,network_sent_bytes,network_recv_bytes,health_updated_at").order("name"),
          sb.from("ping_results").select("device_id,success").gte("checked_at", new Date(Date.now() - 86400000).toISOString()).limit(10000)
        ]);
        if (!alive) return;
        if (!deviceRefresh.error && deviceRefresh.data) { const uptime=buildUptimeMap(uptimeRefresh.data); setDevices(deviceRefresh.data.map((d: any) => { const u=uptime.get(d.id); return { id: d.id, name: d.name, host: d.host, target_type: d.target_type, check_type: d.check_type || "ping", location_id: d.location_id, enabled: d.enabled, interval_seconds: d.interval_seconds, category: d.category || "Other", agent_id: d.agent_id, status: d.enabled ? (d.current_status || "unknown") : "maintenance", latency_ms: d.current_latency_ms, packet_loss: d.current_packet_loss ?? 100, last_checked_at: d.last_checked_at, uptime_24h: u ? 100 * u.success / u.total : null }; })); }
        if (!incidentRefresh.error && incidentRefresh.data) setIncidents(incidentRefresh.data as Incident[]);
        if (!trendRefresh.error && trendRefresh.data) setHistoryPoints(trendRefresh.data.slice().reverse().map((r: any) => ({ time: new Date(r.checked_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}), latency: r.success ? Number(r.latency_ms) : null, loss: r.packet_loss })));
        if (!agentRefresh.error && agentRefresh.data) setAgents(agentRefresh.data);
      }, 15000);
    })();
    return () => { alive = false; if (refreshTimer) clearInterval(refreshTimer); };
  }, []);

  const counts = useMemo(() => ({
    total: devices.length,
    up: devices.filter(d => d.enabled && d.status === "up").length,
    down: devices.filter(d => d.enabled && d.status === "down").length,
    unknown: devices.filter(d => d.enabled && d.status === "unknown").length,
    maintenance: devices.filter(d => !d.enabled || d.status === "maintenance").length
  }), [devices]);
  const availability = counts.total ? Math.round((counts.up / Math.max(1, counts.up + counts.down)) * 1000) / 10 : 0;
  const filteredDevices = useMemo(() => devices.filter(d => {
    const location = locations.find(l => l.id === d.location_id)?.name || "";
    const q = query.toLowerCase();
    return (!q || [d.name, d.host, d.category, location].some(v => v.toLowerCase().includes(q)))
      && (filter === "all" || d.status === filter)
      && (targetFilter === "all" || d.target_type === targetFilter)
      && (selectedLocation === "all" || d.location_id === selectedLocation);
  }), [devices, locations, query, filter, targetFilter, selectedLocation]);
  const downDevices = devices.filter(d => d.status === "down");
  const locationLabel = (id: string) => locations.find(l => l.id === id)?.name || "Unassigned";

  async function addDevice(e: React.FormEvent) {
    e.preventDefault();
    const host = newDevice.host.trim();
    if (!newDevice.name.trim() || !host) { setToast("Device name and target are required."); return; }
    setLoading(true);
    const sb = getSupabase();
    if (!sb) { setLoading(false); setToast("Supabase is not configured. Device changes are disabled until the backend is connected."); return; }
    if (sb) {
      const { data: { user }, error: authError } = await sb.auth.getUser();
      if (authError || !user) { setToast("Your session has expired. Sign in again before adding a device."); setLoading(false); return; }
      const { data: membership, error: membershipError } = await sb.from("organization_members").select("role").eq("user_id", user.id).maybeSingle();
      if (membershipError || !membership || !["admin", "operator"].includes(membership.role)) {
        setToast(`Device creation is restricted to workspace admins/operators. Signed in as ${user.email || "an unverified account"}; this account is not provisioned in NetPulse. Sign in with the workspace admin account or ask an admin to add this user.`);
        setLoading(false); return;
      }
      const payload = { name: newDevice.name.trim(), host, target_type: newDevice.target_type, check_type: newDevice.check_type, location_id: newDevice.location_id || null, category: newDevice.category || "Other", interval_seconds: newDevice.interval_seconds, group_id:newDevice.group_id || null, check_profile_id:newDevice.check_profile_id || null, environment:newDevice.environment, criticality:newDevice.criticality, owner_team:newDevice.owner_team.trim() || null, description:newDevice.description.trim() || null };
      const query = editingDeviceId ? sb.from("devices").update(payload).eq("id", editingDeviceId) : sb.from("devices").insert({ ...payload, enabled: true });
      const { data, error } = await query.select("id,name,host,target_type,check_type,location_id,enabled,interval_seconds,category,agent_id,group_id,check_profile_id,environment,criticality,owner_team,description,current_status,current_latency_ms,current_packet_loss,last_checked_at").single();
      if (error) {
        const message = error.code === "42501" || /row-level security/i.test(error.message)
          ? "Supabase blocked this insert under row-level security. Confirm you are signed in with the NetPulse workspace admin/operator account, then refresh. Your device was not created."
          : error.message;
        setToast(message); setLoading(false); return;
      }
      if (data) {
        const mapped: Device = { id: data.id, name: data.name, host: data.host, target_type: data.target_type, check_type: data.check_type || newDevice.check_type, location_id: data.location_id, enabled: data.enabled, interval_seconds: data.interval_seconds, category: data.category || "Other", agent_id: data.agent_id, group_id:data.group_id || "", check_profile_id:data.check_profile_id || "", environment:data.environment || "production", criticality:data.criticality || "medium", owner_team:data.owner_team || "", description:data.description || "", status: data.current_status || "unknown", latency_ms: data.current_latency_ms, packet_loss: data.current_packet_loss ?? 100, last_checked_at: data.last_checked_at };
        setDevices(prev => editingDeviceId ? prev.map(d => d.id === editingDeviceId ? mapped : d) : [...prev, mapped]);
      }
    } else {
      setDevices(prev => [...prev, { ...newDevice, id: `demo-${Date.now()}`, name: newDevice.name.trim(), host, enabled: true, status: "unknown", latency_ms: null, packet_loss: 100, last_checked_at: null }]);
    }
    setNewDevice({ name: "", host: "", target_type: "public", check_type: "ping", location_id: locations[0]?.id || "", category: "", interval_seconds: orgSettings.default_interval_seconds, group_id: "", check_profile_id: "", environment: "production", criticality: "medium", owner_team: "", description: "" });
    setShowAdd(false); setLoading(false); setToast(sb ? (editingDeviceId ? "Device updated." : "Device saved. Waiting for its first check.") : "Demo device added locally; connect Supabase to persist it."); setEditingDeviceId(null);
  }

  function editDevice(device: Device) {
    setEditingDeviceId(device.id);
    setNewDevice({ name: device.name, host: device.host, target_type: device.target_type, check_type: device.check_type, location_id: device.location_id || "", category: device.category || "", interval_seconds: device.interval_seconds, group_id:(device as any).group_id || "", check_profile_id:(device as any).check_profile_id || "", environment:(device as any).environment || "production", criticality:(device as any).criticality || "medium", owner_team:(device as any).owner_team || "", description:(device as any).description || "" });
    setShowAdd(true);
  }

  async function addLocation(e: React.FormEvent) {
    e.preventDefault();
    if (!newLocation.name.trim()) return;
    const sb = getSupabase();
    if (!sb) { setToast("Supabase is not configured. Location changes are disabled until the backend is connected."); return; }
    if (sb) {
      const { data, error } = await sb.from("locations").insert({ name: newLocation.name.trim(), location_type: newLocation.type, parent_id: newLocation.parent_id || null }).select("id,name,location_type,parent_id").single();
      if (error) { setToast(error.message); return; }
      if (data) setLocations(prev => [...prev, { id: data.id, name: data.name, type: data.location_type, parent_id: data.parent_id }]);
    } else {
      setLocations(prev => [...prev, { id: `loc-${Date.now()}`, name: newLocation.name.trim(), type: newLocation.type, parent_id: newLocation.parent_id || null }]);
    }
    setShowLocation(false); setNewLocation({ name: "", type: "other", parent_id: "" });
    setToast(sb ? "Location created." : "Demo location created locally; connect Supabase to persist it.");
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb || !orgSettings.id) { setToast("Workspace settings are unavailable. Ensure the initial organization settings row exists and your account is an admin."); return; }
    const { error } = await sb.from("organization_settings").update({
      name: orgSettings.name.trim(), timezone: orgSettings.timezone,
      default_interval_seconds: Number(orgSettings.default_interval_seconds),
      ping_attempts: Number(orgSettings.ping_attempts),
      ping_timeout_seconds: Number(orgSettings.ping_timeout_seconds),
      history_retention_days: Number(orgSettings.history_retention_days)
    }).eq("id", orgSettings.id);
    if (error) { setToast("Could not save settings: " + error.message); return; }
    setToast("Workspace settings saved.");
  }

  async function addMaintenance(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) { setToast("Maintenance scheduling requires Supabase."); return; }
    if (!newMaintenance.device_id && !newMaintenance.location_id) { setToast("Choose a device or location for this maintenance window."); return; }
    const starts = new Date(newMaintenance.starts_at), ends = new Date(newMaintenance.ends_at);
    if (!newMaintenance.name.trim() || !newMaintenance.starts_at || !newMaintenance.ends_at || !Number.isFinite(starts.getTime()) || !Number.isFinite(ends.getTime()) || ends <= starts) { setToast("Enter a name and a valid end time after the start time."); return; }
    setMaintenanceBusy(true);
    const { data, error } = await sb.from("maintenance_windows").insert({
      name: newMaintenance.name.trim(), starts_at: starts.toISOString(), ends_at: ends.toISOString(),
      device_id: newMaintenance.device_id || null, location_id: newMaintenance.location_id || null
    }).select("id,name,starts_at,ends_at,device_id,location_id").single();
    setMaintenanceBusy(false);
    if (error) { setToast("Could not schedule maintenance: " + error.message); return; }
    if (data) setMaintenanceRows(prev => [...prev, data].sort((a,b) => a.starts_at.localeCompare(b.starts_at)));
    setNewMaintenance({ name: "", starts_at: "", ends_at: "", device_id: "", location_id: "" });
    setToast("Maintenance window scheduled. Incident creation will be suppressed for its scope.");
  }

  async function deleteMaintenance(id: string) {
    const sb = getSupabase();
    if (!sb) return;
    const { error } = await sb.from("maintenance_windows").delete().eq("id", id);
    if (error) { setToast("Could not delete maintenance window: " + error.message); return; }
    setMaintenanceRows(prev => prev.filter(row => row.id !== id));
    setToast("Maintenance window removed.");
  }

  async function openHistory(device: Device) {
    setHistoryDevice(device);
    setHistoryPoints([]);
    const sb = getSupabase();
    if (!sb) return;
    const { data, error } = await sb.from("ping_results").select("checked_at,latency_ms,packet_loss,success").eq("device_id", device.id).order("checked_at", { ascending: false }).limit(24);
    if (!error && data) setHistoryPoints(data.slice().reverse().map((r: any) => ({ time: new Date(r.checked_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}), latency: r.success ? Number(r.latency_ms) : null, loss: r.packet_loss })));
    else if (error) setToast("Could not load ping history: " + error.message);
  }

  async function pingNow(device: Device) {
    setToast(`Check requested for ${device.name}. The worker or assigned LAN agent will process it shortly.`);
    const sb = getSupabase();
    if (!sb) return;
    const { error } = await sb.from("ping_jobs").insert({ device_id: device.id, requested_by: "dashboard", status: "queued" });
    if (error) setToast("Could not queue manual check: " + error.message);
  }

  async function acknowledgeIncident(incident: Incident) {
    const sb = getSupabase();
    if (!sb) { setToast("Incident acknowledgement requires a configured database."); return; }
    const { data: { user }, error: userError } = await sb.auth.getUser();
    if (userError || !user) { setToast("Your session expired. Sign in again to acknowledge incidents."); return; }
    const acknowledgedAt = new Date().toISOString();
    const { error } = await sb.from("incidents").update({
      status: "acknowledged", acknowledged_at: acknowledgedAt, acknowledged_by: user.id
    }).eq("id", incident.id).eq("status", "open");
    if (error) { setToast("Could not acknowledge incident: " + error.message); return; }
    setIncidents(prev => prev.map(item => item.id === incident.id ? { ...item, status: "acknowledged" } : item));
    setToast("Incident acknowledged.");
  }

  async function toggleDevice(device: Device) {
    const enabled = !device.enabled;
    const sb = getSupabase();
    if (sb) {
      const { error } = await sb.from("devices").update({ enabled }).eq("id", device.id);
      if (error) { setToast(error.message); return; }
    }
    setDevices(prev => prev.map(d => d.id === device.id ? { ...d, enabled, status: enabled ? "unknown" : "maintenance" } : d));
    setToast(enabled ? "Monitoring enabled." : "Monitoring paused.");
  }

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) return;
    setAuthBusy(true);
    const { data, error } = await sb.auth.signInWithPassword({ email: loginEmail, password: loginPassword });
    setAuthBusy(false);
    if (error) { setToast(error.message); return; }
    setUserEmail(data.user?.email || loginEmail);
    setToast("Signed in successfully.");
    window.location.reload();
  }

  async function signUp(e: React.FormEvent) {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb) { setToast("Supabase is not configured."); return; }
    setAuthBusy(true);
    const { data, error } = await sb.auth.signUp({
      email: loginEmail.trim(),
      password: loginPassword,
      
    });
    setAuthBusy(false);
    if (error) { setToast(error.message); return; }
    if (data.session) {
      setToast("Account created and signed in.");
      window.location.reload();
      return;
    }
    setToast("Account created, but email confirmation is still enabled in Supabase. Turn off Authentication → Sign In / Providers → Email → Confirm email, then try signing in.");
  }

  async function signOut() {
    const sb = getSupabase();
    if (sb) await sb.auth.signOut();
    setUserEmail("");
    setToast("Signed out.");
  }

  async function exportAvailabilityCsv() {
    const sb = getSupabase();
    if (!sb) { setToast("Availability export requires a connected database."); return; }
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await sb.from("ping_results")
      .select("checked_at,device_id,success,latency_ms,packet_loss,error")
      .gte("checked_at", since)
      .order("checked_at", { ascending: true });
    if (error) { setToast("Could not export availability report: " + error.message); return; }
    const byId = new Map(devices.map(d => [d.id, d]));
    const rows = [["Checked at","Device","Target","Protocol","Success","Latency ms","Packet loss %","Error"],
      ...(data || []).map((r: any) => {
        const d = byId.get(r.device_id);
        return [r.checked_at, d?.name || r.device_id, d?.host || "", d?.check_type || "ping", r.success ? "yes" : "no", r.latency_ms ?? "", r.packet_loss ?? "", r.error || ""];
      })];
    const csv = rows.map(row => row.map(v => `"${String(v).replaceAll('"','""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a"); a.href = url; a.download = "netpulse-availability-24h.csv"; a.click(); URL.revokeObjectURL(url);
    setToast(`Exported ${Math.max(0, rows.length - 1)} check results from the last 24 hours.`);
  }

  function exportCsv() {
    const rows = [["Name","Host","Type","Location","Status","Latency ms","Packet loss %","Last checked"], ...filteredDevices.map(d => [d.name,d.host,d.target_type,locationLabel(d.location_id),d.status,d.latency_ms ?? "",d.packet_loss, d.last_checked_at || ""])];
    const csv = rows.map(row => row.map(v => `"${String(v).replaceAll('"','""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a"); a.href = url; a.download = "netpulse-devices.csv"; a.click(); URL.revokeObjectURL(url);
  }

  const navPage = (p: Page) => { setPage(p); setSidebarOpen(false); };
  const title = page === "Overview" ? "Network overview" : page === "Agents" ? "Monitoring agents" : page;
  const subtitle = page === "Overview" ? "Your infrastructure, at a glance." : page === "Devices" ? "Manage targets and inspect their reachability." : page === "Locations" ? "Organize devices in any hierarchy." : "Monitor health, trends, and operational activity.";

  if (!isDemo && !authReady) return <div className="auth-screen"><div className="auth-card"><div className="brand-mark"><Activity size={20}/></div><h1>Connecting to NetPulse</h1><p>Checking your secure session…</p></div></div>;
  if (!isDemo && authReady && !userEmail) return <div className="auth-screen"><form className="auth-card" onSubmit={authMode === "signin" ? signIn : signUp}><div className="brand-mark"><Activity size={20}/></div><div className="eyebrow"><span className="eyebrow-line"/>NETWORK OPERATIONS</div><h1>{authMode === "signin" ? "Welcome back" : "Create your account"}</h1><p>{authMode === "signin" ? "Sign in to access your organization’s monitoring workspace." : "Create an account and sign in to your monitoring workspace."}</p><label>Email address<input type="email" autoComplete="username" required value={loginEmail} onChange={e=>setLoginEmail(e.target.value)} placeholder="you@organization.com"/></label><label>Password<input type="password" autoComplete={authMode === "signin" ? "current-password" : "new-password"} minLength={8} required value={loginPassword} onChange={e=>setLoginPassword(e.target.value)} placeholder={authMode === "signin" ? "Your password" : "At least 8 characters"}/></label><button className="button button-primary auth-submit" type="submit" disabled={authBusy}>{authBusy ? (authMode === "signin" ? "Signing in…" : "Creating account…") : (authMode === "signin" ? "Sign in securely" : "Create account")}</button><button className="button button-secondary auth-submit" type="button" onClick={() => setAuthMode(authMode === "signin" ? "signup" : "signin")}>{authMode === "signin" ? "New here? Create an account" : "Already registered? Sign in"}</button><div className="auth-reset-link">{authMode === "signin" && <a href="/reset-password">Forgot your password?</a>}</div><span className="muted tiny">Access is controlled by your NetPulse Supabase project membership. New accounts must be granted workspace access.</span></form>{toast&&<div className="toast"><AlertTriangle size={16}/><span>{toast}</span><button onClick={()=>setToast("")} aria-label="Dismiss"><X size={14}/></button></div>}</div>;
  return <div className="app-shell">
    <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark"><Activity size={20}/></div><div><strong>netpulse</strong><span>NETWORK OPERATIONS</span></div></div>
      <div className="workspace"><div className="workspace-icon"><Building2 size={17}/></div><div className="workspace-text"><strong>Workspace not configured</strong><span>Single workspace</span></div><ChevronDown size={15} className="muted"/></div>
      <div className="nav-label">WORKSPACE</div>
      <nav>{nav.map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${page === label ? "active" : ""}`} onClick={() => navPage(label)}><Icon size={17}/><span>{label}</span>{label === "Incidents" && incidents.filter(i=>i.status==="open").length > 0 && <em>{incidents.filter(i=>i.status==="open").length}</em>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="system-card"><span className="pulse-dot"/><div><strong>Monitoring system</strong><span>{isDemo ? "Demo environment" : "Supabase connected"}</span></div></div><button className="profile" onClick={signOut}><div className="avatar">NP</div><div><strong>{userEmail || "Network Admin"}</strong><span>{isDemo ? "Demo administrator" : "Sign out"}</span></div><MoreHorizontal size={18} className="muted"/></button></div>
    </aside>
    {sidebarOpen && <button className="mobile-scrim" onClick={() => setSidebarOpen(false)} aria-label="Close navigation"/>}
    <main className="main">
      <header className="topbar"><button className="mobile-menu icon-button" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label="Toggle menu"><Menu size={20}/></button><div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14}/><strong>{page}</strong></div><div className="top-actions"><div className="system-live"><span className="pulse-dot"/><span>{isDemo ? "Demo data" : "Connected"}</span></div><button className="icon-button" onClick={() => setToast("Notifications are available when alert delivery is configured.")} aria-label="Notifications"><Bell size={18}/><i/></button><div className="avatar avatar-small">NP</div></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/>NETWORK INTELLIGENCE</div><h1>{title}</h1><p>{subtitle}</p></div><div className="heading-actions"><button className="button button-secondary" onClick={exportCsv}><Download size={16}/> Export</button><button className="button button-primary" onClick={() => { if (page === "Locations") setShowLocation(true); else { setEditingDeviceId(null); setNewDevice({ name: "", host: "", target_type: "public", check_type: "ping", location_id: locations[0]?.id || "", category: "", interval_seconds: orgSettings.default_interval_seconds }); setShowAdd(true); } }}><Plus size={17}/>{page === "Locations" ? "Add location" : "Add device"}</button></div></div>
        {isDemo && <div className="demo-banner"><div><Zap size={16}/><span><strong>Setup mode</strong> — no sample inventory is loaded. Connect Supabase and add your own locations and devices.</span></div><button onClick={() => setToast("Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, then apply the SQL migration.")}>Setup guide <ExternalLink size={13}/></button></div>}

        {page === "Overview" && <>
          <div className="stats-grid">
            <StatCard title="Monitored devices" value={String(counts.total).padStart(2,"0")} detail={`${counts.maintenance} paused or in maintenance`} icon={Network}/>
            <StatCard title="Online devices" value={String(counts.up).padStart(2,"0")} detail={counts.total ? `${Math.round(counts.up/counts.total*100)}% of inventory` : "No devices yet"} icon={CheckCircle2}/>
            <StatCard title="Active incidents" value={String(incidents.filter(i => i.status !== "resolved").length).padStart(2,"0")} detail={incidents.some(i => i.status === "open") ? "Unacknowledged incidents" : "No unacknowledged incidents"} icon={Siren} tone="red"/>
            <StatCard title="Availability" value={counts.up + counts.down ? `${availability.toFixed(1)}%` : "—"} detail={counts.up + counts.down ? "Current-state snapshot, not an SLA" : "Waiting for first successful checks"} icon={Gauge} tone="blue"/>
          </div>
          <div className="overview-grid">
            <section className="panel latency-panel"><div className="panel-header"><div><h2>Network response</h2><p>Persisted ping results over the selected period</p></div><button className="range-select" onClick={() => setToast("The response-time chart uses locally bundled Recharts; no chart CDN is required for offline dashboard rendering.")}>Last 24 hours <ChevronDown size={14}/></button></div><div className="chart-legend"><span><i className="legend-dot mint-dot"/>Latency (ms)</span><span className="muted">ICMP · persisted results</span></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={historyPoints} margin={{ top: 8, right: 6, left: -24, bottom: 0 }}><defs><linearGradient id="latencyFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#62e0ad" stopOpacity={0.24}/><stop offset="100%" stopColor="#62e0ad" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#243043" strokeDasharray="3 5" vertical={false}/><XAxis dataKey="time" tick={{ fill: "#7f8ba0", fontSize: 11 }} axisLine={false} tickLine={false} interval={3}/><Tooltip contentStyle={{ background: "#111925", border: "1px solid #2b374a", borderRadius: 10, color: "#edf2f8" }} formatter={(v) => [v == null ? "No reply" : `${v} ms`, "Latency"]}/><Area type="monotone" dataKey="latency" stroke="#69e2b1" strokeWidth={2} fill="url(#latencyFill)" connectNulls={false} dot={false}/></AreaChart></ResponsiveContainer></div><div className="chart-footer"><span><span className="pulse-dot"/>{devices.some(d => d.enabled) ? "Checks configured" : "No checks configured"}</span><span>{historyPoints.length ? "Based on stored results" : "No ping history yet"}</span></div></section>
            <section className="panel health-panel"><div className="panel-header"><div><h2>Fleet health</h2><p>Current device state</p></div><button className="icon-button small" onClick={() => window.location.reload()} aria-label="Refresh monitoring data" title="Reload current monitoring data"><RefreshCw size={15}/></button></div><div className="health-ring-row"><div className="health-ring" style={{ "--ring": `${counts.total ? counts.up/counts.total*100 : 0}%` } as React.CSSProperties}><div><strong>{counts.total ? Math.round(counts.up/counts.total*100) : 0}<small>%</small></strong><span>online</span></div></div><div className="health-legend"><div><i className="legend-dot mint-dot"/><span>Online</span><strong>{counts.up}</strong></div><div><i className="legend-dot red-dot"/><span>Down</span><strong>{counts.down}</strong></div><div><i className="legend-dot gray-dot"/><span>Unknown</span><strong>{counts.unknown}</strong></div><div><i className="legend-dot blue-dot"/><span>Paused</span><strong>{counts.maintenance}</strong></div></div></div><div className="health-note"><ShieldCheck size={15}/><span>ICMP reachability only — not application health.</span></div></section>
          </div>
          <section className="panel table-panel"><div className="panel-header table-panel-heading"><div><h2>Devices needing attention</h2><p>Unreachable or awaiting a first check</p></div><button className="text-button" onClick={() => navPage("Devices")}>View all devices <ArrowUpRight size={14}/></button></div><DeviceTable devices={devices.filter(d => d.status === "down" || d.status === "unknown").slice(0,5)} locations={locations} onPing={pingNow} onHistory={openHistory} onToggle={toggleDevice} onEdit={editDevice} empty="No devices need attention right now."/></section>
          <div className="bottom-grid"><section className="panel location-panel"><div className="panel-header"><div><h2>Locations</h2><p>Infrastructure by area</p></div><button className="text-button" onClick={() => navPage("Locations")}>Manage <ArrowUpRight size={14}/></button></div><div className="location-list">{locations.filter(l=>!l.parent_id).map(root => <LocationBranch key={root.id} location={root} locations={locations} devices={devices} onSelect={(id) => {setSelectedLocation(id);navPage("Devices");}}/>)}</div></section><section className="panel incidents-panel"><div className="panel-header"><div><h2>Recent incidents</h2><p>Latest status changes</p></div><button className="text-button" onClick={() => navPage("Incidents")}>All incidents <ArrowUpRight size={14}/></button></div><div className="incident-list">{incidents.map(inc => {const device=devices.find(d=>d.id===inc.device_id);return <div className="incident-row" key={inc.id}><span className={`incident-icon ${inc.severity}`}><AlertTriangle size={15}/></span><div className="incident-copy"><strong>{device?.name || inc.title}</strong><span>{inc.title}</span><small>{duration(inc.started_at)} · Duration {elapsed(inc.started_at, inc.resolved_at)}</small></div><span className={`incident-state ${inc.status}`}>{inc.status}</span></div>;})}</div></section></div>
        </>}

        {page === "Devices" && <section className="panel full-table"><div className="filters"><div className="search-box"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search devices, IPs, locations…"/></div><select value={filter} onChange={e=>setFilter(e.target.value)} aria-label="Filter by status"><option value="all">All statuses</option><option value="up">Online</option><option value="down">Down</option><option value="unknown">Unknown</option><option value="maintenance">Maintenance</option></select><select value={targetFilter} onChange={e=>setTargetFilter(e.target.value)} aria-label="Filter by target type"><option value="all">All networks</option><option value="public">Public</option><option value="private">Private</option></select><select value={selectedLocation} onChange={e=>setSelectedLocation(e.target.value)} aria-label="Filter by location"><option value="all">All locations</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select><button className="icon-button filter-button" onClick={()=>{setQuery("");setFilter("all");setTargetFilter("all");setSelectedLocation("all");}} aria-label="Clear filters"><Filter size={16}/></button></div><DeviceTable devices={filteredDevices} locations={locations} onPing={pingNow} onHistory={openHistory} onToggle={toggleDevice} onEdit={editDevice} empty="No devices match your filters."/></section>}

        {page === "Locations" && <div className="locations-page"><section className="panel location-tree-panel"><div className="panel-header"><div><h2>Location hierarchy</h2><p>Build any depth of site and room structure</p></div><button className="button button-secondary" onClick={()=>setShowLocation(true)}><Plus size={15}/> New location</button></div><div className="location-list roomy">{locations.filter(l=>!l.parent_id).map(root=><LocationBranch key={root.id} location={root} locations={locations} devices={devices} onSelect={id=>{setSelectedLocation(id);navPage("Devices");}}/>)}</div></section><section className="panel location-summary"><h2>Location model</h2><p>Location types are labels, not fixed hierarchy levels. Nest a department inside a floor or a rack inside a room as needed.</p><div className="summary-stat"><span>Total locations</span><strong>{locations.length}</strong></div><div className="summary-stat"><span>Devices assigned</span><strong>{devices.filter(d=>locations.some(l=>l.id===d.location_id)).length}</strong></div><div className="summary-stat"><span>Unassigned devices</span><strong>{devices.filter(d=>!locations.some(l=>l.id===d.location_id)).length}</strong></div></section></div>}

        {page === "Agents" && <div className="agents-grid">{agents.map(a=><div className="panel agent-card" key={a.id}><div className="agent-card-top"><div className="agent-icon"><RadioTower size={20}/></div><StatusPill status={a.status==="online"?"up":a.status==="offline"?"down":"unknown"}/></div><h3>{a.name}</h3><p>{locationLabel(a.location_id || "")}</p><div className="agent-meta"><span>Version</span><strong>{a.version || "—"}</strong><span>Assigned devices</span><strong>{devices.filter(d=>d.agent_id===a.id).length}</strong><span>Last heartbeat</span><strong>{a.last_seen_at ? duration(a.last_seen_at) : "Never"}</strong>{a.cpu_percent != null && <><span>Host / OS</span><strong>{a.hostname || "—"} · {a.platform || "—"}</strong><span>CPU · RAM · Disk</span><strong>{Number(a.cpu_percent).toFixed(0)}% · {Number(a.memory_percent).toFixed(0)}% · {Number(a.disk_percent).toFixed(0)}%</strong><span>Network sent / received</span><strong>{Math.round((a.network_sent_bytes || 0)/1048576)} / {Math.round((a.network_recv_bytes || 0)/1048576)} MB</strong></>}</div><button className="button button-secondary button-wide" onClick={()=>setToast("Configure the agent token securely on the worker and local agent; see README.md.")}>Setup instructions <ExternalLink size={14}/></button></div>)}{agents.length===0&&<section className="panel empty-state"><div className="empty-icon"><RadioTower size={24}/></div><h2>No monitoring agents registered</h2><p>Agents will appear here after you provision them in your NetPulse database.</p></section>}</div>}

        {page === "Incidents" && <section className="panel full-table"><div className="panel-header"><div><h2>Incident queue</h2><p>Network reachability events and recovery status</p></div><button className="button button-secondary" onClick={() => {
          const rows = [["Device","Title","Severity","Status","Started","Resolved"], ...incidents.map(inc => [devices.find(d => d.id === inc.device_id)?.name || inc.title, inc.title, inc.severity, inc.status, inc.started_at, inc.resolved_at || ""])];
          const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"','""')}"`).join(",")).join("\n");
          const url = URL.createObjectURL(new Blob([csv], {type:"text/csv;charset=utf-8;"}));
          const a = document.createElement("a"); a.href = url; a.download = "netpulse-incidents.csv"; a.click(); URL.revokeObjectURL(url);
        }}><Download size={15}/> Export incidents</button></div><div className="incident-list incident-list-large">{incidents.map(inc=>{const device=devices.find(d=>d.id===inc.device_id);return <div className="incident-row" key={inc.id}><span className={`incident-icon ${inc.severity}`}><AlertTriangle size={15}/></span><div className="incident-copy"><strong>{device?.name || inc.title}</strong><span>{inc.title}</span><small>Started {new Date(inc.started_at).toLocaleString()} · Duration {elapsed(inc.started_at, inc.resolved_at)}</small></div><span className={`incident-state ${inc.status}`}>{inc.status}</span>{inc.status === "open" && <button className="button button-secondary button-small" onClick={() => acknowledgeIncident(inc)}>Acknowledge</button>}</div>;})}</div></section>}

        {page === "Reports" && <div className="report-grid"><section className="panel report-card"><div className="panel-header"><div><h2>Availability report</h2><p>24-hour measured check history; snapshot is shown separately</p></div><Activity size={18} className="muted"/></div><div className="report-big">{counts.up + counts.down ? availability.toFixed(1) : "—"}{counts.up + counts.down > 0 && <span>%</span>}</div><p className="report-note">This is a snapshot, not a time-weighted uptime SLA. Use persisted ping history for accurate reporting.</p><div className="heading-actions"><button className="button button-secondary" onClick={exportCsv}><Download size={15}/> Export devices</button><button className="button button-primary" onClick={exportAvailabilityCsv}><Download size={15}/> 24-hour check report</button></div></section><section className="panel report-card"><div className="panel-header"><div><h2>Reachability mix</h2><p>Public vs private targets</p></div><Globe2 size={18} className="muted"/></div><div className="mix-row"><span><Globe2 size={15}/> Public targets</span><strong>{devices.filter(d=>d.target_type==="public").length}</strong></div><div className="mix-bar"><i style={{width:`${devices.length?devices.filter(d=>d.target_type==="public").length/devices.length*100:0}%`}}/></div><div className="mix-row"><span><Network size={15}/> Private targets</span><strong>{devices.filter(d=>d.target_type==="private").length}</strong></div><div className="mix-bar private"><i style={{width:`${devices.length?devices.filter(d=>d.target_type==="private").length/devices.length*100:0}%`}}/></div></section></div>}

        {page === "Maintenance" && <div className="settings-grid"><section className="panel settings-card"><h2>Schedule maintenance</h2><p>Suppress new incident creation for a device or an entire location during planned work.</p><form onSubmit={addMaintenance}><label>Window name<input required value={newMaintenance.name} onChange={e=>setNewMaintenance({...newMaintenance,name:e.target.value})} placeholder="e.g. Core switch firmware"/></label><div className="form-row"><label>Starts at<input type="datetime-local" required value={newMaintenance.starts_at} onChange={e=>setNewMaintenance({...newMaintenance,starts_at:e.target.value})}/></label><label>Ends at<input type="datetime-local" required value={newMaintenance.ends_at} onChange={e=>setNewMaintenance({...newMaintenance,ends_at:e.target.value})}/></label></div><label>Device scope<select value={newMaintenance.device_id} onChange={e=>setNewMaintenance({...newMaintenance,device_id:e.target.value,location_id:e.target.value?"":newMaintenance.location_id})}><option value="">No specific device</option>{devices.map(d=><option key={d.id} value={d.id}>{d.name} · {d.host}</option>)}</select></label><label>Location scope<select value={newMaintenance.location_id} onChange={e=>setNewMaintenance({...newMaintenance,location_id:e.target.value,device_id:e.target.value?"":newMaintenance.device_id})}><option value="">No specific location</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><div className="modal-actions"><button disabled={maintenanceBusy} className="button button-primary" type="submit"><Plus size={15}/>{maintenanceBusy?"Scheduling…":"Schedule window"}</button></div></form></section><section className="panel settings-card"><h2>Scheduled windows</h2><p>Times are displayed in your browser's local timezone.</p><div className="incident-list">{maintenanceRows.length===0?<div className="empty-table">No maintenance windows scheduled.</div>:maintenanceRows.map(row=>{const scope=row.device_id?devices.find(d=>d.id===row.device_id)?.name:locations.find(l=>l.id===row.location_id)?.name || "Location";const active=new Date(row.starts_at)<=new Date()&&new Date(row.ends_at)>new Date();return <div className="incident-row" key={row.id}><span className="incident-icon warning"><Wrench size={15}/></span><div className="incident-copy"><strong>{row.name}</strong><span>{scope || "Selected scope"}</span><small>{new Date(row.starts_at).toLocaleString()} – {new Date(row.ends_at).toLocaleString()}</small></div><span className={`incident-state ${active?"acknowledged":"open"}`}>{active?"active":new Date(row.ends_at)<new Date()?"ended":"scheduled"}</span><button className="button button-secondary button-small" onClick={()=>deleteMaintenance(row.id)}>Remove</button></div>;})}</div></section></div>}

        {page === "Settings" && <div className="settings-grid"><form className="panel settings-card" onSubmit={saveSettings}><h2>Workspace settings</h2><p>Organization-wide monitoring defaults. Saving requires administrator access.</p><label>Organization name<input required value={orgSettings.name} onChange={e=>setOrgSettings({...orgSettings,name:e.target.value})}/></label><label>Timezone<input required value={orgSettings.timezone} onChange={e=>setOrgSettings({...orgSettings,timezone:e.target.value})} placeholder="Asia/Kolkata"/></label><label>Default check interval<select value={orgSettings.default_interval_seconds} onChange={e=>setOrgSettings({...orgSettings,default_interval_seconds:Number(e.target.value)})}><option value={30}>30 seconds</option><option value={60}>60 seconds</option><option value={300}>5 minutes</option><option value={900}>15 minutes</option><option value={3600}>1 hour</option></select></label><label>Ping attempts<select value={orgSettings.ping_attempts} onChange={e=>setOrgSettings({...orgSettings,ping_attempts:Number(e.target.value)})}><option value={1}>1 attempt</option><option value={3}>3 attempts</option><option value={5}>5 attempts</option></select></label><label>Timeout per attempt<select value={orgSettings.ping_timeout_seconds} onChange={e=>setOrgSettings({...orgSettings,ping_timeout_seconds:Number(e.target.value)})}><option value={1}>1 second</option><option value={2}>2 seconds</option><option value={5}>5 seconds</option></select></label><label>History retention<select value={orgSettings.history_retention_days} onChange={e=>setOrgSettings({...orgSettings,history_retention_days:Number(e.target.value)})}><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option><option value={365}>365 days</option></select></label><button className="button button-primary" type="submit" disabled={!orgSettings.id}>Save workspace settings</button>{!orgSettings.id&&<span className="muted tiny">No settings row is provisioned yet; run migration 007 and refresh.</span>}</form><section className="panel settings-card"><h2>Workspace and data</h2><p>Single organization for V1, with flexible nested locations.</p><div className="summary-stat"><span>Data source</span><strong>{isDemo?"Not connected":"Supabase"}</strong></div><div className="summary-stat"><span>Device records</span><strong>{devices.length}</strong></div><div className="summary-stat"><span>Location records</span><strong>{locations.length}</strong></div><div className="summary-stat"><span>Maintenance windows</span><strong>{maintenanceRows.length}</strong></div><button className="button button-secondary" onClick={()=>setToast("Review README.md for environment setup, SQL migration, and deployment steps.")}>Configuration guide <ExternalLink size={14}/></button></section></div>}
      </div>
      <footer className="footer"><span><span className="pulse-dot"/> NetPulse V1</span><span>HTTP · TCP · DNS · ICMP checks</span><span>System status <strong className="footer-ok">{isDemo ? "Awaiting configuration" : "Connected"}</strong></span></footer>
    </main>

    {showAdd && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowAdd(false);}}><form className="modal" onSubmit={addDevice}><div className="modal-header"><div><h2>{editingDeviceId ? "Edit device" : "Add device"}</h2><p>Register an authorized host for HTTP, TCP, DNS, or ICMP monitoring.</p></div><button type="button" className="icon-button" onClick={()=>{setShowAdd(false);setEditingDeviceId(null);}} aria-label="Close"><X size={18}/></button></div><label>Device name<input required value={newDevice.name} onChange={e=>setNewDevice({...newDevice,name:e.target.value})} placeholder="e.g. ICU access switch"/></label><label>IP address or hostname<input required value={newDevice.host} onChange={e=>setNewDevice({...newDevice,host:e.target.value})} placeholder="For HTTP: https://example.com · TCP: host:443 · DNS/Ping: hostname or IP"/></label><label>Check type<select value={newDevice.check_type} onChange={e=>setNewDevice({...newDevice,check_type:e.target.value as "ping" | "http" | "tcp" | "dns"})}><option value="ping">ICMP ping</option><option value="http">HTTP / HTTPS</option><option value="tcp">TCP port</option><option value="dns">DNS lookup</option></select></label><label>Network type<select value={newDevice.target_type} onChange={e=>setNewDevice({...newDevice,target_type:e.target.value as TargetType})}><option value="public">Public — checked by worker</option><option value="private">Private — checked by local agent</option></select></label><label>Location<select value={newDevice.location_id} onChange={e=>setNewDevice({...newDevice,location_id:e.target.value})}><option value="">Unassigned</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><div className="form-row"><label>Category<input value={newDevice.category} onChange={e=>setNewDevice({...newDevice,category:e.target.value})}/></label><label>Device group<select value={newDevice.group_id} onChange={e=>setNewDevice({...newDevice,group_id:e.target.value})}><option value="">No group</option>{deviceGroups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label><label>Check profile<select value={newDevice.check_profile_id} onChange={e=>setNewDevice({...newDevice,check_profile_id:e.target.value})}><option value="">Use device defaults</option>{checkProfiles.filter(p=>p.protocol===newDevice.check_type).map(p=><option key={p.id} value={p.id}>{p.name} · {p.interval_seconds}s</option>)}</select></label><label>Environment<select value={newDevice.environment} onChange={e=>setNewDevice({...newDevice,environment:e.target.value})}><option value="production">Production</option><option value="staging">Staging</option><option value="development">Development</option><option value="test">Test</option><option value="other">Other</option></select></label><label>Criticality<select value={newDevice.criticality} onChange={e=>setNewDevice({...newDevice,criticality:e.target.value})}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></select></label><label>Owning team<input value={newDevice.owner_team} onChange={e=>setNewDevice({...newDevice,owner_team:e.target.value})}/></label><label className="full-width">Description<textarea value={newDevice.description} onChange={e=>setNewDevice({...newDevice,description:e.target.value})}/></label><label>Interval<select value={newDevice.interval_seconds} onChange={e=>setNewDevice({...newDevice,interval_seconds:Number(e.target.value)})}><option value={30}>30 sec</option><option value={60}>60 sec</option><option value={300}>5 min</option><option value={900}>15 min</option><option value={3600}>1 hour</option></select></label></div><div className="modal-actions"><button type="button" className="button button-secondary" onClick={()=>{setShowAdd(false);setEditingDeviceId(null);}}>Cancel</button><button disabled={loading} className="button button-primary" type="submit"><Plus size={15}/>{loading?"Saving…":editingDeviceId?"Save changes":"Add device"}</button></div></form></div>}
    {showLocation && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowLocation(false);}}><form className="modal" onSubmit={addLocation}><div className="modal-header"><div><h2>Create location</h2><p>Location labels can be nested without a fixed hierarchy.</p></div><button type="button" className="icon-button" onClick={()=>setShowLocation(false)} aria-label="Close"><X size={18}/></button></div><label>Location name<input required value={newLocation.name} onChange={e=>setNewLocation({...newLocation,name:e.target.value})} placeholder="e.g. Floor 3 / ICU / Rack 12"/></label><label>Location type<select value={newLocation.type} onChange={e=>setNewLocation({...newLocation,type:e.target.value})}>{["site","building","block","floor","department","section","room","rack","network-zone","other"].map(t=><option key={t} value={t}>{t.replace("-"," ")}</option>)}</select></label><label>Parent location<select value={newLocation.parent_id} onChange={e=>setNewLocation({...newLocation,parent_id:e.target.value})}><option value="">No parent (top-level)</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><div className="modal-actions"><button type="button" className="button button-secondary" onClick={()=>setShowLocation(false)}>Cancel</button><button className="button button-primary" type="submit"><Plus size={15}/>Create location</button></div></form></div>}
    {historyDevice && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setHistoryDevice(null);}}><div className="modal history-modal"><div className="modal-header"><div><h2>{historyDevice.name}</h2><p>{historyDevice.host} · {historyDevice.check_type.toUpperCase()} check history</p></div><button className="icon-button" onClick={()=>setHistoryDevice(null)} aria-label="Close"><X size={18}/></button></div><div className="history-stats"><div><span>Current status</span><StatusPill status={historyDevice.status}/></div><div><span>Latency</span><strong>{historyDevice.latency_ms == null ? "—" : `${historyDevice.latency_ms} ms`}</strong></div><div><span>Packet loss</span><strong>{historyDevice.packet_loss}%</strong></div><div><span>Last checked</span><strong>{fmtTime(historyDevice.last_checked_at)}</strong></div></div><div className="history-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={historyPoints}><CartesianGrid stroke="#243043" strokeDasharray="3 5"/><XAxis dataKey="time" tick={{fill:"#7f8ba0",fontSize:10}} interval={5}/><Tooltip contentStyle={{background:"#111925",border:"1px solid #2b374a",borderRadius:10}}/><Area dataKey="latency" stroke="#69e2b1" fill="#69e2b1" fillOpacity={.1} connectNulls={false}/></AreaChart></ResponsiveContainer></div><p className="muted tiny">Latency history is loaded from stored monitoring results.</p></div></div>}
    {toast && <div className="toast"><Check size={16}/><span>{toast}</span><button onClick={()=>setToast("")} aria-label="Dismiss"><X size={14}/></button></div>}
  </div>;
}

function DeviceTable({ devices, locations, onPing, onHistory, onToggle, onEdit, empty }: { devices: Device[]; locations: Location[]; onPing: (d: Device)=>void; onHistory: (d: Device)=>void; onToggle: (d: Device)=>void; onEdit: (d: Device)=>void; empty: string }) {
  const locationName = (id: string) => locations.find(l=>l.id===id)?.name || "Unassigned";
  return <div className="table-scroll"><table className="device-table"><thead><tr><th>DEVICE</th><th>LOCATION</th><th>NETWORK</th><th>STATUS</th><th>LATENCY</th><th>24H UPTIME</th><th>LAST CHECK</th><th/></tr></thead><tbody>{devices.map(d=><tr key={d.id}><td><div className="device-name"><span className={`device-icon ${d.target_type}`}>{d.target_type==="public"?<Globe2 size={15}/>:<Network size={15}/>}</span><div><strong>{d.name}</strong><span>{d.host}</span></div></div></td><td><span className="table-location"><MapPin size={13}/>{locationName(d.location_id)}</span></td><td><span className={`network-tag ${d.target_type}`}>{d.target_type}</span></td><td><StatusPill status={d.enabled?d.status:"maintenance"}/></td><td><span className={d.latency_ms===null?"muted":d.latency_ms>100?"latency-high":"latency-normal"}>{d.latency_ms===null?"—":`${d.latency_ms.toFixed(1)} ms`}</span></td><td><span className="uptime-value">{d.uptime_24h == null ? "—" : `${d.uptime_24h.toFixed(1)}%`}</span></td><td><span className="last-check">{fmtTime(d.last_checked_at)}</span></td><td><div className="row-actions"><button title="Check now" onClick={()=>onPing(d)}><RefreshCw size={14}/></button><button title="View history" onClick={()=>onHistory(d)}><History size={14}/></button><button title="Edit device" onClick={()=>onEdit(d)}><Pencil size={14}/></button><button title={d.enabled?"Pause monitoring":"Enable monitoring"} onClick={()=>onToggle(d)}>{d.enabled?<Wrench size={14}/>:<Check size={14}/>}</button></div></td></tr>)}</tbody></table>{devices.length===0&&<div className="empty-table"><div className="empty-icon"><Search size={20}/></div><strong>{empty}</strong><span>Try changing the filters or add a new device.</span></div>}</div>;
}

function LocationBranch({ location, locations, devices, onSelect, depth = 0 }: { location: Location; locations: Location[]; devices: Device[]; onSelect: (id:string)=>void; depth?: number }) {
  const [open, setOpen] = useState(depth < 2);
  const children = locations.filter(l=>l.parent_id===location.id);
  const childIds = descendants(l=>l.id===location.id, locations, location.id);
  const total = devices.filter(d=>childIds.has(d.location_id)).length;
  return <div className="location-branch"><div className="location-tree-row" style={{paddingLeft:depth*18}}><button className="tree-toggle" onClick={()=>setOpen(!open)} aria-label={open?"Collapse location":"Expand location"}>{children.length ? open?<ChevronDown size={14}/>:<ChevronRight size={14}/>:<span className="tree-spacer"/>}</button><span className="tree-icon">{location.type==="site"?<Building2 size={16}/>:location.type==="building"?<Building2 size={15}/>:location.type==="floor"?<HardDrive size={15}/>:<MapPin size={15}/>}</span><button className="tree-name" onClick={()=>onSelect(location.id)}><strong>{location.name}</strong><span>{location.type}</span></button><span className="tree-count">{total} devices</span><button className="tree-open" onClick={()=>onSelect(location.id)} aria-label={`View devices at ${location.name}`}><ArrowUpRight size={14}/></button></div>{open&&children.map(c=><LocationBranch key={c.id} location={c} locations={locations} devices={devices} onSelect={onSelect} depth={depth+1}/>)}</div>;
}
function descendants(_predicate: (l: Location)=>boolean, locations: Location[], locationId: string) {
  const byParent = new Map<string, string[]>();
  locations.forEach(l=>{if(l.parent_id)byParent.set(l.parent_id,[...(byParent.get(l.parent_id)||[]),l.id]);});
  const seen = new Set<string>(); const stack=[locationId];
  while(stack.length){const id=stack.pop()!;if(seen.has(id))continue;seen.add(id);stack.push(...(byParent.get(id)||[]));}
  return seen;
}
