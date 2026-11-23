/* =========================================================
   EDULAB PARTICIPANT SCHOLARSHIP RESULTS — js/participant-results.js
   Strict Security & Data Privacy Implementation:
   - Authenticates current user directly via supabase.auth.getUser()
   - Queries ONLY applications owned by auth.uid() (.eq("user_id", authUser.id))
   - Queries selection_results scoped strictly to owned application_ids
     AND published_at IS NOT NULL (.in("application_id", ownedAppIds).not("published_at", "is", null))
   - Selects ONLY safe columns: application_id, decision, published_at, created_at
   - NEVER queries or displays admin_note, total_score, NIK, address, household_income, or documents
========================================================= */

(function () {
  "use strict";

  const state = {
    loading: false,
    error: null,
    applications: [],
    resultsByAppId: {},
    programsById: {},
    defaultProgramName: "Beasiswa EduLab 2026"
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

  function formatAnnouncementDate(dateValue) {
    if (!dateValue) return "Belum Diumumkan";
    const d = new Date(dateValue);
    if (Number.isNaN(d.getTime())) return esc(dateValue);
    return d.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "long",
      year: "numeric"
    });
  }

  function resolveProgramName(programRow) {
    if (!programRow || typeof programRow !== "object") {
      return state.defaultProgramName;
    }
    return (
      programRow.name ||
      programRow.program_name ||
      programRow.title ||
      state.defaultProgramName
    );
  }

  async function fetchParticipantResults() {
    state.loading = true;
    state.error = null;
    renderView();

    try {
      const client = getClient();

      // 1. Always verify authenticated user directly from Supabase Auth token
      const { data: authData, error: authError } = await client.auth.getUser();
      if (authError || !authData || !authData.user || !authData.user.id) {
        throw new Error("Sesi autentikasi tidak valid. Silakan login kembali.");
      }

      const verifiedUserId = authData.user.id;

      // 2. Fetch ONLY applications owned by verifiedUserId (select safe columns only)
      const { data: ownedApps, error: appsError } = await client
        .from("applications")
        .select("id, user_id, program_id, registration_number, status, submitted_at, created_at")
        .eq("user_id", verifiedUserId)
        .order("created_at", { ascending: false });

      if (appsError) {
        throw new Error("Gagal memuat data pengajuan Anda: " + appsError.message);
      }

      // Defensive ownership verification
      const safeApps = (Array.isArray(ownedApps) ? ownedApps : []).filter(function (row) {
        return row && String(row.user_id) === String(verifiedUserId);
      });

      state.applications = safeApps;
      state.resultsByAppId = {};
      state.programsById = {};

      if (safeApps.length === 0) {
        state.loading = false;
        renderView();
        return;
      }

      const ownedAppIds = safeApps.map(function (a) { return a.id; }).filter(Boolean);
      const programIds = Array.from(
        new Set(safeApps.map(function (a) { return a.program_id; }).filter(Boolean))
      );

      // 3. Query selection_results scoped strictly to ownedAppIds AND published_at IS NOT NULL
      //    Explicitly exclude admin_note and total_score from SELECT projection
      const resultsPromise = client
        .from("selection_results")
        .select("application_id, decision, published_at, created_at")
        .in("application_id", ownedAppIds)
        .not("published_at", "is", null);

      // 4. Query scholarship_programs metadata
      const programsPromise = programIds.length > 0
        ? client.from("scholarship_programs").select("*").in("id", programIds)
        : client.from("scholarship_programs").select("*").limit(5);

      const [resultsRes, programsRes] = await Promise.all([resultsPromise, programsPromise]);

      if (resultsRes.error) {
        throw new Error("Gagal memuat hasil seleksi: " + resultsRes.error.message);
      }

      const ownedIdSet = new Set(ownedAppIds.map(String));
      (Array.isArray(resultsRes.data) ? resultsRes.data : []).forEach(function (resRow) {
        // Double check ownership & publication timestamp
        if (
          resRow &&
          resRow.application_id &&
          ownedIdSet.has(String(resRow.application_id)) &&
          resRow.published_at !== null &&
          resRow.published_at !== undefined &&
          String(resRow.published_at).trim() !== ""
        ) {
          state.resultsByAppId[resRow.application_id] = resRow;
        }
      });

      if (Array.isArray(programsRes.data)) {
        programsRes.data.forEach(function (prog) {
          if (prog && prog.id) {
            state.programsById[prog.id] = prog;
          }
        });
        if (programsRes.data[0]) {
          state.defaultProgramName = resolveProgramName(programsRes.data[0]);
        }
      }

      state.loading = false;
      renderView();
    } catch (err) {
      console.error("[Participant Results] Error:", err);
      state.loading = false;
      state.error = err.message || "Terjadi kesalahan saat memeriksa hasil seleksi.";
      renderView();
    }
  }

  function renderSingleApplicationResultCard(appRow) {
    const progRow = appRow.program_id ? state.programsById[appRow.program_id] : null;
    const programName = esc(resolveProgramName(progRow));
    const regNumber = appRow.registration_number
      ? esc(appRow.registration_number)
      : "REG-" + esc(String(appRow.id).slice(0, 8).toUpperCase());

    const publishedResult = state.resultsByAppId[appRow.id] || null;
    const isPublished = Boolean(
      publishedResult &&
      publishedResult.published_at !== null &&
      publishedResult.published_at !== undefined &&
      String(publishedResult.published_at).trim() !== ""
    );

    const decision = isPublished
      ? String(publishedResult.decision || "").trim().toLowerCase()
      : null;

    // CONDITION B: SELECTED (decision === 'selected' && published_at IS NOT NULL)
    if (isPublished && decision === "selected") {
      const announcementDate = formatAnnouncementDate(publishedResult.published_at);

      return `
        <article class="pr-result-card state-selected" aria-label="Hasil Seleksi ${regNumber}">
          <div class="pr-result-top">
            <div>
              <h2 class="pr-program-title">${programName}</h2>
              <div class="pr-reg-sub">Nomor Registrasi: <span class="sr-reg-num">${regNumber}</span></div>
            </div>
            <span class="sr-badge status-selected">Diterima (Selected)</span>
          </div>

          <div class="pr-message-banner banner-selected">
            <div class="pr-icon-box" aria-hidden="true">✓</div>
            <div class="pr-message-body">
              <h3>Selamat! Anda Dinyatakan Diterima sebagai Penerima ${programName}</h3>
              <p>
                Berdasarkan hasil verifikasi berkas dan evaluasi komprehensif oleh tim penyeleksi,
                pengajuan beasiswa Anda dengan nomor registrasi <strong>${regNumber}</strong> telah
                dinyatakan <strong>Lulus Seleksi / Diterima</strong>. Terima kasih atas dedikasi
                dan komitmen akademik Anda. Informasi tahapan administrasi penerima beasiswa selanjutnya
                akan disampaikan melalui saluran komunikasi resmi EduLab.
              </p>
            </div>
          </div>

          <div class="pr-meta-grid">
            <div class="pr-meta-item">
              <span class="pr-meta-label">Nama Program Beasiswa</span>
              <span class="pr-meta-val">${programName}</span>
            </div>
            <div class="pr-meta-item">
              <span class="pr-meta-label">Nomor Registrasi</span>
              <span class="pr-meta-val sr-reg-num">${regNumber}</span>
            </div>
            <div class="pr-meta-item">
              <span class="pr-meta-label">Tanggal Pengumuman</span>
              <span class="pr-meta-val">${esc(announcementDate)}</span>
            </div>
            <div class="pr-meta-item">
              <span class="pr-meta-label">Status Keputusan</span>
              <span class="pr-meta-val" style="color:var(--status-success-text);">Diterima (Selected)</span>
            </div>
          </div>
        </article>
      `;
    }

    // CONDITION C: REJECTED (decision === 'rejected' && published_at IS NOT NULL)
    if (isPublished && decision === "rejected") {
      const announcementDate = formatAnnouncementDate(publishedResult.published_at);

      return `
        <article class="pr-result-card state-rejected" aria-label="Hasil Seleksi ${regNumber}">
          <div class="pr-result-top">
            <div>
              <h2 class="pr-program-title">${programName}</h2>
              <div class="pr-reg-sub">Nomor Registrasi: <span class="sr-reg-num">${regNumber}</span></div>
            </div>
            <span class="sr-badge status-rejected">Belum Diterima</span>
          </div>

          <div class="pr-message-banner banner-rejected">
            <div class="pr-icon-box" aria-hidden="true">i</div>
            <div class="pr-message-body">
              <h3>Terima Kasih atas Partisipasi Anda pada Seleksi ${programName}</h3>
              <p>
                Kami mengapresiasi waktu, usaha, dan kelengkapan pengajuan yang telah Anda kirimkan
                dengan nomor registrasi <strong>${regNumber}</strong>. Setelah melalui proses seleksi
                yang ketat dan keterbatasan kuota penerima pada periode ini, kami menyampaikan bahwa
                pengajuan Anda <strong>belum dapat dinyatakan diterima</strong> pada ${programName}.
                Kami mendoakan keberhasilan studi Anda dan mengundang Anda untuk mengikuti kesempatan
                program EduLab pada periode mendatang.
              </p>
            </div>
          </div>

          <div class="pr-meta-grid">
            <div class="pr-meta-item">
              <span class="pr-meta-label">Nama Program Beasiswa</span>
              <span class="pr-meta-val">${programName}</span>
            </div>
            <div class="pr-meta-item">
              <span class="pr-meta-label">Nomor Registrasi</span>
              <span class="pr-meta-val sr-reg-num">${regNumber}</span>
            </div>
            <div class="pr-meta-item">
              <span class="pr-meta-label">Tanggal Pengumuman</span>
              <span class="pr-meta-val">${esc(announcementDate)}</span>
            </div>
            <div class="pr-meta-item">
              <span class="pr-meta-label">Status Keputusan</span>
              <span class="pr-meta-val">Belum Diterima (Rejected)</span>
            </div>
          </div>
        </article>
      `;
    }

    // CONDITION A: BELUM DIUMUMKAN (no selection_results row OR published_at IS NULL)
    return `
      <article class="pr-result-card state-pending" aria-label="Status Seleksi ${regNumber}">
        <div class="pr-result-top">
          <div>
            <h2 class="pr-program-title">${programName}</h2>
            <div class="pr-reg-sub">Nomor Registrasi: <span class="sr-reg-num">${regNumber}</span></div>
          </div>
          <span class="sr-badge status-submitted">Menunggu Hasil Seleksi</span>
        </div>

        <div class="pr-message-banner banner-pending">
          <div class="pr-icon-box" aria-hidden="true">⏳</div>
          <div class="pr-message-body">
            <h3>Menunggu Hasil Seleksi</h3>
            <p>
              Pengajuan beasiswa Anda sedang dalam proses seleksi. Silakan periksa kembali setelah hasil diumumkan.
            </p>
          </div>
        </div>

        <div class="pr-meta-grid">
          <div class="pr-meta-item">
            <span class="pr-meta-label">Nama Program Beasiswa</span>
            <span class="pr-meta-val">${programName}</span>
          </div>
          <div class="pr-meta-item">
            <span class="pr-meta-label">Nomor Registrasi</span>
            <span class="pr-meta-val sr-reg-num">${regNumber}</span>
          </div>
          <div class="pr-meta-item">
            <span class="pr-meta-label">Tanggal Pengumuman</span>
            <span class="pr-meta-val">Belum Diumumkan</span>
          </div>
          <div class="pr-meta-item">
            <span class="pr-meta-label">Status Keputusan</span>
            <span class="pr-meta-val">Menunggu Hasil Seleksi</span>
          </div>
        </div>
      </article>
    `;
  }

  function renderView() {
    const appContainer = document.getElementById("app");
    if (!appContainer) return;

    let bodyHtml = "";

    if (state.loading) {
      bodyHtml = `
        <section class="sr-table-card">
          <div class="sr-skeleton-wrap" aria-busy="true">
            <div class="sr-skeleton-line" style="width: 35%; height: 22px;"></div>
            <div class="sr-skeleton-line" style="width: 100%; height: 86px;"></div>
            <div class="sr-skeleton-line" style="width: 100%; height: 54px;"></div>
          </div>
        </section>
      `;
    } else if (state.error) {
      bodyHtml = `
        <section class="empty-state">
          <h2>Gagal Memuat Hasil Seleksi</h2>
          <p>${esc(state.error)}</p>
          <div style="margin-top:16px;">
            <button type="button" class="sr-btn sr-btn-primary" id="prRetryBtn">
              Coba Lagi
            </button>
          </div>
        </section>
      `;
    } else if (state.applications.length === 0) {
      bodyHtml = `
        <section class="empty-state">
          <h2>Anda belum memiliki pengajuan beasiswa.</h2>
          <p>Silakan lengkapi dan kirimkan formulir pendaftaran Anda terlebih dahulu untuk mengikuti proses seleksi Beasiswa EduLab 2026.</p>
          <div style="margin-top:18px;">
            <button type="button" class="wl-btn-primary" id="prGoToRegistrationBtn">
              Buka Halaman Pendaftaran &rarr;
            </button>
          </div>
        </section>
      `;
    } else {
      const cardsHtml = state.applications
        .map(renderSingleApplicationResultCard)
        .join("");

      bodyHtml = `
        <div class="pr-results-list">
          ${cardsHtml}
        </div>
      `;
    }

    appContainer.innerHTML = `
      <div class="sch-stack">
        <section class="page-title">
          <p>PENGUMUMAN KEPUTUSAN SELEKSI</p>
          <h1>Hasil Seleksi Beasiswa</h1>
          <span>Lihat informasi dan keputusan seleksi Beasiswa EduLab 2026.</span>
        </section>

        <section class="pr-header-bar" aria-label="Kontrol Halaman Hasil Seleksi">
          <div style="font-size:13.5px;color:var(--text-secondary);">
            Menampilkan hasil seleksi resmi yang terikat secara eksklusif dengan akun Anda
            ${state.applications.length > 0 ? `(<strong>${state.applications.length}</strong> pengajuan terdaftar)` : ""}.
          </div>
          <div>
            <button type="button" class="sr-btn" id="prRefreshResultsBtn" ${state.loading ? "disabled" : ""}>
              Perbarui Status Hasil
            </button>
          </div>
        </section>

        ${bodyHtml}
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    const refreshBtn = document.getElementById("prRefreshResultsBtn");
    if (refreshBtn) {
      refreshBtn.onclick = function () {
        fetchParticipantResults();
      };
    }

    const retryBtn = document.getElementById("prRetryBtn");
    if (retryBtn) {
      retryBtn.onclick = function () {
        fetchParticipantResults();
      };
    }

    const goRegBtn = document.getElementById("prGoToRegistrationBtn");
    if (goRegBtn) {
      goRegBtn.onclick = function () {
        if (typeof window.navigateToDashboardPage === "function") {
          window.navigateToDashboardPage("registration");
        }
      };
    }
  }

  window.EduLabParticipantResults = {
    render: function () {
      fetchParticipantResults();
    }
  };
})();
