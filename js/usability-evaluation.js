/* ============================================================================
   EDULAB UCD, USABILITY EVALUATION & N8N PIPELINE DISPATCHER
   File: js/usability-evaluation.js
   - Implements ISO 9241-210 UCD Process & Artifacts view
   - Standard 10-item System Usability Scale (SUS) with Likert 1-5 & exact formula:
     Odd items: (score - 1), Even items: (5 - score), Total * 2.5 (Range 0-100)
   - Separates Participant and Admin evaluations strictly
   - Never auto-fills answers or fabricates dummy evaluation scores
   - User Feedback form (difficulty, ui_bug, confusing_section, suggestion)
   - Usability Testing Scenario Recorder (6 Participant tasks, 6 Admin tasks)
   - Safe n8n Webhook Dispatcher (WF-02, WF-03, WF-04, WF-05) with idempotency
     and zero sensitive PII leakage (never sends NIK, address, income, admin_note)
============================================================================ */

(function () {
  "use strict";

  const LOCAL_KEYS = {
    SUS: "edulab_ucd_sus_records_v1",
    FEEDBACK: "edulab_ucd_feedback_records_v1",
    TASKS: "edulab_ucd_task_records_v1",
    DELIVERY_LOGS: "edulab_n8n_delivery_logs_v1"
  };

  // Configurable n8n webhook endpoints for WF-02..WF-05 (WF-01 in js/chatbot.js is untouched)
  const N8N_WEBHOOK_ENDPOINTS = {
    "WF-02": "", // POST /webhook/edulab-registration-submitted
    "WF-03": "", // POST /webhook/edulab-document-reviewed
    "WF-04": "", // POST /webhook/edulab-selection-published
    "WF-05": ""  // POST /webhook/edulab-sus-submitted
  };

  // Standard 10 SUS items (Brooke, 1996) — preserved verbatim in Indonesian & English standard reference
  const STANDARD_SUS_QUESTIONS = [
    {
      number: 1,
      type: "odd",
      text: "Saya rasa saya akan sering menggunakan sistem ini.",
      enRef: "I think that I would like to use this system frequently."
    },
    {
      number: 2,
      type: "even",
      text: "Saya merasa sistem ini tidak perlu dibuat serumit ini.",
      enRef: "I found the system unnecessarily complex."
    },
    {
      number: 3,
      type: "odd",
      text: "Saya pikir sistem ini mudah digunakan.",
      enRef: "I thought the system was easy to use."
    },
    {
      number: 4,
      type: "even",
      text: "Saya rasa saya membutuhkan bantuan orang teknis untuk dapat menggunakan sistem ini.",
      enRef: "I think that I would need the support of a technical person to be able to use this system."
    },
    {
      number: 5,
      type: "odd",
      text: "Saya menemukan berbagai fungsi dalam sistem ini terintegrasi dengan baik.",
      enRef: "I found the various functions in this system were well integrated."
    },
    {
      number: 6,
      type: "even",
      text: "Saya pikir terlalu banyak ketidakkonsistenan dalam sistem ini.",
      enRef: "I thought there was too much inconsistency in this system."
    },
    {
      number: 7,
      type: "odd",
      text: "Saya membayangkan kebanyakan orang akan belajar menggunakan sistem ini dengan sangat cepat.",
      enRef: "I would imagine that most people would learn to use this system very quickly."
    },
    {
      number: 8,
      type: "even",
      text: "Saya merasa sistem ini sangat canggung/merepotkan untuk digunakan.",
      enRef: "I found the system very cumbersome to use."
    },
    {
      number: 9,
      type: "odd",
      text: "Saya merasa sangat percaya diri menggunakan sistem ini.",
      enRef: "I felt very confident using the system."
    },
    {
      number: 10,
      type: "even",
      text: "Saya perlu mempelajari banyak hal terlebih dahulu sebelum dapat mulai menggunakan sistem ini.",
      enRef: "I needed to learn a lot of things before I could get going with this system."
    }
  ];

  const LIKERT_LABELS = [
    { value: 1, label: "Sangat Tidak Setuju" },
    { value: 2, label: "Tidak Setuju" },
    { value: 3, label: "Netral" },
    { value: 4, label: "Setuju" },
    { value: 5, label: "Sangat Setuju" }
  ];

  const USABILITY_SCENARIOS = {
    participant: [
      {
        code: "UT-P1",
        title: "1. Menemukan informasi beasiswa",
        scenario: "Dari halaman Home setelah login, temukan halaman yang memuat penjelasan lengkap mengenai program dan benefit Beasiswa EduLab 2026.",
        targetNav: "about"
      },
      {
        code: "UT-P2",
        title: "2. Menemukan persyaratan",
        scenario: "Pada halaman Tentang Beasiswa, temukan rincian persyaratan peserta dan daftar 5 dokumen persyaratan wajib.",
        targetNav: "about"
      },
      {
        code: "UT-P3",
        title: "3. Menyelesaikan pendaftaran",
        scenario: "Buka halaman Pendaftaran dan lengkapi kolom identitas, akademik, kondisi ekonomi, serta esai motivasi.",
        targetNav: "registration"
      },
      {
        code: "UT-P4",
        title: "4. Mengunggah dokumen",
        scenario: "Lampirkan berkas dokumen persyaratan pada formulir pendaftaran dan kirimkan pengajuan beasiswa.",
        targetNav: "registration"
      },
      {
        code: "UT-P5",
        title: "5. Melihat status pengajuan",
        scenario: "Periksa status pengajuan beasiswa dan nomor registrasi yang telah terdaftar pada akun Anda.",
        targetNav: "results"
      },
      {
        code: "UT-P6",
        title: "6. Melihat hasil seleksi",
        scenario: "Buka menu Hasil Seleksi dan periksa keputusan seleksi resmi beserta tanggal pengumumannya.",
        targetNav: "results"
      }
    ],
    admin: [
      {
        code: "UT-A1",
        title: "1. Membuka Scholarship Review",
        scenario: "Dari sidebar Analytics Admin, buka halaman pengelolaan dan evaluasi Scholarship Review.",
        targetNav: "scholarship_review"
      },
      {
        code: "UT-A2",
        title: "2. Menemukan peserta (Time-to-Insight)",
        scenario: "Gunakan kolom pencarian atau filter status untuk menemukan pengajuan peserta tertentu di tabel.",
        targetNav: "scholarship_review"
      },
      {
        code: "UT-A3",
        title: "3. Memeriksa dokumen",
        scenario: "Buka panel detail peserta, periksa dokumen unggahan, dan perbarui status verifikasi dokumen (Approved/Rejected).",
        targetNav: "scholarship_review"
      },
      {
        code: "UT-A4",
        title: "4. Memberikan skor",
        scenario: "Isi nilai evaluasi pada rubrik penilaian peserta dan simpan perhitungan skor.",
        targetNav: "scholarship_review"
      },
      {
        code: "UT-A5",
        title: "5. Menetapkan keputusan",
        scenario: "Pilih keputusan seleksi (Selected/Rejected) beserta catatan evaluasi internal admin.",
        targetNav: "scholarship_review"
      },
      {
        code: "UT-A6",
        title: "6. Memublikasikan hasil",
        scenario: "Publikasikan keputusan seleksi peserta sehingga timestamp published_at tercatat dan dapat dilihat peserta.",
        targetNav: "scholarship_review"
      }
    ]
  };

  const state = {
    activeTab: "sus", // 'sus' | 'feedback' | 'testing' | 'pipeline'
    loading: false,
    userId: null,
    evaluatorRole: "participant", // 'participant' | 'admin'
    susRecords: [],
    feedbackRecords: [],
    taskRecords: [],
    deliveryLogs: [],
    activeTimerTaskCode: null,
    activeTimerStartMs: null,
    activeTimerElapsedSec: 0,
    timerIntervalId: null,
    lastSusSubmissionResult: null,
    lastFeedbackResult: null,
    lastTaskSaveResult: null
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
    return window.eduLabSupabase || null;
  }

  function readLocalArray(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function writeLocalArray(key, arr) {
    try {
      localStorage.setItem(key, JSON.stringify(Array.isArray(arr) ? arr : []));
    } catch (e) {
      // Ignore storage quota errors
    }
  }

  /* =========================================================
     EXACT SUS CALCULATION ENGINE (ISO / BROOKE 1996)
     - Odd items (1, 3, 5, 7, 9): score - 1
     - Even items (2, 4, 6, 8, 10): 5 - score
     - Total contribution * 2.5 -> Range 0..100
  ========================================================= */
  function calculateExactSusScore(answersArray) {
    if (!Array.isArray(answersArray) || answersArray.length !== 10) {
      throw new Error("Seluruh 10 pertanyaan SUS wajib dijawab sebelum penghitungan.");
    }

    let oddContribution = 0;
    let evenContribution = 0;
    const itemBreakdowns = [];

    for (let i = 0; i < 10; i++) {
      const rawVal = Number(answersArray[i]);
      if (!Number.isInteger(rawVal) || rawVal < 1 || rawVal > 5) {
        throw new Error(`Jawaban butir ke-${i + 1} tidak valid. Gunakan skala bulat 1 sampai 5.`);
      }

      const qNum = i + 1;
      const isOdd = qNum % 2 === 1;
      const contribution = isOdd ? (rawVal - 1) : (5 - rawVal);

      if (isOdd) {
        oddContribution += contribution;
      } else {
        evenContribution += contribution;
      }

      itemBreakdowns.push({
        questionNumber: qNum,
        type: isOdd ? "odd" : "even",
        rawAnswer: rawVal,
        contribution: contribution
      });
    }

    const totalContribution = oddContribution + evenContribution;
    const susScore = Number((totalContribution * 2.5).toFixed(2));

    return {
      oddContribution: oddContribution,
      evenContribution: evenContribution,
      totalContribution: totalContribution,
      susScore: susScore,
      meetsInitialTarget: susScore >= 70,
      itemBreakdowns: itemBreakdowns
    };
  }

  /* =========================================================
     SAFE N8N WEBHOOK DISPATCHER (WF-02 to WF-05)
     - Validates payload & enforces idempotency key
     - Strips any sensitive PII (NIK, address, income, admin_note)
     - Logs delivery status to Supabase / local log
  ========================================================= */
  async function dispatchN8nWorkflowEvent(workflowCode, eventType, rawPayload) {
    const safePayload = Object.assign({}, rawPayload || {});
    // Strictly scrub forbidden PII / internal review fields if accidentally passed
    delete safePayload.national_id;
    delete safePayload.nik;
    delete safePayload.address;
    delete safePayload.household_income;
    delete safePayload.admin_note;
    delete safePayload.total_score;
    delete safePayload.documents_raw;

    const idempotencyKey = safePayload.idempotency_key ||
      `${workflowCode}_${eventType}_${safePayload.entity_id || Date.now()}`;

    const existingLogs = readLocalArray(LOCAL_KEYS.DELIVERY_LOGS);
    const duplicate = existingLogs.find(function (item) {
      return item && item.idempotency_key === idempotencyKey && item.delivery_status === "sent";
    });

    if (duplicate) {
      return {
        status: "skipped_duplicate",
        idempotency_key: idempotencyKey,
        message: "Event duplikat terdeteksi dan dilewati agar tidak mengirim notifikasi berulang."
      };
    }

    // Security check for WF-04 Selection Announcement
    if (workflowCode === "WF-04" && !safePayload.published_at) {
      return {
        status: "failed",
        idempotency_key: idempotencyKey,
        message: "Ditolak: Keputusan seleksi belum memiliki published_at."
      };
    }

    const endpointUrl = N8N_WEBHOOK_ENDPOINTS[workflowCode] || "";
    let deliveryStatus = "queued_local";
    let httpStatus = null;
    let errorMsg = null;

    if (endpointUrl && endpointUrl.startsWith("http")) {
      try {
        const res = await fetch(endpointUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-EduLab-Workflow": workflowCode,
            "X-EduLab-Idempotency-Key": idempotencyKey
          },
          body: JSON.stringify({
            workflow_code: workflowCode,
            event_type: eventType,
            idempotency_key: idempotencyKey,
            timezone: "Asia/Jakarta",
            timestamp: new Date().toISOString(),
            data: safePayload
          })
        });
        httpStatus = res.status;
        deliveryStatus = res.ok ? "sent" : "failed";
        if (!res.ok) {
          errorMsg = "HTTP " + res.status;
        }
      } catch (err) {
        deliveryStatus = "failed";
        errorMsg = err.message || "Network error";
      }
    }

    const logEntry = {
      id: (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : String(Date.now()),
      workflow_code: workflowCode,
      event_type: eventType,
      idempotency_key: idempotencyKey,
      user_id: state.userId,
      application_id: safePayload.application_id || null,
      delivery_status: deliveryStatus,
      attempt_count: 1,
      response_status: httpStatus,
      error_message: errorMsg,
      payload_summary: safePayload,
      created_at: new Date().toISOString()
    };

    existingLogs.unshift(logEntry);
    writeLocalArray(LOCAL_KEYS.DELIVERY_LOGS, existingLogs.slice(0, 100));
    state.deliveryLogs = existingLogs.slice(0, 100);

    // Best-effort insert to Supabase if migration is applied
    try {
      const client = getClient();
      if (client && state.userId) {
        await client.from("automation_delivery_logs").insert([{
          workflow_code: workflowCode,
          event_type: eventType,
          idempotency_key: idempotencyKey,
          user_id: state.userId,
          application_id: safePayload.application_id || null,
          delivery_status: deliveryStatus,
          attempt_count: 1,
          response_status: httpStatus,
          error_message: errorMsg,
          payload_summary: safePayload
        }]);
      }
    } catch (e) {
      // Table may not be migrated yet; local log preserves record
    }

    return logEntry;
  }

  /* =========================================================
     LOAD REAL EVALUATION RECORDS (NO DUMMY DATA)
  ========================================================= */
  async function loadUsabilityData() {
    state.loading = true;
    renderView();

    try {
      const client = getClient();
      let verifiedUser = null;
      if (client) {
        const { data } = await client.auth.getUser();
        verifiedUser = data && data.user ? data.user : null;
      }

      state.userId = verifiedUser ? verifiedUser.id : null;
      state.evaluatorRole = (typeof currentUserRole !== "undefined" && currentUserRole === "admin")
        ? "admin"
        : "participant";

      let susRows = readLocalArray(LOCAL_KEYS.SUS);
      let feedbackRows = readLocalArray(LOCAL_KEYS.FEEDBACK);
      let taskRows = readLocalArray(LOCAL_KEYS.TASKS);
      let logRows = readLocalArray(LOCAL_KEYS.DELIVERY_LOGS);

      if (client && state.userId) {
        const [susRes, fbRes, taskRes, logRes] = await Promise.all([
          client.from("usability_sus_responses").select("*").order("created_at", { ascending: false }),
          client.from("usability_feedback").select("*").order("created_at", { ascending: false }),
          client.from("usability_test_sessions").select("*").order("created_at", { ascending: false }),
          client.from("automation_delivery_logs").select("*").order("created_at", { ascending: false }).limit(30)
        ]);

        if (!susRes.error && Array.isArray(susRes.data) && susRes.data.length > 0) {
          susRows = susRes.data;
        }
        if (!fbRes.error && Array.isArray(fbRes.data) && fbRes.data.length > 0) {
          feedbackRows = fbRes.data;
        }
        if (!taskRes.error && Array.isArray(taskRes.data) && taskRes.data.length > 0) {
          taskRows = taskRes.data;
        }
        if (!logRes.error && Array.isArray(logRes.data) && logRes.data.length > 0) {
          logRows = logRes.data;
        }
      }

      // Isolate participant data so a participant only sees their own submissions
      if (state.evaluatorRole !== "admin" && state.userId) {
        susRows = susRows.filter(function (r) { return !r.user_id || r.user_id === state.userId; });
        feedbackRows = feedbackRows.filter(function (r) { return !r.user_id || r.user_id === state.userId; });
        taskRows = taskRows.filter(function (r) { return !r.user_id || r.user_id === state.userId; });
      }

      state.susRecords = susRows;
      state.feedbackRecords = feedbackRows;
      state.taskRecords = taskRows;
      state.deliveryLogs = logRows;
    } catch (err) {
      console.warn("[Usability Evaluation] Mode penyimpanan lokal aktif:", err);
    } finally {
      state.loading = false;
      renderView();
    }
  }

  /* =========================================================
     COMPUTE EMPIRICAL USABILITY METRICS (5 CORE METRICS)
  ========================================================= */
  function computeEmpiricalMetrics() {
    const participantSus = state.susRecords.filter(function (r) {
      return r.evaluator_role === "participant";
    });
    const adminSus = state.susRecords.filter(function (r) {
      return r.evaluator_role === "admin";
    });

    function avgSus(arr) {
      if (!arr.length) return null;
      const sum = arr.reduce(function (acc, row) { return acc + Number(row.sus_score || 0); }, 0);
      return Number((sum / arr.length).toFixed(2));
    }

    const totalTasks = state.taskRecords.length;
    const completedTasks = state.taskRecords.filter(function (t) { return Boolean(t.completed); }).length;
    const completionRate = totalTasks > 0
      ? Number(((completedTasks / totalTasks) * 100).toFixed(1))
      : null;

    const avgTaskDuration = totalTasks > 0
      ? Number((state.taskRecords.reduce(function (acc, t) {
          return acc + Number(t.duration_seconds || 0);
        }, 0) / totalTasks).toFixed(1))
      : null;

    const totalFatalErrors = state.taskRecords.reduce(function (acc, t) {
      return acc + Number(t.fatal_error_count || 0);
    }, 0);

    return {
      participantSusAvg: avgSus(participantSus),
      participantSusCount: participantSus.length,
      adminSusAvg: avgSus(adminSus),
      adminSusCount: adminSus.length,
      completionRate: completionRate,
      totalTasksRecorded: totalTasks,
      avgTaskDurationSec: avgTaskDuration,
      totalFatalErrors: totalTasks > 0 ? totalFatalErrors : null,
      feedbackCount: state.feedbackRecords.length
    };
  }

  function renderMetricsSummaryCards() {
    const m = computeEmpiricalMetrics();
    const isAdmin = state.evaluatorRole === "admin";

    const activeRoleSusAvg = isAdmin ? m.adminSusAvg : m.participantSusAvg;
    const activeRoleSusCount = isAdmin ? m.adminSusCount : m.participantSusCount;

    return `
      <section class="ue-metrics-grid" aria-label="5 Metrik Usability Utama">
        <article class="ue-metric-card">
          <span class="ue-metric-label">1. SUS Score (${isAdmin ? "Admin" : "Participant"})</span>
          <div class="ue-metric-val">
            ${activeRoleSusAvg !== null ? `${activeRoleSusAvg} <small style="font-size:13px;font-weight:600;">/ 100</small>` : "Belum Ada Data"}
          </div>
          <span class="ue-metric-sub">
            Sasaran awal: <strong>SUS &ge; 70</strong> (${activeRoleSusCount} responden ${isAdmin ? "Admin" : "Participant"})
            ${isAdmin && m.participantSusAvg !== null ? `<br>Rata-rata Participant: <strong>${m.participantSusAvg}</strong> (${m.participantSusCount} responden)` : ""}
          </span>
        </article>

        <article class="ue-metric-card">
          <span class="ue-metric-label">2. Task Completion Rate</span>
          <div class="ue-metric-val">
            ${m.completionRate !== null ? `${m.completionRate}%` : "Belum Diuji"}
          </div>
          <span class="ue-metric-sub">
            Sasaran awal: <strong>100%</strong> tugas inti (${m.totalTasksRecorded} sesi tugas tercatat)
          </span>
        </article>

        <article class="ue-metric-card">
          <span class="ue-metric-label">3. Task Completion Time</span>
          <div class="ue-metric-val">
            ${m.avgTaskDurationSec !== null ? `${m.avgTaskDurationSec} dtk` : "Belum Diukur"}
          </div>
          <span class="ue-metric-sub">
            ${isAdmin ? "Adaptasi Time-to-Insight Admin" : "Rata-rata durasi penyelesaian skenario"}
          </span>
        </article>

        <article class="ue-metric-card">
          <span class="ue-metric-label">4. Fatal Error Count</span>
          <div class="ue-metric-val">
            ${m.totalFatalErrors !== null ? m.totalFatalErrors : "Belum Diuji"}
          </div>
          <span class="ue-metric-sub">
            Sasaran skenario pengujian: <strong>0 fatal error</strong>
          </span>
        </article>

        <article class="ue-metric-card">
          <span class="ue-metric-label">5. Feedback Count</span>
          <div class="ue-metric-val">${m.feedbackCount}</div>
          <span class="ue-metric-sub">
            Laporan kendala, bug UI, &amp; saran perbaikan tercatat
          </span>
        </article>
      </section>
    `;
  }

  /* =========================================================
     TAB 1: SYSTEM USABILITY SCALE (SUS) 10 ITEMS
  ========================================================= */
  function renderSusTab() {
    const roleLabel = state.evaluatorRole === "admin" ? "Admin (Tim Penyeleksi)" : "Participant (Peserta Beasiswa)";

    const questionsHtml = STANDARD_SUS_QUESTIONS.map(function (q) {
      const optionsHtml = LIKERT_LABELS.map(function (opt) {
        return `
          <div class="ue-likert-option">
            <input
              type="radio"
              name="sus_q_${q.number}"
              id="sus_q_${q.number}_${opt.value}"
              value="${opt.value}"
              required
            />
            <label class="ue-likert-label" for="sus_q_${q.number}_${opt.value}">
              <span class="ue-likert-num">${opt.value}</span>
              <span class="ue-likert-caption">${opt.label}</span>
            </label>
          </div>
        `;
      }).join("");

      return `
        <div class="ue-sus-item">
          <div class="ue-sus-question">
            <div class="ue-sus-qtext">
              ${q.number}. ${esc(q.text)}
              <div style="font-size:12px;font-weight:400;color:var(--text-muted);margin-top:2px;">
                Referensi standar: "${esc(q.enRef)}"
              </div>
            </div>
            <span class="ue-sus-qbadge">
              Butir ${q.type === "odd" ? "Ganjil (Skor - 1)" : "Genap (5 - Skor)"}
            </span>
          </div>
          <div class="ue-likert-group" role="radiogroup" aria-label="Pertanyaan SUS ${q.number}">
            ${optionsHtml}
          </div>
        </div>
      `;
    }).join("");

    let resultBannerHtml = "";
    if (state.lastSusSubmissionResult) {
      const r = state.lastSusSubmissionResult;
      resultBannerHtml = `
        <div class="pr-message-banner ${r.meetsInitialTarget ? "banner-selected" : "banner-pending"}">
          <div class="pr-icon-box" aria-hidden="true">${r.meetsInitialTarget ? "✓" : "i"}</div>
          <div class="pr-message-body">
            <h3>Skor SUS Anda: ${r.susScore} / 100 (Peran: ${esc(r.evaluatorRole.toUpperCase())})</h3>
            <p>
              Kontribusi Butir Ganjil: <strong>${r.oddContribution}</strong> &bull;
              Kontribusi Butir Genap: <strong>${r.evenContribution}</strong> &bull;
              Total Kontribusi: <strong>${r.totalContribution} / 40</strong> &times; 2,5 = <strong>${r.susScore}</strong>.
              <br>
              ${r.meetsInitialTarget
                ? "Skor ini memenuhi sasaran evaluasi awal (SUS &ge; 70)."
                : "Skor ini berada di bawah sasaran evaluasi awal (SUS &ge; 70) dan menjadi masukan prioritas iterasi perbaikan."}
            </p>
          </div>
        </div>
      `;
    }

    return `
      <div class="ue-card">
        <div class="ue-card-header">
          <div>
            <h2 class="ue-card-title">Kuesioner System Usability Scale (SUS) — 10 Pertanyaan Standar</h2>
            <p class="ue-card-desc">
              Evaluasi pengalaman Anda setelah mencoba fitur EduLab. Skor Anda dicatat secara terpisah untuk kelompok
              <strong>${roleLabel}</strong> agar evaluasi Participant dan Admin tidak tercampur.
            </p>
          </div>
          <span class="sr-badge status-review">Peran Evaluator: ${esc(state.evaluatorRole.toUpperCase())}</span>
        </div>

        <div class="ue-formula-box">
          <strong>Metodologi Perhitungan SUS (ISO / Brooke):</strong>
          Skala Likert 1 (Sangat Tidak Setuju) s.d. 5 (Sangat Setuju).
          Butir ganjil = <code>(Skor - 1)</code>; Butir genap = <code>(5 - Skor)</code>;
          <code>SUS = (Total kontribusi 10 butir) &times; 2,5</code> (Rentang 0–100, bukan persentase keberhasilan).
          Seluruh 10 pertanyaan wajib dijawab tanpa pengisian otomatis.
        </div>

        ${resultBannerHtml}

        <form id="ueSusForm" novalidate>
          <div class="ue-sus-list">
            ${questionsHtml}
          </div>

          <div class="sch-field full" style="margin-top:16px;">
            <label for="ueSusComment">Catatan Tambahan Pengalaman Anda (Opsional)</label>
            <textarea
              id="ueSusComment"
              rows="2"
              placeholder="Tuliskan kesan umum Anda setelah mencoba alur fitur pada peran ini..."
            ></textarea>
          </div>

          <div id="ueSusErrorBox" class="sch-alert error hidden" style="margin-top:14px;"></div>

          <div class="sch-form-actions" style="margin-top:18px;">
            <button type="submit" class="wl-btn-primary" id="ueSusSubmitBtn">
              Hitung &amp; Simpan Evaluasi SUS
            </button>
            <button type="reset" class="wl-btn-secondary" id="ueSusResetBtn">
              Kosongkan Pilihan
            </button>
          </div>
        </form>
      </div>
    `;
  }

  /* =========================================================
     TAB 2: USER FEEDBACK FORM
  ========================================================= */
  function renderFeedbackTab() {
    const recentFeedbackHtml = state.feedbackRecords.length === 0
      ? `<p style="font-size:13.5px;color:var(--text-muted);margin:0;">Belum ada feedback yang dikirimkan pada sesi/akun ini.</p>`
      : `
        <div class="sr-table-wrap">
          <table class="ue-ucd-table">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Peran</th>
                <th>Kategori</th>
                <th>Bagian Halaman</th>
                <th>Deskripsi Masukan</th>
              </tr>
            </thead>
            <tbody>
              ${state.feedbackRecords.slice(0, 10).map(function (fb) {
                const catLabels = {
                  difficulty: "Kesulitan Penggunaan",
                  ui_bug: "Kesalahan / Bug UI",
                  confusing_section: "Bagian Membingungkan",
                  suggestion: "Saran Perbaikan"
                };
                return `
                  <tr>
                    <td>${esc(new Date(fb.created_at).toLocaleString("id-ID"))}</td>
                    <td><span class="sr-badge status-submitted">${esc(fb.evaluator_role)}</span></td>
                    <td><strong>${esc(catLabels[fb.category] || fb.category)}</strong></td>
                    <td>${esc(fb.page_context)}</td>
                    <td>${esc(fb.description)}</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      `;

    return `
      <div class="ue-card">
        <div class="ue-card-header">
          <div>
            <h2 class="ue-card-title">Formulir Feedback Pengguna</h2>
            <p class="ue-card-desc">
              Sampaikan kesulitan, kesalahan tampilan (UI), bagian halaman yang membingungkan, atau saran pengembangan.
              Kami tidak meminta informasi pribadi sensitif pada formulir ini.
            </p>
          </div>
          <span class="sr-badge status-submitted">Privasi Terlindungi</span>
        </div>

        ${state.lastFeedbackResult ? `
          <div class="sch-alert success">
            <strong>Feedback Tersimpan:</strong> Terima kasih! Masukan Anda telah dicatat ke dalam daftar evaluasi iterasi UCD.
          </div>
        ` : ""}

        <form id="ueFeedbackForm" class="sch-form-grid" novalidate>
          <div class="sch-field">
            <label for="ueFbCategory">Kategori Feedback <span class="req">*</span></label>
            <select id="ueFbCategory" required>
              <option value="">-- Pilih Kategori --</option>
              <option value="difficulty">Menyampaikan Kesulitan Penggunaan</option>
              <option value="ui_bug">Melaporkan Kesalahan / Bug UI</option>
              <option value="confusing_section">Bagian Website yang Membingungkan</option>
              <option value="suggestion">Memberikan Saran Perbaikan</option>
            </select>
          </div>

          <div class="sch-field">
            <label for="ueFbPageContext">Halaman / Fitur Terkait <span class="req">*</span></label>
            <select id="ueFbPageContext" required>
              <option value="home">Home Dashboard</option>
              <option value="about">Tentang Beasiswa</option>
              <option value="registration">Formulir Pendaftaran &amp; Upload Dokumen</option>
              <option value="results">Halaman Hasil Seleksi Participant</option>
              <option value="scholarship_review">Admin Scholarship Review</option>
              <option value="chatbot">EduLab AI Chatbot</option>
              <option value="navigation_theme">Navigasi &amp; Tema Light/Dark Mode</option>
            </select>
          </div>

          <div class="sch-field full">
            <label for="ueFbDescription">Deskripsi Kendala atau Saran <span class="req">*</span></label>
            <textarea
              id="ueFbDescription"
              rows="4"
              minlength="10"
              placeholder="Jelaskan secara spesifik apa yang Anda alami atau bagian mana yang perlu diperjelas (minimal 10 karakter)..."
              required
            ></textarea>
          </div>

          <div id="ueFbErrorBox" class="sch-alert error hidden full"></div>

          <div class="sch-form-actions full">
            <button type="submit" class="wl-btn-primary">Kirim Feedback</button>
          </div>
        </form>
      </div>

      <div class="ue-card">
        <div class="ue-card-header">
          <div>
            <h3 class="ue-card-title">Riwayat Feedback Tercatat</h3>
            <p class="ue-card-desc">Digunakan pada tahap <strong>Adapt (Iterasi UCD)</strong> untuk memprioritaskan perbaikan UI/UX.</p>
          </div>
        </div>
        ${recentFeedbackHtml}
      </div>
    `;
  }

  /* =========================================================
     TAB 3: USABILITY TESTING SCENARIOS & METRIC RECORDER
  ========================================================= */
  function renderUsabilityTestingTab() {
    const roleKey = state.evaluatorRole === "admin" ? "admin" : "participant";
    const scenarios = USABILITY_SCENARIOS[roleKey];

    const scenarioCardsHtml = scenarios.map(function (sc) {
      const isTimerActive = state.activeTimerTaskCode === sc.code;
      const recordedForTask = state.taskRecords.filter(function (r) {
        return r.task_code === sc.code;
      });
      const latestRecord = recordedForTask[0] || null;

      return `
        <div class="ue-task-card">
          <div class="ue-task-top">
            <span class="ue-task-code">${esc(sc.code)}</span>
            ${latestRecord
              ? `<span class="sr-badge ${latestRecord.completed ? "status-selected" : "status-rejected"}">
                   ${latestRecord.completed ? "Selesai" : "Belum Selesai"} (${latestRecord.duration_seconds} dtk)
                 </span>`
              : `<span class="sr-badge status-draft">Belum Diuji</span>`}
          </div>
          <strong style="font-size:15px;color:var(--text-heading);">${esc(sc.title)}</strong>
          <p style="font-size:13px;color:var(--text-secondary);margin:0;line-height:1.5;">
            ${esc(sc.scenario)}
          </p>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;">
            <button
              type="button"
              class="sr-btn ${isTimerActive ? "sr-btn-primary" : ""}"
              data-start-task="${esc(sc.code)}"
            >
              ${isTimerActive ? "⏱ Sedang Mengukur Waktu..." : "Mulai Uji Tugas Ini"}
            </button>
            <button
              type="button"
              class="sr-btn"
              data-open-nav="${esc(sc.targetNav)}"
            >
              Buka Halaman Tugas &rarr;
            </button>
          </div>
        </div>
      `;
    }).join("");

    const taskOptionsHtml = scenarios.map(function (sc) {
      const selected = state.activeTimerTaskCode === sc.code ? "selected" : "";
      return `<option value="${esc(sc.code)}" ${selected}>${esc(sc.code)} — ${esc(sc.title)}</option>`;
    }).join("");

    return `
      <div class="ue-card">
        <div class="ue-card-header">
          <div>
            <h2 class="ue-card-title">Skenario Usability Testing (${state.evaluatorRole === "admin" ? "6 Tugas Inti Admin" : "6 Tugas Inti Participant"})</h2>
            <p class="ue-card-desc">
              Gunakan protokol skenario di bawah ini saat melakukan pengujian bersama pengguna nyata.
              Jangan mengisi data fiktif; tekan <strong>Mulai Uji Tugas Ini</strong> untuk menghitung waktu penyelesaian secara akurat.
            </p>
          </div>
          <div class="ue-timer-display" id="ueLiveTimerDisplay">
            Durasi Aktif: ${state.activeTimerElapsedSec} dtk
          </div>
        </div>

        <div class="ue-task-grid">
          ${scenarioCardsHtml}
        </div>
      </div>

      <div class="ue-card">
        <div class="ue-card-header">
          <div>
            <h3 class="ue-card-title">Formulir Pencatatan Hasil Skenario Uji</h3>
            <p class="ue-card-desc">
              Catat hasil observasi setelah pengguna menyelesaikan (atau gagal menyelesaikan) salah satu tugas di atas.
            </p>
          </div>
        </div>

        ${state.lastTaskSaveResult ? `
          <div class="sch-alert success">
            <strong>Log Pengujian Tersimpan:</strong> Tugas <code>${esc(state.lastTaskSaveResult.task_code)}</code>
            tercatat dengan durasi <strong>${state.lastTaskSaveResult.duration_seconds} detik</strong>.
          </div>
        ` : ""}

        <form id="ueTaskLogForm" class="sch-form-grid" novalidate>
          <div class="sch-field">
            <label for="ueTaskCodeSelect">Pilih Tugas Skenario <span class="req">*</span></label>
            <select id="ueTaskCodeSelect" required>
              ${taskOptionsHtml}
            </select>
          </div>

          <div class="sch-field">
            <label for="ueTaskCompletedSelect">Status Penyelesaian Tugas (Task Completion) <span class="req">*</span></label>
            <select id="ueTaskCompletedSelect" required>
              <option value="true">Berhasil Diselesaikan (100% Completed)</option>
              <option value="false">Gagal / Tidak Selesai</option>
            </select>
          </div>

          <div class="sch-field">
            <label for="ueTaskDurationInput">Waktu Penyelesaian Tugas (Detik) <span class="req">*</span></label>
            <input
              type="number"
              id="ueTaskDurationInput"
              min="0"
              step="1"
              value="${state.activeTimerElapsedSec}"
              required
            />
          </div>

          <div class="sch-field">
            <label for="ueTaskFatalErrorInput">Jumlah Kesalahan Fatal (Fatal Error Count) <span class="req">*</span></label>
            <input
              type="number"
              id="ueTaskFatalErrorInput"
              min="0"
              step="1"
              value="0"
              required
            />
          </div>

          <div class="sch-field full">
            <label for="ueTaskObstaclesInput">Hambatan yang Ditemukan Saat Pengujian</label>
            <textarea
              id="ueTaskObstaclesInput"
              rows="2"
              placeholder="Catat jika pengguna sempat ragu, salah klik menu, atau mengalami kendala..."
            ></textarea>
          </div>

          <div class="sch-field full">
            <label for="ueTaskFeedbackInput">Komentar / Feedback Pengguna Terkait Tugas Ini</label>
            <textarea
              id="ueTaskFeedbackInput"
              rows="2"
              placeholder="Kutipan langsung atau tanggapan pengguna setelah menyelesaikan tugas..."
            ></textarea>
          </div>

          <div class="sch-form-actions full">
            <button type="submit" class="wl-btn-primary">Simpan Catatan Pengujian Tugas</button>
            <button type="button" class="wl-btn-secondary" id="ueStopTimerBtn">Hentikan &amp; Reset Timer</button>
          </div>
        </form>
      </div>
    `;
  }

  /* =========================================================
     TAB 4: UCD ARTIFACTS, PIPELINE MAPPING & N8N MONITOR
  ========================================================= */
  function renderUcdAndPipelineTab() {
    const logsHtml = state.deliveryLogs.length === 0
      ? `<p style="font-size:13.5px;color:var(--text-muted);margin:0;">Belum ada event webhook otomatis yang tercatat pada sesi ini.</p>`
      : `
        <div class="sr-table-wrap">
          <table class="ue-ucd-table">
            <thead>
              <tr>
                <th>Waktu (Asia/Jakarta)</th>
                <th>Workflow</th>
                <th>Event</th>
                <th>Idempotency Key</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${state.deliveryLogs.slice(0, 12).map(function (log) {
                return `
                  <tr>
                    <td>${esc(new Date(log.created_at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }))}</td>
                    <td><strong>${esc(log.workflow_code)}</strong></td>
                    <td>${esc(log.event_type)}</td>
                    <td><code>${esc(log.idempotency_key)}</code></td>
                    <td><span class="sr-badge status-submitted">${esc(log.delivery_status)}</span></td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      `;

    return `
      <div class="ue-card">
        <div class="ue-card-header">
          <div>
            <h2 class="ue-card-title">Pemetaan Proses UCD (ISO 9241-210) &amp; Artefak EduLab</h2>
            <p class="ue-card-desc">
              Kerangka kerja iteratif yang menghubungkan pemahaman konteks pengguna, spesifikasi kebutuhan, solusi desain, dan evaluasi empiris.
            </p>
          </div>
        </div>

        <div class="sr-table-wrap">
          <table class="ue-ucd-table">
            <thead>
              <tr>
                <th>Tahap</th>
                <th>Aktivitas Inti ISO 9241-210</th>
                <th>Artefak EduLab 2026</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Plan</strong></td>
                <td>Perencanaan proses UCD</td>
                <td>Tujuan evaluasi usability, pemisahan peran <em>Participant</em> &amp; <em>Admin</em>, sasaran awal <code>SUS &ge; 70</code>, <code>Task Completion 100%</code>, <code>Fatal Error = 0</code>.</td>
              </tr>
              <tr>
                <td><strong>Research</strong></td>
                <td>1. Understand context of use<br>2. Specify user requirements</td>
                <td>Persona Calon Penerima Beasiswa &amp; Tim Seleksi Admin, User Journey 5 Tahap, Spesifikasi Kebutuhan (<code>UR-P01</code> s.d. <code>UR-U01</code>).</td>
              </tr>
              <tr>
                <td><strong>Design</strong></td>
                <td>3. Produce design solutions</td>
                <td>Pemisahan Welcome Page &amp; Home Dashboard, Clean Light Modern SaaS UI, Light/Dark Mode, Form Pendaftaran Live DB, Admin Scholarship Review, dan Halaman Hasil Seleksi.</td>
              </tr>
              <tr>
                <td><strong>Measure</strong></td>
                <td>4. Evaluate design against requirements</td>
                <td>Kuesioner SUS 10 Butir Standar, Form Feedback Terkategorisasi, dan Pencatat Skenario Usability Testing (<code>UT-P1..P6</code> &amp; <code>UT-A1..A6</code>).</td>
              </tr>
              <tr>
                <td><strong>Adapt</strong></td>
                <td>Iterasi perbaikan berkelanjutan</td>
                <td>Daftar prioritas perbaikan berbasis hambatan nyata dan perbandingan metrik sebelum vs sesudah perubahan.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="ue-card">
        <div class="ue-card-header">
          <div>
            <h3 class="ue-card-title">Pemetaan 6 Komponen Data Pipeline &amp; Pemilihan Trigger n8n</h3>
            <p class="ue-card-desc">
              Supabase PostgreSQL tetap menjadi sumber data utama dengan perlindungan RLS; n8n menangani orkestrasi event dan jadwal berkala.
            </p>
          </div>
        </div>

        <div class="sr-table-wrap">
          <table class="ue-ucd-table">
            <thead>
              <tr>
                <th>Workflow</th>
                <th>Fungsi Utama</th>
                <th>Trigger</th>
                <th>Alasan Pemilihan Trigger &amp; Keamanan</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>WF-01</strong></td>
                <td>EduLab AI Chatbot <em>(Existing)</em></td>
                <td><code>Webhook</code></td>
                <td>Respons percakapan real-time; <strong>dipertahankan tanpa perubahan</strong> di <code>js/chatbot.js</code>.</td>
              </tr>
              <tr>
                <td><strong>WF-02</strong></td>
                <td>Registration Notification</td>
                <td><code>Webhook</code></td>
                <td>Dipicu seketika hanya setelah transaksi pendaftaran ke tabel <code>applications</code> berhasil.</td>
              </tr>
              <tr>
                <td><strong>WF-03</strong></td>
                <td>Document Review Notification</td>
                <td><code>Webhook</code></td>
                <td>Memberitahu peserta secara real-time saat status dokumen diubah menjadi <em>Approved</em> atau <em>Rejected</em> (perlu revisi).</td>
              </tr>
              <tr>
                <td><strong>WF-04</strong></td>
                <td>Selection Announcement</td>
                <td><code>Webhook</code></td>
                <td>Dipicu saat admin memublikasikan hasil; wajib memvalidasi <code>published_at IS NOT NULL</code> dan tidak menyertakan <code>admin_note</code>.</td>
              </tr>
              <tr>
                <td><strong>WF-05</strong></td>
                <td>SUS Processing</td>
                <td><code>Webhook</code></td>
                <td>Memvalidasi 10 jawaban skala 1–5, menghitung rumus SUS, dan memisahkan data <code>participant</code> vs <code>admin</code>.</td>
              </tr>
              <tr>
                <td><strong>WF-06</strong></td>
                <td>Reminder &amp; Admin Report</td>
                <td><code>Schedule</code></td>
                <td>Berjalan terjadwal pada timezone <code>Asia/Jakarta</code> dengan batas maksimum 3 reminder per pengajuan dan penghentian otomatis jika selesai.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="ue-card">
        <div class="ue-card-header">
          <div>
            <h3 class="ue-card-title">Monitoring Log Pengiriman Event Pipeline (WF-02 s.d. WF-05)</h3>
            <p class="ue-card-desc">Pencatatan idempotency key untuk mencegah pengiriman notifikasi duplikat.</p>
          </div>
        </div>
        ${logsHtml}
      </div>
    `;
  }

  /* =========================================================
     MAIN VIEW RENDERER
  ========================================================= */
  function renderView() {
    const appContainer = document.getElementById("app");
    if (!appContainer) return;

    let activeTabHtml = "";
    if (state.activeTab === "sus") {
      activeTabHtml = renderSusTab();
    } else if (state.activeTab === "feedback") {
      activeTabHtml = renderFeedbackTab();
    } else if (state.activeTab === "testing") {
      activeTabHtml = renderUsabilityTestingTab();
    } else {
      activeTabHtml = renderUcdAndPipelineTab();
    }

    appContainer.innerHTML = `
      <div class="sch-stack">
        <section class="page-title">
          <p>UCD ISO 9241-210 &bull; USABILITY EVALUATION &amp; DATA PIPELINE</p>
          <h1>Evaluasi Usability &amp; Feedback Pengguna</h1>
          <span>
            Instrumen pengukuran System Usability Scale (SUS), laporan kendala &amp; saran pengguna,
            skenario usability testing, serta pemantauan pipeline data Beasiswa EduLab 2026.
          </span>
        </section>

        ${renderMetricsSummaryCards()}

        <nav class="ue-tabs-bar" aria-label="Sub-menu Evaluasi Usability">
          <button
            type="button"
            class="ue-tab-btn ${state.activeTab === "sus" ? "active" : ""}"
            data-ue-tab="sus"
          >
            1. Kuesioner SUS (10 Butir)
          </button>
          <button
            type="button"
            class="ue-tab-btn ${state.activeTab === "feedback" ? "active" : ""}"
            data-ue-tab="feedback"
          >
            2. Feedback Pengguna
          </button>
          <button
            type="button"
            class="ue-tab-btn ${state.activeTab === "testing" ? "active" : ""}"
            data-ue-tab="testing"
          >
            3. Skenario Usability Testing
          </button>
          <button
            type="button"
            class="ue-tab-btn ${state.activeTab === "pipeline" ? "active" : ""}"
            data-ue-tab="pipeline"
          >
            4. Peta UCD &amp; Pipeline n8n
          </button>
        </nav>

        ${activeTabHtml}
      </div>
    `;

    bindEvents();
  }

  function startTaskTimer(taskCode) {
    if (state.timerIntervalId) {
      clearInterval(state.timerIntervalId);
    }
    state.activeTimerTaskCode = taskCode;
    state.activeTimerStartMs = Date.now();
    state.activeTimerElapsedSec = 0;

    state.timerIntervalId = setInterval(function () {
      if (!state.activeTimerStartMs) return;
      state.activeTimerElapsedSec = Math.max(0, Math.round((Date.now() - state.activeTimerStartMs) / 1000));
      const badge = document.getElementById("ueLiveTimerDisplay");
      if (badge) {
        badge.textContent = `Durasi Aktif (${state.activeTimerTaskCode}): ${state.activeTimerElapsedSec} dtk`;
      }
      const durationInput = document.getElementById("ueTaskDurationInput");
      if (durationInput) {
        durationInput.value = String(state.activeTimerElapsedSec);
      }
    }, 1000);

    renderView();
  }

  function stopTaskTimer() {
    if (state.timerIntervalId) {
      clearInterval(state.timerIntervalId);
      state.timerIntervalId = null;
    }
    state.activeTimerTaskCode = null;
    state.activeTimerStartMs = null;
    state.activeTimerElapsedSec = 0;
    renderView();
  }

  function bindEvents() {
    // Tab switching
    document.querySelectorAll("[data-ue-tab]").forEach(function (btn) {
      btn.onclick = function () {
        state.activeTab = btn.getAttribute("data-ue-tab");
        renderView();
      };
    });

    // SUS Form submission
    const susForm = document.getElementById("ueSusForm");
    if (susForm) {
      susForm.onsubmit = async function (event) {
        event.preventDefault();
        const errBox = document.getElementById("ueSusErrorBox");
        if (errBox) {
          errBox.classList.add("hidden");
          errBox.textContent = "";
        }

        try {
          const answers = [];
          for (let i = 1; i <= 10; i++) {
            const checked = susForm.querySelector(`input[name="sus_q_${i}"]:checked`);
            if (!checked) {
              throw new Error(`Pertanyaan nomor ${i} belum dijawab. Pastikan seluruh 10 butir SUS telah dipilih.`);
            }
            answers.push(Number(checked.value));
          }

          const calc = calculateExactSusScore(answers);
          const commentEl = document.getElementById("ueSusComment");
          const commentText = commentEl ? commentEl.value.trim() : "";

          const recordPayload = {
            user_id: state.userId,
            evaluator_role: state.evaluatorRole,
            q1: answers[0],
            q2: answers[1],
            q3: answers[2],
            q4: answers[3],
            q5: answers[4],
            q6: answers[5],
            q7: answers[6],
            q8: answers[7],
            q9: answers[8],
            q10: answers[9],
            odd_contribution: calc.oddContribution,
            even_contribution: calc.evenContribution,
            total_contribution: calc.totalContribution,
            sus_score: calc.susScore,
            comment: commentText || null,
            created_at: new Date().toISOString()
          };

          // Save locally and to Supabase if table exists
          const localSus = readLocalArray(LOCAL_KEYS.SUS);
          localSus.unshift(recordPayload);
          writeLocalArray(LOCAL_KEYS.SUS, localSus);

          const client = getClient();
          if (client && state.userId) {
            await client.from("usability_sus_responses").insert([recordPayload]);
          }

          // Trigger WF-05 SUS Processing webhook
          await dispatchN8nWorkflowEvent("WF-05", "sus_questionnaire_submitted", {
            entity_id: `${state.userId || "anon"}_${Date.now()}`,
            evaluator_role: state.evaluatorRole,
            answers: answers,
            odd_contribution: calc.oddContribution,
            even_contribution: calc.evenContribution,
            total_contribution: calc.totalContribution,
            sus_score: calc.susScore
          });

          state.lastSusSubmissionResult = {
            evaluatorRole: state.evaluatorRole,
            oddContribution: calc.oddContribution,
            evenContribution: calc.evenContribution,
            totalContribution: calc.totalContribution,
            susScore: calc.susScore,
            meetsInitialTarget: calc.meetsInitialTarget
          };

          await loadUsabilityData();
        } catch (err) {
          if (errBox) {
            errBox.textContent = err.message || "Gagal menyimpan kuesioner SUS.";
            errBox.classList.remove("hidden");
          }
        }
      };
    }

    // Feedback Form submission
    const fbForm = document.getElementById("ueFeedbackForm");
    if (fbForm) {
      fbForm.onsubmit = async function (event) {
        event.preventDefault();
        const errBox = document.getElementById("ueFbErrorBox");
        if (errBox) {
          errBox.classList.add("hidden");
          errBox.textContent = "";
        }

        try {
          const category = document.getElementById("ueFbCategory").value.trim();
          const pageContext = document.getElementById("ueFbPageContext").value.trim();
          const description = document.getElementById("ueFbDescription").value.trim();

          if (!category) {
            throw new Error("Silakan pilih kategori feedback terlebih dahulu.");
          }
          if (description.length < 10) {
            throw new Error("Deskripsi masukan minimal harus terdiri dari 10 karakter.");
          }

          const fbRecord = {
            user_id: state.userId,
            evaluator_role: state.evaluatorRole,
            category: category,
            page_context: pageContext || "home",
            severity: category === "ui_bug" ? "medium" : "low",
            description: description,
            status: "open",
            created_at: new Date().toISOString()
          };

          const localFb = readLocalArray(LOCAL_KEYS.FEEDBACK);
          localFb.unshift(fbRecord);
          writeLocalArray(LOCAL_KEYS.FEEDBACK, localFb);

          const client = getClient();
          if (client && state.userId) {
            await client.from("usability_feedback").insert([fbRecord]);
          }

          state.lastFeedbackResult = fbRecord;
          await loadUsabilityData();
        } catch (err) {
          if (errBox) {
            errBox.textContent = err.message || "Gagal mengirim feedback.";
            errBox.classList.remove("hidden");
          }
        }
      };
    }

    // Usability Testing timer & navigation buttons
    document.querySelectorAll("[data-start-task]").forEach(function (btn) {
      btn.onclick = function () {
        startTaskTimer(btn.getAttribute("data-start-task"));
      };
    });

    document.querySelectorAll("[data-open-nav]").forEach(function (btn) {
      btn.onclick = function () {
        const target = btn.getAttribute("data-open-nav");
        if (target && typeof window.navigateToDashboardPage === "function") {
          window.navigateToDashboardPage(target);
        }
      };
    });

    const stopBtn = document.getElementById("ueStopTimerBtn");
    if (stopBtn) {
      stopBtn.onclick = function () {
        stopTaskTimer();
      };
    }

    // Task log form submission
    const taskForm = document.getElementById("ueTaskLogForm");
    if (taskForm) {
      taskForm.onsubmit = async function (event) {
        event.preventDefault();
        const taskCode = document.getElementById("ueTaskCodeSelect").value;
        const completed = document.getElementById("ueTaskCompletedSelect").value === "true";
        const durationSec = Math.max(0, Number(document.getElementById("ueTaskDurationInput").value || 0));
        const fatalErrors = Math.max(0, Number(document.getElementById("ueTaskFatalErrorInput").value || 0));
        const obstacles = document.getElementById("ueTaskObstaclesInput").value.trim();
        const userFeedback = document.getElementById("ueTaskFeedbackInput").value.trim();

        const roleKey = state.evaluatorRole === "admin" ? "admin" : "participant";
        const scenarioObj = (USABILITY_SCENARIOS[roleKey] || []).find(function (s) {
          return s.code === taskCode;
        });

        const taskRecord = {
          user_id: state.userId,
          evaluator_role: state.evaluatorRole,
          task_code: taskCode,
          task_title: scenarioObj ? scenarioObj.title : taskCode,
          completed: completed,
          duration_seconds: durationSec,
          error_count: fatalErrors,
          fatal_error_count: fatalErrors,
          obstacles_noted: obstacles || null,
          user_feedback: userFeedback || null,
          created_at: new Date().toISOString()
        };

        const localTasks = readLocalArray(LOCAL_KEYS.TASKS);
        localTasks.unshift(taskRecord);
        writeLocalArray(LOCAL_KEYS.TASKS, localTasks);

        const client = getClient();
        if (client && state.userId) {
          try {
            await client.from("usability_test_sessions").insert([taskRecord]);
          } catch (e) {
            // Ignore if table not migrated yet
          }
        }

        if (state.timerIntervalId) {
          clearInterval(state.timerIntervalId);
          state.timerIntervalId = null;
        }
        state.activeTimerTaskCode = null;
        state.activeTimerStartMs = null;
        state.activeTimerElapsedSec = 0;
        state.lastTaskSaveResult = taskRecord;

        await loadUsabilityData();
      };
    }
  }

  window.EduLabUsabilityEvaluation = {
    render: function () {
      loadUsabilityData();
    },
    calculateExactSusScore: calculateExactSusScore,
    dispatchN8nWorkflowEvent: dispatchN8nWorkflowEvent
  };
})();
