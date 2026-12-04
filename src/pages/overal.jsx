// @ts-nocheck
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { renderAsync as renderDocx } from 'docx-preview';
import {
  Users, UserCheck, Search, Download, RefreshCw, Eye, 
  BarChart3, Shield, XCircle, Send, MessageSquare, LogOut, Home, 
  AlertTriangle, ServerCrash, Phone, Mail, MapPin, Briefcase, 
  Building2, Calendar, Award, FileText, CheckCircle, Building, 
  Loader2, CalendarDays, FolderOpen, Folder, Clock, User, 
  Plane, HeartPulse, FileCheck, DollarSign, Activity, GitBranch, Receipt, ClipboardList,
  CheckCircle2, Circle, AlertCircle, Layers, Bell
} from 'lucide-react';

import { STAGES_CONFIG } from '@/constants/stagesConfig';
import { ADMIN_NCLEX_PROGRAM_FLOW } from '@/constants/nclex';
import { THEME, DOCUMENT_REJECTION_REASONS, PIPELINE_CATEGORIES, PIPELINE_STATUS } from '@/constants/theme';
import { WelcomePacketView, ReimbursementExpensesView } from './Pipeline';
import { toast } from "sonner";

const API_BASE = String(
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:4000'
).replace(/\/+$/, '');

const ADMIN_FAST_CACHE_PREFIX = "icp_admin_fast_v144:";
const ADMIN_FAST_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const readAdminFastCache = key => {
  try {
    const raw = localStorage.getItem(`${ADMIN_FAST_CACHE_PREFIX}${key}`);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || Date.now() - Number(parsed.savedAt || 0) > ADMIN_FAST_CACHE_TTL_MS) return null;
    return parsed.value;
  } catch (_) { return null; }
};
const writeAdminFastCache = (key, value) => {
  try {
    localStorage.setItem(`${ADMIN_FAST_CACHE_PREFIX}${key}`, JSON.stringify({ savedAt: Date.now(), value }));
  } catch (_) {}
};

// Instant candidate-document snapshot. The list is metadata-only, so keeping it
// in sessionStorage is safe and prevents a Zoho round-trip every time an admin
// opens the same candidate during a work session.
const ADMIN_DOC_CACHE_PREFIX = "icp_admin_candidate_docs_v152:";
const ADMIN_DOC_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const readAdminDocumentCache = email => {
  try {
    const raw = localStorage.getItem(`${ADMIN_DOC_CACHE_PREFIX}${String(email || "").trim().toLowerCase()}`);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed?.documents || Date.now() - Number(parsed.savedAt || 0) > ADMIN_DOC_CACHE_MAX_AGE_MS) return null;

    // An empty array is not proof that a candidate has no documents. It often
    // means the durable/provider inventory had not finished when the cache was
    // written. Treat it as a cold cache so Admin keeps showing Loading documents.
    return Array.isArray(parsed.documents) && parsed.documents.length
      ? parsed.documents
      : null;
  } catch (_) { return null; }
};
const writeAdminDocumentCache = (email, documents) => {
  try {
    localStorage.setItem(`${ADMIN_DOC_CACHE_PREFIX}${String(email || "").trim().toLowerCase()}`, JSON.stringify({ savedAt: Date.now(), documents }));
  } catch (_) {}
};

// v111: Keep terminal approvals attached to their canonical submission ID.
// This prevents stale summary/snapshot responses from turning an approved card
// back into a pending card. Do not merge by filename (a new upload is new work).
const adminApprovalIdentityV111 = doc => {
  const id = String(doc?.pending_upload_id || "").trim();
  if (id) return `pending:${id}`;
  const key = String(doc?.approval_key || "").trim();
  if (key) return `key:${key}`;
  return "";
};
const adminTerminalApprovalV111 = doc =>
  doc?.already_approved === true ||
  ["approved", "rejected"].includes(String(doc?.approval_status || doc?.document_status || "").trim().toLowerCase());
const adminDocRealNameV135 = doc => {
  for (const value of [doc?.document_name,doc?.original_name,doc?.file_name,
    doc?.File_Name,doc?.filename,doc?.original_filename,doc?.originalName,
    doc?.fileName,doc?.uploaded_file_name,doc?.display_name]) {
    if (typeof value === 'string' && value.trim() &&
        !/^(unnamed(?: document)?|unknown|document|n\/a|—|-)$/i.test(value.trim()) &&
        !/filename unavailable/i.test(value)) return value.trim();
  }
  const field=String(doc?.crm_field_api_name || doc?.recruit_field_api_name || doc?.document_category || '').trim();
  return field ? `${field.replace(/_/g,' ')} (filename not recorded)` : 'Filename not recorded';
};
const adminDocStatusV135 = doc => {
  const status=String(doc?.approval_status || doc?.document_status || '').trim().toLowerCase();
  if (status === 'rejected') return 'rejected';
  if (status === 'approved' || doc?.already_approved === true) return 'approved';
  if (status === 'needs_review' || status === 'processing' || status === 'on_file_unverified') return status;
  // Unknown historical state is not proof of a new upload.
  return status === 'pending' || doc?.approval_required === true ? 'pending' : 'needs_review';
};
// v194: Admin can approve/reject only documents submitted through the portal.
// A Zoho attachment or a provider-derived pending status alone is not eligible.
const adminCandidateUploadReviewV194 = doc =>
  adminDocStatusV135(doc) === 'pending' &&
  Boolean(String(doc?.pending_upload_id || '').trim()) &&
  !['crm','recruit','custommodule1','application','recruit_field',
     'crm_field','zoho','provider'].includes(String(doc?.source || '').trim().toLowerCase());
const adminProviderViewOnlyV194 = doc =>
  !String(doc?.pending_upload_id || '').trim() &&
  ['crm','recruit','custommodule1','application','recruit_field',
   'crm_field','zoho','provider'].includes(String(doc?.source || '').trim().toLowerCase());
const adminDocAliasesV136 = doc => [doc?.pending_upload_id,doc?.approval_key,
  doc?.crm_attachment_id,doc?.recruit_attachment_id,
  doc?.recruit_custom_module1_attachment_id,doc?.attachment_id,doc?.document_id,
  doc?.id,doc?._id].filter(v=>v!=null && String(v).trim()).map(String);
const preserveAdminFilenamesV136 = (incoming,previous=[]) => {
  const prior=new Map();
  for(const doc of previous){
    const name=adminDocRealNameV135(doc);
    if(name==='Filename not recorded'||/filename not recorded/i.test(name)) continue;
    for(const id of adminDocAliasesV136(doc)) prior.set(id,name);
  }
  return incoming.map(doc=>{
    const name=adminDocRealNameV135(doc);
    if(name!=='Filename not recorded'&&!/filename not recorded/i.test(name))return doc;
    const match=adminDocAliasesV136(doc).map(id=>prior.get(id)).find(Boolean);
    return match?{...doc,document_name:match}:doc;
  });
};
// v153: Stale reads from another Azure instance may use an older document
// approval_key. Keep an already confirmed decision by namespaced attachment ID
// as well as by the canonical submission ID; never match by filename.
const adminProviderDecisionAliasesV153 = doc => {
  const source=String(doc?.source||'').trim().toLowerCase();
  const out=[];
  const add=(p,v)=>{const id=String(v??'').trim();if(id)out.push(`${p}:${id}`);};
  add('crm',doc?.crm_attachment_id);
  add('crm-file',doc?.crm_file_id);
  add('recruit',doc?.recruit_attachment_id);
  add('recruit',doc?.recruit_file_id);
  add('recruit-custom',doc?.recruit_custom_module1_attachment_id);
  if(source.includes('crm'))add('crm',doc?.attachment_id);
  else if(source==='custommodule1')add('recruit-custom',doc?.attachment_id);
  else if(source.includes('recruit'))add('recruit',doc?.attachment_id);
  return [...new Set(out)];
};
const preserveAdminApprovalsV111 = (incoming, previous = [], email = "") => {
  const durableUI = [
    ...(Array.isArray(previous) ? previous : []),
    ...(email ? (readAdminDocumentCache(email) || []) : [])
  ];
  const statuses = new Map();
  for (const item of durableUI) {
    if (!adminTerminalApprovalV111(item)) continue;
    for (const alias of [adminApprovalIdentityV111(item),...adminProviderDecisionAliasesV153(item)].filter(Boolean))
      statuses.set(alias,item);
  }
  return preserveAdminFilenamesV136((Array.isArray(incoming) ? incoming : []),durableUI).map(item => {
    if (adminTerminalApprovalV111(item)) return item;
    const keys=[adminApprovalIdentityV111(item),...adminProviderDecisionAliasesV153(item)].filter(Boolean);
    const prior=keys.map(key=>statuses.get(key)).find(Boolean)||null;
    if (!prior) return item;
    const status = prior?.already_approved === true ? "approved" : String(prior.approval_status || "approved").toLowerCase();
    return {...item, approval_status:status,
      already_approved:status === "approved",approval_required:false,
      approved_at:prior.approved_at || item.approved_at || null,
      approved_by:prior.approved_by || item.approved_by || null,
      rejected_at:prior.rejected_at || item.rejected_at || null,
      rejection_reason:prior.rejection_reason || item.rejection_reason || null};
  });
};


// v191: Non-destructive inventory reconciliation. A PostgreSQL snapshot may
// temporarily omit provider files discovered moments earlier. Merge by a
// source-scoped ID, not filename (different submissions can share a name).
const adminDocStableIdentityV191 = doc => {
  const source=String(doc?.source||'').trim().toLowerCase();
  const record=String(doc?.recruit_record_id||doc?.crm_record_id||
    doc?.application_record_id||doc?.zoho_record_id||'').trim();
  const attachment=String(doc?.recruit_custom_module1_attachment_id||
    doc?.recruit_attachment_id||doc?.crm_attachment_id||
    doc?.attachment_id||doc?.pending_upload_id||doc?.document_id||
    doc?.approval_key||doc?.id||doc?._id||'').trim();
  return attachment ? `${source}:${record}:${attachment}` : null;
};
const mergeAdminDocumentInventoryV191 = (previous=[],incoming=[],email='') => {
  const merged=[...(Array.isArray(previous)?previous:[])];
  const position=new Map();
  merged.forEach((doc,index)=>{const id=adminDocStableIdentityV191(doc);if(id)position.set(id,index);});
  for(const doc of (Array.isArray(incoming)?incoming:[])) {
    const id=adminDocStableIdentityV191(doc);
    if(id && position.has(id)) {
      const index=position.get(id);
      merged[index]={...merged[index],...doc};
    } else {
      if(id)position.set(id,merged.length);
      merged.push(doc);
    }
  }
  return preserveAdminApprovalsV111(merged,previous,email);
};

let adminDocumentIndexPreloadPromise = null;
const preloadAdminDocumentIndex = () => {
  if (adminDocumentIndexPreloadPromise) return adminDocumentIndexPreloadPromise;

  const { adminToken, userToken } = getTokens();
  const headers = {
    Accept: "application/json",
    ...(adminToken ? {
      Authorization: `AdminBearer ${adminToken}`,
      "x-admin-token": adminToken
    } : {}),
    ...(!adminToken && userToken ? { Authorization: `Bearer ${userToken}` } : {})
  };

  adminDocumentIndexPreloadPromise = fetch(`${API_BASE}/api/admin/documents-index`, {
    headers,
    credentials: "include",
    cache: "no-store"
  })
    .then(async response => {
      if (!response.ok) return;
      const data = await response.json().catch(() => ({}));
      const inventories = data?.inventories || {};
      for (const [email, documents] of Object.entries(inventories)) {
        if (Array.isArray(documents) && documents.length) {
          writeAdminDocumentCache(email, documents);
        }
      }
    })
    .catch(error => {
      console.warn("[Admin Documents] Background index preload failed:", error);
    });

  return adminDocumentIndexPreloadPromise;
};


// v103: Safe GET-only retries for transient 429/502/503/504 or network faults.
// Never automatically retry POST approvals or document uploads.
// v108: read-only request coalescing and transient outage backoff.
// Never apply this logic to POST approval requests or mutations.
const adminV108ReadInFlight = new Map();
const adminV108Backoff = { failures: 0, until: 0 };
const adminReadWithRetryV103 = async (url, options = {}, attempts = 2) => {
  const method = String(options.method || 'GET').toUpperCase();
  if (method !== 'GET') return fetch(url, options);
  const requestURL = new URL(url, window.location.href);
  requestURL.searchParams.delete('_');
  const key = requestURL.toString();
  if (Date.now() < adminV108Backoff.until) {
    const error = new Error('API temporarily unavailable; automatic reads paused');
    error.code = 'ICP_READ_BACKOFF';
    throw error;
  }
  if (adminV108ReadInFlight.has(key)) return adminV108ReadInFlight.get(key);
  const task = (async () => {
    let lastError;
    for (let i = 0; i < attempts; i += 1) {
      if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      try {
        const response = await fetch(url, options);
        if (![429, 502, 503, 504].includes(response.status)) {
          adminV108Backoff.failures = 0;
          adminV108Backoff.until = 0;
          return response;
        }
        lastError = new Error(`API read returned HTTP ${response.status}`);
        // No aggressive retry during App Service warmup/recycle.
        if (i === attempts - 1) return response;
        await response.body?.cancel?.().catch(() => {});
      } catch (error) {
        if (options.signal?.aborted || error?.name === 'AbortError') throw error;
        lastError = error;
      }
      await new Promise(resolve => setTimeout(resolve, 1200 * (i + 1)));
    }
    adminV108Backoff.failures = Math.min(6, adminV108Backoff.failures + 1);
    adminV108Backoff.until = Date.now() + Math.min(60000, 3000 * 2 ** (adminV108Backoff.failures - 1));
    throw lastError || new Error('API read temporarily unavailable');
  })();
  adminV108ReadInFlight.set(key, task);
  try { return await task; }
  finally { if (adminV108ReadInFlight.get(key) === task) adminV108ReadInFlight.delete(key); }
};

// v109 approval controls: never automatically repeat a POST whose response may
// have been lost. Check the durable, authenticated approval-job status instead.
const adminV109ApprovalInFlight = new Set();
const adminV109JobStatus = async (url, adminToken, timeoutMs = 8000) => {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "GET", cache:"no-store", credentials:"include", signal:controller.signal,
      headers: { Authorization:`AdminBearer ${adminToken}`,
        "x-admin-token":adminToken, "Cache-Control":"no-store" }
    });
    return {httpStatus:response.status,
      body:await response.json().catch(() => ({}))};
  } finally { window.clearTimeout(timer); }
};
const adminV109ProgressSummary = job => {
  const records = job?.provider_progress || {};
  const nice = {recruit_candidates:"Recruit Candidates",recruit_nclex:"Recruit NCLEX",crm_deals:"CRM Deals"};
  const accepted = Object.entries(records).filter(([,entry])=>entry?.phase==="accepted").map(([k])=>nice[k]||k);
  const attempted = Object.entries(records).filter(([,entry])=>entry?.phase==="attempted").map(([k])=>nice[k]||k);
  return [accepted.length ? `Accepted: ${accepted.join(", ")}.` : "",
    attempted.length ? `Uncertain: ${attempted.join(", ")}.` : ""].filter(Boolean).join(" ");
};

const safeAdminDocumentFetch = async (url, options = {}) => {
  try {
    const response = await adminReadWithRetryV103(url, options, 3);
    if (!response.ok) {
      if ([429, 502, 503, 504].includes(response.status)) {
        adminV108Backoff.failures = Math.min(6, adminV108Backoff.failures + 1);
        adminV108Backoff.until = Date.now() + Math.min(60000, 3000 * 2 ** (adminV108Backoff.failures - 1));
      }
      const text = await response.text().catch(() => "");
      console.warn("[Admin Documents] Request failed:", response.status, text || response.statusText);
      return { ok: false, data: null, status: response.status };
    }
    const data = await response.json().catch(() => ({}));
    return { ok: true, data, status: response.status };
  } catch (error) {
    // A CORS/network failure must NEVER crash/unmount the Admin panel.
    if (error?.name !== 'AbortError' && error?.code !== 'ICP_READ_BACKOFF') {
      adminV108Backoff.failures = Math.min(6, adminV108Backoff.failures + 1);
      adminV108Backoff.until = Date.now() + Math.min(60000, 3000 * 2 ** (adminV108Backoff.failures - 1));
    }
    console.warn("[Admin Documents] Network request failed:", error);
    return { ok: false, data: null, status: 0, error };
  }
};

const refreshAdminDocumentIndex = async () => {
  adminDocumentIndexPreloadPromise = null;
  return preloadAdminDocumentIndex();
};


const ADMIN_DOCUMENT_REJECTION_REASONS = [
  ...(Array.isArray(DOCUMENT_REJECTION_REASONS) ? DOCUMENT_REJECTION_REASONS : []),
  { value: "duplicate_document", label: "Duplicate", description: "A similar document was uploaded earlier" },
  { value: "receipt_type_mismatch", label: "Does not match selected receipt type", description: "The uploaded receipt does not match the receipt type selected by the candidate" },
  { value: "right_channel", label: "Use the right email or message channel", description: "This is not the right platform please send an email or message to the appropriate department. ONLY one message or email." }
].filter((item,index,list) => list.findIndex(x => String(x?.value || "") === String(item?.value || "")) === index);

const unwrapAdminNCLEXValue = value => {
  if (value === undefined || value === null) return value;
  if (Array.isArray(value)) {
    if (value.length === 0) return "";
    if (value.length === 1) return unwrapAdminNCLEXValue(value[0]);
    return value.map(unwrapAdminNCLEXValue);
  }
  if (typeof value === "object") {
    const preferred =
      value.value ??
      value.display_value ??
      value.displayValue ??
      value.name ??
      value.label ??
      value.actual_value ??
      value.selected ??
      value.checked ??
      value.date ??
      value.datetime;
    if (preferred !== undefined) return unwrapAdminNCLEXValue(preferred);
  }
  return value;
};

const readAdminNCLEXField = (data, field) => {
  if (!data || !field) return undefined;
  const aliases = [
    field,
    field.replace(/_/g, ""),
    field.charAt(0).toLowerCase() + field.slice(1)
  ];
  for (const alias of aliases) {
    if (Object.prototype.hasOwnProperty.call(data, alias)) {
      return unwrapAdminNCLEXValue(data[alias]);
    }
  }
  return undefined;
};

const normalizeAdminNCLEXValue = value =>
  String(unwrapAdminNCLEXValue(value) ?? "").trim().toLowerCase();

const adminNCLEXHasValue = value => {
  const raw = unwrapAdminNCLEXValue(value);
  if (raw === undefined || raw === null || raw === false) return false;
  if (Array.isArray(raw)) return raw.some(adminNCLEXHasValue);
  return !["", "none", "null", "undefined", "—", "-"].includes(
    String(raw).trim().toLowerCase()
  );
};

const adminNCLEXTruthy = value => {
  const raw = unwrapAdminNCLEXValue(value);
  return raw === true || raw === 1 || ["true", "yes", "checked", "1"].includes(
    normalizeAdminNCLEXValue(raw)
  );
};

const parseAdminNCLEXCount = value => {
  const parsed = Number.parseInt(
    normalizeAdminNCLEXValue(value).replace(/[^0-9]/g, ""),
    10
  );
  return Number.isFinite(parsed) ? parsed : 0;
};

const isAdminNCLEXPerformanceGateSatisfied = (gate, data = {}) => {
  if (!gate) return true;
  const assessments = parseAdminNCLEXCount(
    readAdminNCLEXField(data, "Assessments_Completed")
  );
  const assignments = parseAdminNCLEXCount(
    readAdminNCLEXField(data, "Assignments_Completed")
  );
  const rating = normalizeAdminNCLEXValue(
    readAdminNCLEXField(data, "Performance_Rating")
  );
  return (
    assessments >= Number(gate.assessmentsRequired || 0) &&
    assignments >= Number(gate.assignmentsRequired || 0) &&
    (!gate.ratingRequired || ["high", "very high"].includes(rating))
  );
};

const isAdminNCLEXItemComplete = (item, data = {}) => {
  if (!item || item.type === "booking") return false;
  if (item.type === "performance") {
    return isAdminNCLEXPerformanceGateSatisfied(item.performanceGate, data);
  }
  if (!item.field) return false;
  const value = readAdminNCLEXField(data, item.field);
  if (item.type === "present") return adminNCLEXHasValue(value);
  if (item.type === "boolean") return adminNCLEXTruthy(value);
  if (item.type === "picklist") {
    const normalized = normalizeAdminNCLEXValue(value);
    return (item.accepted || []).some(
      option => normalizeAdminNCLEXValue(option) === normalized
    );
  }
  return false;
};

const isAdminNCLEXItemUnlocked = (item, index, data = {}) => {
  if (!item) return false;
  if (index <= 0) return true;

  let furthestSourceReachedIndex = 0;
  ADMIN_NCLEX_PROGRAM_FLOW.forEach((candidateItem, candidateIndex) => {
    const gateSatisfied = candidateItem?.performanceGate
      ? isAdminNCLEXPerformanceGateSatisfied(candidateItem.performanceGate, data)
      : false;
    const sourceComplete = isAdminNCLEXItemComplete(candidateItem, data);
    if (gateSatisfied || sourceComplete) {
      furthestSourceReachedIndex = Math.max(
        furthestSourceReachedIndex,
        candidateIndex
      );
    }
  });

  if (index <= furthestSourceReachedIndex) return true;
  if (item.performanceGate) {
    return isAdminNCLEXPerformanceGateSatisfied(item.performanceGate, data);
  }
  if (isAdminNCLEXItemComplete(item, data)) return true;

  const previousItem = ADMIN_NCLEX_PROGRAM_FLOW[index - 1];
  if (previousItem?.type === "booking" && previousItem?.non_counted_section === true) {
    const beforeBooking = ADMIN_NCLEX_PROGRAM_FLOW[Math.max(0, index - 2)];
    return !beforeBooking || isAdminNCLEXItemComplete(beforeBooking, data);
  }
  return isAdminNCLEXItemComplete(previousItem, data);
};

const normalizeAdminApplicationStatus = value =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[–—]/g, "-")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, " ");

// v183: Display NCLEX inside the Recruiting/Hiring sequence, matching My Pipeline.
// Presentation only: do not mutate stored stages, unlock flags, approval state or API payloads.
const isAdminInlineNCLEXStage = stage =>
  stage?.nclex_stage === true || stage?.nclex_subprocess === true ||
  ["NCLEX Program", "NCLEX Prescreen"].includes(stage?.stage_category);

// v186: Pure NCLEX presentation merge, shared by saved snapshots and the
// explicit Recruit refresh. Does not mutate stored stages or approval records.
const mergeAdminPipelineNclexEvidence = (data, profile = {}) => {
        const persisted = data.stages.map(stage => ({...stage,_admin_mirror_v182:true}));
        // NCLEX mini-stages in My Pipeline are generated from CustomModule1.
        // The normal canonical snapshot does not include them, so derive only
        // from actually saved Recruit field values or previously saved NCLEX rows.
        // v184: Candidate NCLEX is calculated from Recruit CustomModule1 AND
        // field-status.stageStatus. Saved pipeline placeholders can be incomplete.
        // Merge evidence by exact stage name, never by position/index.
        const sourceFields = {...profile,...(data.nclex_fields || {})};
        const verified = data.nclex_verified === true;
        const derived = verified
          ? buildAdminCandidatePipelineFlow(persisted,sourceFields)
              .filter(stage => isAdminInlineNCLEXStage(stage))
          : [];
        const derivedByName = new Map(derived.map(stage=>[stage.stage_name,stage]));
        const liveByName = data.nclex_stage_status || {};
        const mergeNCLEX = stage => {
          if (!isAdminInlineNCLEXStage(stage)) return stage;
          const source = derivedByName.get(stage.stage_name);
          const live = liveByName[stage.stage_name];
          const sourceCompleted = source && adminStageComplete(source);
          const liveCompleted = live?.completed === true || live?.is_completed === true ||
            String(live?.status || '').toLowerCase() === 'completed';
          const completed = adminStageComplete(stage) || sourceCompleted || liveCompleted;
          const unlocked = stage.nclex_unlocked === true || source?.nclex_unlocked === true ||
            live?.unlocked === true || live?.is_unlocked === true;
          return {
            ...(source || {}), ...stage, _admin_mirror_v182:true,
            status:completed ? 'Completed' : (verified && (live?.status || source?.status)) || stage.status || 'Not Started',
            completed:Boolean(completed),is_completed:Boolean(completed),
            completed_date: stage.completed_date || live?.completed_date || source?.completed_date || null,
            nclex_unlocked:Boolean(unlocked),
            _nclex_verified:verified
          };
        };
        const seen = new Set(persisted.map(stage => stage.stage_name));
        const stages = [...persisted.map(mergeNCLEX),
          ...derived.filter(stage=>!seen.has(stage.stage_name))
            .map(stage=>mergeNCLEX({...stage,_nclex_derived_from_saved_fields:true}))];
        return {...data,stages};
};

const buildAdminHiringWithInlineNCLEX = stages => {
  const all = Array.isArray(stages) ? stages : [];
  const sortByOrder = (a, b) => Number(a?.stage_order || 0) - Number(b?.stage_order || 0);
  const hiring = all.filter(stage =>
    stage?.stage_category === "Hiring" && !isAdminInlineNCLEXStage(stage)
  ).sort(sortByOrder);
  const nclex = all.filter(isAdminInlineNCLEXStage)
    .sort((a, b) => {
      const ai = Number(a?.nclex_sequence_index);
      const bi = Number(b?.nclex_sequence_index);
      if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
      if (Number.isFinite(ai)) return -1;
      if (Number.isFinite(bi)) return 1;
      return sortByOrder(a, b);
    });
  if (!nclex.length) return hiring;
  // In the candidate view, NCLEX is nested below Transfer when selected;
  // otherwise it follows Associated with Job (for the visible NCLEX branch).
  const transferIndex = hiring.findIndex(stage => stage?.stage_name === "Transfer to ICP USRN School");
  const associatedIndex = hiring.findIndex(stage => stage?.stage_name === "Associated with Job");
  const anchorIndex = transferIndex >= 0 ? transferIndex : associatedIndex;
  if (anchorIndex < 0) return [...hiring, ...nclex];
  return [
    ...hiring.slice(0, anchorIndex + 1),
    ...nclex,
    ...hiring.slice(anchorIndex + 1)
  ];
};

const adminStageComplete = stage => {
  const status =
    String(stage?.status || "")
      .trim()
      .toLowerCase();

  return (
    status === "completed" ||
    status === "complete" ||
    stage?.completed === true ||
    stage?.is_completed === true ||
    Boolean(stage?.completed_date || stage?.completed_at)
  );
};

const buildAdminCandidatePipelineFlow = (
  savedStages = [],
  profile = {}
) => {
  // The shared backend snapshot is the exact candidate-visible flow. Do not rebuild it on the admin side.
  if (Array.isArray(savedStages) && savedStages.length && savedStages.every(stage => stage?._shared_snapshot === true)) {
    return [...savedStages];
  }
  const saved = Array.isArray(savedStages)
    ? savedStages
    : [];

  const byName = new Map();

  for (const stage of saved) {
    if (
      !stage?.stage_name ||
      stage.is_gate === true ||
      stage.hidden_from_main_flow === true ||
      stage.is_deleted === true
    ) {
      continue;
    }

    const current =
      byName.get(stage.stage_name);

    if (
      !current ||
      (
        adminStageComplete(stage) &&
        !adminStageComplete(current)
      ) ||
      new Date(
        stage.updated_at ||
        stage.completed_date ||
        stage.completed_at ||
        0
      ).getTime() >
        new Date(
          current.updated_at ||
          current.completed_date ||
          current.completed_at ||
          0
        ).getTime()
    ) {
      byName.set(
        stage.stage_name,
        stage
      );
    }
  }

  const applicationStatus =
    normalizeAdminApplicationStatus(
      profile.Application_Status ||
      profile.applicationStatus ||
      profile.Lead_Management_Status ||
      profile.leadManagementStatus ||
      ""
    );

  const unqualified =
    [
      "rejected",
      "unqualified",
      "not qualified-to close",
      "not qualified-to-close",
      "not qualified to close",
      "to be closed",
      "to-be-closed"
    ].includes(applicationStatus);

  const qualifiedPool =
    [
      "qualified-candidate pool",
      "qualified candidate pool"
    ].includes(applicationStatus);

  const transferSelected =
    [
      "transfer to icp usrn school",
      "transfer to ivp usrn school"
    ].includes(applicationStatus);

  const sourceNCLEXProgressExists =
    ADMIN_NCLEX_PROGRAM_FLOW.some(
      item =>
        isAdminNCLEXItemComplete(
          item,
          profile
        )
    );

  const hasNCLEXHistory =
    transferSelected ||
    sourceNCLEXProgressExists ||
    profile?.customModule1Found === true ||
    Boolean(profile?.customModule1RecordId) ||
    saved.some(stage =>
      stage?.nclex_stage === true ||
      stage?.nclex_subprocess === true ||
      stage?.stage_category === "NCLEX Program" ||
      ADMIN_NCLEX_PROGRAM_FLOW.some(
        item =>
          item.stage_name === stage?.stage_name &&
          (
            adminStageComplete(stage) ||
            String(stage?.status || "")
              .trim()
              .toLowerCase() === "in progress"
          )
      )
    ) ||
    adminStageComplete(
      byName.get(
        "Transfer to ICP USRN School"
      )
    );

  const offerAccepted =
    applicationStatus === "offer accepted" ||
    adminStageComplete(
      byName.get("Offer Accepted")
    );

  const offerDeclined =
    applicationStatus === "offer declined" ||
    (
      !offerAccepted &&
      adminStageComplete(
        byName.get("Offer Declined")
      )
    );

  let mainFlow =
    STAGES_CONFIG.filter(stage => {
      if (unqualified) {
        return Number(stage.stage_order) <= 3;
      }

      if (qualifiedPool) {
        return [
          "Applied",
          "Associated with Job",
          "Qualified - Match",
          "Qualified Candidate Pool"
        ].includes(stage.stage_name);
      }

      if (
        [
          "Not Qualified - to close",
          "Qualified Candidate Pool"
        ].includes(stage.stage_name)
      ) {
        return false;
      }

      if (
        stage.stage_name ===
          "Transfer to ICP USRN School" &&
        !hasNCLEXHistory
      ) {
        return false;
      }

      if (
        offerAccepted &&
        stage.stage_name ===
          "Offer Declined"
      ) {
        return false;
      }

      if (
        offerDeclined &&
        stage.stage_name ===
          "Offer Accepted"
      ) {
        return false;
      }

      return true;
    });

  const materialize = config => {
    const savedStage =
      byName.get(
        config.stage_name
      );

    const complete =
      adminStageComplete(
        savedStage
      );

    const status =
      complete
        ? "Completed"
        : (
            savedStage?.status ||
            "Not Started"
          );

    return {
      ...config,
      ...(savedStage || {}),
      stage_name:
        config.stage_name,
      stage_category:
        config.stage_category,
      stage_order:
        config.stage_order,
      display_name:
        config.display_name ||
        savedStage?.display_name ||
        null,
      status,
      completed:
        complete,
      is_completed:
        complete,
      admin_synthesized:
        !savedStage
    };
  };

  const fullFlow = [
    ...mainFlow.map(
      materialize
    ),
    ...(
      hasNCLEXHistory
        ? ADMIN_NCLEX_PROGRAM_FLOW.map(
            (config, index) => {
              const savedStage = byName.get(config.stage_name);
              const sourceComplete = isAdminNCLEXItemComplete(config, profile);
              const sourceUnlocked = isAdminNCLEXItemUnlocked(config, index, profile);
              const savedComplete = adminStageComplete(savedStage);

              // Candidate My Pipeline uses the Recruit CustomModule1 field as the
              // live source of truth, then keeps a persisted completion if it was
              // already stored. The non-counted booking step is candidate-driven.
              const complete =
                config.type === "booking"
                  ? savedComplete
                  : (sourceComplete || savedComplete);

              const status = complete
                ? "Completed"
                : sourceUnlocked
                  ? "In Progress"
                  : (savedStage?.status || "Not Started");

              return {
                ...config,
                ...(savedStage || {}),
                stage_name: config.stage_name,
                stage_category: config.stage_category,
                stage_order: config.stage_order,
                days_from_start: config.days,
                timing_rule: `Due by day ${config.days} from Day 1.`,
                timing_source: "nclex_day_1_fixed",
                nclex_stage: true,
                nclex_sequence_index: index,
                status,
                completed: complete,
                is_completed: complete,
                completed_date: complete
                  ? (
                      savedStage?.completed_date ||
                      savedStage?.completed_at ||
                      null
                    )
                  : null,
                nclex_unlocked: sourceUnlocked,
                source_trigger_unlocked: sourceUnlocked,
                trigger_unlocked: sourceUnlocked,
                synced_from_custom_module_1: sourceComplete,
                admin_synthesized: !savedStage
              };
            }
          )
        : []
    )
  ]
    .sort(
      (a, b) =>
        Number(a.stage_order || 0) -
        Number(b.stage_order || 0)
    );

  return fullFlow;
};

// ─── UTILS ───────────────────────────────────────────────────────────────────

const extractString = (val) => {
  if (val === undefined || val === null || val === "" || val === "—") return "—";
  if (typeof val === 'boolean') return val ? "Yes" : "No";
  if (typeof val === 'object') {
    if (val.name) return val.name;
    if (val.file_Name) return val.file_Name;
    if (Array.isArray(val)) {
      const arr = val.map(extractString).filter(v => v !== "—");
      return arr.length > 0 ? arr.join(', ') : "—";
    }
    return JSON.stringify(val);
  }
  return String(val).trim() || "—";
};

const ET = (ts) => {
  if (!ts || ts === "—") return '—';
  try {
    return new Date(ts).toLocaleString('en-US', {
      timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
    });
  } catch { return '—'; }
};

const formatDate = (dateStr) => {
  if (!dateStr || dateStr === "—") return "—";
  try {
    const safeStr = extractString(dateStr);
    const d = new Date(safeStr);
    if (isNaN(d.getTime())) return safeStr;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).replace(',', ' •');
  } catch { return extractString(dateStr); }
};

// v170: Zoho lookup values can arrive as nested objects or JSON-encoded strings.
// Show only the human-readable lookup name in Admin; never expose provider IDs.
const adminLookupNameV170 = value => {
  const read = (raw, depth = 0) => {
    if (raw == null || depth > 5) return '';
    if (Array.isArray(raw)) return raw.map(item => read(item, depth + 1)).filter(Boolean).join(', ');
    if (typeof raw === 'object') {
      for (const key of ['name', 'display_value', 'displayValue', 'label', 'Interview_Location',
        'interview_location', 'interviewLocation', 'value']) {
        if (raw[key] != null) {
          const result = read(raw[key], depth + 1);
          if (result) return result;
        }
      }
      return '';
    }
    const valueText = String(raw).trim();
    if (!valueText || valueText === '—') return '';
    if (/^[\[{\"]/.test(valueText)) {
      try { return read(JSON.parse(valueText), depth + 1); } catch (_) {}
      // Historical Zoho data sometimes contains escaped / partially serialized JSON.
      const normalized = valueText.replace(/\\\"/g, '\"');
      const names = [...normalized.matchAll(/\"(?:name|display_value)\"\s*:\s*\"([^\"]+)\"/g)];
      if (names.length) return names[names.length - 1][1];
      return '';
    }
    // Never mistake a bare numeric Zoho identifier for a location.
    if (/^\d{12,}$/.test(valueText)) return '';
    return valueText;
  };
  return read(value) || '—';
};

const initials = (name) => {
  const safe = extractString(name);
  return (safe !== "—" ? safe : '?').split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2);
};

const getStatusColor = (status) => ({
  active: 'bg-green-100 text-green-800', expired: 'bg-red-100 text-red-800',
  arrived: 'bg-blue-100 text-blue-800', pending: 'bg-amber-100 text-amber-800',
  completed: 'bg-emerald-100 text-emerald-800', 'in progress': 'bg-blue-100 text-blue-800',
  blocked: 'bg-red-100 text-red-800', 'not started': 'bg-gray-100 text-gray-800'
}[status?.toLowerCase()] || 'bg-gray-100 text-gray-800');

const getTokens = () => {
  try {
    let adminToken = localStorage.getItem('adminToken') || '';
    let userToken = localStorage.getItem('token') || '';
    if (!adminToken) {
      const userStr = localStorage.getItem('adminUser') || localStorage.getItem('user');
      if (userStr) {
        const userObj = JSON.parse(userStr);
        adminToken = userObj.adminToken || userObj.token || '';
        userToken = userObj.token || adminToken;
      }
    }
    return {
      adminToken: adminToken ? adminToken.replace(/^"|"$/g, '') : '',
      userToken: userToken ? userToken.replace(/^"|"$/g, '') : ''
    };
  } catch (e) { return { adminToken: '', userToken: '' }; }
};

const classifyDocument = (name) => {
  const safeName = extractString(name);
  if (safeName === "—") return { category: "Other", icon: FileText, color: "bg-gray-50 text-gray-700" };
  const lower = safeName.toLowerCase();
  if (lower.includes('resume') || lower.includes('contract') || lower.includes('offer')) 
    return { category: "Recruitment", icon: Briefcase, color: "bg-blue-50 text-blue-700" };
  if (lower.includes('visa') || lower.includes('license') || lower.includes('passport')) 
    return { category: "Immigration", icon: Award, color: "bg-purple-50 text-purple-700" };
  if (lower.includes('flight') || lower.includes('housing') || lower.includes('checklist')) 
    return { category: "Deployment", icon: Home, color: "bg-emerald-50 text-emerald-700" };
  return { category: "Document", icon: FileText, color: "bg-gray-50 text-gray-700" };
};

// ─── CANDIDATE PERSPECTIVE UI COMPONENTS ─────────────────────────────────────
const Section = ({ title, children, className = "" }) => (
  <div className={`bg-white rounded-xl border p-5 shadow-sm ${className}`} style={{ borderColor: THEME.border }}>
    <h2 className="font-semibold mb-3 text-gray-900 flex items-center gap-2">{title}</h2>
    <div>{children}</div>
  </div>
);

const InfoRow = ({ label, value, icon: Icon, isDate = false, isTime = false }) => {
  let displayValue = extractString(value);
  if (displayValue !== "—") {
    if (isDate) displayValue = formatDate(displayValue);
    if (isTime) displayValue = ET(displayValue);
  }

  const isMissing = displayValue === "—" || displayValue === "";

  return (
    <div className="flex items-start gap-3 py-3 border-b last:border-0" style={{ borderColor: THEME.border }}>
      {Icon && <Icon className="h-4 w-4 mt-0.5 shrink-0" style={{ color: THEME.muted }} />}
      <div>
        <p className="text-xs" style={{ color: THEME.muted }}>{label}</p>
        <p className={`text-sm mt-0.5 ${isMissing ? 'font-medium text-gray-400 italic' : 'font-semibold text-gray-900'}`}>
          {isMissing ? 'Not specified' : displayValue}
        </p>
      </div>
    </div>
  );
};

const StatCard = ({ icon, label, value, subtitle, color, onClick, active = false }) => {
  const content = (
    <>
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium" style={{ color: THEME.muted }}>{label}</span>
        <div className="p-2 rounded-lg" style={{ background: color || THEME.brandGhost }}>{icon}</div>
      </div>
      <div className="text-3xl font-bold" style={{ color: THEME.text }}>{value}</div>
      {subtitle && <div className="text-xs mt-1" style={{ color: THEME.muted }}>{subtitle}</div>}
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`w-full text-left bg-white rounded-xl border p-5 transition-all hover:shadow-md hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-purple-300 ${active ? 'ring-2 ring-purple-500 shadow-md' : ''}`}
        style={{ borderColor: active ? THEME.brand : THEME.border }}
        aria-pressed={active}
      >
        {content}
      </button>
    );
  }
  return (
    <div className="bg-white rounded-xl border p-5 transition-all hover:shadow-md" style={{ borderColor: THEME.border }}>
      {content}
    </div>
  );
};

const StatusBadge = ({ status }) => (
  <span className={`px-2.5 py-1 text-xs font-semibold rounded-full ${getStatusColor(status)}`}>
    {status.charAt(0).toUpperCase() + status.slice(1)}
  </span>
);

const getAdminPipelineRisk = stage => {
  if (
    !stage ||
    stage.status === "Completed" ||
    stage.completed === true ||
    stage.is_completed === true
  ) {
    return null;
  }

  const backendStatus =
    String(
      stage.timing_status ||
      stage.timingStatus ||
      ""
    ).trim();

  if (["At Risk", "Late"].includes(backendStatus)) {
    return backendStatus;
  }

  const target =
    stage.target_date ||
    stage.targetDate ||
    stage.due_date ||
    stage.dueDate ||
    null;

  if (!target) return null;

  const deadline = new Date(target);
  if (Number.isNaN(deadline.getTime())) return null;

  const hoursRemaining =
    (deadline.getTime() - Date.now()) / 3600000;

  if (hoursRemaining < 0) return "Late";
  if (hoursRemaining <= 24) return "At Risk";
  return "Good Standing";
};

// ─── MODALS & PANELS ─────────────────────────────────────────────────────────

const UserDetailModal = ({ user, onClose, onMessage }) => {
  const [activeTab, setActiveTab] = useState(user?._initialTab || 'profile');
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState({});
  const [portalProfile, setPortalProfile] = useState({
    travelSummary: {},
    travelDependants: [],
    dependants: []
  });
  const [expandedTravelDependant, setExpandedTravelDependant] = useState("");
  const [expandedPostI140Dependant, setExpandedPostI140Dependant] = useState("");
  const [dependantAttachment, setDependantAttachment] = useState(null);
  const [portalProfileLoading, setPortalProfileLoading] = useState(false);
  const [documents, setDocuments] = useState([]);
  // v191: A transient empty PostgreSQL/Zoho response is not a reason to
  // remove an already visible inventory for this candidate.
  const displayedDocumentCandidateRef = useRef(String(user?.email || '').trim().toLowerCase());
  // Only a backend-verified count is displayed as Pending. documents.length
  // counts file cards and includes separately stored CRM / Recruit copies.
  const [documentPendingCount, setDocumentPendingCount] = useState(null);
  const [documentInventoryVerified, setDocumentInventoryVerified] = useState(false);
  const [documentsLoading, setDocumentsLoading] = useState(true);
  const [pipeline, setPipeline] = useState([]);
  const [adminPipelineMirror, setAdminPipelineMirror] = useState(null);
  const [adminPipelineMirrorError, setAdminPipelineMirrorError] = useState("");
  const [adminPipelineMirrorLoading, setAdminPipelineMirrorLoading] = useState(false);
  const [adminNCLEXRefreshSequence, setAdminNCLEXRefreshSequence] = useState(0);
  const [adminDetails, setAdminDetails] = useState({});
  const [auditEvents, setAuditEvents] = useState([]);
  const [auditSummary, setAuditSummary] = useState({ total: 0, recruit: 0, crm: 0, fields: 0 });
  const [auditLoading, setAuditLoading] = useState(false);
  const [manualAccess, setManualAccess] = useState(null);
  const [manualAccessLoading, setManualAccessLoading] = useState(false);
  const [manualAccessBusy, setManualAccessBusy] = useState(false);
  const [manualAccessError, setManualAccessError] = useState('');
  const [manualAccessNotice, setManualAccessNotice] = useState('');
  const manualAccessVersionRef = useRef(0);
  const refreshManualAccess = async () => {
    if (!user?.email) return;
    const {adminToken}=getTokens();
    if (!adminToken) {setManualAccessError('Admin session unavailable');return;}
    const version = manualAccessVersionRef.current;
    setManualAccessLoading(true);setManualAccessError('');
    try {
      const response=await fetch(`${API_BASE}/api/admin/candidate/${encodeURIComponent(user.email)}/access-control`,{
        cache:'no-store',credentials:'include',headers:{Authorization:`AdminBearer ${adminToken}`,'x-admin-token':adminToken}
      });
      const data=await response.json().catch(()=>({}));
      if (!response.ok||!data.success) throw new Error(`${data.error||'Could not load access status'}${data.code ? ` (${data.code})` : ''}`);
      if(version===manualAccessVersionRef.current) setManualAccess(data);
    } catch(error) {if(version===manualAccessVersionRef.current) setManualAccessError(error.message||'Could not load access status');}
    finally {setManualAccessLoading(false);}
  };
  useEffect(()=>{manualAccessVersionRef.current++;setManualAccess(null);setManualAccessNotice('');setManualAccessError('');},[user?.email]);
  useEffect(()=>{if(activeTab==='audit') void refreshManualAccess();},[activeTab,user?.email]);
  const changeManualAccess=async action=>{
    if(manualAccessBusy||manualAccessLoading)return;
    const disabled=action==='disable';
    const reason=disabled?window.prompt('Reason for disabling portal access (required):',''):'';
    if(disabled && (reason===null || !reason.trim())) return;
    if(disabled && reason.trim().length<3){
      setManualAccessError('Please enter at least 3 characters for the disable reason.');
      return;
    }
    const confirmation=disabled
      ? `Disable portal access for ${user?.name || user?.email}?\n\nThis will block their sign-in and authenticated requests. Their documents and profile will remain saved.`
      : `Reinstate portal access for ${user?.name || user?.email}?\n\nThey will be able to sign in again, subject to the normal login rules.`;
    if(!window.confirm(confirmation))return;
    const {adminToken}=getTokens();
    if(!adminToken)return setManualAccessError('Admin session unavailable');
    manualAccessVersionRef.current++; // Discard any older status GET after a successful POST.
    setManualAccessBusy(true);
    setManualAccessError('');
    setManualAccessNotice('');
    try{
      const response=await fetch(`${API_BASE}/api/admin/candidate/${encodeURIComponent(user.email)}/access-control`,{
        method:'POST',credentials:'include',headers:{Authorization:`AdminBearer ${adminToken}`,
          'x-admin-token':adminToken,'Content-Type':'application/json'},body:JSON.stringify({action,reason:reason||''})
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok||data.success!==true || typeof data.disabled!=='boolean' || data.disabled!==disabled)
        throw new Error(`${data.error||'The backend did not confirm the access status change'}${data.code ? ` (${data.code})` : ''}`);
      // The POST response is authoritative: apply it immediately rather than
      // relying on another GET, which could fail during Azure load.
      setManualAccess(previous=>({
        ...(previous||{}),...data,disabled:data.disabled,
        history:[{
          action, reason:reason||null, changed_by:data.changed_by||'admin',
          changed_at:data.changed_at||new Date().toISOString()
        },...(previous?.history||[])].slice(0,20)
      }));
      const notice=disabled
        ? 'Confirmed: candidate portal access has been disabled and saved.'
        : 'Confirmed: candidate portal access has been reinstated and saved.';
      setManualAccessNotice(notice);
      toast.success(notice);
    }catch(error){
      // Never claim Disabled/Reinstated unless PostgreSQL confirmed the write.
      setManualAccessError(error.message||'Access change failed');
    }finally{setManualAccessBusy(false);}
  };
  const [docActionError, setDocActionError] = useState(null);
  const [viewingDocId, setViewingDocId] = useState(null);
  const [viewingDocument, setViewingDocument] = useState(null);
  const [documentObjectUrl, setDocumentObjectUrl] = useState(null);
  const [docxBlob, setDocxBlob] = useState(null);
  const docxPreviewRef = useRef(null);
  const [approvalBusyKey, setApprovalBusyKey] = useState(null);
  const [approvalBusyAction, setApprovalBusyAction] = useState(null);
  const [rejectingDocument, setRejectingDocument] = useState(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [historicalDecisionTarget, setHistoricalDecisionTarget] = useState(null);
  const [historicalDecision, setHistoricalDecision] = useState("");
  const [historicalEvidenceReference, setHistoricalEvidenceReference] = useState("");
  const [historicalVerified, setHistoricalVerified] = useState(false);
  const [historicalDecisionBusy, setHistoricalDecisionBusy] = useState(false);
  const [candidateExpenseReport, setCandidateExpenseReport] = useState(null);
  const [candidateExpenseReportLoading, setCandidateExpenseReportLoading] = useState(false);
  const [adminSummary, setAdminSummary] = useState(null);
  const notificationDocumentOpenedRef = useRef("");
  const documentSyncRequestedRef = useRef("");
  const summaryRefreshTimerRef = useRef(null);
  const summaryRequestRef = useRef({
    controller:null,
    inFlight:false,
    lastStartedAt:0,
    email:""
  });

  useEffect(() => {
    return () => {
      summaryRequestRef.current.controller?.abort();
      summaryRequestRef.current.inFlight = false;
      if (summaryRefreshTimerRef.current) {
        window.clearTimeout(summaryRefreshTimerRef.current);
      }
    };
  }, [user?.email]);

  useEffect(() => {
    setActiveTab(user?._initialTab || "profile");
    notificationDocumentOpenedRef.current = "";
  }, [user?.email, user?._initialTab]);


  useEffect(() => {
    return () => {
      if (documentObjectUrl) {
        try { URL.revokeObjectURL(documentObjectUrl); } catch (_) {}
      }
    };
  }, [documentObjectUrl]);

  useEffect(() => {
    const container = docxPreviewRef.current;
    if (!viewingDocument?.isDocx || !docxBlob || !container) return undefined;

    let active = true;
    container.replaceChildren();
    renderDocx(docxBlob, container, container, {
      className: 'admin-docx-preview',
      inWrapper: true,
      useBase64URL: true
    }).then(() => {
      if (active) {
        setViewingDocument(previous => previous?.isDocx
          ? { ...previous, loading: false, error: null }
          : previous);
      }
    }).catch(error => {
      console.error('[Admin Documents] DOCX preview rendering failed:', error);
      if (active) {
        setViewingDocument(previous => previous?.isDocx
          ? { ...previous, loading: false, error: 'This Word document could not be rendered.' }
          : previous);
      }
    });

    return () => { active = false; };
  }, [viewingDocument?.isDocx, docxBlob]);

  const userPendingRequests =
    Array.isArray(user?.pendingRequests)
      ? user.pendingRequests.filter(
          request =>
            request.status === "Pending Approval"
        )
      : [];

  const loadAdminSummary = useCallback(async ({ silent = false, force = false } = {}) => {
    if (!user?.email) return null;

    const requestState = summaryRequestRef.current;
    const emailKey = String(user.email).trim().toLowerCase();
    if (requestState.inFlight) return null;
    if (
      silent && !force &&
      requestState.email === emailKey &&
      Date.now() - requestState.lastStartedAt < 12_000
    ) return null;

    if (!silent) {
      // The modal already has the Users-table row and cached fields. Keep it
      // interactive while the PostgreSQL summary fills richer sections.
      setLoading(false);
      setDocActionError(null);
    }

    const { adminToken, userToken } = getTokens();
    const token = adminToken || userToken;

    if (!token) {
      if (!silent) {
        setLoading(false);
        setDocActionError("Admin session is unavailable. Please sign in again.");
      }
      return null;
    }

    const headers = {
      Accept:"application/json",
      ...(adminToken
        ? {
            Authorization:`AdminBearer ${adminToken}`,
            "x-admin-token":adminToken
          }
        : {
            Authorization:`Bearer ${userToken}`
          })
    };

    const controller = new AbortController();
    requestState.controller = controller;
    requestState.inFlight = true;
    requestState.email = emailKey;
    requestState.lastStartedAt = Date.now();
    // Azure + PostgreSQL can occasionally need longer than 4.5 seconds.
    // The local Users-row snapshot stays visible during this bounded read.
    const timeout = window.setTimeout(
      () => controller.abort(),
      16_000
    );

    try {
      const email = encodeURIComponent(user.email);
      const response = await adminReadWithRetryV103(
        `${API_BASE}/api/admin/candidate/${email}/summary?_=${Date.now()}${force ? "&refresh=1" : ""}`,
        {
          headers,
          credentials:"include",
          cache:"no-store",
          signal:controller.signal
        }
      );

      const data = await response.json().catch(() => ({}));
      if (controller.signal.aborted) return null;

      if (!response.ok || data.success !== true) {
        throw new Error(
          data.error ||
          `Candidate summary returned ${response.status}`
        );
      }

      const summary = data.summary || {};
      const summaryProfile = summary.profile || {};
      const summaryDetails = summary.adminDetails || {};
      const summaryPortal = summary.portalProfile || {};
      const summaryDocuments =
        Array.isArray(summary.documents)
          ? summary.documents
          : [];
      const summaryPipeline =
        Array.isArray(summary.pipeline)
          ? summary.pipeline
          : [];

      setAdminSummary(summary);

      setAdminDetails(previous => ({
        ...(previous || {}),
        ...summaryDetails,
        name:
          summaryDetails.name ||
          previous?.name ||
          user?.name ||
          user?.email ||
          "",
        email:user?.email || summaryDetails.email || previous?.email || ""
      }));

      setProfile(previous => ({
        ...(previous || {}),
        ...summaryProfile,
        candidateName:
          summaryProfile.candidateName ||
          summaryProfile.Candidate_Name ||
          summaryProfile.Full_Name ||
          summaryDetails.name ||
          user?.name ||
          previous?.candidateName ||
          "",
        email:
          summaryProfile.email ||
          summaryProfile.Email ||
          user?.email ||
          previous?.email ||
          "",
        orientationStartDate:
          summaryDetails?.submittedDates?.orientationStartDate ||
          user?.orientationStartDate ||
          previous?.orientationStartDate ||
          null,
        independentFloorStartDate:
          summaryDetails?.submittedDates?.independentFloorStartDate ||
          user?.independentFloorStartDate ||
          previous?.independentFloorStartDate ||
          null
      }));

      setPortalProfile(previous => ({
        ...previous,
        ...summaryPortal,
        travelSummary:{...(previous?.travelSummary||{}),...(summaryPortal.travelSummary||{})},
        travelDependants:
          Array.isArray(summaryPortal.travelDependants)
            ? summaryPortal.travelDependants
            : [],
        dependants:
          Array.isArray(summaryPortal.dependants)
            ? summaryPortal.dependants
            : (previous?.dependants||[])
      }));
      setPortalProfileLoading(false);

      setPipeline(previous => previous.some(stage => stage?._admin_mirror_v182 === true)
        ? previous : summaryPipeline);

      if (summaryDocuments.length) setDocuments(previous => {
        // Summary is a secondary view and must not replace a richer document
        // inventory that already has real filenames and identifiers.
        if (previous.length) return previous;
        const stable = preserveAdminApprovalsV111(summaryDocuments, previous, user.email);
        if (stable.length) writeAdminDocumentCache(user.email, stable);
        return stable;
      });
      if (summaryDocuments.length) {
        // Cache update occurs inside functional state update to preserve approvals.
        setDocumentsLoading(false);
      } else {
        // User requirement: never show a terminal "No documents" state.
        setDocumentsLoading(true);
      }

      setCandidateExpenseReport(summary.expenseReport || null);
      setCandidateExpenseReportLoading(false);

      // Candidate-open is a single PostgreSQL/cache request. Do not schedule
      // two more summary fetches when Zoho enrichment runs in the background.
      // The operator can explicitly refresh from the modal toolbar.

      setLoading(false);
      return summary;
    } catch (error) {
      if (controller.signal.aborted) {
        // Navigation or a bounded timeout must not trigger more network calls.
        if (error?.name !== "AbortError") {
          console.warn("[Admin Summary] Request cancelled:", error);
        }
        return null;
      }
      console.warn("[Admin Summary] Failed:", error);

      // Keep the modal usable with the already-loaded Users-row data.
      setAdminDetails(previous => ({
        ...(previous || {}),
        name:previous?.name || user?.name || user?.email || "",
        email:previous?.email || user?.email || "",
        status:previous?.status || user?.status || null,
        lastLogin:previous?.lastLogin || user?.lastLogin || null
      }));

      setProfile(previous => ({
        ...(previous || {}),
        email:previous?.email || user?.email || "",
        candidateName:
          previous?.candidateName ||
          user?.name ||
          user?.email ||
          ""
      }));

      if (!silent || force) {
        setDocActionError(
          error?.message || "Candidate details could not be refreshed. Existing data remains visible."
        );
      }

      setLoading(false);
      return null;
    } finally {
      window.clearTimeout(timeout);
      if (summaryRequestRef.current.controller === controller) {
        summaryRequestRef.current.inFlight = false;
        summaryRequestRef.current.controller = null;
      }
    }
  }, [user?.email, user?.name, user?.status, user?.lastLogin]);

  // v182: load exact candidate-visible persisted stages on Pipeline tab only.
  // Never call candidate /api/pipeline/get with admin credentials: that endpoint
  // can initialize/sync stages and is intentionally candidate-authenticated.
  useEffect(() => {
    if (activeTab !== "pipeline" || !user?.email) return undefined;
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    const fetchMirror = async () => {
      const {adminToken} = getTokens();
      if (!adminToken) { setAdminPipelineMirrorError("Admin session unavailable."); return; }
      setAdminPipelineMirrorLoading(true);
      setAdminPipelineMirrorError("");
      try {
        const response = await fetch(`${API_BASE}/api/admin/candidate/${encodeURIComponent(user.email)}/pipeline-snapshot`,{
          credentials:"include",cache:"no-store",signal:controller.signal,
          headers:{Authorization:`AdminBearer ${adminToken}`,"x-admin-token":adminToken,Accept:"application/json"}
        });
        const data = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (!response.ok || data.success !== true || data.snapshot_complete !== true || !Array.isArray(data.stages) || !data.stages.length) {
          throw new Error(data.error || "Candidate pipeline snapshot has not been verified.");
        }
        const merged=mergeAdminPipelineNclexEvidence(data,profile);
        setAdminPipelineMirror(merged);
        setPipeline(merged.stages);
      } catch(error) {
        if (!cancelled) setAdminPipelineMirrorError(error?.name === "AbortError"
          ? "Pipeline snapshot timed out; saved summary is still available."
          : (error?.message || "Pipeline snapshot is unavailable."));
      } finally {
        if (!cancelled) setAdminPipelineMirrorLoading(false);
      }
    };
    void fetchMirror();
    return () => {cancelled=true;controller.abort();window.clearTimeout(timer);};
  }, [activeTab,user?.email,adminNCLEXRefreshSequence]);

  // One local PostgreSQL request is the only automatic candidate-open request.
  useEffect(() => {
    if (!user?.email) return undefined;

    setActiveTab(user?._initialTab || "profile");
    notificationDocumentOpenedRef.current = "";
    documentSyncRequestedRef.current = "";
    setAdminSummary(null);
    setAdminPipelineMirror(null);
    setAdminPipelineMirrorError("");
    setPipeline([]);
    setDocumentPendingCount(null);
    setDocumentInventoryVerified(false);

    const documentEmail = String(user.email).trim().toLowerCase();
    const sameDocumentCandidate = displayedDocumentCandidateRef.current === documentEmail;
    displayedDocumentCandidateRef.current = documentEmail;
    const cachedDocuments = readAdminDocumentCache(user.email);
    if (Array.isArray(cachedDocuments) && cachedDocuments.length) {
      setDocuments(previous => sameDocumentCandidate && previous.length
        ? mergeAdminDocumentInventoryV191(previous,cachedDocuments,user.email)
        : cachedDocuments);
      setDocumentsLoading(false);
    } else if (!sameDocumentCandidate) {
      // Clear ONLY when switching to a different candidate to avoid leaking
      // another candidate's files. Reopening the same RN keeps visible cards.
      setDocuments([]);
      setDocumentsLoading(true);
    } else {
      setDocuments(previous => previous);
      setDocumentsLoading(false);
    }

    setAdminDetails(previous => ({
      ...(previous || {}),
      name:previous?.name || user?.name || user?.email || "",
      email:user?.email || previous?.email || "",
      status:user?.status ?? previous?.status ?? null,
      lastLogin:user?.lastLogin ?? previous?.lastLogin ?? null
    }));

    setProfile(previous => ({
      ...(previous || {}),
      email:user?.email || previous?.email || "",
      candidateName:user?.name || previous?.candidateName || ""
    }));

    // Fetch summary on other tabs. Documents has its own bounded metadata endpoint;
    // competing summary reads previously delayed document cards and Azure.
    if ((user?._initialTab || 'profile') !== 'documents')
      void loadAdminSummary({ silent:false });
    else setLoading(false);

    const refreshSummary = event => {
      const updatedEmail = String(event?.detail?.email || "").trim().toLowerCase();
      if (updatedEmail && updatedEmail !== String(user.email).trim().toLowerCase()) return;
      // Global admin notifications often occur for other candidates. Without a
      // candidate email they must not trigger a fresh detail fetch here.
      if (event?.type === "admin-data-updated" && !updatedEmail) return;
      if (summaryRefreshTimerRef.current) {
        window.clearTimeout(summaryRefreshTimerRef.current);
      }
      summaryRefreshTimerRef.current =
        window.setTimeout(
          () => void loadAdminSummary({ silent:true }),
          900
        );
    };

    window.addEventListener("documents-updated", refreshSummary);
    window.addEventListener("pipeline-updated", refreshSummary);
    window.addEventListener("admin-data-updated", refreshSummary);
    window.addEventListener("candidate-data-updated", refreshSummary);

    return () => {
      if (summaryRefreshTimerRef.current) {
        window.clearTimeout(summaryRefreshTimerRef.current);
      }
      window.removeEventListener("documents-updated", refreshSummary);
      window.removeEventListener("pipeline-updated", refreshSummary);
      window.removeEventListener("admin-data-updated", refreshSummary);
      window.removeEventListener("candidate-data-updated", refreshSummary);
    };
  }, [user?.email, user?._initialTab, loadAdminSummary]);

  useEffect(() => {
    if (activeTab !== 'documents' && user?.email && !adminSummary && !summaryRequestRef.current.inFlight)
      void loadAdminSummary({silent:true});
  },[activeTab,user?.email,adminSummary,loadAdminSummary]);

  // v172: A 202 indicates that the bounded PostgreSQL inventory read is still
  // running, NOT that the candidate has zero documents. Retry a few GETs only;
  // never start Zoho sync or mutate a pending upload from this effect.
  useEffect(() => {
    if (activeTab !== 'documents' || !user?.email) return undefined;
    let cancelled=false;
    const controller=new AbortController();
    let retryTimer=null;
    const {adminToken,userToken}=getTokens();
    const headers={Accept:'application/json',
      ...(adminToken ? {Authorization:`AdminBearer ${adminToken}`,'x-admin-token':adminToken}
        : userToken ? {Authorization:`Bearer ${userToken}`} : {})};
    const cached=readAdminDocumentCache(user.email);
    if (Array.isArray(cached) && cached.length) {
      setDocuments(previous=>previous.length
        ? mergeAdminDocumentInventoryV191(previous,cached,user.email)
        : preserveAdminApprovalsV111(cached,previous,user.email));
      setDocumentsLoading(false);
    } else {
      // On a refresh/re-render, retain the already displayed files.
      // Loading indication is shown only if no inventory has ever arrived.
      setDocuments(previous=>previous);
      setDocumentsLoading(previous=>previous);
    }
    setDocumentPendingCount(null);
    setDocumentInventoryVerified(false);
    setDocActionError(null);
    const wait=ms=>new Promise(resolve=>{retryTimer=window.setTimeout(resolve,ms);});
    const fetchMetadata=async()=>{
      // Max four metadata reads per tab open (initial + 3 bounded retries).
      // HTTP 202 and 503 with Retry-After only; no rapid request loop.
      for(let attempt=0;attempt<4 && !cancelled;attempt++){
        try {
          const response=await fetch(`${API_BASE}/api/admin/documents/${encodeURIComponent(user.email)}?snapshot=1`,
            {headers,credentials:'include',cache:'no-store',signal:controller.signal});
          const data=await response.json().catch(()=>({}));
          if(cancelled)return;
          if(data.count_verified===true && Number.isFinite(Number(data.pending_count)))
            setDocumentPendingCount(Number(data.pending_count));
          if(response.ok && data.success===true && Array.isArray(data.documents)) {
            if(data.documents.length) {
              setDocumentInventoryVerified(true);
              setDocuments(previous=>{
                const stable=mergeAdminDocumentInventoryV191(previous,data.documents,user.email);
                if(stable.length)writeAdminDocumentCache(user.email,stable);
                return stable;
              });
              setDocumentsLoading(false);
              return;
            }
            if(data.emptyVerified===true && data.count_verified===true) {
              // This verifies the saved submission query, NOT a complete Zoho
              // inventory (Candidates/CustomModule1/Applications may still load).
              // Keep existing cards rather than flashing zero during refresh.
              setDocumentInventoryVerified(true);
              setDocumentsLoading(false);
              return;
            }
          }
          if(![202,503,429].includes(response.status) && response.ok!==true)
            throw new Error(data.error||`Document metadata HTTP ${response.status}`);
          if(![202,503,429].includes(response.status) && response.ok===true)
            throw new Error('PostgreSQL has not verified the document inventory.');
          if(attempt===3)throw new Error(data.error||'Document records are still being loaded from PostgreSQL. Recruit discovery runs automatically.');
          const suggested=Number(response.headers.get('Retry-After'));
          await wait(Number.isFinite(suggested)&&suggested>0?Math.min(6000,suggested*1000):2500);
        } catch(error) {
          if(cancelled||error?.name==='AbortError')return;
          if(attempt<3 && /network|fetch|timeout/i.test(String(error?.message||''))) {
            await wait(2500);continue;
          }
          setDocActionError(error?.message||'Document metadata is temporarily unavailable. Existing files remain visible.');
          setDocumentsLoading(false);
          return;
        }
      }
      if(!cancelled) setDocumentsLoading(false);
    };
    void fetchMetadata();
    return ()=>{
      cancelled=true;controller.abort();
      if(retryTimer!==null)window.clearTimeout(retryTimer);
    };
  },[activeTab,user?.email]);

  // v189: Admin Documents are local-first. When the tab opens, discover provider
  // attachments in the background using the existing authenticated, single-worker
  // Recruit sync endpoint. No per-card calls, and no sync triggered by a render.
  // Only provider METADATA is synchronized; approval actions remain separate.
  useEffect(() => {
    if(activeTab!=='documents'||!user?.email)return undefined;
    const email=String(user.email).trim().toLowerCase();
    const throttleKey=`icp_admin_recruit_auto_v189:${email}`;
    let cancelled=false;
    let timeoutId=null;
    const controller=new AbortController();
    const {adminToken}=getTokens();
    if(!adminToken)return undefined;
    const headers={Authorization:`AdminBearer ${adminToken}`,
      'x-admin-token':adminToken,Accept:'application/json'};
    const readLast=()=>{
      try{return Number(window.sessionStorage.getItem(throttleKey)||0);}catch{return 0;}
    };
    const writeLast=()=>{
      try{window.sessionStorage.setItem(throttleKey,String(Date.now()));}catch{}
    };
    // Reduce repeated calls on tab re-opens. A new browser session may refresh.
    if(Date.now()-readLast()<5*60*1000)return undefined;
    const loadZoho=async()=>{
      for(let attempt=0;attempt<3&&!cancelled;attempt++){
        try{
          // A 60-second abort is a client safety guard, not a backend cancellation.
          timeoutId=window.setTimeout(()=>controller.abort(),60000);
          const response=await fetch(`${API_BASE}/api/admin/documents/${encodeURIComponent(email)}/sync-recruit`,{
            method:'POST',credentials:'include',cache:'no-store',headers,signal:controller.signal});
          if(timeoutId!==null){window.clearTimeout(timeoutId);timeoutId=null;}
          const body=await response.json().catch(()=>({}));
          if(cancelled)return;
          if(response.status===429){
            if(attempt===2){setDocActionError('Zoho document sync is busy. Saved documents remain available. Reopen this candidate later.');return;}
            await new Promise(resolve=>{timeoutId=window.setTimeout(resolve,11000);});
            continue;
          }
          if(!response.ok||body.success!==true){
            const details=Object.entries(body.byModule||{}).map(([name,info])=>
              `${name}: ${(info?.errors||[]).join('; ')}`).filter(item=>!item.endsWith(': ')).join(' | ');
            setDocActionError(`${body.error||'Zoho Recruit/CRM documents unavailable'}${body.code==='DOCUMENT_INVENTORY_NOT_SAVED'?' (Database inventory persistence needs repair before approvals can work.)':''}${details?` — ${details}`:''}`);
            return;
          }
          writeLast();
          if(Array.isArray(body.documents)&&body.documents.length){
            setDocuments(previous=>{
              const next=mergeAdminDocumentInventoryV191(previous,body.documents,email);
              if(next.length)writeAdminDocumentCache(email,next);
              return next;
            });
          }
          // Fetch PostgreSQL's authoritative inventory after sync. Do not
          // replace a nonempty list with an unverified empty response.
          const fresh=await fetch(`${API_BASE}/api/admin/documents/${encodeURIComponent(email)}?snapshot=1`,{
            headers,credentials:'include',cache:'no-store',signal:controller.signal});
          const snapshot=await fresh.json().catch(()=>({}));
          if(!cancelled&&fresh.ok&&snapshot.success===true&&Array.isArray(snapshot.documents)){
            if(snapshot.documents.length){
              setDocuments(previous=>{
                const next=mergeAdminDocumentInventoryV191(previous,snapshot.documents,email);
                writeAdminDocumentCache(email,next);return next;
              });
              setDocumentInventoryVerified(true);
            }
            if(snapshot.count_verified===true&&Number.isFinite(Number(snapshot.pending_count)))
              setDocumentPendingCount(Number(snapshot.pending_count));
          }
          const summary=Object.entries(body.byModule||{}).map(([name,info])=>
            `${name}: ${Number(info?.attachments||0)} file(s)${info?.errors?.length?' (partial/unavailable)':''}`).join(' | ');
          if(!cancelled&&(body.partial||!body.discovered))setDocActionError(
            `Zoho document check: ${summary||'No linked attachments discovered'}. Verify Recruit/CRM record links or API permissions if files are missing.`);
          return;
        }catch(error){
          if(cancelled)return;
          if(error?.name==='AbortError'){
            setDocActionError('Recruit attachment discovery timed out. Saved documents remain visible; reopen later to retry.');return;
          }
          if(attempt===2)setDocActionError('Recruit attachment discovery failed; saved documents remain visible.');
        }
      }
    };
    void loadZoho();
    return ()=>{
      cancelled=true;controller.abort();
      if(timeoutId!==null)window.clearTimeout(timeoutId);
    };
  },[activeTab,user?.email]);

  // Audit history is potentially hundreds of rows. Load it only when Admin
  // actually opens the Field Audit tab.
  useEffect(() => {
    if (activeTab !== "audit" || !user?.email) {
      return undefined;
    }

    let cancelled = false;
    setAuditLoading(true);

    const loadAudit = async () => {
      try {
        const { adminToken, userToken } = getTokens();
        const headers = {
          Accept:"application/json",
          ...(adminToken
            ? {
                Authorization:`AdminBearer ${adminToken}`,
                "x-admin-token":adminToken
              }
            : userToken
              ? { Authorization:`Bearer ${userToken}` }
              : {})
        };

        const response = await fetch(
          `${API_BASE}/api/admin/candidate/${encodeURIComponent(user.email)}/audit?limit=250`,
          {
            headers,
            credentials:"include",
            cache:"no-store"
          }
        );

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            data.error ||
            `Audit endpoint returned ${response.status}`
          );
        }

        if (!cancelled) {
          setAuditEvents(
            Array.isArray(data?.events)
              ? data.events
              : []
          );
          setAuditSummary(
            data?.summary ||
            { total:0, recruit:0, crm:0, fields:0 }
          );
        }
      } catch (error) {
        console.warn("Unable to load candidate field audit:", error);
        if (!cancelled) {
          setAuditEvents([]);
          setAuditSummary({
            total:0,
            recruit:0,
            crm:0,
            fields:0
          });
        }
      } finally {
        if (!cancelled) setAuditLoading(false);
      }
    };

    void loadAudit();

    return () => {
      cancelled = true;
    };
  }, [activeTab, user?.email]);


  const handleViewDocument = async (doc) => {
    // Prefer the portal's staged copy whenever it exists. It opens immediately
    // from PostgreSQL and avoids a fragile Zoho round-trip for review.
    const hasPortalCopy = Boolean(String(doc?.pending_upload_id || "").trim());
    const source = hasPortalCopy ? "pending" : String(doc?.source || '').trim().toLowerCase();
    const isCrmDocument = source === "crm" || source.includes("crm");
    const isRecruitFieldDocument = source === "recruit_field" || doc?.recruit_field_upload === true;
    const docId = hasPortalCopy
      ? doc.pending_upload_id
      : isCrmDocument
      ? (doc?.crm_file_id || doc?.crm_attachment_id || doc?.attachment_id || doc?.document_id || doc?.id)
      : isRecruitFieldDocument
        ? (doc?.recruit_file_id || doc?.recruit_attachment_id || doc?.attachment_id || doc?.document_id || doc?.id)
        : source === 'custommodule1'
          ? (doc?.recruit_custom_module1_attachment_id || doc?.attachment_id || doc?.document_id || doc?.id)
          : source === 'pending'
            ? (doc?.pending_upload_id || doc?.attachment_id || doc?.id)
            : (doc?.recruit_attachment_id || doc?.attachment_id || doc?.document_id || doc?.id);

    if (!docId) {
      setDocActionError("This document has no downloadable ID.");
      return;
    }

    // Admin document viewing is based on the document's Zoho record ID, not
    // the logged-in candidate email. The admin may be viewing another user's
    // document, so do not block opening just because the admin has no candidate email.
    const candidateEmail = String(
      doc?.candidate_email ||
      doc?.email ||
      user?.email ||
      ""
    ).trim();

    const { adminToken, userToken } = getTokens();
    if (!adminToken && !userToken) {
      setDocActionError("Admin session is unavailable. Please sign in again.");
      return;
    }

    if (documentObjectUrl) {
      try { URL.revokeObjectURL(documentObjectUrl); } catch (_) {}
      setDocumentObjectUrl(null);
    }
    setDocxBlob(null);
    setDocActionError(null);
    setViewingDocId(docId);
    const documentName = adminDocRealNameV135(doc);
    setViewingDocument({
      name: documentName,
      type: String(doc?.file_type || "").toLowerCase(),
      loading: true
    });

    try {
      const isPendingDocument = source === "pending";
      const query = new URLSearchParams({
        source,
        download: "false",
        name: documentName || `document-${docId}`
      });
      if (candidateEmail) query.set("email", candidateEmail);

      if (isCrmDocument) {
        const dealId = doc?.deal_id || doc?.crm_record_id || doc?.crm_deal_id || "";
        if (dealId) query.set("crmRecordId", String(dealId));
        if (doc?.crm_field_api_name) query.set("field", String(doc.crm_field_api_name));
        if (doc?.crm_file_upload_field === true || doc?.field_upload === true) query.set("fieldUpload", "true");
        if (doc?.crm_file_id) query.set("fileId", String(doc.crm_file_id));
        if (doc?.crm_file_attachment_id) query.set("attachmentId", String(doc.crm_file_attachment_id));
        if (doc?.crm_file_download_url) query.set("fieldDownloadUrl", String(doc.crm_file_download_url));
      } else if (isRecruitFieldDocument) {
        const candidateId = doc?.candidate_id || doc?.recruit_record_id || doc?.recruit_candidate_id || "";
        if (candidateId) query.set("recruitRecordId", String(candidateId));
        if (doc?.recruit_field_api_name) query.set("recruitField", String(doc.recruit_field_api_name));
        query.set("recruitFieldUpload", "true");
        if (doc?.recruit_field_download_url) query.set("recruitFieldDownloadUrl", String(doc.recruit_field_download_url));
      } else if (source === "application") {
        const appId=doc?.recruit_application_record_id || doc?.recruit_record_id || doc?.candidate_id || "";
        if (appId) query.set("recruitRecordId",String(appId));
      } else if (source === "custommodule1" || doc?.custom_module1_record_id || doc?.recruit_custom_module1_record_id) {
        const customModule1Id =
          doc?.custom_module1_record_id ||
          doc?.recruit_custom_module1_record_id ||
          doc?.candidate_id ||
          doc?.recruit_record_id ||
          "";
        if (customModule1Id) query.set("customModule1RecordId", String(customModule1Id));
      } else if (!isPendingDocument) {
        const candidateId = doc?.candidate_id || doc?.recruit_record_id || doc?.recruit_candidate_id || "";
        if (candidateId) query.set("recruitRecordId", String(candidateId));
      }

      const headers = adminToken
        ? { Authorization: `AdminBearer ${adminToken}`, "x-admin-token": adminToken }
        : { Authorization: `Bearer ${userToken}` };

      // v135: The old direct /api/admin/zoho/document route was not registered.
      // Use the authenticated download route once, without a failed preliminary fetch.

      // Field-upload files can be returned from a direct Zoho download URL.
      // Give the backend enough time for larger documents, while retrying only
      // transient gateway/upstream failures. The old 45s hard abort made a
      // valid field document look like a permanent "server took too long" error.
      let response = null;
      let lastError = null;
      for (let attempt = 0; attempt < 1; attempt += 1) {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 30000);
        try {
          response = await fetch(
            `${API_BASE}/api/admin/documents/download/${encodeURIComponent(String(docId))}?${query.toString()}`,
            { method: "GET", headers, credentials: "include", cache: "no-store", signal: controller.signal }
          );
          if (response.ok) break;

          let detail = "";
          try {
            const payload = await response.clone().json();
            detail = payload?.error ? `: ${payload.error}` : "";
          } catch (_) {}
          lastError = new Error(`Server returned ${response.status}${detail}`);
          if (![408, 429, 502, 503, 504].includes(response.status) || attempt === 1) break;
          await new Promise(resolve => window.setTimeout(resolve, 750));
        } catch (error) {
          lastError = error;
          if (error?.name !== "AbortError" || attempt === 1) break;
          await new Promise(resolve => window.setTimeout(resolve, 750));
        } finally {
          window.clearTimeout(timeout);
        }
      }

      if (!response?.ok) {
        throw lastError || new Error("Unable to load the document.");
      }

      const blob = await response.blob();
      if (!blob || blob.size === 0) throw new Error("The server returned an empty document.");

      const documentType = String(blob.type || doc?.file_type || "application/octet-stream").toLowerCase();
      const isDocx = /\.docx$/i.test(documentName) || documentType.includes("wordprocessingml");

      if (isDocx) {
        setDocxBlob(blob);
        setViewingDocument({ name: documentName, type: documentType, loading: true, isDocx: true });
      } else {
        const objectUrl = URL.createObjectURL(blob);
        setDocumentObjectUrl(objectUrl);
        setViewingDocument({ name: documentName, type: documentType, loading: false, isDocx: false });
      }
    } catch (error) {
      console.error("[Admin Documents] Failed to open document in app:", error);
      setViewingDocument(null);
      setDocActionError(
        `Couldn't open "${documentName}". ${error?.name === "AbortError" ? "The document provider did not respond within 30 seconds." : (error?.message || "Unable to load the document.")}`
      );
    } finally {
      setViewingDocId(null);
    }
  };


  const closeDocumentViewer = () => {
    if (documentObjectUrl) {
      try { URL.revokeObjectURL(documentObjectUrl); } catch (_) {}
    }
    setDocumentObjectUrl(null);
    setDocxBlob(null);
    setViewingDocument(null);
  };



  // Notification fast path: when Admin opens a document notification, switch to
  // Candidate Documents immediately and paint the candidate's cached inventory
  // before any CRM/Recruit refresh completes.
  useEffect(() => {
    const target = user?._notificationDocument;
    if (!target || !user?.email) return;

    // Do this synchronously from selected notification state: the user should
    // land on Candidate Documents, never Profile, while data hydrates.
    setActiveTab("documents");

    const cached = readAdminDocumentCache(user.email);
    if (Array.isArray(cached) && cached.length) {
      setDocuments(cached);
    } else if (target && typeof target === "object") {
      // The notification already identifies the document. Render that row now;
      // the full candidate inventory hydrates independently.
      setDocuments([target]);
    } else {
      setDocuments(previous => previous);
    }
    // The notification can identify a target row, but the complete inventory
    // still needs to hydrate. Keep the loading state active until documents arrive.
    setDocumentsLoading(true);
  }, [user?.email, user?._notificationDocument]);

  const getDocumentApprovalKey = doc =>
    String(
      doc?.approval_key ||
      [
        doc?.source || "unknown",
        doc?.crm_field_api_name || "",
        doc?.pending_upload_id ||
          doc?.attachment_id ||
          doc?.id ||
          doc?.document_id ||
          ""
      ].join(":")
    ).trim();

  // v190: Provider file is already in Zoho; this is a NEW local review,
  // not the staged submission approval job and not historical reconciliation.
  const reviewOnFileDocument = async (doc, action, selectedReason = '') => {
    setDocActionError('Existing Zoho CRM/Recruit attachments are view-only. No approval or rejection is required.');
    return;
    if(adminDocStatusV135(doc)!=='on_file_unverified') {
      setDocActionError('Document already has a decision or an approval job. No new action sent.');return;
    }
    if(action==='reject'&&!selectedReason){
      setRejectingDocument(doc);setRejectionReason('');return;
    }
    const source=String(doc.source||'').toLowerCase();
    const record_id=String(source==='custommodule1'?(doc.recruit_custom_module1_record_id||doc.custom_module1_record_id||doc.recruit_record_id):
      source==='application'?(doc.recruit_application_record_id||doc.recruit_record_id):
      source==='crm'?(doc.crm_record_id||doc.deal_id):
      (doc.recruit_record_id||doc.recruit_candidate_id||doc.candidate_id)||'');
    const attachment_id=String(source==='custommodule1'?(doc.recruit_custom_module1_attachment_id||doc.attachment_id):
      source==='crm'?(doc.crm_attachment_id||doc.attachment_id):
      (doc.recruit_attachment_id||doc.attachment_id)||'');
    if(!['recruit','custommodule1','application','crm'].includes(source)||
       !/^\d+$/.test(record_id)||!/^\d+$/.test(attachment_id)){
      setDocActionError('Zoho attachment metadata is incomplete. Cannot safely review this file.');return;
    }
    const lock=`onfile:${String(user.email).toLowerCase()}:${source}:${record_id}:${attachment_id}`;
    if(adminV109ApprovalInFlight.has(lock))return;
    const {adminToken}=getTokens();
    if(!adminToken){setDocActionError('Admin session expired. Sign in again.');return;}
    adminV109ApprovalInFlight.add(lock);
    setApprovalBusyKey(lock);setApprovalBusyAction(action);setDocActionError(null);
    try{
      const response=await fetch(`${API_BASE}/api/admin/documents/${encodeURIComponent(user.email)}/review-on-file`,{
        method:'POST',credentials:'include',cache:'no-store',
        headers:{Authorization:`AdminBearer ${adminToken}`,'x-admin-token':adminToken,'Content-Type':'application/json'},
        body:JSON.stringify({source,record_id,attachment_id,action,reason:selectedReason})
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok||result.success!==true)throw new Error(result.error||`Review returned HTTP ${response.status}`);
      const nextStatus=result.approval_status;
      setDocuments(previous=>{
        const next=previous.map(item=>{
          const itemSource=String(item.source||'').toLowerCase();
          const itemRec=String(itemSource==='custommodule1'?(item.recruit_custom_module1_record_id||item.custom_module1_record_id||item.recruit_record_id):
            itemSource==='application'?(item.recruit_application_record_id||item.recruit_record_id):
            itemSource==='crm'?(item.crm_record_id||item.deal_id):
            (item.recruit_record_id||item.recruit_candidate_id||item.candidate_id)||'');
          const itemFile=String(itemSource==='custommodule1'?(item.recruit_custom_module1_attachment_id||item.attachment_id):
            itemSource==='crm'?(item.crm_attachment_id||item.attachment_id):
            (item.recruit_attachment_id||item.attachment_id)||'');
          if(itemSource!==source||itemRec!==record_id||itemFile!==attachment_id)return item;
          return {...item,approval_status:nextStatus,already_approved:nextStatus==='approved',
            approval_required:false,approval_key:result.approval_key,
            decision_origin:'admin_new_on_file_review',
            rejection_reason:nextStatus==='rejected'?selectedReason:null};
        });
        writeAdminDocumentCache(user.email,next);return next;
      });
      setRejectingDocument(null);setRejectionReason('');
      toast.success(nextStatus==='approved'?'Document review approved':'Document review rejected');
    }catch(error){setDocActionError(error?.message||'Could not record review. No Zoho upload was started.');}
    finally{adminV109ApprovalInFlight.delete(lock);setApprovalBusyKey(null);setApprovalBusyAction(null);}
  };

  const updateDocumentApproval = async (
    doc,
    action,
    selectedReason = ""
  ) => {
    if (!adminCandidateUploadReviewV194(doc)) {
      setDocActionError('Only candidate-uploaded pending documents can be approved or rejected. Zoho documents are view-only.');
      return;
    }
    const approvalKey = getDocumentApprovalKey(doc);
    if (adminDocStatusV135(doc) !== 'pending') {
      setDocActionError('This document already has a decision or requires reconciliation. No new action was sent.');
      return;
    }
    if (!doc?.approval_key && !doc?.pending_upload_id &&
        !doc?.attachment_id && !doc?.id && !doc?.document_id) {
      setDocActionError('This document has no stable submission ID. No action was sent.');
      return;
    }

    if (!approvalKey) {
      setDocActionError(
        "This document has no approval identifier."
      );
      return;
    }

    if (action === "reject" && !selectedReason) {
      setRejectingDocument(doc);
      setRejectionReason("");
      return;
    }

    const reason = action === "reject" ? selectedReason : "";

    if (
      action === "reject" &&
      !reason.trim()
    ) {
      return;
    }

    const submissionLock = `${String(user.email || "").toLowerCase()}::${approvalKey}`;
    if (adminV109ApprovalInFlight.has(submissionLock)) return;
    adminV109ApprovalInFlight.add(submissionLock);
    setApprovalBusyKey(approvalKey);
    setApprovalBusyAction(action);
    setDocActionError(null);

    try {
      const { adminToken } = getTokens();
      if (!adminToken) throw new Error("Administrator session missing. Sign in again.");
      const jobUrl = `${API_BASE}/api/admin/documents/${encodeURIComponent(user.email)}/${encodeURIComponent(approvalKey)}/approval-job`;
      if (action === "approve") {
        // An already queued/accepted job must never cause a second upload.
        // If the status endpoint is unavailable, do not send a fresh POST.
        const previous = await adminV109JobStatus(jobUrl, adminToken);
        const oldJob = previous.body;
        if (previous.httpStatus === 200) {
          if (oldJob.approval_status === "approved" || oldJob.job_status === "completed") {
            setDocActionError("This document is already approved. Refresh documents to see the saved state.");
            return;
          }
          if (["queued", "running"].includes(oldJob.job_status)) {
            setDocActionError(`The approval is already ${oldJob.job_status}. It has not been submitted again. Check its status shortly.`);
            return;
          }
          if (oldJob.job_status === "needs_review" ||
              (oldJob.job_status === "failed" && oldJob.safe_to_retry !== true)) {
            setDocActionError(`Previous approval needs Zoho reconciliation. ${oldJob.job_error || "Verify attachments in all required destinations."} ${adminV109ProgressSummary(oldJob)} Do not click Approve again.`);
            return;
          }
        } else if (previous.httpStatus !== 404) {
          throw new Error(`Approval status check returned HTTP ${previous.httpStatus}. No new approval was sent; wait for the backend to reconnect.`);
        }
      }

      const controller = new AbortController();
      const approvalTimeout = window.setTimeout(
        () => controller.abort(),
        75000
      );

      let response;
      try {
        response = await fetch(
          `${API_BASE}/api/admin/documents/${encodeURIComponent(
            user.email
          )}/${encodeURIComponent(
            approvalKey
          )}/approval`,
          {
            method: "POST",
            signal:controller.signal,
            headers: {
              Authorization:
                `AdminBearer ${adminToken}`,
              "x-admin-token":
                adminToken,
              "Content-Type":
                "application/json"
            },
            credentials: "include",
            body: JSON.stringify({
            action,
            reason,
            document: {
              attachment_id:
                doc.attachment_id ||
                doc.id ||
                null,
              document_name:
                doc.document_name ||
                doc.File_Name ||
                "Document",
              source:
                doc.source ||
                "unknown",
              crm_field_api_name:
                doc.crm_field_api_name ||
                null,
              uploaded_at:
                doc.uploaded_at ||
                null,
              pending_upload_id:
                doc.pending_upload_id ||
                (String(doc.source || "").toLowerCase() === "pending"
                  ? (doc.attachment_id || doc.id || null)
                  : null),
              document_category:
                doc.document_category || doc.category_key || null,
              category_key:
                doc.category_key || doc.document_category || null,
              section:
                doc.section || null,
              document_department:
                doc.document_department || doc.section || null,
              destination:
                doc.destination || null,
              recruit_attachment_id:
                doc.recruit_attachment_id || null,
              recruit_record_id:
                doc.recruit_record_id || doc.candidate_id || null,
              crm_attachment_id:
                doc.crm_attachment_id || null,
              crm_record_id:
                doc.crm_record_id || doc.deal_id || null
              }
            })
          }
        );
      } finally {
        window.clearTimeout(approvalTimeout);
      }

      let data = await response
        .json()
        .catch(() => ({error:`Approval endpoint returned HTTP ${response.status} without a readable JSON response.`}));

      // v99: HTTP 202 means queued, NOT approved. Poll the durable job status.
      if (response.status === 202 && action === "approve") {
        let completed = false;
        for (let attempt=0; attempt<15; attempt++) {
          await new Promise(resolve => window.setTimeout(resolve, 2000));
          let job;
          try {
            const checked = await adminV109JobStatus(jobUrl,adminToken,6000);
            if (checked.httpStatus !== 200) continue;
            job = checked.body;
          } catch (_) { continue; }
          if (job.job_status === "completed" && job.approval_status === "approved") {
            data={success:true,approval_status:"approved",approved_at:job.result?.approved_at};
            completed=true; break;
          }
          if (["failed","needs_review"].includes(job.job_status))
            throw new Error([job.job_error || "Zoho approval was not confirmed.",
              job.failure_code ? `Code: ${job.failure_code}.` : "",
              Array.isArray(job.missing_targets) && job.missing_targets.length
                ? `Missing: ${job.missing_targets.join(", ")}.` : "",
              adminV109ProgressSummary(job),
              job.reconciliation_required ? "Check Zoho before retrying to avoid duplicates." : ""
            ].filter(Boolean).join(" "));
        }
        if (!completed) {
          setDocActionError("Approval queued and still processing. It is NOT approved yet. Reopen documents to check the status.");
          return;
        }
      }

      if ((!response.ok && response.status !== 202) || data.success !== true) {
        throw new Error([
          data.error || data.message || `Approval API returned HTTP ${response.status}.`,
          data.code ? `Code: ${data.code}.` : "",
          data.stage ? `Stage: ${data.stage}.` : "",
          Array.isArray(data.missing_targets) && data.missing_targets.length
            ? `Missing: ${data.missing_targets.join(", ")}.` : ""
        ].filter(Boolean).join(" "));
      }

      if (
        action === "approve" &&
        String(data.approval_status || "").toLowerCase() !== "approved"
      ) {
        throw new Error(
          data.error ||
          "The approval was not confirmed."
        );
      }

      if (
        action === "reject" &&
        String(data.approval_status || "").toLowerCase() !== "rejected"
      ) {
        throw new Error(
          data.error ||
          "The rejection was not confirmed."
        );
      }

      setDocuments(previous => {
        const resolvedAt = data.approved_at || new Date().toISOString();

        const next = previous.map(item => {
          const itemKey =
            item.approval_key ||
            [
              item.source || "unknown",
              item.crm_field_api_name || "",
              item.attachment_id || item.id || item.document_id || ""
            ].join(":");

          const sameSubmission =
            Boolean(doc.pending_upload_id) &&
            String(item.pending_upload_id || "") ===
              String(doc.pending_upload_id);

          if (itemKey !== approvalKey && !sameSubmission) return item;

          return {
            ...item,
            approval_key: approvalKey,
            approval_status: action === "approve" ? "approved" : "rejected",
            already_approved: action === "approve",
            approved_at: action === "approve" ? resolvedAt : null,
            rejected_at:
              action === "reject"
                ? (data.rejected_at || resolvedAt)
                : null,
            rejection_reason: action === "reject" ? reason : null,
            pending_upload_id:
              data.pending_upload_id ||
              item.pending_upload_id ||
              doc.pending_upload_id ||
              null
          };
        });

        // Persist the approved state immediately so reopening this candidate
        // paints the same approved card from cache without another spinner.
        writeAdminDocumentCache(user.email, next);
        return next;
      });

      // Keep Candidate Documents mounted. The backend has already completed the
      // provider routing before returning success, so there is no reason to
      // reload the whole candidate window here.
      setDocumentsLoading(false);
      if(adminDocStatusV135(doc)==='pending')
        setDocumentPendingCount(previous=>previous===null?null:Math.max(0,previous-1));
      setRejectingDocument(null);
      setRejectionReason("");

      // IMPORTANT: do not dispatch "admin-data-updated" here. This component's
      // listener treats that global event as a full refresh and was the direct
      // cause of the post-approval "Loading candidate documents..." screen.
      window.dispatchEvent(
        new CustomEvent("document-approval-updated", {
          detail: {
            email: user.email,
            approvalKey,
            action,
            pendingUploadId:
              data.pending_upload_id ||
              doc.pending_upload_id ||
              null
          }
        })
      );

      toast.success(
        action === "approve"
          ? "Document approved successfully."
          : "Document rejected successfully."
      );

      // Confirm the durable state from the fast snapshot without starting a new
      // CRM/Recruit refresh.
      window.setTimeout(async () => {
        try {
          const { adminToken: freshAdminToken } = getTokens();
          const snapshotResponse = await fetch(
            `${API_BASE}/api/admin/documents/${encodeURIComponent(user.email)}?snapshot=1&_=${Date.now()}`,
            {
              cache:"no-store",
              credentials:"include",
              headers:{
                Authorization:`AdminBearer ${freshAdminToken}`,
                "x-admin-token":freshAdminToken,
                Accept:"application/json"
              }
            }
          );
          const snapshotData = await snapshotResponse.json().catch(() => ({}));
          if(snapshotResponse.ok && snapshotData.count_verified===true &&
             Number.isFinite(Number(snapshotData.pending_count)))
            setDocumentPendingCount(Number(snapshotData.pending_count));
          if (
            snapshotResponse.ok &&
            snapshotData.success === true &&
            Array.isArray(snapshotData.documents) &&
            snapshotData.documents.length
          ) {
            setDocuments(previous => {
              const stable = mergeAdminDocumentInventoryV191(previous,snapshotData.documents,user.email);
              writeAdminDocumentCache(user.email, stable);
              return stable;
            });
          }
        } catch (_) {}
      }, 250);
    } catch (error) {
      // v106: A failed network response is NOT evidence that the approval did
      // not reach Azure. Query the durable job before offering a manual retry.
      let recoveredStatus = null;
      if (action === "approve") {
        try {
          const { adminToken } = getTokens();
          const statusUrl = `${API_BASE}/api/admin/documents/${encodeURIComponent(user.email)}/${encodeURIComponent(approvalKey)}/approval-job`;
          const checked=await adminV109JobStatus(statusUrl,adminToken,8000);
          if (checked.httpStatus === 200) recoveredStatus=checked.body;
        } catch (_) {
          // Network failure may mean the whole API instance is unavailable.
          // Do not assume an unconfirmed upload is safe to repeat.
        }
      }
      if (recoveredStatus?.job_status === "completed" && recoveredStatus?.approval_status === "approved") {
        setDocActionError("Zoho approval is confirmed. Refresh documents to view the updated status.");
        setDocumentsLoading(true);
      } else if (["queued", "running"].includes(recoveredStatus?.job_status)) {
        setDocActionError("The approval was received and is still processing. Do not submit it again; check the document status shortly.");
      } else if (recoveredStatus?.job_status === "needs_review") {
        setDocActionError(`Zoho reconciliation required: ${recoveredStatus.job_error || "upload confirmation is uncertain"}. ${adminV109ProgressSummary(recoveredStatus)} Do not retry until verified in Zoho.`);
      } else if (recoveredStatus?.job_status === "failed") {
        setDocActionError(`Approval failed: ${recoveredStatus.job_error || recoveredStatus.failure_code || "check server logs"}. ${recoveredStatus.safe_to_retry === true ? "No upload is recorded for this attempt; correct the underlying problem first." : "Verify Zoho before trying again."}`);
      } else {
        setDocActionError(
          `The approval response could not be verified (${error?.message || "network error"}). ` +
          "Do not click Approve again until the backend reconnects and the approval status has been checked."
        );
      }
    } finally {
      adminV109ApprovalInFlight.delete(submissionLock);
      setApprovalBusyKey(null);
      setApprovalBusyAction(null);
    }
  };

  useEffect(() => {
    // ReimbursementExpensesView uses the same candidate endpoint in Admin mode,
    // which guarantees exact parity with what the candidate sees.
    if (activeTab !== "expense-report") {
      setCandidateExpenseReport(null);
      setCandidateExpenseReportLoading(false);
    }
  }, [activeTab, user?.email]);

  // This is NOT the Approve button: it records a decision already verified
  // from a historical source without sending another Zoho upload.
  const recordHistoricalDecision = async () => {
    const doc=historicalDecisionTarget;
    if(!doc||historicalDecisionBusy||!historicalVerified||
       !['approved','rejected'].includes(historicalDecision)||
       historicalEvidenceReference.trim().length<12)return;
    const rawSource=String(doc.source||'').trim().toLowerCase();
    const source=rawSource==='custommodule1'||doc.recruit_custom_module1_attachment_id
      ? 'custommodule1'
      : rawSource.includes('crm')||doc.crm_attachment_id||doc.crm_file_id
        ? 'crm'
        : 'recruit';
    const provider_id=source==='crm'
      ? String(doc.crm_attachment_id||doc.crm_file_id||doc.attachment_id||'')
      : source==='custommodule1'
        ? String(doc.recruit_custom_module1_attachment_id||doc.attachment_id||'')
        : String(doc.recruit_attachment_id||doc.recruit_file_id||doc.attachment_id||'');
    const {adminToken}=getTokens();
    if(!adminToken||!provider_id){setDocActionError('Admin login or provider file ID missing.');return;}
    setHistoricalDecisionBusy(true);setDocActionError(null);
    try {
      const response=await fetch(`${API_BASE}/api/admin/documents/${encodeURIComponent(user.email)}/reconcile-historical`,{
        method:'POST',credentials:'include',cache:'no-store',
        headers:{Authorization:`AdminBearer ${adminToken}`,'x-admin-token':adminToken,'Content-Type':'application/json'},
        body:JSON.stringify({source,provider_id,decision:historicalDecision,
          evidence_reference:historicalEvidenceReference.trim(),verified_existing_decision:true})
      });
      const result=await response.json().catch(()=>({}));
      if(!response.ok||result.success!==true)throw new Error(result.error||`Verification HTTP ${response.status}`);
      setDocuments(previous=>{
        const next=previous.map(item=>{
          const src=String(item.source||'').toLowerCase();
          const id=src==='crm'?String(item.crm_attachment_id||item.crm_file_id||item.attachment_id||''):
            src==='custommodule1'?String(item.recruit_custom_module1_attachment_id||item.attachment_id||''):
              String(item.recruit_attachment_id||item.recruit_file_id||item.attachment_id||'');
          return src===source && id===provider_id?{...item,approval_status:historicalDecision,
            already_approved:historicalDecision==='approved',approval_required:false,
            decision_origin:'admin_verified_historical_evidence'}:item;
        });
        writeAdminDocumentCache(user.email,next);
        return next;
      });
      toast.success('Historical decision recorded in PostgreSQL. No Zoho upload was performed.');
      setHistoricalDecisionTarget(null);setHistoricalDecision('');
      setHistoricalEvidenceReference('');setHistoricalVerified(false);
    }catch(error){setDocActionError(error?.message||'Could not verify the historical decision.');}
    finally{setHistoricalDecisionBusy(false);}
  };

  if (!user) return null;

  // The candidate-visible /api/pipeline/get response is authoritative.
  // Never rebuild the stage list from Admin-specific configuration because that
  // can change the denominator, hidden branches, or current-stage selection.
  const adminVisiblePipeline = Array.isArray(pipeline)
    ? pipeline.filter(stage => stage?.is_deleted !== true)
    : [];

  const tabs = [
    { id: 'profile', label: 'Candidate Profile' },
    { id: 'welcome-packet', label: 'Welcome Packet' },
    { id: 'expense-report', label: 'Expense Report' },
    { id: 'pipeline', label: 'Candidate Pipeline', badge: adminVisiblePipeline.length },
    { id: 'documents', label: 'Candidate Documents', badge: documentPendingCount ?? undefined },
    { id: 'deployment', label: 'Travel & Extras' },
    { id: 'aftercare', label: 'Aftercare Dates' },
    { id: 'audit', label: 'Field Audit', badge: auditSummary.total },
    { id: 'overview', label: 'System Overview' },
  ];

  const displayStages =
    adminVisiblePipeline.filter(
      stage =>
        stage.is_gate !== true &&
        stage.non_counted_section !== true &&
        stage.hidden_from_main_flow !== true
    );

  const completedCount =
    displayStages.filter(
      stage =>
        adminStageComplete(stage)
    ).length;

  const progressPct =
    displayStages.length > 0
      ? Math.round(
          (
            completedCount /
            displayStages.length
          ) *
            100
        )
      : 0;

  const activeCategories = [
    "Hiring",
    "Immigration",
    "Deployment",
    "Aftercare"
  ];

  const authoritativeCurrentStageName =
    adminDetails?.pipelineProgress?.currentStage ||
    user?.pipeline?.currentStage ||
    adminVisiblePipeline.find(
      stage =>
        !adminStageComplete(stage) &&
        String(stage?.status || "")
          .trim()
          .toLowerCase() === "in progress"
    )?.stage_name ||
    adminVisiblePipeline.find(
      stage =>
        !adminStageComplete(stage) &&
        (
          stage?.unlocked === true ||
          stage?.is_unlocked === true ||
          stage?.source_trigger_unlocked === true ||
          stage?.nclex_unlocked === true
        )
    )?.stage_name ||
    adminVisiblePipeline.find(
      stage =>
        !adminStageComplete(stage)
    )?.stage_name ||
    null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-0 backdrop-blur-sm sm:p-4">
      {dependantAttachment && (
        <RequestAttachmentViewer
          document={dependantAttachment}
          onClose={() => setDependantAttachment(null)}
        />
      )}

      {historicalDecisionTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-gray-900">Record verified historical decision</h3>
            <p className="mt-2 text-sm text-gray-600">This file is already on CRM/Recruit, but no historical Admin decision was found. Verify the original decision first. This action updates the PostgreSQL decision ledger only; it does not upload anything to Zoho.</p>
            <p className="mt-2 break-all text-xs font-semibold">{adminDocRealNameV135(historicalDecisionTarget)}</p>
            <label className="mt-4 block text-sm font-semibold">Verified original decision</label>
            <select value={historicalDecision} onChange={event=>setHistoricalDecision(event.target.value)} className="mt-1 w-full rounded-lg border p-2 text-sm">
              <option value="">Choose only after checking evidence</option>
              <option value="approved">Previously approved</option>
              <option value="rejected">Previously rejected</option>
            </select>
            <label className="mt-4 block text-sm font-semibold">Evidence reference / audit note</label>
            <textarea rows={3} maxLength={500} value={historicalEvidenceReference}
              onChange={event=>setHistoricalEvidenceReference(event.target.value)}
              placeholder="Where did you verify the original decision? (at least 12 characters)"
              className="mt-1 w-full rounded-lg border p-2 text-sm" />
            <label className="mt-3 flex gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={historicalVerified} onChange={event=>setHistoricalVerified(event.target.checked)} />
              I personally verified this document's existing decision from a trustworthy record.
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={historicalDecisionBusy} onClick={()=>{setHistoricalDecisionTarget(null);setHistoricalDecision('');setHistoricalEvidenceReference('');setHistoricalVerified(false);}}
                className="rounded-lg border px-4 py-2 text-sm font-semibold">Cancel</button>
              <button type="button" disabled={historicalDecisionBusy||!historicalVerified||!historicalDecision||historicalEvidenceReference.trim().length<12}
                onClick={()=>void recordHistoricalDecision()}
                className="rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {historicalDecisionBusy?'Recording…':'Record verified decision'}
              </button>
            </div>
          </div>
        </div>
      )}
      {rejectingDocument && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-gray-900">Reject document</h2>
            <p className="mt-2 text-sm text-gray-600">
              Select the reason that should be sent to the candidate.
            </p>
            <label className="mt-5 block text-sm font-semibold text-gray-900" htmlFor="document-rejection-reason">
              Reason for rejection
            </label>
            <select
              id="document-rejection-reason"
              value={rejectionReason}
              onChange={event => setRejectionReason(event.target.value)}
              className="mt-2 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900"
            >
              <option value="">Select a reason</option>
              {ADMIN_DOCUMENT_REJECTION_REASONS.map(reason => (
                <option key={reason.value} value={`${reason.label} - ${reason.description}`}>
                  {reason.label} - {reason.description}
                </option>
              ))}
            </select>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => { setRejectingDocument(null); setRejectionReason(""); }}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!rejectionReason || Boolean(approvalBusyKey)}
                onClick={() => updateDocumentApproval(rejectingDocument, "reject", rejectionReason)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {approvalBusyKey && approvalBusyAction === "reject" ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Rejecting…
                  </span>
                ) : "Reject document"}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="flex h-[100dvh] w-full max-w-5xl flex-col overflow-hidden bg-gray-50 shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-2xl">
        {userPendingRequests.length > 0 && (
          <div className="border-b border-amber-200 bg-amber-50 px-6 py-3">
            <p className="text-sm font-bold text-amber-900">
              {userPendingRequests.length} request{userPendingRequests.length === 1 ? "" : "s"} awaiting approval
            </p>
            <p className="text-xs text-amber-800">
              This candidate has a pending request awaiting admin approval. Open the Requests panel to review it before approving profile changes.
            </p>
          </div>
        )}
        
        {/* HEADER */}
        <div className="sticky top-0 z-10 border-b bg-white px-4 py-4 sm:px-8 sm:py-6" style={{ borderColor: THEME.border }}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-center gap-3 sm:gap-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl shadow-sm sm:h-16 sm:w-16 sm:rounded-2xl" style={{ background: THEME.brandGhost }}>
                <span className="text-lg font-bold sm:text-2xl" style={{ color: THEME.brand }}>
                  {initials(profile.candidateName || profile.firstName || user.name || user.email)}
                </span>
              </div>
              <div>
                <h1 className="break-words text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">
                  {extractString(profile.candidateName) !== "—" ? extractString(profile.candidateName) : extractString(user.name) !== "—" ? extractString(user.name) : 'Candidate'}
                </h1>
                <p className="text-sm text-gray-500 mt-0.5">{extractString(profile.email) !== "—" ? extractString(profile.email) : user.email}</p>
                {extractString(profile.professionalSpecialty) !== "—" && (
                  <p className="text-sm font-medium mt-0.5" style={{ color: THEME.brand }}>{extractString(profile.professionalSpecialty)}</p>
                )}
              </div>
            </div>
            
            <div className="flex w-full items-center gap-2 sm:w-auto sm:gap-3">
              <button
                type="button"
                onClick={() => void loadAdminSummary({ silent:true, force:true })}
                disabled={summaryRequestRef.current.inFlight}
                title="Refresh candidate details from saved portal data"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50 px-3 py-2.5 text-xs font-bold text-purple-700 hover:bg-purple-100 disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4" /> Refresh details
              </button>
              <button onClick={() => { onMessage(user); onClose(); }} className="flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:opacity-90 sm:flex-none sm:px-5" style={{ background: THEME.brand }}>
                <MessageSquare className="w-4 h-4" /> Message
              </button>
              <button onClick={onClose} className="p-2.5 rounded-xl hover:bg-gray-100 transition border border-gray-200">
                <XCircle className="w-5 h-5 text-gray-500" />
              </button>
            </div>
          </div>

          <div className="-mx-4 flex gap-4 overflow-x-auto px-4 pt-4 pb-1 sm:mx-0 sm:gap-6 sm:px-0 sm:pt-6">
            {tabs.map(t => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`pb-3 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap ${activeTab === t.id ? 'border-purple-600 text-purple-700' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
              >
                {t.label}
                {t.badge > 0 && <span className="bg-gray-100 text-gray-700 py-0.5 px-2 rounded-full text-xs font-semibold">{t.badge}</span>}
              </button>
            ))}
          </div>
        </div>

        {/* CONTENT AREA */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 lg:p-8">
          <>
            {loading && (
              <div className="mb-4 flex items-center gap-2 rounded-lg bg-purple-50 px-3 py-2 text-xs text-purple-700 border border-purple-100">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Updating candidate data…
              </div>
            )}
              {/* TAB 1: PROFILE */}
              {activeTab === 'profile' && (
                <div className="grid lg:grid-cols-2 gap-6">
                  <Section title={<><User className="w-5 h-5 text-purple-600" /> Personal Information</>}>
                    <InfoRow label="Full Name" value={profile.candidateName || profile.firstName} icon={Users} />
                    <InfoRow label="Preferred Name" value={profile.prefferedName} icon={UserCheck} />
                    <InfoRow label="Date of Birth" value={profile.dateOfBirth} isDate icon={Calendar} />
                    <InfoRow label="Phone" value={profile.phone} icon={Phone} />
                    <InfoRow label="Email" value={profile.email} icon={Mail} />
                    <InfoRow label="Alt Email" value={profile.altEmail} icon={Mail} />
                    <InfoRow label="US Address" value={profile.usaddress} icon={MapPin} />
                    <InfoRow label="Contact Name" value={profile.contactName} icon={UserCheck} />
                  </Section>

                  <Section title={<><Award className="w-5 h-5 text-purple-600" /> Professional Details</>}>
                    <InfoRow label="Specialty" value={profile.professionalSpecialty} icon={HeartPulse} />
                    <InfoRow label="Education" value={profile.Education} icon={Award} />
                    <InfoRow label="Current Employer" value={profile.current_employer || profile.hospitalName} icon={Building2} />
                    <InfoRow label="Application Status" value={profile.applicationStatus || profile.Application_Status || profile.Lead_Management_Status} icon={Briefcase} />
                    <InfoRow
                      label="Embassy Eligibility Status"
                      value={
                        profile.State_Licensure_Requirements ||
                        profile.embassyEligibilityStatus ||
                        profile.embassy_eligibility_status
                      }
                      icon={Shield}
                    />
                    <InfoRow label="Proof of NCLEX" value={profile.Proof_of_NCLEX || profile.proofOfNCLEX} icon={FileCheck} />
                    <InfoRow label="Birth Certificate" value={profile.Birth_Certificate || profile.birthCertificate} icon={FileText} />
                  </Section>

                  <Section title={<><Building className="w-5 h-5 text-purple-600" /> Interview & Hiring Details</>}>
                    <InfoRow label="Scheduled for Interview" value={profile.scheduled_for_interview} icon={CalendarDays} />
                    <InfoRow label="Interview Date" value={profile.interviewdate || profile.interviewDate} isDate icon={Calendar} />
                    <InfoRow label="Interview Location" value={adminLookupNameV170(profile.interviewlocation || profile.interviewLocation)} icon={MapPin} />
                    <InfoRow label="Hired Location" value={profile.hiredlocation} icon={MapPin} />
                    <InfoRow label="Hired Department" value={profile.hireddept || profile.Departmenet} icon={Building} />
                    <div className="mt-4">
                      <h4 className="text-xs font-semibold text-gray-500 mb-2">Interview Notes</h4>
                      <p className="text-sm text-gray-800 bg-gray-50 p-4 rounded-lg border border-gray-100 whitespace-pre-wrap">
                        {extractString(profile.notesInterview) !== "—" ? extractString(profile.notesInterview) : "No interview notes recorded."}
                      </p>
                    </div>
                  </Section>
                  
                  <div className="space-y-6">
                    <Section title={<><FileCheck className="w-5 h-5 text-emerald-600" /> Relias & Assessments</>}>
                      <InfoRow label="Initial ICP Assessment" value={profile.initialICPAssessment} icon={CheckCircle} />
                      <InfoRow label="Relias Enrolled Date" value={profile.reliasEnrolledDate} isDate icon={Calendar} />
                      <InfoRow label="Relias Extension" value={profile.reliasExtension} isDate icon={CalendarDays} />
                    </Section>

                    <Section title={<><Folder className="w-5 h-5 text-amber-600" /> Contracts & Offers</>}>
                      <InfoRow label="Offer & Agreement on File" value={profile.OfferandAgreementonFile} icon={Folder} />
                      <InfoRow label="Agreement Signed" value={profile.AgreementSigned} icon={FileText} />
                      <InfoRow label="Order Number" value={profile.orderNumber} icon={CheckCircle} />
                    </Section>
                  </div>

                  <Section title={<><Plane className="w-5 h-5 text-blue-600" /> Travel and Arrival Planning</>}>
                    {portalProfileLoading ? (
                      <div className="flex items-center gap-2 py-3 text-sm text-gray-500">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading saved travel and arrival planning...
                      </div>
                    ) : (
                      <>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <InfoRow label="Departure City / Airport" value={portalProfile.travelSummary?.departureCity} icon={Plane} />
                          <InfoRow label="Total Travelling Including Yourself" value={1 + (portalProfile.travelDependants?.length || 0)} icon={Users} />
                          <InfoRow label="Employment Plans for Spouse or Adult Children" value={portalProfile.travelSummary?.spouseEmployment} icon={Briefcase} />
                          <InfoRow label="Immediate Driving Plan After Arrival" value={portalProfile.travelSummary?.drivingPlan} icon={MapPin} />
                          <InfoRow label="Car Purchasing Plan Post Arrival" value={portalProfile.travelSummary?.carPurchasePlan} icon={Briefcase} />
                          <InfoRow label="Final Transportation Plan" value={portalProfile.travelSummary?.finalTransportationPlan} icon={Plane} />
                          <InfoRow label="Wheelchair" value={portalProfile.travelSummary?.wheelchair} />
                          <InfoRow label="Checked Bags" value={portalProfile.travelSummary?.checkedBags} />
                          <InfoRow label="Personal Carry On" value={portalProfile.travelSummary?.carryOn} />
                          <InfoRow label="Boxes" value={portalProfile.travelSummary?.boxes} />
                          <InfoRow label="Travelling With Pets" value={portalProfile.travelSummary?.pets} />
                          <InfoRow label="Travel Cash" value={portalProfile.travelSummary?.travelCash} />
                          <InfoRow label="Car Seats / Boosters" value={portalProfile.travelSummary?.carSeats} />
                          <InfoRow label="Cell Phone Model + Carrier" value={portalProfile.travelSummary?.phoneModelCarrier} />
                          <InfoRow label="SIM Card Unlocked" value={portalProfile.travelSummary?.simUnlocked} />
                          <InfoRow label="Foundations Completed" value={portalProfile.travelSummary?.foundationsCompleted} />
                          <InfoRow label="Final Banking Plan" value={portalProfile.travelSummary?.finalBankingPlan} icon={Building2} />
                          <InfoRow label="Final Bank Name / City" value={portalProfile.travelSummary?.finalBankNameCity} icon={Building} />
                          <InfoRow label="Housing Preference" value={portalProfile.travelSummary?.housingPreference || portalProfile.travelSummary?.housingType || portalProfile.housing?.housingPreference || portalProfile.housing?.housingType} icon={Home} />
                          <InfoRow label="Housing Location" value={portalProfile.travelSummary?.housingLocation || portalProfile.housing?.location || portalProfile.housing?.city} icon={MapPin} />
                          <InfoRow label="Housing / Transportation Notes" value={portalProfile.travelSummary?.housingNotes || portalProfile.housing?.notes} icon={FileText} />
                        </div>
                        <div className="mt-5 border-t pt-4">
                          <h4 className="text-sm font-semibold text-gray-800">Dependents Travelling With Me</h4>
                          {portalProfile.travelDependants?.filter(item => String(item?.approval_status || "").toLowerCase() === "approved").length ? (
                            <div className="mt-3 space-y-2">
                              {portalProfile.travelDependants
                                .filter(item => String(item?.approval_status || "").toLowerCase() === "approved")
                                .map((dependant, index) => {
                                const key = `${dependant.firstName || "dependent"}-${dependant.lastName || ""}-${index}`;
                                const expanded = expandedTravelDependant === key;
                                return (
                                  <div key={key} className="rounded-lg border border-gray-200 bg-gray-50">
                                    <button type="button" onClick={() => setExpandedTravelDependant(expanded ? "" : key)} className="flex w-full items-center justify-between px-3 py-3 text-left">
                                      <span className="font-semibold text-gray-900">
                                        {[dependant.firstName, dependant.lastName].filter(Boolean).join(" ") || `Dependent ${index + 1}`}
                                      </span>
                                      <span className="text-xs font-semibold text-purple-700">{expanded ? "Hide" : "View"}</span>
                                    </button>
                                    {expanded ? (
                                      <>
                                        <div className="grid gap-2 border-t px-3 py-3 text-sm sm:grid-cols-2">
                                          <InfoRow label="First Name" value={dependant.firstName} />
                                          <InfoRow label="Last Name" value={dependant.lastName} />
                                          <InfoRow label="DOB" value={dependant.dob} />
                                          <InfoRow label="Email" value={dependant.email} />
                                          <InfoRow label="Phone" value={dependant.phone} />
                                          <InfoRow label="Passport" value={dependant.passport_file_name} />
                                        </div>
                                        {dependant.passport_attachment_id || dependant.passport_pending_upload_id ? (
                                          <div className="flex flex-wrap gap-2 border-t px-3 py-3">
                                            <button
                                              type="button"
                                              onClick={() => setDependantAttachment({
                                                attachment_id: dependant.passport_pending_upload_id || dependant.passport_attachment_id,
                                                pending_upload_id: dependant.passport_pending_upload_id || dependant.passport_attachment_id,
                                                crm_attachment_id: dependant.passport_attachment_id,
                                                crm_record_id: dependant.passport_crm_record_id || "",
                                                candidate_email: user.email,
                                                source: dependant.passport_pending_upload_id ? "pending" : (dependant.passport_source || "crm"),
                                                document_name: dependant.passport_file_name || "Travel dependant passport",
                                                file_type: dependant.passport_mime_type || ""
                                              })}
                                              className="rounded-lg border border-purple-200 px-3 py-2 text-xs font-semibold text-purple-700"
                                            >
                                              View Passport
                                            </button>
                                          </div>
                                        ) : null}
                                      </>
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                          ) : <p className="mt-2 text-sm text-gray-500">No dependents travelling with this candidate have been added.</p>}
                        </div>
                      </>
                    )}
                  </Section>

                  <Section title={<><Users className="w-5 h-5 text-indigo-600" /> Approved Post-I-140 Dependants on Profile</>}>
                    {portalProfileLoading ? (
                      <div className="flex items-center gap-2 py-3 text-sm text-gray-500">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading dependant information...
                      </div>
                    ) : portalProfile.dependants?.length ? (
                      <div className="space-y-3">
                        {portalProfile.dependants.map((dependant, index) => {
                          const key = `${dependant.name || "dependant"}-${index}`;
                          const expanded = expandedPostI140Dependant === key;
                          return (
                            <div key={key} className="rounded-lg border border-gray-200 bg-gray-50">
                              <button type="button" onClick={() => setExpandedPostI140Dependant(expanded ? "" : key)} className="flex w-full items-center justify-between px-3 py-3 text-left">
                                <div className="flex min-w-0 items-center gap-2">
                                  <span className="font-semibold text-gray-900">
                                    {dependant.name || `Dependant ${index + 1}`}
                                  </span>
                                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                                    Profile Record
                                  </span>
                                </div>
                                <span className="text-xs font-semibold text-purple-700">{expanded ? "Hide" : "View"}</span>
                              </button>
                              {expanded ? (
                                <div className="border-t px-3 py-3">
                                  <div className="grid gap-2 text-sm sm:grid-cols-2">
                                    <InfoRow label="Age" value={dependant.age} />
                                    <InfoRow label="Relationship" value={dependant.relationship} />
                                    <InfoRow label="Arrival Plan" value={dependant.arrival_plan || dependant.arrivalPlan} />
                                    <InfoRow label="Passport" value={dependant.passport} />
                                    <InfoRow label="Approved" value={dependant.approved_at ? "Yes" : "No"} />
                                    <InfoRow label="Approved At" value={dependant.approved_at} isDate />
                                  </div>
                                  {dependant.passport_attachment_id && dependant.passport_deal_id ? (
                                    <button
                                      type="button"
                                      onClick={() => setDependantAttachment({
                                        attachment_id: dependant.passport_attachment_id,
                                        crm_attachment_id: dependant.passport_attachment_id,
                                        crm_record_id: dependant.passport_deal_id,
                                        candidate_email: user.email,
                                        source: dependant.passport_source || "crm",
                                        document_name: dependant.passport || "Dependent evidence",
                                        file_type: dependant.passport_mime_type || ""
                                      })}
                                      className="mt-3 rounded-lg border border-purple-200 px-3 py-2 text-xs font-semibold text-purple-700"
                                    >
                                      View Post-I-140 Dependant Evidence
                                    </button>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : <p className="text-sm text-gray-500">No approved dependents after I140 filing are saved to this candidate's profile.</p>}
                  </Section>
                </div>
              )}

              {activeTab === 'welcome-packet' && (
                <div className="rounded-xl border bg-white p-2">
                  <div className="mb-2 flex items-center justify-between rounded-lg border border-purple-100 bg-purple-50 px-3 py-2 print:hidden">
                    <span className="text-sm font-semibold text-purple-900">Candidate Welcome Packet</span>
                    <span className="text-xs text-purple-700">Print layout: cover on page 1; remaining sections flow across pages.</span>
                  </div>
                  <WelcomePacketView
                    key={`welcome-packet-${String(user?.email || "candidate").trim().toLowerCase()}-${String(adminSummary?.profile?.Account_Name?.id || adminSummary?.profile?.deal_id || "current")}`}
                    user={{
                      ...(user || {}),
                      email:user?.email,
                      _adminSummary:adminSummary,
                      _adminPaymentData:
                        adminSummary?.reimbursementData || null
                    }}
                    adminMode={true}
                    adminToken={getTokens().adminToken || ""}
                    onClose={() => setActiveTab('profile')}
                    setStages={setPipeline}
                    setDeploymentFieldStatus={() => {}}
                  />
                </div>
              )}

              {activeTab === 'expense-report' && (
                <div className="rounded-xl border bg-white p-2">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-purple-200 bg-purple-50 px-4 py-3 print:hidden">
                    <span className="text-sm font-semibold text-purple-900">Candidate Expense Report</span>
                    <button type="button"
                      onClick={() => {
                        const printButton = document.querySelector('[data-icp-expense-print="true"]');
                        if (printButton) printButton.click();
                        else toast.error('Expense Report is still loading. Open the report and try again.');
                      }}
                      className="rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-800">
                      Print Expense Report
                    </button>
                  </div>
                  <ReimbursementExpensesView
                    key={`expense-report-${String(user?.email || "candidate").toLowerCase()}`}
                    user={{
                      ...(user || {}),
                      email:user?.email,
                      _adminSummary:adminSummary
                    }}
                    adminMode={true}
                    adminToken={getTokens().adminToken || ""}
                    forceDirectCrmStipendSync={true}
                    onClose={() => setActiveTab('profile')}
                    setStages={setPipeline}
                  />
                </div>
              )}

              {/* TAB 2: PIPELINE */}
              {activeTab === 'pipeline' && (
                <div className="space-y-6">
                  <div className="bg-white rounded-xl border p-5 shadow-sm">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-gray-900">Overall Progress</span>
                      <span className="text-sm font-bold text-purple-700">{completedCount} / {displayStages.length} stages</span>
                    </div>
                    <div className="relative pt-2">
                      <div className="h-3 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-blue-500 via-purple-500 to-emerald-500 transition-all duration-500" style={{ width: `${progressPct}%` }} />
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-purple-100 bg-purple-50/60 px-5 py-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-purple-700">
                          Candidate-facing flow
                        </p>
                        <p className="mt-1 text-sm text-gray-700">
                          Hiring (NCLEX milestones inline where applicable) → Immigration → Deployment → Aftercare
                        </p>
                      </div>
                      <div className="rounded-lg border border-purple-200 bg-white px-3 py-2">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                          Current Stage
                        </p>
                        <p className="mt-0.5 text-sm font-bold text-purple-700">
                          {authoritativeCurrentStageName || "Not started"}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mb-3 flex flex-wrap items-center gap-3">
                    <button type="button" disabled={adminPipelineMirrorLoading}
                      className="rounded-lg border border-purple-200 bg-white px-3 py-2 text-xs font-semibold text-purple-700 disabled:opacity-50"
                      onClick={async () => {
                        const {adminToken}=getTokens();
                        if (!adminToken || !user?.email) return;
                        setAdminPipelineMirrorLoading(true);
                        setAdminPipelineMirrorError("");
                        try {
                          const response=await fetch(`${API_BASE}/api/admin/candidate/${encodeURIComponent(user.email)}/nclex-evidence-refresh`,{
                            method:"POST",credentials:"include",cache:"no-store",
                            headers:{Authorization:`AdminBearer ${adminToken}`,"x-admin-token":adminToken}
                          });
                          const body=await response.json().catch(()=>({}));
                          if (!response.ok || body.success!==true) throw new Error(body.error || "NCLEX refresh failed");
                          if (!body.recordId) {
                            setAdminPipelineMirrorError("No linked Zoho Recruit CustomModule1 record was found for this email. Saved stages remain unchanged; verify the Recruit candidate association.");
                            return;
                          }
                          const reload=await fetch(`${API_BASE}/api/admin/candidate/${encodeURIComponent(user.email)}/pipeline-snapshot`,{
                            credentials:"include",cache:"no-store",
                            headers:{Authorization:`AdminBearer ${adminToken}`,"x-admin-token":adminToken}
                          });
                          const fresh=await reload.json().catch(()=>({}));
                          if (!reload.ok || fresh.success!==true || !Array.isArray(fresh.stages))
                            throw new Error(fresh.error || "NCLEX snapshot reload failed");
                          // Render the verified Recruit completion map immediately,
                          // even if PostgreSQL cache propagation takes longer.
                          const verifiedStatuses = Object.fromEntries(
                            Object.entries(body.completion || {})
                              .filter(([, completed]) => typeof completed === "boolean")
                              .map(([name, completed]) => [name, {
                                completed, evaluated:true,
                                status:completed ? "Completed" : "Not Started",
                                source:"Recruit CustomModule1"
                              }])
                          );
                          const combined={
                            ...fresh,
                            nclex_fields:{...(fresh.nclex_fields || {}),...(body.fields || {})},
                            nclex_stage_status:{...(fresh.nclex_stage_status || {}),...verifiedStatuses},
                            nclex_verified:true,
                            nclex_source:"live-Recruit-CustomModule1",
                            nclex_completion_source_available:true,
                            nclex_completion_count:Object.values(body.completion || {}).filter(v => v === true).length
                          };
                          const merged=mergeAdminPipelineNclexEvidence(combined,profile);
                          setAdminPipelineMirror(merged);
                          setPipeline(merged.stages);
                        } catch(error) { setAdminPipelineMirrorError(error.message || "Could not refresh NCLEX source"); }
                        finally { setAdminPipelineMirrorLoading(false); }
                      }}>
                      Refresh NCLEX source from Zoho
                    </button>
                    {adminPipelineMirror && <span className="text-xs text-gray-500">
                       NCLEX source: {adminPipelineMirror.nclex_source || "saved pipeline"} ·
                       Verified Recruit completions: {adminPipelineMirror.nclex_completion_source_available
                         ? adminPipelineMirror.nclex_completion_count : "not verified"}
                     </span>}
                  </div>
                  {adminPipelineMirrorLoading && (
                    <p className="text-xs text-purple-700 mb-2" role="status">Checking the candidate's saved NCLEX and full pipeline stages…</p>
                  )}
                  {adminPipelineMirrorError && (
                    <p className="text-xs text-amber-700 mb-2" role="status">{adminPipelineMirrorError} Displaying the available saved summary.</p>
                  )}
                  {adminPipelineMirror?.snapshot_complete && (
                    <p className="text-xs text-emerald-700 mb-2">Mirrored from candidate's saved pipeline · {adminPipelineMirror.data_stale ? "Last saved snapshot" : "Verified snapshot"}</p>
                  )}
                  {adminPipelineMirror?.nclex_data_stale && (
                    <p className="text-xs text-amber-700 mb-2">NCLEX data is from a saved snapshot and may be outdated.</p>
                  )}
                  {adminPipelineMirror?.snapshot_complete && !adminPipelineMirror?.nclex_verified && (
                    <p className="text-xs text-amber-700 mb-2">NCLEX completion has not been verified against the candidate's current Recruit fields. Saved stages may be out of date; open the candidate pipeline to refresh the source, then reopen this Admin view.</p>
                  )}
                  {adminVisiblePipeline.length === 0 ? (
                    <div className="text-center py-12 bg-white rounded-xl border border-dashed border-gray-300">
                      <Activity className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                      <p className="text-gray-600 font-medium">No pipeline established yet.</p>
                    </div>
                  ) : (
                    activeCategories.map(cat => {
                      const catStages = cat === "Hiring"
                        ? buildAdminHiringWithInlineNCLEX(adminVisiblePipeline)
                        : adminVisiblePipeline
                            .filter(s => s?.stage_category === cat && !isAdminInlineNCLEXStage(s))
                            .sort((a, b) => Number(a.stage_order || 0) - Number(b.stage_order || 0));
                      if (!catStages || catStages.length === 0) return null;
                      
                      const colors = PIPELINE_CATEGORIES[cat] || PIPELINE_CATEGORIES.Hiring;
                      const catCompleted = catStages.filter(s => s?.status === "Completed").length;
                      
                      return (
                        <div key={cat} className="bg-white rounded-xl border overflow-hidden shadow-sm">
                          <div className={`px-5 py-4 flex items-center justify-between border-b ${colors.bg} border-gray-100`}>
                            <h2 className={`font-bold text-sm ${colors.text}`}>{cat} Phase</h2>
                            <span className={`text-xs font-bold px-3 py-1 rounded-full bg-white shadow-sm border ${colors.text}`}>
                              {catCompleted}/{catStages.length} complete
                            </span>
                          </div>
                          <div className="divide-y divide-gray-100">
                            {catStages.map((stage, stageIndex) => {
                              const inlineNCLEX = isAdminInlineNCLEXStage(stage);
                              const startsNCLEX = inlineNCLEX &&
                                (stageIndex === 0 || !isAdminInlineNCLEXStage(catStages[stageIndex - 1]));
                              const cfg = PIPELINE_STATUS[stage.status] || PIPELINE_STATUS["Not Started"];
                              const Icon = cfg.icon;
                              const isGate = stage.is_gate === true;
                              const riskStatus = getAdminPipelineRisk(stage);
                              
                              return (
                                <div
                                  key={`${inlineNCLEX ? "nclex" : "hiring"}-${stage.id || stage._id || stage.stage_name}`}
                                  className={`flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:gap-4 sm:px-5 ${
                                    inlineNCLEX ? 'border-l-4 border-l-amber-300 bg-amber-50/30 ' : ''
                                  }${
                                    riskStatus === 'Late'
                                      ? 'bg-red-50 border-l-4 border-l-red-500'
                                      : riskStatus === 'At Risk'
                                        ? 'bg-yellow-50 border-l-4 border-l-yellow-400'
                                        : authoritativeCurrentStageName === stage.stage_name
                                          ? 'bg-purple-50 border-l-4 border-l-purple-500'
                                          : isGate
                                            ? 'bg-blue-50/30 border-l-4 border-l-blue-400'
                                            : ''
                                  }`}
                                >
                                  <div className="flex-shrink-0 mt-0.5">
                                    {isGate ? <GitBranch className={`w-5 h-5 ${cfg.color}`} /> : <Icon className={`w-5 h-5 ${cfg.color}`} />}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    {startsNCLEX && (
                                      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-amber-800">
                                        NCLEX Program · Recruiting milestones
                                      </p>
                                    )}
                                    <p className={`text-sm font-bold ${stage.status === 'Completed' ? 'text-gray-500 line-through' : 'text-gray-900'}`}>
                                      {inlineNCLEX && <span className="mr-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold not-italic text-amber-900 no-underline">NCLEX</span>}
                                      {isGate && <span className="text-xs bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded mr-2 font-bold">GATE</span>}
                                      {stage.display_name || stage.stage_name}
                                      {authoritativeCurrentStageName === stage.stage_name && (
                                        <span className="ml-2 rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-purple-700">
                                          Current
                                        </span>
                                      )}
                                    </p>
                                    {stage.completed_date && <p className="text-xs text-emerald-600 font-semibold mt-1">Completed {formatDate(stage.completed_date)}</p>}
                                    {stage.status === 'In Progress' && <p className="text-xs text-blue-600 font-semibold mt-1">Currently in progress</p>}
                                    {stage.target_date && stage.status !== 'Completed' && (
                                      <p className={`text-xs font-semibold mt-1 ${
                                        riskStatus === 'Late'
                                          ? 'text-red-700'
                                          : riskStatus === 'At Risk'
                                            ? 'text-amber-700'
                                            : 'text-gray-500'
                                      }`}>
                                        Target {formatDate(stage.target_date)}
                                      </p>
                                    )}
                                    {stage.timing_rule && (
                                      <p className="mt-1 text-xs text-gray-500">
                                        {stage.timing_rule}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-shrink-0 sm:justify-end">
                                    {riskStatus === 'At Risk' && (
                                      <span className="text-xs px-3 py-1 rounded-full font-bold border border-amber-200 bg-amber-50 text-amber-700">
                                        At Risk
                                      </span>
                                    )}
                                    {riskStatus === 'Late' && (
                                      <span className="text-xs px-3 py-1 rounded-full font-bold border border-red-200 bg-red-50 text-red-700">
                                        Late
                                      </span>
                                    )}
                                    <span className={`text-xs px-3 py-1 rounded-full font-bold border ${cfg.badge}`}>
                                      {stage.status}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 3: DOCUMENTS */}
              {activeTab === 'documents' && (
              <div className="space-y-5">
                <div className="rounded-lg border bg-white px-4 py-3">
                  <p className="text-xs text-gray-500">{documents.length ? `${documents.length} files on record (including separate CRM/Recruit copies)` : documentInventoryVerified ? 'Saved PostgreSQL inventory checked; checking Recruit sources…' : 'Loading saved documents…'}. {documentPendingCount===null ? 'Pending submission count unavailable.' : `${documentPendingCount} verified pending submission${documentPendingCount===1?'':'s'}`}. Recruit attachments from Candidates, CustomModule1 and Applications sync automatically when this tab opens. “On file” does not mean approved or pending.</p>
                </div>
                <div className="space-y-4">
                  {docActionError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" /> {docActionError}
                    </div>
                  )}
                  {documentsLoading && documents.length === 0 ? (
                    <div className="flex min-h-[190px] items-center justify-center rounded-xl border bg-white">
                      <div className="flex flex-col items-center gap-3 text-sm font-medium text-gray-600">
                        <Loader2 className="h-8 w-8 animate-spin text-purple-600" />
                        <span>Loading documents…</span>
                      </div>
                    </div>
                  ) : documents.length === 0 ? (
                    <div className="p-5 rounded-xl border bg-white text-sm text-gray-700">
                      No documents are available from the saved inventory yet. Zoho Recruit attachment discovery runs automatically; if a source cannot be reached, existing document decisions are preserved and the error is shown above.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {documents.map((doc, idx) => {
                        const classified = classifyDocument(doc.document_name || doc.File_Name);
                        const category = doc.section || doc.document_department || doc.category_label || classified.category;
                        const DocIcon = classified.icon;
                        const color = classified.color;
                        const docSource = String(doc.source || '').toLowerCase();
                        const docId = docSource.includes('crm')
                          ? (doc.crm_attachment_id || doc.attachment_id || doc.id || idx)
                          : docSource === 'custommodule1'
                            ? (doc.recruit_custom_module1_attachment_id || doc.attachment_id || doc.id || idx)
                            : docSource === 'pending'
                              ? (doc.pending_upload_id || doc.attachment_id || doc.id || idx)
                              : (doc.recruit_attachment_id || doc.attachment_id || doc.id || idx);
                        const isViewing = String(viewingDocId || "") === String(docId || "");
                        // A single Zoho file can legitimately appear in more than one
                        // CRM field / source. React keys must identify the rendered row,
                        // not just the attachment ID. Keep the file ID for opening it,
                        // but make the UI key unique per source/field/row.
                        const documentRowKey = `${docSource}:${String(doc?.crm_field_api_name || doc?.recruit_field_api_name || "")}:${String(docId)}:${idx}`;
                        return (
                          <div key={documentRowKey} className="bg-white rounded-xl border p-5 flex items-center justify-between shadow-sm transition hover:shadow-md hover:border-purple-200">
                            <div className="flex items-center gap-4 min-w-0">
                              <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${color}`}>
                                <DocIcon className="w-6 h-6" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-sm text-gray-900 truncate pr-4">
                                  {adminDocRealNameV135(doc)}
                                </p>
                                <div className="flex gap-2 mt-1.5 items-center flex-wrap">
                                  <span className="text-[10px] uppercase font-bold tracking-wider bg-gray-100 text-gray-600 px-2 py-1 rounded-md">{category}</span>
                                  <span className={`text-[10px] uppercase font-bold tracking-wider px-2 py-1 rounded-md ${['recruit','pending','custommodule1','application'].includes(docSource) ? 'bg-blue-50 text-blue-700' : 'bg-green-50 text-green-700'}`}>
                                    {docSource === 'application' ? 'Recruit Applications' : docSource === 'custommodule1' ? 'Recruit CustomModule1' : ['recruit','pending'].includes(docSource) ? 'Recruit Candidates' : 'CRM'}
                                  </span>
                                  {(doc?.crm_file_upload_field === true || doc?.field_upload === true) && docSource.includes('crm') && (doc?.crm_field_api_name || doc?.crm_field_label || doc?.field_name) && (
                                    <span className="text-[10px] font-semibold bg-emerald-50 text-emerald-800 px-2 py-1 rounded-md" title="Zoho CRM attachment/file-upload field">
                                      Field: {String(doc?.crm_field_label || doc?.field_label || doc?.crm_field_api_name || doc?.field_name || '').replace(/_/g, ' ')}
                                    </span>
                                  )}
                                  {(doc?.crm_file_upload_field === true || doc?.field_upload === true) && docSource.includes('crm') && (doc?.crm_field_api_name || doc?.crm_field_label || doc?.field_name) && (
                                    <span className="w-full text-xs normal-case font-medium text-gray-500">
                                      Zoho CRM field: {String(doc?.crm_field_label || doc?.field_label || doc?.crm_field_api_name || doc?.field_name || '').replace(/_/g, ' ')}
                                    </span>
                                  )}
                                  <span
                                    className={`text-[10px] uppercase font-bold tracking-wider px-2 py-1 rounded-md ${
                                      doc.approval_status === "approved"
                                        ? "bg-emerald-50 text-emerald-700"
                                        : doc.approval_status === "rejected"
                                          ? "bg-red-50 text-red-700"
                                          : "bg-amber-50 text-amber-700"
                                    }`}
                                  >
                                    {adminDocStatusV135(doc) === "approved" ? "Approved" :
                                      adminDocStatusV135(doc) === "rejected" ? "Rejected" :
                                      adminDocStatusV135(doc) === 'on_file_unverified' ? 'On file · View only' :
                                      ["needs_review", "processing"].includes(adminDocStatusV135(doc))
                                        ? "Decision needs review" : adminProviderViewOnlyV194(doc) ? "On file · View only" : "Pending approval"}
                                  </span>
                                </div>
                                {doc.rejection_reason && (
                                  <p className="mt-2 text-xs text-red-600">
                                    {doc.rejection_reason}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 flex-col gap-2">
                              <button
                                onClick={() =>
                                  handleViewDocument(doc)
                                }
                                disabled={isViewing}
                                className="rounded-lg border bg-gray-50 p-2.5 text-gray-600 transition hover:bg-gray-100 disabled:opacity-50"
                                title="View Document"
                              >
                                {isViewing
                                  ? <Loader2 className="h-4 w-4 animate-spin" />
                                  : <Eye className="h-4 w-4" />}
                              </button>

                              {adminProviderViewOnlyV194(doc) && (
                                <span className="text-xs text-gray-500" title="This file already exists in Zoho; no new approval or upload is required.">
                                  View only
                                </span>
                              )}
                              {adminCandidateUploadReviewV194(doc) && Boolean(getDocumentApprovalKey(doc)) && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => updateDocumentApproval(doc, "approve")}
                                    disabled={Boolean(approvalBusyKey)}
                                    className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                                  >
                                    {approvalBusyKey === getDocumentApprovalKey(doc) && approvalBusyAction === "approve" ? (
                                      <span className="inline-flex items-center gap-1.5">
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Approving…
                                      </span>
                                    ) : "Approve"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => updateDocumentApproval(doc, "reject")}
                                    disabled={Boolean(approvalBusyKey)}
                                    className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                                  >
                                    {approvalBusyKey === getDocumentApprovalKey(doc) && approvalBusyAction === "reject" ? (
                                      <span className="inline-flex items-center gap-1.5">
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Rejecting…
                                      </span>
                                    ) : "Reject"}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* TAB 4: DEPLOYMENT */}
              {activeTab === 'deployment' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <Section title={<><Plane className="w-5 h-5 text-blue-600" /> Flight Itinerary</>} className="md:col-span-2">
                    <div className="grid grid-cols-1 gap-y-2 sm:grid-cols-2 sm:gap-x-6 lg:grid-cols-3 lg:gap-x-8">
                      <InfoRow label="Primary Airline" value={profile.primaryairline} icon={Plane} />
                      <InfoRow label="Departure City" value={profile.departcity} icon={MapPin} />
                      <InfoRow label="Port of Entry" value={profile.entryport} icon={MapPin} />
                      
                      <InfoRow label="Scheduled Departure" value={profile.scheduleddeparturedate} icon={Clock} />
                      <InfoRow label="Scheduled Arrival" value={profile.scheduledarrivaldate} icon={Clock} />
                      <InfoRow label="Initial Departure" value={profile.initial_departure_time} icon={Clock} />
                      <InfoRow label="Final Arrival" value={profile.final_destination_arrival} icon={Clock} />

                      <InfoRow label="Flight Numbers" value={[profile.fligtnumber1, profile.fligtnumber2, profile.fligtnumber3, profile.fligtnumber4].filter(f=>f&&f!=="—").join(', ')} icon={Plane} />
                      <InfoRow label="Final Flight" value={`${extractString(profile.finalflightairline)} ${extractString(profile.finalflightnumber)}`.trim()} icon={Plane} />
                      <InfoRow label="Layovers" value={[profile.layover1location, profile.layover2location, profile.layover3location].filter(l=>l&&l!=="—").join(', ')} icon={MapPin} />
                      
                      <InfoRow label="Confirmation #" value={profile.confirmationnumbers} icon={FileText} />
                    </div>
                    
                    <div className="mt-4 grid grid-cols-1 gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                      <InfoRow label="Flight Booked Status" value={profile.Flight_Booked_Emailed || profile.flightConfirmation} icon={CheckCircle} />
                      <InfoRow label="RN Flight Cost" value={profile.RN_Flight_Cost} icon={DollarSign} />
                      <InfoRow label="Dependent Flight Cost" value={profile.Dependent_Flight_Cost} icon={DollarSign} />
                      
                      {profile.primaryairlinetrack !== "—" && profile.primaryairlinetrack && (
                        <div className="col-span-1 md:col-span-3">
                          <a href={profile.primaryairlinetrack} target="_blank" rel="noreferrer" className="text-sm font-bold text-blue-600 hover:underline flex items-center gap-2">
                            <Plane className="w-4 h-4"/> Track Primary Flight
                          </a>
                        </div>
                      )}
                    </div>
                  </Section>

                  <Section title={<><Users className="w-5 h-5 text-emerald-600" /> Concierge & Welcome</>}>
                    <InfoRow label="Assigned Concierge" value={profile.conciergeName || profile.concierge_assigned} icon={Users} />
                    <InfoRow label="Concierge Phone" value={profile.conciergePhone} icon={Phone} />
                    <InfoRow label="Concierge Email" value={profile.conciergeEmail} icon={Mail} />
                    <InfoRow label="Hotel Booked" value={profile.hotel_booked} icon={Building} />
                    <InfoRow label="Meet & Greet" value={profile.client_meet_and_greet} icon={Users} />
                    <InfoRow label="Welcome Packet Emailed" value={profile.welcome_packet_emailed} icon={CheckCircle} />
                    <InfoRow label="Welcome Appointments" value={profile.welcomeAppointments} icon={CalendarDays} />
                  </Section>

                  <Section title={<><DollarSign className="w-5 h-5 text-amber-600" /> Financial & Labor</>}>
                    <InfoRow label="Concierge Labor Costs" value={profile.concierge_labor_costs} icon={DollarSign} />
                    <InfoRow label="Concierge Travel Exp." value={profile.concierge_travel_expenses} icon={DollarSign} />
                    <InfoRow label="Exchange Rate" value={profile.exchangeRate} icon={RefreshCw} />
                  </Section>
                </div>
              )}

              {/* TAB 5: AFTERCARE DATES */}
              {activeTab === 'aftercare' && (
                <div className="space-y-6">
                  <Section title={<><CalendarDays className="w-5 h-5 text-rose-600" /> Candidate-Submitted Aftercare Dates</>}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1">
                      <InfoRow
                        label="Orientation Start Date"
                        value={
                          adminDetails?.submittedDates?.orientationStartDate ||
                          profile.orientationStartDate ||
                          user.orientationStartDate
                        }
                        isDate
                        icon={Calendar}
                      />
                      <InfoRow
                        label="Start Date on Floor Independently"
                        value={
                          adminDetails?.submittedDates?.independentFloorStartDate ||
                          profile.independentFloorStartDate ||
                          user.independentFloorStartDate
                        }
                        isDate
                        icon={CalendarDays}
                      />
                    </div>
                    <p className="mt-4 text-xs text-gray-500">
                      These dates are entered by the candidate in the portal and saved to MongoDB.
                      Their pipeline stages are completed only after the backend confirms the save.
                    </p>
                  </Section>

                  <Section title={<><Activity className="w-5 h-5 text-purple-600" /> Pipeline Summary</>}>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="rounded-xl border bg-gray-50 p-4">
                        <p className="text-xs text-gray-500">Completed stages</p>
                        <p className="text-xl font-bold text-gray-900">
                          {adminDetails?.pipelineProgress?.completed ?? completedCount}
                          {' / '}
                          {adminDetails?.pipelineProgress?.total ?? displayStages.length}
                        </p>
                      </div>
                      <div className="rounded-xl border bg-gray-50 p-4">
                        <p className="text-xs text-gray-500">Overall progress</p>
                        <p className="text-xl font-bold text-purple-700">
                          {adminDetails?.pipelineProgress?.percentage ?? progressPct}%
                        </p>
                      </div>
                      <div className="rounded-xl border bg-gray-50 p-4">
                        <p className="text-xs text-gray-500">Current stage</p>
                        <p className="text-sm font-bold text-gray-900 mt-1">
                          {adminDetails?.pipelineProgress?.currentStage || user?.pipeline?.currentStage || 'Not started'}
                        </p>
                      </div>
                    </div>
                  </Section>
                </div>
              )}

              {/* TAB 6: RECRUIT / CRM FIELD AUDIT */}
              {activeTab === 'audit' && (
                <div className="space-y-6">
                  <Section title={<><Shield className="w-5 h-5 text-purple-600" /> Candidate Portal Access</>}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className={`text-sm font-semibold ${manualAccess?.disabled === true ? 'text-red-700' : manualAccess?.disabled === false ? 'text-green-700' : 'text-gray-700'}`}>Portal access: {manualAccessBusy ? 'Saving…' : manualAccess ? (manualAccess.disabled ? 'Disabled' : 'Enabled') : manualAccessLoading ? 'Checking…' : 'Unverified'}</p>
                        <p className="text-xs text-gray-500">Disabling blocks candidate logins and authenticated requests. The candidate's data remains saved.</p>
                        {manualAccess?.changed_at && <p className="text-xs text-gray-500">Last changed: {new Date(manualAccess.changed_at).toLocaleString()}</p>}
                      </div>
                      <div className="flex gap-2">
                        <button type="button" onClick={()=>void refreshManualAccess()} disabled={manualAccessLoading||manualAccessBusy}
                          className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50">Check status</button>
                        {manualAccess?.disabled === true ?
                          <button type="button" disabled={manualAccessBusy} onClick={()=>void changeManualAccess('reinstate')}
                            className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Reinstate access</button> :
                          <button type="button" disabled={manualAccessBusy} onClick={()=>void changeManualAccess('disable')}
                            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Disable access</button>}
                      </div>
                    </div>
                    {manualAccessNotice && <p role="status" className="mt-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800">{manualAccessNotice}</p>}
                    {manualAccessError && <p role="alert" className="mt-2 text-sm text-red-600">{manualAccessError}</p>}
                    {!!manualAccess?.history?.length && <div className="mt-3 space-y-1 text-xs text-gray-600">
                      <p className="font-semibold">Recent access changes</p>
                      {manualAccess.history.slice(0,5).map((event,i)=><p key={`${event.changed_at}-${i}`}>
                        {event.action} · {event.changed_by} · {new Date(event.changed_at).toLocaleString()}{event.reason ? ` · ${event.reason}` : ''}
                      </p>)}
                    </div>}
                  </Section>
                  <Section title={<><Shield className="w-5 h-5 text-purple-600" /> Recruit / CRM Field Audit</>}>
                    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <p className="text-sm text-gray-500">
                        This audit records field changes received from Zoho Recruit and Zoho CRM for this candidate.
                        The <strong>Field Name</strong> column is the exact Zoho field name that changed.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (!user?.email) return;
                          const { adminToken, userToken } = getTokens();
                          const headers = {
                            'Accept': 'application/json',
                            ...(adminToken ? { 'Authorization': `AdminBearer ${adminToken}`, 'x-admin-token': adminToken } : {}),
                            ...(!adminToken && userToken ? { 'Authorization': `Bearer ${userToken}` } : {})
                          };
                          setAuditLoading(true);
                          fetch(`${API_BASE}/api/admin/candidate/${encodeURIComponent(user.email)}/audit?limit=250&_=${Date.now()}`, {
                            headers, credentials: 'include', cache: 'no-store'
                          })
                            .then(response => response.ok ? response.json() : Promise.reject(new Error(`Audit endpoint returned ${response.status}`)))
                            .then(data => {
                              setAuditEvents(Array.isArray(data?.events) ? data.events : []);
                              setAuditSummary(data?.summary || { total: 0, recruit: 0, crm: 0, fields: 0 });
                            })
                            .catch(error => console.warn('Unable to refresh candidate field audit:', error))
                            .finally(() => setAuditLoading(false));
                        }}
                        className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                      >
                        <RefreshCw className="h-4 w-4" />
                        Refresh audit
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                      <div className="rounded-xl border bg-purple-50 p-4" style={{ borderColor: THEME.border }}>
                        <p className="text-xs font-semibold uppercase tracking-wide text-purple-700">Total changes</p>
                        <p className="text-2xl font-bold text-gray-900 mt-1">{auditSummary.total || 0}</p>
                      </div>
                      <div className="rounded-xl border bg-blue-50 p-4" style={{ borderColor: THEME.border }}>
                        <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Recruit changes</p>
                        <p className="text-2xl font-bold text-gray-900 mt-1">{auditSummary.recruit || 0}</p>
                      </div>
                      <div className="rounded-xl border bg-emerald-50 p-4" style={{ borderColor: THEME.border }}>
                        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">CRM changes</p>
                        <p className="text-2xl font-bold text-gray-900 mt-1">{auditSummary.crm || 0}</p>
                      </div>
                    </div>

                    {auditLoading ? (
                      <div className="py-12 text-center text-gray-500">
                        <Loader2 className="w-7 h-7 mx-auto mb-3 animate-spin" style={{ color: THEME.brand }} />
                        Loading field audit…
                      </div>
                    ) : auditEvents.length === 0 ? (
                      <div className="rounded-xl border border-dashed p-10 text-center bg-gray-50">
                        <Shield className="w-10 h-10 mx-auto mb-3 text-gray-400" />
                        <p className="font-semibold text-gray-700">No Recruit or CRM field changes recorded.</p>
                        <p className="text-sm text-gray-500 mt-1">New webhook-confirmed field changes will appear here automatically.</p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-gray-200">
                        <table className="w-full text-sm">
                          <thead className="bg-gray-50">
                            <tr>
                              <th className="text-left px-4 py-3 text-xs uppercase tracking-wide text-gray-500">Source</th>
                              <th className="text-left px-4 py-3 text-xs uppercase tracking-wide text-gray-500">Module</th>
                              <th className="text-left px-4 py-3 text-xs uppercase tracking-wide text-gray-500">Field Name</th>
                              <th className="text-left px-4 py-3 text-xs uppercase tracking-wide text-gray-500">Previous Value</th>
                              <th className="text-left px-4 py-3 text-xs uppercase tracking-wide text-gray-500">New Value</th>
                              <th className="text-left px-4 py-3 text-xs uppercase tracking-wide text-gray-500">Modified</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {auditEvents.map(event => (
                              <tr key={event.id} className="align-top hover:bg-gray-50">
                                <td className="px-4 py-3">
                                  <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-bold ${event.source === 'recruit' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'}`}>
                                    {event.source === 'recruit' ? 'Recruit' : 'CRM'}
                                  </span>
                                </td>
                                <td className="px-4 py-3 font-medium text-gray-700 whitespace-nowrap">{event.module || '—'}</td>
                                <td className="px-4 py-3 font-mono text-xs font-bold text-purple-700 whitespace-nowrap">{event.fieldName || 'Unknown field'}</td>
                                <td className="px-4 py-3 text-gray-600 break-all min-w-[180px]">{event.previousValueAvailable ? extractString(event.oldValue) : <span className="italic text-gray-400">Not captured</span>}</td>
                                <td className="px-4 py-3 text-gray-900 break-all min-w-[180px]">{extractString(event.newValue)}</td>
                                <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{event.changedAt ? ET(event.changedAt) : '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Section>
                </div>
              )}

              {/* TAB 8: SYSTEM */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <Section title={<><Shield className="w-5 h-5 text-gray-700" /> Identity & Security</>}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1">
                      <InfoRow label="Registered Email" value={user.email} icon={Mail} />
                      <InfoRow label="Latest IP Address" value={adminDetails.ip || user.ip} icon={MapPin} />
                      <InfoRow label="Platform/Device" value={`${adminDetails.platform || user.platform || 'Web'} ${(adminDetails.version || user.version) && (adminDetails.version || user.version) !== '—' ? 'v' + (adminDetails.version || user.version) : ''}`} icon={Home} />
                      <InfoRow label="Session Status" value={(adminDetails.isActive ?? user.isActive) ? '🟢 Active' : '🔴 Expired'} icon={RefreshCw} />
                    </div>
                  </Section>
                  <Section title={<><Activity className="w-5 h-5 text-gray-700" /> Login Diagnostics</>}>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1">
                      <InfoRow label="Session Created" value={adminDetails.sessionCreated || user.sessionCreated} isTime icon={Calendar} />
                      <InfoRow label="Last Login" value={adminDetails.loginHistory?.[0]?.timestamp || user.lastLogin} isTime icon={Calendar} />
                      <InfoRow label="Last Active Ping" value={adminDetails.lastActive || user.lastActive} isTime icon={CalendarDays} />
                      <InfoRow label="Expires At" value={(adminDetails.sessionExpiry || user.sessionExpiry) ? new Date(adminDetails.sessionExpiry || user.sessionExpiry).toISOString() : '—'} isTime icon={Clock} />
                    </div>
                  </Section>
                </div>
              )}
          </>
        </div>
      </div>

      {viewingDocument && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Document viewer">
          <div className="flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-gray-900">{viewingDocument.name}</p>
                {!viewingDocument.loading && <p className="text-[11px] text-gray-500">Document preview</p>}
              </div>
              <button type="button" onClick={closeDocumentViewer} className="rounded-lg border px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">Close</button>
            </div>
            <div className="min-h-0 flex-1 bg-gray-100">
              {viewingDocument.isDocx ? (
                <div className="relative h-full w-full overflow-hidden">
                  <div className="h-full w-full overflow-auto bg-gray-200 p-3 sm:p-6">
                    <div ref={docxPreviewRef} className="mx-auto min-h-full w-full max-w-5xl" />
                  </div>
                  {viewingDocument.loading && (
                    <div className="absolute inset-0 flex items-center justify-center bg-gray-100/90">
                      <div className="text-center">
                        <Loader2 className="mx-auto h-8 w-8 animate-spin text-purple-600" />
                        <p className="mt-3 text-sm font-medium text-gray-700">Preparing Word preview…</p>
                      </div>
                    </div>
                  )}
                  {viewingDocument.error && (
                    <div className="absolute inset-0 flex items-center justify-center bg-gray-100 p-8 text-center text-sm text-red-700">
                      {viewingDocument.error}
                    </div>
                  )}
                </div>
              ) : viewingDocument.loading || !documentObjectUrl ? (
                <div className="flex h-full items-center justify-center">
                  <div className="text-center">
                    <Loader2 className="mx-auto h-8 w-8 animate-spin text-purple-600" />
                    <p className="mt-3 text-sm font-medium text-gray-700">Opening document…</p>
                    <p className="mt-1 text-xs text-gray-500">Loading directly into the app</p>
                  </div>
                </div>
              ) : (
                <iframe
                  src={documentObjectUrl}
                  title={viewingDocument.name}
                  className="h-full w-full border-0 bg-white"
                  allow="fullscreen"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const AnalyticsPanel = ({ users, logs }) => { 
  const safeUsers = users || [];
  const safeLogs = logs || [];

  const days = useMemo(() => {
    const result = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (6 - i));
      return { label: d.toLocaleDateString('en-US', { weekday: 'short' }), count: 0 };
    });
    safeUsers.forEach((u) => {
      if (!u?.lastLogin) return;
      try {
        const diffDays = Math.floor((new Date().getTime() - new Date(u.lastLogin).getTime()) / 86400000);
        if (diffDays >= 0 && diffDays < 7) result[6 - diffDays].count++;
      } catch (e) {}
    });
    return result;
  }, [safeUsers]);

  const maxDays = Math.max(...days.map(d => d.count), 1);

  if (safeUsers.length === 0 && safeLogs.length === 0) {
    return (
      <div className="bg-white rounded-xl border p-8 text-center" style={{ borderColor: THEME.border }}>
        <BarChart3 className="w-12 h-12 mx-auto mb-4" style={{ color: THEME.muted }} />
        <p style={{ color: THEME.muted }}>No data available for analytics yet.</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="bg-white rounded-xl border p-6" style={{ borderColor: THEME.border }}>
        <h3 className="text-sm font-semibold mb-4" style={{ color: THEME.text }}>Logins — Last 7 Days</h3>
        <div className="space-y-3">
          {days.map((d) => (
            <div key={d.label} className="flex items-center gap-3">
              <span className="text-sm w-12" style={{ color: THEME.text }}>{d.label}</span>
              <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full rounded-full transition-all" style={{ width: `${(d.count / maxDays) * 100}%`, background: THEME.brand }} />
              </div>
              <span className="text-sm font-medium w-8 text-right" style={{ color: THEME.text }}>{d.count}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="bg-white rounded-xl border p-6" style={{ borderColor: THEME.border }}>
        <h3 className="text-sm font-semibold mb-4" style={{ color: THEME.text }}>Recent Activity</h3>
        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2">
          {safeLogs.slice(0, 15).map((log, i) => (
            <div key={i} className="flex items-center gap-3 py-2 border-b last:border-0" style={{ borderColor: THEME.border }}>
              <div className="w-7 h-7 rounded-full flex items-center justify-center text-white font-bold text-xs" style={{ background: THEME.brand }}>
                {initials(log?.name)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium truncate" style={{ color: THEME.text }}>{log?.name || log?.email}</div>
                <div className="text-xs" style={{ color: THEME.muted }}>{log?.status} • {ET(log?.timestamp)}</div>
              </div>
              <StatusBadge status={log?.status === 'success' ? 'active' : 'expired'} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const BroadcastModal = ({ isOpen, onClose, onSend }) => { 
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState('all');
  const [sending, setSending] = useState(false);

  const handleSend = async () => {
    if (!message.trim()) return;
    setSending(true);
    try { await onSend(message, target); setMessage(''); onClose(); } 
    finally { setSending(false); }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border" style={{ borderColor: THEME.brand }}>
        <h3 className="text-xl font-bold mb-4 flex items-center gap-2" style={{ color: THEME.brand }}>
          <Send className="w-5 h-5" /> Broadcast Message
        </h3>
        <label className="block text-sm font-semibold text-gray-600 mb-1">Target Audience</label>
        <select value={target} onChange={(e) => setTarget(e.target.value)} className="w-full px-4 py-2.5 rounded-lg border focus:outline-none focus:ring-2 focus:ring-purple-500 mb-4 bg-gray-50">
          <option value="all">All Registered Users</option>
          <option value="active">Only Active Sessions</option>
          <option value="arrived">Only Arrived in the US</option>
        </select>
        <label className="block text-sm font-semibold text-gray-600 mb-1">Message Content</label>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} className="w-full px-4 py-3 rounded-lg border resize-none focus:outline-none focus:ring-2 focus:ring-purple-500 bg-gray-50" rows={5} placeholder="Type your broadcast message here..." />
        <div className="flex justify-end gap-3 mt-6">
          <button onClick={onClose} className="px-5 py-2.5 rounded-lg font-medium text-gray-600 hover:bg-gray-100 transition">Cancel</button>
          <button onClick={handleSend} disabled={sending || !message.trim()} className="flex items-center gap-2 px-6 py-2.5 rounded-lg font-bold text-white transition hover:opacity-90 disabled:opacity-50 shadow-md" style={{ background: THEME.brand }}>
            {sending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {sending ? 'Sending...' : 'Send Broadcast'}
          </button>
        </div>
      </div>
    </div>
  );
};

const adminDisplayName = (user) => {
  const stored = String(user?.displayName || user?.candidateName || user?.name || "").trim();
  if (stored) return stored;
  const email = String(user?.email || "").trim();
  const local = email.includes("@") ? email.split("@")[0] : email;
  return local || "Candidate";
};

const UsersTable = ({ users, onSelectUser, onMessageUser, onBroadcast, departmentFilter, onDepartmentFilterChange }) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showBroadcast, setShowBroadcast] = useState(false);

  const filtered = useMemo(() => {
    // Final display-level identity guard. The directory can receive duplicate
    // legacy account/profile rows from different sources even after API paging
    // deduplication. Never render more than one row for the same email.
    const canonicalIdentity = (value) => String(value || '')
      .normalize('NFKC')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .trim()
      .replace(/\s+/g, '')
      .toLowerCase();

    const departmentRank = (value) => ({
      recruiting: 1,
      immigration: 2,
      deployment: 3,
      aftercare: 4
    }[String(value || '').trim().toLowerCase()] || 0);

    const stageRank = (user) => {
      const explicit = Number(user?.stage_order ?? user?.currentStageOrder);
      if (Number.isFinite(explicit) && explicit > 0) return explicit;
      const percent = Number(user?.pipeline?.percentage);
      return Number.isFinite(percent) ? percent : 0;
    };

    const unique = new Map();
    for (const user of (Array.isArray(users) ? users : [])) {
      const identity = canonicalIdentity(user?.email);
      if (!identity || !identity.includes('@')) continue;

      const previous = unique.get(identity);
      if (!previous) {
        unique.set(identity, { ...user, email: String(user.email || '').trim() });
        continue;
      }

      // Keep the furthest verified department/stage as the one current profile.
      // Merge useful fields so a duplicate older row cannot erase login or
      // pipeline details from the canonical row.
      const previousScore = departmentRank(previous.department) * 100000 + stageRank(previous);
      const incomingScore = departmentRank(user.department) * 100000 + stageRank(user);
      const preferred = incomingScore > previousScore ? user : previous;
      const secondary = preferred === user ? previous : user;

      const safeName = (value) => {
        const name = String(value || '').trim();
        if (!name || name.includes('@') || name.toLowerCase() === identity.split('@')[0]) return '';
        return name;
      };

      unique.set(identity, {
        ...secondary,
        ...preferred,
        email: String(preferred.email || secondary.email || '').trim(),
        name: safeName(preferred.name) || safeName(secondary.name) || preferred.name || secondary.name,
        lastLogin: [previous.lastLogin, user.lastLogin]
          .filter(Boolean)
          .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] || null,
        pipelineLoaded: Boolean(previous.pipelineLoaded || user.pipelineLoaded),
        pipeline: stageRank(preferred) >= stageRank(secondary)
          ? (preferred.pipeline || secondary.pipeline)
          : (secondary.pipeline || preferred.pipeline)
      });
    }

    return [...unique.values()].filter((u) => {
      if (search) {
        const q = search.toLowerCase();
        if (!u.email?.toLowerCase().includes(q) && !u.name?.toLowerCase().includes(q)) return false;
      }
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'expired' && u.isActive) return false;
      return true;
    }).sort((a, b) => new Date(b.lastLogin || 0).getTime() - new Date(a.lastLogin || 0).getTime());
  }, [users, search, statusFilter]);

  return (
    <div>
      <div className="flex gap-3 mb-4">
        <input type="text" placeholder="Search users by name or email..." value={search} onChange={(e) => setSearch(e.target.value)} className="flex-1 px-4 py-2 rounded-lg border focus:outline-none shadow-sm" />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-4 py-2 rounded-lg border focus:outline-none shadow-sm">
          <option value="">All Status</option>
          <option value="active">Active</option>
          <option value="expired">Expired</option>
        </select>
        <select value={departmentFilter} onChange={(e) => onDepartmentFilterChange(e.target.value)} className="px-4 py-2 rounded-lg border focus:outline-none shadow-sm">
          <option value="">All Departments</option>
          <option value="recruiting">Recruiting</option>
          <option value="immigration">Immigration</option>
          <option value="deployment">Deployment</option>
          <option value="aftercare">Aftercare</option>
        </select>
        <button onClick={() => setShowBroadcast(true)} className="flex items-center gap-2 px-5 py-2 rounded-lg text-white font-semibold shadow-sm transition hover:opacity-90" style={{ background: THEME.brand }}>
          <Send className="w-4 h-4" /> Broadcast
        </button>
      </div>

      <div className="bg-white rounded-xl border overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1280px]">
            <thead style={{ background: THEME.bg }}>
              <tr>
                <th className="px-5 py-3 text-left text-xs font-bold uppercase text-gray-500">User Details</th>
                <th className="px-5 py-3 text-left text-xs font-bold uppercase text-gray-500">Pipeline Progress</th>
                <th className="px-5 py-3 text-left text-xs font-bold uppercase text-gray-500">Department</th>
                <th className="px-5 py-3 text-left text-xs font-bold uppercase text-gray-500">Current Stage</th>
                <th className="px-5 py-3 text-left text-xs font-bold uppercase text-gray-500">Orientation Start</th>
                <th className="px-5 py-3 text-left text-xs font-bold uppercase text-gray-500">Independent Floor Date</th>
                <th className="px-5 py-3 text-left text-xs font-bold uppercase text-gray-500">Last Login</th>
                <th className="px-5 py-3 text-right text-xs font-bold uppercase text-gray-500">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y border-t" style={{ borderColor: THEME.border }}>
              {filtered.map((u) => (
                <tr key={u.email} className="hover:bg-purple-50/50 transition cursor-pointer" onClick={() => onSelectUser(u)}>
                  <td className="px-5 py-3 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full flex items-center justify-center text-white font-bold text-xs shadow-sm" style={{ background: THEME.brand }}>
                      {initials(adminDisplayName(u))}
                    </div>
                    <div>
                      <div className="font-semibold text-sm text-gray-900">{adminDisplayName(u)}</div>
                      <div className="text-xs text-gray-500">{u.email}</div>
                    </div>
                  </td>
                  <td className="px-5 py-3 min-w-[170px]">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-semibold text-gray-700">{u.pipelineLoaded ? `${u.pipeline?.completed || 0}/${u.pipeline?.total || 0}` : '—'}</span>
                      <span className="font-bold text-purple-700">{u.pipelineLoaded ? `${u.pipeline?.percentage || 0}%` : 'View profile'}</span>
                    </div>
                    <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                      <div className="h-full bg-purple-600 rounded-full" style={{ width: `${Math.max(0, Math.min(100, u.pipeline?.percentage || 0))}%` }} />
                    </div>
                  </td>
                  <td className="px-5 py-3 text-sm font-semibold text-gray-700 whitespace-nowrap">{u.department || 'Unclassified'}{u.departmentProvisional && <span className="ml-1 text-[10px] font-normal text-amber-700" title="Provisional Recruiting assignment; no verified pipeline/Zoho department yet">(provisional)</span>}</td>
                  <td className="px-5 py-3 text-sm text-gray-700 min-w-[180px]">{u.departmentCurrentStage || (u.pipelineLoaded ? (u.pipeline?.currentStage || 'Not started') : 'View profile')}</td>
                  <td className="px-5 py-3 text-sm text-gray-600 whitespace-nowrap">{formatDate(u.orientationStartDate)}</td>
                  <td className="px-5 py-3 text-sm text-gray-600 whitespace-nowrap">{formatDate(u.independentFloorStartDate)}</td>
                  <td className="px-5 py-3 text-sm text-gray-600 whitespace-nowrap">{ET(u.lastLogin)}</td>
                  <td className="px-5 py-3 text-right">
                    <button onClick={(e) => { e.stopPropagation(); onSelectUser(u); }} className="p-2 hover:bg-white border border-transparent hover:border-gray-200 rounded-lg mr-2 shadow-sm transition"><Eye className="w-4 h-4" style={{ color: THEME.brand }} /></button>
                    <button onClick={(e) => { e.stopPropagation(); onMessageUser(u); }} className="p-2 hover:bg-white border border-transparent hover:border-gray-200 rounded-lg shadow-sm transition"><MessageSquare className="w-4 h-4" style={{ color: THEME.teal }} /></button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan="8" className="text-center py-10 text-gray-400 font-medium">No users found matching your criteria.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <BroadcastModal isOpen={showBroadcast} onClose={() => setShowBroadcast(false)} onSend={onBroadcast} />
    </div>
  );
};

const MessagingPanel = ({ users, initialTarget }) => { 
  const [messages, setMessages] = useState({});
  const [selected, setSelected] = useState(initialTarget?.email || null);
  // The email identifies the person, but the Mongo conversation _id identifies
  // the exact thread. Keep both so two threads can never be confused.
  const [selectedConversationId, setSelectedConversationId] = useState(null);
  const [department, setDepartment] = useState('admin');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [messageError, setMessageError] = useState('');
  const [messageSearch, setMessageSearch] = useState("");
  const [messageSearchResults, setMessageSearchResults] = useState([]);
  const [departmentConversations, setDepartmentConversations] = useState([]);
  const [expandedDepartments, setExpandedDepartments] = useState({
    admin: true,
    public: true,
    it: true,
    immigration: true,
    recruitment: true,
    deployment: true,
    aftercare: true
  });
  const chatEndRef = useRef(null);

  useEffect(() => {
    if (initialTarget?.email) {
      setSelected(initialTarget.email);
      setSelectedConversationId(null);
    }
  }, [initialTarget]);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  // Use a full, absolute timestamp for every message in the admin inbox.
  // The browser's local timezone is used. Legacy MongoDB messages without a
  // createdAt field fall back to the timestamp encoded in their ObjectId.
  const getMessageDate = (value) => {
    const raw = value && typeof value === 'object'
      ? (value.createdAt || value.created_at || value.timestamp || value.sentAt || value.time)
      : value;

    if (raw) {
      const parsed = new Date(raw);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }

    const id = value && typeof value === 'object' ? value._id || value.id : value;
    const idString = String(id || '');
    if (/^[a-f0-9]{24}$/i.test(idString)) {
      const seconds = Number.parseInt(idString.slice(0, 8), 16);
      const parsed = new Date(seconds * 1000);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }

    return null;
  };

  const formatMessageTimestamp = (value) => {
    const date = getMessageDate(value);
    if (!date) return '';
    try {
      return new Intl.DateTimeFormat(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
      }).format(date);
    } catch {
      return '';
    }
  };

  const getAdminHeaders = () => {
    const { adminToken } = getTokens();
    return {
      'Content-Type': 'application/json',
      ...(adminToken ? {
        'Authorization': `AdminBearer ${adminToken}`,
        'x-admin-token': adminToken
      } : {})
    };
  };

  const readResponse = async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success !== true) {
      throw new Error(data.error || data.message || `Request failed (${response.status})`);
    }
    return data;
  };

  useEffect(() => {
    let cancelled = false;
    const loadHistory = async () => {
      setLoadingHistory(true);
      setMessageError('');
      try {
        const conversationsResponse = await fetch(`${API_BASE}/api/admin/messaging/conversations`, {
          credentials: 'include',
          headers: getAdminHeaders()
        });
        const conversationsData = await readResponse(conversationsResponse);
        const allConversations = conversationsData.conversations || [];
        if (!cancelled) setDepartmentConversations(allConversations);

        // Resolve an initial email selection once, but after that always use the
        // exact conversation id chosen in the sidebar. Matching by participant
        // email on every refresh was allowing the first matching row to win.
        let conversation = selectedConversationId
          ? allConversations.find(item => String(item._id) === String(selectedConversationId))
          : null;

        if (!conversation && selected) {
          conversation = allConversations.find(item => {
            const participantMatch = (item.participants || []).some(email =>
              String(email).trim().toLowerCase() === String(selected).trim().toLowerCase()
            );
            return participantMatch &&
              String(item.department || 'admin').trim().toLowerCase() === String(department || 'admin').trim().toLowerCase();
          }) || null;
          if (conversation && !cancelled) setSelectedConversationId(String(conversation._id));
        }

        if (!conversation) {
          if (!cancelled) setMessages(prev => ({ ...prev, [selectedConversationId || selected || '__new__']: [] }));
          return;
        }

        const historyResponse = await fetch(
          `${API_BASE}/api/admin/messaging/messages/${conversation._id}`,
          { credentials: 'include', headers: getAdminHeaders() }
        );
        const historyData = await readResponse(historyResponse);
        if (!cancelled) {
          setMessages(prev => ({ ...prev, [String(conversation._id)]: historyData.messages || [] }));
          setDepartmentConversations(previous => previous.map(item =>
            String(item._id) === String(conversation._id)
              ? { ...item, unreadCount: 0 }
              : item
          ));
          window.dispatchEvent(new CustomEvent('admin-messaging-read'));
        }
      } catch (error) {
        if (!cancelled) setMessageError(error.message || 'Could not load this conversation.');
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    };

    loadHistory();
    return () => { cancelled = true; };
  }, [selected, selectedConversationId, department]);

  const sendMessage = async () => {
    if (
      !input.trim() ||
      loading ||
      (
        department !== "public" &&
        !selected
      )
    ) {
      return;
    }

    setLoading(true);
    setMessageError("");

    try {
      const content =
        input.trim();

      if (
        department ===
        "public"
      ) {
        const response =
          await fetch(
            `${API_BASE}/api/admin/messaging/broadcast`,
            {
              method:
                "POST",
              credentials:
                "include",
              headers:
                getAdminHeaders(),
              body:
                JSON.stringify({
                  content
                })
            }
          );

        const data = await readResponse(response);
        if (data.conversation?._id) {
          setSelectedConversationId(String(data.conversation._id));
        }
        setInput("");
        return;
      }

      const response =
        await fetch(
          `${API_BASE}/api/admin/messaging/send`,
          {
            method:
              "POST",
            credentials:
              "include",
            headers:
              getAdminHeaders(),
            body:
              JSON.stringify({
                recipientEmail:
                  selected,
                content,
                department
              })
          }
        );

      const data =
        await readResponse(
          response
        );

      const newMessage =
        data.message || {
          _id:
            Date.now()
              .toString(),
          senderEmail:
            "admin",
          content,
          department,
          createdAt:
            new Date()
              .toISOString()
        };

      const resolvedConversationId = String(
        data.conversation?._id || selectedConversationId || selected
      );
      if (data.conversation?._id) {
        setSelectedConversationId(String(data.conversation._id));
      }

      setMessages(
        previous => ({
          ...previous,
          [resolvedConversationId]: [
            ...(previous[resolvedConversationId] || []),
            newMessage
          ]
        })
      );

      setInput("");
    } catch (
      error
    ) {
      console.error(
        "Failed to send message:",
        error
      );

      setMessageError(
        error.message ||
        "Could not send the message."
      );
    } finally {
      setLoading(false);
    }
  };

  const runMessageSearch = async value => {
    const query = String(value || "").trim();
    setMessageSearch(query);
    if (!query) { setMessageSearchResults([]); return; }
    try {
      const response = await fetch(`${API_BASE}/api/admin/messaging/search?q=${encodeURIComponent(query)}`, { credentials: "include", headers: getAdminHeaders() });
      const data = await readResponse(response);
      setMessageSearchResults(Array.isArray(data.results) ? data.results : []);
    } catch (error) {
      setMessageSearchResults([]);
      setMessageError(error.message || "Could not search messages.");
    }
  };

  const threads = users.map(u => ({ email: u.email, name: u.name, isActive: u.isActive }));
  const departments = [
    { id: "admin", label: "Admin Messages" },
    { id: "public", label: "Public Messages" },
    { id: "it", label: "IT Messages" },
    { id: "recruitment", label: "Recruitment" },
    { id: "immigration", label: "Immigration" },
    { id: "deployment", label: "Deployment" },
    { id: "aftercare", label: "Aftercare" }
  ];
  const getConversationEmail = conversation =>
    (conversation.participants || []).find(email => {
      const normalized = String(email || '').trim().toLowerCase();
      return normalized !== 'admin' && !normalized.startsWith('admin@');
    });
  const getConversationName = conversation => {
    const email = getConversationEmail(conversation);
    const thread = threads.find(item => String(item.email).toLowerCase() === String(email).toLowerCase());
    return thread?.name || email?.split('@')[0] || 'Unknown user';
  };
  const getConversationUnreadCount = conversation => {
    // Newer API responses provide the full count. Fall back to the populated
    // last message so the badge remains useful during a backend rollout.
    if (Object.prototype.hasOwnProperty.call(conversation, "unreadCount")) {
      return Number(conversation.unreadCount || 0);
    }

    const lastMessage = conversation.lastMessage;
    const sentByAdmin =
      String(lastMessage?.senderEmail || "").toLowerCase() === "admin";

    return lastMessage && !lastMessage.isRead && !sentByAdmin ? 1 : 0;
  };
  const conversationsByDepartment = department => {
    if (department === "public") {
      return [];
    }

    const uniqueConversations = new Map();
    departmentConversations
      .filter(conversation =>
        String(conversation.department || 'admin').trim().toLowerCase() === department &&
        getConversationEmail(conversation)
      )
      .forEach(conversation => {
        const email = getConversationEmail(conversation).trim().toLowerCase();
        const existing = uniqueConversations.get(email);
        if (!existing || new Date(conversation.lastMessageAt || 0) > new Date(existing.lastMessageAt || 0)) {
          uniqueConversations.set(email, conversation);
        }
      });
    return Array.from(uniqueConversations.values());
  };
  const selectConversation = (conversation, departmentId) => {
    const email = getConversationEmail(conversation);

    setDepartment(departmentId);
    setSelected(email);
    setSelectedConversationId(String(conversation._id));
    // Clear the badge immediately on selection; the history endpoint also
    // persists the read state so it remains cleared after a refresh.
    setDepartmentConversations(previous => previous.map(item =>
      item._id === conversation._id
        ? { ...item, unreadCount: 0 }
        : item
    ));
  };
  const activeMessageKey = selectedConversationId || selected || '__new__';
  const chat = messages[activeMessageKey] || [];
  const selectedName =
    threads.find(thread => thread.email === selected)?.name ||
    selected ||
    "";

  return (
    <div className="h-[680px] min-h-[680px] max-h-[680px] w-full min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-200/50 flex">
      <div className="w-[340px] h-full min-h-0 shrink-0 border-r border-slate-200 bg-slate-50/70 overflow-y-auto">
        <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Message inbox</h2>
              <p className="text-xs text-slate-500">Candidate conversations by team</p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2 rounded-xl border bg-slate-50 px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input value={messageSearch} onChange={event => runMessageSearch(event.target.value)} placeholder="Search users or messages..." className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
            {messageSearch && <button type="button" onClick={() => runMessageSearch("")} className="text-xs font-semibold text-slate-500">Clear</button>}
          </div>
          {messageSearch && messageSearchResults.length > 0 && (
            <div className="mt-2 max-h-72 overflow-y-auto rounded-xl border bg-white shadow-sm">
              {messageSearchResults.map(result => (
                <button type="button" key={`${result.conversationId}-${result.department}`} onClick={() => {
                  setDepartment(result.department || "admin");
                  setSelected(result.email);
                  setSelectedConversationId(String(result.conversationId));
                  setMessageSearchResults([]);
                }} className="w-full border-b px-3 py-3 text-left last:border-b-0 hover:bg-purple-50">
                  <div className="truncate text-sm font-semibold text-slate-800">{result.name || result.email}</div>
                  <div className="truncate text-xs text-slate-500">{result.email}</div>
                  <div className="mt-1 line-clamp-2 text-xs text-slate-600">{result.snippet || "Conversation match"}</div>
                </button>
              ))}
            </div>
          )}
          {messageSearch && messageSearchResults.length === 0 && <div className="mt-2 rounded-xl border bg-white px-3 py-3 text-xs text-slate-500">No matching users or messages.</div>}
        </div>
        {departments.map(item => {
          const departmentThreads =
            conversationsByDepartment(
              item.id
            );
          const isExpanded =
            expandedDepartments[
              item.id
            ];

          return (
            <div key={item.id} className="border-b border-slate-200/80">
              <button
                type="button"
                onClick={() => {
                  setExpandedDepartments(
                    previous => ({
                      ...previous,
                      [item.id]:
                        !previous[
                          item.id
                        ]
                    })
                  );
                  setDepartment(
                    item.id
                  );

                  if (
                    item.id ===
                    "public"
                  ) {
                    setSelected(
                      null
                    );
                  }
                }}
                className={`w-full px-5 py-3 flex items-center justify-between text-left text-sm font-bold transition-colors ${
                  department === item.id
                    ? "bg-purple-50 text-purple-800"
                    : "bg-transparent text-slate-700 hover:bg-white"
                }`}
              >
                <span>{item.label}</span>
                {item.id === "public" && <span className="text-xs font-semibold text-slate-400">Group</span>}
              </button>
              {isExpanded &&
                item.id !== "public" &&
                departmentThreads.length === 0 && (
                  <div className="px-7 py-3 text-xs italic text-slate-400 bg-slate-50">
                    No messages
                  </div>
                )}

              {isExpanded &&
                item.id === "public" && (
                  <button
                    type="button"
                    onClick={() => {
                      setDepartment(
                        "public"
                      );
                      setSelected(
                        null
                      );
                    }}
                    className={`w-full px-7 py-3 text-left border-t border-slate-100 transition ${
                      department === "public"
                        ? "bg-purple-100"
                        : "bg-gray-50 hover:bg-purple-50"
                    }`}
                  >
                    <div className="text-sm font-semibold text-gray-900">
                      Public Messages
                    </div>
                    <div className="text-xs text-gray-500">
                      Post a message visible to all candidates
                    </div>
                  </button>
                )}

              {isExpanded && item.id !== "public" && departmentThreads.map(conversation => {
                const email = getConversationEmail(conversation);
                return (
                  <button
                    type="button"
                    key={conversation._id}
                    onClick={() => selectConversation(conversation, item.id)}
                    className={`w-full px-5 py-3 text-left border-t border-slate-100 transition ${
                      selected === email &&
                      department === item.id
                        ? "bg-purple-100/80"
                        : getConversationUnreadCount(conversation) > 0
                          ? "bg-white hover:bg-purple-50"
                          : "bg-slate-50/50 hover:bg-purple-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-purple-100 text-sm font-bold text-purple-700">
                          {getConversationName(conversation).charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className={`truncate text-sm ${getConversationUnreadCount(conversation) > 0 ? "font-bold text-slate-900" : "font-semibold text-slate-700"}`}>
                            {getConversationName(conversation)}
                          </div>
                          <div className="truncate text-xs text-slate-500">{conversation.lastMessage?.content || email}</div>
                          {conversation.lastMessage && (
                            <div
                              className="mt-0.5 truncate text-[10px] text-slate-400"
                              title={String(conversation.lastMessage.createdAt || conversation.lastMessage.created_at || '')}
                            >
                              {formatMessageTimestamp(conversation.lastMessage)}
                            </div>
                          )}
                        </div>
                      </div>
                      {getConversationUnreadCount(conversation) > 0 && <span className="inline-flex min-w-4 shrink-0 items-center justify-center rounded-full bg-emerald-600 px-1 py-0.5 text-[10px] font-bold leading-none text-white">{getConversationUnreadCount(conversation)}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="h-full min-h-0 min-w-0 flex-1 flex flex-col overflow-hidden bg-slate-50/50">
        {department === "public" ? (
          <>
            <div className="border-b px-5 py-4 bg-white shadow-sm">
              <h3 className="font-bold text-gray-900">
                Public Messages
              </h3>
              <p className="text-xs text-gray-500">
                Messages posted here are visible to the candidate community.
              </p>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center bg-gray-50/50 px-8 text-center">
              <MessageSquare className="mb-3 h-12 w-12 text-purple-200" />
              <p className="font-semibold text-gray-700">
                Public message
              </p>
              <p className="mt-1 max-w-md text-sm text-gray-500">
                Use the composer below to post a public message to all candidates. Individual replies should be handled in the appropriate Admin, IT, Recruitment, Immigration, Deployment, or Aftercare section.
              </p>

              {messageError && (
                <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {messageError}
                </div>
              )}
            </div>

            <div className="p-4 border-t bg-white flex gap-3">
              <input
                value={input}
                onChange={event =>
                  setInput(
                    event.target.value
                  )
                }
                onKeyDown={event =>
                  event.key === "Enter" &&
                  sendMessage()
                }
                placeholder="Post a public message..."
                className="flex-1 px-4 py-2.5 rounded-xl border focus:outline-none focus:ring-2 focus:ring-purple-500 bg-gray-50"
              />

              <button
                type="button"
                onClick={sendMessage}
                disabled={
                  loading ||
                  !input.trim()
                }
                className="px-6 py-2.5 rounded-xl text-white font-bold transition hover:opacity-90 disabled:opacity-50 shadow-sm flex items-center gap-2"
                style={{
                  background:
                    THEME.brand
                }}
              >
                {loading
                  ? "Posting"
                  : "Post"}{" "}
                <Send className="w-4 h-4" />
              </button>
            </div>
          </>
        ) : !selected ? (
          <div className="flex-1 flex flex-col items-center justify-center px-8 text-center text-slate-400">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-purple-100 text-purple-600"><MessageSquare className="h-8 w-8" /></div>
            <p className="font-semibold text-slate-700">Select a conversation</p>
            <p className="mt-1 text-sm">Choose a candidate from the inbox to read and reply.</p>
          </div>
        ) : (
          <>
            <div className="z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4 shadow-sm">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-purple-600 font-bold text-white">
                  {selectedName.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                <h3 className="truncate font-bold text-slate-900">{selectedName}</h3>
                <p className="truncate text-xs text-slate-500">
                  {selected}
                  {" • "}
                  {departments.find(
                    item =>
                      item.id === department
                  )?.label || department}
                </p>
                </div>
              </div>
              <span className="rounded-full bg-purple-50 px-3 py-1 text-xs font-semibold text-purple-700">{departments.find(item => item.id === department)?.label || department}</span>
            </div>
            <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-slate-100/60 p-6">
              {messageError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{messageError}</div>}
              {loadingHistory ? (
                <div className="text-center text-xs text-gray-400 mt-4">Loading conversation...</div>
              ) : chat.length === 0 ? (
                <div className="text-center text-xs text-gray-400 mt-4">This is the start of your conversation.</div>
              ) : (
                chat.map((msg) => (
                  <div key={msg._id || msg.id} className={`flex ${msg.senderEmail === 'admin' || msg.from === 'admin' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`w-fit min-w-0 max-w-[78%] break-words [overflow-wrap:anywhere] whitespace-pre-wrap rounded-2xl text-sm shadow-sm ${msg.senderEmail === 'admin' || msg.from === 'admin' ? 'text-white rounded-br-sm' : 'border border-slate-200 bg-white text-slate-800 rounded-bl-sm'}`} style={{ background: msg.senderEmail === 'admin' || msg.from === 'admin' ? THEME.brand : '' }}>
                      <div className="px-4 pt-2.5">
                        {msg.content || msg.text}
                      </div>
                      <div
                        className={`px-4 pb-2.5 pt-1 text-[10px] ${msg.senderEmail === 'admin' || msg.from === 'admin' ? 'text-white/70' : 'text-slate-400'}`}
                        title={String(msg.createdAt || msg.created_at || msg.timestamp || msg.sentAt || '')}
                      >
                        {formatMessageTimestamp(msg)}
                      </div>
                    </div>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>
            <div className="flex shrink-0 min-w-0 gap-3 border-t border-slate-200 bg-white p-4">
              <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendMessage()} placeholder={`Message ${selectedName}...`} className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500" />
              <button onClick={sendMessage} disabled={loading || !input.trim()} className="flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50" style={{ background: THEME.brand }}>
                {loading ? 'Sending' : 'Send'} <Send className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};


const RequestAttachmentViewer = ({ document, onClose }) => {
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [url, setUrl] = useState(""), [contentType, setContentType] = useState("");
  useEffect(() => {
    let active = true, objectUrl = "";
    (async () => {
      try {
        const { adminToken } = getTokens();
        const id = String(document?.attachment_id || document?.crm_attachment_id || document?.recruit_attachment_id || document?.pending_upload_id || document?.id || "").trim();
        if (!adminToken || !id) throw new Error(!adminToken ? "Admin session is unavailable. Please sign in again." : "This inquiry attachment has no file ID.");
        const query = new URLSearchParams({ email: String(document?.candidate_email || ""), source: String(document?.source || "crm"), name: String(document?.document_name || "Inquiry attachment") });
        if (document?.crm_record_id || document?.deal_id) query.set("crmRecordId", String(document?.crm_record_id || document?.deal_id || ""));
        if (document?.recruit_record_id || document?.recruit_candidate_id) query.set("recruitRecordId", String(document?.recruit_record_id || document?.recruit_candidate_id || ""));
        if (document?.custom_module1_record_id || document?.recruit_custom_module1_record_id) query.set("customModule1RecordId", String(document?.custom_module1_record_id || document?.recruit_custom_module1_record_id || ""));
        if (document?.field) query.set("field", String(document.field));
        if (document?.field_upload === true || document?.fieldUpload === true) query.set("fieldUpload", "true");
        const response = await fetch(`${API_BASE}/api/admin/documents/download/${encodeURIComponent(id)}?${query.toString()}`, {credentials:"include",cache:"no-store",headers:{Authorization:`AdminBearer ${adminToken}`,"x-admin-token":adminToken}});
        if (!response.ok) { const payload = await response.clone().json().catch(()=>({})); throw new Error(payload.error || payload.message || `Server returned ${response.status}`); }
        const blob = await response.blob(); if (!blob.size) throw new Error("The attachment is empty.");
        if (!active) return; objectUrl=URL.createObjectURL(blob); setUrl(objectUrl); setContentType(blob.type || document?.file_type || "");
      } catch(e) { if(active) setError(e.message || "Unable to open the inquiry attachment."); } finally { if(active) setLoading(false); }
    })();
    return () => { active=false; if(objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [document]);
  if(!document) return null;
  const pdf=contentType.includes("pdf") || /\.pdf$/i.test(document.document_name||"");
  const image=contentType.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif)$/i.test(document.document_name||"");
  return <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-3 sm:p-5"><div className="flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b px-4 py-3"><h3 className="truncate font-bold">{document.document_name || "Inquiry attachment"}</h3><button type="button" onClick={onClose} className="rounded-lg border px-3 py-2 text-sm font-semibold">Close</button></div><div className="min-h-0 flex-1 overflow-auto bg-gray-100 p-2">{loading&&<div className="flex h-full items-center justify-center text-sm text-gray-500">Loading attachment...</div>}{!loading&&error&&<div className="flex h-full items-center justify-center text-sm text-red-600">{error}</div>}{!loading&&!error&&pdf&&url&&<iframe src={`${url}#toolbar=1&navpanes=0`} title={document.document_name||"Inquiry attachment"} className="h-full min-h-[70vh] w-full rounded-lg bg-white"/>}{!loading&&!error&&image&&url&&<div className="flex min-h-full items-center justify-center rounded-lg bg-white p-4"><img src={url} alt={document.document_name||"Inquiry attachment"} className="max-h-full max-w-full object-contain"/></div>}{!loading&&!error&&!pdf&&!image&&url&&<div className="flex h-full items-center justify-center"><a href={url} download={document.document_name||"inquiry-attachment"} className="rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white">Download attachment</a></div>}</div></div></div>;
};

const AdminRequestsPanel = ({ onOpenUser, notificationTarget = null, onReturnToNotifications }) => {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [selectedCandidate, setSelectedCandidate] = useState("");
  const [requestAttachment, setRequestAttachment] = useState(null);
  const [rejectingRequest, setRejectingRequest] = useState(null);
  const [requestRejectionReason, setRequestRejectionReason] = useState("");
  const [evidenceBusyId, setEvidenceBusyId] = useState("");
  const [evidenceRejectTarget, setEvidenceRejectTarget] = useState(null);
  const [evidenceRejectReason, setEvidenceRejectReason] = useState("");

  const decideEvidence = async (request, kind, action, reason = "") => {
    const details = request?.details || {};
    const isPassport = kind === "passport";
    const attachmentId = String(
      isPassport
        ? (details.passport_pending_upload_id || details.passport_attachment_id || "")
        : (details.evidence_pending_upload_id || details.evidence_attachment_id || "")
    ).trim();
    const approvalKey = String(
      isPassport
        ? (details.passport_approval_key || (attachmentId ? `pending:${attachmentId}` : ""))
        : (details.evidence_approval_key || (attachmentId ? `pending:${attachmentId}` : ""))
    ).trim();

    if (!attachmentId || !approvalKey) {
      alert("This evidence has no approval identifier. Re-submit it using the updated Inquiry page.");
      return;
    }

    setEvidenceBusyId(`${request._id}:${kind}:${action}`);
    try {
      const { adminToken } = getTokens();
      const response = await fetch(
        `${API_BASE}/api/admin/documents/${encodeURIComponent(request.candidate_email)}/${encodeURIComponent(approvalKey)}/approval`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            Authorization: `AdminBearer ${adminToken}`,
            "x-admin-token": adminToken,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            action,
            reason,
            document: {
              attachment_id: attachmentId,
              pending_upload_id: attachmentId,
              document_name: isPassport
                ? (details.passport || details.passportDocumentName || "Dependent evidence")
                : (details.evidenceFileName || details.evidence_file_name || "Supporting Evidence"),
              source: "pending",
              destination: "crm",
              document_category: isPassport
                ? "dependant-passport"
                : (request.request_type === "embassy_change" ? "embassy-transfer-evidence" : "additional-inquiry-evidence"),
              category_key: isPassport
                ? "dependant-passport"
                : (request.request_type === "embassy_change" ? "embassy-transfer-evidence" : "additional-inquiry-evidence"),
              section: request.request_type === "embassy_change"
                ? "Embassy Transfer"
                : request.request_type === "add_dependant"
                  ? "Dependants"
                  : "Additional Inquiries",
              document_department: "Immigration",
              crm_record_id: isPassport ? (details.passport_deal_id || null) : (details.evidence_deal_id || null)
            }
          })
        }
      );
      let data = await response.json().catch(() => ({}));
      if (response.status === 202 && action === "approve") {
        const pollUrl=`${API_BASE}/api/admin/documents/${encodeURIComponent(request.candidate_email)}/${encodeURIComponent(approvalKey)}/approval-job`;
        let confirmed=false;
        for(let i=0;i<15;i++) {
          await new Promise(resolve=>window.setTimeout(resolve,2000));
          const statusResponse=await fetch(pollUrl,{credentials:"include",headers:{Authorization:`AdminBearer ${adminToken}`,"x-admin-token":adminToken}});
          if(!statusResponse.ok) continue;
          const job=await statusResponse.json();
          if(job.job_status==="completed"&&job.approval_status==="approved") {confirmed=true;break;}
          if(["failed","needs_review"].includes(job.job_status)) throw new Error(job.job_error||"Evidence approval needs review.");
        }
        if(!confirmed) {alert("Evidence approval is queued, not confirmed. Check the status again shortly.");return;}
        data={success:true,approval_status:"approved"};
      }
      if (!response.ok && response.status!==202 || data.success !== true) {
        throw new Error(data.error || "Unable to update evidence approval.");
      }
      alert(action === "approve" ? "Evidence approved successfully." : "Evidence rejected successfully.");
      await load();
    } catch (error) {
      alert(error.message || "Unable to update evidence approval.");
    } finally {
      setEvidenceBusyId("");
    }
  };

  const load = useCallback(async () => {
    try {
      const { adminToken, userToken } = getTokens();
      const response = await fetch(
        `${API_BASE}/api/admin/requests?pendingOnly=true&_=${Date.now()}`,
        {
          cache:"no-store",
          credentials:"include",
          headers:{
            ...(adminToken ? {
              Authorization:`AdminBearer ${adminToken}`,
              "x-admin-token":adminToken
            } : {}),
            ...(!adminToken && userToken ? {
              Authorization:`Bearer ${userToken}`
            } : {})
          }
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success !== true) {
        throw new Error(data.error || "Unable to load requests.");
      }
      setRequests(Array.isArray(data.requests) ? data.requests : []);
    } catch (error) {
      console.error("[Admin Requests]", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(() => { if (document.visibilityState === "visible") load(); }, 120000);
    return () => clearInterval(interval);
  }, [load]);

  const decide = async (request, decision, reason = "") => {
    setBusyId(String(request._id));
    try {
      const { adminToken, userToken } = getTokens();
      const response = await fetch(
        `${API_BASE}/api/admin/requests/${request._id}/decision`,
        {
          method:"POST",
          credentials:"include",
          headers:{
            "Content-Type":"application/json",
            ...(adminToken ? {
              Authorization:`AdminBearer ${adminToken}`,
              "x-admin-token":adminToken
            } : {}),
            ...(!adminToken && userToken ? {
              Authorization:`Bearer ${userToken}`
            } : {})
          },
          body:JSON.stringify({decision, reason})
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success !== true) {
        throw new Error(data.error || "Unable to update request.");
      }
      await load();
    } catch (error) {
      alert(error.message);
    } finally {
      setBusyId("");
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-gray-500">
      {notificationTarget && (
        <div className="mb-4">
          <button
            type="button"
            onClick={onReturnToNotifications}
            className="rounded-lg border bg-white px-3 py-2 text-sm font-medium text-purple-700 hover:bg-purple-50"
          >
            ← Back to notifications
          </button>
        </div>
      )}Loading candidate requests...</div>;
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold">Candidate Inquiries & Requests</h2>
        <p className="text-sm text-gray-500">
          Inquiries and requests are tied to the specific candidate and remain pending until an admin approves or rejects them.
        </p>
      </div>
      {requests.length === 0 ? (
        <div className="rounded-xl border bg-white p-8 text-center text-gray-500">No pending requests.</div>
      ) : (
        requests.map(request => {
          const details = request.details || {};
          const isTravelDependent =
            String(request.request_type || request.type || "").toLowerCase() === "travel_dependant";

          if (isTravelDependent) {
            const requestId = String(request._id || request.id || "");
            const fullName = [details.firstName, details.lastName].filter(Boolean).join(" ");
            return (
              <div key={requestId} className="rounded-xl border border-purple-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-purple-600">Travel and Arrival Planning</p>
                    <h3 className="mt-1 text-base font-bold text-gray-900">Add Dependent Request</h3>
                    <p className="text-sm text-gray-500">{request.candidate_email}</p>
                  </div>
                  <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">Pending Approval</span>
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  <InfoRow label="Name" value={fullName} />
                  <InfoRow label="DOB" value={details.dob} />
                  <InfoRow label="Age" value={details.age} />
                  <InfoRow label="Email" value={details.email} />
                  <InfoRow label="Phone" value={details.phone} />
                  <InfoRow label="Passport" value={details.passport_file_name} />
                </div>
                <div className="mt-4 rounded-xl border border-purple-200 bg-purple-50/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-purple-700">Attached Evidence</p>
                      <p className="mt-1 text-sm font-semibold text-gray-900">
                        {details.passport_file_name || "Dependent passport"}
                      </p>
                      <p className="mt-0.5 text-xs text-gray-500">
                        {details.passport_mime_type || "Passport evidence"}
                      </p>
                    </div>
                    {(details.passport_pending_upload_id || details.passport_attachment_id) ? (
                      <button
                        type="button"
                        onClick={() => {
                          const pendingId = String(details.passport_pending_upload_id || "").trim();
                          const attachmentId = String(details.passport_attachment_id || "").trim();
                          setRequestAttachment({
                            attachment_id: pendingId || attachmentId,
                            pending_upload_id: pendingId,
                            crm_attachment_id: attachmentId,
                            crm_record_id: details.passport_crm_record_id || "",
                            candidate_email: request.candidate_email,
                            source: pendingId ? "pending" : (details.passport_source || "crm"),
                            document_name: details.passport_file_name || "Dependent passport",
                            file_type: details.passport_mime_type || ""
                          });
                        }}
                        className="rounded-lg bg-purple-700 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-800"
                      >
                        Preview Attached Evidence
                      </button>
                    ) : (
                      <span className="rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                        Evidence file reference unavailable
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={async () => {
                    try {
                      const { adminToken } = getTokens();
                      const response = await fetch(`${API_BASE}/api/admin/travel-dependants/${encodeURIComponent(requestId)}/decision`, {
                        method: "POST", credentials: "include",
                        headers: { Authorization: `AdminBearer ${adminToken}`, "x-admin-token": adminToken, "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "approve" })
                      });
                      const data = await response.json().catch(() => ({}));
                      if (!response.ok || data.success !== true) throw new Error(data.error || "Unable to approve dependent.");
                      await load();
                    } catch (error) { alert(error.message || "Unable to approve dependent."); }
                  }} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">
                    Approve Dependent
                  </button>
                  <button type="button" onClick={async () => {
                    const reason = window.prompt("Reason for rejecting this dependent request:");
                    if (reason === null) return;
                    try {
                      const { adminToken } = getTokens();
                      const response = await fetch(`${API_BASE}/api/admin/travel-dependants/${encodeURIComponent(requestId)}/decision`, {
                        method: "POST", credentials: "include",
                        headers: { Authorization: `AdminBearer ${adminToken}`, "x-admin-token": adminToken, "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "reject", reason })
                      });
                      const data = await response.json().catch(() => ({}));
                      if (!response.ok || data.success !== true) throw new Error(data.error || "Unable to reject dependent.");
                      await load();
                    } catch (error) { alert(error.message || "Unable to reject dependent."); }
                  }} className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white">
                    Reject Dependent
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div key={String(request._id)} className="rounded-xl border bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <button
                    type="button"
                    onClick={() => onOpenUser?.({email:request.candidate_email,pendingRequests:[request]})}
                    className="font-bold text-purple-700 hover:underline"
                  >
                    {request.candidate_email}
                  </button>
                  <div className="mt-1 space-y-0.5 text-sm text-gray-600">
                    <p>
                      <span className="font-medium text-gray-700">Username:</span>{" "}
                      {request.candidate_username || "—"}
                    </p>
                    <p>
                      <span className="font-medium text-gray-700">Current stage:</span>{" "}
                      {request.current_stage || "Not available"}
                      {request.current_stage_category
                        ? ` (${request.current_stage_category})`
                        : ""}
                    </p>
                  </div>
                  <p className="mt-1 text-sm font-semibold capitalize">
                    {request.request_type === "embassy_change"
                      ? "Embassy Transfer Request"
                      : request.request_type === "add_dependant"
                        ? "Add Dependant After I-140 Filing Request"
                        : request.request_type === "additional_inquiry"
                          ? "Additional Inquiry"
                          : String(request.request_type || "request").replaceAll("_"," ")}
                  </p>
                  {request.request_type === "add_dependant" ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-indigo-700">
                        Post-I-140 Dependant Request
                      </span>
                      <span className="text-xs text-gray-500">
                        Pending request — not yet an approved profile dependant
                      </span>
                    </div>
                  ) : null}

                  <div className="mt-2 text-sm text-gray-600">
                    {Object.entries(details)
                      .filter(([key]) =>
                        ![
                          "passport_attachment_id",
                          "passport_deal_id",
                          "passport_source",
                          "passport_mime_type",
                          "evidence_attachment_id",
                          "evidence_deal_id",
                          "evidence_source",
                          "evidence_mime_type",
                          "evidence_pending_upload_id",
                          "evidence_approval_key",
                          "evidence_document_id",
                          "passport_pending_upload_id",
                          "passport_approval_key"
                        ].includes(key)
                      )
                      .map(([key,value]) => (
                        <div key={key}>
                          <span className="font-medium">{key.replaceAll("_"," ")}:</span>{" "}
                          {String(value ?? "")}
                        </div>
                      ))}

                    {request.request_type === "add_dependant" &&
                      (details.passport_pending_upload_id || details.passport_attachment_id) && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const pendingId = String(
                                details.passport_pending_upload_id || ""
                              ).trim();
                              const attachmentId = String(
                                details.passport_attachment_id || ""
                              ).trim();

                              setRequestAttachment({
                                attachment_id: pendingId || attachmentId,
                                pending_upload_id: pendingId,
                                crm_attachment_id: attachmentId,
                                candidate_email: request.candidate_email,
                                source: pendingId
                                  ? "pending"
                                  : (details.passport_source || "crm"),
                                crm_record_id:
                                  details.passport_deal_id ||
                                  details.passport_crm_record_id ||
                                  "",
                                document_name:
                                  details.passport ||
                                  details.passportDocumentName ||
                                  details.passport_file_name ||
                                  "Dependent passport evidence",
                                file_type:
                                  details.passport_mime_type ||
                                  ""
                              });
                            }}
                            className="rounded-lg border border-purple-200 px-3 py-2 text-xs font-semibold text-purple-700"
                          >
                            View Dependent Evidence
                          </button>
                          <button type="button" disabled={Boolean(evidenceBusyId)} onClick={() => decideEvidence(request, "passport", "approve")} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                            Approve Evidence
                          </button>
                          <button type="button" disabled={Boolean(evidenceBusyId)} onClick={() => { setEvidenceRejectTarget({request, kind:"passport"}); setEvidenceRejectReason(""); }} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                            Reject Evidence
                          </button>
                        </div>
                      )}

                    {(request.request_type === "embassy_change" ||
                      request.request_type === "additional_inquiry") &&
                      details.evidence_attachment_id && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setRequestAttachment({
                              attachment_id: details.evidence_pending_upload_id || details.evidence_attachment_id,
                              pending_upload_id: details.evidence_pending_upload_id || details.evidence_attachment_id,
                              candidate_email: request.candidate_email,
                              source: details.evidence_pending_upload_id ? "pending" : (details.evidence_source || "crm"),
                              crm_record_id: details.evidence_deal_id || "",
                              recruit_record_id: details.evidence_recruit_record_id || details.recruit_record_id || "",
                              custom_module1_record_id: details.evidence_custom_module1_record_id || "",
                              document_name: details.evidenceFileName || details.evidence_file_name || "Supporting Evidence",
                              file_type: details.evidence_mime_type || ""
                            })}
                            className="rounded-lg border border-purple-200 px-3 py-2 text-xs font-semibold text-purple-700"
                          >
                            View Supporting Evidence
                          </button>
                          <button type="button" disabled={Boolean(evidenceBusyId)} onClick={() => decideEvidence(request, "evidence", "approve")} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                            Approve Evidence
                          </button>
                          <button type="button" disabled={Boolean(evidenceBusyId)} onClick={() => { setEvidenceRejectTarget({request, kind:"evidence"}); setEvidenceRejectReason(""); }} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
                            Reject Evidence
                          </button>
                        </div>
                      )}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => decide(request,"approve")}
                    disabled={busyId === String(request._id)}
                    className="rounded-lg bg-green-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => { setRejectingRequest(request); setRequestRejectionReason(""); }}
                    disabled={busyId === String(request._id)}
                    className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            </div>
          );
        })
      )}
      {requestAttachment && <RequestAttachmentViewer document={requestAttachment} onClose={() => setRequestAttachment(null)} />}
      {evidenceRejectTarget && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-gray-900">Reject evidence</h3>
            <p className="mt-2 text-sm text-gray-600">Select the rejection reason for this evidence document.</p>
            <select value={evidenceRejectReason} onChange={event => setEvidenceRejectReason(event.target.value)} className="mt-4 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm">
              <option value="">Select a reason</option>
              {ADMIN_DOCUMENT_REJECTION_REASONS.map(reason => (
                <option key={reason.value} value={`${reason.label} - ${reason.description}`}>
                  {reason.label} - {reason.description}
                </option>
              ))}
            </select>
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={() => { setEvidenceRejectTarget(null); setEvidenceRejectReason(""); }} className="rounded-lg border px-4 py-2 text-sm font-semibold">Cancel</button>
              <button
                type="button"
                disabled={!evidenceRejectReason || Boolean(evidenceBusyId)}
                onClick={async () => {
                  await decideEvidence(evidenceRejectTarget.request, evidenceRejectTarget.kind, "reject", evidenceRejectReason);
                  setEvidenceRejectTarget(null);
                  setEvidenceRejectReason("");
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Reject evidence
              </button>
            </div>
          </div>
        </div>
      )}

      {rejectingRequest && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-bold text-gray-900">Reject request</h3>
            <p className="mt-2 text-sm text-gray-600">Select the same rejection reason used for document approvals.</p>
            <select
              value={requestRejectionReason}
              onChange={event => setRequestRejectionReason(event.target.value)}
              className="mt-4 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
            >
              <option value="">Select a reason</option>
              {ADMIN_DOCUMENT_REJECTION_REASONS.map(reason => (
                <option key={reason.value} value={`${reason.label} - ${reason.description}`}>
                  {reason.label} - {reason.description}
                </option>
              ))}
            </select>
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={() => { setRejectingRequest(null); setRequestRejectionReason(""); }} className="rounded-lg border px-4 py-2 text-sm font-semibold">Cancel</button>
              <button
                type="button"
                disabled={!requestRejectionReason || busyId === String(rejectingRequest._id)}
                onClick={async () => {
                  await decide(rejectingRequest, "reject", requestRejectionReason);
                  setRejectingRequest(null);
                  setRequestRejectionReason("");
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Reject request
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// Display a verified candidate name separately from the email in Admin Receipts.
// Never use the email as the name: that previously rendered the email twice.
const receiptCandidateDisplayName = (email, directoryItem, report, zohoNames = {}) => {
  const candidate = readAdminFastCache('users')?.find?.(
    u => String(u.email || u.candidate_email || '').trim().toLowerCase() === String(email || '').trim().toLowerCase()
  );
  const key = String(email || '').trim().toLowerCase();
  const names = [
    zohoNames[key],
    directoryItem?.candidate_name, directoryItem?.candidateName,
    candidate?.name, candidate?.full_name, candidate?.fullName,
    candidate?.Full_Name, candidate?.Candidate_Name,
    [candidate?.first_name || candidate?.First_Name, candidate?.last_name || candidate?.Last_Name].filter(Boolean).join(' '),
    report?.candidate_name
  ];
  const normalizedEmail=String(email||'').trim().toLowerCase();
  const localPart=normalizedEmail.split('@')[0];
  const verifiedName = names.find(value => typeof value === 'string' && value.trim() &&
    !value.includes('@') && value.trim().toLowerCase() !== localPart &&
    !/^(?:candidate|unknown|name unavailable|n\/?a)$/i.test(value.trim()))?.trim();
  if (verifiedName) return verifiedName;
  // Last fallback: turn the email username into a readable label, without
  // repeating the full email that appears on the next line.
  const emailUsername = String(email || '').trim().split('@')[0] || '';
  const readableUsername = emailUsername.replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return readableUsername
    ? readableUsername.replace(/\b[a-z]/g, character => character.toUpperCase())
    : 'Name unavailable';
};

const AdminReceiptsPanel = () => {
  const [receipts, setReceipts] = useState([]);
  const [receiptsNextPage,setReceiptsNextPage]=useState(null);
  const [receiptsLoadingMore,setReceiptsLoadingMore]=useState(false);
  const [receiptRejectReasons, setReceiptRejectReasons] = useState({});
  const [receiptOtherReasons, setReceiptOtherReasons] = useState({});
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState({});
  const [sideDrafts, setSideDrafts] = useState({});
  const [busyId, setBusyId] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [selectedCandidate, setSelectedCandidate] = useState("");
  const [receiptPreview, setReceiptPreview] = useState(null);
  const [reportPreview, setReportPreview] = useState(null);
  const [receiptCandidates,setReceiptCandidates]=useState([]);
  const [receiptZohoNames,setReceiptZohoNames]=useState({});
  const [receiptNamesLoading,setReceiptNamesLoading]=useState(false);
  const [receiptNamesError,setReceiptNamesError]=useState('');
  const [receiptNamesRefreshKey,setReceiptNamesRefreshKey]=useState(0);
  const [receiptCandidateTotal,setReceiptCandidateTotal]=useState(0);
  const [receiptGroupsPartial,setReceiptGroupsPartial]=useState(false);
  const [receiptDirectoryError,setReceiptDirectoryError]=useState('');
  const [unlinkedPreview,setUnlinkedPreview]=useState([]);
  const [unlinkedPreviewPage,setUnlinkedPreviewPage]=useState(null);
  const [unlinkedBusy,setUnlinkedBusy]=useState(false);
  const loadUnlinked=useCallback(async(page=0)=>{
    setUnlinkedBusy(true);
    try{
      const response=await fetch(`${API_BASE}/api/admin/receipt-unlinked-preview?page=${page}`,{
        headers:adminNotificationHeaders(),credentials:'include',cache:'no-store'});
      const data=await response.json();
      if(!response.ok||!data.success)throw Error(data.error||'Unable to retrieve saved receipts');
      setUnlinkedPreview(old=>page? [...old,...(data.receipts||[])]:data.receipts||[]);
      setUnlinkedPreviewPage(data.hasMore?data.nextPage:null);
    }catch(error){setReceiptDirectoryError(error.message||'Unable to retrieve receipt details');}
    finally{setUnlinkedBusy(false);}
  },[]);
  useEffect(()=>{
    let active=true;const controller=new AbortController();
    const {adminToken,userToken}=getTokens();
    const headers=adminToken?{Authorization:`AdminBearer ${adminToken}`,'x-admin-token':adminToken}
      :userToken?{Authorization:`Bearer ${userToken}`} : {};
    fetch(`${API_BASE}/api/admin/receipt-candidates-lite`,{credentials:'include',cache:'no-store',headers,signal:controller.signal})
      .then(async r=>{const d=await r.json();if(!r.ok||!d.success)throw Error(d.error||'Receipt directory unavailable');return d;})
      .then(d=>{if(!active)return;setReceiptCandidates(d.candidates||[]);setReceiptCandidateTotal(Number(d.total||0));
        setReceiptGroupsPartial(Boolean(d.truncated));if(d.unlinked)setReceiptDirectoryError(`${d.unlinked} historical receipt(s) have no linked candidate email in saved metadata; they require data reconciliation.`);})
      .catch(e=>{if(active&&e.name!=='AbortError')setReceiptDirectoryError(e.message||'Receipt directory unavailable');});
    return ()=>{active=false;controller.abort()};
  },[]);
  // Resolve receipt owner names through the SAME batched CRM/Recruit snapshot
  // as Admin Users. Never call Zoho individually for each receipt card.
  // This endpoint returns saved PostgreSQL names immediately and schedules any
  // missing identities for a coalesced background Zoho refresh.
  const receiptEmailsKey=useMemo(()=>[...new Set(receiptCandidates
    .map(item=>String(item?.email||'').trim().toLowerCase()).filter(email=>email.includes('@')))]
    .sort().join('|'),[receiptCandidates]);
  useEffect(()=>{
    if(!receiptEmailsKey)return undefined;
    let cancelled=false;
    const controller=new AbortController();
    let retryTimer=null;
    const emails=receiptEmailsKey.split('|');
    const {adminToken,userToken}=getTokens();
    const headers={"Content-Type":"application/json",
      ...(adminToken?{Authorization:`AdminBearer ${adminToken}`,'x-admin-token':adminToken}
      :userToken?{Authorization:`Bearer ${userToken}`}:{})};
    const resolveNames=async()=>{
      setReceiptNamesLoading(true);
      setReceiptNamesError('');
      try{
        // Three bounded reads in total. No forced rebuild and no request fanout.
        for(let attempt=0;attempt<3&&!cancelled;attempt++){
          const response=await fetch(`${API_BASE}/api/admin/user-departments`,{
            method:'POST',headers,credentials:'include',cache:'no-store',
            body:JSON.stringify({emails}),signal:controller.signal});
          const result=await response.json().catch(()=>({}));
          if(!response.ok||result.success!==true)
            throw new Error(result.error||'Zoho candidate names are temporarily unavailable');
          const verified={};
          for(const [email,person] of Object.entries(result.users||{})){
            const name=String(person?.name||'').trim();
            const source=String(person?.nameSource||'');
            // Prefer actual Zoho names; fall back to genuine saved portal/auth
            // identities when Zoho has no match. Reject fabricated email-prefix
            // names and temporary backend fallbacks.
            const normalizedEmail=String(email||'').trim().toLowerCase();
            const localPart=normalizedEmail.split('@')[0];
            const isRecordedSource=/(?:zoho|crm|recruit|userauth|loginlog|portal)/i.test(source) &&
              !/(?:fallback|temporary|generated|inferred)/i.test(source);
            const isRealName=name && !name.includes('@') &&
              name.toLowerCase()!==localPart &&
              !/^(?:candidate|unknown|name unavailable|n\/?a)$/i.test(name);
            if(normalizedEmail.includes('@') && isRecordedSource && isRealName)
              verified[normalizedEmail]=name;
          }
          if(cancelled)return;
          setReceiptZohoNames(previous=>({...previous,...verified}));
          if(emails.every(email=>verified[email])||attempt===2)break;
          await new Promise(resolve=>{retryTimer=window.setTimeout(resolve,6000);});
        }
      }catch(error){
        if(!cancelled&&error.name!=='AbortError')
          setReceiptNamesError(error.message||'Candidate name lookup failed');
      }finally{if(!cancelled)setReceiptNamesLoading(false);}
    };
    void resolveNames();
    return ()=>{cancelled=true;controller.abort();if(retryTimer!==null)window.clearTimeout(retryTimer);};
  },[receiptEmailsKey,receiptNamesRefreshKey]);

  // Empty candidate grouping must not create an empty Receipts page.
  // Read one lightweight, VIEW-ONLY metadata page when ownership is still unresolved.
  useEffect(()=>{
    if(receiptCandidateTotal>0 && !receiptCandidates.length && !unlinkedPreview.length)
      void loadUnlinked(0);
  },[receiptCandidateTotal,receiptCandidates.length,loadUnlinked]);

  const load = useCallback(async (page=0) => {
    if(page>0)setReceiptsLoadingMore(true);
    try {
      const { adminToken, userToken } = getTokens();
      const response = await fetch(
        `${API_BASE}/api/admin/receipts?limit=25&page=${page}${selectedCandidate?`&candidateEmail=${encodeURIComponent(selectedCandidate)}`:''}`,
        {
          cache:"no-store",
          credentials:"include",
          headers:{
            ...(adminToken ? {
              Authorization:`AdminBearer ${adminToken}`,
              "x-admin-token":adminToken
            } : {}),
            ...(!adminToken && userToken ? {
              Authorization:`Bearer ${userToken}`
            } : {})
          }
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success !== true) {
        throw new Error(data.error || "Unable to load receipts.");
      }
      setReceipts(previous => {
        const returned=Array.isArray(data.receipts)?data.receipts:[];
        if(page===0){
          // A successful empty detail query does not invalidate the directory's
          // verified receipt IDs. They were resolved from the source of truth.
          return returned.length ? returned : previous;
        }
        return [...previous,...returned.filter(item=>
          !previous.some(old=>String(old.id||old._id)===String(item.id||item._id)))];
      });
      setReceiptsNextPage(data.hasMore ? data.nextPage : null);
    } catch (error) {
      console.error("[Admin Receipts]", error);
      setReceiptDirectoryError(error?.message || 'Candidate receipts could not be loaded.');
    } finally {
      setLoading(false);setReceiptsLoadingMore(false);
    }
  }, [selectedCandidate]);

  useEffect(() => {
    if (selectedCandidate) {
      const current=receiptCandidates.find(item=>item.email===selectedCandidate);
      const snapshot=Array.isArray(current?.receipts)?current.receipts:[];
      if(snapshot.length) {
        setReceipts(snapshot);
        // Directory contains metadata only, not receipt bytes. Review/download
        // routes still fetch the selected file on explicit user action.
        setReceiptsNextPage(null);
        setLoading(false);
      } else void load(0);
    } else {setReceipts([]);setReceiptsNextPage(null);setLoading(false);}
  }, [load,selectedCandidate,receiptCandidates]);

  const viewReceipt = async receipt => {
    const receiptId = String(receipt?.id || receipt?._id || '').trim();
    if (!receiptId) {
      alert("This receipt is missing its record ID.");
      return;
    }

    try {
      const { adminToken } = getTokens();
      if (!adminToken) throw new Error("Admin session is unavailable. Please sign in again.");

      const response = await fetch(
        `${API_BASE}/api/admin/receipts/${encodeURIComponent(receiptId)}/document?download=false`,
        {
          headers: { Authorization: `AdminBearer ${adminToken}`, "x-admin-token": adminToken },
          credentials: "include",
          cache: "no-store"
        }
      );

      if (!response.ok) {
        let detail = '';
        try { const payload = await response.clone().json(); detail = payload?.error ? `: ${payload.error}` : ''; } catch (_) {}
        throw new Error(`Server returned ${response.status}${detail}`);
      }

      const blob = await response.blob();
      if (!blob || blob.size === 0) throw new Error("The receipt server returned an empty file.");

      const url = URL.createObjectURL(blob);
      setReceiptPreview(previous => {
        if (previous?.url) URL.revokeObjectURL(previous.url);
        return { url, type: blob.type || receipt.file_type || '', name: receipt.original_name || receipt.document_name || 'Receipt' };
      });

      if (!receipt.viewed_at) {
        const viewedResponse = await fetch(
          `${API_BASE}/api/admin/receipts/${encodeURIComponent(receiptId)}/view`,
          {
            method: 'POST',
            headers: { Authorization: `AdminBearer ${adminToken}`, "x-admin-token": adminToken, "Content-Type": "application/json" },
            credentials: 'include'
          }
        );
        if (!viewedResponse.ok) {
          console.warn('[Admin Receipts] Receipt opened but could not be marked viewed.');
        } else {
          setReceipts(previous => previous.map(item =>
            String(item.id || item._id) === receiptId
              ? { ...item, viewed: true, viewed_at: new Date().toISOString() }
              : item
          ));
          // Viewed is retained for audit; the pending badge clears after verified amount submission.
        }
      }
    } catch (error) {
      alert(error.message || "Unable to open receipt.");
    }
  };

  const loadExpenseReport = async email => {
    try {
      const { adminToken } =
        getTokens();

      const response =
        await fetch(
          `${API_BASE}/api/admin/reimbursement/expense-report?email=${encodeURIComponent(
            email
          )}&_=${Date.now()}`,
          {
            cache:
              "no-store",
            credentials:
              "include",
            headers: {
              Authorization:
                `AdminBearer ${adminToken}`,
              "x-admin-token":
                adminToken
            }
          }
        );

      const data =
        await response
          .json()
          .catch(
            () => ({})
          );

      if (
        !response.ok ||
        data.success !== true
      ) {
        throw new Error(
          data.error ||
          "Unable to load expense report."
        );
      }

      setReportPreview(
        data.report ||
        null
      );
    } catch (
      error
    ) {
      alert(
        error.message ||
        "Unable to load expense report."
      );
    }
  };

  const rejectReceipt = async receipt => {
    const id = String(receipt?.id || receipt?._id || "").trim();
    const selectedReason = String(receiptRejectReasons[id] || "").trim();
    const reason = selectedReason === "Other"
      ? String(receiptOtherReasons[id] || "").trim()
      : selectedReason;

    if (!id) {
      setSaveMessage("This receipt is missing its record ID.");
      return;
    }

    if (!reason || (selectedReason === "Other" && reason.length < 5)) {
      setSaveMessage(selectedReason === "Other" ? "Enter a detailed rejection reason before rejecting this receipt." : "Select a rejection reason before rejecting the receipt.");
      return;
    }

    setBusyId(id);
    setSaveMessage("");

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 20000);
    try {
      const { adminToken } = getTokens();
      if (!adminToken) {
        throw new Error("Admin session is unavailable. Please sign in again.");
      }

      const response = await fetch(
        `${API_BASE}/api/admin/receipts/${encodeURIComponent(id)}/reject`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            Authorization: `AdminBearer ${adminToken}`,
            "x-admin-token": adminToken
          },
          body: JSON.stringify({
            reason: selectedReason,
            ...(selectedReason === "Other" ? { otherReason: reason } : {})
          }),
          signal: controller.signal
        }
      );

      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success !== true) {
        throw new Error(data.error || "Unable to reject receipt.");
      }

      setReceipts(previous =>
        previous.filter(item => String(item.id || item._id) !== id)
      );
      setReceiptRejectReasons(previous => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
      setReceiptOtherReasons(previous => {
        const next = { ...previous };
        delete next[id];
        return next;
      });
      setSaveMessage(`Receipt rejected: ${reason}.`);
      window.dispatchEvent(
        new CustomEvent("receipt-reviewed", {
          detail: { receiptId: id, rejected: true, reason }
        })
      );
    } catch (error) {
      console.error("[Admin Receipts] Reject failed:", error);
      setSaveMessage(error?.name === "AbortError"
        ? "Rejection status uncertain after 20 seconds. Refresh receipts to verify before retrying."
        : (error.message || "Unable to reject receipt."));
    } finally {
      window.clearTimeout(timeoutId);
      setBusyId("");
    }
  };

  const save = async receipt => {
    const id =
      String(
        receipt.id ||
        receipt._id ||
        ""
      );

    const rawAmount =
      drafts[id] ??
      receipt.admin_correct_amount ??
      "";

    const amount =
      Number(rawAmount);

    const amountType =
      String(
        sideDrafts[id] ??
        receipt.admin_amount_type ??
        ""
      )
        .trim()
        .toLowerCase();

    if (
      !Number.isFinite(amount) ||
      amount < 0
    ) {
      setSaveMessage(
        "Enter a valid amount before submitting."
      );
      return;
    }

    if (
      amountType !== "credit" &&
      amountType !== "deduction"
    ) {
      setSaveMessage(
        "Select Credit or Deduction before submitting the amount."
      );
      return;
    }

    setBusyId(id);
    setSaveMessage("");

    try {
      const { adminToken } =
        getTokens();

      if (!adminToken) {
        throw new Error(
          "Admin session is unavailable. Please sign in again."
        );
      }

      const response =
        await fetch(
          `${API_BASE}/api/admin/receipts/${encodeURIComponent(id)}`,
          {
            method: "PATCH",
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
              Authorization:
                `AdminBearer ${adminToken}`,
              "x-admin-token":
                adminToken
            },
            body:
              JSON.stringify({
                correctAmount:
                  amount,
                correctAmountUsd:
                  amount,
                amountType:
                  amountType
              })
          }
        );

      const data =
        await response
          .json()
          .catch(() => ({}));

      if (
        !response.ok ||
        data.success !== true
      ) {
        throw new Error(
          data.code === "duplicate_expense_receipt"
            ? "Blocked: this receipt category is already in the candidate's Expense Report."
            : (
                data.error ||
                "Unable to submit amount."
              )
        );
      }

      setSaveMessage(
        `${amountType === "credit" ? "Credit" : "Deduction"} of $${amount.toFixed(2)} saved successfully.`
      );
      // Submitted/reviewed receipts are completed work. Remove the receipt
      // from the pending queue immediately; the CRM attachment and expense
      // report data remain stored by the backend.
      setReceipts(previous =>
        previous.filter(
          item => String(item.id || item._id) !== id
        )
      );
      window.dispatchEvent(new CustomEvent("receipt-reviewed", { detail: { receiptId: id } }));

      if (data.report) {
        setReportPreview(
          data.report
        );
      }

      if (
        selectedCandidate &&
        !data.report
      ) {
        await loadExpenseReport(
          selectedCandidate
        );
      }
    } catch (error) {
      console.error(
        "[Admin Receipts] Submit amount failed:",
        error
      );
      setSaveMessage(
        error.message ||
        "Unable to submit amount."
      );
    } finally {
      setBusyId("");
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-gray-500">Loading receipts...</div>;
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold">Receipts</h2>
        <p className="text-sm text-gray-500">
          Review submitted receipt evidence and classify approved amounts. For a report line without an uploaded receipt, open Users → Candidate → Expense Report → Verify amount. Automatic CRM/calculated rows remain locked.
        </p>
      </div>
      {saveMessage && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            /successfully/i.test(saveMessage)
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          {saveMessage}
        </div>
      )}

      <p className="text-sm text-gray-600">{receiptCandidateTotal} receipt(s) awaiting review. Choose a candidate to load only their receipts.</p>
      {receiptDirectoryError && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{receiptDirectoryError}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={receiptNamesLoading||!receiptCandidates.length}
          onClick={()=>setReceiptNamesRefreshKey(value=>value+1)}
          className="rounded-lg border px-3 py-2 text-xs font-semibold text-purple-700 disabled:opacity-50">
          {receiptNamesLoading?'Resolving Zoho names…':'Refresh candidate names'}
        </button>
        {receiptNamesError&&<span className="text-xs text-amber-700">{receiptNamesError}</span>}
      </div>
      {receiptGroupsPartial && <p className="text-xs text-gray-500">Candidate directory is capped for server safety; use search or load subsequent groups when available.</p>}
      {!selectedCandidate && receiptCandidateTotal>0 && !receiptCandidates.length && (
        <div className="rounded-lg border bg-white p-4">
          <button type="button" onClick={()=>void loadUnlinked(0)} disabled={unlinkedBusy}
            className="rounded-lg border px-4 py-2 text-sm font-semibold text-purple-700 disabled:opacity-50">
            {unlinkedBusy?'Loading…':'Show saved receipt metadata (read-only)'}</button>
          <div className="mt-3 space-y-2">
            {unlinkedPreview.map(row=><div key={row.id} className="flex flex-wrap items-center justify-between rounded-lg border px-3 py-2 text-sm">
              <span>{row.original_name||row.document_name||row.category_label||'Receipt'} <span className="text-gray-500">{row.candidate_email||'Owner not verified'}</span></span>
              <button type="button" onClick={()=>viewReceipt(row)} className="rounded border px-3 py-1 text-purple-700">View</button>
            </div>)}
          </div>
          {unlinkedPreviewPage!==null&&<button type="button" onClick={()=>void loadUnlinked(unlinkedPreviewPage)} disabled={unlinkedBusy} className="mt-3 rounded border px-3 py-2 text-sm">Load more receipt metadata</button>}
          {unlinkedPreview.length>0&&<p className="mt-3 text-xs text-amber-700">Review and reimbursement changes remain disabled until each candidate owner is verified.</p>}
        </div>
      )}
      {receipts.length === 0 && !receiptCandidates.length ? (
        <div className="rounded-xl border bg-white p-8 text-center text-gray-500">
          {receiptCandidateTotal>0 ? `There are ${receiptCandidateTotal} pending receipts, but their candidate owners have not been verified. No receipt has been deleted or reassigned.` : 'No receipts were returned.'}
        </div>
      ) : !selectedCandidate ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {(receiptCandidates.length ? receiptCandidates.map(item=>[item.email,{length:item.count}]) : Object.entries(
            receipts.reduce((groups, receipt) => {
              const email=receipt.candidate_email || `Unlinked receipt ${receipt.id||receipt._id}`;
              (groups[email] ||= []).push(receipt);
              return groups;
            }, {})
          )).map(([email, candidateReceipts]) => (
            <button
              key={email}
              type="button"
              onClick={() => {
                if (email.startsWith('Unlinked receipt ')) {
                  setReceiptDirectoryError('This receipt has no candidate identity; associate it in PostgreSQL before attempting candidate-specific operations.');
                  return;
                }
                // The receipt directory and details MUST share the same
                // verified owner mapping. Paint its lightweight metadata now;
                // the optional details refresh cannot blank it out.
                const record=receiptCandidates.find(item=>item.email===email);
                const snapshot=Array.isArray(record?.receipts)?record.receipts:[];
                setReceipts(snapshot.filter(row=>/^[0-9a-f]{24}$/i.test(String(row.id||row._id||''))));
                setReceiptDirectoryError('');
                setSelectedCandidate(email);
              }}
              className="rounded-xl border bg-white p-4 text-left hover:border-purple-300 hover:bg-purple-50/40"
            >
              <p className="font-semibold text-purple-800">
                {receiptCandidateDisplayName(email, receiptCandidates.find(item => item.email === email), null, receiptZohoNames)}
              </p>
              <p className="text-xs text-gray-500">{email}</p>
              <p className="mt-1 text-sm text-gray-500">
                {candidateReceipts.length} receipt{candidateReceipts.length === 1 ? "" : "s"}
              </p>
              <p className="mt-3 text-xs font-semibold text-purple-600">
                Open user receipts →
              </p>
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() =>
              setSelectedCandidate("")
            }
            className="text-sm font-semibold text-purple-700"
          >
            ← Back to candidates
          </button>

          {receipts.length===0 && !loading && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              Candidate receipts were counted but no valid Mongo receipt IDs were returned.
              The backend must read <code>mongo_id</code> and <code>runtime_data</code> for the selected candidate.
              No receipt was removed or reassigned.
            </div>
          )}
          <div className="rounded-xl border bg-purple-50 p-4">
            <p className="text-xs uppercase tracking-wide text-purple-500">
              Candidate receipts
            </p>
            <p className="font-semibold text-purple-900">
              {receiptCandidateDisplayName(selectedCandidate, receiptCandidates.find(item => item.email === selectedCandidate), reportPreview, receiptZohoNames)}
            </p>
            <p className="text-xs text-purple-700 break-all">{selectedCandidate}</p>
          </div>

          {reportPreview && (
            <div className="rounded-xl border bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-wide text-purple-500">
                    Expense Report
                  </p>
                  <p className="font-semibold">
                    {receiptCandidateDisplayName(selectedCandidate, receiptCandidates.find(item => item.email === selectedCandidate), reportPreview, receiptZohoNames)}
                  </p>
                  <p className="text-xs text-gray-500">
                    {reportPreview.arrival_date
                      ? `Arrival: ${reportPreview.arrival_date}`
                      : ""}
                    {reportPreview.facility
                      ? ` • ${reportPreview.facility}`
                      : ""}
                  </p>
                </div>

                <div className="text-right text-sm">
                  <p>
                    Credits: ${Number(
                      reportPreview.totals?.credits || 0
                    ).toFixed(2)}
                  </p>
                  <p>
                    Deductions: ${Number(
                      reportPreview.totals?.deductions || 0
                    ).toFixed(2)}
                  </p>
                  <p className="font-bold text-purple-800">
                    Due to {reportPreview.totals?.due_to || "Neither"}:
                    {" "}
                    ${Number(
                      reportPreview.totals?.amount_due || 0
                    ).toFixed(2)}
                  </p>
                </div>
              </div>
            </div>
          )}

          {receipts
            .map(receipt => {
              const id =
                String(
                  receipt.id ||
                  receipt._id
                );

              return (
                <div key={id} className="rounded-xl border bg-white p-4">
                  <div className="grid gap-4 md:grid-cols-[1.2fr_0.8fr_0.8fr_auto] md:items-end">
                    <div>
                      <p className="font-semibold">
                        {receipt.category_label ||
                          receipt.category_id ||
                          "Receipt"}
                      </p>
                      <p className="text-xs text-gray-500">
                        {receipt.original_name ||
                          receipt.document_name}
                      </p>

                      {receipt.admin_reviewed === true && (
                        <div className="mt-1">
                          <span className="inline-flex rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                            Amount Submitted
                          </span>
                          <p className="mt-1 text-xs font-semibold text-emerald-600">
                            Saved as{" "}
                            {receipt.admin_amount_type === "deduction"
                              ? "Deduction"
                              : "Credit"}
                            {" • "}
                            ${Number(
                              receipt.admin_correct_amount_usd ??
                              receipt.admin_correct_amount ??
                              0
                            ).toFixed(2)}
                          </p>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-gray-600">
                        Verified Amount
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        value={
                          drafts[id] ??
                          receipt.admin_correct_amount ??
                          ""
                        }
                        onChange={event =>
                          setDrafts(previous => ({
                            ...previous,
                            [id]:
                              event.target.value
                          }))
                        }
                        className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                        placeholder="0.00"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-gray-600">
                        Report Type
                      </label>
                      <select
                        value={
                          sideDrafts[id] ??
                          receipt.admin_amount_type ??
                          ""
                        }
                        onChange={event =>
                          setSideDrafts(previous => ({
                            ...previous,
                            [id]:
                              event.target.value
                          }))
                        }
                        className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm"
                      >
                        <option value="">
                          Select type
                        </option>
                        <option value="credit">
                          Credit
                        </option>
                        <option value="deduction">
                          Deduction
                        </option>
                      </select>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          viewReceipt(receipt)
                        }
                        className="rounded-lg border px-3 py-2 text-sm font-semibold text-purple-700"
                      >
                        View
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          save(receipt)
                        }
                        disabled={
                          busyId === id
                        }
                        className="rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busyId === id
                          ? "Submitting..."
                          : "Submit Amount"}
                      </button>

                      <select
                        value={receiptRejectReasons[id] || ""}
                        onChange={event =>
                          setReceiptRejectReasons(previous => ({
                            ...previous,
                            [id]: event.target.value
                          }))
                        }
                        className="min-w-[190px] rounded-lg border bg-white px-3 py-2 text-sm"
                      >
                        <option value="">Reject reason...</option>
                        <option value="Duplicate">Duplicate</option>
                        <option value="Not a receipt">Not a receipt</option>
                        <option value="Not itemized">Not itemized</option>
                        <option value="Not eligible for reimbursement">
                          Not eligible for reimbursement
                        </option>
                        <option value="Other">Other</option>
                      </select>

                      {receiptRejectReasons[id] === "Other" && (
                        <textarea
                          aria-label="Custom receipt rejection reason"
                          placeholder="Explain why this receipt is being rejected..."
                          value={receiptOtherReasons[id] || ""}
                          maxLength={500}
                          rows={2}
                          onChange={event => setReceiptOtherReasons(previous => ({ ...previous, [id]: event.target.value }))}
                          className="min-w-[230px] flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => rejectReceipt(receipt)}
                        disabled={busyId === id || !receiptRejectReasons[id] || (receiptRejectReasons[id] === "Other" && String(receiptOtherReasons[id] || "").trim().length < 5)}
                        className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {busyId === id ? "Working..." : "Reject"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      )}

      {receiptsNextPage!==null && (
        <div className="flex justify-center"><button type="button" disabled={receiptsLoadingMore}
          onClick={()=>void load(receiptsNextPage)} className="rounded-lg border border-purple-300 px-4 py-2 text-sm font-semibold text-purple-700 disabled:opacity-50">
          {receiptsLoadingMore?'Loading receipts…':'Load more receipts'}
        </button></div>
      )}
      {receiptPreview && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
          <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b px-5 py-3">
              <div>
                <p className="font-semibold">
                  {receiptPreview.name}
                </p>
                <p className="text-xs text-gray-500">
                  Receipt preview
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (
                    receiptPreview?.url
                  ) {
                    URL.revokeObjectURL(
                      receiptPreview.url
                    );
                  }
                  setReceiptPreview(
                    null
                  );
                }}
                className="rounded-lg border px-3 py-2 text-sm"
              >
                Close
              </button>
            </div>

            <div className="min-h-[65vh] flex-1 overflow-auto bg-gray-100 p-3">
              {String(
                receiptPreview.type || ""
              ).startsWith("image/") ? (
                <img
                  src={receiptPreview.url}
                  alt={receiptPreview.name}
                  className="mx-auto max-h-[78vh] max-w-full object-contain"
                />
              ) : String(
                  receiptPreview.type || ""
                ).includes("pdf") ? (
                <iframe
                  src={`${receiptPreview.url}#toolbar=1&navpanes=0`}
                  title={receiptPreview.name}
                  className="min-h-[75vh] w-full rounded-lg border-0 bg-white"
                />
              ) : (
                <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
                  <FileText className="h-12 w-12 text-gray-400" />
                  <p className="font-semibold">
                    This file loaded successfully.
                  </p>
                  <a
                    href={receiptPreview.url}
                    download={receiptPreview.name}
                    className="rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white"
                  >
                    Download Receipt
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const loginApprovalFetch = async (url, options = {}, timeoutMs = 30000) => {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error(`The Login Approvals request timed out while contacting ${API_BASE}.`);
    }
    if (
      error instanceof TypeError &&
      /failed to fetch|networkerror|load failed/i.test(String(error.message || ""))
    ) {
      throw new Error(
        `Could not reach the backend at ${API_BASE}. Check that the Azure backend is running and VITE_API_BASE_URL points to the deployed backend URL.`
      );
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
};

const LoginApprovalsPanel = () => {
  const [approvals, setApprovals] = useState(() => readAdminFastCache("login-approvals") || []);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [emailIssues, setEmailIssues] = useState({});
  const mountedRef = useRef(true);
  const loadInFlightRef = useRef(false);

  const headers = useCallback(() => {
    const { adminToken } = getTokens();
    return {
      "Content-Type": "application/json",
      ...(adminToken
        ? {
            Authorization: `AdminBearer ${adminToken}`,
            "x-admin-token": adminToken
          }
        : {})
    };
  }, []);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (loadInFlightRef.current) return;
    loadInFlightRef.current = true;

    if (silent) setRefreshing(true);
    else if (approvals.length === 0) setLoading(true);

    try {
      const response = await loginApprovalFetch(
        `${API_BASE}/api/admin/login-approvals?status=unresolved&_=${Date.now()}`,
        {
          credentials: "include",
          headers: headers(),
          cache: "no-store"
        },
        30000
      );
      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to load login approvals.");
      }

      if (mountedRef.current) {
        // Defensive frontend filter: Login Approvals is an active work queue.
        // Completed approvals stay hidden even if an older backend response
        // happens to include historical rows.
        const activeApprovalsRaw = (Array.isArray(data.approvals) ? data.approvals : []).filter(item => {
          const itemStatus = String(item?.status || "").toLowerCase();
          return itemStatus === "pending" || itemStatus === "verified";
        });

        // One email = one work item. Historical duplicate request rows must
        // never render as separate approvals.
        const activeApprovalsByEmail = new Map();
        for (const item of activeApprovalsRaw) {
          const normalized = String(item?.email || "").trim().toLowerCase();
          if (!normalized) continue;
          const existing = activeApprovalsByEmail.get(normalized);
          if (!existing) {
            activeApprovalsByEmail.set(normalized, item);
            continue;
          }
          const existingVerified = String(existing?.status || "").toLowerCase() === "verified";
          const incomingVerified = String(item?.status || "").toLowerCase() === "verified";
          const existingTime = new Date(existing?.updated_at || existing?.requested_at || 0).getTime() || 0;
          const incomingTime = new Date(item?.updated_at || item?.requested_at || 0).getTime() || 0;
          if ((incomingVerified && !existingVerified) || (incomingVerified === existingVerified && incomingTime > existingTime)) {
            activeApprovalsByEmail.set(normalized, item);
          }
        }
        const activeApprovals = [...activeApprovalsByEmail.values()];
        setApprovals(activeApprovals);
        writeAdminFastCache("login-approvals", activeApprovals);
        setEmailIssues(current => {
          const next = { ...current };
          for (const item of activeApprovals) {
            if (item?.email_validation?.valid === false) {
              next[item.email] = {
                invalid: true,
                unregistered: false,
                reasons: item.email_validation.reasons || ["Email address is invalid."]
              };
            } else if (
              item?.unregistered_email_confirmed === true ||
              item?.wrong_email_confirmed === true
            ) {
              next[item.email] = {
                invalid: false,
                unregistered: true,
                reasons: [
                  "This email is valid but is not registered in ICP's CRM or Recruit records."
                ]
              };
            } else {
              delete next[item.email];
            }
          }
          return next;
        });
      }
    } catch (error) {
      if (mountedRef.current && !silent) {
        setNotice(error.message || "Unable to load login approvals.");
      }
    } finally {
      loadInFlightRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [headers, approvals.length]);

  useEffect(() => {
    mountedRef.current = true;
    load({ silent: approvals.length > 0 });

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") load({ silent: true });
    }, 120000);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") load({ silent: true });
    };

    const onAdminDataUpdated = () => load({ silent: true });
    const onLoginApprovalUpdated = () => load({ silent: true });

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("admin-data-updated", onAdminDataUpdated);
    window.addEventListener("login-approval-updated", onLoginApprovalUpdated);

    return () => {
      mountedRef.current = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("admin-data-updated", onAdminDataUpdated);
      window.removeEventListener("login-approval-updated", onLoginApprovalUpdated);
    };
  }, [load]);

  const action = async (email, actionName, body = {}) => {
    const key = `${email}:${actionName}`;
    setBusy(key);
    setNotice("");

    const previousApprovals = approvals;

    if (actionName === "approve") {
      // Keep the row until the backend confirms the setup email was sent.
      // On success it is removed below; on failure it remains available for retry.
    }

    try {
      const response = await loginApprovalFetch(
        `${API_BASE}/api/admin/login-approvals/${encodeURIComponent(email)}/${actionName}`,
        {
          method: "POST",
          credentials: "include",
          headers: headers(),
          cache: "no-store",
          body: JSON.stringify(body)
        },
        actionName === "verify" ? 70000 : 45000
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.success) {
        if (
          actionName === "verify" &&
          (
            data.invalidEmail === true ||
            data?.emailValidation?.valid === false
          )
        ) {
          setEmailIssues(current => ({
            ...current,
            [email]: {
              invalid: true,
              unregistered: false,
              reasons: data?.emailValidation?.reasons || [data.message || "Email address has an issue."]
            }
          }));
        }
        throw new Error(data.message || "Action failed.");
      }

      if (actionName === "verify") {
        setEmailIssues(current => {
          const next = { ...current };
          if (data?.unregisteredEmail === true) {
            next[email] = {
              invalid: false,
              unregistered: true,
              reasons: [
                "This email is valid but is not registered in ICP's CRM or Recruit records."
              ]
            };
          } else {
            delete next[email];
          }
          return next;
        });
      }

      if (actionName === "send-unregistered-email" && data?.success === true) {
        setEmailIssues(current => ({
          ...current,
          [email]: {
            invalid: false,
            unregistered: true,
            noticeSent: true,
            reasons: [
              "Candidate notified to use the email address registered with Infinity Care Partners."
            ]
          }
        }));
      }
      setNotice(data.message || "Action completed successfully.");

      if (
        data.success === true &&
        (
          data.removeFromList === true ||
          actionName === "approve" ||
          actionName === "reject-invalid" ||
          actionName === "send-unregistered-email"
        )
      ) {
        setApprovals(current => {
          const next = current.filter(
            item => String(item?.email || "").trim().toLowerCase() !== String(email || "").trim().toLowerCase()
          );
          writeAdminFastCache("login-approvals", next);
          return next;
        });
      }

      window.dispatchEvent(
        new CustomEvent("login-approval-updated", {
          detail: { email, action: actionName, data }
        })
      );
      window.dispatchEvent(
        new CustomEvent("admin-data-updated", {
          detail: { type: "login-approval", email, action: actionName }
        })
      );

      // Do not race a successful local removal with an immediate GET.
      // The normal poll/visibility refresh reconciles against the no-cache queue.
      if (
        actionName !== "approve" &&
        actionName !== "reject-invalid" &&
        actionName !== "send-unregistered-email"
      ) {
        load({ silent: true });
      }
    } catch (error) {
      // No optimistic removal is performed before the request, so restoring the
      // pre-action array here can resurrect a completed approval after a racing
      // refresh. Keep the current active queue instead.
      setNotice(error.message || "Action failed.");
    } finally {
      setBusy("");
    }
  };

  const getSourceSummary = item => {
    const lookup = item?.zoho_lookup || {};
    const sources = [];
    if (lookup.crm === true) sources.push("CRM");
    if (lookup.recruit === true) sources.push("Recruit");
    return sources.length ? sources.join(" + ") : "Not yet confirmed";
  };

  return (
    <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
      <div className="p-5 border-b flex items-center justify-between gap-4">
        <div>
          <h3 className="font-bold text-gray-800">Login approvals</h3>
          <p className="text-sm text-gray-500 mt-1">
            Each request is checked against CRM and Recruit independently. A temporary Zoho outage never causes an automatic rejection.
          </p>
        </div>
        <button
          onClick={() => load()}
          disabled={loading || refreshing}
          className="rounded-lg border px-3 py-2 text-sm text-purple-700 disabled:opacity-50"
        >
          <RefreshCw
            className={`w-4 h-4 inline mr-1 ${
              loading || refreshing ? "animate-spin" : ""
            }`}
          />
          Refresh
        </button>
      </div>

      {notice && (
        <div className="mx-5 mt-4 rounded-lg bg-purple-50 border border-purple-100 px-4 py-3 text-sm text-purple-800">
          {notice}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-500">
            <tr>
              <th className="px-5 py-3">Email</th>
              <th className="px-5 py-3">Requested</th>
              <th className="px-5 py-3">Found in</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {approvals.map(item => {
              const keyBase = `${item.email}:`;
              const lookup = item?.zoho_lookup || {};
              const serverSaysInvalid = item?.email_validation?.valid === false;
              const invalidEmail =
                serverSaysInvalid || emailIssues[item.email]?.invalid === true;
              const unregisteredEmail =
                !invalidEmail &&
                (
                  item?.unregistered_email_confirmed === true ||
                  emailIssues[item.email]?.unregistered === true
                );

              return (
                <tr key={item._id || item.email} className="border-t">
                  <td className="px-5 py-4">
                    <div className="font-medium text-gray-800">{item.email}</div>
                    {unregisteredEmail && (
                      <div className="mt-1 text-xs font-normal text-blue-700">
                        Valid email, but not registered in CRM or Recruit.
                      </div>
                    )}
                    {invalidEmail && (
                      <div className="mt-1 text-xs font-normal text-red-600">
                        {(emailIssues[item.email]?.reasons || ["Invalid email address."])[0]}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-4 text-gray-500">
                    {item.requested_at
                      ? new Date(item.requested_at).toLocaleString()
                      : "—"}
                  </td>
                  <td className="px-5 py-4">
                    <div className="font-medium text-gray-700">{getSourceSummary(item)}</div>
                    {lookup.recruitModules?.length > 0 && (
                      <div className="text-xs text-gray-400 mt-1">
                        {lookup.recruitModules.join(", ")}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-4 capitalize">{item.status}</td>
                  <td className="px-5 py-4 text-right space-x-2">
                    {item.status === "pending" && (
                      <>
                        <button
                          disabled={busy.startsWith(keyBase)}
                          onClick={() => action(item.email, "verify")}
                          className="rounded-lg bg-purple-600 px-3 py-2 text-white hover:bg-purple-700 disabled:opacity-50"
                        >
                          {busy === `${item.email}:verify` ? "Checking…" : "Check Zoho"}
                        </button>
                      </>
                    )}

                    {invalidEmail && (
                      <button
                        disabled={busy.startsWith(keyBase)}
                        onClick={() => {
                          const confirmed = window.confirm(
                            `Reject ${item.email} as an incorrect email address? This will remove it from Login Approvals.`
                          );
                          if (confirmed) action(item.email, "reject-invalid");
                        }}
                        title={(emailIssues[item.email]?.reasons || []).join(" ")}
                        className="rounded-lg bg-red-600 px-3 py-2 text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {busy === `${item.email}:reject-invalid` ? "Rejecting…" : "Reject wrong email"}
                      </button>
                    )}

                    {item.status === "pending" &&
                      unregisteredEmail && (
                      <button
                        disabled={busy.startsWith(keyBase)}
                        onClick={() => action(item.email, "send-unregistered-email")}
                        title="Tell the candidate to use the email address registered with Infinity Care Partners."
                        className="rounded-lg bg-blue-600 px-3 py-2 text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {busy === `${item.email}:send-unregistered-email`
                          ? "Sending…"
                          : emailIssues[item.email]?.noticeSent
                            ? "Send Email Again"
                            : "Send Email"}
                      </button>
                    )}

                    {item.status === "verified" && (
                      <>
                        <button
                          disabled={busy.startsWith(keyBase)}
                          onClick={() => action(item.email, "approve")}
                          className="rounded-lg bg-purple-600 px-3 py-2 text-white hover:bg-purple-700 disabled:opacity-50"
                        >
                          {busy === `${item.email}:approve`
                            ? "Approving…"
                            : "Approve & email link"}
                        </button>
                      </>
                    )}

                    {item.status === "approved" && (
                      <button
                        disabled={busy.startsWith(keyBase)}
                        onClick={() => action(item.email, "resend-setup")}
                        className="rounded-lg border px-3 py-2 text-purple-700 disabled:opacity-50"
                      >
                        {busy === `${item.email}:resend-setup`
                          ? "Sending…"
                          : "Resend link"}
                      </button>
                    )}

                  </td>
                </tr>
              );
            })}

            {!loading && approvals.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-gray-400">
                  No login approvals found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};


// Admin submission notifications use the existing persistent backend read state.
const adminNotificationHeaders = () => {
  const { adminToken, userToken } = getTokens();
  return {
    Accept: 'application/json',
    ...(adminToken ? { Authorization: `AdminBearer ${adminToken}`, 'x-admin-token': adminToken } : {}),
    ...(!adminToken && userToken ? { Authorization: `Bearer ${userToken}` } : {})
  };
};

const useAdminNotifications = (enabled = true) => {
  const initialNotifications = readAdminFastCache("notifications") || [];
  const [notifications, setNotifications] = useState(initialNotifications);
  const [loading, setLoading] = useState(initialNotifications.length === 0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [nextPage,setNextPage]=useState(null);
  const [olderLoading,setOlderLoading]=useState(false);
  const mounted = useRef(false);
  const requestVersion = useRef(0);
  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const controller=new AbortController();
      const timer=window.setTimeout(()=>controller.abort(),23000);
      let response;
      try { response=await fetch(`${API_BASE}/api/admin/notifications`, {
        credentials:'include',cache:'no-store',headers:adminNotificationHeaders(),signal:controller.signal
      }); } finally { window.clearTimeout(timer); }
      const data=await response.json();
      if (!response.ok || data.success !== true) throw new Error(data.error || 'Unable to load notifications.');
      if (mounted.current && version === requestVersion.current) {
        const nextNotifications = Array.isArray(data.notifications) ? data.notifications : [];
        setNotifications(nextNotifications);
        setNextPage(data.hasMore?data.nextPage:null);
        writeAdminFastCache("notifications", nextNotifications);
        setError('');
      }
    } catch (err) {
      if (mounted.current && version === requestVersion.current) setError(err?.name==='AbortError' ? 'Notifications took too long; existing results are preserved. Retry to load the next batch.' : (err.message || 'Unable to load notifications.'));
    } finally {
      if (mounted.current && version === requestVersion.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    mounted.current = true;
    refresh();
    const onUpdate = () => { if (document.visibilityState === 'visible') refresh(); };
    const timer = window.setInterval(onUpdate, 120000);
    window.addEventListener('admin-data-updated', onUpdate);
    document.addEventListener('visibilitychange', onUpdate);
    return () => {
      mounted.current = false;
      ++requestVersion.current;
      window.clearInterval(timer);
      window.removeEventListener('admin-data-updated', onUpdate);
      document.removeEventListener('visibilitychange', onUpdate);
    };
  }, [refresh, enabled]);
  // v145: When Notifications is open, progressively load all available pages.
  // Exactly one additional request at a time; stop immediately on tab exit.
  useEffect(()=>{
    if(!enabled || nextPage===null || olderLoading || loading || error)return undefined;
    const timer=window.setTimeout(()=>{ if(document.visibilityState==='visible')void loadOlderRef.current?.(); },350);
    return ()=>window.clearTimeout(timer);
  },[enabled,nextPage,olderLoading,loading,error]);
  const loadOlderRef=useRef(null);
  const markRead = useCallback(async item => {
    if (item.read) return true;
    setBusy(item.id);
    try {
      const response = await fetch(`${API_BASE}/api/admin/notifications/read`, {
        method: 'POST', credentials: 'include',
        headers: { ...adminNotificationHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationId: item.id })
      });
      const data = await response.json();
      if (!response.ok || data.success !== true) throw new Error(data.error || 'Unable to mark notification as read.');
      if (mounted.current) {
        ++requestVersion.current;
        setLoading(false);
        setNotifications(previous => previous.map(row => row.id === item.id ? { ...row, read: true, readAt: data.readAt } : row));
        setError('');
        await refresh();
      }
      return true;
    } catch (err) {
      if (mounted.current) console.warn('[Admin Notifications] Unable to mark notification as read:', err);
      return false;
    } finally {
      if (mounted.current) setBusy('');
    }
  }, [refresh]);
  const loadOlder=useCallback(async()=>{
    if(nextPage===null||olderLoading)return;
    setOlderLoading(true);
    try{
      const ctrl=new AbortController();const timer=window.setTimeout(()=>ctrl.abort(),12000);
      let response;
      try{response=await fetch(`${API_BASE}/api/admin/notifications?page=${nextPage}`,
        {headers:adminNotificationHeaders(),credentials:'include',cache:'no-store',signal:ctrl.signal});}
      finally{window.clearTimeout(timer);}
      const data=await response.json();
      if(!response.ok||!data.success)throw Error(data.error||'Unable to load older notifications');
      if(mounted.current){
        setNotifications(previous=>{
          const ids=new Set(previous.map(row=>row.id));
          return [...previous,...(data.notifications||[]).filter(row=>!ids.has(row.id))];
        });
        setNextPage(data.hasMore?data.nextPage:null);
      }
    }catch(e){if(mounted.current)setError(e.message||'Older notifications are temporarily unavailable');}
    finally{if(mounted.current)setOlderLoading(false);}
  },[nextPage,olderLoading]);
  loadOlderRef.current=loadOlder;
  return { notifications, loading, error, busy, refresh, markRead,loadOlder,olderLoading,nextPage,
    unreadTotal: notifications.filter(item => !item.read).length };
};

const AdminNotificationsPanel = ({ state, onOpenUser, onOpenRequests }) => {
  const [filter, setFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const { notifications, loading, error, busy, refresh, markRead,loadOlder,olderLoading,nextPage } = state;
  const normalizedSearch = String(searchTerm || '').trim().toLowerCase();
  const filtered = notifications.filter(item => {
    const matchesFilter =
      filter === 'all' ||
      (filter === 'unread' ? !item.read : item.type === filter);

    if (!matchesFilter) return false;
    if (!normalizedSearch) return true;

    return [
      item.candidateName,
      item.candidateEmail,
      item.itemName
    ].some(value =>
      String(value || '').toLowerCase().includes(normalizedSearch)
    );
  });
  const groupedByCandidate = new Map();
  for (const item of filtered) {
    const key = String(item?.candidateEmail || "unknown").trim().toLowerCase();
    const group = groupedByCandidate.get(key) || { ...item, id: `candidate:${key}`, items: [], read: true };
    group.items.push(item);
    group.read = group.read && item.read === true;
    if (!group.candidateName && item.candidateName) group.candidateName = item.candidateName;
    if (new Date(item?.createdAt || 0) > new Date(group?.createdAt || 0)) group.createdAt = item.createdAt;
    groupedByCandidate.set(key, group);
  }
  const visible = [...groupedByCandidate.values()].sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  const markCandidateGroupRead = async group => {
    for (const item of (group.items || []).filter(row => !row.read)) {
      if (!await markRead(item)) return false;
    }
    return true;
  };
  return (
    <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
      <div className="p-5 border-b flex flex-wrap items-center justify-between gap-4">
        <div><h3 className="font-bold text-gray-800">Notifications</h3>
          <p className="text-sm text-gray-500 mt-1">New candidate documents and requests awaiting review.</p></div>
        <button type="button" onClick={refresh} disabled={loading} className="rounded-lg border px-3 py-2 text-sm text-purple-700 disabled:opacity-50">Refresh</button>
      </div>
      <div className="p-5 border-b">
        <div className="relative max-w-xl">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={searchTerm}
            onChange={event => setSearchTerm(event.target.value)}
            placeholder="Search notifications by candidate name or email..."
            className="w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-10 pr-3 text-sm outline-none focus:border-purple-400 focus:ring-2 focus:ring-purple-100"
          />
        </div>
      </div>
      <div className="p-5 flex flex-wrap gap-2">
        {[['all', 'All'], ['unread', 'Unread'], ['document', 'Documents'], ['request', 'Requests']].map(([id, label]) => (
          <button type="button" key={id} onClick={() => setFilter(id)} className={`rounded-lg border px-3 py-2 text-sm ${filter === id ? 'bg-purple-100 text-purple-800 border-purple-200' : 'text-gray-600'}`}>{label}</button>
        ))}
      </div>
      {error && <p role="alert" className="mx-5 mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading && visible.length === 0 && <p className="px-5 pb-5 text-sm text-gray-500">Loading notifications...</p>}
      {!loading && !error && visible.length === 0 && <p className="px-5 pb-5 text-sm text-gray-500">No notifications to show.</p>}
      <div className="divide-y">
        {visible.map(group => {
          const items = group.items || [];
          const documents = items.filter(item => item.type === "document");
          const requests = items.filter(item => item.type === "request");
          const primary = documents[0] || requests[0] || items[0] || group;
          return (
            <div key={group.id} className={`p-5 flex flex-wrap items-start justify-between gap-4 ${group.read ? '' : 'bg-purple-50'}`}>
              <div className="min-w-0">
                <p className="font-semibold text-gray-800">{group.candidateName || group.candidateEmail}{!group.read && <span className="ml-2 text-xs text-purple-700">Unread</span>}</p>
                <p className="text-sm text-gray-500 break-all">{group.candidateEmail}</p>
                <p className="mt-2 text-sm text-gray-700">{items.length} submission{items.length === 1 ? "" : "s"}{documents.length ? ` · ${documents.length} document${documents.length === 1 ? "" : "s"}` : ""}{requests.length ? ` · ${requests.length} request${requests.length === 1 ? "" : "s"}` : ""}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">{items.slice(0,6).map(item => <span key={item.id} className="rounded-full bg-gray-100 px-2 py-1 text-xs text-gray-600">{item.itemName}</span>)}</div>
              </div>
              <div className="flex gap-2">
                {!group.read && <button type="button" disabled={Boolean(busy)} onClick={() => markCandidateGroupRead(group)} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">Mark all as read</button>}
                <button type="button" onClick={() => {
                  // Navigation is the priority. Never make "View candidate" wait
                  // for notification read acknowledgements or document-provider I/O.
                  if (requests.length && !documents.length) onOpenRequests?.(requests[0]);
                  else onOpenUser({ email:group.candidateEmail, name:group.candidateName || group.candidateEmail, _initialTab:'documents', _returnToTab:'notifications' });
                  void markCandidateGroupRead(group);
                }} className="rounded-lg bg-purple-700 text-white px-3 py-2 text-sm">View candidate</button>
              </div>
            </div>
          );
        })}
      </div>
      {nextPage!==null && <div className="border-t p-4 text-center">
        <button type="button" onClick={loadOlder} disabled={olderLoading}
          className="rounded-lg border px-4 py-2 text-sm font-semibold text-purple-700 disabled:opacity-50">
          {olderLoading?'Loading older notifications…':'Load older notifications'}
        </button>
      </div>}
    </div>
  );
};

const AdminPanel = () => {
  const [tab, setTab] = useState('overview');
  const notificationState = useAdminNotifications(tab === 'notifications');
  const [notificationPendingTotal,setNotificationPendingTotal]=useState(null);
  useEffect(()=>{
    let active=true, controller=null;
    async function loadCount(){
      if(!active || document.visibilityState==='hidden')return;
      controller=new AbortController();
      const timeout=setTimeout(()=>controller?.abort(),6000);
      try{
        const response=await fetch(`${API_BASE}/api/admin/notification-summary`,{
          headers:adminNotificationHeaders(),credentials:'include',cache:'no-store',signal:controller.signal});
        if(!response.ok)return;
        const payload=await response.json();
        if(active&&payload.success)setNotificationPendingTotal(Number(payload.total||0));
      }catch(_){}finally{clearTimeout(timeout);}
    }
    void loadCount();const interval=window.setInterval(loadCount,120000);
    return ()=>{active=false;controller?.abort();window.clearInterval(interval);};
  },[]);
  const [documentIndexReady, setDocumentIndexReady] = useState(false);

  // The entire document index can be huge. Do not transfer all candidates'
  // documents on every Admin mount unless explicitly opted in. The Documents
  // tab still uses its local-first, per-candidate snapshot endpoint.
  useEffect(() => {
    if (true) { // v115: never preload all candidate documents into browser
      setDocumentIndexReady(true);
      return undefined;
    }
    let cancelled = false;
    void preloadAdminDocumentIndex().then(() => {
      if (!cancelled) setDocumentIndexReady(true);
    });
    return () => { cancelled = true; };
  }, []);
  const initialCachedUsers = [];
  const [users, setUsers] = useState(initialCachedUsers);
  const [usersLoaded, setUsersLoaded] = useState(initialCachedUsers.length > 0);
  const [usersNextPage,setUsersNextPage] = useState(null);
  const [usersLoadingMore,setUsersLoadingMore] = useState(false);
  const [usersLoadingAll,setUsersLoadingAll]=useState(false);
  const usersLoadAllRef=useRef(false);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [crossOriginBlock, setCrossOriginBlock] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const selectedUserOpenRef = useRef(false);
  useEffect(() => {
    selectedUserOpenRef.current = Boolean(selectedUser);
  }, [selectedUser]);
  const [notificationRequestTarget, setNotificationRequestTarget] = useState(null);
  const [msgTarget, setMsgTarget] = useState(null);
  const initialCachedStats = readAdminFastCache("stats") || null;
  const derivedCachedStats = {
    total: initialCachedUsers.length,
    active: 0,
    expired: 0,
    recruiting: initialCachedUsers.filter(user => String(user.department || "").toLowerCase() === "recruiting").length,
    immigration: initialCachedUsers.filter(user => String(user.department || "").toLowerCase() === "immigration").length,
    deployment: initialCachedUsers.filter(user => String(user.department || "").toLowerCase() === "deployment").length,
    aftercare: initialCachedUsers.filter(user => String(user.department || "").toLowerCase() === "aftercare").length
  };
  const [stats, setStats] = useState(initialCachedStats || derivedCachedStats);
  const [userDepartmentFilter, setUserDepartmentFilter] = useState('');
  const [departmentsReady, setDepartmentsReady] = useState(
    Boolean(initialCachedStats) || initialCachedUsers.some(user => String(user.department || "").trim())
  );
  const [departmentsError, setDepartmentsError] = useState("");
  const departmentUsersCacheRef = useRef({
    all: initialCachedUsers.length ? initialCachedUsers : null,
    recruiting: initialCachedUsers.filter(user => String(user.department || "").toLowerCase() === "recruiting"),
    immigration: initialCachedUsers.filter(user => String(user.department || "").toLowerCase() === "immigration"),
    deployment: initialCachedUsers.filter(user => String(user.department || "").toLowerCase() === "deployment"),
    aftercare: initialCachedUsers.filter(user => String(user.department || "").toLowerCase() === "aftercare")
  });
  const departmentRequestRef = useRef(0);

  const [backendHealth, setBackendHealth] = useState({ zoho: null, zohoError: null, db: null, checking: true, recovering: false });
  const [pendingRequestCount, setPendingRequestCount] = useState(0);
  const [receiptCount, setReceiptCount] = useState(0);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [loginApprovalCount, setLoginApprovalCount] = useState(0);

  // v140: badges are 3 database counts, NOT full queue downloads.
  useEffect(()=>{
    let live=true,inFlight=false;
    async function refreshCounts(){
      if(!live||inFlight||selectedUserOpenRef.current||document.visibilityState!=='visible')return;
      inFlight=true;
      const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),5500);
      try{
        const {adminToken,userToken}=getTokens();
        const headers={...(adminToken?{Authorization:`AdminBearer ${adminToken}`,'x-admin-token':adminToken}:
          userToken?{Authorization:`Bearer ${userToken}`}:{})};
        const response=await fetch(`${API_BASE}/api/admin/queue-counts`,
          {headers,credentials:'include',cache:'no-store',signal:controller.signal});
        const data=await response.json();
        if(!live||!response.ok||data.success!==true)return;
        if(typeof data.counts?.requests==='number')setPendingRequestCount(data.counts.requests);
        if(typeof data.counts?.receipts==='number')setReceiptCount(data.counts.receipts);
        if(typeof data.counts?.messages==='number')setUnreadMessageCount(data.counts.messages);
      }catch(_){/* retain last good totals */}
      finally{clearTimeout(timer);inFlight=false;}
    }
    void refreshCounts();const interval=setInterval(refreshCounts,60000);
    return()=>{live=false;clearInterval(interval)};
  },[]);

  const openMessageThread = useCallback((user) => {
    setMsgTarget(user);
    setTab('messages');
  }, []);

  const forceLogout = useCallback(() => {
    localStorage.removeItem('adminAuthenticated');
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminUser');
    fetch(`${API_BASE}/admin/logout`, { credentials: 'include' }).catch(() => {});
    window.location.href = '/#/login'; 
  }, []);

  const fetchOverview = useCallback(async () => {
    if (selectedUserOpenRef.current) return;
    try {
      const { userToken, adminToken } = getTokens();
      const response = await fetch(`${API_BASE}/api/admin/overview`, {
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...(userToken ? { Authorization: `Bearer ${userToken}` } : {}),
          ...(adminToken ? { 'x-admin-token': adminToken } : {})
        }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success !== true) throw new Error(
        data.message || (Array.isArray(data.unavailable) ? `Overview queries unavailable: ${data.unavailable.join(', ')}` : 'Failed to load the admin overview.')
      );
      setError(null);
      setCrossOriginBlock(false);
      // Overview uses a cached snapshot; never treat it as live database health.

      setStats(previous => {
        const next = { ...previous, total: data.totalUsers ?? previous.total, active: data.activeUsers ?? previous.active, expired: data.expiredUsers ?? previous.expired };
        writeAdminFastCache("stats", next);
        return next;
      });
      if (Array.isArray(data.logs)) setLogs(data.logs);
    } catch (err) {
      if (!Array.isArray(departmentUsersCacheRef.current.all) || !departmentUsersCacheRef.current.all.length) {
        setError(err.message || 'Admin overview is temporarily unavailable.');
      } else {
        console.warn('[Admin Overview] Keeping cached data after transient failure:', err?.message || err);
      }
    }
  }, []);

  const downloadPolicySignatureReport = useCallback(async () => {
    try {
      const { adminToken, userToken } = getTokens();
      const response = await fetch(`${API_BASE}/api/admin/policy-signatures?format=csv`, {
        credentials: 'include',
        headers: {
          ...(adminToken ? { Authorization: `AdminBearer ${adminToken}`, 'x-admin-token': adminToken } : {}),
          ...(!adminToken && userToken ? { Authorization: `Bearer ${userToken}` } : {})
        }
      });
      if (!response.ok) throw new Error('Unable to generate the signature report.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'policy-signatures.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setError(error.message || 'Unable to generate the signature report.');
    }
  }, []);

  const downloadUsersCsv = useCallback((department = '') => {
    try {
      const key = String(department || 'all').trim().toLowerCase() || 'all';
      const source = departmentUsersCacheRef.current[key];
      if (!departmentsReady || !Array.isArray(source)) {
        throw new Error('Department data is still syncing. Please wait for the department counts to finish loading, then download the CSV.');
      }
      const csvEscape = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const formatDate = value => {
        if (!value) return '';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('en-US', { timeZone: 'America/New_York' });
      };
      const headers = ['Name','Email','Department','Last Login (ET)','Session Active'];
      const rows = source.map(user => [
        user?.name || '',
        user?.email || '',
        user?.department || 'Unknown',
        formatDate(user?.lastLogin),
        user?.isActive ? 'Yes' : 'No'
      ].map(csvEscape).join(','));
      const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${key}-candidates-${new Date().toISOString().slice(0,10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setError(null);
    } catch (error) {
      setError(error.message || 'Unable to generate the users CSV report.');
    }
  }, [departmentsReady]);

  // v140: page 60 candidates at a time; show names where saved; no Zoho fanout.
  const fetchUsers = useCallback(async (department = '', options = {}) => {
    if(selectedUserOpenRef.current && !options.force)return;
    const page=options.page ?? 0;
    const append=page>0;
    if(!append && !options.force && Array.isArray(departmentUsersCacheRef.current.all)){
      setUsers(departmentUsersCacheRef.current.all);setUsersLoaded(true);return;
    }
    const requestId=++departmentRequestRef.current;
    if(append)setUsersLoadingMore(true);else setLoading(true);
    const controller=new AbortController();
    const timer=window.setTimeout(()=>controller.abort(),25000);
    try{
      const {adminToken,userToken}=getTokens();
      const headers={Accept:'application/json',...(adminToken?{
        Authorization:`AdminBearer ${adminToken}`,'x-admin-token':adminToken
      }:userToken?{Authorization:`Bearer ${userToken}`}:{})};
      const response=await fetch(`${API_BASE}/api/admin/users-lite?limit=60&page=${page}`,
        {credentials:'include',headers,cache:'no-store',signal:controller.signal});
      const body=await response.json();
      if(!response.ok||body.success!==true||!Array.isArray(body.users))
        throw new Error(body.message||`Users list HTTP ${response.status}`);
      const canonicalEmail=value=>{const normalized=String(value||'').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'').trim().replace(/\s+/g,'').toLowerCase();return ({'ellen3apndar@gmail.com':'ellen23apundar@gmail.com','ellen23apundar@gmail.com':'ellen23apundar@gmail.com'})[normalized]||normalized;};
      const verifiedCorrections={
        'ellen23apundar@gmail.com':{name:'Ellen Apundar',department:'Deployment',currentStage:'Introduction to Deployment Call'},
        'wanjikumercy145@gmail.com':{name:'Mercy Wanjiku Muthoni',department:'Recruiting'},
        'zaveriamwas@gmail.com':{name:'Zaveria Mwangi',department:'Recruiting'},
        'hellennyarash@gmail.com':{name:'Hellen Mireri',department:'Recruiting'},
        'yobramuller@gmail.com':{name:'Brian Huhonja Mmulah',department:'Recruiting'}
      };
      const prior=append?(departmentUsersCacheRef.current.all||[]):[];
      const merged=new Map();
      prior.forEach(u=>{
        const email=canonicalEmail(u.email);
        if(email)merged.set(email,{...u,email});
      });
      body.users.forEach(u=>{
        const email=canonicalEmail(u.email);
        if(!email||!email.includes('@'))return;
        const existing=merged.get(email);
        const correction=verifiedCorrections[email];
        const previousName=String(existing?.name||'').trim();
        const backendName=String(u.name||'').trim();
        const looksLikeUsername=n=>!n||n===email.split('@')[0]||n===email;
        const bestName=correction?.name||(!looksLikeUsername(backendName)?backendName:
          (!looksLikeUsername(previousName)?previousName:backendName));
        merged.set(email,{
          ...existing,...u,email,
          name:bestName||backendName||email.split('@')[0],
          ...(correction?{name:correction.name,department:correction.department,departmentSource:'verified_admin_correction',departmentProvisional:false,email,departmentCurrentStage:correction.currentStage||u.departmentCurrentStage||existing?.departmentCurrentStage||null}:{})
        });
      });
      const allUsers=[...merged.values()];
      const next={all:allUsers,recruiting:allUsers.filter(u=>String(u.department||'').toLowerCase()==='recruiting'),
        immigration:allUsers.filter(u=>String(u.department||'').toLowerCase()==='immigration'),
        deployment:allUsers.filter(u=>String(u.department||'').toLowerCase()==='deployment'),
        aftercare:allUsers.filter(u=>String(u.department||'').toLowerCase()==='aftercare')};
      departmentUsersCacheRef.current=next;
      if(requestId===departmentRequestRef.current){
        setUsers(next[userDepartmentFilter||department||'all']||next.all);
        setUsersLoaded(true);setDepartmentsReady(true);
        setStats(previous=>({...previous,
          recruiting:next.recruiting.length,immigration:next.immigration.length,
          deployment:next.deployment.length,aftercare:next.aftercare.length}));
        setUsersNextPage(body.hasMore?body.nextPage:null);
        setDepartmentsError('');
        setStats(previous=>({...previous,total:Math.max(Number(previous.total||0),allUsers.length)}));
      }
      return body.hasMore?body.nextPage:null;
    }catch(error){if(requestId===departmentRequestRef.current)
      setError(`Candidate directory: ${error.message||error}`);
    }finally{window.clearTimeout(timer);if(requestId===departmentRequestRef.current){
      setLoading(false);setUsersLoadingMore(false);
    }}
  },[userDepartmentFilter]);

  // v143: explicit opt-in, sequential full directory hydration. No parallel
  // pages or expensive Zoho work. Stop if a request fails.
  const loadAllUsers = async () => {
    if(usersLoadAllRef.current || usersNextPage===null)return;
    usersLoadAllRef.current=true;setUsersLoadingAll(true);
    let next=usersNextPage;
    try{
      for(let batch=0;batch<100 && next!==null;batch++){
        const resolved=await fetchUsers('',{page:next,force:true});
        if(resolved===undefined)break;
        next=resolved;
        if(next!==null)await new Promise(resolve=>window.setTimeout(resolve,500));
      }
    }finally{usersLoadAllRef.current=false;setUsersLoadingAll(false);}
  };

  // v138: strict lazy loading. Entering Admin makes ONE overview read.
  // Never warm candidate lists, full login history, or Zoho in the background.
  useEffect(() => {
    if (tab !== 'overview' || selectedUserOpenRef.current) return undefined;
    void fetchOverview();
    return undefined;
  }, [tab, fetchOverview]);
  useEffect(() => {
    if (tab !== 'users' || selectedUserOpenRef.current) return;
    if (!usersLoaded) void fetchUsers('');
  }, [tab, usersLoaded, fetchUsers]);

  useEffect(() => {
    if (tab !== 'users' || !usersLoaded) return;
    const key = userDepartmentFilter || 'all';
    const cached = departmentUsersCacheRef.current[key];
    if (Array.isArray(cached)) setUsers(cached);
  }, [tab, userDepartmentFilter, usersLoaded]);

  const handleBroadcast = async (message, target) => {
    const { adminToken, userToken } = getTokens();
    const headers = { 
      'Content-Type': 'application/json', 
      ...(userToken ? { 'Authorization': `Bearer ${userToken}` } : {}),
      ...(adminToken ? { 'x-admin-token': adminToken } : {})
    };

    let recipientEmails = null;
    if (target === 'active') {
      recipientEmails = users.filter(u => u.isActive).map(u => u.email);
    } else if (target === 'arrived') {
      recipientEmails = users.filter(u => u.hasArrived).map(u => u.email);
    }

    if (recipientEmails && recipientEmails.length === 0) {
      alert('No users match the selected target filter.');
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/admin/broadcast`, { 
        method: 'POST', 
        credentials: 'include', 
        headers, 
        body: JSON.stringify({ 
          message, 
          targetUsers: target,
          recipientEmails 
        }) 
      });

      const data = await res.json();
      if (data.success) {
        alert(`Broadcast successfully sent to ${data.recipientsCount || (recipientEmails ? recipientEmails.length : users.length)} users!`);
      } else {
        alert('Failed to send broadcast: ' + (data.error || 'Unknown error'));
      }
    } catch (err) {
      console.error('Broadcast error:', err);
      alert('Failed to send broadcast due to a network error.');
    }
  };

  // Single non-overlapping lightweight status poll. Network failures are
  // "unknown", not proof that either dependency has disconnected.
  useEffect(() => {
    if (tab !== 'overview') return undefined;
    let active = true;
    let inFlight = false;
    const checkConnectivity = async () => {
      if (inFlight || selectedUserOpenRef.current || !active) return;
      inFlight = true;
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(`${API_BASE}/api/runtime/connectivity`, {
          credentials: 'include', signal: controller.signal,
          headers: { Accept: 'application/json' }, cache: 'no-store'
        });
        if (!response.ok) throw new Error(`Status HTTP ${response.status}`);
        const data = await response.json();
        if (active) setBackendHealth(previous => ({
          ...previous,
          zoho: data.zoho?.connected === true ? true :
            (data.zoho?.reconnecting ? null : false),
          db: typeof data.database?.connected === 'boolean' ? (data.database.connected && data.database.storeReady === true) : null,
          recovering: Boolean(data.zoho?.reconnecting),
          checking: false,
          zohoError: data.zoho?.configured === false ? 'Zoho credentials are missing.' :
            data.zoho?.refreshTokenAvailable === false ? 'Zoho refresh token unavailable.' : null
        }));
      } catch (error) {
        if (active) setBackendHealth(previous => ({
          ...previous, zoho: null, db: null, checking: true,
          zohoError: 'Status check temporarily unavailable; retrying automatically.'
        }));
      } finally {
        window.clearTimeout(timeout);
        inFlight = false;
      }
    };
    void checkConnectivity();
    const timer = window.setInterval(checkConnectivity, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, [tab]);

  // v138: no hidden queue/message polling. Requests, Receipts, Login Approvals,
  // Notifications and Messages load independently when their tab is selected.
  // This intentionally trades global badge freshness for API availability.

  const navItems = [
    { id: 'overview', icon: <Home className="w-4 h-4" />, label: 'Overview' },
    { id: 'users', icon: <Users className="w-4 h-4" />, label: 'Users', badge: stats.total },
    { id: 'analytics', icon: <BarChart3 className="w-4 h-4" />, label: 'Analytics' },
    { id: 'messages', icon: <MessageSquare className="w-4 h-4" />, label: 'Messages', badge: unreadMessageCount },
    { id: 'notifications', icon: <Bell className="w-4 h-4" />, label: 'Notifications', badge: notificationPendingTotal ?? notificationState.unreadTotal },
    { id: 'requests', icon: <ClipboardList className="w-4 h-4" />, label: 'Requests', badge: pendingRequestCount },
    { id: 'login-approvals', icon: <UserCheck className="w-4 h-4" />, label: 'Login approvals', badge: loginApprovalCount },
    { id: 'receipts', icon: <Receipt className="w-4 h-4" />, label: 'Receipts', badge: receiptCount },
    { id: 'exit-panel', icon: <LogOut className="w-4 h-4" />, label: 'Exit Panel', action: forceLogout },
  ];

  return (
    <div className="min-h-screen flex bg-gray-50 font-sans">
      <div className="w-56 min-h-screen flex flex-col sticky top-0" style={{ background: THEME.brandDark }}>
        <div className="p-5 border-b border-white/10">
          <h1 className="text-lg font-bold text-white tracking-wide">Candidate Portal</h1>
          <p className="text-xs text-white/50 uppercase tracking-widest mt-1">Admin Panel</p>
        </div>
        <nav className="flex-1 p-3 space-y-1 mt-2">
          {navItems.map((item) => (
            <button key={item.id} onClick={() => item.action ? item.action() : setTab(item.id)} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${tab === item.id ? 'bg-white/20 text-white' : 'text-white/60 hover:bg-white/10 hover:text-white'}`}>
              {item.icon} {item.label}
              {item.badge > 0 && <span className="ml-auto bg-white/20 text-white text-xs px-2 rounded-full">{item.badge}</span>}
            </button>
          ))}
        </nav>

      </div>

      <div className="flex-1 flex flex-col min-h-screen">
        <div className="bg-white border-b px-8 py-4 flex items-center justify-between sticky top-0 z-10 shadow-sm">
          <h2 className="text-xl font-bold text-gray-800">{navItems.find(n => n.id === tab)?.label || 'Dashboard'}</h2>
          <div className="flex items-center gap-5 text-xs text-gray-500 font-medium tracking-wide uppercase">
            <span
              title={backendHealth.zoho ? 'Zoho CRM connected' : (backendHealth.zohoError || 'Zoho CRM is not connected')}
              className="flex items-center gap-1.5"
            >
              <span className={`w-2 h-2 rounded-full shadow-sm ${backendHealth.zoho === true ? 'bg-green-500' : backendHealth.zoho === null ? 'bg-amber-400' : 'bg-red-500'}`} /> Zoho API
            </span>
            {backendHealth.zoho === false && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const { adminToken, userToken } = getTokens();
                    const headers = {
                      'Content-Type':'application/json',
                      ...(adminToken ? { Authorization:`AdminBearer ${adminToken}`, 'x-admin-token':adminToken } : {}),
                      ...(!adminToken && userToken ? { Authorization:`Bearer ${userToken}` } : {})
                    };
                    const response = await fetch(`${API_BASE}/api/zoho/reconnect`, { method:'POST', credentials:'include', headers });
                    const data = await response.json().catch(() => ({}));
                    if (!response.ok || data.connected !== true) throw new Error(data.message || data.error || 'Zoho reconnect failed.');
                    setBackendHealth(previous => ({
                      ...previous,
                      zoho: true,
                      zohoError: data.recruitError && data.recruitConnected !== true
                        ? `CRM connected. Recruit: ${data.recruitError}`
                        : null
                    }));
                  } catch (error) {
                    setError(error.message || 'Unable to reconnect Zoho.');
                  }
                }}
                className="ml-2 rounded border px-2 py-0.5 text-xs font-medium hover:bg-gray-50"
              >Reconnect</button>
            )}
            <span title={backendHealth.db === null ? 'Checking database / temporary status failure' : backendHealth.db ? 'PostgreSQL responding to queries' : 'PostgreSQL unreachable; automatic retry active'} className="flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full shadow-sm ${backendHealth.db === true ? 'bg-green-500' : backendHealth.db === null ? 'bg-amber-400' : 'bg-red-500'}`} /> Database</span>
            <button onClick={downloadPolicySignatureReport} className="rounded-md border px-2 py-1 text-[10px] font-bold text-purple-700 hover:bg-purple-50">Signature report</button>
            <button onClick={() => { fetchOverview(); if (usersLoaded) fetchUsers(); }} disabled={loading} className="p-2 ml-2 rounded-lg hover:bg-gray-100 transition border border-transparent hover:border-gray-200 text-purple-700 shadow-sm">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex-1 p-8 overflow-y-auto">
          {crossOriginBlock ? (
            <div className="mb-6 p-6 rounded-xl bg-red-50 border border-red-200 shadow-sm flex items-start gap-4">
              <ServerCrash className="w-8 h-8 text-red-600 shrink-0 mt-1" />
              <div>
                <h3 className="font-bold text-red-800 text-lg">Cross-Origin Cookie Block Detected</h3>
                <p className="text-sm text-red-700 mt-2 mb-4 leading-relaxed">
                  Your frontend successfully logged in to the backend, but your browser immediately deleted the authentication cookie because your frontend and backend are hosted on different domains. <b>Browsers strictly block cross-domain cookies by default for security.</b>
                </p>
                <div className="bg-white p-4 rounded-lg border border-red-100 text-sm font-mono text-gray-800 shadow-inner">
                  <p className="text-gray-500 mb-2 font-sans font-semibold">To fix this, change 1 line in your backend `server.js` inside `app.post("/admin/login")`:</p>
                  <p className="line-through text-gray-400">res.setHeader("Set-Cookie", "admin_session=...; SameSite=Lax");</p>
                  <p className="text-green-700 font-bold mt-1">res.setHeader("Set-Cookie", "admin_session=authenticated; HttpOnly; Path=/; Max-Age=86400; SameSite=None; Secure");</p>
                </div>
              </div>
            </div>
          ) : error && (
            <div className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200 flex items-start gap-3 shadow-sm">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-bold text-red-800 text-sm">Connection Warning</h3>
                <p className="text-sm text-red-700 mt-1">{error}</p>
              </div>
            </div>
          )}

          {(tab === 'overview' || tab === 'analytics') && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
              <StatCard icon={<Users className="w-6 h-6 text-purple-700" />} label="Total Users" value={stats.total} />
              <StatCard icon={<UserCheck className="w-6 h-6 text-green-600" />} label="Active Sessions" value={stats.active} color={THEME.greenLight} />
            </div>
          )}
          {tab === 'users' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4 mb-8">
              <StatCard icon={<Users className="w-6 h-6 text-purple-700" />} label="Portal Users" value={stats.total} subtitle="Click to show all candidates" active={!userDepartmentFilter} onClick={() => setUserDepartmentFilter('')} />
              <StatCard icon={<Briefcase className="w-6 h-6 text-blue-700" />} label="Recruiting" value={stats.recruiting} subtitle={departmentsError || (departmentsReady ? "Click to view candidates" : "Click to view candidates · syncing Zoho…")} active={userDepartmentFilter === 'recruiting'} onClick={() => setUserDepartmentFilter('recruiting')} />
              <StatCard icon={<Award className="w-6 h-6 text-purple-700" />} label="Immigration" value={stats.immigration} subtitle={departmentsError || (departmentsReady ? "Click to view candidates" : "Click to view candidates · syncing Zoho…")} active={userDepartmentFilter === 'immigration'} onClick={() => setUserDepartmentFilter('immigration')} />
              <StatCard icon={<Plane className="w-6 h-6 text-emerald-700" />} label="Deployment" value={stats.deployment} subtitle={departmentsError || (departmentsReady ? "Click to view candidates" : "Click to view candidates · syncing Zoho…")} active={userDepartmentFilter === 'deployment'} onClick={() => setUserDepartmentFilter('deployment')} />
              <StatCard icon={<HeartPulse className="w-6 h-6 text-rose-700" />} label="Aftercare" value={stats.aftercare} subtitle={departmentsError || (departmentsReady ? "Click to view candidates" : "Click to view candidates · syncing Zoho…")} active={userDepartmentFilter === 'aftercare'} onClick={() => setUserDepartmentFilter('aftercare')} />
            </div>
          )}
          {tab === 'users' && (
            <div className="mb-4 flex justify-end">
              <button
                type="button"
                onClick={() => downloadUsersCsv(userDepartmentFilter)}
                disabled={!departmentsReady}
                title={!departmentsReady ? 'Wait for department data to finish syncing' : `Download ${userDepartmentFilter || 'all'} candidates CSV`}
                className="rounded-lg border px-4 py-2 text-sm font-semibold text-purple-700 hover:bg-purple-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Download {userDepartmentFilter ? `${userDepartmentFilter.charAt(0).toUpperCase()}${userDepartmentFilter.slice(1)} ` : ''}CSV
              </button>
            </div>
          )}

          {tab === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white rounded-xl border p-5 shadow-sm">
                <h3 className="font-bold text-gray-800 mb-4 flex items-center gap-2"><Home className="w-4 h-4 text-purple-700"/> Recent Logins</h3>
                <div className="space-y-4 max-h-[350px] overflow-y-auto pr-2">
                  {logs.slice(0, 10).map((l, i) => (
                    <div key={i} className="flex justify-between items-center text-sm border-b border-gray-100 pb-3 last:border-0">
                      <div className="flex items-center gap-4">
                         <div className="w-8 h-8 rounded-full bg-purple-100 text-purple-700 flex items-center justify-center text-xs font-bold shadow-sm">{initials(l.name)}</div>
                         <div>
                            <div className="font-semibold text-gray-900">{l.name || l.email.split('@')[0]}</div>
                            <div className="text-xs text-gray-500">{l.email}</div>
                         </div>
                      </div>
                      <StatusBadge status={l.status === 'success' ? 'active' : 'expired'} />
                    </div>
                  ))}
                  {logs.length === 0 && <p className="text-gray-400 text-sm italic">No activity data available.</p>}
                </div>
              </div>
            </div>
          )}

          {tab === 'users' && <>
            <UsersTable users={users} onSelectUser={setSelectedUser} onMessageUser={openMessageThread} onBroadcast={handleBroadcast} departmentFilter={userDepartmentFilter} onDepartmentFilterChange={setUserDepartmentFilter} />
            {usersNextPage !== null && <div className="mt-4 flex flex-wrap justify-center gap-3">
              <button type="button" className="rounded-lg border border-purple-300 bg-white px-5 py-2 text-sm font-semibold text-purple-700 disabled:opacity-50"
                disabled={usersLoadingMore||usersLoadingAll} onClick={()=>void fetchUsers('',{page:usersNextPage})}>
                {usersLoadingMore?'Loading candidates…':'Load next 60 candidates'}
              </button>
              <button type="button" className="rounded-lg border border-gray-300 bg-white px-5 py-2 text-sm font-semibold text-gray-700 disabled:opacity-50"
                disabled={usersLoadingMore||usersLoadingAll} onClick={()=>void loadAllUsers()}>
                {usersLoadingAll?'Loading all candidates sequentially…':'Load all candidates safely'}
              </button>
            </div>}
            </>}
          {tab === 'analytics' && <AnalyticsPanel users={users} logs={logs} />}
          {tab === 'messages' && <MessagingPanel users={users} initialTarget={msgTarget} />}
          {tab === 'notifications' && (
            <AdminNotificationsPanel
              state={notificationState}
              onOpenUser={setSelectedUser}
              onOpenRequests={item => {
                setNotificationRequestTarget(item || null);
                setTab('requests');
              }}
            />
          )}
          {tab === 'requests' && (
            <AdminRequestsPanel
              onOpenUser={setSelectedUser}
              notificationTarget={notificationRequestTarget}
              onReturnToNotifications={() => {
                setNotificationRequestTarget(null);
                setTab('notifications');
              }}
            />
          )}
          {tab === 'login-approvals' && <LoginApprovalsPanel />}
          {tab === 'receipts' && <AdminReceiptsPanel />}

        </div>
      </div>
      {selectedUser && (
        <UserDetailModal
          key={String(selectedUser.email || "").trim().toLowerCase()}
          user={selectedUser}
          onClose={() => {
            const returnTo = selectedUser?._returnToTab;
            setSelectedUser(null);
            if (returnTo) setTab(returnTo);
          }}
          onMessage={openMessageThread}
        />
      )}
    </div>
  );
};

export default AdminPanel;

