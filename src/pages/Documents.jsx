// @ts-nocheck
import {
  useQuery,
  useQueryClient
} from "@tanstack/react-query";
import { useAuth } from "@/lib/AuthContext";
import {
  FileText,
  Loader2,
  X,
  AlertCircle,
  Search,
  Eye,
  ArrowLeft,
  Calendar,
  Clock,
  RefreshCw,
  FolderOpen,
  Folder,
  Image as ImageIcon,
  FileArchive,
  FileSpreadsheet,
  FileType2,
  ChevronDown,
  ChevronUp,
  ClipboardPenLine,
  CheckCircle,
  Plane,
  Building2,
  Trash2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import {
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
const API_BASE = (() => {
  try {
    if (
      typeof import.meta !== "undefined" &&
      import.meta.env &&
      import.meta.env.VITE_API_BASE_URL
    ) {
      return import.meta.env.VITE_API_BASE_URL;
    }
  } catch {
  }
  return "https://icpcandidateportal-bve7d5bpdnftfbbc.centralus-01.azurewebsites.net";
})();
const WORKFLOW_SECTION_ICONS = {
  Recruiting: ClipboardPenLine,
  Immigration: FileText,
  Deployment: Plane
};
const getAuthToken = () =>
  localStorage.getItem("icp_auth_token") || "";
const DEPLOYMENT_RECEIPT_TYPES = [
  { id:"visa_screen", label:"VISA Screen" },
  { id:"nclex_exam", label:"NCLEX Exam Fee" },
  { id:"nclex_scheduling", label:"NCLEX Exam Scheduling Fee" },
  { id:"green_card", label:"Green Card" },
  { id:"license_endorsement", label:"Licensure Application" },
  { id:"nursys", label:"NURSYS" },
  { id:"ces_report", label:"CES Report" },
  { id:"english_exam", label:"English Exam" },
  { id:"fingerprints", label:"Background / Fingerprinting" },
  { id:"medical_exam", label:"Medical Exam" },
  { id:"dependents_after_i140", label:"Dependents Added after I-140" }
];
const REQUIRED_PROFILE_DOCUMENT_TYPES = [
  { key: "candidate-passport-picture", label: "Candidate Passport Picture", section: "Profile", order: 1, defaultDestination: "crm" },
  { key: "dependent-passport", label: "Dependent Passport", section: "Dependants", order: 2, defaultDestination: "crm" },
  { key: "dependent-resume", label: "Dependent Resume", section: "Dependants", order: 3, defaultDestination: "crm" },
  { key: "dependent-work-experience", label: "Dependent Work Experience (if applicable)", section: "Dependants", order: 4, defaultDestination: "crm" }
];
const normalizeDocument = (document, index) => {
  const attachmentId =
    document.attachment_id ||
    document.pending_upload_id ||
    document.id ||
    document.attachment_Id ||
    document.document_id ||
    document._id ||
    "";
  return {
    ...document,
    attachment_id: String(attachmentId),
    document_name:
      document.document_name ||
      document.File_Name ||
      document.name ||
      document.file_name ||
      document.original_name ||
      `Document ${index + 1}`,
    document_type:
      document.document_type ||
      document.File_Type ||
      document.file_type ||
      "Document",
    uploaded_at:
      document.uploaded_at ||
      document.Created_Time ||
      document.created_at ||
      document.Modified_Time ||
      null,
    source:
      String(document.source || "crm")
        .trim()
        .toLowerCase(),
    approval_status:
      document.approval_status || "approved"
  };
};
const HIDDEN_DOCUMENT_LIBRARY_CATEGORY_KEYS = new Set([
]);
const isHiddenDocument = document => {
  if (!document) return false;
  const categoryKey = String(
    document.document_category ||
    document.library_category ||
    document.category_key ||
    document.requirement_key ||
    ""
  ).trim().toLowerCase();
  if (HIDDEN_DOCUMENT_LIBRARY_CATEGORY_KEYS.has(categoryKey)) {
    return true;
  }
  if (
    document.survey_submission === true ||
    document.form_submission === true ||
    document.is_form_submission === true ||
    document.is_form === true ||
    String(document.form_type || "").trim()
  ) {
    return true;
  }
  const searchable = [
    document.document_name,
    document.document_type,
    document.document_category,
    document.category_label,
    document.crm_field_api_name,
    document.form_type,
    document.original_name
  ].filter(Boolean).join(" ").toLowerCase();
  return [
    "behavioral assessment",
    "behavioural assessment",
    "behavior assessment",
    "housing & transportation form",
    "housing and transportation form",
    "housing transportation form",
    "housing & transportation",
    "housing and transportation",
    "photo and video release",
    "flight confirmation",
    "photo release form",
    "video release form",
    "immigration pathway acknowledgement",
    "immigration pathway acknowledgment",
    "relocation logistics form",
    "relocation & logistics form",
    "r&l form",
    "debrief survey",
    "survey submission",
    "assessment form"
  ].some(pattern => searchable.includes(pattern));
};
const getDocumentKey = document =>
  document.approval_key ||
  [
    document.source || "unknown",
    document.crm_field_api_name || "",
    document.attachment_id ||
      document.crm_attachment_id ||
      document.recruit_attachment_id ||
      document.id ||
      document.document_id ||
      document.document_name
  ].join(":");
const getFileExtension = documentName => {
  const name = String(documentName || "");
  const index = name.lastIndexOf(".");
  return index >= 0
    ? name.slice(index + 1).toLowerCase()
    : "";
};
const inferContentCategory = (
  contentType,
  documentName
) => {
  const type = String(contentType || "")
    .toLowerCase();
  const extension =
    getFileExtension(documentName);
  if (
    type.includes("application/pdf") ||
    extension === "pdf"
  ) {
    return "pdf";
  }
  if (
    type.startsWith("image/") ||
    [
      "png",
      "jpg",
      "jpeg",
      "gif",
      "webp",
      "bmp",
      "svg"
    ].includes(extension)
  ) {
    return "image";
  }
  if (
    type.includes("text/") ||
    [
      "txt",
      "csv",
      "json",
      "xml",
      "md"
    ].includes(extension)
  ) {
    return "text";
  }
  return "other";
};
const getDocumentIcon = document => {
  const extension =
    getFileExtension(
      document.document_name
    );
  if (
    [
      "png",
      "jpg",
      "jpeg",
      "gif",
      "webp",
      "bmp",
      "svg"
    ].includes(extension)
  ) {
    return ImageIcon;
  }
  if (
    [
      "xls",
      "xlsx",
      "csv"
    ].includes(extension)
  ) {
    return FileSpreadsheet;
  }
  if (
    [
      "zip",
      "rar",
      "7z"
    ].includes(extension)
  ) {
    return FileArchive;
  }
  if (
    [
      "doc",
      "docx",
      "rtf"
    ].includes(extension)
  ) {
    return FileType2;
  }
  return FileText;
};
function DocumentViewerModal({
  doc,
  isOpen,
  onClose
}) {
  const [loading, setLoading] =
    useState(false);
  const [objectUrl, setObjectUrl] =
    useState("");
  const [contentType, setContentType] =
    useState("");
  const [category, setCategory] =
    useState("");
  const [textContent, setTextContent] =
    useState("");
  const [error, setError] =
    useState("");
  useEffect(() => {
    if (!isOpen || !doc) {
      return undefined;
    }
    let active = true;
    let createdUrl = "";
    const fetchDocument = async () => {
      setLoading(true);
      setError("");
      setObjectUrl("");
      setTextContent("");
      setContentType("");
      setCategory("");
      try {
        const token = getAuthToken();
        if (!token) {
          throw new Error(
            "Your session has expired. Please sign in again."
          );
        }
        const documentId =
          doc.attachment_id ||
          doc.crm_attachment_id ||
          doc.recruit_attachment_id ||
          doc.pending_upload_id ||
          doc.document_id ||
          doc.id ||
          doc._id;
        if (!documentId) {
          throw new Error(
            "This document does not have a downloadable attachment ID."
          );
        }
        const query =
          new URLSearchParams();
        query.set(
          "source",
          doc.source ||
          ""
        );
        query.set(
          "name",
          doc.document_name ||
          ""
        );
        if (
          doc.candidate_id ||
          doc.recruit_record_id
        ) {
          query.set(
            "candidateId",
            doc.candidate_id ||
            doc.recruit_record_id
          );
        }
        if (
          doc.deal_id ||
          doc.crm_record_id ||
          doc.crm_deal_id
        ) {
          query.set(
            "dealId",
            doc.deal_id ||
            doc.crm_record_id ||
            doc.crm_deal_id
          );
        }
        if (
          doc.custom_module1_record_id ||
          doc.recruit_custom_module1_record_id
        ) {
          query.set(
            "customModule1RecordId",
            doc.custom_module1_record_id ||
              doc.recruit_custom_module1_record_id
          );
        }
        if (
          doc.crm_field_api_name
        ) {
          query.set(
            "field",
            doc.crm_field_api_name
          );
        }
        if (
          doc.crm_file_upload_field ===
          true
        ) {
          query.set(
            "fieldUpload",
            "true"
          );
        }
        const response = await fetch(
          `${API_BASE}/api/documents/view/${encodeURIComponent(
            documentId
          )}?${query.toString()}`,
          {
            method: "GET",
            cache: "default",
            credentials: "same-origin",
            headers: {
              Authorization:
                `Bearer ${token}`
            }
          }
        );
        if (!response.ok) {
          const payload = await response
            .clone()
            .json()
            .catch(() => ({}));
          throw new Error(
            payload.error ||
            payload.message ||
            `Document request failed (${response.status}).`
          );
        }
        const responseType =
          response.headers.get(
            "content-type"
          ) || "";
        let blob;
        if (
          responseType.includes(
            "application/json"
          )
        ) {
          const payload =
            await response.json();
          if (!payload.base64) {
            throw new Error(
              "The server did not return document content."
            );
          }
          const bytes = Uint8Array.from(
            atob(payload.base64),
            character =>
              character.charCodeAt(0)
          );
          blob = new Blob(
            [bytes],
            {
              type:
                payload.contentType ||
                payload.content_type ||
                doc.file_type ||
                "application/octet-stream"
            }
          );
        } else {
          blob = await response.blob();
        }
        if (!active) return;
        const resolvedType =
          blob.type ||
          responseType ||
          doc.file_type ||
          doc.document_type ||
          "application/octet-stream";
        const resolvedCategory =
          inferContentCategory(
            resolvedType,
            doc.document_name
          );
        setContentType(resolvedType);
        setCategory(resolvedCategory);
        if (
          resolvedCategory === "text"
        ) {
          setTextContent(
            await blob.text()
          );
        } else {
          createdUrl =
            URL.createObjectURL(blob);
          setObjectUrl(createdUrl);
        }
      } catch (requestError) {
        console.error(
          "[Documents] Viewer error:",
          requestError
        );
        if (active) {
          setError(
            requestError.message ||
            "The document could not be loaded."
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };
    fetchDocument();
    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(
          createdUrl
        );
      }
    };
  }, [
    isOpen,
    doc?.attachment_id,
    doc?.source,
    doc?.crm_field_api_name
  ]);
  if (!isOpen || !doc) {
    return null;
  }
  const DocumentIcon =
    getDocumentIcon(doc);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3 md:p-5">
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b bg-gray-50 p-4">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-2 rounded-lg p-2 transition-colors hover:bg-gray-200"
            >
              <ArrowLeft className="h-5 w-5" />
              <span className="hidden text-sm font-medium sm:inline">
                Back to Documents
              </span>
            </button>
            <div className="flex min-w-0 items-center gap-2">
              <DocumentIcon className="h-5 w-5 shrink-0 text-primary" />
              <h3 className="truncate font-semibold">
                {doc.document_name}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 transition-colors hover:bg-gray-200"
            aria-label="Close document viewer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b bg-gray-50 px-4 py-2 text-xs text-gray-500">
          <span className="font-medium text-gray-700">
            {doc.document_type ||
              "Document"}
          </span>
          {doc.source && (
            <span className="rounded-full border bg-white px-2 py-1 uppercase">
              {doc.source}
            </span>
          )}
          {doc.crm_field_api_name && (
            <span className="rounded-full border bg-white px-2 py-1">
              {doc.crm_field_api_name}
            </span>
          )}
          {doc.uploaded_at && (
            <span className="ml-auto">
              {new Date(
                doc.uploaded_at
              ).toLocaleDateString()}
            </span>
          )}
        </div>
        <div className="min-h-[520px] flex-1 overflow-auto bg-gray-100 p-2">
          {loading && (
            <div className="flex min-h-[520px] flex-col items-center justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="mt-3 text-sm text-gray-500">
                Loading document...
              </p>
            </div>
          )}
          {!loading && error && (
            <div className="flex min-h-[520px] flex-col items-center justify-center px-6 text-center">
              <AlertCircle className="h-12 w-12 text-red-500" />
              <p className="mt-3 font-semibold text-red-600">
                Failed to load document
              </p>
              <p className="mt-1 max-w-xl text-sm text-gray-500">
                {error}
              </p>
            </div>
          )}
          {!loading &&
            !error &&
            category === "pdf" &&
            objectUrl && (
              <iframe
                src={`${objectUrl}#toolbar=1&navpanes=0`}
                title={doc.document_name}
                className="min-h-[70vh] w-full rounded-lg border-0 bg-white"
              />
            )}
          {!loading &&
            !error &&
            category === "image" &&
            objectUrl && (
              <div className="flex min-h-[520px] items-center justify-center rounded-lg bg-white p-4">
                <img
                  src={objectUrl}
                  alt={doc.document_name}
                  className="max-h-[72vh] max-w-full object-contain"
                />
              </div>
            )}
          {!loading &&
            !error &&
            category === "text" && (
              <pre className="min-h-[520px] whitespace-pre-wrap rounded-lg bg-white p-5 text-sm text-gray-800">
                {textContent}
              </pre>
            )}
          {!loading &&
            !error &&
            category === "other" &&
            objectUrl && (
              <div className="flex min-h-[520px] flex-col items-center justify-center rounded-lg bg-white px-6 text-center">
                <DocumentIcon className="h-14 w-14 text-gray-400" />
                <p className="mt-4 font-semibold text-gray-800">
                  This file loaded successfully.
                </p>
                <p className="mt-2 max-w-lg text-sm text-gray-500">
                  The document was loaded successfully, but this browser cannot display {contentType || "this format"} inside the portal.
                </p>
                <a
                  href={objectUrl}
                  download={doc.document_name}
                  className="mt-5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                >
                  Download Document
                </a>
              </div>
            )}
        </div>
        <div className="flex justify-end border-t bg-gray-50 p-3">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
          >
            Close Document
          </Button>
        </div>
      </div>
    </div>
  );
}

const DOCUMENT_LIBRARY_BROWSER_CACHE_PREFIX = "icp_document_library_v31:";
const DOCUMENT_LIBRARY_BROWSER_CACHE_MS = 10 * 60 * 1000;

const readDocumentLibraryBrowserCache = email => {
  if (!email) return undefined;
  try {
    const raw = sessionStorage.getItem(
      `${DOCUMENT_LIBRARY_BROWSER_CACHE_PREFIX}${String(email).trim().toLowerCase()}`
    );
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (!parsed?.data || !parsed?.savedAt) return undefined;
    if (Date.now() - Number(parsed.savedAt) > DOCUMENT_LIBRARY_BROWSER_CACHE_MS) return undefined;
    return parsed.data;
  } catch {
    return undefined;
  }
};

const writeDocumentLibraryBrowserCache = (email, data) => {
  if (!email || !data) return;
  try {
    sessionStorage.setItem(
      `${DOCUMENT_LIBRARY_BROWSER_CACHE_PREFIX}${String(email).trim().toLowerCase()}`,
      JSON.stringify({ data, savedAt:Date.now() })
    );
  } catch {}
};

export default function Documents() {
  const { user } =
    useAuth();
  const queryClient =
    useQueryClient();
  const [
    showViewer,
    setShowViewer
  ] = useState(false);
  const [
    selectedDoc,
    setSelectedDoc
  ] = useState(null);
  const [
    searchTerm,
    setSearchTerm
  ] = useState("");
  const [
    sortBy,
    setSortBy
  ] = useState(
    "workflow"
  );
  const [
    showUpload,
    setShowUpload
  ] = useState(false);
  const [
    selectedDepartment,
    setSelectedDepartment
  ] = useState("");
  const [expandedSections, setExpandedSections] = useState({});
  const [
    selectedCategory,
    setSelectedCategory
  ] = useState("");
  const [
    selectedFile,
    setSelectedFile
  ] = useState(null);
  const [
    selectedReceiptType,
    setSelectedReceiptType
  ] = useState("");
  const [
    uploading,
    setUploading
  ] = useState(false);
  const [optimisticPendingCount, setOptimisticPendingCount] = useState(null);
  const [submittedDocumentCount, setSubmittedDocumentCount] = useState(null);
  const pendingCountRequestRef = useRef(false);
  const [submissionPopup, setSubmissionPopup] = useState(null);
  const [removingDocumentKey, setRemovingDocumentKey] = useState("");
  const {
    data: documentData,
    isLoading,
    isFetching,
    error,
    refetch
  } = useQuery({
    queryKey: [
      "document-library",
      user?.email
    ],
    enabled:
      Boolean(
        user?.email
      ),
    staleTime: 5 * 60 * 1000,
    gcTime:
      5 * 60 * 1000,
    retry: 2,
    retryDelay:
      attempt => Math.min(500 * 2 ** attempt, 2000),
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchInterval: false,
    refetchIntervalInBackground: false,
    queryFn:
      async () => {
        const token =
          getAuthToken();
        if (!token) {
          throw new Error(
            "Authentication token not found."
          );
        }
        const response =
          await fetch(
            `${API_BASE}/api/documents/library`,
            {
              method:
                "GET",
              cache: "default",
              headers: {
                Authorization:
                  `Bearer ${token}`
              }
            }
          );
        const payload =
          await response
            .json()
            .catch(
              () => ({})
            );
        if (!response.ok) {
          throw new Error(
            payload.error ||
            payload.message ||
            `Unable to load documents (${response.status}).`
          );
        }
        const documents =
          Array.isArray(
            payload.documents
          )
            ? payload.documents
                .map(normalizeDocument)
                .filter(document => !isHiddenDocument(document))
            : [];
        const visibleCategories =
          Array.isArray(payload.categories)
            ? payload.categories.filter(
                category =>
                  !HIDDEN_DOCUMENT_LIBRARY_CATEGORY_KEYS.has(
                    String(category?.key || "").trim().toLowerCase()
                  )
              )
            : [];
        const result = {
          ...payload,
          documents,
          categories: visibleCategories
        };
        writeDocumentLibraryBrowserCache(user?.email, result);
        return result;
      },
    initialData:() => readDocumentLibraryBrowserCache(user?.email),
    initialDataUpdatedAt:() => 0
  });
  useEffect(() => {
    const handleDocumentsUpdated = event => {
      if (event?.detail?.source === "documents-upload") return;
      refetch().catch(() => {});
    };
    window.addEventListener("documents-updated", handleDocumentsUpdated);
    return () => window.removeEventListener("documents-updated", handleDocumentsUpdated);
  }, [refetch]);

  // Server pending_count is authoritative. This makes the number rise when a
  // document is submitted and fall immediately after admin approval/rejection.
  useEffect(() => {
    if (documentData?.count_verified === true) {
      if (Number.isFinite(Number(documentData.pending_count)))
        setOptimisticPendingCount(Number(documentData.pending_count));
      if (Number.isFinite(Number(documentData.submitted_count)))
        setSubmittedDocumentCount(Number(documentData.submitted_count));
    }
  }, [documentData?.count_verified,documentData?.pending_count,documentData?.submitted_count]);

  // Pending approval count is intentionally independent from the full document
  // inventory. This endpoint reads only PostgreSQL approval queues, so CRM/Recruit
  // latency cannot freeze the number.
  useEffect(() => {
    if (!user?.email) return undefined;

    let cancelled = false;

    const refreshPendingCount = async () => {
      if (pendingCountRequestRef.current) return;
      const token = getAuthToken();
      if (!token) return;

      pendingCountRequestRef.current = true;
      try {
        const response = await fetch(
          `${API_BASE}/api/documents/pending-count?t=${Date.now()}`,
          {
            method: "GET",
            cache: "no-store",
            headers: {
              Authorization: `Bearer ${token}`,
              "Cache-Control": "no-cache"
            }
          }
        );
        const payload = await response.json().catch(() => ({}));
        if (!cancelled && response.ok && payload?.verified === true) {
          if (Number.isFinite(Number(payload?.pending_count)))
            setOptimisticPendingCount(Number(payload.pending_count));
          if (Number.isFinite(Number(payload?.submitted_count)))
            setSubmittedDocumentCount(Number(payload.submitted_count));
        }
      } catch (_) {
        // Keep the last confirmed count; the next poll retries automatically.
      } finally {
        pendingCountRequestRef.current = false;
      }
    };

    refreshPendingCount();
    const timer = window.setInterval(refreshPendingCount, 10000);
    const handleFocus = () => refreshPendingCount();
    const handleApprovalUpdate = () => refreshPendingCount();

    window.addEventListener("focus", handleFocus);
    window.addEventListener("documents-updated", handleApprovalUpdate);
    window.addEventListener("admin-data-updated", handleApprovalUpdate);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("documents-updated", handleApprovalUpdate);
      window.removeEventListener("admin-data-updated", handleApprovalUpdate);
    };
  }, [user?.email]);
  const allDocs =
    documentData?.documents ||
    [];
  const categories =
    Array.isArray(
      documentData?.categories
    )
      ? documentData.categories.filter(
          category =>
            !HIDDEN_DOCUMENT_LIBRARY_CATEGORY_KEYS.has(
              String(category?.key || "").trim().toLowerCase()
            )
        )
      : [];
  const categoryByKey =
    useMemo(
      () =>
        new Map(
          categories.map(
            category => [
              category.key,
              category
            ]
          )
        ),
      [categories]
    );
  const activeCategory =
    categoryByKey.get(
      selectedCategory
    ) ||
    null;
  const WORKFLOW_SECTION_ORDER = [
    "Recruiting",
    "Immigration",
    "Deployment",
  ];
  const departments = useMemo(
    () => WORKFLOW_SECTION_ORDER.filter(section => categories.some(category => category.section === section)),
    [categories]
  );
  const departmentCategories =
    useMemo(
      () =>
        categories.filter(
          category =>
            category.section ===
            selectedDepartment
        ),
      [
        categories,
        selectedDepartment
      ]
    );
  const uploadDepartmentCategories = useMemo(() => {
    if (!selectedDepartment) return [];
    // Department controls routing only. Document type is independent, so every
    // department can submit any configured type, including Receipts.
    return categories.filter(category =>
      !["Profile", "Dependants"].includes(String(category.section || ""))
    );
  }, [categories, selectedDepartment]);
  const filteredDocs =
    useMemo(() => {
      const term =
        searchTerm
          .trim()
          .toLowerCase();
      const docs =
        term
          ? allDocs.filter(
              document =>
                [
                  document.document_name,
                  document.document_type,
                  document.category_label,
                  document.library_section
                ].some(
                  value =>
                    String(
                      value ||
                      ""
                    )
                      .toLowerCase()
                      .includes(
                        term
                      )
                )
            )
          : [
              ...allDocs
            ];
      switch (sortBy) {
        case "date_desc":
          return docs.sort(
            (a, b) =>
              new Date(
                b.uploaded_at ||
                0
              ) -
              new Date(
                a.uploaded_at ||
                0
              )
          );
        case "date_asc":
          return docs.sort(
            (a, b) =>
              new Date(
                a.uploaded_at ||
                0
              ) -
              new Date(
                b.uploaded_at ||
                0
              )
          );
        case "name_asc":
          return docs.sort(
            (a, b) =>
              String(
                a.document_name ||
                ""
              ).localeCompare(
                String(
                  b.document_name ||
                  ""
                )
              )
          );
        case "workflow":
        default:
          return docs.sort(
            (a, b) =>
              Number(
                a.library_section_order ??
                999
              ) -
                Number(
                  b.library_section_order ??
                  999
                ) ||
              Number(
                a.document_order ??
                999
              ) -
                Number(
                  b.document_order ??
                  999
                ) ||
              new Date(
                b.uploaded_at ||
                0
              ) -
                new Date(
                  a.uploaded_at ||
                  0
                )
          );
      }
    }, [
      allDocs,
      searchTerm,
      sortBy
    ]);
  const workflowSections = useMemo(() => {
    const normalize = value => String(value || "").trim().toLowerCase();
    const categoryForDocument = document => {
      const explicit = normalize(document.document_category || document.library_category || document.category_key || document.requirement_key);
      let category = categories.find(item => normalize(item.key) === explicit);
      if (category) return category;
      const label = normalize(document.category_label || document.document_type);
      category = categories.find(item => normalize(item.label) === label);
      return category || {
        key: explicit || label || "other",
        label: document.category_label || document.document_type || "Other Documents",
        order: 999
      };
    };
    const configured = categories
      .filter(category => !["Profile", "Dependants"].includes(String(category.section || "")))
      .sort((a,b) => Number(a.order || 999) - Number(b.order || 999));
    const groups = new Map(configured.map((category,index) => [category.key, {
      section: category.label, categoryKey: category.key, sectionIndex: index, documents: [], documentCount: 0
    }]));
    for (const document of filteredDocs) {
      const category = categoryForDocument(document);
      if (!groups.has(category.key)) groups.set(category.key, {
        section: category.label, categoryKey: category.key, sectionIndex: groups.size, documents: [], documentCount: 0
      });
      groups.get(category.key).documents.push(document);
    }
    return [...groups.values()].map((group,index) => ({
      ...group, sectionIndex:index,
      documentCount:new Set(group.documents.map(doc => String(doc.pending_upload_id ||
        doc.approval_key ||
        `${String(doc.source||'document')}:${String(doc.crm_attachment_id||doc.recruit_attachment_id||doc.attachment_id||doc.id||doc._id||'')}`))).size,
      fileCount:group.documents.length,
      documents:group.documents.sort((a,b) => new Date(b.uploaded_at || 0)-new Date(a.uploaded_at || 0))
    }));
  }, [categories, filteredDocs]);
  const visibleWorkflowSections = useMemo(
    () => searchTerm.trim() ? workflowSections.filter(group => group.documents.length > 0) : workflowSections,
    [workflowSections, searchTerm]
  );
  const totalDocumentTypes = allDocs.length;
  const toggleSection = section => {
    setExpandedSections(previous => ({
      ...previous,
      [section]: !previous[section]
    }));
  };
  const openViewer =
    document => {
      if (
        !(
          document.attachment_id ||
          document.pending_upload_id ||
          document.crm_attachment_id ||
          document.recruit_attachment_id ||
          document.id ||
          document.document_id
        )
      ) {
        toast.error(
          "This document has no attachment identifier."
        );
        return;
      }
      setSelectedDoc(
        document
      );
      setShowViewer(
        true
      );
    };
  const closeViewer =
    () => {
      setShowViewer(
        false
      );
      setSelectedDoc(
        null
      );
    };
  const resetUpload =
    () => {
      setSelectedDepartment(
        ""
      );
      setSelectedCategory(
        ""
      );
      setSelectedFile(
        null
      );
      setSelectedReceiptType(
        ""
      );
      setShowUpload(
        false
      );
    };
  const uploadDocument =
    async event => {
      event.preventDefault();
      if (
        !selectedDepartment ||
        !selectedCategory ||
        !selectedFile ||
        (
          selectedCategory === "expense-report" &&
          !selectedReceiptType
        )
      ) {
        toast.error(
          "Choose a department, document type, receipt type when applicable, and file."
        );
        return;
      }
      const token =
        getAuthToken();
      if (!token) {
        toast.error(
          "Your session has expired."
        );
        return;
      }
      const category =
        categoryByKey.get(
          selectedCategory
        );
      const resolvedDestination =
        selectedDepartment === "Recruiting"
          ? (category?.defaultDestination === "both" ? "both" : category?.defaultDestination === "crm" ? "crm" : "recruit")
          : ["Immigration", "Deployment"].includes(selectedDepartment)
            ? "crm"
            : category?.defaultDestination === "both"
              ? "both"
              : category?.defaultDestination === "recruit"
                ? "recruit"
                : "crm";
      const formData =
        new FormData();
      formData.append(
        "file",
        selectedFile
      );
      formData.append(
        "candidate_email",
        user?.email ||
        ""
      );
      formData.append(
        "document_category",
        selectedCategory
      );
      formData.append(
        "document_type",
        category?.label ||
        selectedCategory
      );
      formData.append(
        "document_name",
        selectedFile.name
      );
      formData.append(
        "destination",
        resolvedDestination
      );
      formData.append(
        "document_library_upload",
        "true"
      );
      formData.append(
        "document_department",
        selectedDepartment
      );
      formData.append(
        "pipeline_section",
        selectedDepartment ===
          "Recruiting"
          ? "hiring"
          : selectedDepartment
      );
      if (
        category
          ?.requirementKey
      ) {
        formData.append(
          "requirement_key",
          category.requirementKey
        );
      }
      if (
        category
          ?.crmFieldApiName
      ) {
        formData.append(
          "crm_field_api_name",
          category.crmFieldApiName
        );
      }
      // Receipt type is required for EVERY expense-report upload, regardless
      // of which workflow department the candidate selected. Previously this
      // metadata was appended only for Deployment, so other department uploads
      // entered the Admin Receipts queue with category_label="Receipts".
      if (selectedCategory === "expense-report") {
        const receipt = DEPLOYMENT_RECEIPT_TYPES.find(
          item => item.id === selectedReceiptType
        );
        if (!receipt) {
          throw new Error("Select the receipt type before uploading.");
        }
        formData.set("document_type", receipt.label);
        formData.append("receipt_category", receipt.id);
        formData.append("receipt_category_label", receipt.label);
        formData.append("library_category", "expense-report");
        formData.append("uploaded_via", "documents");
      }
      setUploading(
        true
      );
      try {
        const uploadController = new AbortController();
        const uploadTimeout = window.setTimeout(() => {
          uploadController.abort();
        }, 120000);
        let response;
        try {
          response = await fetch(
            `${API_BASE}/api/documents/upload`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${token}`
              },
              body: formData,
              signal: uploadController.signal
            }
          );
        } finally {
          window.clearTimeout(uploadTimeout);
        }
        const payload =
          await response
            .json()
            .catch(
              () => ({})
            );
        if (
          !response.ok ||
          payload.success !==
            true
        ) {
          throw new Error(
            payload.error ||
            "Document upload failed."
          );
        }
        const successMessage =
          payload.pending_approval === true
            ? `${category?.label || "Document"} submitted successfully and is awaiting administrator approval.`
            : payload.receipt_review_pending === true
              ? `${category?.label || "Receipt"} submitted successfully and is awaiting receipt review.`
              : resolvedDestination === "both"
                ? `${category?.label || "Document"} uploaded to both Recruit Candidates and CRM Deals attachments successfully.`
                : resolvedDestination === "crm"
                  ? `${category?.label || "Document"} uploaded to CRM Deals attachments successfully.`
                  : `${category?.label || "Document"} uploaded to Zoho Recruit Candidates successfully.`;
        toast.success(successMessage);
        setSubmissionPopup({
          title: "Submission Successful",
          message: successMessage,
          fileName: selectedFile?.name || category?.label || "Document",
        });
        if (payload.pending_approval === true || payload.receipt_review_pending === true) {
          if (payload.pending_count !== undefined && payload.pending_count !== null) {
            setOptimisticPendingCount(Number(payload.pending_count || 0));
          } else {
            setOptimisticPendingCount((previous) =>
              Math.max(previous, Number(documentData?.pending_count || 0)) + 1
            );
          }
        }
        // Close/reset the upload form only after the success state has been queued.
        // The popup remains mounted even if the background library refresh reports loading.
        resetUpload();
        // Do not immediately refetch the full CRM/Recruit document inventory here.
        // The upload response already contains the committed PostgreSQL count,
        // and the dedicated count endpoint keeps it synchronized after Admin actions.
        queryClient.setQueryData(
          ["document-library", user?.email],
          previous => ({
            ...(previous || {}),
            pending_count:
              payload.pending_count !== undefined
                ? Number(payload.pending_count || 0)
                : Number(previous?.pending_count || 0)
          })
        );
        queryClient.invalidateQueries({
          queryKey: [
            "dashboard-summary",
            user?.email
          ]
        });
        window.dispatchEvent(
          new CustomEvent(
            "documents-updated",
            { detail: { source: "documents-upload" } }
          )
        );
        window.dispatchEvent(
          new CustomEvent(
            "pipeline-updated"
          )
        );
        window.dispatchEvent(new CustomEvent("admin-data-updated"));
      } catch (uploadError) {
        const message =
          uploadError?.name === "AbortError"
            ? "The upload took too long to confirm. Please check Documents before uploading the same file again."
            : uploadError?.message || "Unable to upload the document.";
        toast.error(message);
      } finally {
        setUploading(
          false
        );
      }
    };
  const handleRefresh =
    async () => {
      try {
        const result =
          await refetch();
        toast.success(
          `${result.data?.documents?.length || 0} document(s) available.`
        );
      } catch {
        toast.error(
          "Failed to refresh documents."
        );
      }
    };
  const removeDocument = async document => {
    const key = getDocumentKey(document);
    if (!key || removingDocumentKey) return;

    const confirmed = window.confirm(
      `Remove "${document.document_name || "this document"}" from your Document Library section?`
    );
    if (!confirmed) return;

    const token = getAuthToken();
    if (!token) {
      toast.error("Your session has expired.");
      return;
    }

    setRemovingDocumentKey(key);

    try {
      const response = await fetch(`${API_BASE}/api/documents/remove`, {
        method:"POST",
        credentials:"include",
        headers:{
          Authorization:`Bearer ${token}`,
          "Content-Type":"application/json",
          Accept:"application/json"
        },
        body:JSON.stringify({
          documentKey:key,
          attachmentId:
            document.attachment_id ||
            document.crm_attachment_id ||
            document.recruit_attachment_id ||
            "",
          pendingUploadId:document.pending_upload_id || "",
          approvalKey:document.approval_key || "",
          documentName:document.document_name || "",
          category:document.document_category || "",
          source:document.source || ""
        })
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success !== true) {
        throw new Error(data.error || "Unable to remove document.");
      }

      queryClient.setQueryData(
        ["document-library", user?.email],
        previous => {
          if (!previous) return previous;
          const next = {
            ...previous,
            documents:(previous.documents || []).filter(
              item => getDocumentKey(item) !== key
            )
          };
          writeDocumentLibraryBrowserCache(user?.email, next);
          return next;
        }
      );

      toast.success("Document removed from your library.");
      window.dispatchEvent(new CustomEvent("documents-updated", {
        detail:{ source:"candidate-remove" }
      }));
    } catch (error) {
      toast.error(error?.message || "Unable to remove document.");
    } finally {
      setRemovingDocumentKey("");
    }
  };

  const renderDocumentItem =
    document => {
      const DocumentIcon =
        getDocumentIcon(
          document
        );
      return (
        <div
          key={
            getDocumentKey(
              document
            )
          }
          className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4 transition-shadow hover:shadow-sm"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gray-50">
              <DocumentIcon className="h-5 w-5 text-gray-600" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">
                {document.document_name}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="rounded-full border px-2 py-0.5">
                  {document.category_label ||
                    document.document_type ||
                    "Document"}
                </span>
                {document.uploaded_at && (
                  <span className="flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {new Date(
                      document.uploaded_at
                    ).toLocaleDateString()}
                  </span>
                )}
                {getFileExtension(document.document_name) && (
                  <span className="rounded-full border px-2 py-0.5 uppercase">
                    {getFileExtension(document.document_name)}
                  </span>
                )}
                {document.approval_status === "pending" && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-medium text-amber-700">
                    Awaiting Approval
                  </span>
                )}
                {document.approval_status === "rejected" && (
                  <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 font-medium text-red-700">
                    Rejected
                  </span>
                )}
              </div>
              {document.approval_status === "rejected" && document.rejection_reason && (
                <p className="mt-2 text-xs text-red-700">
                  Reason: {document.rejection_reason}
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openViewer(document)}
              className="gap-1.5"
              disabled={!document.attachment_id}
            >
              <Eye className="h-3.5 w-3.5" />
              View
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => removeDocument(document)}
              disabled={removingDocumentKey === getDocumentKey(document)}
              className="gap-1.5 border-red-200 text-red-700 hover:bg-red-50"
            >
              {removingDocumentKey === getDocumentKey(document)
                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                : <Trash2 className="h-3.5 w-3.5" />}
              Remove
            </Button>
          </div>
        </div>
      );
    };
  if (
    isLoading &&
    allDocs.length ===
      0 &&
    !submissionPopup
  ) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-20">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">
          Loading document library...
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <DocumentViewerModal
        doc={selectedDoc}
        isOpen={showViewer}
        onClose={
          closeViewer
        }
      />
      {submissionPopup && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-green-100">
              <CheckCircle className="h-7 w-7 text-green-600" />
            </div>
            <h3 className="mt-4 text-lg font-bold text-gray-900">{submissionPopup.title}</h3>
            <p className="mt-2 text-sm text-gray-600">{submissionPopup.message}</p>
            <p className="mt-2 truncate rounded-lg bg-gray-50 px-3 py-2 text-xs font-medium text-gray-700">{submissionPopup.fileName}</p>
            <div className="mt-5 flex justify-end">
              <Button type="button" onClick={() => setSubmissionPopup(null)}>OK</Button>
            </div>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Document Library
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={() =>
              setShowUpload(
                previous =>
                  !previous
              )
            }
            className="gap-2"
          >
            <FileText className="h-4 w-4" />
            Upload Document
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={
              handleRefresh
            }
            disabled={
              isFetching
            }
            className="gap-2"
          >
            <RefreshCw
              className={`h-4 w-4 ${
                isFetching
                  ? "animate-spin"
                  : ""
              }`}
            />
            Refresh
          </Button>
        </div>
      </div>
      {showUpload && (
        <form
          onSubmit={
            uploadDocument
          }
          className="rounded-xl border border-primary/20 bg-primary/5 p-5"
        >
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="text-sm font-medium">
                Department
              </label>
              <select
                value={
                  selectedDepartment
                }
                onChange={
                  event => {
                    setSelectedDepartment(
                      event.target.value
                    );
                    setSelectedCategory(
                      ""
                    );
                    setSelectedReceiptType(
                      ""
                    );
                  }
                }
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
                required
              >
                <option value="">
                  Select department
                </option>
                {departments.map(
                  department => (
                    <option
                      key={
                        department
                      }
                      value={
                        department
                      }
                    >
                      {department}
                    </option>
                  )
                )}
              </select>
              {selectedDepartment && (
                <p className="mt-1 text-xs text-muted-foreground">
                  null
                </p>
              )}
            </div>
            <div>
              <label className="text-sm font-medium">
                Document Type
              </label>
              <select
                value={
                  selectedCategory
                }
                onChange={
                  event => {
                    setSelectedCategory(
                      event.target.value
                    );
                    setSelectedReceiptType(
                      ""
                    );
                  }
                }
                disabled={
                  !selectedDepartment
                }
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm disabled:opacity-50"
                required
              >
                <option value="">
                  Select document type
                </option>
                {uploadDepartmentCategories.map(
                  category => (
                    <option
                      key={
                        category.key
                      }
                      value={
                        category.key
                      }
                    >
                      {category.label}
                    </option>
                  )
                )}
              </select>
            </div>
            {selectedCategory === "expense-report" && (
                <div>
                  <label className="text-sm font-medium">
                    Receipt Type
                  </label>
                  <select
                    value={selectedReceiptType}
                    onChange={event =>
                      setSelectedReceiptType(
                        event.target.value
                      )
                    }
                    className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
                    required
                  >
                    <option value="">
                      Select receipt type
                    </option>
                    {DEPLOYMENT_RECEIPT_TYPES.map(
                      receipt => (
                        <option
                          key={receipt.id}
                          value={receipt.id}
                        >
                          {receipt.label}
                        </option>
                      )
                    )}
                  </select>
                </div>
              )}
            <div>
              <label className="text-sm font-medium">
                File
              </label>
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={event => {
                  const file = event.target.files?.[0] || null;
                  if (file && file.type !== "application/pdf" && !/\.pdf$/i.test(file.name || "")) {
                    toast.error("Document uploads must be PDF files.");
                    event.target.value = "";
                    setSelectedFile(null);
                    return;
                  }
                  setSelectedFile(file);
                }}
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
                required
              />
              {selectedCategory === "candidate-2x2-photo" && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Upload this document as a PDF file.
                </p>
              )}
              {selectedCategory === "prior-immigration-notices" && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Upload prior immigration notices.&#x20;
                </p>
              )}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={
                resetUpload
              }
              disabled={
                uploading
              }
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                uploading ||
                !selectedDepartment ||
                !selectedCategory ||
                !selectedFile
              }
              className="gap-2"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
              {uploading
                ? "Uploading..."
                : "Upload"}
            </Button>
          </div>
        </form>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex min-h-[150px] items-center rounded-xl border bg-card p-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#F5F0FF]">
            <FileText className="h-8 w-8 text-[#6D28D9]" />
          </div>
          <div className="ml-4">
            <p className="text-base font-semibold uppercase tracking-wide text-muted-foreground">
              Documents
            </p>
            <p className="mt-1 text-2xl font-bold">
              {submittedDocumentCount === null ? '—' : submittedDocumentCount}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Total documents submitted
            </p>
          </div>
        </div>
        <div className="flex min-h-[150px] items-center rounded-xl border bg-card p-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#FEF3C7]">
            <Clock className="h-8 w-8 text-yellow-500" />
          </div>
          <div className="ml-4">
            <p className="text-base font-semibold uppercase tracking-wide text-muted-foreground">
              Awaiting Approval
            </p>
            <p className="mt-1 text-2xl font-bold">
              {optimisticPendingCount === null ? '—' : optimisticPendingCount}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Waiting for review
            </p>
          </div>
        </div>
        <div className="flex min-h-[150px] items-center rounded-xl border bg-card p-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#DCFCE7]">
            <Folder className="h-8 w-8 text-green-600" />
          </div>
          <div className="ml-4">
            <p className="text-base font-semibold uppercase tracking-wide text-muted-foreground">
              Workflow Sections
            </p>
            <p className="mt-1 text-2xl font-bold">
              {WORKFLOW_SECTION_ORDER.length}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Active sections
            </p>
          </div>
        </div>
      </div>
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div>
              <p className="text-sm font-medium text-red-800">
                Error loading documents
              </p>
              <p className="mt-1 text-xs text-red-700">
                {error.message ||
                  "Documents could not be loaded."}
              </p>
            </div>
          </div>
        </div>
      )}
      {Number(optimisticPendingCount || 0) > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {optimisticPendingCount} document{optimisticPendingCount === 1 ? " is" : "s are"} awaiting administrator approval.
        </div>
      )}
      {Number(documentData?.rejected_count || 0) > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {Number(documentData.rejected_count)} document{Number(documentData.rejected_count) === 1 ? " has" : "s have"} been rejected. Review the reason below and upload a replacement.
        </div>
      )}
      <div className="flex flex-col gap-3 md:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={
              searchTerm
            }
            onChange={
              event =>
                setSearchTerm(
                  event.target.value
                )
            }
            placeholder="Search document library..."
            className="w-full rounded-lg border border-border bg-background py-2 pl-10 pr-10 focus:outline-none focus:ring-2 focus:ring-primary"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() =>
                setSearchTerm(
                  ""
                )
              }
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <select
          value={
            sortBy
          }
          onChange={
            event =>
              setSortBy(
                event.target.value
              )
          }
          className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
        >
          <option value="workflow">
            Pipeline Order
          </option>
          <option value="date_desc">
            Newest First
          </option>
          <option value="date_asc">
            Oldest First
          </option>
          <option value="name_asc">
            Name A–Z
          </option>
        </select>
      </div>
      {visibleWorkflowSections.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-12 text-center">
          <FolderOpen className="mx-auto mb-3 h-12 w-12 text-muted-foreground" />
          <p className="font-medium">No matching document types found</p>
          <p className="mt-1 text-sm text-muted-foreground">Clear the search to see all document types in pipeline order.</p>
        </div>
      ) : (
        <div className="space-y-8">
          {visibleWorkflowSections.map(group => (
            <section key={group.section} className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="flex items-center gap-3 border-b bg-muted/30 px-5 py-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#3B0764] text-sm font-bold text-white">
                  {group.sectionIndex + 1}
                </span>
                {(() => {
                  const SectionIcon = FileText;
                  return (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#F5F0FF]">
                      <SectionIcon className="h-8 w-8 text-[#3B0764]" />
                    </div>
                  );
                })()}
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-bold text-[#111827]">{group.section}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {group.documentCount} distinct document{group.documentCount === 1 ? "" : "s"} · {group.fileCount} stored file cop{group.fileCount === 1 ? "y" : "ies"}
                  </p>

                </div>
                <button
                  type="button"
                  onClick={() => toggleSection(group.section)}
                  aria-expanded={Boolean(expandedSections[group.section])}
                  className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#6D28D9] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3B0764]"
                >
                  {expandedSections[group.section] ? "Hide submitted documents" : "View submitted documents"}
                  {expandedSections[group.section] ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
              </div>
              {expandedSections[group.section] && (
                <div className="p-5">
                  {group.documents.length > 0 ? (
                    <div className="space-y-3">{group.documents.map(renderDocumentItem)}</div>
                  ) : (
                    <div className="rounded-lg border border-dashed bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">No submitted document is currently attached to this document type.</div>
                  )}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}