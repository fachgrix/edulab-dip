/* =========================================================
   EDULAB SCHOLARSHIP REVIEW ADMIN MODULE — js/scholarship-review.js
   Integrates with:
   - public.scholarship_programs
   - public.applications
   - public.applicant_details
   - public.application_documents
   - public.selection_criteria
   - public.scoring_rubrics
   - public.application_scores
   - public.selection_results
   - Supabase Storage (signed URL via bucket detection)
========================================================= */

(function () {
  "use strict";

  const APPLICATION_STATUS_META = {
    draft: { label: "Draft", badgeClass: "status-draft", dotColor: "#667085" },
    submitted: { label: "Menunggu Review", badgeClass: "status-submitted", dotColor: "#263B61" },
    under_review: { label: "Sedang Diverifikasi", badgeClass: "status-under_review", dotColor: "#0E7090" },
    revision_required: { label: "Revisi Diperlukan", badgeClass: "status-revision_required", dotColor: "#B54708" },
    verified: { label: "Terverifikasi", badgeClass: "status-verified", dotColor: "#7564B5" },
    selected: { label: "Diterima", badgeClass: "status-selected", dotColor: "#067647" },
    rejected: { label: "Ditolak", badgeClass: "status-rejected", dotColor: "#B42318" }
  };

  // Logical status transitions allowed from Admin Status Bar
  // (Final decisions 'selected' and 'rejected' are executed via the Final Selection confirmation flow)
  const ALLOWED_STATUS_TRANSITIONS = {
    draft: ["submitted", "under_review"],
    submitted: ["under_review", "revision_required", "verified"],
    under_review: ["revision_required", "verified"],
    revision_required: ["under_review", "verified"],
    verified: ["under_review", "revision_required"],
    selected: ["verified"],
    rejected: ["verified"]
  };

  const DOC_STATUS_META = {
    pending: { label: "Pending", badgeClass: "doc-pending" },
    approved: { label: "Approved", badgeClass: "doc-approved" },
    rejected: { label: "Rejected", badgeClass: "doc-rejected" }
  };

  const EXPECTED_DOC_LABELS = {
    ktp: "Kartu Tanda Penduduk (KTP)",
    kk: "Kartu Keluarga (KK)",
    kartu_keluarga: "Kartu Keluarga (KK)",
    bukti_penghasilan: "Bukti Penghasilan Orang Tua/Wali",
    income_proof: "Bukti Penghasilan Orang Tua/Wali",
    transkrip: "Transkrip Nilai Akademik",
    transkrip_nilai: "Transkrip Nilai Akademik",
    transcript: "Transkrip Nilai Akademik",
    sertifikat: "Sertifikat Prestasi",
    sertifikat_prestasi: "Sertifikat Prestasi",
    certificate: "Sertifikat Prestasi"
  };

  const state = {
    loading: false,
    error: null,
    programs: [],
    activeProgram: null,
    applications: [],
    detailsByAppId: {},
    docsByAppId: {},
    scoresByAppId: {},
    resultsByAppId: {},
    criteria: [],
    rubricsByCriterionId: {},
    bucketsChecked: false,
    availableBuckets: [],
    // Filters & Pagination
    searchQuery: "",
    statusFilter: "all",
    docStatusFilter: "all",
    universityFilter: "all",
    sortOrder: "newest",
    currentPage: 1,
    pageSize: 8,
    // Active Drawer
    selectedAppId: null,
    activeTab: "personal",
    previewUrlsByDocId: {}
  };

  function esc(val) {
    if (typeof window.escapeHtml === "function") {
      return window.escapeHtml(val);
    }
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getClient() {
    if (typeof window.createSupabaseClient === "function") {
      return window.createSupabaseClient();
    }
    if (window.eduLabSupabase) {
      return window.eduLabSupabase;
    }
    throw new Error("Koneksi Supabase client belum tersedia.");
  }

  function formatDateId(dateValue) {
    if (!dateValue) return "Belum diisi";
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return esc(dateValue);
    return d.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  }

  function formatDateTimeId(dateValue) {
    if (!dateValue) return "Belum diisi";
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return esc(dateValue);
    return d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatCurrencyId(amount) {
    if (amount === null || amount === undefined || amount === "") {
      return null;
    }
    const num = Number(amount);
    if (!Number.isFinite(num)) return esc(amount);
    return "Rp " + num.toLocaleString("id-ID");
  }

  function formatDocTypeLabel(docType) {
    if (!docType) return "Dokumen Persyaratan";
    const key = String(docType).trim().toLowerCase();
    if (EXPECTED_DOC_LABELS[key]) return EXPECTED_DOC_LABELS[key];
    return String(docType)
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  }

  /* ---------------- Toast & Confirmation Modal ---------------- */

  function ensureOverlaysMounted() {
    if (!document.getElementById("srToastContainer")) {
      const toastWrap = document.createElement("div");
      toastWrap.id = "srToastContainer";
      toastWrap.className = "sr-toast-container";
      toastWrap.setAttribute("aria-live", "polite");
      document.body.appendChild(toastWrap);
    }

    if (!document.getElementById("srDrawerOverlay")) {
      const drawerOverlay = document.createElement("div");
      drawerOverlay.id = "srDrawerOverlay";
      drawerOverlay.className = "sr-drawer-overlay hidden";
      drawerOverlay.innerHTML = `
        <div class="sr-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="srDrawerHeading">
          <div id="srDrawerContent" style="display:flex;flex-direction:column;height:100%;"></div>
        </div>
      `;
      drawerOverlay.addEventListener("mousedown", function (e) {
        if (e.target === drawerOverlay) {
          closeReviewDrawer();
        }
      });
      document.body.appendChild(drawerOverlay);
    }

    if (!document.getElementById("srConfirmModalOverlay")) {
      const modalOverlay = document.createElement("div");
      modalOverlay.id = "srConfirmModalOverlay";
      modalOverlay.className = "sr-modal-overlay hidden";
      modalOverlay.innerHTML = `
        <div class="sr-modal-card" role="alertdialog" aria-modal="true" aria-labelledby="srConfirmTitle">
          <h3 id="srConfirmTitle">Konfirmasi Tindakan</h3>
          <p id="srConfirmMessage" style="font-size:13.8px;color:var(--text-secondary);line-height:1.6;"></p>
          <div class="sr-modal-actions">
            <button type="button" class="sr-btn" id="srConfirmCancelBtn">Batal</button>
            <button type="button" class="sr-btn sr-btn-primary" id="srConfirmApproveBtn">Ya, Lanjutkan</button>
          </div>
        </div>
      `;
      document.body.appendChild(modalOverlay);
    }
  }

  function showToast(message, type = "info") {
    ensureOverlaysMounted();
    const container = document.getElementById("srToastContainer");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = "sr-toast " + (type === "error" ? "error" : type === "success" ? "success" : "");
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(function () {
      toast.remove();
    }, 4200);
  }

  function showConfirmDialog(options) {
    ensureOverlaysMounted();
    const overlay = document.getElementById("srConfirmModalOverlay");
    const titleEl = document.getElementById("srConfirmTitle");
    const msgEl = document.getElementById("srConfirmMessage");
    const cancelBtn = document.getElementById("srConfirmCancelBtn");
    const approveBtn = document.getElementById("srConfirmApproveBtn");

    titleEl.textContent = options.title || "Konfirmasi Tindakan";
    msgEl.textContent = options.message || "Apakah Anda yakin ingin melanjutkan?";
    approveBtn.textContent = options.confirmText || "Ya, Konfirmasi";
    approveBtn.className = "sr-btn " + (options.danger ? "sr-btn-danger" : "sr-btn-primary");

    overlay.classList.remove("hidden");

    return new Promise(function (resolve) {
      function cleanup(result) {
        overlay.classList.add("hidden");
        cancelBtn.onclick = null;
        approveBtn.onclick = null;
        resolve(result);
      }

      cancelBtn.onclick = function () { cleanup(false); };
      approveBtn.onclick = function () { cleanup(true); };
    });
  }

  /* ---------------- Data Fetching from Supabase ---------------- */

  async function loadAllScholarshipReviewData() {
    const client = getClient();
    state.loading = true;
    state.error = null;
    renderMainView();

    try {
      const [
        programsRes,
        appsRes,
        detailsRes,
        docsRes,
        criteriaRes,
        rubricsRes,
        scoresRes,
        resultsRes
      ] = await Promise.all([
        client.from("scholarship_programs").select("*").order("created_at", { ascending: false }),
        client.from("applications").select("*").order("created_at", { ascending: false }),
        client.from("applicant_details").select("*"),
        client.from("application_documents").select("*").order("uploaded_at", { ascending: false }),
        client.from("selection_criteria").select("*").order("weight", { ascending: false }),
        client.from("scoring_rubrics").select("*").order("created_at", { ascending: true }),
        client.from("application_scores").select("*"),
        client.from("selection_results").select("*")
      ]);

      // Check if critical application queries were denied by RLS or errored
      if (appsRes.error) {
        throw new Error("Gagal membaca tabel applications: " + appsRes.error.message);
      }

      state.programs = Array.isArray(programsRes.data) ? programsRes.data : [];
      state.activeProgram = state.programs[0] || null;
      state.applications = Array.isArray(appsRes.data) ? appsRes.data : [];

      state.detailsByAppId = {};
      (Array.isArray(detailsRes.data) ? detailsRes.data : []).forEach(function (row) {
        if (row && row.application_id) {
          state.detailsByAppId[row.application_id] = row;
        }
      });

      state.docsByAppId = {};
      (Array.isArray(docsRes.data) ? docsRes.data : []).forEach(function (doc) {
        if (doc && doc.application_id) {
          if (!state.docsByAppId[doc.application_id]) {
            state.docsByAppId[doc.application_id] = [];
          }
          state.docsByAppId[doc.application_id].push(doc);
        }
      });

      state.criteria = Array.isArray(criteriaRes.data) ? criteriaRes.data : [];

      state.rubricsByCriterionId = {};
      (Array.isArray(rubricsRes.data) ? rubricsRes.data : []).forEach(function (rubric) {
        if (rubric && rubric.criterion_id) {
          if (!state.rubricsByCriterionId[rubric.criterion_id]) {
            state.rubricsByCriterionId[rubric.criterion_id] = [];
          }
          state.rubricsByCriterionId[rubric.criterion_id].push(rubric);
        }
      });

      state.scoresByAppId = {};
      (Array.isArray(scoresRes.data) ? scoresRes.data : []).forEach(function (scoreRow) {
        if (scoreRow && scoreRow.application_id) {
          if (!state.scoresByAppId[scoreRow.application_id]) {
            state.scoresByAppId[scoreRow.application_id] = {};
          }
          state.scoresByAppId[scoreRow.application_id][scoreRow.criterion_id] = scoreRow;
        }
      });

      state.resultsByAppId = {};
      (Array.isArray(resultsRes.data) ? resultsRes.data : []).forEach(function (resRow) {
        if (resRow && resRow.application_id) {
          state.resultsByAppId[resRow.application_id] = resRow;
        }
      });

      state.loading = false;
      renderMainView();

      if (state.selectedAppId) {
        renderDrawerContent();
      }
    } catch (err) {
      console.error("[Scholarship Review] Load error:", err);
      state.loading = false;
      state.error = err.message || "Terjadi kesalahan saat memuat data dari Supabase.";
      renderMainView();
    }
  }

  /* ---------------- Helpers for Aggregations & Filtering ---------------- */

  function getDocAggregateStatus(appId) {
    const docs = state.docsByAppId[appId] || [];
    if (docs.length === 0) {
      return { code: "empty", label: "Belum Ada Dokumen", badgeClass: "status-draft", countText: "0 berkas" };
    }
    const total = docs.length;
    const approved = docs.filter(function (d) { return d.verification_status === "approved"; }).length;
    const rejected = docs.filter(function (d) { return d.verification_status === "rejected"; }).length;

    if (rejected > 0) {
      return {
        code: "rejected",
        label: "Ada Ditolak (" + rejected + "/" + total + ")",
        badgeClass: "doc-rejected",
        countText: approved + "/" + total + " disetujui"
      };
    }
    if (approved === total) {
      return {
        code: "approved",
        label: "Lengkap Disetujui (" + total + ")",
        badgeClass: "doc-approved",
        countText: total + " berkas"
      };
    }
    return {
      code: "pending",
      label: "Menunggu Verifikasi (" + approved + "/" + total + ")",
      badgeClass: "doc-pending",
      countText: total + " berkas"
    };
  }

  function getStatusCounts() {
    const counts = {
      all: state.applications.length,
      submitted: 0,
      under_review: 0,
      verified: 0,
      revision_required: 0,
      selected: 0,
      rejected: 0,
      draft: 0
    };

    state.applications.forEach(function (appRow) {
      const st = String(appRow.status || "draft").toLowerCase();
      if (Object.prototype.hasOwnProperty.call(counts, st)) {
        counts[st] += 1;
      }
    });

    return counts;
  }

  function getUniqueUniversities() {
    const set = new Set();
    Object.values(state.detailsByAppId).forEach(function (det) {
      if (det && det.institution_name && String(det.institution_name).trim()) {
        set.add(String(det.institution_name).trim());
      }
    });
    return Array.from(set).sort();
  }

  function getFilteredAndSortedApplications() {
    const q = state.searchQuery.trim().toLowerCase();

    const filtered = state.applications.filter(function (appRow) {
      const detail = state.detailsByAppId[appRow.id] || {};
      const docAgg = getDocAggregateStatus(appRow.id);
      const status = String(appRow.status || "draft").toLowerCase();

      if (state.statusFilter !== "all" && status !== state.statusFilter) {
        return false;
      }

      if (state.docStatusFilter !== "all" && docAgg.code !== state.docStatusFilter) {
        return false;
      }

      if (state.universityFilter !== "all") {
        const inst = String(detail.institution_name || "").trim();
        if (inst !== state.universityFilter) return false;
      }

      if (q) {
        const nameMatch = String(detail.full_name || "").toLowerCase().includes(q);
        const regMatch = String(appRow.registration_number || "").toLowerCase().includes(q);
        const instMatch = String(detail.institution_name || "").toLowerCase().includes(q);
        if (!nameMatch && !regMatch && !instMatch) return false;
      }

      return true;
    });

    filtered.sort(function (a, b) {
      const dateA = new Date(a.submitted_at || a.created_at || 0).getTime();
      const dateB = new Date(b.submitted_at || b.created_at || 0).getTime();
      return state.sortOrder === "oldest" ? dateA - dateB : dateB - dateA;
    });

    return filtered;
  }

  /* ---------------- Weighted Score Calculation ---------------- */

  function getCriteriaForApplication(appRow) {
    if (!appRow) return state.criteria;
    const byProgram = state.criteria.filter(function (c) {
      return !c.program_id || !appRow.program_id || c.program_id === appRow.program_id;
    });
    return byProgram.length > 0 ? byProgram : state.criteria;
  }

  /*
   * Weighted Total Formula Inspection:
   * - selection_criteria has: weight (e.g., 40, 30, 15, 15 summing to 100, or 0.40, 0.30, 0.15, 0.15 summing to 1)
   *   and max_score (e.g. 100).
   * - For each criterion i:
   *   normalizedRatio_i = score_i / max_score_i  (when max_score_i > 0)
   *   weightedContribution_i = normalizedRatio_i * weight_i
   * - If sum of weights == 100 (percentage weights: 40 + 30 + 15 + 15 = 100),
   *   then sum(weightedContribution_i) produces a final total score on a 0 - 100 scale.
   *   Notice that if max_score == 100 for every criterion, (score_i / 100) * weight_i === score_i * (weight_i / 100).
   */
  function calculateWeightedTotal(appRow, customDraftScores) {
    const criteriaList = getCriteriaForApplication(appRow);
    const savedScoresMap = state.scoresByAppId[appRow.id] || {};

    let totalWeight = 0;
    let weightedSum = 0;
    let evaluatedCount = 0;
    const breakdown = [];

    criteriaList.forEach(function (crit) {
      const weight = Number(crit.weight || 0);
      const maxScore = Number(crit.max_score || 100);
      totalWeight += weight;

      let rawScore = null;
      if (customDraftScores && Object.prototype.hasOwnProperty.call(customDraftScores, crit.id)) {
        rawScore = customDraftScores[crit.id];
      } else if (savedScoresMap[crit.id] && savedScoresMap[crit.id].score !== null && savedScoresMap[crit.id].score !== undefined) {
        rawScore = Number(savedScoresMap[crit.id].score);
      }

      const hasScore = rawScore !== null && rawScore !== "" && Number.isFinite(Number(rawScore));
      const numericScore = hasScore ? Number(rawScore) : 0;
      if (hasScore) evaluatedCount += 1;

      const contribution = maxScore > 0 ? (numericScore / maxScore) * weight : 0;
      weightedSum += contribution;

      breakdown.push({
        criterion_id: crit.id,
        criterion_name: crit.criterion_name,
        weight: weight,
        max_score: maxScore,
        raw_score: hasScore ? numericScore : null,
        weighted_score: contribution
      });
    });

    // If weights are stored as decimals (sum == 1), scale to 100 for display consistency
    const finalTotal = totalWeight > 0 && totalWeight <= 1.01 ? weightedSum * 100 : weightedSum;

    return {
      totalScore: Number(finalTotal.toFixed(2)),
      totalWeight: totalWeight,
      evaluatedCount: evaluatedCount,
      totalCriteria: criteriaList.length,
      isComplete: criteriaList.length > 0 && evaluatedCount === criteriaList.length,
      breakdown: breakdown
    };
  }

  /* ---------------- Main Page Rendering inside #app ---------------- */

  function renderMainView() {
    const appContainer = document.getElementById("app");
    if (!appContainer) return;

    // Security guard: Only admin can view Scholarship Review
    if (typeof currentUserRole !== "undefined" && currentUserRole !== "admin") {
      appContainer.innerHTML = `
        <section class="empty-state">
          <h2>Akses Dibatasi</h2>
          <p>Halaman Scholarship Review hanya dapat diakses oleh Administrator Beasiswa EduLab 2026.</p>
        </section>
      `;
      return;
    }

    ensureOverlaysMounted();

    const prog = state.activeProgram;
    const progName = prog ? esc(prog.name || prog.title || "Beasiswa EduLab 2026") : "Beasiswa EduLab 2026";
    const progStatus = prog && prog.status ? esc(prog.status) : "draft";
    const progQuota = prog && (prog.quota !== undefined && prog.quota !== null)
      ? esc(prog.quota) + " Penerima"
      : "Sesuai Ketetapan Panitia";

    const counts = getStatusCounts();
    const universities = getUniqueUniversities();
    const filteredApps = getFilteredAndSortedApplications();

    const totalPages = Math.max(1, Math.ceil(filteredApps.length / state.pageSize));
    if (state.currentPage > totalPages) state.currentPage = totalPages;
    const startIdx = (state.currentPage - 1) * state.pageSize;
    const pageItems = filteredApps.slice(startIdx, startIdx + state.pageSize);

    const summaryCardsConfig = [
      { key: "all", label: "Total Pendaftar", count: counts.all, dot: "#263B61" },
      { key: "submitted", label: "Menunggu Review", count: counts.submitted, dot: "#263B61" },
      { key: "under_review", label: "Sedang Diverifikasi", count: counts.under_review, dot: "#0E7090" },
      { key: "verified", label: "Terverifikasi", count: counts.verified, dot: "#7564B5" },
      { key: "revision_required", label: "Revisi Diperlukan", count: counts.revision_required, dot: "#B54708" },
      { key: "selected", label: "Diterima", count: counts.selected, dot: "#067647" },
      { key: "rejected", label: "Ditolak", count: counts.rejected, dot: "#B42318" }
    ];

    const summaryCardsHtml = summaryCardsConfig.map(function (card) {
      const activeClass = state.statusFilter === card.key ? "is-active" : "";
      return `
        <button type="button" class="sr-stat-card ${activeClass}" data-sr-status-card="${card.key}">
          <div class="sr-stat-top">
            <span class="sr-stat-label">${esc(card.label)}</span>
            <span class="sr-stat-dot" style="background:${card.dot}"></span>
          </div>
          <div class="sr-stat-value">${Number(card.count).toLocaleString("id-ID")}</div>
        </button>
      `;
    }).join("");

    let tableContentHtml = "";

    if (state.loading) {
      tableContentHtml = `
        <div class="sr-skeleton-wrap" aria-busy="true">
          <div class="sr-skeleton-line" style="width: 38%;"></div>
          <div class="sr-skeleton-line" style="width: 100%; height: 42px;"></div>
          <div class="sr-skeleton-line" style="width: 100%; height: 42px;"></div>
          <div class="sr-skeleton-line" style="width: 100%; height: 42px;"></div>
        </div>
      `;
    } else if (state.error) {
      tableContentHtml = `
        <div class="empty-state" style="border:none;box-shadow:none;">
          <h2>Gagal Memuat Data Pendaftar</h2>
          <p>${esc(state.error)}</p>
          <div style="margin-top:14px;">
            <button type="button" class="sr-btn sr-btn-primary" id="srRetryFetchBtn">Muat Ulang Data</button>
          </div>
        </div>
      `;
    } else if (state.applications.length === 0) {
      tableContentHtml = `
        <div class="empty-state" style="border:none;box-shadow:none;">
          <h2>Belum Ada Pengajuan Beasiswa</h2>
          <p>Tabel <code>applications</code> di database Supabase saat ini masih kosong (0 pendaftar). Ketika peserta mengirimkan pendaftaran, data mereka akan otomatis tampil di sini untuk diverifikasi dan dinilai.</p>
        </div>
      `;
    } else if (filteredApps.length === 0) {
      tableContentHtml = `
        <div class="empty-state" style="border:none;box-shadow:none;">
          <h2>Pendaftar Tidak Ditemukan</h2>
          <p>Tidak ada pengajuan yang cocok dengan kata kunci pencarian atau filter status yang dipilih.</p>
          <div style="margin-top:14px;">
            <button type="button" class="sr-btn" id="srResetFilterBtn">Reset Semua Filter</button>
          </div>
        </div>
      `;
    } else {
      const desktopRows = pageItems.map(function (appRow) {
        const det = state.detailsByAppId[appRow.id] || {};
        const stKey = String(appRow.status || "draft").toLowerCase();
        const stMeta = APPLICATION_STATUS_META[stKey] || APPLICATION_STATUS_META.draft;
        const docAgg = getDocAggregateStatus(appRow.id);

        const regNum = appRow.registration_number ? esc(appRow.registration_number) : "REG-" + esc(String(appRow.id).slice(0, 8).toUpperCase());
        const fullName = det.full_name ? esc(det.full_name) : "Belum diisi";
        const eduLevel = det.education_level ? esc(det.education_level) : "";
        const uni = det.institution_name ? esc(det.institution_name) : "Belum diisi";
        const major = det.major ? esc(det.major) : "Belum diisi";
        const gpa = det.grade_or_gpa !== null && det.grade_or_gpa !== undefined && det.grade_or_gpa !== ""
          ? esc(det.grade_or_gpa)
          : "Belum diisi";
        const subDate = formatDateId(appRow.submitted_at || appRow.created_at);

        return `
          <tr>
            <td><span class="sr-reg-num">${regNum}</span></td>
            <td>
              <span class="sr-applicant-name">${fullName}</span>
              ${eduLevel ? `<span class="sr-applicant-sub">Jenjang: ${eduLevel}</span>` : ""}
            </td>
            <td>${uni}</td>
            <td>${major}</td>
            <td><strong>${gpa}</strong></td>
            <td>${subDate}</td>
            <td><span class="sr-badge ${stMeta.badgeClass}">${esc(stMeta.label)}</span></td>
            <td><span class="sr-badge ${docAgg.badgeClass}">${esc(docAgg.label)}</span></td>
            <td>
              <button type="button" class="sr-btn sr-btn-primary" data-sr-open-app="${esc(appRow.id)}">
                Review Detail
              </button>
            </td>
          </tr>
        `;
      }).join("");

      const mobileCards = pageItems.map(function (appRow) {
        const det = state.detailsByAppId[appRow.id] || {};
        const stKey = String(appRow.status || "draft").toLowerCase();
        const stMeta = APPLICATION_STATUS_META[stKey] || APPLICATION_STATUS_META.draft;
        const docAgg = getDocAggregateStatus(appRow.id);

        const regNum = appRow.registration_number ? esc(appRow.registration_number) : "REG-" + esc(String(appRow.id).slice(0, 8).toUpperCase());
        const fullName = det.full_name ? esc(det.full_name) : "Belum diisi";
        const uni = det.institution_name ? esc(det.institution_name) : "Belum diisi";
        const major = det.major ? esc(det.major) : "Belum diisi";
        const gpa = det.grade_or_gpa !== null && det.grade_or_gpa !== undefined && det.grade_or_gpa !== ""
          ? esc(det.grade_or_gpa)
          : "Belum diisi";
        const subDate = formatDateId(appRow.submitted_at || appRow.created_at);

        return `
          <div class="sr-mobile-card">
            <div class="sr-mobile-card-top">
              <div>
                <span class="sr-reg-num">${regNum}</span>
                <strong class="sr-applicant-name">${fullName}</strong>
              </div>
              <span class="sr-badge ${stMeta.badgeClass}">${esc(stMeta.label)}</span>
            </div>
            <div class="sr-mobile-card-grid">
              <div><span>Universitas</span><strong>${uni}</strong></div>
              <div><span>Program Studi</span><strong>${major}</strong></div>
              <div><span>IPK / Nilai</span><strong>${gpa}</strong></div>
              <div><span>Tanggal Pengajuan</span><strong>${subDate}</strong></div>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <span class="sr-badge ${docAgg.badgeClass}">${esc(docAgg.label)}</span>
              <button type="button" class="sr-btn sr-btn-primary" data-sr-open-app="${esc(appRow.id)}">
                Review Detail
              </button>
            </div>
          </div>
        `;
      }).join("");

      tableContentHtml = `
        <div class="sr-table-scroll">
          <table class="sr-table">
            <thead>
              <tr>
                <th>Nomor Registrasi</th>
                <th>Nama Peserta</th>
                <th>Universitas</th>
                <th>Program Studi</th>
                <th>IPK/Nilai</th>
                <th>Tanggal Pengajuan</th>
                <th>Status Pengajuan</th>
                <th>Status Dokumen</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${desktopRows}
            </tbody>
          </table>
        </div>

        <div class="sr-mobile-list">
          ${mobileCards}
        </div>

        <div class="sr-pagination">
          <span>Menampilkan <strong>${startIdx + 1}–${Math.min(startIdx + state.pageSize, filteredApps.length)}</strong> dari <strong>${filteredApps.length}</strong> pengajuan</span>
          <div class="sr-page-controls">
            <button type="button" class="sr-btn" id="srPrevPageBtn" ${state.currentPage <= 1 ? "disabled" : ""}>&larr; Sebelumnya</button>
            <span style="padding: 0 8px; font-weight:600; color:var(--text-heading);">Halaman ${state.currentPage} / ${totalPages}</span>
            <button type="button" class="sr-btn" id="srNextPageBtn" ${state.currentPage >= totalPages ? "disabled" : ""}>Berikutnya &rarr;</button>
          </div>
        </div>
      `;
    }

    const uniOptionsHtml = universities.map(function (u) {
      const sel = state.universityFilter === u ? "selected" : "";
      return `<option value="${esc(u)}" ${sel}>${esc(u)}</option>`;
    }).join("");

    appContainer.innerHTML = `
      <div class="sch-stack">
        <section class="page-title">
          <p>PANEL EVALUASI &amp; VERIFIKASI ADMIN</p>
          <h1>Scholarship Review</h1>
          <span>Kelola, verifikasi, dan evaluasi pengajuan Beasiswa EduLab 2026.</span>
        </section>

        <section class="sr-program-banner" aria-label="Informasi Program Beasiswa">
          <div class="sr-program-meta">
            <div>Program: <strong>${progName}</strong></div>
            <div>Status Program: <span class="badge draft" style="text-transform:uppercase;">${progStatus}</span></div>
            <div>Kriteria Aktif: <strong>${state.criteria.length} Kriteria (${state.criteria.reduce((s, c) => s + Number(c.weight || 0), 0)}% Bobot)</strong></div>
            <div>Kuota: <strong>${progQuota}</strong></div>
          </div>
          <div class="sr-header-actions">
            <button type="button" class="sr-btn" id="srRefreshDataBtn" ${state.loading ? "disabled" : ""}>
              Muat Ulang Data
            </button>
          </div>
        </section>

        <section class="sr-summary-grid" aria-label="Ringkasan Status Pengajuan">
          ${summaryCardsHtml}
        </section>

        <section class="sr-toolbar-card" aria-label="Pencarian dan Filter Pendaftar">
          <div class="sr-toolbar-row">
            <div class="sr-search-box">
              <svg class="sr-search-icon" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input
                type="search"
                id="srSearchInput"
                value="${esc(state.searchQuery)}"
                placeholder="Cari nama peserta, nomor registrasi, atau universitas..."
              />
            </div>

            <select id="srStatusFilter" class="sr-filter-select" aria-label="Filter Status Pengajuan">
              <option value="all" ${state.statusFilter === "all" ? "selected" : ""}>Semua Status Pengajuan</option>
              <option value="draft" ${state.statusFilter === "draft" ? "selected" : ""}>Draft</option>
              <option value="submitted" ${state.statusFilter === "submitted" ? "selected" : ""}>Menunggu Review (Submitted)</option>
              <option value="under_review" ${state.statusFilter === "under_review" ? "selected" : ""}>Sedang Diverifikasi (Under Review)</option>
              <option value="revision_required" ${state.statusFilter === "revision_required" ? "selected" : ""}>Revisi Diperlukan</option>
              <option value="verified" ${state.statusFilter === "verified" ? "selected" : ""}>Terverifikasi (Verified)</option>
              <option value="selected" ${state.statusFilter === "selected" ? "selected" : ""}>Diterima (Selected)</option>
              <option value="rejected" ${state.statusFilter === "rejected" ? "selected" : ""}>Ditolak (Rejected)</option>
            </select>

            <select id="srDocStatusFilter" class="sr-filter-select" aria-label="Filter Status Dokumen">
              <option value="all" ${state.docStatusFilter === "all" ? "selected" : ""}>Semua Status Dokumen</option>
              <option value="pending" ${state.docStatusFilter === "pending" ? "selected" : ""}>Dokumen Pending</option>
              <option value="approved" ${state.docStatusFilter === "approved" ? "selected" : ""}>Dokumen Disetujui Lengkap</option>
              <option value="rejected" ${state.docStatusFilter === "rejected" ? "selected" : ""}>Ada Dokumen Ditolak</option>
              <option value="empty" ${state.docStatusFilter === "empty" ? "selected" : ""}>Belum Unggah Dokumen</option>
            </select>

            <select id="srUniFilter" class="sr-filter-select" aria-label="Filter Universitas">
              <option value="all" ${state.universityFilter === "all" ? "selected" : ""}>Semua Universitas</option>
              ${uniOptionsHtml}
            </select>

            <select id="srSortSelect" class="sr-filter-select" aria-label="Urutan Tanggal Pengajuan">
              <option value="newest" ${state.sortOrder === "newest" ? "selected" : ""}>Terbaru Diajukan</option>
              <option value="oldest" ${state.sortOrder === "oldest" ? "selected" : ""}>Terlama Diajukan</option>
            </select>
          </div>

          <div class="sr-toolbar-meta">
            <span>Total data di database: <strong>${state.applications.length}</strong> pendaftar • Hasil filter: <strong>${filteredApps.length}</strong> pendaftar</span>
            ${
              state.searchQuery || state.statusFilter !== "all" || state.docStatusFilter !== "all" || state.universityFilter !== "all"
                ? `<button type="button" class="sr-btn" id="srClearToolbarFilters" style="height:28px;font-size:11.5px;">Reset Filter</button>`
                : ""
            }
          </div>
        </section>

        <section class="sr-table-card" aria-label="Daftar Pendaftar Beasiswa">
          ${tableContentHtml}
        </section>
      </div>
    `;

    bindMainViewEvents();
  }

  function bindMainViewEvents() {
    const refreshBtn = document.getElementById("srRefreshDataBtn");
    if (refreshBtn) {
      refreshBtn.onclick = function () {
        loadAllScholarshipReviewData();
      };
    }

    const retryBtn = document.getElementById("srRetryFetchBtn");
    if (retryBtn) {
      retryBtn.onclick = function () {
        loadAllScholarshipReviewData();
      };
    }

    document.querySelectorAll("[data-sr-status-card]").forEach(function (btn) {
      btn.onclick = function () {
        state.statusFilter = btn.dataset.srStatusCard;
        state.currentPage = 1;
        renderMainView();
      };
    });

    const searchInput = document.getElementById("srSearchInput");
    if (searchInput) {
      searchInput.oninput = function () {
        state.searchQuery = searchInput.value;
        state.currentPage = 1;
        renderMainView();
        const refocused = document.getElementById("srSearchInput");
        if (refocused) {
          refocused.focus();
          refocused.setSelectionRange(refocused.value.length, refocused.value.length);
        }
      };
    }

    const statusSel = document.getElementById("srStatusFilter");
    if (statusSel) {
      statusSel.onchange = function () {
        state.statusFilter = statusSel.value;
        state.currentPage = 1;
        renderMainView();
      };
    }

    const docSel = document.getElementById("srDocStatusFilter");
    if (docSel) {
      docSel.onchange = function () {
        state.docStatusFilter = docSel.value;
        state.currentPage = 1;
        renderMainView();
      };
    }

    const uniSel = document.getElementById("srUniFilter");
    if (uniSel) {
      uniSel.onchange = function () {
        state.universityFilter = uniSel.value;
        state.currentPage = 1;
        renderMainView();
      };
    }

    const sortSel = document.getElementById("srSortSelect");
    if (sortSel) {
      sortSel.onchange = function () {
        state.sortOrder = sortSel.value;
        state.currentPage = 1;
        renderMainView();
      };
    }

    function resetAllFilters() {
      state.searchQuery = "";
      state.statusFilter = "all";
      state.docStatusFilter = "all";
      state.universityFilter = "all";
      state.sortOrder = "newest";
      state.currentPage = 1;
      renderMainView();
    }

    const resetBtn = document.getElementById("srResetFilterBtn");
    if (resetBtn) resetBtn.onclick = resetAllFilters;

    const clearToolbarBtn = document.getElementById("srClearToolbarFilters");
    if (clearToolbarBtn) clearToolbarBtn.onclick = resetAllFilters;

    const prevBtn = document.getElementById("srPrevPageBtn");
    if (prevBtn) {
      prevBtn.onclick = function () {
        if (state.currentPage > 1) {
          state.currentPage -= 1;
          renderMainView();
        }
      };
    }

    const nextBtn = document.getElementById("srNextPageBtn");
    if (nextBtn) {
      nextBtn.onclick = function () {
        state.currentPage += 1;
        renderMainView();
      };
    }

    document.querySelectorAll("[data-sr-open-app]").forEach(function (btn) {
      btn.onclick = function () {
        openReviewDrawer(btn.dataset.srOpenApp);
      };
    });
  }

  /* ---------------- Detail & Evaluation Drawer ---------------- */

  function openReviewDrawer(appId) {
    state.selectedAppId = appId;
    state.activeTab = "personal";
    ensureOverlaysMounted();
    const overlay = document.getElementById("srDrawerOverlay");
    if (overlay) {
      overlay.classList.remove("hidden");
    }
    renderDrawerContent();
  }

  function closeReviewDrawer() {
    state.selectedAppId = null;
    const overlay = document.getElementById("srDrawerOverlay");
    if (overlay) {
      overlay.classList.add("hidden");
    }
  }

  function renderKvField(label, value, isFull = false) {
    const hasVal = value !== null && value !== undefined && String(value).trim() !== "";
    return `
      <div class="sr-kv-item ${isFull ? "full" : ""}">
        <span class="sr-kv-label">${esc(label)}</span>
        <div class="sr-kv-value ${hasVal ? "" : "sr-kv-empty"}">
          ${hasVal ? esc(value) : "Belum diisi"}
        </div>
      </div>
    `;
  }

  function renderScoreRulesReference(scoreRules) {
    if (!scoreRules) return "";
    try {
      const parsed = typeof scoreRules === "string" ? JSON.parse(scoreRules) : scoreRules;
      if (Array.isArray(parsed)) {
        return `
          <div class="sr-rubric-rules">
            ${parsed.map(function (item) {
              if (typeof item === "object" && item !== null) {
                const label = item.label || item.range || item.condition || item.criteria || "";
                const val = item.score !== undefined ? item.score : (item.points !== undefined ? item.points : "");
                return `<span class="sr-rule-chip">${esc(label)}${val !== "" ? ": " + esc(val) + " poin" : ""}</span>`;
              }
              return `<span class="sr-rule-chip">${esc(item)}</span>`;
            }).join("")}
          </div>
        `;
      }
      if (typeof parsed === "object") {
        return `
          <div class="sr-rubric-rules">
            ${Object.entries(parsed).map(function ([k, v]) {
              const valText = typeof v === "object" ? JSON.stringify(v) : String(v);
              return `<span class="sr-rule-chip"><strong>${esc(k)}:</strong> ${esc(valText)}</span>`;
            }).join("")}
          </div>
        `;
      }
    } catch (e) {
      // Fallback string representation
    }
    return `<div class="sr-rubric-rules"><span class="sr-rule-chip">${esc(String(scoreRules))}</span></div>`;
  }

  function renderDrawerContent() {
    const contentEl = document.getElementById("srDrawerContent");
    if (!contentEl || !state.selectedAppId) return;

    const appRow = state.applications.find(function (a) { return String(a.id) === String(state.selectedAppId); });
    if (!appRow) {
      closeReviewDrawer();
      return;
    }

    const det = state.detailsByAppId[appRow.id] || {};
    const docs = state.docsByAppId[appRow.id] || [];
    const stKey = String(appRow.status || "draft").toLowerCase();
    const stMeta = APPLICATION_STATUS_META[stKey] || APPLICATION_STATUS_META.draft;
    const regNum = appRow.registration_number ? esc(appRow.registration_number) : "REG-" + esc(String(appRow.id).slice(0, 8).toUpperCase());
    const applicantName = det.full_name ? esc(det.full_name) : "Peserta Tanpa Nama";

    const allowedNextStatuses = ALLOWED_STATUS_TRANSITIONS[stKey] || [];
    const statusTransitionButtons = allowedNextStatuses.map(function (nextSt) {
      const meta = APPLICATION_STATUS_META[nextSt];
      if (!meta) return "";
      return `
        <button type="button" class="sr-btn" data-sr-change-status="${nextSt}">
          Set ${esc(meta.label)}
        </button>
      `;
    }).join("");

    const tabsConfig = [
      { id: "personal", label: "1. Informasi Pribadi" },
      { id: "academic", label: "2. Informasi Akademik" },
      { id: "economic", label: "3. Kondisi Ekonomi" },
      { id: "achievements", label: "4. Prestasi & Pengalaman" },
      { id: "essay", label: "5. Esai" },
      { id: "documents", label: "6. Dokumen (" + docs.length + ")" },
      { id: "scoring", label: "7. Penilaian & Keputusan" }
    ];

    const tabsHtml = tabsConfig.map(function (t) {
      const active = state.activeTab === t.id ? "is-active" : "";
      return `<button type="button" class="sr-tab-btn ${active}" data-sr-tab="${t.id}">${esc(t.label)}</button>`;
    }).join("");

    let tabBodyHtml = "";

    if (state.activeTab === "personal") {
      tabBodyHtml = `
        <div class="sr-info-section">
          <h3>Informasi Pribadi Peserta (applicant_details)</h3>
          <div class="sr-kv-grid">
            ${renderKvField("Nama Lengkap (full_name)", det.full_name)}
            ${renderKvField("NIK / National ID (national_id)", det.national_id)}
            ${renderKvField("Tanggal Lahir (birth_date)", det.birth_date ? formatDateId(det.birth_date) : null)}
            ${renderKvField("Jenis Kelamin (gender)", det.gender)}
            ${renderKvField("Nomor Telepon (phone)", det.phone)}
            ${renderKvField("ID Pengguna (user_id)", appRow.user_id)}
            ${renderKvField("Alamat Lengkap (address)", det.address, true)}
          </div>
        </div>

        <div class="sr-info-section">
          <h3>Metadata Pengajuan (applications)</h3>
          <div class="sr-kv-grid">
            ${renderKvField("Nomor Registrasi", appRow.registration_number)}
            ${renderKvField("Status Saat Ini", stMeta.label)}
            ${renderKvField("Waktu Diajukan (submitted_at)", appRow.submitted_at ? formatDateTimeId(appRow.submitted_at) : null)}
            ${renderKvField("Waktu Dibuat (created_at)", appRow.created_at ? formatDateTimeId(appRow.created_at) : null)}
          </div>
        </div>
      `;
    } else if (state.activeTab === "academic") {
      tabBodyHtml = `
        <div class="sr-info-section">
          <h3>Informasi Akademik (applicant_details)</h3>
          <div class="sr-kv-grid">
            ${renderKvField("Jenjang Pendidikan (education_level)", det.education_level)}
            ${renderKvField("Perguruan Tinggi / Institusi (institution_name)", det.institution_name)}
            ${renderKvField("Program Studi / Jurusan (major)", det.major)}
            ${renderKvField("IPK / Nilai Akademik (grade_or_gpa)", det.grade_or_gpa)}
            ${renderKvField("NIM / NPM", null)}
            ${renderKvField("Semester Saat Ini", null)}
          </div>
          <p class="wl-note" style="margin-top:16px;">
            Catatan Skema Database: Kolom <code>education_level</code>, <code>institution_name</code>, <code>major</code>, dan <code>grade_or_gpa</code> diambil langsung dari tabel <code>applicant_details</code>. Atribut tambahan seperti NIM/NPM dan Semester ditampilkan sebagai <em>Belum diisi</em> karena belum memiliki kolom khusus pada tabel <code>applicant_details</code> saat ini.
          </p>
        </div>
      `;
    } else if (state.activeTab === "economic") {
      tabBodyHtml = `
        <div class="sr-info-section">
          <h3>Kondisi Ekonomi Keluarga (applicant_details)</h3>
          <div class="sr-kv-grid">
            ${renderKvField("Penghasilan Rumah Tangga per Bulan (household_income)", formatCurrencyId(det.household_income))}
            ${renderKvField("Jumlah Anggota Keluarga (family_members_count)", det.family_members_count !== null && det.family_members_count !== undefined ? det.family_members_count + " Orang" : null)}
            ${renderKvField("Pekerjaan Orang Tua / Wali", null)}
          </div>
        </div>
      `;
    } else if (state.activeTab === "achievements") {
      const certDocs = docs.filter(function (d) {
        return String(d.document_type || "").toLowerCase().includes("sertifikat") ||
               String(d.document_type || "").toLowerCase().includes("certificate");
      });

      tabBodyHtml = `
        <div class="sr-info-section">
          <h3>Prestasi Akademik, Nonakademik &amp; Pengalaman</h3>
          <div class="sr-kv-grid">
            ${renderKvField("Riwayat Prestasi Akademik", null, true)}
            ${renderKvField("Riwayat Prestasi Nonakademik & Organisasi", null, true)}
          </div>
          <p class="wl-note" style="margin-top:16px;">
            Catatan Skema Database: Tabel <code>applicant_details</code> saat ini belum memiliki kolom khusus untuk teks riwayat prestasi akademik/nonakademik. Evaluasi prestasi dapat mengacu pada nilai IPK (<code>grade_or_gpa</code>) serta berkas <strong>Sertifikat Prestasi</strong> yang diunggah peserta (${certDocs.length} berkas ditemukan pada tab Dokumen).
          </p>
        </div>
      `;
    } else if (state.activeTab === "essay") {
      const hasEssay = det.motivation_essay && String(det.motivation_essay).trim() !== "";
      tabBodyHtml = `
        <div class="sr-info-section">
          <h3>Esai Motivasi Belajar (motivation_essay)</h3>
          ${
            hasEssay
              ? `<div class="sr-essay-box">${esc(det.motivation_essay)}</div>`
              : `<div class="sr-kv-value sr-kv-empty">Belum diisi</div>`
          }
        </div>
      `;
    } else if (state.activeTab === "documents") {
      if (docs.length === 0) {
        tabBodyHtml = `
          <div class="empty-state">
            <h2>Belum Ada Dokumen Diunggah</h2>
            <p>Peserta ini belum memiliki data dokumen pada tabel <code>application_documents</code>.</p>
          </div>
        `;
      } else {
        tabBodyHtml = docs.map(function (doc) {
          const vKey = String(doc.verification_status || "pending").toLowerCase();
          const vMeta = DOC_STATUS_META[vKey] || DOC_STATUS_META.pending;
          const previewUrl = state.previewUrlsByDocId[doc.id] || null;
          const isImage = /\.(jpg|jpeg|png|webp|gif)$/i.test(doc.file_name || doc.storage_path || "");

          return `
            <div class="sr-doc-card" data-sr-doc-card="${esc(doc.id)}">
              <div class="sr-doc-header">
                <div>
                  <div class="sr-doc-title">${esc(formatDocTypeLabel(doc.document_type))}</div>
                  <div class="sr-doc-meta">
                    Nama File: <strong>${esc(doc.file_name || "Belum diisi")}</strong> •
                    Path: <code>${esc(doc.storage_path || "-")}</code> •
                    Diunggah: ${formatDateTimeId(doc.uploaded_at)}
                  </div>
                </div>
                <span class="sr-badge ${vMeta.badgeClass}">${esc(vMeta.label)}</span>
              </div>

              <div class="sr-doc-controls">
                <button type="button" class="sr-btn" data-sr-doc-preview="${esc(doc.id)}">
                  Preview Dokumen
                </button>
                <button type="button" class="sr-btn" data-sr-doc-download="${esc(doc.id)}">
                  Download
                </button>
                <button type="button" class="sr-btn sr-btn-success" data-sr-doc-verify="${esc(doc.id)}" data-sr-verify-status="approved">
                  Approve
                </button>
                <button type="button" class="sr-btn sr-btn-danger" data-sr-doc-verify="${esc(doc.id)}" data-sr-verify-status="rejected">
                  Reject
                </button>
              </div>

              ${
                previewUrl
                  ? `
                    <div class="sr-preview-frame-wrap">
                      ${
                        isImage
                          ? `<img src="${esc(previewUrl)}" alt="${esc(doc.file_name || "Preview Dokumen")}" />`
                          : `<iframe src="${esc(previewUrl)}" title="Preview Dokumen"></iframe>`
                      }
                    </div>
                  `
                  : ""
              }

              <div class="sr-doc-note-row">
                <label for="srDocNote_${esc(doc.id)}">Catatan Verifikasi Admin (admin_note)</label>
                <div style="display:flex;gap:8px;">
                  <input
                    type="text"
                    id="srDocNote_${esc(doc.id)}"
                    class="sr-input"
                    value="${esc(doc.admin_note || "")}"
                    placeholder="Tulis catatan verifikasi atau alasan penolakan dokumen..."
                  />
                  <button type="button" class="sr-btn" data-sr-doc-save-note="${esc(doc.id)}">
                    Simpan Catatan
                  </button>
                </div>
              </div>
            </div>
          `;
        }).join("");
      }
    } else if (state.activeTab === "scoring") {
      tabBodyHtml = renderScoringAndDecisionTab(appRow, det);
    }

    contentEl.innerHTML = `
      <header class="sr-drawer-header">
        <div class="sr-drawer-title">
          <h2 id="srDrawerHeading">${applicantName}</h2>
          <div class="sr-drawer-subtitle">
            <span class="sr-reg-num">${regNum}</span>
            <span>•</span>
            <span>${esc(det.institution_name || "Universitas belum diisi")}</span>
            <span>•</span>
            <span>${esc(det.major || "Prodi belum diisi")}</span>
          </div>
        </div>
        <button type="button" class="sr-btn" id="srCloseDrawerBtn" aria-label="Tutup panel review">
          ✕ Tutup
        </button>
      </header>

      <div class="sr-status-bar">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span style="font-size:12.5px;font-weight:600;color:var(--text-muted);">Status Pengajuan:</span>
          <span class="sr-badge ${stMeta.badgeClass}">${esc(stMeta.label)}</span>
        </div>
        <div class="sr-status-actions">
          ${statusTransitionButtons}
        </div>
      </div>

      <nav class="sr-tabs" aria-label="Bagian Review Pengajuan">
        ${tabsHtml}
      </nav>

      <div class="sr-drawer-body">
        ${tabBodyHtml}
      </div>
    `;

    bindDrawerEvents(appRow);
  }

  function renderScoringAndDecisionTab(appRow, det) {
    const criteriaList = getCriteriaForApplication(appRow);
    const savedScores = state.scoresByAppId[appRow.id] || {};
    const calc = calculateWeightedTotal(appRow);
    const existingResult = state.resultsByAppId[appRow.id] || null;
    const applicantEduLevel = det.education_level ? String(det.education_level).trim().toLowerCase() : null;

    if (criteriaList.length === 0) {
      return `
        <div class="empty-state">
          <h2>Kriteria Penilaian Belum Tersedia</h2>
          <p>Tidak ditemukan data kriteria pada tabel <code>selection_criteria</code>.</p>
        </div>
      `;
    }

    const criteriaCardsHtml = criteriaList.map(function (crit) {
      const saved = savedScores[crit.id] || null;
      const currentScoreVal = saved && saved.score !== null && saved.score !== undefined ? saved.score : "";
      const currentNoteVal = saved && saved.evaluator_note ? saved.evaluator_note : "";
      const maxScore = Number(crit.max_score || 100);
      const weight = Number(crit.weight || 0);

      const allRubrics = state.rubricsByCriterionId[crit.id] || [];
      const matchingRubrics = allRubrics.filter(function (r) {
        if (!r.education_level || !applicantEduLevel) return true;
        return String(r.education_level).trim().toLowerCase() === applicantEduLevel;
      });
      const rubricsToDisplay = matchingRubrics.length > 0 ? matchingRubrics : allRubrics;

      const rubricsHtml = rubricsToDisplay.length > 0
        ? `
          <div class="sr-rubric-list">
            <span style="font-family:var(--font-heading);font-size:11.5px;font-weight:700;color:var(--text-muted);text-transform:uppercase;">
              Panduan Rubrik Penilaian (${rubricsToDisplay.length} Indikator)
            </span>
            ${rubricsToDisplay.map(function (rub) {
              return `
                <div class="sr-rubric-item">
                  <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                    <strong style="color:var(--text-heading);">${esc(rub.indicator_name || "Indikator")}</strong>
                    <span style="font-size:11.5px;color:var(--text-muted);">
                      ${rub.education_level ? `Jenjang: ${esc(rub.education_level)} • ` : ""}
                      Bobot Indikator: ${esc(rub.indicator_weight ?? "-")} • Maks: ${esc(rub.max_score ?? maxScore)}
                    </span>
                  </div>
                  ${rub.description ? `<p style="margin:3px 0 0;color:var(--text-secondary);font-size:12.5px;">${esc(rub.description)}</p>` : ""}
                  ${renderScoreRulesReference(rub.score_rules)}
                </div>
              `;
            }).join("")}
          </div>
        `
        : "";

      return `
        <div class="sr-criterion-card" data-sr-criterion-card="${esc(crit.id)}">
          <div class="sr-criterion-top">
            <div>
              <h4 style="font-size:16px;font-weight:700;color:var(--text-heading);margin-bottom:3px;">
                ${esc(crit.criterion_name)}
              </h4>
              <p style="font-size:13px;color:var(--text-secondary);margin:0;">
                ${esc(crit.description || "Evaluasi peserta berdasarkan kriteria dan indikator rubrik.")}
              </p>
            </div>
            <div class="sr-criterion-badges">
              <span class="wl-tag">Bobot: ${esc(weight)}%</span>
              <span class="wl-tag">Maks: ${esc(maxScore)}</span>
            </div>
          </div>

          ${rubricsHtml}

          <div class="sr-score-form-row">
            <div>
              <label for="srScoreInput_${esc(crit.id)}" style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">
                Skor (0 – ${esc(maxScore)})
              </label>
              <input
                type="number"
                id="srScoreInput_${esc(crit.id)}"
                class="sr-input"
                data-sr-score-input="${esc(crit.id)}"
                data-sr-max-score="${esc(maxScore)}"
                min="0"
                max="${esc(maxScore)}"
                step="0.01"
                value="${esc(currentScoreVal)}"
                placeholder="0 - ${esc(maxScore)}"
              />
            </div>

            <div>
              <label for="srScoreNote_${esc(crit.id)}" style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">
                Catatan Evaluator (evaluator_note)
              </label>
              <input
                type="text"
                id="srScoreNote_${esc(crit.id)}"
                class="sr-input"
                data-sr-score-note="${esc(crit.id)}"
                value="${esc(currentNoteVal)}"
                placeholder="Catatan penilaian untuk kriteria ini..."
              />
            </div>

            <div style="padding-top:21px;">
              <button type="button" class="sr-btn sr-btn-primary" data-sr-save-single-score="${esc(crit.id)}">
                Simpan Skor
              </button>
            </div>
          </div>

          ${
            saved && saved.evaluated_at
              ? `<div style="font-size:11.5px;color:var(--text-muted);">Terakhir dinilai: ${formatDateTimeId(saved.evaluated_at)}</div>`
              : ""
          }
        </div>
      `;
    }).join("");

    const breakdownRowsHtml = calc.breakdown.map(function (b) {
      return `
        <tr>
          <td><strong>${esc(b.criterion_name)}</strong></td>
          <td>${esc(b.weight)}%</td>
          <td>${b.raw_score !== null ? esc(b.raw_score) + " / " + esc(b.max_score) : "<span class='sr-kv-empty'>Belum dinilai</span>"}</td>
          <td><strong>${b.raw_score !== null ? b.weighted_score.toFixed(2) : "0.00"}</strong></td>
        </tr>
      `;
    }).join("");

    return `
      <div class="sr-score-summary-box">
        <div>
          <span class="sr-kv-label">Ringkasan Penilaian Berbobot</span>
          <div style="font-size:13.5px;color:var(--text-secondary);margin-top:3px;">
            Kriteria selesai dinilai: <strong>${calc.evaluatedCount} dari ${calc.totalCriteria}</strong> kriteria
            (Total Bobot: ${calc.totalWeight}%)
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:16px;">
          <div style="text-align:right;">
            <span class="sr-kv-label">Total Skor Akhir</span>
            <div class="sr-total-score-num" id="srLiveTotalScore">${calc.totalScore.toFixed(2)}</div>
          </div>
          <button type="button" class="sr-btn sr-btn-primary" id="srSaveAllScoresBtn">
            Simpan Semua Nilai
          </button>
        </div>
      </div>

      ${criteriaCardsHtml}

      <div class="sr-info-section">
        <h3>Rincian Perhitungan Nilai Berbobot</h3>
        <div class="sr-table-scroll">
          <table class="sr-table">
            <thead>
              <tr>
                <th>Kriteria Seleksi</th>
                <th>Bobot</th>
                <th>Skor Mentah</th>
                <th>Nilai Berbobot</th>
              </tr>
            </thead>
            <tbody>
              ${breakdownRowsHtml}
            </tbody>
          </table>
        </div>
      </div>

      <!-- FINAL SELECTION DECISION SECTION -->
      <div class="sr-info-section" style="border-color:var(--border-strong);">
        <h3>Keputusan Akhir Seleksi (selection_results)</h3>
        <p style="font-size:13.5px;color:var(--text-secondary);margin-bottom:14px;">
          Tetapkan keputusan akhir seleksi untuk peserta ini. Menyimpan &amp; mempublikasikan keputusan akan mencatat
          <code>total_score</code>, <code>decision</code>, <code>admin_note</code>, <code>decided_by</code>, serta
          <code>published_at</code> pada tabel <code>selection_results</code> dan memperbarui status pengajuan pada
          <code>applications.status</code>.
        </p>

        ${
          existingResult
            ? `
              <div class="wl-note" style="margin-bottom:14px;">
                <strong>Keputusan Tersimpan Saat Ini:</strong>
                Status Keputusan: <strong style="text-transform:uppercase;">${esc(existingResult.decision)}</strong> •
                Skor Tercatat: <strong>${esc(existingResult.total_score)}</strong> •
                Dipublikasikan: <strong>${existingResult.published_at ? formatDateTimeId(existingResult.published_at) : "Belum dipublikasikan"}</strong>
              </div>
            `
            : ""
        }

        <div class="sr-kv-grid">
          <div class="sr-kv-item">
            <label for="srDecisionSelect" class="sr-kv-label">Keputusan Seleksi (decision)</label>
            <select id="srDecisionSelect" class="sr-filter-select" style="width:100%;">
              <option value="">-- Pilih Keputusan Akhir --</option>
              <option value="selected" ${existingResult && existingResult.decision === "selected" ? "selected" : ""}>Selected (Diterima Beasiswa)</option>
              <option value="rejected" ${existingResult && existingResult.decision === "rejected" ? "selected" : ""}>Rejected (Tidak Diterima)</option>
            </select>
          </div>

          <div class="sr-kv-item">
            <span class="sr-kv-label">Total Skor yang Akan Dicatat</span>
            <div class="sr-kv-value" style="font-size:18px;font-weight:700;color:var(--link-accent);">
              ${calc.totalScore.toFixed(2)} / 100
            </div>
          </div>

          <div class="sr-kv-item full">
            <label for="srDecisionAdminNote" class="sr-kv-label">Catatan Keputusan Admin (admin_note)</label>
            <textarea
              id="srDecisionAdminNote"
              class="sr-textarea"
              placeholder="Tulis catatan pertimbangan keputusan seleksi..."
            >${esc(existingResult && existingResult.admin_note ? existingResult.admin_note : "")}</textarea>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;flex-wrap:wrap;">
          <button type="button" class="sr-btn sr-btn-primary" id="srPublishDecisionBtn">
            Konfirmasi &amp; Publikasikan Keputusan Seleksi
          </button>
        </div>
      </div>
    `;
  }

  /* ---------------- Drawer Actions & Database Mutations ---------------- */

  async function resolveSignedUrlForDocument(doc) {
    if (!doc || !doc.storage_path) {
      throw new Error("Path penyimpanan dokumen (storage_path) kosong.");
    }

    const rawPath = String(doc.storage_path).trim();
    if (/^https?:\/\//i.test(rawPath)) {
      return rawPath;
    }

    const client = getClient();

    // Discover available buckets dynamically if not yet checked
    if (!state.bucketsChecked) {
      try {
        const { data: bucketList } = await client.storage.listBuckets();
        if (Array.isArray(bucketList) && bucketList.length > 0) {
          state.availableBuckets = bucketList.map(function (b) { return b.id || b.name; });
        }
      } catch (e) {
        // listBuckets may be restricted for non-service role; fallback to path parsing
      }
      state.bucketsChecked = true;
    }

    const candidates = [];
    const cleanPath = rawPath.replace(/^\/+/, "");
    const parts = cleanPath.split("/");

    if (parts.length > 1) {
      candidates.push({
        bucket: parts[0],
        objectPath: parts.slice(1).join("/")
      });
    }

    state.availableBuckets.forEach(function (bName) {
      const prefix = bName + "/";
      const objPath = cleanPath.startsWith(prefix) ? cleanPath.slice(prefix.length) : cleanPath;
      candidates.push({ bucket: bName, objectPath: objPath });
    });

    ["application-documents", "application_documents", "documents", "scholarship-documents"].forEach(function (bName) {
      const prefix = bName + "/";
      const objPath = cleanPath.startsWith(prefix) ? cleanPath.slice(prefix.length) : cleanPath;
      candidates.push({ bucket: bName, objectPath: objPath });
    });

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      if (!cand.bucket || !cand.objectPath) continue;
      const { data, error } = await client.storage
        .from(cand.bucket)
        .createSignedUrl(cand.objectPath, 300);

      if (!error && data && data.signedUrl) {
        return data.signedUrl;
      }
    }

    throw new Error(
      "Gagal membuat Signed URL untuk '" +
      rawPath +
      "'. Pastikan bucket Supabase Storage dan policy SELECT untuk Admin sudah dikonfigurasi."
    );
  }

  async function handleUpdateDocumentVerification(docId, newStatus, buttonEl) {
    const appId = state.selectedAppId;
    const docs = state.docsByAppId[appId] || [];
    const doc = docs.find(function (d) { return String(d.id) === String(docId); });
    if (!doc) return;

    const noteInput = document.getElementById("srDocNote_" + docId);
    const adminNote = noteInput ? noteInput.value.trim() : (doc.admin_note || null);

    if (newStatus === "rejected" && !adminNote) {
      showToast("Harap isi catatan admin sebelum menolak dokumen agar peserta mengetahui alasan revisi.", "error");
      if (noteInput) noteInput.focus();
      return;
    }

    if (buttonEl) buttonEl.disabled = true;

    try {
      const client = getClient();
      const payload = {
        verification_status: newStatus,
        admin_note: adminNote || null
      };

      const { data, error } = await client
        .from("application_documents")
        .update(payload)
        .eq("id", doc.id)
        .select()
        .maybeSingle();

      if (error) throw error;

      doc.verification_status = (data && data.verification_status) || newStatus;
      doc.admin_note = (data && data.admin_note !== undefined) ? data.admin_note : payload.admin_note;

      // WF-03: Document Review Notification (triggered only after document verification status is updated in DB)
      if (
        (doc.verification_status === "approved" || doc.verification_status === "rejected") &&
        window.EduLabUsabilityEvaluation &&
        typeof window.EduLabUsabilityEvaluation.dispatchN8nWorkflowEvent === "function"
      ) {
        window.EduLabUsabilityEvaluation.dispatchN8nWorkflowEvent("WF-03", "document_verification_updated", {
          idempotency_key: `WF-03_doc_${doc.id}_${doc.verification_status}`,
          application_id: appId,
          document_id: doc.id,
          document_type: doc.document_type,
          verification_status: doc.verification_status,
          revision_hint: doc.verification_status === "rejected" ? (doc.admin_note || "Mohon periksa kembali dokumen Anda.") : null
        });
      }

      showToast("Status verifikasi dokumen berhasil diperbarui.", "success");
      renderMainView();
      renderDrawerContent();
    } catch (err) {
      console.error("[Scholarship Review] Document verification update failed:", err);
      showToast("Gagal memperbarui dokumen: " + (err.message || "Akses ditolak / error database."), "error");
    } finally {
      if (buttonEl) buttonEl.disabled = false;
    }
  }

  async function handleSaveSingleCriterionScore(appRow, criterionId, buttonEl) {
    const crit = state.criteria.find(function (c) { return String(c.id) === String(criterionId); });
    if (!crit) return false;

    const scoreInput = document.getElementById("srScoreInput_" + criterionId);
    const noteInput = document.getElementById("srScoreNote_" + criterionId);
    if (!scoreInput) return false;

    const rawVal = scoreInput.value.trim();
    if (rawVal === "") {
      showToast("Masukkan nilai skor untuk kriteria '" + crit.criterion_name + "'.", "error");
      scoreInput.focus();
      return false;
    }

    const numericScore = Number(rawVal);
    const maxScore = Number(crit.max_score || 100);

    if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > maxScore) {
      showToast(
        "Skor '" + crit.criterion_name + "' harus berada di antara 0 hingga " + maxScore + ".",
        "error"
      );
      scoreInput.focus();
      return false;
    }

    const evaluatorNote = noteInput ? noteInput.value.trim() : null;
    const adminUserId = (typeof currentUser !== "undefined" && currentUser && currentUser.id) ? currentUser.id : null;

    if (buttonEl) buttonEl.disabled = true;

    try {
      const client = getClient();
      const existingMap = state.scoresByAppId[appRow.id] || {};
      const existingRow = existingMap[crit.id] || null;

      const payload = {
        application_id: appRow.id,
        criterion_id: crit.id,
        score: numericScore,
        evaluator_note: evaluatorNote || null,
        evaluated_by: adminUserId,
        evaluated_at: new Date().toISOString()
      };

      let savedData = null;

      // Use UPSERT on (application_id, criterion_id), with safe fallback to update/insert by id
      const upsertRes = await client
        .from("application_scores")
        .upsert(payload, { onConflict: "application_id,criterion_id" })
        .select()
        .maybeSingle();

      if (upsertRes.error) {
        if (existingRow && existingRow.id) {
          const updRes = await client
            .from("application_scores")
            .update(payload)
            .eq("id", existingRow.id)
            .select()
            .maybeSingle();
          if (updRes.error) throw updRes.error;
          savedData = updRes.data;
        } else {
          const insRes = await client
            .from("application_scores")
            .insert(payload)
            .select()
            .maybeSingle();
          if (insRes.error) throw insRes.error;
          savedData = insRes.data;
        }
      } else {
        savedData = upsertRes.data;
      }

      if (!state.scoresByAppId[appRow.id]) {
        state.scoresByAppId[appRow.id] = {};
      }
      state.scoresByAppId[appRow.id][crit.id] = savedData || { ...existingRow, ...payload };

      return true;
    } catch (err) {
      console.error("[Scholarship Review] Score save error:", err);
      showToast("Gagal menyimpan skor '" + crit.criterion_name + "': " + (err.message || "Error database"), "error");
      return false;
    } finally {
      if (buttonEl) buttonEl.disabled = false;
    }
  }

  async function handleChangeApplicationStatus(appRow, nextStatus, buttonEl) {
    const meta = APPLICATION_STATUS_META[nextStatus];
    if (!meta) return;

    const confirmed = await showConfirmDialog({
      title: "Ubah Status Pengajuan",
      message: "Ubah status pengajuan peserta ini menjadi '" + meta.label + "' (" + nextStatus + ")?",
      confirmText: "Ya, Ubah Status"
    });

    if (!confirmed) return;
    if (buttonEl) buttonEl.disabled = true;

    try {
      const client = getClient();
      const { data, error } = await client
        .from("applications")
        .update({
          status: nextStatus,
          updated_at: new Date().toISOString()
        })
        .eq("id", appRow.id)
        .select()
        .maybeSingle();

      if (error) throw error;

      appRow.status = (data && data.status) || nextStatus;
      appRow.updated_at = (data && data.updated_at) || new Date().toISOString();

      showToast("Status pengajuan diperbarui menjadi " + meta.label + ".", "success");
      renderMainView();
      renderDrawerContent();
    } catch (err) {
      console.error("[Scholarship Review] Application status update error:", err);
      showToast("Gagal memperbarui status pengajuan: " + (err.message || "Error database"), "error");
    } finally {
      if (buttonEl) buttonEl.disabled = false;
    }
  }

  async function handlePublishFinalDecision(appRow, buttonEl) {
    const decisionSel = document.getElementById("srDecisionSelect");
    const noteEl = document.getElementById("srDecisionAdminNote");
    if (!decisionSel) return;

    const decision = decisionSel.value;
    if (decision !== "selected" && decision !== "rejected") {
      showToast("Pilih keputusan akhir seleksi (Selected atau Rejected) terlebih dahulu.", "error");
      decisionSel.focus();
      return;
    }

    const calc = calculateWeightedTotal(appRow);
    const adminNote = noteEl ? noteEl.value.trim() : null;
    const decisionLabel = decision === "selected" ? "SELECTED (Diterima)" : "REJECTED (Ditolak)";

    const confirmed = await showConfirmDialog({
      title: "Konfirmasi & Publikasi Keputusan Seleksi",
      message:
        "Anda akan menetapkan keputusan akhir " +
        decisionLabel +
        " dengan Total Skor " +
        calc.totalScore.toFixed(2) +
        " dan mempublikasikan hasilnya kepada peserta. Tindakan ini juga akan mengubah status pengajuan menjadi '" +
        decision +
        "'. Lanjutkan?",
      confirmText: "Ya, Simpan & Publikasikan",
      danger: decision === "rejected"
    });

    if (!confirmed) return;
    if (buttonEl) buttonEl.disabled = true;

    try {
      const client = getClient();
      const adminUserId = (typeof currentUser !== "undefined" && currentUser && currentUser.id) ? currentUser.id : null;
      const nowIso = new Date().toISOString();
      const existingResult = state.resultsByAppId[appRow.id] || null;

      const resultPayload = {
        application_id: appRow.id,
        total_score: calc.totalScore,
        decision: decision,
        admin_note: adminNote || null,
        published_at: nowIso,
        decided_by: adminUserId
      };

      let savedResult = null;
      const upsertRes = await client
        .from("selection_results")
        .upsert(resultPayload, { onConflict: "application_id" })
        .select()
        .maybeSingle();

      if (upsertRes.error) {
        if (existingResult && existingResult.id) {
          const updRes = await client
            .from("selection_results")
            .update(resultPayload)
            .eq("id", existingResult.id)
            .select()
            .maybeSingle();
          if (updRes.error) throw updRes.error;
          savedResult = updRes.data;
        } else {
          const insRes = await client
            .from("selection_results")
            .insert(resultPayload)
            .select()
            .maybeSingle();
          if (insRes.error) throw insRes.error;
          savedResult = insRes.data;
        }
      } else {
        savedResult = upsertRes.data;
      }

      // Synchronize applications.status with the final decision
      const appUpdateRes = await client
        .from("applications")
        .update({
          status: decision,
          updated_at: nowIso
        })
        .eq("id", appRow.id)
        .select()
        .maybeSingle();

      if (appUpdateRes.error) {
        throw new Error(
          "Keputusan tersimpan di selection_results, namun gagal memperbarui applications.status: " +
          appUpdateRes.error.message
        );
      }

      state.resultsByAppId[appRow.id] = savedResult || { ...existingResult, ...resultPayload };
      appRow.status = (appUpdateRes.data && appUpdateRes.data.status) || decision;
      appRow.updated_at = nowIso;

      // WF-04: Selection Announcement (only triggered when published_at is verified non-null; never sends admin_note or total_score)
      const verifiedPublishedAt = (savedResult && savedResult.published_at) || nowIso;
      if (
        verifiedPublishedAt &&
        window.EduLabUsabilityEvaluation &&
        typeof window.EduLabUsabilityEvaluation.dispatchN8nWorkflowEvent === "function"
      ) {
        window.EduLabUsabilityEvaluation.dispatchN8nWorkflowEvent("WF-04", "selection_result_published", {
          idempotency_key: `WF-04_pub_${appRow.id}_${decision}`,
          application_id: appRow.id,
          registration_number: appRow.registration_number,
          decision: decision,
          published_at: verifiedPublishedAt
        });
      }

      showToast("Keputusan seleksi berhasil disimpan dan dipublikasikan.", "success");
      renderMainView();
      renderDrawerContent();
    } catch (err) {
      console.error("[Scholarship Review] Publish decision error:", err);
      showToast("Gagal mempublikasikan keputusan: " + (err.message || "Error database"), "error");
    } finally {
      if (buttonEl) buttonEl.disabled = false;
    }
  }

  function bindDrawerEvents(appRow) {
    const closeBtn = document.getElementById("srCloseDrawerBtn");
    if (closeBtn) {
      closeBtn.onclick = closeReviewDrawer;
    }

    document.querySelectorAll("[data-sr-tab]").forEach(function (tabBtn) {
      tabBtn.onclick = function () {
        state.activeTab = tabBtn.dataset.srTab;
        renderDrawerContent();
      };
    });

    document.querySelectorAll("[data-sr-change-status]").forEach(function (btn) {
      btn.onclick = function () {
        handleChangeApplicationStatus(appRow, btn.dataset.srChangeStatus, btn);
      };
    });

    // Document verification handlers
    document.querySelectorAll("[data-sr-doc-verify]").forEach(function (btn) {
      btn.onclick = function () {
        const docId = btn.dataset.srDocVerify;
        const status = btn.dataset.srVerifyStatus;
        handleUpdateDocumentVerification(docId, status, btn);
      };
    });

    document.querySelectorAll("[data-sr-doc-save-note]").forEach(function (btn) {
      btn.onclick = function () {
        const docId = btn.dataset.srDocSaveNote;
        const docs = state.docsByAppId[appRow.id] || [];
        const doc = docs.find(function (d) { return String(d.id) === String(docId); });
        if (!doc) return;
        handleUpdateDocumentVerification(docId, doc.verification_status || "pending", btn);
      };
    });

    document.querySelectorAll("[data-sr-doc-preview]").forEach(function (btn) {
      btn.onclick = async function () {
        const docId = btn.dataset.srDocPreview;
        const docs = state.docsByAppId[appRow.id] || [];
        const doc = docs.find(function (d) { return String(d.id) === String(docId); });
        if (!doc) return;

        if (state.previewUrlsByDocId[docId]) {
          delete state.previewUrlsByDocId[docId];
          renderDrawerContent();
          return;
        }

        btn.disabled = true;
        try {
          const signedUrl = await resolveSignedUrlForDocument(doc);
          state.previewUrlsByDocId[docId] = signedUrl;
          renderDrawerContent();
        } catch (err) {
          showToast(err.message, "error");
        } finally {
          btn.disabled = false;
        }
      };
    });

    document.querySelectorAll("[data-sr-doc-download]").forEach(function (btn) {
      btn.onclick = async function () {
        const docId = btn.dataset.srDocDownload;
        const docs = state.docsByAppId[appRow.id] || [];
        const doc = docs.find(function (d) { return String(d.id) === String(docId); });
        if (!doc) return;

        btn.disabled = true;
        try {
          const signedUrl = await resolveSignedUrlForDocument(doc);
          window.open(signedUrl, "_blank", "noopener,noreferrer");
        } catch (err) {
          showToast(err.message, "error");
        } finally {
          btn.disabled = false;
        }
      };
    });

    // Live score calculation preview
    document.querySelectorAll("[data-sr-score-input]").forEach(function (input) {
      input.oninput = function () {
        const draftScores = {};
        document.querySelectorAll("[data-sr-score-input]").forEach(function (el) {
          if (el.value.trim() !== "") {
            draftScores[el.dataset.srScoreInput] = Number(el.value);
          }
        });
        const liveCalc = calculateWeightedTotal(appRow, draftScores);
        const liveEl = document.getElementById("srLiveTotalScore");
        if (liveEl) {
          liveEl.textContent = liveCalc.totalScore.toFixed(2);
        }
      };
    });

    document.querySelectorAll("[data-sr-save-single-score]").forEach(function (btn) {
      btn.onclick = async function () {
        const ok = await handleSaveSingleCriterionScore(appRow, btn.dataset.srSaveSingleScore, btn);
        if (ok) {
          showToast("Nilai kriteria berhasil disimpan.", "success");
          renderDrawerContent();
        }
      };
    });

    const saveAllBtn = document.getElementById("srSaveAllScoresBtn");
    if (saveAllBtn) {
      saveAllBtn.onclick = async function () {
        const criteriaList = getCriteriaForApplication(appRow);
        saveAllBtn.disabled = true;
        let savedCount = 0;

        for (let i = 0; i < criteriaList.length; i++) {
          const crit = criteriaList[i];
          const inputEl = document.getElementById("srScoreInput_" + crit.id);
          if (inputEl && inputEl.value.trim() !== "") {
            const ok = await handleSaveSingleCriterionScore(appRow, crit.id, null);
            if (ok) savedCount += 1;
          }
        }

        saveAllBtn.disabled = false;
        if (savedCount > 0) {
          showToast(savedCount + " nilai kriteria berhasil disimpan ke database.", "success");
          renderDrawerContent();
        } else {
          showToast("Tidak ada input skor yang diisi untuk disimpan.", "error");
        }
      };
    }

    const publishBtn = document.getElementById("srPublishDecisionBtn");
    if (publishBtn) {
      publishBtn.onclick = function () {
        handlePublishFinalDecision(appRow, publishBtn);
      };
    }
  }

  // Close drawer on Escape key if open
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      const modalOverlay = document.getElementById("srConfirmModalOverlay");
      if (modalOverlay && !modalOverlay.classList.contains("hidden")) {
        return;
      }
      if (state.selectedAppId) {
        closeReviewDrawer();
      }
    }
  });

  // Expose public interface for main.js navigation
  window.EduLabScholarshipReview = {
    render: function () {
      loadAllScholarshipReviewData();
    }
  };
})();
